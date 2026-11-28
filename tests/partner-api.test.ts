import { beforeEach, expect, it, vi } from "vitest";
import { GET as list } from "@/app/api/demo/partners/route";
import { GET as detail } from "@/app/api/demo/partners/[partnerId]/route";
import { getRequestSession } from "@/lib/supabase/session";
import { MockPartnerDataProvider } from "@/lib/commercial/partners";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/session", () => ({ getRequestSession: vi.fn() }));
vi.mock("@/lib/commercial/partners", () => ({
  MockPartnerDataProvider: vi.fn(function () {
    return { listPartners, getPartnerProfile };
  }),
}));

const listPartners = vi.fn();
const getPartnerProfile = vi.fn();
type Session = Awaited<ReturnType<typeof getRequestSession>>;
const request = new Request("http://localhost/api/demo/partners");
const lookup = (partnerId: string) => detail(request, { params: Promise.resolve({ partnerId }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRequestSession).mockResolvedValue({ user: { id: "fixture" } } as Session);
});

it("exige autenticação para listar ou consultar um cenário", async () => {
  vi.mocked(getRequestSession).mockResolvedValue({ user: null } as Session);
  expect((await list()).status).toBe(401);
  expect((await lookup("bistro-da-vila")).status).toBe(401);
  expect(MockPartnerDataProvider).not.toHaveBeenCalled();
});

it("valida o identificador e distingue inexistência de falha", async () => {
  expect((await lookup("id inválido")).status).toBe(400);
  getPartnerProfile.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("erro interno do fornecedor"));
  expect((await lookup("inexistente")).status).toBe(404);
  const failed = await lookup("bistro-da-vila");
  expect(failed.status).toBe(503);
  expect(await failed.json()).toEqual({ error: "Catálogo indisponível." });
});

it("retorna objetos de demonstração pelo provedor", async () => {
  const partner = { id: "bistro-da-vila", synthetic: true };
  listPartners.mockResolvedValueOnce([partner]);
  getPartnerProfile.mockResolvedValueOnce(partner);
  expect(await (await list()).json()).toEqual({ partners: [partner] });
  expect(await (await lookup(partner.id)).json()).toEqual({ partner });
});
