import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ctaFollowUps, ctaStateFromOutcome, PublicCampaignCtas, PublicCtaFollowUp } from "@/components/public-campaign-ctas";
import type { PublicCtaType } from "@/lib/campaign-ui/view-models";
import { isDisabled, render } from "./helpers/markup";

const types: PublicCtaType[] = ["COMER_FORA_INTEREST", "RETURN_INTENT"];
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("continuidade dos CTAs públicos", () => {
  it("somente RECORDED e DUPLICATE abrem a continuidade; falhas não simulam sucesso", () => {
    expect(ctaStateFromOutcome({ state: "RECORDED" })).toEqual({ kind: "registered" });
    expect(ctaStateFromOutcome({ state: "DUPLICATE" })).toEqual({ kind: "registered" });
    for (const code of ["INVALID_VISIT", "UNAVAILABLE", "RATE_LIMITED", "UNKNOWN"]) {
      expect(ctaStateFromOutcome({ state: "FAILED", code }).kind).toBe("error");
    }
  });

  it("antes do clique não há continuidade, e renderizar não registra eventos", () => {
    const onRegister = vi.fn(async () => ({ state: "RECORDED" as const }));
    const markup = render(PublicCampaignCtas, { onRegister });
    expect(onRegister).not.toHaveBeenCalled();
    expect(markup).not.toContain("data-follow-up");
    expect(markup).not.toContain("Voltar à campanha");
    for (const type of types) expect(markup).not.toContain(ctaFollowUps[type].title);
  });

  it("Comer Fora: texto prudente, demonstrativo e com retorno à campanha", () => {
    const markup = render(PublicCtaFollowUp, { type: "COMER_FORA_INTEREST", onBack: () => {} });
    const content = text(markup);
    expect(content).toContain("Interesse registrado");
    expect(content).toContain("experiência demonstrativa");
    expect(content).toContain("sem integração oficial com o iFood");
    expect(content).toContain("definidos pelo iFood");
    expect(content).toContain("app do iFood");
    expect(isDisabled(markup, "Voltar à campanha")).toBe(false);
    // Não afirma benefícios, condições, elegibilidade ou relação oficial.
    expect(content).not.toMatch(/desconto|cupom|grátis|gratuito|garant|você (?:ganha|recebe|tem direito)|parceiro oficial|elegível/i);
  });

  it("intenção de retorno: deixa claro que não é reserva, venda ou visita confirmada", () => {
    const content = text(render(PublicCtaFollowUp, { type: "RETURN_INTENT", onBack: () => {} }));
    expect(content).toContain("Intenção de retorno registrada");
    expect(content).toContain("não é uma reserva, compra ou visita confirmada");
    expect(content).toContain("nenhum dado pessoal foi coletado");
    expect(content).toContain("experiência demonstrativa");
    expect(content).toContain("Voltar à campanha");
  });

  it("o painel é acessível: região rotulada pelo título focável", () => {
    for (const type of types) {
      const markup = render(PublicCtaFollowUp, { type, onBack: () => {} });
      expect(markup).toMatch(new RegExp(`<section[^>]*aria-labelledby="public-follow-up-${type}"`));
      expect(markup).toMatch(new RegExp(`<h3[^>]*id="public-follow-up-${type}"[^>]*tabindex="-1"`));
      expect(markup).toContain('type="button"');
    }
  });

  it("o painel é só exibição: não recebe registro de eventos nem cria rota, link ou navegação", () => {
    const source = readFileSync(join(process.cwd(), "src/components/public-campaign-ctas.tsx"), "utf8");
    const panel = source.slice(source.indexOf("export function PublicCtaFollowUp"), source.indexOf("/** Dois sinais distintos"));
    expect(panel).not.toMatch(/onRegister|record|fetch\(|href=|useRouter|router\.|window\.location/);
    expect(source).not.toMatch(/next\/link|next\/navigation|localStorage|sessionStorage/);
    // Nenhuma rota de confirmação acessível por URL direta.
    expect(readdirSync(join(process.cwd(), "src/app/c/[slug]")).sort())
      .toEqual(["actions.ts", "error.tsx", "loading.tsx", "not-found.tsx", "page.tsx"]);
  });
});
