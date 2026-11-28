import { describe, expect, it, vi } from "vitest";
import { CampaignReviewWorkspace } from "@/components/campaign-review-workspace";
import { OrganicReviewChecklist } from "@/components/organic-review-checklist";
import { PromotionalConditionsFields } from "@/components/promotional-conditions-fields";
import { blockerMessage } from "@/lib/campaign-ui/labels";
import {
  initialPromoValues, isComplete, parseCurrencyToCents, parsePositiveInteger, promoFieldStatus, toPromoInput,
} from "@/lib/campaign-ui/promotional-form";
import { syntheticConfirmedPromoReview, syntheticDraftReview, syntheticOrganicDraftReview } from "@/app/previa/_fixtures";
import { buttonAttributes, isDisabled, render } from "./helpers/markup";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const approve = async () => ({ ok: true as const });
const suggestionView = syntheticDraftReview.promotionalConditions!;
const confirmedView = syntheticConfirmedPromoReview.promotionalConditions!;

describe("valores monetários e quantidades", () => {
  it("converte reais em centavos inteiros sem aceitar formatos ambíguos", () => {
    expect(parseCurrencyToCents("12,50")).toBe(1250);
    expect(parseCurrencyToCents("12,5")).toBe(1250);
    expect(parseCurrencyToCents("12")).toBe(1200);
    expect(parseCurrencyToCents("1.234,56")).toBe(123456);
    expect(parseCurrencyToCents("0,00")).toBe(0);
    for (const invalid of ["", "12.5", "1.23", "-1", "abc", "12,345", "1,2,3"]) expect(parseCurrencyToCents(invalid)).toBeNull();
  });

  it("aceita somente quantidade inteira positiva", () => {
    expect(parsePositiveInteger("80")).toBe(80);
    for (const invalid of ["0", "-3", "1,5", "1.5", ""]) expect(parsePositiveInteger(invalid)).toBeNull();
  });
});

describe("estado do formulário promocional", () => {
  it("parte da sugestão da IA como pendente e deixa custos e quantidades vazios", () => {
    const values = initialPromoValues(suggestionView);
    expect(values).toMatchObject({ mechanic: "COURTESY", audience: "COMPANION", suggestionConfirmed: false,
      unitCost: "", maxQuantity: "", additionalCosts: "", noAdditionalCosts: false, budgetCap: "", applicableDays: [] });
    const status = promoFieldStatus(values);
    expect(status).toMatchObject({ mechanic: "pending", audience: "pending", benefitDescription: "pending", conditions: "pending",
      applicableDays: "incomplete", unitCost: "incomplete", maxQuantity: "incomplete", additionalCosts: "incomplete", budgetCap: "incomplete" });
    expect(isComplete(status)).toBe(false);
  });

  it("não completa valores desconhecidos ao enviar", () => {
    const input = toPromoInput(initialPromoValues(suggestionView));
    expect(input).toMatchObject({ unitCostCents: null, maxQuantity: null, additionalCostsCents: null, budgetCapCents: null, applicableDays: [] });
  });

  it("restaura condições confirmadas, incluindo ausência declarada de custos adicionais", () => {
    const values = initialPromoValues(confirmedView);
    expect(values).toMatchObject({ unitCost: "12,50", maxQuantity: "80", budgetCap: "1000,00", noAdditionalCosts: true, suggestionConfirmed: true });
    expect(isComplete(promoFieldStatus(values))).toBe(true);
    expect(toPromoInput(values)).toMatchObject({ unitCostCents: 1250, additionalCostsCents: 0, budgetCapCents: 100000, applicableDays: ["TUE", "WED", "THU", "FRI"] });
  });

  it("marca formato inválido sem tratá-lo como incompleto", () => {
    const values = { ...initialPromoValues(confirmedView), unitCost: "12.5", maxQuantity: "0" };
    expect(promoFieldStatus(values)).toMatchObject({ unitCost: "invalid", maxQuantity: "invalid" });
  });
});

describe("formulário de condições promocionais", () => {
  it("diferencia visualmente sugestão, incompleto e inválido, com texto e aria", () => {
    const values = { ...initialPromoValues(suggestionView), budgetCap: "abc" };
    const markup = render(PromotionalConditionsFields, { values, onChange: () => {}, windowSummary: "28 nov a 12 dez" });
    expect(markup).toContain("Sugerido pela IA · confirmar");
    expect(markup).toContain('data-status="incomplete"');
    expect(markup).toContain('data-status="invalid"');
    expect(markup).toMatch(/<input[^>]*aria-invalid="true"[^>]*value="abc"/);
    expect(markup).toContain("4 sugestões a confirmar");
    expect(markup).toContain("1 campo inválido");
    expect(markup).toContain("esta tela não soma nem estima valores");
    for (const label of ["Mecânica promocional", "Público-alvo", "Descrição do benefício", "Condições de utilização",
      "Dias em que o benefício vale", "Custo unitário do benefício", "Quantidade máxima", "Custos adicionais", "Teto de orçamento autorizado"]) {
      expect(markup).toContain(label);
    }
  });

  it("associa cada campo ao seu rótulo e estado", () => {
    const markup = render(PromotionalConditionsFields, { values: initialPromoValues(suggestionView), onChange: () => {}, windowSummary: "x" });
    const unitCostId = markup.match(/<label for="([^"]+-unitCost)">/)?.[1];
    expect(unitCostId).toBeTruthy();
    expect(markup).toMatch(new RegExp(`<input[^>]*id="${unitCostId}"[^>]*aria-describedby="${unitCostId}-status ${unitCostId}-help"`));
    expect(markup).toContain(`id="${unitCostId}-status"`);
  });
});

describe("revisão de proposta promocional", () => {
  it("com condições pendentes, fica em Revisar condições e não permite aprovar", () => {
    const markup = render(CampaignReviewWorkspace, { review: syntheticDraftReview, onApprove: approve });
    expect(markup).toMatch(/<li aria-current="step"><span class="step-index">2<\/span>Revisar condições/);
    expect(isDisabled(markup, "Aprovar e publicar versão 2")).toBe(true);
    expect(markup).toContain("Complete, confirme e salve as condições promocionais antes de aprovar.");
  });

  it("com condições salvas e completas, pede as confirmações explícitas; bloqueio do servidor continua valendo", () => {
    const ready = render(CampaignReviewWorkspace, { review: syntheticConfirmedPromoReview, onApprove: approve });
    expect(ready).toMatch(/<li aria-current="step"><span class="step-index">2<\/span>Revisar condições/);
    expect(ready).toContain("Confirmações da versão 3");
    expect(ready).toContain("A campanha gera gasto incremental para o restaurante?");
    expect(ready).not.toMatch(/<input type="radio"[^>]*checked=""/);
    expect(ready).toContain("0 de 4 respostas registradas");
    expect(isDisabled(ready, "Aprovar e publicar versão 3")).toBe(true);
    expect(ready).toContain("Marque as confirmações e responda sobre gasto incremental da versão 3.");
    const blocked = render(CampaignReviewWorkspace, {
      review: { ...syntheticConfirmedPromoReview, approvalBlockers: ["PENDING_CONFIRMATIONS"] }, onApprove: approve,
    });
    expect(isDisabled(blocked, "Aprovar e publicar versão 3")).toBe(true);
    expect(blocked).toContain(blockerMessage("PENDING_CONFIRMATIONS"));
  });

  it("sem condições estruturadas disponíveis, informa e não habilita aprovação", () => {
    const markup = render(CampaignReviewWorkspace, { review: { ...syntheticDraftReview, promotionalConditions: null }, onApprove: approve });
    expect(markup).toContain("As condições estruturadas desta proposta ainda não estão disponíveis.");
    expect(isDisabled(markup, "Aprovar e publicar versão 2")).toBe(true);
  });
});

describe("revisão de campanha orgânica", () => {
  it("exige as quatro confirmações da versão exibida, sem tratá-las como aprovação", () => {
    const markup = render(CampaignReviewWorkspace, { review: syntheticOrganicDraftReview, onApprove: approve });
    expect(markup).toContain("Confirmações da versão 1");
    for (const label of ["Recursos operacionais disponíveis", "Sem gastos incrementais", "Conteúdo e orientações revisados", "Vigência revisada"]) {
      expect(markup).toContain(label);
    }
    expect(markup).toContain("Marcar estes itens não aprova a campanha.");
    expect(markup).toContain("0 de 4 confirmações marcadas");
    expect(isDisabled(markup, "Aprovar e publicar versão 1")).toBe(true);
    expect(markup).toContain("Marque as 4 confirmações da versão 1.");
    expect(markup).not.toContain("Condições finais da promoção");
  });

  it("checklist marcado não envia nada sozinho e pode ser bloqueado por alterações não salvas", () => {
    const all = { resourcesConfirmed: true, noIncrementalCost: true, contentReviewed: true, windowReviewed: true };
    const markup = render(OrganicReviewChecklist, { version: 4, value: all, onChange: () => {} });
    expect(markup).toContain("4 de 4 confirmações marcadas");
    expect(markup).not.toContain("<button");
    const locked = render(OrganicReviewChecklist, { version: 4, value: all, onChange: () => {}, disabledReason: "Salve primeiro." });
    expect(locked).toMatch(/<fieldset[^>]*disabled=""/);
    expect(locked).toContain("Salve primeiro.");
  });
});

describe("bloqueios do servidor", () => {
  it("traduz códigos conhecidos e preserva textos", () => {
    expect(blockerMessage("NOT_ELIGIBLE")).toContain("participação no Comer Fora");
    expect(blockerMessage("Texto livre do servidor.")).toBe("Texto livre do servidor.");
    expect(buttonAttributes(render(CampaignReviewWorkspace, { review: syntheticOrganicDraftReview }), "Salvar nova versão")).toContain('disabled=""');
  });
});
