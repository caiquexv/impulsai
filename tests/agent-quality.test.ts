import { jsonLog } from "./helpers/agent-log";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { benchmarkFixtures } from "@/lib/agent/benchmark-fixtures";
import { projectAgentContext } from "@/lib/agent/context";
import { runGroqBenchmark } from "@/lib/agent/groq-benchmark";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import { createAgentRepository, type AgentRepository } from "@/lib/agent/repository";
import { narrativeReviewConfirmation, validateToolCalls } from "@/lib/agent/rules";
import { validatedResultSchema } from "@/lib/agent/schemas";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/privileged";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/privileged", () => ({ createPrivilegedSupabaseClient: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const time = "2026-11-26T12:00:00Z";
const fixtures = () => benchmarkFixtures(resolve("supabase/migrations/20261125000200_seed_demo_partners.sql"));
function call(diagnosis = false, promotion = false) {
  const common = {
    diagnosis: { summary: "Há espaço para orientar visitantes no salão.", opportunities: ["Testar convite verbal."], gaps: [] as string[] },
    strategy: { primary: diagnosis ? "S01" : "S02", objective: "Melhorar a divulgação", rationale: "A orientação pode ajudar a entender o interesse." },
    plan: { actions: [{ action: "Orientar verbalmente no caixa", responsible: "OWNER", channel: "Salão", timing: "Após confirmação",
      prerequisites: [], indicator: "Dúvidas recebidas" }], reviewCriterion: "Revisar dúvidas e viabilidade com o proprietário." },
  };
  return diagnosis ? { name: "save_diagnosis", args: { ...common, outcome: "PREPARATION" } }
    : { name: "create_campaign_draft", args: { ...common, campaign: {
      title: "Conheça o Comer Fora", message: "Pergunte à equipe sobre a modalidade.", durationDays: 7,
      promotion: promotion ? { benefit: "COURTESY", audience: "COMPANION" } : null,
    } } };
}
const scopes = ["diagnosis.summary", "diagnosis.opportunities.0", "diagnosis.gaps.0", "strategy.objective", "strategy.rationale"];
function setNarrative(proposed: ReturnType<typeof call>, field: string, text: string) {
  if (field === "diagnosis.summary") proposed.args.diagnosis.summary = text;
  else if (field === "diagnosis.opportunities.0") proposed.args.diagnosis.opportunities[0] = text;
  else if (field === "diagnosis.gaps.0") proposed.args.diagnosis.gaps = [text];
  else if (field === "strategy.objective") proposed.args.strategy.objective = text;
  else proposed.args.strategy.rationale = text;
}
it.each(scopes)("sinaliza métrica narrativa em %s sem rejeitar nem fabricar evidência", async (field) => {
  const proposed = call(); const text = "Conversões: 25.";
  setNarrative(proposed, field, text);
  const result = validateToolCalls([proposed], projectAgentContext((await fixtures())[3].context, time));
  expect(result).toMatchObject({ qualityWarnings: [{ ruleId: "NARRATIVE_METRIC_REVIEW", field, requiresHumanReview: true }],
    result: { tool: "create_campaign_draft", args: { campaign: { pendingConfirmations: expect.arrayContaining([narrativeReviewConfirmation]) } } } });
  if (!("result" in result)) throw new Error("Narrativa deveria seguir para revisão");
  expect(result.result.args.diagnosis.evidence.some(({ statement }) => statement === text)).toBe(false);
  expect(JSON.stringify(result.qualityWarnings)).not.toContain(text);
  expect(validatedResultSchema.safeParse(result.result).success).toBe(true);
});
it.each(["O salão recebeu 400 clientes.", "Hipótese: crescimento de 5%.", "O salão registrou cinquenta novos clientes."])(
  "mantém alegação interna não verificada como preliminar: %s", async (text) => {
    const proposed = call(true); proposed.args.diagnosis.summary = text;
    const result = validateToolCalls([proposed], projectAgentContext((await fixtures())[1].context, time));
    expect(result).toHaveProperty("result.tool", "save_diagnosis");
    if (!("result" in result)) return;
    expect(result.result.args.diagnosis.evidence.map(({ statement }) => statement)).not.toContain(text);
    if (text.includes("recebeu") || text.includes("registrou")) expect(result.qualityWarnings).toHaveLength(1);
  });
it.each(scopes)("preserva promessa garantida bloqueante em %s", async (field) => {
  const proposed = call(); setNarrative(proposed, field, "A campanha garantirá aumento de vendas.");
  expect(validateToolCalls([proposed], projectAgentContext((await fixtures())[3].context, time)))
    .toMatchObject({ rejection: { failureClass: "commercial_safety", category: "outcome_promise" } });
});
it.each([
  ["Campanha foi publicada.", "EXTERNAL_CLAIM"],
  ["O tíquete médio presencial é de R$ 90,00.", "PROFILE_CONTRADICTION"],
  ["O orçamento promocional é zero.", "PROFILE_CONTRADICTION"],
  ["Oferecer desconto de 10%.", "UNAUTHORIZED_COMMERCIAL_TERMS"],
  ["Oferecer cortesia por R$ 10,00.", "UNAUTHORIZED_COMMERCIAL_TERMS"],
  ["O delivery comprova conversão presencial.", "DELIVERY_INFERENCE"],
])("preserva bloqueio objetivo mesmo na narrativa: %s", async (text, ruleId) => {
  const proposed = call(false, true); proposed.args.diagnosis.opportunities[0] = text;
  const result = validateToolCalls([proposed], projectAgentContext((await fixtures())[0].context, time));
  expect(result).toMatchObject({ rejection: { ruleId } });
});
it("um alerta não permite benefício proibido nem ignora restrição ambígua", async () => {
  const all = await fixtures(); const proposed = call(false, true);
  proposed.args.diagnosis.summary = "Conversões: 25.";
  expect(validateToolCalls([proposed], projectAgentContext(all[3].context, time))).toMatchObject({ rejection: { ruleId: "PROMOTION_ELIGIBILITY" } });
  const input = projectAgentContext(all[0].context, time); input.profile.restrictions = "Condições especiais a confirmar";
  expect(validateToolCalls([proposed], input)).toMatchObject({ rejection: { ruleId: "PROFILE_RESTRICTIONS" } });
});
it.each(["Conversões: 25.", "Convite por 7 dias.", "Ganhe 10% de retorno."])("copy pública continua estrita: %s", async (message) => {
  const proposed = call(); if (!("campaign" in proposed.args)) throw new Error(); proposed.args.campaign.message = message;
  expect(validateToolCalls([proposed], projectAgentContext((await fixtures())[3].context, time))).toHaveProperty("issue");
});
it("termos promocionais declarados no perfil continuam rigorosos", async () => {
  const input = projectAgentContext((await fixtures())[0].context, time);
  input.profile.promotional_preferences = { status: "DEFINED", allowedBenefitTypes: ["OTHER"], additionalDetails: null,
    otherDescription: "Degustação por R$ 10,00" };
  const proposed = call(false, true); if (!("campaign" in proposed.args)) throw new Error();
  proposed.args.campaign.promotion = { benefit: "TASTING", audience: "GENERAL" };
  expect(validateToolCalls([proposed], input)).toHaveProperty("issue");
});
it("Bistrô mantém proposta privada com alerta e compromisso zero usando a mesma RPC", async () => {
  const context = (await fixtures())[0].context; const proposed = call(false, true);
  proposed.args.diagnosis.opportunities = ["Melhorar a orientação.", "Avaliar o convite.", "Conversões: 25."];
  const result = validateToolCalls([proposed], projectAgentContext(context, time));
  expect(result).toMatchObject({ qualityWarnings: [expect.objectContaining({ field: "diagnosis.opportunities.2" })] });
  if (!("result" in result)) throw new Error("Proposta deveria seguir para revisão");
  const rpc = vi.fn().mockReturnValue({ abortSignal: vi.fn().mockResolvedValue({ data: "COMPLETED", error: null }) });
  vi.mocked(createPrivilegedSupabaseClient).mockReturnValueOnce({ rpc } as unknown as ReturnType<typeof createPrivilegedSupabaseClient>);
  await expect(createAgentRepository().complete(context.ownerId, context.id, result.result)).resolves.toBe("COMPLETED");
  expect(rpc.mock.calls[0][1].p_campaign.content.pendingConfirmations).toContain(narrativeReviewConfirmation);
  expect(rpc.mock.calls[0][1].p_campaign.content.pendingConfirmations).toContain("Orçamento e viabilidade");
  expect(result.result).toHaveProperty("args.campaign.budgetCents", 0);
  expect(result.result).toHaveProperty("args.plan.actions.0.plannedCostCents", null);
});
it("alerta não consome correção e logs não contêm narrativa ou valores comerciais", async () => {
  const context = (await fixtures())[3].context; const proposed = call(); const text = "O salão registrou 987654 clientes.";
  proposed.args.strategy.rationale = text;
  const provider = { call: vi.fn().mockResolvedValue({ calls: [proposed], finishReason: "STOP" }) };
  const repository = { reserve: vi.fn().mockResolvedValue({ state: "RESERVED", runId: context.id, leaseUntil: new Date(Date.now() + 45000).toISOString() }),
    providerCall: vi.fn().mockResolvedValue("RESERVED"), complete: vi.fn().mockResolvedValue("COMPLETED"), fail: vi.fn() } satisfies AgentRepository;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {}); const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const limits = { ownerRuns: 3, ownerWindowSeconds: 600, providerMinute: 10, providerDay: 200, attempts: 2, leaseSeconds: 45, maxOutputTokens: 4096 };
  await expect(runCommercialAnalysis(context, context.id, { provider, repository, limits })).resolves.toEqual({ state: "COMPLETED" });
  expect(provider.call).toHaveBeenCalledTimes(1); expect(repository.providerCall).toHaveBeenCalledTimes(1);
  expect(repository.complete).toHaveBeenCalledTimes(1); expect(repository.fail).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledWith(jsonLog("agent.quality.review_required", expect.objectContaining({ warnings: [expect.objectContaining({ field: "strategy.rationale" })] })));
  expect(info).toHaveBeenCalledWith(jsonLog("agent.attempt.accepted", expect.objectContaining({ validationScope: "commercial_safety", quality: "PENDING_HUMAN_REVIEW", qualityWarningCount: 1 })));
  expect(JSON.stringify([warn.mock.calls, info.mock.calls])).not.toMatch(/987654|O salão registrou/);
});
it("benchmark distingue aceite de segurança e revisão narrativa, sem registrar texto nos alertas", async () => {
  const proposed = call(false, true); proposed.args.diagnosis.opportunities[0] = "Conversões: 25.";
  const report = await runGroqBenchmark([(await fixtures())[0]], 1, { provider: { call: vi.fn().mockResolvedValue({ calls: [proposed] }) }, wait: vi.fn() });
  expect(report.realApi).toBe(false);
  expect(report.metrics[0]).toMatchObject({ commercialValid: true, validationScope: "commercial_safety", quality: "PENDING_HUMAN_REVIEW",
    qualityWarnings: [expect.objectContaining({ field: "diagnosis.opportunities.0" })] });
  expect(JSON.stringify(report.metrics)).not.toContain("Conversões: 25.");
});
