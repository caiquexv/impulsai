// Apresentação das evidências persistidas em diagnosis.evidence. Somente leitura e formatação:
// o conteúdo salvo não é alterado, nada é inferido e valores fora do formato conhecido aparecem como registrados.
import { formatCents } from "@/lib/commercial/format";
import { promotionalPreferences } from "@/lib/commercial/promotional-preferences";

export type EvidenceKind = "DECLARED" | "SYNTHETIC_DELIVERY" | "PLAYBOOK";
export type EvidenceInput = { kind: EvidenceKind; ref: string; statement: string | null };
export type EvidenceView = { label: string; value: string; source: string; ref: string; recognized: boolean };

export const sourceLabels: Record<EvidenceKind, string> = {
  DECLARED: "Informado pelo restaurante",
  SYNTHETIC_DELIVERY: "Histórico de delivery (dados sintéticos)",
  PLAYBOOK: "Diretriz do playbook comercial",
};
export const strategyLabels: Record<string, string> = {
  S01: "Preparação para adesão", S02: "Divulgação no salão", S03: "Aquisição e descoberta",
  S04: "Demanda em períodos ociosos", S05: "Recorrência e fidelização", S06: "Incentivos promocionais",
  S07: "Crescimento orgânico", S08: "Coleta de informações",
};
export const outcomeLabels: Record<string, string> = {
  PREPARATION: "Preparação para o Comer Fora", NEEDS_INFORMATION: "Informações insuficientes", NO_VIABLE_CAMPAIGN: "Diagnóstico sem campanha viável",
};
export const benefitLabels: Record<string, string> = {
  DISCOUNT: "Desconto", COURTESY: "Cortesia", TWO_FOR_ONE: "Dois por um", COMPANION: "Acompanhantes",
  RETENTION: "Recorrência", COMBO: "Combo", OTHER: "Outro benefício",
};

const yesNo = (yes: string, no: string, unknown: string): Record<string, string> => ({ YES: yes, NO: no, UNKNOWN: unknown });
const enumFields: Record<string, { label: string; values: Record<string, string> }> = {
  "profile.comer_fora": { label: "Participação no Comer Fora", values: yesNo("Sim, participa (declarado pelo proprietário)", "Não participa", "Não informada") },
  "profile.dine_in": { label: "Atendimento presencial no salão", values: yesNo("Sim, atende no salão", "Não atende no salão", "Não informado") },
  "responses.goal": { label: "Objetivo comercial", values: { DEFINED: "Definido pelo proprietário", NEEDS_HELP: "Precisa de ajuda para definir", LOW_DEMAND: "Aumentar o movimento em períodos de baixa demanda", UNANSWERED: "Não respondido" } },
  "responses.difficulties": { label: "Dificuldades", values: { KNOWN: "Informadas pelo proprietário", NOT_IDENTIFIED: "Ainda não identificadas", UNANSWERED: "Não respondido" } },
  "responses.lowDemand": { label: "Períodos de baixo movimento", values: { KNOWN: "Informados pelo proprietário", NOT_IDENTIFIED: "Ainda não identificados", UNANSWERED: "Não respondido" } },
  "responses.dineInTicket": { label: "Tíquete médio no salão", values: { KNOWN: "Informado", UNKNOWN: "Desconhecido", NOT_APPLICABLE: "Não se aplica (sem atendimento no salão)", UNANSWERED: "Não respondido" } },
  "responses.budget": { label: "Orçamento promocional", values: { DEFINED: "Definido", NONE: "Sem orçamento para incentivos", UNDEFINED: "Ainda não definido", UNANSWERED: "Não respondido" } },
  "responses.promotionalPreferences": { label: "Preferências promocionais", values: { DEFINED: "Definidas", NONE: "Não deseja sugestões promocionais", UNDEFINED: "Ainda não definidas", UNCONFIRMED: "Não confirmadas" } },
};
const textFields: Record<string, string> = {
  "profile.name": "Nome do restaurante", "profile.category": "Categoria", "profile.goal": "Objetivo comercial",
  "profile.difficulties": "Dificuldades declaradas", "profile.low_demand": "Períodos de baixo movimento",
  "profile.notes": "Observações do proprietário", "profile.restrictions": "Restrições declaradas",
};
const moneyFields: Record<string, string> = {
  "profile.delivery_ticket_cents": "Tíquete médio no delivery", "profile.dine_in_ticket_cents": "Tíquete médio no salão",
};
const historyLabels: Record<string, string> = {
  orders: "Pedidos no período", lunch_orders: "Pedidos no almoço", repeat_rate_bps: "Clientes com 2 ou mais pedidos",
  rating_tenths: "Avaliação média", weekday_orders: "Pedidos por dia da semana",
};
const weekdays = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const integer = new Intl.NumberFormat("pt-BR");
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const brDate = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : iso;

/** Sem interpretação reconhecida, mostra o texto registrado; estrutura técnica (JSON) não é exibida crua. */
function unrecognized(statement: string | null) {
  const text = statement?.trim();
  if (!text) return "Sem valor registrado";
  return /^[[{]/.test(text) ? "Registro em formato técnico não reconhecido; consulte a referência abaixo." : text;
}
const view = (input: EvidenceInput, label: string, value: string | null): EvidenceView => ({
  label, value: value ?? unrecognized(input.statement), source: sourceLabels[input.kind] ?? "Origem não identificada",
  ref: input.ref, recognized: value !== null,
});

function preferences(statement: string): string | null {
  let parsed: unknown;
  try { parsed = JSON.parse(statement); } catch { return null; }
  const result = promotionalPreferences.safeParse(parsed);
  if (!result.success) return null;
  const value = result.data;
  if (value.status === "NONE") return "Não deseja sugestões promocionais";
  if (value.status === "UNDEFINED") return "Ainda não definidas";
  const types = value.allowedBenefitTypes.map((type) => type === "OTHER" && value.otherDescription
    ? `Outro benefício: ${value.otherDescription}` : benefitLabels[type]);
  return `Aceita considerar: ${types.join(", ")}` + (value.additionalDetails ? `. Detalhes: ${value.additionalDetails}` : "");
}

function history(key: string, statement: string): string | null {
  const match = /^(.+?) (pedidos|pontos-base|décimos) · DELIVERY SYNTHETIC · (\S+) a (\S+)$/u.exec(statement);
  if (!match) return null;
  const [, raw, unit, start, end] = match;
  const period = ` (${brDate(start)} a ${brDate(end)})`;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (key === "weekday_orders" && unit === "pedidos" && Array.isArray(parsed) && parsed.length === 7 && parsed.every(Number.isInteger)) {
    return parsed.map((count, index) => `${weekdays[index]} ${integer.format(count as number)}`).join(" · ") + period;
  }
  if (typeof parsed !== "number" || !Number.isFinite(parsed)) return null;
  if (key === "repeat_rate_bps" && unit === "pontos-base") return `${decimal.format(parsed / 100)}%${period}`;
  if (key === "rating_tenths" && unit === "décimos") return `${decimal.format(parsed / 10)} de 5${period}`;
  if ((key === "orders" || key === "lunch_orders") && unit === "pedidos") return `${integer.format(parsed)} pedidos${period}`;
  return null;
}

/** Converte uma evidência persistida em rótulo e valor legíveis, sem alterar nem completar o registro. */
export function formatEvidence(input: EvidenceInput): EvidenceView {
  const { ref } = input;
  const statement = input.statement?.trim() ?? "";
  if (input.kind === "PLAYBOOK") {
    if (/^S0[1-8]$/.test(ref)) return view(input, `Estratégia: ${strategyLabels[ref]}`, statement || null);
    if (/^(?:R-B\d{2}|O\d{2})$/.test(ref)) return view(input, "Regra comercial", statement || null);
    return view(input, "Diretriz do playbook", null);
  }
  const enumField = enumFields[ref];
  if (enumField) return view(input, enumField.label, Object.hasOwn(enumField.values, statement) ? enumField.values[statement] : null);
  if (textFields[ref]) return view(input, textFields[ref], statement || null);
  if (moneyFields[ref]) return view(input, moneyFields[ref], /^\d{1,10}$/.test(statement) ? formatCents(Number(statement)) : null);
  if (ref === "profile.promotional_preferences") return view(input, "Preferências promocionais", preferences(statement));
  if (ref === "authorizedResources.budgetCents") {
    const cents = /^(\d{1,10}) centavos$/.exec(statement);
    const value = cents ? Number(cents[1]) : null;
    return view(input, "Orçamento promocional declarado",
      value === null ? null : value === 0 ? `${formatCents(0)} (sem orçamento para incentivos)` : formatCents(value));
  }
  if (ref.startsWith("history.") && historyLabels[ref.slice(8)]) {
    const key = ref.slice(8);
    return view(input, `${historyLabels[key]} no delivery`, history(key, statement));
  }
  // Referência desconhecida: mostra o registro como está, sem reinterpretar.
  return view(input, "Informação registrada", null);
}
