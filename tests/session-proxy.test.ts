import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";
import * as supabaseServer from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (expires: number) => `${encode({ alg: "HS256" })}.${encode({ sub: user.id, exp: expires, role: "authenticated" })}.c2ln`;
const user = {
  id: "a1b2c3d4-0000-4000-9000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  is_anonymous: true,
  app_metadata: {},
  user_metadata: {},
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("mantém as escritas e os cabeçalhos de mais de um callback do SSR", async () => {
  vi.spyOn(supabaseServer, "createSupabaseServerClient").mockImplementationOnce((adapter) => ({
    auth: {
      async getClaims() {
        await adapter.setAll?.([{ name: "fixture.0", value: "chunk", options: { httpOnly: true } }], { Pragma: "no-cache" });
        await adapter.setAll?.([{ name: "fixture.1", value: "", options: { maxAge: 0 } }], {});
      },
    },
  }) as unknown as ReturnType<typeof supabaseServer.createSupabaseServerClient>);

  const response = await proxy(new NextRequest("https://app.example.test/painel"));
  expect(response.cookies.get("fixture.0")?.value).toBe("chunk");
  expect(response.cookies.get("fixture.1")?.maxAge).toBe(0);
  expect(response.headers.get("Pragma")).toBe("no-cache");
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
});

it("renova a sessão expirada com o SDK real e propaga os cookies à rota e ao navegador", async () => {
  const now = Math.floor(Date.now() / 1000);
  const expired = { access_token: jwt(now - 60), refresh_token: "old-refresh-fixture", expires_at: now - 60, user };
  const rotated = { access_token: jwt(now + 3600), refresh_token: "new-refresh-fixture", expires_at: now + 3600, expires_in: 3600, token_type: "bearer", user };
  const fetched: string[] = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const url = new URL(input);
    fetched.push(url.pathname + url.search);
    if (url.pathname === "/auth/v1/token") return Response.json(rotated);
    if (url.pathname === "/auth/v1/user") return Response.json(user);
    return new Response(null, { status: 404 });
  }));

  const name = "sb-fixture-auth-token";
  const request = new NextRequest("https://app.example.test/painel", {
    headers: { cookie: `${name}=base64-${encode(expired)}` },
  });
  const response = await proxy(request);
  const cookie = response.cookies.get(name);
  expect(fetched).toContain("/auth/v1/token?grant_type=refresh_token");
  expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax" });
  expect(cookie?.value).not.toBe(`base64-${encode(expired)}`);
  expect(request.cookies.get(name)?.value).toBe(cookie?.value);
  expect(response.headers.get("x-middleware-request-cookie")).toContain(cookie?.value);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
});

it("revoga a renovação local e expira o cookie pelo SDK SSR", async () => {
  const now = Math.floor(Date.now() / 1000);
  const stored = { access_token: jwt(now + 3600), refresh_token: "fixture-refresh", expires_at: now + 3600, user };
  const applyCookies = vi.fn();
  const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubGlobal("fetch", fetchMock);
  const name = "sb-fixture-auth-token";
  const client = supabaseServer.createSupabaseServerClient({
    getAll: () => [{ name, value: `base64-${encode(stored)}` }],
    setAll: applyCookies,
  });

  expect((await client.auth.signOut({ scope: "local" })).error).toBeNull();
  expect(fetchMock).toHaveBeenCalledWith(
    "https://fixture.supabase.co/auth/v1/logout?scope=local", expect.objectContaining({ method: "POST" }),
  );
  expect(applyCookies.mock.calls.flatMap(([changes]) => changes)).toEqual(expect.arrayContaining([
    expect.objectContaining({ name, value: "", options: expect.objectContaining({ maxAge: 0, httpOnly: true }) }),
  ]));
});
