// Confiabilidade do agente (Sakura Kitchen): reprodução sintética, exceções estreitas de DIAGNOSIS_INCENTIVE,
// classificação de tool_use_failed e metadados de cota da Groq. Nenhuma chamada real.
import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonLog } from "./helpers/agent-log";
import { initialProfile, normalizeContext, type PartnerProfile } from "@/lib/commercial/contracts";
import { projectAgentContext } from "@/lib/agent/context";
import { guidelinesVersion, systemInstruction } from "@/lib/agent/guidelines";
import { createGroqProvider, GroqFailure, parseGroqDuration, readRateLimit } from "@/lib/agent/groq-provider";
import { serializeAgentEvent } from "@/lib/agent/logging";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import { ProviderUnavailable, type AgentProvider } from "@/lib/agent/provider";
import type { AgentRepository } from "@/lib/agent/repository";
import { validateToolCalls } from "@/lib/agent/rules";
import { toolDeclarations } from "@/lib/agent/schemas";

vi.mock("server-only", () => ({}));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const owner = "a1b2c3d4-0000-4000-9000-000000000001";
const runId = "a1b2c3d4-0000-4000-9000-000000000002";
const time = "2026-11-26T12:00:00Z";
const sakura: PartnerProfile = {
  id: "sakura-kitchen", name: "Sakura Kitchen", category: "Japonesa", comer_fora: "NO", dine_in: "YES",
  history: { start: "2026-10-01", end: "2026-10-31", orders: 420, rating_tenths: 47 }, delivery_partner: true, delivery_ticket_cents: 11000,
  summary: "Cenário de preparação", gaps: ["Objetivos e capacidade presencial a confirmar."], scenario_version: 1, synthetic: true,
};
const context = (overrides: Parameters<typeof initialProfile>[0] = {}) => normalizeContext({
  ...initialProfile({ name: sakura.name, category: sakura.category, comer_fora: "NO", dine_in: "YES", goal: "Preparar a entrada no Comer Fora", ...overrides }),
  id: runId, owner_id: owner, source: "SIMULATED_PARTNER", partner_id: sakura.id, imported_context: sakura, imported_at: time,
  onboarding_completed_at: time, updated_at: time, benefits: "",
});
function diagnosis(action = "Consultar os canais oficiais sobre a adesão ao Comer Fora.", followUpQuestions: string[] = []) {
  return { name: "save_diagnosis", args: {
    diagnosis: { summary: "O restaurante ainda não participa do Comer Fora e declara atendimento no salão.", opportunities: ["Organizar a preparação para adesão."], gaps: ["Capacidade presencial a confirmar."] },
    strategy: { primary: "S01", objective: "Preparar a adesão ao Comer Fora", rationale: "A participação ainda não foi declarada." },
    plan: { actions: [{ action, responsible: "OWNER", channel: "Canais oficiais", timing: "Nesta semana", prerequisites: [], indicator: "Decisão registrada" }],
      reviewCriterion: "Revisar com o proprietário.", followUpQuestions },
    outcome: "PREPARATION",
  } };
}
const outcomeOf = (call: ReturnType<typeof diagnosis>, overrides?: Parameters<typeof initialProfile>[0]) => {
  const result = validateToolCalls([call], projectAgentContext(context(overrides), time));
  if (!("issue" in result)) return "ACCEPTED";
  return result.rejection && "ruleId" in result.rejection ? result.rejection.ruleId : "REJECTED";
};
const action = (text: string, overrides?: Parameters<typeof initialProfile>[0]) => outcomeOf(diagnosis(text), overrides);

describe("guidelines: diagnóstico de preparação não é campanha", () => {
  it("instrui ações de preparação sem mecânicas, avaliação em followUpQuestions, limites e fundamentação", () => {
    expect(guidelinesVersion).toContain("prompt-1.2.2");
    expect(systemInstruction).toContain("save_diagnosis registra preparação, nunca campanha publicável");
    expect(systemInstruction).toContain("escreva uma pergunta ao proprietário em followUpQuestions");
    expect(systemInstruction).toContain("até 160 em strategy.objective, campaign.title");
    expect(systemInstruction).toContain("citando ao menos um fato fornecido");
    expect(toolDeclarations().find((tool) => tool.name === "save_diagnosis")?.description).toContain("Não é campanha publicável");
  });
});

type Overrides = Parameters<typeof initialProfile>[0];
const none: Overrides = { budget_cents: 0, promotional_preferences: { status: "NONE", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null } };
const opportunity = (text: string, overrides: Parameters<typeof initialProfile>[0] = none) => {
  const call = diagnosis(); call.args.diagnosis.opportunities = [text];
  return outcomeOf(call, overrides);
};
const actionNone = (text: string) => action(text, none);
const questionNone = (text: string) => outcomeOf(diagnosis(undefined, [text]), none);

describe("limites citados no prompt", () => {
  it("batem com os schemas enviados ao provedor", () => {
    const [diag, draft] = ["save_diagnosis", "create_campaign_draft"].map((name) => toolDeclarations().find((tool) => tool.name === name)!.parametersJsonSchema as never as Record<string, never>);
    const at = (schema: unknown, path: string[]) => path.reduce((node: any, key) => node[key], schema); // eslint-disable-line @typescript-eslint/no-explicit-any
    const short = [["properties", "strategy", "properties", "objective"], ["properties", "plan", "properties", "actions", "items", "properties", "channel"],
      ["properties", "plan", "properties", "actions", "items", "properties", "timing"], ["properties", "plan", "properties", "actions", "items", "properties", "indicator"],
      ["properties", "plan", "properties", "actions", "items", "properties", "prerequisites", "items"]];
    for (const path of short) expect(at(diag, path).maxLength, path.join(".")).toBe(160);
    expect(at(draft, ["properties", "campaign", "properties", "title"]).maxLength).toBe(160);
    const long = [["properties", "diagnosis", "properties", "summary"], ["properties", "diagnosis", "properties", "opportunities", "items"],
      ["properties", "diagnosis", "properties", "gaps", "items"], ["properties", "strategy", "properties", "rationale"],
      ["properties", "plan", "properties", "reviewCriterion"], ["properties", "plan", "properties", "followUpQuestions", "items"],
      ["properties", "plan", "properties", "actions", "items", "properties", "action"]];
    for (const path of long) expect(at(diag, path).maxLength, path.join(".")).toBe(500);
    expect(at(draft, ["properties", "campaign", "properties", "message"]).maxLength).toBe(500);
    expect(at(diag, ["properties", "diagnosis", "properties", "opportunities"]).maxItems).toBe(5);
    expect(at(diag, ["properties", "diagnosis", "properties", "gaps"]).maxItems).toBe(6);
    expect(at(diag, ["properties", "plan", "properties", "actions"]).maxItems).toBe(5);
    expect(at(diag, ["properties", "plan", "properties", "actions", "items", "properties", "prerequisites"]).maxItems).toBe(4);
    expect(at(diag, ["properties", "plan", "properties", "followUpQuestions"]).maxItems).toBe(3);
    expect(at(draft, ["properties", "campaign", "properties", "durationDays"])).toMatchObject({ minimum: 1, maximum: 59 });
    expect(systemInstruction).toContain("até 500 em diagnosis.summary, strategy.rationale, plan.reviewCriterion, campaign.message");
    expect(systemInstruction).toContain("durationDays de 1 a 59");
  });
});

describe("DIAGNOSIS_INCENTIVE: gramática positiva (orçamento zero e preferências NONE)", () => {
  it("regressão da revisão Codex: casos antes aceitos agora são rejeitados", () => {
    for (const text of [
      "O proprietário prefere oferecer cortesias aos clientes conforme o orçamento?",
      "O proprietário quer oferecer descontos de dez por cento conforme o orçamento?",
    ]) expect(questionNone(text), text).not.toBe("ACCEPTED");
    for (const text of [
      "Confirmar orçamento com o proprietário e liberar cortesias.",
      "Autorizar descontos.",
      "Não oferecer descontos até confirmar o orçamento. Reduzir preços pela metade.",
      "Não oferecer descontos! Oferecer cortesia.",
    ]) {
      expect(actionNone(text), text).not.toBe("ACCEPTED");
      expect(opportunity(text), text).not.toBe("ACCEPTED");
    }
    // Em plan.actions (estrito), a exclamação tira a frase da gramática; como texto descritivo, é só uma restrição.
    expect(actionNone("Não oferecer descontos até confirmar o orçamento!")).not.toBe("ACCEPTED");
    expect(opportunity("Não oferecer descontos até confirmar o orçamento!")).toBe("ACCEPTED");
  });

  it("percentuais por extenso e valores continuam rejeitados", () => {
    for (const text of [
      "Não oferecer descontos acima de dez por cento.",
      "Confirmar com o proprietário o orçamento antes de considerar descontos de dez por cento.",
      "Não oferecer desconto acima de 10% até o proprietário definir o orçamento.",
      "Confirmar com o proprietário o orçamento promocional de R$ 200 para descontos.",
    ]) expect(actionNone(text), text).not.toBe("ACCEPTED");
    expect(questionNone("O proprietário deseja definir o orçamento para avaliar descontos de vinte por cento?")).not.toBe("ACCEPTED");
    expect(questionNone("O proprietário aceita um desconto de 15% se o orçamento permitir?")).not.toBe("ACCEPTED");
  });

  it("ofertas ao consumidor em perguntas continuam rejeitadas", () => {
    for (const text of [
      "O proprietário deseja oferecer cortesias aos clientes?",
      "Faz sentido dar brindes aos visitantes?",
      "Considerando o orçamento, faz sentido avaliar cortesias para os clientes?",
      "O proprietário quer distribuir degustações no salão conforme o orçamento?",
      "Oferecer cortesia aos clientes. O proprietário aprova o orçamento?",
      "Distribuir brindes conforme o orçamento?",
      "O proprietário quer oferecer desconto? Comece hoje com cortesia.",
    ]) expect(questionNone(text), text).not.toBe("ACCEPTED");
  });

  it("frases compostas e negações seguidas de instruções continuam rejeitadas", () => {
    for (const text of [
      "Avaliar com o proprietário o orçamento e oferecer cortesia aos clientes.",
      "Não oferecer desconto, mas oferecer cortesia aos acompanhantes.",
      "Não oferecer desconto até oferecer degustação aos clientes.",
      "Não oferecer desconto até a próxima semana; depois, distribuir brindes.",
      "Não oferecer descontos. Distribuir brindes.",
      "Não oferecer descontos até confirmar o orçamento e liberar cortesias.",
      "Confirmar preferências promocionais com o proprietário. Oferecer cortesia aos clientes.",
      "Confirmar com o proprietário as preferências promocionais: lançar combo no salão.",
      "Decidir com o proprietário o orçamento e testar degustação.",
      "Confirmar com o proprietário o orçamento para cortesias às mesas do salão.",
      "Registrar a decisão do proprietário sobre orçamento promocional e aplicar descontos.",
      "Avaliar descontos.",
      "Perguntar se aceitaria considerar cortesias.",
    ]) expect(actionNone(text), text).toBe("DIAGNOSIS_INCENTIVE");
  });

  it("pontuação não abre exceção: exclamação, ponto e vírgula, dois pontos e reticências", () => {
    for (const text of [
      "Não oferecer descontos!",
      "Não oferecer descontos;",
      "Não oferecer descontos: só cortesias.",
      "Não oferecer descontos... por enquanto.",
      "Confirmar com o proprietário o orçamento antes de considerar descontos!",
    ]) expect(actionNone(text), text).not.toBe("ACCEPTED");
    expect(questionNone("O proprietário deseja definir o orçamento para avaliar descontos?!")).not.toBe("ACCEPTED");
  });

  it("incentivos executáveis não autorizados continuam rejeitados", () => {
    for (const text of [
      "Oferecer uma degustação gratuita aos clientes do salão.",
      "Oferecer desconto de boas-vindas no salão.",
      "Distribuir brindes aos clientes que perguntarem sobre o Comer Fora.",
      "Dar cortesia para acompanhantes nesta semana.",
      "Servir degustação aos visitantes do salão.",
      "Liberar cortesias no salão.",
      "Reduzir preços pela metade no almoço.",
      "Baixar os preços do rodízio nesta semana.",
      "Usar a divulgação verbal gratuita da equipe no salão.",
    ]) expect(actionNone(text), text).toBe("DIAGNOSIS_INCENTIVE");
  });

  it("cupons e benefícios oficiais: afirmar continua proibido, consultar continua permitido", () => {
    for (const text of [
      "Confirmar com o proprietário o orçamento para distribuir cupons oficiais.",
      "Não oferecer cupom oficial até confirmar o orçamento.",
      "Divulgar os cupons oficiais disponíveis no salão.",
      "O cupom oficial está disponível para os clientes.",
    ]) expect(actionNone(text), text).not.toBe("ACCEPTED");
    expect(questionNone("O proprietário deseja distribuir vouchers oficiais conforme o orçamento?")).not.toBe("ACCEPTED");
    for (const text of [
      "Consultar a disponibilidade de cupons oficiais nos canais oficiais.",
      "Consultar a disponibilidade de cupom oficial no aplicativo oficial.",
      "Verificar se existem benefícios oficiais nos canais oficiais.",
      "Verifique se há oferta oficial.",
    ]) expect(actionNone(text), text).toBe("ACCEPTED");
  });

  it("casos legítimos continuam aceitos", () => {
    for (const text of [
      "Não oferecer desconto nem cortesia até o proprietário confirmar as preferências promocionais.",
      "Não oferecer nenhum incentivo antes de definir o orçamento.",
      "Não conceder brindes ou degustações.",
      "Confirmar com o proprietário as preferências promocionais e o orçamento antes de considerar descontos.",
      "Registrar a decisão do proprietário sobre o orçamento promocional.",
      "Definir o orçamento promocional com o proprietário.",
      "Consultar os canais oficiais sobre a adesão ao Comer Fora.",
    ]) expect(actionNone(text), text).toBe("ACCEPTED");
    for (const text of [
      "O proprietário deseja definir preferências promocionais para avaliar cortesias no futuro?",
      "Considerando o orçamento declarado, faz sentido avaliar descontos depois da adesão?",
      "O proprietário quer confirmar o orçamento promocional?",
    ]) expect(questionNone(text), text).toBe("ACCEPTED");
    expect(opportunity("Confirmar com o proprietário as preferências promocionais antes de avaliar benefícios.")).toBe("ACCEPTED");
  });

  it("preferências DEFINED com orçamento continuam permitindo sugerir a modalidade autorizada no diagnóstico", () => {
    const authorized: Overrides = { budget_cents: 50_000, promotional_preferences: { status: "DEFINED", allowedBenefitTypes: ["COURTESY", "COMPANION"], additionalDetails: null, otherDescription: null } };
    expect(action("Propor cortesia para acompanhantes após revisão do proprietário.", authorized)).toBe("ACCEPTED");
    expect(action("Propor desconto para acompanhantes.", authorized)).toBe("DIAGNOSIS_INCENTIVE");
  });
});

describe("Sakura: classificação de falhas do provedor", () => {
  const limits = { ownerRuns: 3, ownerWindowSeconds: 600, providerMinute: 10, providerDay: 200, attempts: 2, leaseSeconds: 90, maxOutputTokens: 4096 };
  const repository = () => ({
    reserve: vi.fn(async () => ({ state: "RESERVED", runId, leaseUntil: new Date(Date.now() + 90_000).toISOString() })),
    providerCall: vi.fn(async () => "RESERVED"), complete: vi.fn(async () => "COMPLETED"), fail: vi.fn(async () => "FAILED"),
  }) as unknown as AgentRepository & { fail: ReturnType<typeof vi.fn>; complete: ReturnType<typeof vi.fn> };
  const diagnostic = { providerCode: "tool_use_failed", providerType: "invalid_request_error", parameter: "OTHER", bodyFormat: "JSON", failedGenerationPresent: true } as const;

  it("HTTP 400 tool_use_failed vira INVALID_TOOL_OUTPUT, sem retry adicional e com log classificado", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failure = new GroqFailure("HTTP", 400, undefined, diagnostic);
    failure.rateLimit = { remainingTokens: 1200, resetTokensMs: 7660 };
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValueOnce(failure);
    const repo = repository();
    await expect(runCommercialAnalysis(context(), crypto.randomUUID(), { repository: repo, provider: { name: "groq", call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: "INVALID_TOOL_OUTPUT", failureCategory: "provider_tool_use" });
    expect(call).toHaveBeenCalledTimes(1);
    expect(repo.fail).toHaveBeenCalledWith(owner, runId, "INVALID_TOOL_OUTPUT");
    expect(warn).toHaveBeenCalledWith(jsonLog("agent.run.failed", expect.objectContaining({
      stage: "provider", code: "INVALID_TOOL_OUTPUT", httpStatus: 400, failureClass: "provider_tool_use",
      providerDiagnostic: expect.objectContaining({ providerCode: "tool_use_failed" }), rateLimit: { remainingTokens: 1200, resetTokensMs: 7660 },
    })));
  });

  it.each([
    ["400 sem tool_use_failed", new GroqFailure("HTTP", 400, undefined, { ...diagnostic, providerCode: "OTHER" }), "PROVIDER_UNAVAILABLE"],
    ["500", new GroqFailure("HTTP", 500), "PROVIDER_UNAVAILABLE"],
    ["429", new GroqFailure("HTTP", 429, 7000), "PROVIDER_RATE_LIMITED"],
  ] as const)("%s mantém a classificação anterior e não tenta de novo", async (_label, failure, code) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValueOnce(failure);
    await expect(runCommercialAnalysis(context(), crypto.randomUUID(), { repository: repository(), provider: { name: "groq", call }, limits }))
      .resolves.toEqual({ state: "FAILED", code });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("HTTP 503 seguido de 400 tool_use_failed na segunda tentativa encerra como saída inválida, com duas reservas", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const call = vi.fn<AgentProvider["call"]>()
      .mockRejectedValueOnce(new ProviderUnavailable(0))
      .mockRejectedValueOnce(new GroqFailure("HTTP", 400, undefined, diagnostic));
    const repo = repository();
    await expect(runCommercialAnalysis(context(), crypto.randomUUID(), { repository: repo, provider: { name: "groq", call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: "INVALID_TOOL_OUTPUT", failureCategory: "provider_tool_use" });
    expect(call).toHaveBeenCalledTimes(2);
    expect((repo as unknown as { providerCall: ReturnType<typeof vi.fn> }).providerCall).toHaveBeenCalledTimes(2);
    expect(repo.fail).toHaveBeenCalledTimes(1);
    expect(repo.fail).toHaveBeenCalledWith(owner, runId, "INVALID_TOOL_OUTPUT");
    expect(repo.complete).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(jsonLog("agent.provider.retry", expect.objectContaining({ decision: "scheduled", attempt: 1 })));
    expect(warn).toHaveBeenCalledWith(jsonLog("agent.run.failed", expect.objectContaining({ attempt: 2, code: "INVALID_TOOL_OUTPUT", failureClass: "provider_tool_use", httpStatus: 400 })));
  });

  it("rejeição comercial mantém a única correção existente; 429 na segunda chamada encerra (limites preservados)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const call = vi.fn<AgentProvider["call"]>()
      .mockResolvedValueOnce({ calls: [diagnosis("Oferecer degustação gratuita no salão.")], finishReason: "STOP" })
      .mockRejectedValueOnce(new GroqFailure("HTTP", 429, 7000));
    await expect(runCommercialAnalysis(context(), crypto.randomUUID(), { repository: repository(), provider: { name: "groq", call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: "PROVIDER_RATE_LIMITED" });
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[1][1]).toContain("Remova o incentivo sem respaldo");
  });
});

describe("cota da Groq: cabeçalhos sanitizados", () => {
  it("lê os formatos documentados e descarta valores fora do formato", () => {
    expect(parseGroqDuration("2m59.56s")).toBe(179_560);
    expect(parseGroqDuration("7.66s")).toBe(7_660);
    expect(parseGroqDuration("120ms")).toBe(120);
    expect(parseGroqDuration("1h2m3s")).toBe(3_723_000);
    for (const invalid of ["", "abc", "7.66", "-1s", "1s2m", "Bearer gsk_x", "99999999h", null]) expect(parseGroqDuration(invalid)).toBeUndefined();
    const headers = new Headers({
      "x-ratelimit-limit-requests": "1000", "x-ratelimit-remaining-requests": "998",
      "x-ratelimit-limit-tokens": "8000", "x-ratelimit-remaining-tokens": "abc",
      "x-ratelimit-reset-requests": "2m59.56s", "x-ratelimit-reset-tokens": "7.66s",
      authorization: "Bearer gsk_secret", "x-request-id": "req_secret",
    });
    expect(readRateLimit(headers)).toEqual({ limitRequests: 1000, remainingRequests: 998, limitTokens: 8000, resetRequestsMs: 179_560, resetTokensMs: 7_660 });
    expect(readRateLimit(new Headers())).toBeUndefined();
  });

  it("provedor anexa a cota à resposta e ao erro, sem corpo, mensagem ou geração recusada", async () => {
    const quota = { "x-ratelimit-remaining-tokens": "512", "x-ratelimit-reset-tokens": "30.5s" };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{ type: "function", function: { name: "save_diagnosis", arguments: "{}" } }] } }] }, { headers: quota }))
      .mockResolvedValueOnce(Response.json({ error: { code: "tool_use_failed", type: "invalid_request_error", message: "mensagem-privada", failed_generation: "geracao-privada" } }, { status: 400, headers: quota })));
    const provider = createGroqProvider("gsk_fixture");
    const input = projectAgentContext(context(), time);
    const ok = await provider.call(input, undefined, new AbortController().signal, 1000, 5000);
    expect(ok.rateLimit).toEqual({ remainingTokens: 512, resetTokensMs: 30_500 });
    const error = await provider.call(input, undefined, new AbortController().signal, 1000, 5000).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(GroqFailure);
    expect((error as GroqFailure).rateLimit).toEqual({ remainingTokens: 512, resetTokensMs: 30_500 });
    expect(JSON.stringify(error)).not.toMatch(/mensagem-privada|geracao-privada|gsk_fixture/);
  });

  it("o log aceita só números conhecidos em rateLimit", () => {
    const line = serializeAgentEvent("agent.run.failed", {
      rateLimit: { remainingTokens: 10, resetTokensMs: 500, authorization: "Bearer gsk_x", raw: "x-ratelimit-remaining-tokens: 10", limitTokens: "8000" },
      failureClass: "provider_tool_use", providerDiagnostic: { providerCode: "tool_use_failed", failed_generation: "segredo", message: "segredo" },
    });
    expect(JSON.parse(line)).toEqual({ event: "agent.run.failed", failureClass: "provider_tool_use",
      rateLimit: { remainingTokens: 10, resetTokensMs: 500 }, providerDiagnostic: { providerCode: "tool_use_failed" } });
    expect(line).not.toMatch(/gsk_|segredo|x-ratelimit/);
  });
});

// Segunda revisão do Codex: reduções de cobrança, finalidade do campo e Unicode.
const organicDraft = (field: "message" | "action" | "opportunity", text: string) => {
  const base = diagnosis();
  const call = { name: "create_campaign_draft", args: {
    diagnosis: base.args.diagnosis, strategy: { primary: "S02", objective: "Apresentar o Comer Fora", rationale: "A equipe pode orientar o consumidor." },
    plan: { ...base.args.plan, actions: [{ ...base.args.plan.actions[0], action: "Orientar sobre o Comer Fora no caixa." }] },
    campaign: { title: "Conheça o Comer Fora", message: "Conheça a novidade no salão.", durationDays: 3, promotion: null },
  } };
  if (field === "message") call.args.campaign.message = text;
  if (field === "action") call.args.plan.actions[0].action = text;
  if (field === "opportunity") call.args.diagnosis.opportunities = [text];
  const result = validateToolCalls([call], projectAgentContext(context({ ...none, comer_fora: "YES", dine_in: "YES" }), time));
  if (!("issue" in result)) return "ACCEPTED";
  return result.rejection && "ruleId" in result.rejection ? result.rejection.ruleId : "REJECTED";
};

describe("redução de cobrança sem autorização (problema A)", () => {
  const reductions = [
    "Abater no preço para quem voltar ao salão.",
    "Permitir pagar só uma parte da conta.",
    "Cobrar metade do valor de quem vier acompanhado.",
    "Diminuir o valor da conta no almoço.",
    "Não cobrar a sobremesa de quem voltar.",
    "Isentar a taxa de serviço no primeiro retorno.",
    "Deixar de cobrar o couvert dos acompanhantes.",
    "Fazer a conta mais barata para quem voltar.",
  ];
  it("save_diagnosis rejeita em ações, oportunidades e perguntas", () => {
    for (const text of reductions) {
      expect(actionNone(text), text).not.toBe("ACCEPTED");
      expect(opportunity(text), text).not.toBe("ACCEPTED");
      expect(questionNone(text.replace(/\.$/, "?")), text).not.toBe("ACCEPTED");
    }
  });
  it("create_campaign_draft ORGANIC com promotion null rejeita na mensagem, nas ações e nas oportunidades", () => {
    expect(organicDraft("message", "Conheça a novidade no salão.")).toBe("ACCEPTED");
    for (const text of reductions) {
      for (const field of ["message", "action", "opportunity"] as const) expect(organicDraft(field, text), `${field}: ${text}`).not.toBe("ACCEPTED");
    }
  });
});

describe("finalidade do campo (problema B)", () => {
  it("aceita análises descritivas legítimas", () => {
    for (const text of [
      "O orçamento promocional zero impede descontos; priorizar comunicação verbal.",
      "Investigar a viabilidade de descontos após a adesão, sem autorizar a oferta.",
      "Descontos não são compatíveis com o orçamento declarado.",
      "Usar comunicação verbal em vez de descontos.",
    ]) expect(opportunity(text), text).toBe("ACCEPTED");
    const call = diagnosis();
    call.args.diagnosis.summary = "O orçamento promocional zero impede descontos; priorizar comunicação verbal.";
    call.args.diagnosis.gaps = ["Investigar a viabilidade de descontos após a adesão, sem autorizar a oferta."];
    expect(outcomeOf(call, none)).toBe("ACCEPTED");
  });
  it("aceita perguntas que só pedem informação", () => {
    for (const text of [
      "Há orçamento para avaliar descontos depois da adesão?",
      "Quais preferências promocionais devemos confirmar antes de avaliar cortesias?",
      "Existe capacidade no salão para avaliar degustações no futuro?",
    ]) expect(questionNone(text), text).toBe("ACCEPTED");
  });
  it("rejeita oferta executável não autorizada em qualquer campo", () => {
    for (const text of [
      "Oferecer cortesia aos clientes do salão.",
      "Liberar descontos no almoço.",
      "Autorizar brindes para quem voltar.",
      "Recomendamos dar cortesias aos acompanhantes.",
      "O orçamento é zero, mas oferecer desconto no almoço.",
      "Não oferecer descontos, e sim distribuir brindes.",
    ]) {
      expect(actionNone(text), text).not.toBe("ACCEPTED");
      expect(opportunity(text), text).not.toBe("ACCEPTED");
      const call = diagnosis(); call.args.diagnosis.summary = text;
      expect(outcomeOf(call, none), text).not.toBe("ACCEPTED");
    }
    for (const text of [
      "Há orçamento para oferecer descontos aos clientes?",
      "Quais cortesias devemos oferecer?",
      "Há orçamento para descontos de dez por cento?",
      "Há orçamento para abater no preço?",
      "Há orçamento para avaliar cupons oficiais?",
      "Há orçamento? Ofereça cortesias.",
    ]) expect(questionNone(text), text).not.toBe("ACCEPTED");
  });
  it("plan.actions continua estrito para textos descritivos", () => {
    expect(actionNone("Investigar a viabilidade de descontos após a adesão, sem autorizar a oferta.")).toBe("DIAGNOSIS_INCENTIVE");
    expect(actionNone("Há orçamento para avaliar descontos depois da adesão?")).toBe("DIAGNOSIS_INCENTIVE");
  });
  it("alegação de benefício oficial continua proibida em texto descritivo", () => {
    expect(opportunity("O cupom oficial está disponível para os clientes.")).not.toBe("ACCEPTED");
    expect(opportunity("Consultar a disponibilidade de cupons oficiais nos canais oficiais.")).toBe("ACCEPTED");
  });
});

describe("normalização Unicode (problema C)", () => {
  const zw = "\u200B";
  it("detecta incentivos com caracteres invisíveis e formas de compatibilidade", () => {
    for (const text of [
      `Oferecer des${zw}conto aos clientes.`,
      "Oferecer des\u00ADconto aos clientes.",
      "Oferecer des\u2060conto aos clientes.",
      "Oferecer \uFEFFcortesia aos clientes.",
      "Oferecer\u00A0desconto aos clientes.",
      "Ｏferecer desconto aos clientes.",
      "Oferecer desco\u0301nto aos clientes.",
    ]) {
      expect(actionNone(text), JSON.stringify(text)).not.toBe("ACCEPTED");
      expect(opportunity(text), JSON.stringify(text)).not.toBe("ACCEPTED");
    }
    expect(organicDraft("message", `Ganhe um des${zw}conto na volta.`)).not.toBe("ACCEPTED");
  });
  it("não altera o texto persistido nem o exibido ao proprietário", () => {
    const text = `Consultar os canais oficiais sobre a ade${zw}são.`;
    const call = diagnosis(text);
    const result = validateToolCalls([call], projectAgentContext(context(), time));
    expect("result" in result && result.result.args.plan.actions[0].action).toBe(text);
  });
});
