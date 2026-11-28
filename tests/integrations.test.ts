import { afterEach, describe, expect, it, vi } from "vitest";
import { getSupabaseEnv } from "@/lib/env/public";
import { getGeminiEnv } from "@/lib/env/server";
import { createGeminiClient } from "@/lib/gemini/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("configuração do Supabase", () => {
  it("aceita a URL do projeto e uma chave publicável", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");

    expect(getSupabaseEnv()).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: "https://example.test",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
    });
  });

  it("rejeita uma chave administrativa no campo público com uma mensagem sanitizada", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_secret_fixture");

    expect(getSupabaseEnv).toThrow(
      /^Configure a URL e a chave publicável do Supabase nas variáveis de ambiente\.$/,
    );
  });

  it("rejeita URL ausente ou inválida", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    expect(getSupabaseEnv).toThrow(/Configure a URL/);

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "ftp://example.test");
    expect(getSupabaseEnv).toThrow(/Configure a URL/);
  });
});

describe("configuração do Gemini", () => {
  it("usa o modelo inicial quando GEMINI_MODEL está ausente e aceita substituição", () => {
    vi.stubEnv("GEMINI_API_KEY", "fixture");
    vi.stubEnv("GEMINI_MODEL", undefined);
    expect(getGeminiEnv().GEMINI_MODEL).toBe("gemini-3.1-flash-lite");

    vi.stubEnv("GEMINI_MODEL", "gemini-modelo-de-teste");
    expect(getGeminiEnv().GEMINI_MODEL).toBe("gemini-modelo-de-teste");
  });

  it("rejeita chave em branco ou modelo vazio com uma mensagem sanitizada", () => {
    vi.stubEnv("GEMINI_API_KEY", " ");
    vi.stubEnv("GEMINI_MODEL", undefined);
    expect(getGeminiEnv).toThrow(/Configure a chave e o modelo/);

    vi.stubEnv("GEMINI_API_KEY", "fixture");
    vi.stubEnv("GEMINI_MODEL", " ");
    expect(getGeminiEnv).toThrow(/^Configure a chave e o modelo do Gemini nas variáveis de ambiente\.$/);
  });
});

it("instancia os SDKs com dados sintéticos sem chamar os serviços", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_fixture");
  vi.stubEnv("GEMINI_API_KEY", "fixture");
  vi.stubEnv("GEMINI_MODEL", undefined);
  const fetchSpy = vi.fn();
  vi.stubGlobal("fetch", fetchSpy);

  const supabase = createSupabaseServerClient({ getAll: () => [], setAll: vi.fn() });
  const gemini = createGeminiClient();

  expect(supabase.auth.getUser).toBeTypeOf("function");
  expect(gemini.client.models.generateContent).toBeTypeOf("function");
  expect(gemini.model).toBe("gemini-3.1-flash-lite");
  expect(fetchSpy).not.toHaveBeenCalled();
});
