import { jsonLog } from "./helpers/agent-log";
import { afterEach, expect, it, vi } from "vitest";
import { initialProfile, type PartnerProfile } from "@/lib/commercial/contracts";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { projectAgentContext } from "@/lib/agent/context";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import { createAgentProvider } from "@/lib/agent/provider";
import { validateToolCalls } from "@/lib/agent/rules";
import type { AgentRepository } from "@/lib/agent/repository";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const owner = "a4400000-0000-4000-9000-000000000099";
const id = "a4400000-0000-4000-9000-000000000003";
const time = "2026-11-26T12:00:00Z";
const reported = "Equipe pode orientar os clientes no caixa, utilizando recursos existentes.\nPriorizar comunicação interna e ações sem incentivos financeiros";
async function persisted(restrictions: string, imported = false, notes = "Comunicação verbal no caixa") {
  const partner: PartnerProfile = { id: "catalogo-sintetico", name: "Perfil do catálogo", category: "Restaurante",
    comer_fora: "UNKNOWN", dine_in: "UNKNOWN", delivery_ticket_cents: null, delivery_partner: true,
    summary: "Cenário sintético", gaps: [], history: null, scenario_version: 1, synthetic: true };
  const row = { ...initialProfile({ name: "Restaurante sintético", category: "Restaurante", comer_fora: "YES", dine_in: "YES",
    goal: "Melhorar divulgação presencial", budget_cents: 0,
    promotional_preferences: { status: "NONE", allowedBenefitTypes: [], otherDescription: null, additionalDetails: null },
    restrictions, notes }),
    benefits: "", id, owner_id: owner, source: imported ? "SIMULATED_PARTNER" : "MANUAL",
    partner_id: imported ? partner.id : null, imported_context: imported ? partner : null, imported_at: imported ? time : null,
    onboarding_completed_at: time, updated_at: time };
  const eq = vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }) });
  const client = { from: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({ eq }) }) };
  const context = await getCommercialContext(client as unknown as ReturnType<typeof createSupabaseServerClient>, owner);
  expect(eq).toHaveBeenCalledWith("owner_id", owner);
  if (!context) throw new Error("Contexto ausente");
  return context;
}
function draft(promotion: { benefit: string; audience: string } | null = null) {
  return { name: "create_campaign_draft", args: {
    diagnosis: { summary: "Há espaço para melhorar a orientação no salão.", opportunities: ["Orientar visitantes verbalmente."], gaps: [] },
    strategy: { primary: "S02", objective: "Melhorar divulgação presencial", rationale: "Orientação verbal com recursos confirmados." },
    plan: { actions: [{ action: "Orientar clientes verbalmente", responsible: "TEAM", channel: "Caixa", timing: "Durante o atendimento",
      prerequisites: [], indicator: "Dúvidas recebidas" }], reviewCriterion: "Revisar dúvidas e viabilidade." },
    campaign: { title: "Conheça o Comer Fora", message: "Pergunte à equipe sobre a modalidade.", durationDays: 7, promotion },
  } };
}
const limits = { ownerRuns: 3, ownerWindowSeconds: 600, providerMinute: 10, providerDay: 200, attempts: 2, leaseSeconds: 45, maxOutputTokens: 4096 };
function repository() {
  return { reserve: vi.fn().mockResolvedValue({ state: "RESERVED", runId: id, leaseUntil: new Date(Date.now() + 45000).toISOString() }),
    providerCall: vi.fn().mockResolvedValue("RESERVED"), complete: vi.fn().mockResolvedValue("COMPLETED"), fail: vi.fn().mockResolvedValue("FAILED") } satisfies AgentRepository;
}
it.each([false, true])("preserva a restrição persistida e NONE até a projeção, importado=%s", async (imported) => {
  const context = await persisted(reported, imported); const input = projectAgentContext(context, time);
  expect(context.profile.restrictions).toBe(reported);
  expect(input.profile.restrictions).toBe(reported);
  expect(input.profile.promotional_preferences?.status).toBe("NONE");
  expect(input.authorizedResources.budgetCents).toBe(0);
  expect(input.profile.comer_fora).toBe("YES"); expect(input.profile.dine_in).toBe("YES");
});
it.each([reported, "Priorizar comunicação interna e ações sem incentivos financeiros"])("reproduz rejeição por texto fora da gramática, inclusive orgânico", async (restrictions) => {
  const result = validateToolCalls([draft()], projectAgentContext(await persisted(restrictions), time));
  expect(result).toMatchObject({ rejection: { ruleId: "PROFILE_RESTRICTIONS", restrictionContext: {
    campaignKind: "ORGANIC", interpretation: "UNRECOGNIZED_TEXT",
  } } });
  expect(JSON.stringify(result)).not.toContain(restrictions);
  expect("issue" in result && result.issue).toContain("save_diagnosis com NEEDS_INFORMATION");
});
it.each(["", "Sem descontos", "Sem descontos aos finais de semana", "Sem incentivos", "Sem benefícios promocionais", "Sem cortesias"])(
  "orgânico sem incentivos passa quando a restrição promocional é reconhecida: %s", async (restrictions) => {
    const result = validateToolCalls([draft()], projectAgentContext(await persisted(restrictions), time));
    expect(result).toHaveProperty("result.args.campaign.kind", "ORGANIC");
    expect(result).toHaveProperty("result.args.campaign.budgetCents", 0);
  });
it("separação manual dos campos preserva orientação e política financeira sem liberar incentivos", async () => {
  const context = await persisted("Sem incentivos", false, "Comunicação verbal no caixa.\n" + reported);
  const input = projectAgentContext(context, time);
  expect(input.profile.notes).toContain(reported);
  expect(input.profile.promotional_preferences?.status).toBe("NONE");
  expect(input.authorizedResources.budgetCents).toBe(0);
  expect(validateToolCalls([draft()], input)).toHaveProperty("result.args.campaign.kind", "ORGANIC");
  expect(validateToolCalls([draft({ benefit: "COURTESY", audience: "GENERAL" })], input)).toHaveProperty("issue");
});
it("incentivo implícito é rejeitado por sua própria regra após uma restrição reconhecida", async () => {
  const call = draft(); call.args.plan.actions[0].action = "Oferecer cortesia";
  expect(validateToolCalls([call], projectAgentContext(await persisted("Sem descontos"), time)))
    .toMatchObject({ rejection: { ruleId: "ORGANIC_NO_INCENTIVES" } });
});
it("texto não interpretado mascara a checagem posterior de incentivo, sem comprovar que a saída original era orgânica", async () => {
  const input = projectAgentContext(await persisted(reported), time);
  expect(validateToolCalls([draft({ benefit: "COURTESY", audience: "GENERAL" })], input))
    .toMatchObject({ rejection: { ruleId: "PROFILE_RESTRICTIONS", restrictionContext: { campaignKind: "PROMOTIONAL_PROPOSAL", interpretation: "UNRECOGNIZED_TEXT" } } });
});
it.each(["Divulgação somente com confirmação da equipe", "Não operar aos domingos", "Sem descontos e condições especiais"])(
  "não ignora restrição operacional ou ambígua: %s", async (restrictions) => {
    expect(validateToolCalls([draft()], projectAgentContext(await persisted(restrictions), time))).toHaveProperty("issue");
  });
it("mantém cortesia autorizada distinta de desconto, sem usar terça para liberar desconto proibido", async () => {
  const input = projectAgentContext(await persisted("Sem descontos aos finais de semana"), time);
  input.authorizedResources.budgetCents = 15000;
  input.profile.promotional_preferences = { status: "DEFINED", allowedBenefitTypes: ["COURTESY", "COMPANION", "DISCOUNT"], otherDescription: null, additionalDetails: null };
  const courtesy = draft({ benefit: "COURTESY", audience: "COMPANION" });
  courtesy.args.plan.actions[0].timing = "Terça-feira a confirmar";
  expect(validateToolCalls([courtesy], input)).toHaveProperty("result");
  const discount = draft({ benefit: "DISCOUNT", audience: "GENERAL" }); discount.args.plan.actions[0].timing = "Terça-feira";
  expect(validateToolCalls([discount], input)).toMatchObject({ rejection: { ruleId: "PROFILE_RESTRICTIONS", restrictionContext: { interpretation: "MECHANIC_CONFLICT" } } });
  input.profile.promotional_preferences.allowedBenefitTypes = ["COURTESY"];
  expect(validateToolCalls([courtesy], input)).toMatchObject({ rejection: { ruleId: "PROMOTION_PREFERENCES" } });
});
it("feedback específico permite concluir diagnóstico na segunda tentativa sem campanha", async () => {
  const context = await persisted(reported); const organic = draft();
  const common = { diagnosis: organic.args.diagnosis, strategy: organic.args.strategy, plan: organic.args.plan };
  const diagnostic = { name: "save_diagnosis", args: { ...common, outcome: "NEEDS_INFORMATION" } };
  const provider = { call: vi.fn().mockResolvedValueOnce({ calls: [organic] }).mockResolvedValueOnce({ calls: [diagnostic] }) };
  const repo = repository(); vi.spyOn(console, "info").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await expect(runCommercialAnalysis(context, id, { provider, repository: repo, limits })).resolves.toEqual({ state: "COMPLETED" });
  expect(provider.call.mock.calls[1][1]).toContain("Não repita create_campaign_draft");
  expect(provider.call).toHaveBeenCalledTimes(2);
  expect(repo.complete).toHaveBeenCalledWith(owner, id, expect.objectContaining({ tool: "save_diagnosis" }));
  expect(JSON.stringify(warn.mock.calls)).not.toContain(reported);
});
it("429 do Groq tem origem provider, um HTTP e Retry-After sanitizado, sem retry", async () => {
  vi.stubEnv("AGENT_PROVIDER", "groq"); vi.stubEnv("GROQ_API_KEY", "fixture");
  const fetch = vi.fn().mockResolvedValue(Response.json({ error: { code: "rate_limit_exceeded", message: "valor-privado" } }, { status: 429, headers: { "Retry-After": "12" } }));
  vi.stubGlobal("fetch", fetch); const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const repo = repository();
  await expect(runCommercialAnalysis(await persisted("Sem incentivos"), id, { provider: createAgentProvider(), repository: repo, limits }))
    .resolves.toEqual({ state: "FAILED", code: "PROVIDER_RATE_LIMITED" });
  expect(fetch).toHaveBeenCalledTimes(1); expect(repo.providerCall).toHaveBeenCalledTimes(1);
  expect(repo.complete).not.toHaveBeenCalled();
  expect(repo.fail).toHaveBeenCalledWith(owner, id, "RATE_LIMITED");
  expect(warn).toHaveBeenCalledWith(jsonLog("agent.run.failed", expect.objectContaining({ stage: "provider", httpStatus: 429, quotaOrigin: "provider", retryAfterMs: 12000 })));
  expect(JSON.stringify(warn.mock.calls)).not.toContain("valor-privado");
});
