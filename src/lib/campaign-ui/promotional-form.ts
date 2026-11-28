// Estado do formulário de condições promocionais. Somente formatação e completude de campos:
// nenhuma regra comercial, cálculo de exposição ou autorização. O backend valida e decide.
import type {
  PromotionalAudience, PromotionalConditionsInput, PromotionalConditionsView, PromotionalMechanic, Weekday,
} from "./view-models";

export const weekdays: Weekday[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
export const mechanics: PromotionalMechanic[] = ["DISCOUNT", "COURTESY", "TWO_FOR_ONE", "COMBO", "TASTING"];
export const audiences: PromotionalAudience[] = ["GENERAL", "COMPANION", "RETURNING"];

const TEXT_LIMIT = 500;
const MAX_CENTS = 2_147_483_647;
/** Limites do contrato FinalTerms do backend; a validação definitiva continua no servidor. */
export const MAX_CONDITIONS = 4;
export const MAX_QUANTITY = 1_000_000;

export type PromoFormValues = {
  mechanic: PromotionalMechanic | ""; audience: PromotionalAudience | "";
  benefitDescription: string; conditions: string; applicableDays: Weekday[];
  unitCost: string; maxQuantity: string; additionalCosts: string; noAdditionalCosts: boolean; budgetCap: string;
  /** Percentual de desconto (ex.: "15" ou "12,5"); exigido apenas em DISCOUNT. */
  discountPercent: string;
  /** Preço final do combo em reais; exigido apenas em COMBO. */
  comboPrice: string;
  suggestionConfirmed: boolean;
};

export type PromoField = "mechanic" | "audience" | "benefitDescription" | "conditions" | "applicableDays"
  | "unitCost" | "maxQuantity" | "additionalCosts" | "budgetCap" | "discountPercent" | "comboPrice";
/** complete: preenchido; incomplete: vazio; invalid: formato inválido; pending: sugestão da IA ainda não confirmada. */
export type FieldStatus = "complete" | "incomplete" | "invalid" | "pending";

const centsToInput = (cents: number | null) => cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",");

/** Valores iniciais: condições já confirmadas, ou a sugestão da IA nos campos descritivos. Valores desconhecidos ficam vazios. */
export function initialPromoValues(view: PromotionalConditionsView): PromoFormValues {
  const { confirmed, suggestion } = view;
  if (confirmed) return {
    mechanic: confirmed.mechanic ?? "", audience: confirmed.audience ?? "",
    benefitDescription: confirmed.benefitDescription ?? "", conditions: confirmed.conditions.join("\n"),
    applicableDays: confirmed.applicableDays,
    unitCost: centsToInput(confirmed.unitCostCents),
    maxQuantity: confirmed.maxQuantity === null ? "" : String(confirmed.maxQuantity),
    noAdditionalCosts: confirmed.additionalCostsCents === 0,
    additionalCosts: confirmed.additionalCostsCents ? centsToInput(confirmed.additionalCostsCents) : "",
    budgetCap: centsToInput(confirmed.budgetCapCents),
    discountPercent: confirmed.discountBps === undefined ? "" : bpsToInput(confirmed.discountBps),
    comboPrice: confirmed.comboPriceCents === undefined ? "" : centsToInput(confirmed.comboPriceCents),
    suggestionConfirmed: true,
  };
  return {
    mechanic: suggestion.mechanic ?? "", audience: suggestion.audience ?? "",
    benefitDescription: suggestion.description, conditions: suggestion.conditions.join("\n"),
    applicableDays: [], unitCost: "", maxQuantity: "", additionalCosts: "", noAdditionalCosts: false, budgetCap: "",
    discountPercent: "", comboPrice: "",
    suggestionConfirmed: false,
  };
}

/** "1.234,56", "1234,5" ou "12" → centavos inteiros. Retorna null para formato inválido. */
export function parseCurrencyToCents(value: string): number | null {
  const text = value.trim();
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(text)) return null;
  const [integer, decimal = ""] = text.replace(/\./g, "").split(",");
  const cents = Number(integer) * 100 + Number(decimal.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= MAX_CENTS ? cents : null;
}

export function parsePositiveInteger(value: string): number | null {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  return number > 0 && number <= MAX_CENTS ? number : null;
}

/** "15", "12,5" ou "12,25" (%) → pontos-base inteiros entre 1 e 10.000. Retorna null para formato inválido. */
export function parsePercentToBps(value: string): number | null {
  const text = value.trim().replace(/\s*%$/, "");
  if (!/^\d{1,3}(,\d{1,2})?$/.test(text)) return null;
  const [integer, decimal = ""] = text.split(",");
  const bps = Number(integer) * 100 + Number(decimal.padEnd(2, "0"));
  return bps >= 1 && bps <= 10_000 ? bps : null;
}

function bpsToInput(bps: number): string {
  return (bps / 100).toFixed(2).replace(/\.?0+$/, "").replace(".", ",");
}

export function conditionLines(value: string): string[] {
  return value.split("\n").map((line) => line.trim()).filter(Boolean);
}

export function promoFieldStatus(values: PromoFormValues): Record<PromoField, FieldStatus> {
  const suggested = (filled: boolean): FieldStatus => !filled ? "incomplete" : values.suggestionConfirmed ? "complete" : "pending";
  const money = (text: string): FieldStatus => !text.trim() ? "incomplete" : parseCurrencyToCents(text) === null ? "invalid" : "complete";
  const lines = conditionLines(values.conditions);
  return {
    mechanic: suggested(values.mechanic !== ""),
    audience: suggested(values.audience !== ""),
    benefitDescription: values.benefitDescription.trim().length > TEXT_LIMIT ? "invalid" : suggested(Boolean(values.benefitDescription.trim())),
    conditions: lines.length > MAX_CONDITIONS || lines.some((line) => line.length > TEXT_LIMIT) ? "invalid" : suggested(lines.length > 0),
    applicableDays: values.applicableDays.length ? "complete" : "incomplete",
    unitCost: money(values.unitCost),
    maxQuantity: !values.maxQuantity.trim() ? "incomplete" : parseQuantity(values.maxQuantity) === null ? "invalid" : "complete",
    additionalCosts: values.noAdditionalCosts ? "complete" : money(values.additionalCosts),
    budgetCap: money(values.budgetCap),
    // Parâmetros exigidos apenas pela mecânica correspondente; nas demais não se aplicam.
    discountPercent: values.mechanic !== "DISCOUNT" ? "complete"
      : !values.discountPercent.trim() ? "incomplete" : parsePercentToBps(values.discountPercent) === null ? "invalid" : "complete",
    comboPrice: values.mechanic !== "COMBO" ? "complete" : money(values.comboPrice),
  };
}

function parseQuantity(value: string): number | null {
  const quantity = parsePositiveInteger(value);
  return quantity !== null && quantity <= MAX_QUANTITY ? quantity : null;
}

export function hasInvalid(statuses: Record<PromoField, FieldStatus>): boolean {
  return Object.values(statuses).includes("invalid");
}
export function isComplete(statuses: Record<PromoField, FieldStatus>): boolean {
  return Object.values(statuses).every((status) => status === "complete");
}

/** Converte o formulário em valores de envio. Campos vazios ou inválidos seguem como null. */
export function toPromoInput(values: PromoFormValues): PromotionalConditionsInput {
  const discountBps = parsePercentToBps(values.discountPercent);
  const comboPriceCents = parseCurrencyToCents(values.comboPrice);
  return {
    mechanic: values.mechanic || null, audience: values.audience || null,
    benefitDescription: values.benefitDescription.trim() || null, conditions: conditionLines(values.conditions),
    applicableDays: weekdays.filter((day) => values.applicableDays.includes(day)),
    unitCostCents: parseCurrencyToCents(values.unitCost),
    maxQuantity: parseQuantity(values.maxQuantity),
    additionalCostsCents: values.noAdditionalCosts ? 0 : parseCurrencyToCents(values.additionalCosts),
    budgetCapCents: parseCurrencyToCents(values.budgetCap),
    suggestionConfirmed: values.suggestionConfirmed, noAdditionalCosts: values.noAdditionalCosts,
    ...(values.mechanic === "DISCOUNT" && discountBps !== null ? { discountBps } : {}),
    ...(values.mechanic === "COMBO" && comboPriceCents !== null ? { comboPriceCents } : {}),
  };
}

export function samePromoValues(a: PromoFormValues, b: PromoFormValues): boolean {
  return JSON.stringify({ ...a, applicableDays: [...a.applicableDays].sort() })
    === JSON.stringify({ ...b, applicableDays: [...b.applicableDays].sort() });
}
