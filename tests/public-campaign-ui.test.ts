import { createElement } from "react";
import QRCode from "qrcode";
import { describe, expect, it, vi } from "vitest";
import { CampaignQr } from "@/components/campaign-qr";
import { DisclosureConfirmation } from "@/components/disclosure-confirmation";
import { PublicCampaignCtas } from "@/components/public-campaign-ctas";
import { PublicCampaignView } from "@/components/public-campaign-view";
import { buildQrMatrix, qrSvgMarkup } from "@/lib/campaign-ui/qr";
import PreviewLayout from "@/app/previa/layout";
import { SYNTHETIC_PUBLIC_URL, syntheticPublicCampaign } from "@/app/previa/_fixtures";
import { isDisabled, render } from "./helpers/markup";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));


describe("QR Code", () => {
  it("gera a matriz localmente com o mesmo número de módulos escuros da biblioteca", () => {
    const matrix = buildQrMatrix(SYNTHETIC_PUBLIC_URL);
    const reference = QRCode.create(SYNTHETIC_PUBLIC_URL, { errorCorrectionLevel: "M" }).modules;
    expect(matrix.size).toBe(reference.size);
    expect(matrix.path.match(/M/g)).toHaveLength(Array.from(reference.data).filter(Boolean).length);
    expect(qrSvgMarkup(matrix)).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  });

  it("exibe QR, link e ações; recusa URL não http(s)", () => {
    const markup = render(CampaignQr, { url: SYNTHETIC_PUBLIC_URL, title: "Campanha teste" });
    expect(markup).toContain('aria-label="QR Code da campanha Campanha teste"');
    expect(markup).toContain(SYNTHETIC_PUBLIC_URL);
    expect(markup).toContain("Imprimir");
    expect(markup).toContain("Copiar link");
    expect(markup).toContain('download="qr-campanha.svg"');
    expect(markup).toContain('class="qr-card print-area"');
    const rejected = render(CampaignQr, { url: "javascript:alert(1)", title: "x" });
    expect(rejected).toContain("Endereço público indisponível");
    expect(rejected).not.toContain("<svg");
  });
});

describe("página pública", () => {
  it("campanha no ar mostra conteúdo, condições, dois CTAs distintos e identificação do protótipo", () => {
    const markup = render(PublicCampaignView, { campaign: syntheticPublicCampaign, ctas: createElement(PublicCampaignCtas, {}) });
    expect(markup).toContain(syntheticPublicCampaign.title);
    expect(markup).toContain("Uma sobremesa por mesa");
    expect(markup).toContain("Quero conhecer o Comer Fora");
    expect(markup).toContain("Tenho interesse em retornar ao restaurante");
    expect(markup).toContain("Não tem integração oficial com o iFood");
    expect(markup).toContain("não coleta dados de contato");
  });

  it("sem contrato de eventos, os CTAs ficam desabilitados", () => {
    const markup = render(PublicCampaignCtas, {});
    expect(isDisabled(markup, "Quero conhecer o Comer Fora")).toBe(true);
    expect(isDisabled(markup, "Tenho interesse em retornar ao restaurante")).toBe(true);
    expect(markup).toContain("Disponível após a integração com o backend.");
    expect(markup).not.toContain("aria-pressed");
    const wired = render(PublicCampaignCtas, { onRegister: async () => ({ state: "RECORDED" as const }) });
    expect(isDisabled(wired, "Quero conhecer o Comer Fora")).toBe(false);
    expect(isDisabled(wired, "Tenho interesse em retornar ao restaurante")).toBe(false);
    expect(wired).not.toContain("Interesse registrado");
  });

  it("campanha orgânica não exibe bloco de benefício", () => {
    const markup = render(PublicCampaignView, { campaign: { ...syntheticPublicCampaign, benefit: null } });
    expect(markup).not.toContain("Condições");
    expect(markup).not.toContain("public-benefit");
  });

  it("fora da vigência não exibe CTAs nem conteúdo da oferta", () => {
    for (const [availability, text] of [["NOT_STARTED", "ainda não iniciada"], ["EXPIRED", "Campanha expirada"], ["ENDED", "Campanha encerrada"]] as const) {
      const markup = render(PublicCampaignView, { campaign: { ...syntheticPublicCampaign, availability }, ctas: createElement(PublicCampaignCtas, {}) });
      expect(markup).toContain(text);
      expect(markup).not.toContain("Quero conhecer o Comer Fora");
      expect(markup).not.toContain("Uma sobremesa por mesa");
    }
  });
});

describe("confirmação de divulgação", () => {
  it("mostra confirmação registrada ou diálogo autodeclarado", () => {
    expect(render(DisclosureConfirmation, { confirmedAt: "2026-11-20T13:30:00.000Z" })).toContain("Divulgação confirmada por você em");
    const pending = render(DisclosureConfirmation, { confirmedAt: null });
    expect(pending).toContain("autodeclarada e não é verificada pelo iFood");
    expect(pending).toContain("Confirmo que o QR Code desta campanha está exposto no salão.");
    const unavailable = render(DisclosureConfirmation, { confirmedAt: null, unavailableReason: "Disponível apenas para campanha publicada." });
    expect(unavailable).toContain("Disponível apenas para campanha publicada.");
  });
});

describe("pré-visualização sintética", () => {
  it("identifica dados sintéticos e não existe em produção", () => {
    expect(SYNTHETIC_PUBLIC_URL).toMatch(/^https:\/\/[^/]+\.invalid\//);
    expect(syntheticPublicCampaign.restaurantName).toContain("sintético");
    expect(render(PreviewLayout, { children: null })).toContain("Dados sintéticos de pré-visualização");
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(() => PreviewLayout({ children: null })).toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
