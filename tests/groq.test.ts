import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { benchmarkFixtures } from "@/lib/agent/benchmark-fixtures";
import { createGroqProvider, GroqFailure } from "@/lib/agent/groq-provider";
import { runGroqBenchmark } from "@/lib/agent/groq-benchmark";
import { projectAgentContext } from "@/lib/agent/context";

vi.mock("server-only", () => ({}));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const fixtures = () => benchmarkFixtures(resolve("supabase/migrations/20261125000200_seed_demo_partners.sql"));
it("carrega seis cenários da seed sem dados remotos e preserva o cenário de Bistrô", async () => {
  const all = await fixtures();
  expect(all).toHaveLength(6);
  expect(all[0].context.authorizedResources.budgetCents).toBe(15000);
  expect(all[0].context.profile.dine_in_ticket_cents).toBe(7500);
});
it("usa tool calling nativo com seleção livre, uma chamada HTTP e argumentos validados localmente", async () => {
  const transport = vi.fn().mockResolvedValue(Response.json({
    choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
      { type: "function", function: { name: "save_diagnosis", arguments: "{}" } },
    ] } }], usage: { prompt_tokens: 4700, completion_tokens: 600, total_tokens: 5300 },
  }));
  vi.stubGlobal("fetch", transport);
  const input = projectAgentContext((await fixtures())[1].context, "2026-11-26T12:00:00Z");
  const result = await createGroqProvider("fixture").call(input, undefined, new AbortController().signal);
  expect(result.calls).toEqual([{ name: "save_diagnosis", args: {} }]);
  const body = JSON.parse(transport.mock.calls[0][1].body);
  expect(body).toMatchObject({ model: "openai/gpt-oss-120b", tool_choice: {type:"function",function:{name:"save_diagnosis"}}, parallel_tool_calls: false });
  expect(body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(["save_diagnosis"]);
  expect(JSON.stringify(body)).not.toContain("owner_id");
});
it("interrompe a rodada no 429 sem retry ou segunda fixture", async () => {
  const provider = { call: vi.fn().mockRejectedValue(new GroqFailure("HTTP", 429)) };
  const wait = vi.fn().mockResolvedValue(undefined);
  const result = await runGroqBenchmark(await fixtures(), 3, { provider, wait });
  expect(result.calls).toBe(1);
  expect(provider.call).toHaveBeenCalledTimes(1);
  expect(wait).not.toHaveBeenCalled();
  expect(result.metrics[0]).toMatchObject({ httpStatus: 429 });
});
it("aplica teto e espaçamento e rejeita múltiplas ferramentas sem executar seus argumentos", async () => {
  const provider = { call: vi.fn().mockResolvedValue({
    calls: [{ name: "save_diagnosis", args: {} }, { name: "create_campaign_draft", args: {} }],
    finishReason: "tool_calls",
  }) };
  const wait = vi.fn().mockResolvedValue(undefined);
  const result = await runGroqBenchmark(await fixtures(), 2, { provider, wait });
  expect(provider.call).toHaveBeenCalledTimes(2);
  expect(wait).toHaveBeenCalledExactlyOnceWith(65000);
  expect(result.review).toEqual([]);
  expect(result.metrics[0]).toMatchObject({ commercialValid: false, rejection: { reason: "MULTIPLE_TOOL_CALLS" } });
});
it("não registra corpo HTTP nem repete erros de rede ou de formato", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response("segredo fixture", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ choices: [] }));
  vi.stubGlobal("fetch", fetch);
  const input = projectAgentContext((await fixtures())[0].context, "2026-11-26T12:00:00Z");
  const provider = createGroqProvider("fixture");
  await expect(provider.call(input, undefined, new AbortController().signal)).rejects.toMatchObject({ status: 503, message: "HTTP" });
  await expect(provider.call(input, undefined, new AbortController().signal)).rejects.toMatchObject({ code: "RESPONSE" });
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("guarda só o diagnóstico validado para revisão e preserva custo desconhecido", async () => {
  const call = {
    name: "save_diagnosis", args: {
      diagnosis: { summary: "Avaliar a operação presencial.", opportunities: ["Organizar orientação."], gaps: [] },
      strategy: { primary: "S01", objective: "Preparar a participação", rationale: "A participação precisa ser avaliada." },
      plan: { actions: [{ action: "Revisar o atendimento", responsible: "OWNER", channel: "Salão",
        timing: "Na próxima revisão", prerequisites: [], indicator: "Orientação definida" }],
        reviewCriterion: "Conferir as condições.", followUpQuestions: [] },
      outcome: "PREPARATION",
    },
  };
  const provider = { call: vi.fn().mockResolvedValue({ calls: [call], finishReason: "tool_calls" }) };
  const report = await runGroqBenchmark([(await fixtures())[1]], 1, { provider, wait: vi.fn() });
  expect(report.metrics[0]).toMatchObject({ selection: "PASS", schemaValid: true, commercialValid: true });
  expect(report.review[0]).toMatchObject({ result: { args: { plan: { actions: [{ plannedCostCents: null }] } } } });
});

it("usa contrato reduzido sem promover campanha inelegível", async () => {
  const { validateToolCalls } = await import("@/lib/agent/rules");
  const all = await fixtures();
  const input = projectAgentContext(all[3].context, "2026-11-26T12:00:00Z");
  const call = {
    name: "create_campaign_draft", args: {
      diagnosis: { summary: "Divulgação no caixa.", opportunities: ["Orientar visitantes."], gaps: [] },
      strategy: { primary: "S02", objective: "Divulgar o Comer Fora", rationale: "Orientação no caixa." },
      plan: { actions: [{ action: "Orientar visitantes verbalmente.", responsible: "TEAM", channel: "Caixa",
        timing: "Durante a conta", prerequisites: [], indicator: "Interesse declarado" }], reviewCriterion: "Conferir a orientação.", followUpQuestions: [] },
      campaign: { title: "Conheça o Comer Fora", message: "Pergunte sobre a modalidade.",
        promotion: null, durationDays: 7 },
    },
  };
  expect(validateToolCalls([call], input)).toHaveProperty("result.args.strategy.complementary", []);
  const legacy = { ...call, args: { ...call.args, strategy: { ...call.args.strategy, complementary: ["S07"] } } };
  expect(validateToolCalls([legacy], input)).toMatchObject({ rejection: { stage: "schema" } });
  expect(validateToolCalls([call], projectAgentContext(all[1].context, input.referenceAt)))
    .toMatchObject({ rejection: { ruleId: "CAMPAIGN_ELIGIBILITY" } });
  call.args.campaign.message = "Imprimir novos folhetos.";
  expect(validateToolCalls([call], input)).toMatchObject({ rejection: { ruleId: "ORGANIC_NO_INCENTIVES" } });
  call.args.campaign.message = "Pergunte sobre a modalidade.";
  call.args.plan.actions[0].action = "Criar material de orientação (folhetos e sinalização) para o caixa.";
  expect(validateToolCalls([call], input)).toMatchObject({ rejection: { ruleId: "ORGANIC_NO_INCENTIVES" } });
  call.args.plan.actions[0].action = "Orientar visitantes verbalmente.";
  call.args.plan.reviewCriterion = "O salão registrou aumento de visitas de 5%.";
  expect(validateToolCalls([call], input)).toMatchObject({ rejection: { field: "plan.reviewCriterion", category: "unsupported_metric" } });
  call.args.plan.reviewCriterion = "Conferir a orientação.";
  call.args.strategy.primary = "ID_INEXISTENTE";
  expect(validateToolCalls([call], input)).toMatchObject({ rejection: { stage: "schema" } });
});

it("preserva causa HTTP permitida sem mensagem, geração rejeitada ou retry", async () => {
  const transport = vi.fn().mockResolvedValue(Response.json({ error: {
    code: "tool_use_failed", type: "invalid_request_error", param: "tools",
    message: "conteudo-privado-fixture", failed_generation: "argumentos-privados-fixture",
  } }, { status: 400 }));
  vi.stubGlobal("fetch", transport);
  const input = projectAgentContext((await fixtures())[1].context, "2026-11-26T12:00:00Z");
  const caught = await createGroqProvider("fixture").call(input, undefined, new AbortController().signal).catch((error: unknown) => error);
  expect(caught).toMatchObject({ code: "HTTP", status: 400, diagnostic: {
    providerCode: "tool_use_failed", providerType: "invalid_request_error", parameter: "tools",
    failedGenerationPresent: true, bodyFormat: "JSON",
  } });
  expect(JSON.stringify(caught)).not.toMatch(/conteudo-privado|argumentos-privados/);
  expect(transport).toHaveBeenCalledTimes(1);
});
it.each([
  { body: "texto-privado-fixture", format: "NON_JSON" },
  { body: JSON.stringify({ error: { code: "codigo-privado-fixture", type: "tipo-privado-fixture", param: "parametro-privado-fixture", message: "mensagem-privada" } }), format: "JSON" },
  { body: "x".repeat(16385), format: "TOO_LARGE" },
])("descarta erro não confiável ou grande: $format", async ({ body, format }) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 400 })));
  const input = projectAgentContext((await fixtures())[1].context, "2026-11-26T12:00:00Z");
  const caught = await createGroqProvider("fixture").call(input, undefined, new AbortController().signal).catch((error: unknown) => error);
  expect(caught).toMatchObject({ code: "HTTP", status: 400, diagnostic: { bodyFormat: format, providerCode: "OTHER", providerType: "OTHER", parameter: "OTHER" } });
  expect(JSON.stringify(caught)).not.toMatch(/privad|xxxxx/);
  if (format !== "JSON") expect(caught).toHaveProperty("diagnostic.failedGenerationPresent", null);
});
it("preserva status quando o corpo HTTP não pode ser lido", async () => {
  const body = new ReadableStream({ start(controller) { controller.error(new Error("detalhe-privado")); } });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status: 400 })));
  const input = projectAgentContext((await fixtures())[1].context, "2026-11-26T12:00:00Z");
  await expect(createGroqProvider("fixture").call(input, undefined, new AbortController().signal))
    .rejects.toMatchObject({ code: "HTTP", status: 400, diagnostic: { bodyFormat: "UNREADABLE" } });
});
it("benchmark mantém contrato e diagnóstico sanitizado também em falha HTTP na Sakura", async () => {
  const transport = vi.fn().mockResolvedValue(Response.json({ error: {
    type: "invalid_request_error", code: "tool_use_failed", failed_generation: "geracao-privada", message: "mensagem-privada",
  } }, { status: 400 }));
  vi.stubGlobal("fetch", transport);
  const result = await runGroqBenchmark([(await fixtures())[1]], 1, { provider: createGroqProvider("fixture"), wait: vi.fn() });
  expect(result.review).toEqual([]);
  expect(result.metrics[0]).toMatchObject({ category: "PROVIDER_HTTP_ERROR", httpStatus: 400,
    contract: { guidelinesVersion: expect.any(String), toolsHash: expect.any(String) },
    providerDiagnostic: { providerCode: "tool_use_failed", failedGenerationPresent: true } });
  expect(JSON.stringify(result.metrics)).not.toMatch(/geracao-privada|mensagem-privada/);
  expect(transport).toHaveBeenCalledTimes(1);
});
it("envia ferramentas elegíveis e preserva as opções nos seis cenários", async () => {
  const transport = vi.fn().mockImplementation(async () => Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [
    { type: "function", function: { name: "save_diagnosis", arguments: "{}" } },
  ] } }] }));
  vi.stubGlobal("fetch", transport);
  const provider = createGroqProvider("fixture");
  for (const fixture of await fixtures()) await provider.call(projectAgentContext(fixture.context, "2026-11-26T12:00:00Z"), undefined, new AbortController().signal);
  const bodies = transport.mock.calls.map(([, request]) => JSON.parse(request.body));
  for (const [index, body] of bodies.entries()) {
    const names = index === 0 || index === 2 || index === 3 ? ["save_diagnosis", "create_campaign_draft"] : ["save_diagnosis"];
    expect(body.tools.map((tool: { function: { name: string } }) => tool.function.name)).toEqual(names);
    expect(body).toMatchObject({ tool_choice: names.length === 1 ? {type:"function",function:{name:names[0]}} : "required", parallel_tool_calls: false, reasoning_effort: "low", max_completion_tokens: 3000 });
    expect(body.tools.every((tool: { function: { parameters: { type: string; additionalProperties: boolean } } }) => tool.function.parameters.type === "object" && tool.function.parameters.additionalProperties === false)).toBe(true);
  }
  expect(transport).toHaveBeenCalledTimes(6);
});
