import type {
  CallToAction, CampaignDisplayStatus, CampaignKind, EventOrigin, OrganicConfirmations, PromotionalAudience, PromotionalMechanic, PublicAvailability, Weekday,
} from "./view-models";
import type { promotionalConfirmationKeys } from "./view-models";

// Somente apresentação: rótulos, formatação e mensagens. Nenhuma regra comercial.

export const statusLabels: Record<CampaignDisplayStatus, string> = {
  DRAFT: "Rascunho", SCHEDULED: "Agendada", LIVE: "No ar", EXPIRED: "Expirada", ENDED: "Encerrada",
};
export const statusTones: Record<CampaignDisplayStatus, "draft" | "info" | "success" | "muted" | "ended"> = {
  DRAFT: "draft", SCHEDULED: "info", LIVE: "success", EXPIRED: "muted", ENDED: "ended",
};
export const kindLabels: Record<CampaignKind, string> = {
  ORGANIC: "Comunicação orgânica", PROMOTIONAL_PROPOSAL: "Proposta promocional",
};
/** Explica, em uma frase, o que cada tipo de campanha implica para o proprietário. */
export const kindNotes: Record<CampaignKind, string> = {
  ORGANIC: "Comunicação sem benefício, desconto ou custo promocional. Divulga o Comer Fora e o restaurante com recursos existentes.",
  PROMOTIONAL_PROPOSAL: "Proposta com benefício ao cliente. Benefício, condições, quantidade e custo só valem depois da sua confirmação e aprovação.",
};
export const organicConfirmationLabels: Record<keyof OrganicConfirmations, { label: string; help: string }> = {
  resourcesConfirmed: { label: "Recursos operacionais disponíveis", help: "Equipe, espaço e materiais citados no plano existem e podem ser usados durante a vigência." },
  noIncrementalCost: { label: "Sem gastos incrementais", help: "A campanha não exige compra, impressão paga, brinde ou desconto." },
  contentReviewed: { label: "Conteúdo e orientações revisados", help: "Mensagem ao cliente, divulgação no salão e orientação à equipe estão corretas." },
  windowReviewed: { label: "Vigência revisada", help: "As datas de início e fim são adequadas para a operação do restaurante." },
};
export const promotionalConfirmationLabels: Record<(typeof promotionalConfirmationKeys)[number], { label: string; help: string }> = {
  resourcesConfirmed: { label: "Recursos e capacidade confirmados", help: "Equipe, estoque e materiais permitem conceder o benefício na quantidade e nos dias informados." },
  contentReviewed: { label: "Conteúdo, benefício e condições revisados", help: "Mensagem, divulgação no salão, orientação à equipe e condições salvas estão corretas." },
  windowReviewed: { label: "Vigência revisada", help: "As datas de início e fim desta versão são adequadas para a operação do restaurante." },
};
export const incrementalCostOptions: { value: boolean; label: string }[] = [
  { value: false, label: "Sim, a campanha gera os custos declarados nas condições" },
  { value: true, label: "Não, a campanha não gera gasto incremental" },
];

export const mechanicLabels: Record<PromotionalMechanic, string> = {
  DISCOUNT: "Desconto", COURTESY: "Cortesia", TWO_FOR_ONE: "Dois por um", COMBO: "Combo", TASTING: "Degustação",
};
export const audienceLabels: Record<PromotionalAudience, string> = {
  GENERAL: "Clientes em geral", COMPANION: "Clientes com acompanhante", RETURNING: "Clientes que retornam",
};
export const weekdayLabels: Record<Weekday, string> = {
  MON: "Segunda", TUE: "Terça", WED: "Quarta", THU: "Quinta", FRI: "Sexta", SAT: "Sábado", SUN: "Domingo",
};
export const callToActionLabels: Record<CallToAction, string> = {
  COMER_FORA_INTEREST: "Quero conhecer o Comer Fora",
  RETURN_INTENT: "Tenho interesse em retornar ao restaurante",
};
export const originLabels: Record<EventOrigin, string> = {
  LIVE_DEMO: "Registrados na demonstração", SYNTHETIC: "Dados sintéticos",
};
export const availabilityMessages: Record<Exclude<PublicAvailability, "LIVE">, { title: string; body: string }> = {
  NOT_STARTED: { title: "Campanha ainda não iniciada", body: "Esta campanha ainda não está disponível. Volte a partir da data de início." },
  EXPIRED: { title: "Campanha expirada", body: "O período desta campanha terminou." },
  ENDED: { title: "Campanha encerrada", body: "O restaurante encerrou esta campanha." },
};

export const attentionLabels: Record<"REVIEW_PENDING" | "PUBLIC_UNAVAILABLE", string> = {
  REVIEW_PENDING: "Aguarda sua revisão e aprovação",
  PUBLIC_UNAVAILABLE: "Página pública indisponível: o perfil mudou depois da aprovação",
};

export const INTEGRATION_PENDING = "Disponível após a integração com o backend.";

// Mensagens para códigos propostos em contratos da interface. Códigos desconhecidos usam a mensagem genérica.
const failureMessages: Record<string, string> = {
  NOT_FOUND: "Campanha não encontrada. Recarregue a lista de campanhas.",
  IDEMPOTENCY_CONFLICT: "Esta solicitação já foi usada para outra versão. Recarregue e tente novamente.",
  NOT_LIVE: "Esta ação só está disponível enquanto a campanha estiver no ar.",
  PERSISTENCE_FAILED: "Não foi possível salvar agora. Tente novamente em instantes.",
  UNAUTHORIZED: "Sua sessão expirou. Recarregue a página para continuar.",
  VERSION_CONFLICT: "Esta campanha foi alterada em outra janela. Recarregue para revisar a versão atual.",
  VERSION_MISMATCH: "A versão revisada não é mais a atual. Recarregue e revise novamente antes de aprovar.",
  NOT_EDITABLE: "Esta campanha não pode mais ser editada. Para mudar o conteúdo publicado, crie um novo rascunho.",
  VALIDATION_FAILED: "O servidor recusou esta versão. Revise textos, benefício, condições e datas: evite prometer resultados, citar valores no texto livre ou usar uma mecânica não autorizada no perfil.",
  NOT_ELIGIBLE: "O perfil atual não permite publicar esta campanha. Confira participação no Comer Fora e atendimento presencial.",
  PENDING_CONFIRMATIONS: "Ainda há confirmações ou condições pendentes nesta versão. Complete e salve as condições e marque as confirmações antes de aprovar.",
  OVERLAP: "Já existe uma campanha publicada neste período. Ajuste a vigência ou encerre a campanha atual.",
  PROFILE_CHANGED: "O perfil do restaurante mudou desde a revisão. Recarregue e revise novamente.",
  BUDGET_EXCEEDED: "A exposição calculada pelo servidor ou o teto informado ultrapassa o orçamento declarado. Revise custos, quantidade e teto.",
  INVALID_WINDOW: "Revise a vigência: o fim precisa ser posterior ao início e ainda estar no futuro.",
  NETWORK: "Não foi possível confirmar a resposta do servidor. Tente novamente: a mesma solicitação será reaproveitada, sem duplicar a operação.",
  INVALID_VISIT: "Não foi possível validar esta visita. Recarregue a página e tente novamente.",
  UNAVAILABLE: "Esta campanha não está disponível no momento.",
  RATE_LIMITED: "Muitas tentativas em pouco tempo. Aguarde um instante e tente novamente.",
};
export function failureMessage(code: string): string {
  return failureMessages[code] ?? "Não foi possível concluir a operação. Tente novamente.";
}
/** Bloqueio vindo do backend: traduz códigos conhecidos e exibe textos como recebidos. */
// Bloqueios da leitura descrevem o estado da versão, não uma tentativa que falhou.
const blockerMessages: Record<string, string> = {
  PROFILE_CHANGED: "Esta versão ainda não foi revisada com o perfil atual do restaurante. Revise o conteúdo e as datas e salve a revisão para continuar.",
  PENDING_CONFIRMATIONS: "As condições desta versão ainda não estão completas para aprovação. Complete, confirme e salve as condições.",
  NOT_ELIGIBLE: "O perfil atual não permite publicar campanhas. Confira participação no Comer Fora e atendimento presencial em Meu restaurante.",
  INVALID_WINDOW: "A vigência desta versão já terminou. Ajuste as datas e salve uma nova versão.",
};
export function blockerMessage(blocker: string): string {
  return /^[A-Z_]+$/.test(blocker) ? blockerMessages[blocker] ?? failureMessage(blocker) : blocker;
}

const TIME_ZONE = "America/Sao_Paulo";
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE });
const dateOnly = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: TIME_ZONE });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("pt-BR");

const UNAVAILABLE_DATE = "Data indisponível";
function validDate(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}
export function formatDateTime(iso: string): string { const date = validDate(iso); return date ? dateTime.format(date) : UNAVAILABLE_DATE; }
export function formatDate(iso: string): string { const date = validDate(iso); return date ? dateOnly.format(date) : UNAVAILABLE_DATE; }
export function formatPeriod(startsAt: string, endsAt: string): string {
  return `${formatDateTime(startsAt)} a ${formatDateTime(endsAt)}`;
}
export function formatCount(value: number): string { return integer.format(value); }
export function formatRate(value: number | null): string { return value === null ? "Indisponível" : percent.format(value); }
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "Indisponível";
  // Zero só quando o próprio intervalo é zero; frações de minuto não são arredondadas para "0 min".
  if (seconds > 0 && seconds < 60) return "menos de 1 min";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} dias`;
}

// O Brasil não adota horário de verão desde 2019; Brasília é UTC−03:00.
const BRASILIA_OFFSET = "-03:00";
/** ISO com offset → valor de `<input type="datetime-local">` no horário de Brasília. */
export function toBrasiliaInput(iso: string): string {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  return new Date(time - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}
/** Valor de `datetime-local` (horário de Brasília) → ISO com offset explícito, ou null se inválido. */
export function fromBrasiliaInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const iso = `${value}:00${BRASILIA_OFFSET}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/** Aceita somente URLs absolutas http(s) para link e QR. */
export function safePublicUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}
