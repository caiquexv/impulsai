import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CampaignDisclosureScreen } from "@/components/campaign-disclosure-screen";
import { CampaignIndicatorsSection } from "@/components/campaign-indicators-section";
import { CampaignReviewScreen } from "@/components/campaign-review-screen";
import { CampaignsScreen } from "@/components/campaigns-screen";
import { PublicCampaignScreen } from "@/components/public-campaign-screen";
import { INTEGRATION_PENDING } from "@/lib/campaign-ui/labels";
import { isUuidParam, PENDING_INTEGRATION } from "@/lib/campaign-ui/routes";
import PublicCampaignPage from "@/app/c/[slug]/page";
import PublicCampaignNotFound from "@/app/c/[slug]/not-found";
import {
  SYNTHETIC_PUBLIC_URL, syntheticCampaigns, syntheticIndicators, syntheticLiveReview, syntheticPublicCampaign,
} from "@/app/previa/_fixtures";
import { buttonAttributes, isDisabled, render } from "./helpers/markup";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/campaigns/public", () => ({ getPublicCampaign: vi.fn(async () => null) }));
vi.mock("@/app/c/[slug]/actions", () => ({ recordPublicEvent: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const id = "5f1c2b9e-8d3a-4c6b-9e2f-1a2b3c4d5e6f";
const pendingText = "Nenhuma informação fictícia é exibida e nenhuma ação é registrada.";

describe("parâmetros de rota", () => {
  it("aceita apenas UUIDs como ID de campanha ou slug público", () => {
    expect(isUuidParam(id)).toBe(true);
    for (const value of ["", "123", "sintetico-1", `${id}x`, "../painel"]) expect(isUuidParam(value)).toBe(false);
  });
});

describe("rotas reais antes da integração", () => {
  it("não mostram dados sintéticos e deixam a dependência explícita", () => {
    const screens = [
      render(CampaignsScreen, { result: PENDING_INTEGRATION }),
      render(CampaignReviewScreen, { campaignId: id, result: PENDING_INTEGRATION }),
      render(CampaignDisclosureScreen, { campaignId: id, result: PENDING_INTEGRATION }),
      render(CampaignIndicatorsSection, { result: PENDING_INTEGRATION }),
    ];
    for (const markup of screens) {
      expect(markup).toContain('data-state="pending-integration"');
      expect(markup).toContain(pendingText);
      expect(markup).not.toMatch(/Bistrô|Raiz Natural|sintétic|exemplo\.invalid|qr-card/i);
      expect(markup).not.toContain("<button");
    }
  });

  it("revisão e divulgação têm um único título de página e caminho de volta", () => {
    const review = render(CampaignReviewScreen, { campaignId: id, result: PENDING_INTEGRATION });
    expect(review.match(/<h1/g)).toHaveLength(1);
    expect(review).toContain('href="/campanhas"');
    const disclosure = render(CampaignDisclosureScreen, { campaignId: id, result: PENDING_INTEGRATION });
    expect(disclosure).toContain(`href="/campanhas/${id}"`);
  });

  it("página pública mostra só indisponibilidade neutra, sem termos técnicos", async () => {
    // Campanha inexistente, rascunho ou suspensa: o backend devolve null e a rota responde 404 neutro.
    await expect(PublicCampaignPage({ params: Promise.resolve({ slug: id }) })).rejects.toThrow("NEXT_NOT_FOUND");
    const markup = renderToStaticMarkup(PublicCampaignNotFound());
    expect(markup).toContain("Campanha indisponível");
    expect(markup).not.toMatch(/backend|Disponível após|Bistrô|<button/i);
    await expect(PublicCampaignPage({ params: Promise.resolve({ slug: "nao-e-uuid" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("nenhuma rota real importa as fixtures de /previa", () => {
    const files: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (name !== "previa") walk(path); } else if (/\.tsx?$/.test(name)) files.push(path);
    });
    walk(join(process.cwd(), "src/app"));
    walk(join(process.cwd(), "src/components"));
    for (const file of files) expect(readFileSync(file, "utf8"), file).not.toContain("previa/_fixtures");
  });
});

describe("rotas reais com dados do backend (formato de integração)", () => {
  it("lista e indicadores reutilizam os componentes existentes", () => {
    expect(render(CampaignsScreen, { result: { state: "ready", data: syntheticCampaigns } }).match(/<li/g)).toHaveLength(syntheticCampaigns.length);
    expect(render(CampaignsScreen, { result: { state: "ready", data: [] } })).toContain("Nenhuma campanha ainda");
    expect(render(CampaignIndicatorsSection, { result: { state: "ready", data: syntheticIndicators } })).toContain("Taxa de interesse");
  });

  it("revisão sem ações conectadas não oferece operação funcional", () => {
    const markup = render(CampaignReviewScreen, { campaignId: id, result: { state: "ready", data: syntheticLiveReview } });
    expect(markup).toContain(`href="/campanhas/${id}/divulgacao"`);
    expect(markup).toContain(INTEGRATION_PENDING);
  });

  it("divulgação mostra QR só com a campanha no ar e URL http(s) válida", () => {
    const live = { title: "Campanha", status: "LIVE" as const, publicUrl: SYNTHETIC_PUBLIC_URL, confirmedAt: null, canConfirm: true };
    const ready = render(CampaignDisclosureScreen, { campaignId: id, result: { state: "ready", data: live } });
    expect(ready).toContain("qr-card");
    expect(isDisabled(ready, "Confirmar divulgação no salão")).toBe(false);
    const draft = render(CampaignDisclosureScreen, { campaignId: id, result: { state: "ready", data: { ...live, status: "DRAFT" } } });
    expect(draft).not.toContain("qr-card");
    expect(draft).toContain("O QR Code fica disponível quando a campanha estiver no ar.");
    expect(isDisabled(draft, "Confirmar divulgação no salão")).toBe(true);
    const unsafe = render(CampaignDisclosureScreen, { campaignId: id, result: { state: "ready", data: { ...live, publicUrl: "javascript:alert(1)" } } });
    expect(unsafe).not.toContain("qr-card");
    expect(buttonAttributes(render(CampaignDisclosureScreen, { campaignId: id, result: { state: "ready", data: { ...live, canConfirm: false } } }),
      "Confirmar divulgação no salão")).toContain('disabled=""');
  });

  it("página pública no ar renderiza a projeção recebida", () => {
    const markup = render(PublicCampaignScreen, { result: { state: "ready", data: syntheticPublicCampaign } });
    expect(markup).toContain(syntheticPublicCampaign.title);
    expect(markup).toContain(INTEGRATION_PENDING);
  });
});
