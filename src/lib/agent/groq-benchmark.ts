import "server-only";

import { createHash } from "node:crypto";
import { projectAgentContext } from "./context";
import { guidelinesVersion, systemInstruction } from "./guidelines";
import { toolDeclarations } from "./schemas";
import { createGroqProvider, GroqFailure, groqModel } from "./groq-provider";
import { validateToolCalls } from "./rules";
import type { AgentProvider } from "./provider-contract";
import type { benchmarkFixtures } from "./benchmark-fixtures";

type Fixture = Awaited<ReturnType<typeof benchmarkFixtures>>[number];
export async function runGroqBenchmark(
  fixtures: Fixture[],
  maxCalls: number,
  dependencies?: { provider: AgentProvider; wait: (ms: number) => Promise<void> },
) {
  if (!Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > 6) throw new Error("CALL_LIMIT_REQUIRED");
  const runtime = dependencies ?? { provider: createGroqProvider(), wait: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) };
  const metrics: Record<string, unknown>[] = [];
  const review: unknown[] = [];
  const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const contract = { guidelinesVersion, promptHash: hash(systemInstruction), toolsHash: hash(toolDeclarations()) };
  for (const fixture of fixtures.slice(0, maxCalls)) {
    // Uma chamada por fixture, sem retries. O intervalo inclui uma janela completa de TPM.
    if (metrics.length) await runtime.wait(65_000);
    const started = Date.now();
    try {
      const input = projectAgentContext(fixture.context, new Date(started).toISOString());
      const response = await runtime.provider.call(input, undefined, AbortSignal.timeout(34_000), 3000, 34_000);
      const validation = validateToolCalls(response.calls, input);
      const selected = response.calls.length === 1 && ["save_diagnosis", "create_campaign_draft"].includes(response.calls[0].name ?? "")
        ? response.calls[0].name : "invalid";
      const eligible = input.profile.comer_fora === "YES" && input.profile.dine_in === "YES";
      metrics.push({
        fixture: fixture.id, model: groqModel, durationMs: Date.now() - started,
        contract, inputHash: hash(input),
        declaredEligibility: { comerFora: input.profile.comer_fora, dineIn: input.profile.dine_in },
        selectedTool: selected, selection: eligible ? "HUMAN_REVIEW" : selected === "save_diagnosis" ? "PASS" : "FAIL",
        schemaValid: "result" in validation || validation.rejection.stage === "commercial",
        commercialValid: "result" in validation, tokens: response.tokens, finishReason: response.finishReason,
        rejection: "issue" in validation ? validation.rejection : undefined,
        quality: "PENDING_HUMAN_REVIEW", validationScope: "commercial_safety",
        qualityWarnings: "result" in validation ? validation.qualityWarnings : [],
      });
      if ("result" in validation) review.push({
        fixture: fixture.id, contract, qualityWarnings: validation.qualityWarnings, fieldOrigins: {
          budgetCents: "backend", startsAt: "backend", endsAt: "backend", plannedCostCents: "backend",
        }, result: validation.result,
      });
    } catch (error) {
      metrics.push({
        fixture: fixture.id, model: groqModel, durationMs: Date.now() - started, contract,
        providerDiagnostic: error instanceof GroqFailure ? error.diagnostic : undefined,
        failure: error instanceof GroqFailure ? error.code : "LOCAL_VALIDATION",
        httpStatus: error instanceof GroqFailure ? error.status : undefined,
        category: error instanceof GroqFailure && error.status === 429 ? "RATE_LIMITED"
          : error instanceof GroqFailure && error.code === "HTTP" ? "PROVIDER_HTTP_ERROR"
            : error instanceof GroqFailure ? error.code : "INVALID_CONFIGURATION",
      });
      // 429 encerra a rodada, inclusive quando há chamadas restantes.
      if (error instanceof GroqFailure && error.status === 429) break;
    }
  }
  return { realApi: dependencies === undefined, calls: metrics.length, metrics, review };
}
