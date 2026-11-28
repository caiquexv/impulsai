import type { AgentInput } from "./context";

export type ProviderResponse = {
  calls: { name?: string; args?: unknown }[];
  finishReason?: string; blockReason?: string;
  tokens?: { prompt?: number; output?: number; thinking?: number; total?: number };
  /** Metadados numéricos de cota do provedor, quando disponíveis e válidos. */
  rateLimit?: Partial<Record<"limitRequests" | "remainingRequests" | "limitTokens" | "remainingTokens" | "resetRequestsMs" | "resetTokensMs", number>>;
};
export type AgentProvider = {
  name?: "gemini" | "groq";
  call(input: AgentInput, correction: string | undefined, signal: AbortSignal,
    maxOutputTokens: number, timeoutMs: number): Promise<ProviderResponse>;
};
export class ProviderUnavailable extends Error {
  readonly status = 503;
  constructor(readonly retryAfterMs?: number) { super("PROVIDER_UNAVAILABLE"); }
}
export function parseRetryAfter(header: string | null) {
  const value = header?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const retryAt = /^[a-z]{3}, .* GMT$/i.test(value) ? Date.parse(value) : NaN;
  return Number.isFinite(retryAt) ? Math.max(0, retryAt - Date.now()) : undefined;
}
