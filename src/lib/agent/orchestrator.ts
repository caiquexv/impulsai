import "server-only";

import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import type { CommercialContext } from "@/lib/commercial/contracts";
import { projectAgentContext } from "./context";
import { AGENT_RPC_TIMEOUT_MS, createAgentRepository, type AgentLimits, type AgentRepository } from "./repository";
import { agentThinkingLevel, createAgentProvider, type AgentProvider } from "./provider";
import { validateToolCalls } from "./rules";
import { logAgent } from "./logging";
import { GroqFailure } from "./groq-provider";
import { failureCode, type AnalysisFailureCategory, type FailureCode, type RunResponse } from "./status";

const limit = (maximum: number, fallback: number) => z.coerce.number().int().min(1).max(maximum).default(fallback);
const limitsSchema = z.object({
  ownerRuns: limit(100, 3), ownerWindowSeconds: limit(86400, 600),
  providerMinute: limit(100, 10), providerDay: limit(10000, 200),
  attempts: limit(2, 2), leaseSeconds: limit(90, 45), maxOutputTokens: limit(8192, 4096),
});
const finalizationReserveMs = 2 * AGENT_RPC_TIMEOUT_MS + 1000;
const minimumProviderWindowMs = 1000;
const minimumReservationWindowMs = finalizationReserveMs + AGENT_RPC_TIMEOUT_MS + minimumProviderWindowMs;
// Same bounded integer domain as Groq header parsing. Missing/invalid metadata is not a zero balance.
const providerTokens = z.number().int().nonnegative().max(1_000_000_000);
const firstAttemptMaxMs = 40_000;
const secondAttemptMaxMs = 45_000;
function getLimits(): AgentLimits {
  return limitsSchema.parse({
    ownerRuns: process.env.AGENT_OWNER_RUNS, ownerWindowSeconds: process.env.AGENT_OWNER_WINDOW_SECONDS,
    providerMinute: process.env.AGENT_PROVIDER_MINUTE, providerDay: process.env.AGENT_PROVIDER_DAY,
    attempts: process.env.AGENT_ATTEMPTS, leaseSeconds: process.env.AGENT_LEASE_SECONDS,
    maxOutputTokens: process.env.AGENT_MAX_OUTPUT_TOKENS,
  });
}
const failure = (value: unknown, fallback: FailureCode = "PERSISTENCE_FAILED"): RunResponse => ({
  state: "FAILED", code: failureCode.safeParse(value).data ?? fallback,
});

const quotaOrigins = {
  PROFILE_RATE_LIMITED: "profile",
  GLOBAL_RATE_LIMITED: "global",
  PROVIDER_RATE_LIMITED: "provider",
} as const;

type Stage = "run_reservation" | "provider_reservation" | "provider" | "validation" | "validation_exhausted" | "completion";
type RetryDecision = "scheduled" | "deadline" | "attempt_limit" | "quota";

function providerStatus(error: unknown) {
  if (typeof error !== "object" || !error || !("status" in error)) return undefined;
  const status = error.status;
  return typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined;
}

export async function runCommercialAnalysis(
  context: CommercialContext, key: string,
  dependencies?: { repository: AgentRepository; provider: AgentProvider; limits: AgentLimits },
): Promise<RunResponse> {
  const correlationId = randomUUID();
  const startedAt = Date.now();
  let repository: AgentRepository;
  let provider: AgentProvider;
  let limits: AgentLimits;
  try {
    repository = dependencies?.repository ?? createAgentRepository();
    provider = dependencies?.provider ?? createAgentProvider();
    limits = dependencies?.limits ?? getLimits();
  } catch {
    logAgent("warn", "agent.run.failed", { correlationId, stage: "configuration", code: "CONFIGURATION_REQUIRED", durationMs: Date.now() - startedAt });
    return failure("CONFIGURATION_REQUIRED");
  }

  let runId: string | undefined;
  let stage: Stage = "run_reservation";
  let attempt: number | undefined;
  let deadline = startedAt + limits.leaseSeconds * 1000;
  let attemptStartedAt: number | undefined;
  let providerDurationMs: number | undefined;
  let timeoutMs: number | undefined;
  let correction: string | undefined;
  let validationCategory: AnalysisFailureCategory | undefined;
  const remainingMs = () => Math.max(0, deadline - Date.now());
  const timing = () => ({
    durationMs: Math.max(0, Date.now() - startedAt), remainingMs: remainingMs(),
    attemptDurationMs: attemptStartedAt === undefined ? undefined : Math.max(0, providerDurationMs ?? Date.now() - attemptStartedAt),
    timeoutMs, leaseSeconds: limits.leaseSeconds, maxOutputTokens: limits.maxOutputTokens, thinkingLevel: provider.name === "groq" ? "low" : agentThinkingLevel, provider: provider.name ?? "test",
  });
  function logRetry(decision: RetryDecision) {
    logAgent("warn", "agent.provider.retry", {
      correlationId, provider: provider.name ?? "test", stage, attempt, httpStatus: 503, durationMs: Math.max(0, Date.now() - startedAt), decision,
    });
  }
  function stopRetry(decision: Exclude<RetryDecision, "scheduled">) {
    logRetry(decision);
    return fail("PROVIDER_UNAVAILABLE", 503);
  }
  type FailureDetails = { providerDiagnostic?: GroqFailure["diagnostic"]; retryAfterMs?: number; rateLimit?: GroqFailure["rateLimit"]; failureClass?: "provider_tool_use"; failureCategory?: AnalysisFailureCategory };
  async function fail(code: FailureCode, httpStatus?: number, details: FailureDetails = {}): Promise<RunResponse> {
    const { providerDiagnostic, retryAfterMs, rateLimit, failureClass } = details;
    const quotaOrigin = Object.hasOwn(quotaOrigins, code) ? quotaOrigins[code as keyof typeof quotaOrigins] : undefined;
    if (runId) {
      try {
        // A migration atual persiste RATE_LIMITED. A origem específica fica na resposta imediata e no log.
        const state = await repository.fail(context.ownerId, runId, quotaOrigin ? "RATE_LIMITED" : code);
        if (state === "COMPLETED") {
          logAgent("info", "agent.run.reconciled", { correlationId, runId, stage, attempt, result: "COMPLETED", ...timing() });
          return { state: "COMPLETED" };
        }
      } catch {
        logAgent("error", "agent.run.reconcile_failed", { correlationId, runId, stage, attempt, code, ...timing() });
      }
    }
    logAgent("warn", "agent.run.failed", {
      correlationId, runId, stage, attempt, code, quotaOrigin, httpStatus, ...timing(),
      ...(providerDiagnostic ? { providerDiagnostic } : {}),
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      ...(rateLimit ? { rateLimit } : {}),
      ...(failureClass ? { failureClass } : {}),
      ...(correction && (stage === "provider_reservation" || stage === "provider") ? { correction: "interrupted" } : {}),
    });
    const response = failure(code);
    const category = details.failureCategory ?? details.failureClass;
    return response.state === "FAILED" && code === "INVALID_TOOL_OUTPUT" && category
      ? { ...response, failureCategory: category } : response;
  }

  try {
    const requested = await repository.reserve(context, key, limits);
    if (requested.state === "COMPLETED" || requested.state === "RUNNING") {
      logAgent("info", "agent.run.reservation_reused", { correlationId, provider: provider.name ?? "test", stage, runId: requested.runId, state: requested.state });
      return { state: requested.state };
    }
    if (requested.state === "FAILED") {
      logAgent("info", "agent.run.reservation_reused", { correlationId, provider: provider.name ?? "test", stage, runId: requested.runId, state: "FAILED" });
      return failure(requested.error);
    }
    if (requested.state !== "RESERVED") {
      return fail(requested.state === "RATE_LIMITED" ? "PROFILE_RATE_LIMITED"
        : failureCode.safeParse(requested.state).data ?? "PERSISTENCE_FAILED");
    }
    runId = requested.runId;
    if (!runId || !requested.leaseUntil) return fail("PERSISTENCE_FAILED");
    deadline = Math.min(Date.parse(requested.leaseUntil), deadline);
    const input = projectAgentContext(context, new Date(startedAt).toISOString());
    let retryingUnavailable = false;
    for (let index = 0; index < limits.attempts; index++) {
      attempt = index + 1;
      attemptStartedAt = undefined;
      providerDurationMs = undefined;
      timeoutMs = undefined;
      stage = "provider_reservation";
      if (remainingMs() < minimumReservationWindowMs) {
        return retryingUnavailable ? stopRetry("deadline") : fail("PROVIDER_TIMEOUT");
      }
      const ticket = await repository.providerCall(context.ownerId, runId, limits);
      if (retryingUnavailable) {
        if (ticket === "RATE_LIMITED") return stopRetry("quota");
        if (ticket === "INVALID_TOOL_OUTPUT") return stopRetry("attempt_limit");
        if (ticket === "PROVIDER_TIMEOUT") return stopRetry("deadline");
      }
      if (ticket !== "RESERVED") return fail(ticket === "RATE_LIMITED" ? "GLOBAL_RATE_LIMITED"
        : failureCode.safeParse(ticket).data ?? "PERSISTENCE_FAILED");
      timeoutMs = Math.min(remainingMs() - finalizationReserveMs, attempt === 1 ? firstAttemptMaxMs : secondAttemptMaxMs);
      if (timeoutMs < minimumProviderWindowMs) return retryingUnavailable ? stopRetry("deadline") : fail("PROVIDER_TIMEOUT");
      const signal = AbortSignal.timeout(timeoutMs);
      attemptStartedAt = Date.now();
      stage = "provider";
      let response;
      try {
        response = await provider.call(input, correction, signal, limits.maxOutputTokens, timeoutMs);
      } catch (error) {
        providerDurationMs = Date.now() - attemptStartedAt;
        const status = providerStatus(error);
        if (status === 503) {
          if (attempt >= limits.attempts) return stopRetry("attempt_limit");
          const retryAfterMs = typeof error === "object" && error !== null && "retryAfterMs" in error
            && typeof error.retryAfterMs === "number" ? error.retryAfterMs : undefined;
          const delayMs = Math.max(200, retryAfterMs ?? 0) + Math.floor(Math.random() * 151);
          if (signal.aborted || remainingMs() - delayMs < minimumReservationWindowMs) return stopRetry("deadline");
          logRetry("scheduled");
          retryingUnavailable = true;
          await wait(delayMs);
          continue;
        }
        const timedOut = signal.aborted || status === 408 || status === 504
          || (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"));
        const retryAfterMs = status === 429 && error instanceof GroqFailure && typeof error.retryAfterMs === "number"
          && Number.isFinite(error.retryAfterMs) && error.retryAfterMs >= 0 ? error.retryAfterMs : undefined;
        const groq = error instanceof GroqFailure ? error : undefined;
        // HTTP 400 tool_use_failed: o modelo gerou uma chamada de ferramenta que o provedor recusou.
        // É saída inválida da ferramenta, não indisponibilidade. Sem retry adicional nesta versão.
        if (!timedOut && status === 400 && groq?.diagnostic?.providerCode === "tool_use_failed") {
          return fail("INVALID_TOOL_OUTPUT", status, { providerDiagnostic: groq.diagnostic, rateLimit: groq.rateLimit, failureClass: "provider_tool_use" });
        }
        return fail(timedOut ? "PROVIDER_TIMEOUT" : status === 429 ? "PROVIDER_RATE_LIMITED" : "PROVIDER_UNAVAILABLE", status,
          { providerDiagnostic: groq?.diagnostic, retryAfterMs, rateLimit: groq?.rateLimit });
      }
      providerDurationMs = Date.now() - attemptStartedAt;
      const { calls, finishReason, blockReason, tokens, rateLimit } = response;
      if (signal.aborted || providerDurationMs >= timeoutMs || remainingMs() < 2 * AGENT_RPC_TIMEOUT_MS) return fail("PROVIDER_TIMEOUT");
      stage = "validation";
      const validated = validateToolCalls(calls, input);
      if ("issue" in validated) {
        validationCategory = "failureClass" in validated.rejection ? validated.rejection.failureClass : undefined;
        logAgent("warn", "agent.attempt.rejected", {
          correlationId, runId, attempt, finishReason, blockReason, callCount: calls.length, tokens, rateLimit, ...timing(), ...validated.rejection,
          ...(correction ? { correction: "rejected" } : {}),
        });
        correction = finishReason === "MAX_TOKENS"
          ? `${validated.issue} A geração anterior ficou incompleta. Mantenha o texto conciso e os campos obrigatórios.`
          : validated.issue;
        const remainingTokens = providerTokens.safeParse(rateLimit?.remainingTokens);
        const previousPrompt = providerTokens.positive().safeParse(tokens?.prompt);
        if (provider.name === "groq" && attempt < limits.attempts
          && remainingTokens.success && previousPrompt.success && remainingTokens.data < previousPrompt.data) {
          logAgent("warn", "agent.provider.retry", {
            correlationId, runId, provider: provider.name, attempt, ...validated.rejection,
            decision: "insufficient_tokens", code: "INVALID_TOOL_OUTPUT", tokens, rateLimit,
          });
          // No second HTTP reservation, wait or fabricated status. Keep the original validation failure.
          return fail("INVALID_TOOL_OUTPUT", undefined, { failureCategory: validationCategory });
        }
        continue;
      }
      if (validated.qualityWarnings.length) logAgent("warn", "agent.quality.review_required", {
        correlationId, provider: provider.name ?? "test", stage: "validation", runId, attempt, tool: validated.result.tool, warnings: validated.qualityWarnings,
      });
      logAgent("info", "agent.attempt.accepted", {
        correlationId, runId, attempt, stage: "validation", tool: validated.result.tool,
        finishReason, blockReason, callCount: calls.length, tokens, rateLimit, ...timing(),
        validationScope: "commercial_safety", quality: "PENDING_HUMAN_REVIEW", qualityWarningCount: validated.qualityWarnings.length,
        ...(correction ? { correction: "accepted" } : {}),
      });
      stage = "completion";
      if (remainingMs() < 2 * AGENT_RPC_TIMEOUT_MS) return fail("PROVIDER_TIMEOUT");
      const state = await repository.complete(context.ownerId, runId, validated.result);
      if (state === "COMPLETED") {
        logAgent("info", "agent.run.completed", { correlationId, runId, stage, attempt, tool: validated.result.tool, ...timing() });
        return { state };
      }
      return fail(failureCode.safeParse(state).data ?? "PERSISTENCE_FAILED");
    }
    stage = "validation_exhausted";
    return fail("INVALID_TOOL_OUTPUT", undefined, { failureCategory: validationCategory });
  } catch {
    return fail("PERSISTENCE_FAILED");
  }
}
