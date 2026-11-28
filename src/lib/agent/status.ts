import { z } from "zod";

export const failureCode = z.enum([
  "UNAUTHORIZED", "PROFILE_REQUIRED", "PROFILE_CHANGED", "IDEMPOTENCY_CONFLICT", "RATE_LIMITED",
  "PROFILE_RATE_LIMITED", "GLOBAL_RATE_LIMITED", "PROVIDER_RATE_LIMITED",
  "PROVIDER_UNAVAILABLE", "PROVIDER_TIMEOUT", "INVALID_TOOL_OUTPUT", "PERSISTENCE_FAILED", "CONFIGURATION_REQUIRED", "INVALID_REQUEST",
]);
export type FailureCode = z.infer<typeof failureCode>;
// Presentation-only metadata for the immediate response. Never persisted or inferred from error_code.
export const analysisFailureCategory = z.enum(["provider_tool_use", "schema", "commercial_safety"]);
export type AnalysisFailureCategory = z.infer<typeof analysisFailureCategory>;
export type RunResponse = { state: "COMPLETED" | "RUNNING" } | { state: "FAILED"; code: FailureCode; failureCategory?: AnalysisFailureCategory };

export const failureMessages: Record<FailureCode, string> = {
  UNAUTHORIZED: "Sua sessão expirou. Volte ao início para acessar o restaurante.",
  PROFILE_REQUIRED: "Conclua o cadastro do restaurante antes de gerar uma análise.",
  PROFILE_CHANGED: "O perfil mudou durante a análise. Gere uma nova análise com os dados atuais.",
  IDEMPOTENCY_CONFLICT: "Os dados desta solicitação mudaram. Inicie uma nova análise.",
  RATE_LIMITED: "O limite temporário de análises foi atingido. Aguarde e tente novamente.",
  PROFILE_RATE_LIMITED: "Este restaurante atingiu o limite temporário de análises. Aguarde para tentar novamente.",
  GLOBAL_RATE_LIMITED: "O limite temporário de análises da aplicação foi atingido. Aguarde para tentar novamente.",
  PROVIDER_RATE_LIMITED: "O serviço de IA atingiu um limite temporário de uso. Aguarde para tentar novamente.",
  PROVIDER_UNAVAILABLE: "O serviço de IA está indisponível. Tente novamente mais tarde.",
  PROVIDER_TIMEOUT: "A análise excedeu o tempo limite. Você pode tentar novamente.",
  INVALID_TOOL_OUTPUT: "Não foi possível concluir a análise. Tente novamente mais tarde.",
  PERSISTENCE_FAILED: "Não foi possível confirmar o resultado agora. Confira a página antes de tentar novamente.",
  CONFIGURATION_REQUIRED: "A configuração do serviço de análise está incompleta.",
  INVALID_REQUEST: "A solicitação é inválida. Recarregue a página e tente novamente.",
};

const analysisFailureMessages: Record<AnalysisFailureCategory, string> = {
  provider_tool_use: "O serviço de IA não conseguiu concluir a análise estruturada. Nenhum novo diagnóstico ou campanha foi gerado.",
  schema: "A IA retornou uma resposta incompatível com o formato esperado. O sistema não salvou um resultado inválido.",
  commercial_safety: "A proposta não passou pelas verificações comerciais. O sistema identificou informações que não puderam ser validadas com segurança. Nenhum novo resultado foi salvo.",
};

export function analysisFailureMessage(code: FailureCode, category?: unknown): string {
  const parsed = analysisFailureCategory.safeParse(category);
  return code === "INVALID_TOOL_OUTPUT" && parsed.success
    ? analysisFailureMessages[parsed.data] : failureMessages[code];
}
