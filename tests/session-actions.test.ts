import { beforeEach, expect, it, vi } from "vitest";
import { endSession, startSession, submitProfile } from "@/app/actions";
import { getRequestSession, requireOwner } from "@/lib/supabase/session";
import { getCommercialContext, saveCommercialProfile } from "@/lib/commercial/restaurants";
import { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));
const cookieStore = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: cookieStore.set }) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn() }));
vi.mock("@/lib/commercial/restaurants", () => ({ getCommercialContext: vi.fn(), saveCommercialProfile: vi.fn() }));

const getUser = vi.fn();
const signInAnonymously = vi.fn();
const signOut = vi.fn();
const client = { auth: { getUser, signInAnonymously, signOut } } as unknown as ReturnType<typeof createSupabaseServerClient>;
const owner = { id: "test-owner" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createSupabaseServerClient).mockReturnValue(client);
  getUser.mockResolvedValue({ data: { user: null }, error: null });
});

it("cria uma sessão anônima sob demanda e direciona ao onboarding", async () => {
  signInAnonymously.mockResolvedValue({ data: { session: {} }, error: null });
  await expect(startSession()).rejects.toThrow("/onboarding");
  expect(signInAnonymously).toHaveBeenCalledTimes(1);
});

it("reutiliza a identidade verificada e direciona quem tem perfil ao painel", async () => {
  getUser.mockResolvedValue({ data: { user: owner }, error: null });
  vi.mocked(getCommercialContext).mockResolvedValue({ id: "existing" } as NonNullable<Awaited<ReturnType<typeof getCommercialContext>>>);
  await expect(startSession()).rejects.toThrow("/painel");
  expect(signInAnonymously).not.toHaveBeenCalled();
  expect(getCommercialContext).toHaveBeenCalledWith(client, owner.id);
});

it("protege área administrativa e alteração de perfil sem sessão", async () => {
  await expect(requireOwner()).rejects.toThrow("/?sessao=necessaria");
  expect(await submitProfile({})).toBe("unauthorized");
  expect(saveCommercialProfile).not.toHaveBeenCalled();
});

it("usa a identidade validada pelo servidor para salvar", async () => {
  getUser.mockResolvedValue({ data: { user: owner }, error: null });
  vi.mocked(saveCommercialProfile).mockResolvedValue("saved");
  expect(await getRequestSession()).toMatchObject({ user: owner });
  expect(await submitProfile({ mode: "manual" })).toBe("saved");
  expect(saveCommercialProfile).toHaveBeenCalledWith(client, owner.id, { mode: "manual" });
});

it("registra somente a etapa quando a verificação da sessão falha", async () => {
  const report = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    getUser.mockRejectedValue(new Error("Detalhe privado de teste"));
    expect(await submitProfile({})).toBe("unavailable");
    expect(saveCommercialProfile).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith("commercial.profile.submit_failed", { stage: "session" });
  } finally {
    report.mockRestore();
  }
});

it("encerra somente a sessão atual e a próxima identidade acessa apenas seu próprio perfil", async () => {
  const profiles = new Map([[owner.id, { id: "existing" }]]);
  const nextOwner = { id: "another-owner" };
  let current: typeof owner | null = owner;
  getUser.mockImplementation(async () => ({ data: { user: current }, error: null }));
  signOut.mockImplementation(async () => { current = null; return { error: null }; });
  signInAnonymously.mockImplementation(async () => { current = nextOwner; return { data: { session: {} }, error: null }; });
  vi.mocked(getCommercialContext).mockImplementation(async (_, ownerId) =>
    (profiles.get(ownerId) ?? null) as Awaited<ReturnType<typeof getCommercialContext>>);

  expect(await endSession()).toBe("signed_out");
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(signInAnonymously).not.toHaveBeenCalled();
  await expect(requireOwner()).rejects.toThrow("/?sessao=necessaria");
  await expect(startSession()).rejects.toThrow("/onboarding");
  expect((await requireOwner()).user.id).toBe(nextOwner.id);
  await expect(startSession()).rejects.toThrow("/onboarding");
  expect(getCommercialContext).toHaveBeenCalledWith(client, nextOwner.id);
  expect(profiles.get(owner.id)).toEqual({ id: "existing" });
});

it("trata falha do Supabase no logout sem iniciar outra sessão", async () => {
  signOut.mockResolvedValue({ error: new Error("fixture indisponível") });
  expect(await endSession()).toBe("unavailable");
  signOut.mockRejectedValue(new Error("fixture desconectada"));
  expect(await endSession()).toBe("unavailable");
  expect(signInAnonymously).not.toHaveBeenCalled();
});

it("só expira o cookie da resposta depois da confirmação da revogação", async () => {
  vi.mocked(createSupabaseServerClient).mockImplementation((adapter) => {
    signOut.mockImplementationOnce(async () => {
      await adapter.setAll?.([{ name: "fixture", value: "", options: { maxAge: 0 } }], {});
      return { error: new Error("revogação indisponível") };
    });
    return client;
  });

  expect(await endSession()).toBe("unavailable");
  expect(cookieStore.set).not.toHaveBeenCalled();

  vi.mocked(createSupabaseServerClient).mockImplementation((adapter) => {
    signOut.mockImplementationOnce(async () => {
      await adapter.setAll?.([{ name: "fixture", value: "", options: { maxAge: 0 } }], {});
      return { error: null };
    });
    return client;
  });
  expect(await endSession()).toBe("signed_out");
  expect(cookieStore.set).toHaveBeenCalledWith("fixture", "", { maxAge: 0 });
});
