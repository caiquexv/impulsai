import { jsonLog } from "./helpers/agent-log";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { benchmarkFixtures } from "@/lib/agent/benchmark-fixtures";
import { createAgentProvider } from "@/lib/agent/provider";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import type { AgentRepository } from "@/lib/agent/repository";
import { toolDeclarations } from "@/lib/agent/schemas";

vi.mock("server-only", () => ({}));
const limits = { ownerRuns: 3, ownerWindowSeconds: 600, providerMinute: 10, providerDay: 200,
  attempts: 2, leaseSeconds: 45, maxOutputTokens: 4096 };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const fixtures = () => benchmarkFixtures(resolve("supabase/migrations/20261125000200_seed_demo_partners.sql"));
function proposed(index: number) {
  return {
    name: index === 1 ? "save_diagnosis" : "create_campaign_draft",
    args: {
      diagnosis: { summary: index === 1 ? "A declaração indica preparação para adesão." : "Há espaço para melhorar a divulgação presencial.",
        opportunities: ["Testar orientação compatível com o contexto."], gaps: [] },
      strategy: { primary: index === 1 ? "S01" : index === 0 ? "S06" : "S02",
        objective: index === 1 ? "Preparar a avaliação de adesão" : "Melhorar a divulgação",
        rationale: "A recomendação considera a participação declarada e os recursos informados." },
      plan: { actions: [{ action: "Orientar visitantes verbalmente", responsible: "OWNER", channel: "Salão",
        timing: "Na próxima revisão", prerequisites: ["Confirmar disponibilidade"], indicator: "Perguntas sobre a modalidade" }],
        reviewCriterion: "Revisar dúvidas e viabilidade com o proprietário." },
      ...(index === 1 ? { outcome: "PREPARATION" } : { campaign: {
        title: "Conheça o Comer Fora", message: "Pergunte à equipe sobre a modalidade.", durationDays: 7,
        promotion: index === 0 ? { benefit: "COURTESY", audience: "COMPANION" } : null,
      } }),
    },
  };
}
function repository() {
  return {
    reserve: vi.fn().mockResolvedValue({ state: "RESERVED", runId: "run-fixture", leaseUntil: new Date(Date.now() + 45000).toISOString() }),
    providerCall: vi.fn().mockResolvedValue("RESERVED"), complete: vi.fn().mockResolvedValue("COMPLETED"),
    fail: vi.fn().mockResolvedValue("FAILED"),
  } satisfies AgentRepository;
}
function reply(provider: string, call: ReturnType<typeof proposed>) {
  return Response.json(provider === "gemini"
    ? { candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ functionCall: call }] } }] }
    : { choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
      { type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } },
    ] } }] });
}
const scenarios = ["gemini", "groq"].flatMap((provider) => [0, 1, 3].map((index) => ({ provider, index })));
it.each(scenarios)("usa o mesmo contrato e reserva antes de cada HTTP em $provider / fixture $index", async ({ provider, index }) => {
  vi.stubEnv("AGENT_PROVIDER", provider); vi.stubEnv("GEMINI_API_KEY", "fixture"); vi.stubEnv("GROQ_API_KEY", "fixture");
  vi.spyOn(console, "info").mockImplementation(() => {});
  const repo = repository();
  const transport = vi.fn().mockImplementation(async () => {
    expect(repo.providerCall).toHaveBeenCalledTimes(1);
    expect(repo.complete).not.toHaveBeenCalled();
    return reply(provider, proposed(index));
  });
  vi.stubGlobal("fetch", transport);
  const adapter = createAgentProvider();
  expect(adapter.name).toBe(provider);
  await expect(runCommercialAnalysis((await fixtures())[index].context, "key-fixture", { repository: repo, provider: adapter, limits }))
    .resolves.toEqual({ state: "COMPLETED" });
  expect(transport).toHaveBeenCalledTimes(1);
  expect(repo.complete).toHaveBeenCalledTimes(1);
  const body = JSON.parse(transport.mock.calls[0][1].body);
  const declarations = provider === "gemini" ? body.tools[0].functionDeclarations
    : body.tools.map(({ function: tool }: { function: { name: string; description: string; parameters: object } }) =>
      ({ name: tool.name, description: tool.description, parametersJsonSchema: tool.parameters }));
  expect(declarations).toEqual(toolDeclarations().filter(({ name }) => index !== 1 || name === "save_diagnosis"));
  expect(repo.complete.mock.calls[0][2]).toMatchObject(index === 1
    ? { tool: "save_diagnosis", args: { outcome: "PREPARATION" } }
    : { tool: "create_campaign_draft", args: { campaign: {
      kind: index === 0 ? "PROMOTIONAL_PROPOSAL" : "ORGANIC", budgetCents: 0,
    }, plan: { actions: [expect.objectContaining({ plannedCostCents: null })] } } });
  if (provider === "groq") expect(body.max_completion_tokens).toBe(limits.maxOutputTokens);
});
it("a seleção é explícita, Gemini é o padrão e configuração inválida não causa fallback", () => {
  vi.stubEnv("GEMINI_API_KEY", "fixture"); vi.stubEnv("GROQ_API_KEY", ""); vi.stubEnv("AGENT_PROVIDER", undefined);
  expect(createAgentProvider().name).toBe("gemini");
  vi.stubEnv("AGENT_PROVIDER", "groq"); expect(() => createAgentProvider()).toThrow("GROQ_CONFIGURATION_REQUIRED");
  vi.stubEnv("AGENT_PROVIDER", "outro"); expect(() => createAgentProvider()).toThrow("AGENT_CONFIGURATION_REQUIRED");
});
it("Groq respeita cota persistente sem enviar HTTP", async () => {
  vi.stubEnv("AGENT_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "fixture");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const repo = repository(); repo.providerCall.mockResolvedValue("RATE_LIMITED");
  const transport = vi.fn(); vi.stubGlobal("fetch", transport);
  await expect(runCommercialAnalysis((await fixtures())[3].context, "key", { repository: repo, provider: createAgentProvider(), limits }))
    .resolves.toEqual({ state: "FAILED", code: "GLOBAL_RATE_LIMITED" });
  expect(transport).not.toHaveBeenCalled(); expect(repo.complete).not.toHaveBeenCalled();
});
it("Groq reserva o retry 503, compartilha o teto de duas chamadas e conclui uma vez", async () => {
  vi.stubEnv("AGENT_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "fixture");
  vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "info").mockImplementation(() => {});
  const repo = repository();
  let sent = 0;
  const transport = vi.fn().mockImplementation(async () => {
    sent++; expect(repo.providerCall).toHaveBeenCalledTimes(sent);
    return sent === 1 ? new Response(null, { status: 503, headers: { "Retry-After": "0" } }) : reply("groq", proposed(3));
  });
  vi.stubGlobal("fetch", transport);
  await expect(runCommercialAnalysis((await fixtures())[3].context, "key", { repository: repo, provider: createAgentProvider(), limits }))
    .resolves.toEqual({ state: "COMPLETED" });
  expect(transport).toHaveBeenCalledTimes(2); expect(repo.complete).toHaveBeenCalledTimes(1);
});
it("Groq sem quota para o retry não envia um segundo HTTP", async () => {
  vi.stubEnv("GROQ_API_KEY", "fixture"); vi.stubEnv("AGENT_PROVIDER", "groq");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const repo = repository(); repo.providerCall.mockResolvedValueOnce("RESERVED").mockResolvedValueOnce("RATE_LIMITED");
  const transport = vi.fn().mockResolvedValue(new Response(null, { status: 503 })); vi.stubGlobal("fetch", transport);
  await expect(runCommercialAnalysis((await fixtures())[3].context, "key", { repository: repo, provider: createAgentProvider(), limits }))
    .resolves.toEqual({ state: "FAILED", code: "PROVIDER_UNAVAILABLE" });
  expect(transport).toHaveBeenCalledTimes(1); expect(repo.complete).not.toHaveBeenCalled();
});
it("HTTP 400 tool_use_failed da Groq encerra uma tentativa como saída inválida e registra somente causa permitida", async () => {
  vi.stubEnv("AGENT_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "fixture");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const repo = repository();
  const transport = vi.fn().mockResolvedValue(Response.json({ error: {
    type: "invalid_request_error", code: "tool_use_failed", message: "mensagem-privada", failed_generation: "geracao-privada",
  } }, { status: 400 }));
  vi.stubGlobal("fetch", transport);
  await expect(runCommercialAnalysis((await fixtures())[1].context, "key", { repository: repo, provider: createAgentProvider(), limits }))
    .resolves.toEqual({ state: "FAILED", code: "INVALID_TOOL_OUTPUT", failureCategory: "provider_tool_use" });
  expect(transport).toHaveBeenCalledTimes(1); expect(repo.providerCall).toHaveBeenCalledTimes(1);
  expect(repo.complete).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledWith(jsonLog("agent.run.failed", expect.objectContaining({ stage: "provider", attempt: 1, httpStatus: 400, code: "INVALID_TOOL_OUTPUT", failureClass: "provider_tool_use",
    providerDiagnostic: { providerCode: "tool_use_failed", providerType: "invalid_request_error", parameter: "OTHER", bodyFormat: "JSON", failedGenerationPresent: true } })));
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(/mensagem-privada|geracao-privada/);
});
