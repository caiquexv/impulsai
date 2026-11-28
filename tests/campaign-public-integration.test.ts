import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CampaignDisclosurePage from "@/app/(owner)/campanhas/[campaignId]/divulgacao/page";
import PublicCampaignPage from "@/app/c/[slug]/page";
import OverviewPage from "@/app/(owner)/painel/page";
import { campaignPublicUrl, getPublicCampaign } from "@/lib/campaigns/public";
import { getCampaign, getCampaignIndicators } from "@/lib/campaigns/service";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { toIndicatorsResult } from "@/lib/campaign-ui/indicators-adapter";
import { canRetryView, recordView } from "@/lib/campaign-ui/public-events";
import { disclosureBlocker, toDisclosureView } from "@/lib/campaign-ui/review-adapter";
import { INTEGRATION_PENDING } from "@/lib/campaign-ui/labels";
import type { CampaignReviewView, PublicCampaignView } from "@/lib/campaigns/contracts";
import { backendOrganicReview, campaignId } from "./helpers/backend-review";
import { isDisabled } from "./helpers/markup";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => "/painel",
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (path: string) => { throw new Error(`NEXT_REDIRECT:${path}`); },
}));
vi.mock("@/lib/supabase/session", () => ({ requireOwner: vi.fn(async () => ({ client: {}, user: { id: "owner" } })) }));
vi.mock("@/lib/commercial/restaurants", () => ({ getCommercialContext: vi.fn() }));
vi.mock("@/lib/campaigns/service", () => ({ getCampaign: vi.fn(), getCampaignIndicators: vi.fn() }));
vi.mock("@/lib/campaigns/public", () => ({ getPublicCampaign: vi.fn(), campaignPublicUrl: vi.fn() }));
vi.mock("@/app/(owner)/campanhas/actions", () => ({ confirmInStoreDisclosure: vi.fn() }));
vi.mock("@/app/c/[slug]/actions", () => ({ recordPublicEvent: vi.fn() }));

const slug = backendOrganicReview.slug;
const realUrl = `https://demo.example.test/c/${slug}`;
const live: CampaignReviewView = { ...backendOrganicReview, status: "LIVE", approvedVersion: 2, version: 2, approvalBlockers: [], canConfirm: true };
const params = (value: string) => ({ params: Promise.resolve({ campaignId: value }) });
const publicParams = (value: string) => ({ params: Promise.resolve({ slug: value }) });
const publicLive: PublicCampaignView = {
  restaurantName: "Restaurante sintético", title: "Conheça o Comer Fora", message: "Pergunte à equipe.", benefit: null,
  startsAt: "2026-11-26T11:00:00.000Z", endsAt: "2026-12-05T11:00:00.000Z", availability: "LIVE",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCommercialContext).mockResolvedValue({
    id: "restaurant", imported: null, responses: { budget: "NONE", promotionalPreferences: "NONE" },
    profile: { name: "Restaurante sintético", category: "Café", comer_fora: "YES", dine_in: "YES", budget_cents: 0, delivery_ticket_cents: null, goal: "" },
  } as never);
  vi.mocked(campaignPublicUrl).mockReturnValue(realUrl);
});

describe("TASK 006 · /campanhas/[id]/divulgacao", () => {
  it("campanha no ar gera QR com a URL pública do servidor e confirmação conectada", async () => {
    vi.mocked(getCampaign).mockResolvedValue(live);
    const markup = renderToStaticMarkup(await CampaignDisclosurePage(params(campaignId)));
    expect(campaignPublicUrl).toHaveBeenCalledWith(slug);
    expect(markup).toContain("qr-card");
    expect(markup).toContain(realUrl);
    expect(markup).not.toMatch(/exemplo\.invalid|pending-integration/);
    expect(isDisabled(markup, "Confirmar divulgação no salão")).toBe(false);
    expect(markup).not.toContain(INTEGRATION_PENDING);
  });

  it("sem APP_URL válida, não gera QR nem inventa endereço", async () => {
    vi.mocked(getCampaign).mockResolvedValue(live);
    vi.mocked(campaignPublicUrl).mockImplementation(() => { throw new Error("INVALID_ORIGIN"); });
    const markup = renderToStaticMarkup(await CampaignDisclosurePage(params(campaignId)));
    expect(markup).not.toContain("qr-card");
    expect(markup).toContain("O endereço público não está configurado neste ambiente.");
  });

  it("agendada, rascunho, expirada e encerrada não geram QR nem permitem confirmar", async () => {
    for (const status of ["SCHEDULED", "DRAFT", "EXPIRED", "ENDED"] as const) {
      vi.mocked(getCampaign).mockResolvedValue({ ...live, status, canConfirm: false });
      const markup = renderToStaticMarkup(await CampaignDisclosurePage(params(campaignId)));
      expect(markup, status).not.toContain("qr-card");
      expect(isDisabled(markup, "Confirmar divulgação no salão"), status).toBe(true);
    }
    expect(campaignPublicUrl).not.toHaveBeenCalled();
  });

  it("perfil alterado depois da aprovação suspende QR e confirmação com motivo explícito", async () => {
    vi.mocked(getCampaign).mockResolvedValue({ ...live, approvalBlockers: ["PROFILE_CHANGED"], canConfirm: false });
    const markup = renderToStaticMarkup(await CampaignDisclosurePage(params(campaignId)));
    expect(markup).not.toContain("qr-card");
    expect(markup).toContain("a página pública foi suspensa");
    expect(isDisabled(markup, "Confirmar divulgação no salão")).toBe(true);
  });

  it("confirmação já registrada mostra a data, sem novo botão", async () => {
    vi.mocked(getCampaign).mockResolvedValue({ ...live, confirmedAt: "2026-11-27T13:00:00.000Z" });
    const markup = renderToStaticMarkup(await CampaignDisclosurePage(params(campaignId)));
    expect(markup).toContain("Divulgação confirmada por você em");
    expect(markup).not.toContain("Confirmar divulgação no salão");
  });

  it("campanha ausente ou alheia resulta em 404", async () => {
    vi.mocked(getCampaign).mockResolvedValue(null);
    await expect(CampaignDisclosurePage(params(campaignId))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("adaptador só bloqueia a divulgação de campanha no ar", () => {
    expect(disclosureBlocker({ ...live, status: "DRAFT", approvalBlockers: ["PROFILE_CHANGED"] })).toBeNull();
    expect(disclosureBlocker({ ...live, approvalBlockers: ["NOT_ELIGIBLE"] })).toContain("não permite divulgar");
    expect(toDisclosureView({ ...live, approvalBlockers: ["NOT_ELIGIBLE"] }, realUrl).publicUrl).toBeNull();
    expect(toDisclosureView(live, realUrl)).toEqual({ title: live.content.title, status: "LIVE", publicUrl: realUrl, confirmedAt: null, canConfirm: true });
  });
});

describe("TASK 006 · /c/[slug]", () => {
  it("campanha no ar mostra a projeção pública e CTAs aguardando o VIEW do servidor", async () => {
    vi.mocked(getPublicCampaign).mockResolvedValue(publicLive);
    const markup = renderToStaticMarkup(await PublicCampaignPage(publicParams(slug)));
    expect(getPublicCampaign).toHaveBeenCalledWith(slug);
    expect(markup).toContain("Conheça o Comer Fora");
    expect(markup).toContain("Preparando a página…");
    expect(isDisabled(markup, "Quero conhecer o Comer Fora")).toBe(true);
    expect(isDisabled(markup, "Tenho interesse em retornar ao restaurante")).toBe(true);
    expect(markup).not.toMatch(/backend|Disponível após|integração com o backend/i);
  });

  it("não iniciada, expirada e encerrada não oferecem ações", async () => {
    for (const availability of ["NOT_STARTED", "EXPIRED", "ENDED"] as const) {
      vi.mocked(getPublicCampaign).mockResolvedValue({ ...publicLive, availability, message: "Campanha indisponível neste momento." });
      const markup = renderToStaticMarkup(await PublicCampaignPage(publicParams(slug)));
      expect(markup, availability).not.toContain("<button");
      expect(markup, availability).not.toContain("Pergunte à equipe.");
    }
  });

  it("slug inexistente, rascunho ou inválido responde 404; erro de leitura não vira indisponibilidade falsa", async () => {
    vi.mocked(getPublicCampaign).mockResolvedValue(null);
    await expect(PublicCampaignPage(publicParams(slug))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(PublicCampaignPage(publicParams("campanha-1"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getPublicCampaign).toHaveBeenCalledTimes(1);
    vi.mocked(getPublicCampaign).mockRejectedValue(new Error("PUBLIC_READ_FAILED"));
    await expect(PublicCampaignPage(publicParams(slug))).rejects.toThrow("PUBLIC_READ_FAILED");
  });

  it("VIEW registrado ou duplicado habilita os CTAs; falhas mantêm desabilitados", async () => {
    const record = vi.fn();
    record.mockResolvedValueOnce({ state: "RECORDED" });
    expect(await recordView(record, slug)).toEqual({ kind: "ready" });
    expect(record).toHaveBeenCalledWith({ slug, type: "VIEW" });
    record.mockResolvedValueOnce({ state: "DUPLICATE" });
    expect(await recordView(record, slug)).toEqual({ kind: "ready" });
    record.mockResolvedValueOnce({ state: "FAILED", code: "RATE_LIMITED" });
    const limited = await recordView(record, slug);
    expect(limited).toEqual({ kind: "failed", code: "RATE_LIMITED" });
    expect(canRetryView(limited)).toBe(false);
    record.mockRejectedValueOnce(new Error("rede"));
    const failed = await recordView(record, slug);
    expect(failed).toEqual({ kind: "failed", code: "UNAVAILABLE" });
    expect(canRetryView(failed)).toBe(true);
  });
});

describe("TASK 007 · indicadores em /painel", () => {
  const indicators = {
    campaignsActivated: 1, firstActivatedAt: "2026-11-27T12:00:00Z", disclosureConfirmedAt: null, secondsToFirstActivation: 5400.5,
    byOrigin: [
      { origin: "LIVE_DEMO", views: 4, comerForaInterest: 1, returnIntent: 2, interestRate: 0.25, returnRate: 0.5 },
      { origin: "SYNTHETIC", views: 0, comerForaInterest: 0, returnIntent: 0, interestRate: null, returnRate: null },
    ],
  };

  it("exibe os eventos registrados pela página pública, sem somar nem exibir a origem sintética vazia", async () => {
    vi.mocked(getCampaignIndicators).mockResolvedValue(indicators as never);
    const markup = renderToStaticMarkup(await OverviewPage({ searchParams: Promise.resolve({}) }));
    expect(markup).toContain("Registrados na demonstração");
    expect(markup).not.toContain('data-origin="SYNTHETIC"');
    expect(markup).toMatch(/25\s?%/);
    expect(markup).toMatch(/>4<\/dd>/);
    expect(markup).toContain("Não confirmada");
    expect(markup).toContain("intenção não comprova visita ou venda");
    expect(markup).not.toContain("pending-integration");
  });

  it("sem sessão, erro ou formato inesperado mostra indisponível e não zero", async () => {
    for (const setup of [
      () => vi.mocked(getCampaignIndicators).mockResolvedValue(null),
      () => vi.mocked(getCampaignIndicators).mockRejectedValue(new Error("INDICATORS_READ_FAILED")),
      () => vi.mocked(getCampaignIndicators).mockResolvedValue({ campaignsActivated: "1" } as never),
    ]) {
      setup();
      const markup = renderToStaticMarkup(await OverviewPage({ searchParams: Promise.resolve({}) }));
      expect(markup).toContain('data-state="unavailable"');
      expect(markup).not.toContain("Campanhas ativadas");
    }
  });

  it("adaptador rejeita origem desconhecida e contagens negativas", () => {
    expect(toIndicatorsResult({ ...indicators, byOrigin: [{ ...indicators.byOrigin[0], origin: "PRODUCTION" }] }).state).toBe("unavailable");
    expect(toIndicatorsResult({ ...indicators, campaignsActivated: -1 }).state).toBe("unavailable");
    expect(toIndicatorsResult(indicators).state).toBe("ready");
  });
});
