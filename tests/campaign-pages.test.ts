import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CampaignsPage from "@/app/(owner)/campanhas/page";
import CampaignReviewPage from "@/app/(owner)/campanhas/[campaignId]/page";
import { getCampaign, listCampaigns } from "@/lib/campaigns/service";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { backendOrganicReview, backendPromoReview, campaignId } from "./helpers/backend-review";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (path: string) => { throw new Error(`NEXT_REDIRECT:${path}`); },
}));
vi.mock("@/lib/supabase/session", () => ({ requireOwner: vi.fn(async () => ({ client: {}, user: { id: "owner" } })) }));
vi.mock("@/lib/commercial/restaurants", () => ({ getCommercialContext: vi.fn() }));
vi.mock("@/lib/campaigns/service", () => ({ listCampaigns: vi.fn(), getCampaign: vi.fn() }));
vi.mock("@/app/(owner)/campanhas/actions", () => ({
  saveCampaignDraft: vi.fn(), approveAndActivateCampaign: vi.fn(), endCampaign: vi.fn(), confirmInStoreDisclosure: vi.fn(),
}));

const params = (value: string) => ({ params: Promise.resolve({ campaignId: value }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCommercialContext).mockResolvedValue({ id: "restaurant" } as never);
});

describe("/campanhas", () => {
  it("lista somente o que o backend devolve para a sessão", async () => {
    vi.mocked(listCampaigns).mockResolvedValue([{ id: campaignId, slug: "s", title: "Campanha real lida", kind: "ORGANIC", version: 2,
      startsAt: "2026-11-28T11:00:00.000Z", endsAt: "2026-12-05T11:00:00.000Z", status: "SCHEDULED", href: `/campanhas/${campaignId}` }]);
    const markup = renderToStaticMarkup(await CampaignsPage());
    expect(markup).toContain("Campanha real lida");
    expect(markup).toContain(`href="/campanhas/${campaignId}"`);
    expect(markup).toContain("Agendada");
    expect(markup).not.toMatch(/pending-integration|sintétic|Bistrô/i);
  });

  it("lista vazia mostra estado vazio e sem sessão de restaurante redireciona ao onboarding", async () => {
    vi.mocked(listCampaigns).mockResolvedValue([]);
    expect(renderToStaticMarkup(await CampaignsPage())).toContain("Nenhuma campanha ainda");
    vi.mocked(getCommercialContext).mockResolvedValue(null);
    await expect(CampaignsPage()).rejects.toThrow("NEXT_REDIRECT:/onboarding");
  });

  it("falha de leitura não vira lista vazia", async () => {
    vi.mocked(listCampaigns).mockRejectedValue(new Error("CAMPAIGN_READ_FAILED"));
    await expect(CampaignsPage()).rejects.toThrow("CAMPAIGN_READ_FAILED");
  });
});

describe("/campanhas/[campaignId]", () => {
  it("carrega a campanha real e liga as ações", async () => {
    vi.mocked(getCampaign).mockResolvedValue(backendOrganicReview);
    const markup = renderToStaticMarkup(await CampaignReviewPage(params(campaignId)));
    expect(getCampaign).toHaveBeenCalledWith(campaignId);
    expect(markup).toContain("Conheça o Comer Fora no salão (sintético)");
    expect(markup).toContain("Registrar revisão sem alterações");
    expect(markup).not.toContain("Disponível após a integração");
    expect(markup).not.toContain(backendOrganicReview.slug);
  });

  it("proposta promocional exibe bloqueios do servidor e o formulário de condições", async () => {
    vi.mocked(getCampaign).mockResolvedValue(backendPromoReview);
    const markup = renderToStaticMarkup(await CampaignReviewPage(params(campaignId)));
    expect(markup).toContain("Condições finais da promoção");
    expect(markup).toContain("Aprovação indisponível");
    expect(markup).toContain("As condições desta versão ainda não estão completas para aprovação.");
  });

  it("campanha ausente ou alheia e parâmetro inválido resultam em 404", async () => {
    vi.mocked(getCampaign).mockResolvedValue(null);
    await expect(CampaignReviewPage(params(campaignId))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(CampaignReviewPage(params("nao-e-uuid"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getCampaign).toHaveBeenCalledTimes(1);
  });

  it("rotas reais não importam fixtures da prévia", () => {
    for (const file of ["src/app/(owner)/campanhas/page.tsx", "src/app/(owner)/campanhas/[campaignId]/page.tsx", "src/components/campaign-review-connected.tsx"]) {
      expect(readFileSync(file, "utf8")).not.toMatch(/previa|_fixtures|PENDING_INTEGRATION/);
    }
  });
});
