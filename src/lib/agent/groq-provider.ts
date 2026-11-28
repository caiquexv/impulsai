import "server-only";

import { z } from "zod";
import { type AgentInput } from "./context";
import { systemInstruction } from "./guidelines";
import { toolDeclarations } from "./schemas";
import { availableToolNames } from "./rules";
import { parseRetryAfter } from "./provider-contract";

export const groqModel = "openai/gpt-oss-120b";

export function groqToolChoice(tools: readonly { name: string }[]) {
  return tools.length === 1
    ? { type: "function" as const, function: { name: tools[0].name } }
    : "required" as const;
}
const diagnosisInstruction = "Ao usar save_diagnosis, gere diagnosis, strategy, plan e outcome conforme o schema; para esclarecer restrições use outcome NEEDS_INFORMATION.";
const httpDiagnosticSchema = z.object({
  providerCode: z.enum(["tool_use_failed", "model_not_found", "context_length_exceeded", "rate_limit_exceeded", "OTHER"]).catch("OTHER"),
  providerType: z.enum(["invalid_request_error", "authentication_error", "permission_error", "rate_limit_error", "server_error", "OTHER"]).catch("OTHER"),
  parameter: z.enum(["model", "messages", "tools", "tool_choice", "parallel_tool_calls", "reasoning_effort", "max_completion_tokens", "OTHER"]).catch("OTHER"),
});
type GroqHttpDiagnostic = z.infer<typeof httpDiagnosticSchema> & {
  bodyFormat: "JSON" | "NON_JSON" | "TOO_LARGE" | "UNREADABLE";
  failedGenerationPresent: boolean | null;
};

// Só enums permitidos saem desta função. message e failed_generation nunca são copiados.
async function readHttpDiagnostic(response: Response): Promise<GroqHttpDiagnostic> {
  const unknown = { ...httpDiagnosticSchema.parse({}), failedGenerationPresent: null };
  const reader = response.body?.getReader();
  if (!reader) return { ...unknown, bodyFormat: "NON_JSON" };
  try {
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16_384) return { ...unknown, bodyFormat: "TOO_LARGE" };
      chunks.push(value);
    }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { return { ...unknown, bodyFormat: "NON_JSON" }; }
    const error = body && typeof body === "object" && "error" in body ? body.error : null;
    if (!error || typeof error !== "object") return { ...unknown, bodyFormat: "JSON" };
    return {
      ...httpDiagnosticSchema.parse({
        providerCode: "code" in error ? error.code : undefined,
        providerType: "type" in error ? error.type : undefined,
        parameter: "param" in error ? error.param : undefined,
      }),
      bodyFormat: "JSON", failedGenerationPresent: Object.hasOwn(error, "failed_generation"),
    };
  } catch { return { ...unknown, bodyFormat: "UNREADABLE" }; }
  finally { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
}

/**
 * Metadados numéricos de cota documentados pela Groq (console.groq.com/docs/rate-limits):
 * contagens inteiras em x-ratelimit-{limit,remaining}-{requests,tokens} (requests = RPD, tokens = TPM)
 * e durações como "2m59.56s" ou "7.66s" em x-ratelimit-reset-*. Valor fora do formato é descartado.
 */
export type GroqRateLimit = Partial<Record<
  "limitRequests" | "remainingRequests" | "limitTokens" | "remainingTokens" | "resetRequestsMs" | "resetTokensMs", number>>;
const rateLimitCounts = {
  limitRequests: "x-ratelimit-limit-requests", remainingRequests: "x-ratelimit-remaining-requests",
  limitTokens: "x-ratelimit-limit-tokens", remainingTokens: "x-ratelimit-remaining-tokens",
} as const;
const rateLimitResets = { resetRequestsMs: "x-ratelimit-reset-requests", resetTokensMs: "x-ratelimit-reset-tokens" } as const;
const MAX_RATE_VALUE = 1_000_000_000;
const MAX_RESET_MS = 7 * 24 * 3600 * 1000;

export function parseGroqDuration(value: string | null): number | undefined {
  const text = value?.trim();
  if (!text || text.length > 32) return undefined;
  const match = /^(?:(\d{1,4})h)?(?:(\d{1,4})m(?!s))?(?:(\d{1,6}(?:\.\d{1,6})?)s)?(?:(\d{1,6}(?:\.\d{1,6})?)ms)?$/.exec(text);
  if (!match || !match.slice(1).some(Boolean)) return undefined;
  const [hours, minutes, seconds, millis] = match.slice(1).map((part) => (part ? Number(part) : 0));
  const total = Math.round(((hours * 60 + minutes) * 60 + seconds) * 1000 + millis);
  return Number.isFinite(total) && total <= MAX_RESET_MS ? total : undefined;
}

export function readRateLimit(headers: Headers): GroqRateLimit | undefined {
  const result: GroqRateLimit = {};
  for (const [key, name] of Object.entries(rateLimitCounts) as [keyof typeof rateLimitCounts, string][]) {
    const value = headers.get(name)?.trim();
    if (value && /^\d{1,10}$/.test(value) && Number(value) <= MAX_RATE_VALUE) result[key] = Number(value);
  }
  for (const [key, name] of Object.entries(rateLimitResets) as [keyof typeof rateLimitResets, string][]) {
    const value = parseGroqDuration(headers.get(name));
    if (value !== undefined) result[key] = value;
  }
  return Object.keys(result).length ? result : undefined;
}

export class GroqFailure extends Error {
  rateLimit?: GroqRateLimit;
  constructor(readonly code: "HTTP" | "NETWORK" | "TIMEOUT" | "RESPONSE", readonly status?: number, readonly retryAfterMs?: number, readonly diagnostic?: GroqHttpDiagnostic) {
    super(code);
    if (code === "TIMEOUT") this.name = "TimeoutError";
  }
}
const count = z.number().int().nonnegative();
const replySchema = z.object({
  choices: z.array(z.object({
    finish_reason: z.string(),
    message: z.object({ tool_calls: z.array(z.object({
      type: z.literal("function"), function: z.object({ name: z.string(), arguments: z.string() }),
    })).optional() }),
  })).length(1),
  usage: z.object({ prompt_tokens: count, completion_tokens: count, total_tokens: count }).optional(),
});

export function createGroqProvider(apiKey = process.env.GROQ_API_KEY) {
  if (!apiKey?.trim()) throw new Error("GROQ_CONFIGURATION_REQUIRED");
  return {
    name: "groq" as const,
    async call(input: AgentInput, correction: string | undefined, signal: AbortSignal, maxOutputTokens = 3000, timeoutMs = 34000) {
      const content = JSON.stringify({ context: input });
      const declarations = toolDeclarations().filter(({ name }) => availableToolNames(input).includes(name));
      const instruction = systemInstruction + "\n" + diagnosisInstruction;
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
      if (Buffer.byteLength(content, "utf8") > 28_000) throw new GroqFailure("RESPONSE");
      let response: Response;
      try {
        response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST", redirect: "error", signal: requestSignal,
          headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: groqModel, reasoning_effort: "low", max_completion_tokens: maxOutputTokens,
            tool_choice: groqToolChoice(declarations), parallel_tool_calls: false,
            tools: declarations.map(({ name, description, parametersJsonSchema }) => ({
              type: "function", function: { name, description, parameters: parametersJsonSchema },
            })),
            messages: [
              { role: "system", content: correction ? instruction + "\nCorreção do backend: " + correction : instruction },
              { role: "user", content },
            ],
          }),
        });
        if (!response.ok) {
          const diagnostic = await readHttpDiagnostic(response);
          const failure = new GroqFailure("HTTP", response.status, parseRetryAfter(response.headers.get("retry-after")), diagnostic);
          failure.rateLimit = readRateLimit(response.headers);
          throw failure;
        }
        const rateLimit = readRateLimit(response.headers);
        const reply = replySchema.parse(await response.json());
        return {
          calls: (reply.choices[0].message.tool_calls ?? []).map(({ function: call }) => ({
            name: call.name, args: JSON.parse(call.arguments) as unknown,
          })),
          // Mapear apenas valores conhecidos evita copiar texto do provedor para logs.
          finishReason: ["tool_calls", "stop", "length"].includes(reply.choices[0].finish_reason)
            ? ({ tool_calls: "STOP", stop: "STOP", length: "MAX_TOKENS" })[reply.choices[0].finish_reason] : "OTHER",
          tokens: reply.usage && { prompt: reply.usage.prompt_tokens, output: reply.usage.completion_tokens, total: reply.usage.total_tokens },
          ...(rateLimit ? { rateLimit } : {}),
        };
      } catch (error) {
        if (error instanceof GroqFailure) throw error;
        if (requestSignal.aborted) throw new GroqFailure("TIMEOUT");
        if (error instanceof SyntaxError || error instanceof z.ZodError) throw new GroqFailure("RESPONSE");
        throw new GroqFailure("NETWORK");
      }
    },
  };
}
