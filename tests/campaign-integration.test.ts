import { describe, expect, it, vi } from "vitest";
import { CampaignReviewWorkspace } from "@/components/campaign-review-workspace";
import { PromotionalConditionsFields } from "@/components/promotional-conditions-fields";
import {
  approveCampaignSchema, campaignVersionSchema, finalTermsSchema, promotionalConditionsSchema, saveCampaignSchema, toFinalTerms,
  type CampaignError,
} from "@/lib/campaigns/contracts";
import { blockerMessage, failureMessage } from "@/lib/campaign-ui/labels";
import { initialPromoValues, parsePercentToBps, promoFieldStatus, toPromoInput, type PromoFormValues } from "@/lib/campaign-ui/promotional-form";
import {
  approvalScope, buildApproveInput, buildSaveInput, buildVersionInput, nextApprovalKey, reviewContext, toActionOutcome, toReviewView,
} from "@/lib/campaign-ui/review-adapter";
import { backendOrganicReview, backendPromoReview, campaignId, profileUpdatedAt } from "./helpers/backend-review";
import { isDisabled, render } from "./helpers/markup";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const context = reviewContext(backendOrganicReview);
const texts = { title: "Título", message: "Mensagem", placement: "Caixa", staffGuidance: "Orientar", startsAt: "2026-11-28T08:00:00-03:00", endsAt: "2026-12-05T08:00:00-03:00" };
const all = { contentReviewed: true, resourcesConfirmed: true, windowReviewed: true } as const;

describe("adaptador da revisão", () => {
  it("usa ID, versão e perfil da leitura e não expõe slug, termos brutos ou dados internos às props", () => {
    expect(context).toEqual({ campaignId, version: 1, profileUpdatedAt });
    const view = toReviewView(backendPromoReview);
    expect(view.approvalBlockers).toEqual(["PENDING_CONFIRMATIONS", "PROFILE_CHANGED"]);
    expect(view.content.promotionProposal).toEqual({ description: "Sobremesa de cortesia", proposedConditions: ["Uma por mesa"] });
    expect(JSON.stringify(view)).not.toMatch(/slug|finalTerms|canConfirm|profileUpdatedAt|benefitTypes|missingConfirmations/);
  });

  it("monta envelopes aceitos pelos schemas do backend", () => {
    expect(saveCampaignSchema.safeParse(buildSaveInput(context, texts, 1)).success).toBe(true);
    const approve = buildApproveInput(context, 1, { ...all, noIncrementalCost: true }, crypto.randomUUID());
    expect(approveCampaignSchema.safeParse(approve).success).toBe(true);
    expect(approve).toMatchObject({ accepted: true, version: 1, expectedProfileUpdatedAt: profileUpdatedAt, confirmations: { windowReviewed: true } });
    expect(campaignVersionSchema.safeParse(buildVersionInput(context)).success).toBe(true);
  });

  it("só envia condições promocionais confirmadas e nunca converte desconhecido em zero", () => {
    const unconfirmed = toPromoInput(initialPromoValues(backendPromoReview.promotionalConditions!));
    expect(buildSaveInput(context, { ...texts, promotionalConditions: unconfirmed }, 1).edits).not.toHaveProperty("promotionalConditions");
    const confirmed = { ...unconfirmed, suggestionConfirmed: true };
    const input = buildSaveInput(context, { ...texts, promotionalConditions: confirmed }, 1);
    expect(input.edits.promotionalConditions).toMatchObject({ unitCostCents: null, maxQuantity: null, additionalCostsCents: null, budgetCapCents: null });
    expect(saveCampaignSchema.safeParse(input).success).toBe(true);
  });

  it("resposta inesperada do servidor nunca vira sucesso", () => {
    expect(toActionOutcome({ ok: true, data: { version: 2, state: "DRAFT", slug: "x", at: null } })).toEqual({ ok: true });
    expect(toActionOutcome({ ok: false, code: "OVERLAP" })).toEqual({ ok: false, code: "OVERLAP" });
    expect(toActionOutcome(undefined)).toEqual({ ok: false, code: "PERSISTENCE_FAILED" });
    expect(toActionOutcome({} as never)).toEqual({ ok: false, code: "PERSISTENCE_FAILED" });
  });

  it("reaproveita a chave de aprovação na mesma versão e perfil e troca quando a versão muda", () => {
    const generate = vi.fn(() => crypto.randomUUID());
    const first = nextApprovalKey(null, approvalScope(context, 1), generate);
    expect(nextApprovalKey(first, approvalScope(context, 1), generate)).toBe(first);
    expect(nextApprovalKey(first, approvalScope(context, 2), generate).key).not.toBe(first.key);
    expect(nextApprovalKey(first, approvalScope({ ...context, profileUpdatedAt: "2026-11-27T10:00:00.000Z" }, 1), generate).key).not.toBe(first.key);
    expect(generate).toHaveBeenCalledTimes(3);
  });
});

describe("formulário promocional no contrato definitivo", () => {
  const complete = (overrides: Partial<PromoFormValues>): PromoFormValues => ({
    ...initialPromoValues(backendPromoReview.promotionalConditions!), suggestionConfirmed: true, applicableDays: ["TUE"],
    unitCost: "12,50", maxQuantity: "80", additionalCosts: "", noAdditionalCosts: true, budgetCap: "1000,00", ...overrides,
  });

  it("exige percentual em desconto e preço em combo, sem preencher valores", () => {
    expect(promoFieldStatus(complete({ mechanic: "DISCOUNT" })).discountPercent).toBe("incomplete");
    expect(promoFieldStatus(complete({ mechanic: "DISCOUNT", discountPercent: "150" })).discountPercent).toBe("invalid");
    expect(promoFieldStatus(complete({ mechanic: "COMBO" })).comboPrice).toBe("incomplete");
    expect(promoFieldStatus(complete({ mechanic: "COURTESY" })).discountPercent).toBe("complete");
    expect(toPromoInput(complete({ mechanic: "DISCOUNT" }))).not.toHaveProperty("discountBps");
    expect(parsePercentToBps("12,5")).toBe(1250);
    expect(parsePercentToBps("0")).toBeNull();
  });

  it("gera condições completas aceitas por FinalTerms e descarta parâmetros de outra mecânica", () => {
    const discount = toPromoInput(complete({ mechanic: "DISCOUNT", discountPercent: "15", comboPrice: "30,00" }));
    expect(discount).toMatchObject({ discountBps: 1500 });
    expect(discount).not.toHaveProperty("comboPriceCents");
    const parsed = promotionalConditionsSchema.parse({ ...discount, suggestionConfirmed: true });
    expect(finalTermsSchema.safeParse(toFinalTerms(parsed)).success).toBe(true);
    const combo = toPromoInput(complete({ mechanic: "COMBO", comboPrice: "39,90" }));
    expect(combo).toMatchObject({ comboPriceCents: 3990 });
    expect(finalTermsSchema.safeParse(toFinalTerms(promotionalConditionsSchema.parse({ ...combo, suggestionConfirmed: true }))).success).toBe(true);
  });

  it("respeita os limites do backend: até 4 condições e 1.000.000 utilizações", () => {
    expect(promoFieldStatus(complete({ conditions: "a\nb\nc\nd\ne" })).conditions).toBe("invalid");
    expect(promoFieldStatus(complete({ maxQuantity: "1000001" })).maxQuantity).toBe("invalid");
    expect(promoFieldStatus(complete({ maxQuantity: "1000000" })).maxQuantity).toBe("complete");
  });

  it("mostra o campo de percentual só para desconto e a exposição apenas quando calculada pelo servidor", () => {
    const discount = render(PromotionalConditionsFields, { values: complete({ mechanic: "DISCOUNT" }), onChange: () => {}, windowSummary: "x" });
    expect(discount).toContain("Percentual de desconto");
    expect(discount).not.toContain("Preço do combo");
    expect(discount).toContain("Indisponível até que custo unitário");
    const withExposure = render(PromotionalConditionsFields, { values: complete({}), onChange: () => {}, windowSummary: "x", savedExposureCents: 100000 });
    expect(withExposure).toMatch(/R\$\s?1\.000,00/);
  });
});

describe("revisão conectada", () => {
  const save = async () => ({ ok: true as const });

  it("permite registrar a primeira revisão sem alteração artificial", () => {
    const markup = render(CampaignReviewWorkspace, { review: toReviewView(backendOrganicReview), onSave: save, onApprove: save });
    expect(isDisabled(markup, "Registrar revisão sem alterações")).toBe(false);
    expect(markup).toContain(blockerMessage("PROFILE_CHANGED"));
    expect(markup).toMatch(/<li aria-current="step"><span class="step-index">3<\/span>Salvar versão/);
    expect(isDisabled(markup, "Aprovar e publicar versão 1")).toBe(true);
  });

  it("versão já revisada não oferece salvamento vazio", () => {
    const markup = render(CampaignReviewWorkspace, { review: { ...toReviewView(backendOrganicReview), approvalBlockers: [] }, onSave: save });
    expect(isDisabled(markup, "Salvar nova versão")).toBe(true);
  });
});

describe("mensagens dos códigos do backend", () => {
  const codes: CampaignError[] = ["UNAUTHORIZED", "NOT_FOUND", "VALIDATION_FAILED", "VERSION_CONFLICT", "VERSION_MISMATCH", "NOT_EDITABLE",
    "PENDING_CONFIRMATIONS", "PROFILE_CHANGED", "NOT_ELIGIBLE", "BUDGET_EXCEEDED", "INVALID_WINDOW", "OVERLAP", "IDEMPOTENCY_CONFLICT", "NOT_LIVE", "PERSISTENCE_FAILED"];
  it("todos têm mensagem própria, sem sucesso e sem detalhes técnicos", () => {
    const generic = failureMessage("ALGO_NOVO");
    for (const code of codes) {
      const message = failureMessage(code);
      expect(message, code).not.toBe(generic);
      expect(message, code).not.toMatch(/sucesso|SQL|RPC|banco|_/i);
    }
    expect(failureMessage("NETWORK")).toContain("sem duplicar");
  });
});
