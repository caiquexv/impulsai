import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CampaignApprovalPanel } from "@/components/campaign-approval-panel";
import { PublicCampaignCtas } from "@/components/public-campaign-ctas";
import { PublicCampaignView } from "@/components/public-campaign-view";
import { syntheticPublicCampaign } from "@/app/previa/_fixtures";
import { render } from "./helpers/markup";

const session = vi.hoisted(() => ({ user: null as { id: string } | null, name: null as string | null, fail: false }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ startSession: vi.fn() }));
vi.mock("@/lib/supabase/session", () => ({
  getRequestSession: vi.fn(async () => { if (session.fail) throw new Error("indisponível"); return { client: {}, user: session.user }; }),
}));
vi.mock("@/lib/commercial/restaurants", () => ({
  getCommercialContext: vi.fn(async () => session.name ? { profile: { name: session.name } } : null),
}));

const panel = {
  title: "Campanha", kind: "ORGANIC" as const, version: 2, approvedVersion: null,
  startsAt: "2026-11-28T11:00:00.000Z", endsAt: "2026-12-05T11:00:00.000Z", dirty: false,
};

describe("pendências da IA na aprovação", () => {
  it("separa pontos informativos dos bloqueios do servidor e lista os itens no diálogo", () => {
    const markup = render(CampaignApprovalPanel, { ...panel, pendingConfirmations: ["Vigência", "Recursos e capacidade de execução"], blockers: ["PROFILE_CHANGED"] });
    expect(markup).toContain("Pontos para conferir antes de aprovar");
    expect(markup).toContain("Não bloqueiam a aprovação automaticamente, mas precisam ser consideradas na sua revisão");
    expect(markup).toContain("Impede a aprovação");
    expect(markup.indexOf("Impede a aprovação")).toBeLessThan(markup.indexOf("Pontos para conferir antes de aprovar"));
    expect(markup).toContain("Pontos sinalizados pela IA para conferência");
    expect(markup).not.toContain("Pendências registradas pela IA");
    expect(markup.match(/Recursos e capacidade de execução/g)).toHaveLength(2);
  });

  it("sem pendências não exibe o bloco informativo", () => {
    expect(render(CampaignApprovalPanel, { ...panel, pendingConfirmations: [], blockers: [] })).not.toContain("Pontos para conferir");
  });
});

describe("página pública redesenhada", () => {
  it("mantém título, mensagem, vigência, limitações e os dois CTAs, com ilustração decorativa", () => {
    const markup = render(PublicCampaignView, { campaign: syntheticPublicCampaign, ctas: createElement(PublicCampaignCtas, {}) });
    expect(markup).toContain('<h1 id="public-title" class="public-title">');
    expect(markup).toContain(syntheticPublicCampaign.message);
    expect(markup).toMatch(/<svg class="public-hero-art"[^>]*aria-hidden="true"/);
    expect(markup).toContain("Promoção válida de");
    expect(markup).not.toContain("public-validity");
    expect(markup).toContain("Não tem integração oficial com o iFood");
    expect(markup).toContain('data-cta="COMER_FORA_INTEREST"');
    expect(markup).toContain('data-cta="RETURN_INTENT"');
    expect(markup).not.toMatch(/<img|https?:\/\/(?!www\.w3\.org)/);
  });
});

describe("vigência na página pública", () => {
  it("campanha orgânica não exibe datas nem cartão de vigência ao visitante", () => {
    const markup = render(PublicCampaignView, { campaign: { ...syntheticPublicCampaign, benefit: null }, ctas: createElement(PublicCampaignCtas, {}) });
    expect(markup).not.toMatch(/Válida|Vigência|novembro|dezembro/);
    expect(markup).toContain(syntheticPublicCampaign.title);
    expect(markup).toContain("Quero conhecer o Comer Fora");
    expect(markup).toContain("Não tem integração oficial com o iFood");
  });

  it("promoção mantém o prazo como condição da oferta, junto das condições aprovadas", () => {
    const markup = render(PublicCampaignView, { campaign: syntheticPublicCampaign });
    expect(markup).toMatch(/<li>Uma sobremesa por mesa<\/li>[\s\S]*<li>Promoção válida de [^<]+ \(horário de Brasília\)\.<\/li>/);
  });
});

describe("landing com restaurante da sessão", () => {
  beforeEach(() => { Object.assign(session, { user: null, name: null, fail: false }); });
  const landing = async (sessao?: string) => {
    const { default: HomePage } = await import("@/app/page");
    return renderToStaticMarkup(await HomePage({ searchParams: Promise.resolve({ sessao }) }));
  };

  it("sem sessão ou sem perfil mantém o cadastro atual", async () => {
    expect(await landing()).toContain("Começar agora");
    session.user = { id: "owner" };
    const markup = await landing();
    expect(markup).toContain("Começar agora");
    expect(markup).not.toContain("Continuar com");
  });

  it("com perfil oferece continuar com o nome do restaurante e editar como ação secundária", async () => {
    Object.assign(session, { user: { id: "owner" }, name: "Bistrô Teste" });
    const markup = await landing();
    expect(markup).toMatch(/<a class="button-primary[^"]*" href="\/painel">Continuar com Bistrô Teste/);
    expect(markup).toMatch(/href="\/meu-restaurante">Editar perfil</);
    expect(markup).not.toContain("Começar agora");
  });

  it("falha na leitura ou mensagem de sessão volta ao início padrão", async () => {
    session.fail = true;
    expect(await landing()).toContain("Começar agora");
    Object.assign(session, { fail: false, user: { id: "owner" }, name: "Bistrô Teste" });
    expect(await landing("necessaria")).toContain("Começar agora");
  });
});
