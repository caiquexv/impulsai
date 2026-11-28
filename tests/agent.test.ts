import { jsonLog } from "./helpers/agent-log";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateCommercialAnalysis } from "@/app/(owner)/inteligencia-comercial/actions";
import { AnalysisResult } from "@/components/analysis-result";
import { initialProfile, normalizeContext, type PartnerProfile } from "@/lib/commercial/contracts";
import type { PromotionalPreferences } from "@/lib/commercial/promotional-preferences";
import { projectAgentContext } from "@/lib/agent/context";
import { guidelinesVersion } from "@/lib/agent/guidelines";
import { runCommercialAnalysis } from "@/lib/agent/orchestrator";
import { createAgentProvider, ProviderUnavailable, type AgentProvider } from "@/lib/agent/provider";
import { buildValidatedResult, validateToolCalls } from "@/lib/agent/rules";
import { diagnosisSchema, draftWindowSchema, storedCampaignContent, toolSchemas } from "@/lib/agent/schemas";
import { failureMessages } from "@/lib/agent/status";
import { createAgentRepository, type AgentRepository, type RunView } from "@/lib/agent/repository";
import { getCommercialContext } from "@/lib/commercial/restaurants";
import { createPrivilegedSupabaseClient } from "@/lib/supabase/privileged";
import { getRequestSession } from "@/lib/supabase/session";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/commercial/restaurants", () => ({ getCommercialContext: vi.fn() }));
vi.mock("@/lib/supabase/privileged", () => ({ createPrivilegedSupabaseClient: vi.fn() }));
vi.mock("@/lib/supabase/session", () => ({ getRequestSession: vi.fn() }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const owner = "a1b2c3d4-0000-4000-9000-000000000001";
const runId = "a1b2c3d4-0000-4000-9000-000000000002";
const time = "2026-11-26T12:00:00Z";
const period = { start: "2026-10-01", end: "2026-10-31" };
const source = (id: string, name: string, comer_fora: PartnerProfile["comer_fora"], dine_in: PartnerProfile["dine_in"], history: PartnerProfile["history"]): PartnerProfile => ({
  id, name, category: "Restaurante sintético", comer_fora, dine_in, history, delivery_partner: true, delivery_ticket_cents: null,
  summary: "Snapshot privado do catálogo", gaps: [], scenario_version: 1, synthetic: true,
});
const fixtures = [
  source("bistro-da-vila", "Bistrô da Vila", "YES", "YES", { ...period, orders: 560, rating_tenths: 46 }),
  source("sakura-kitchen", "Sakura Kitchen", "NO", "YES", { ...period, orders: 420 }),
  source("urban-burger", "Urban Burger", "YES", "YES", { ...period, orders: 820, repeat_rate_bps: 1200 }),
  source("raiz-natural", "Raiz Natural", "YES", "YES", { ...period, orders: 380, repeat_rate_bps: 3600 }),
  source("tempero-da-casa", "Tempero da Casa", "NO", "UNKNOWN", { ...period, orders: 610, lunch_orders: 430 }),
  source("cafe-horizonte", "Café Horizonte", "UNKNOWN", "UNKNOWN", null),
];
const preference = (allowedBenefitTypes: PromotionalPreferences["allowedBenefitTypes"], otherDescription: string | null = null): Extract<PromotionalPreferences, { status: "DEFINED" }> =>
  ({ status: "DEFINED", allowedBenefitTypes, additionalDetails: null, otherDescription });
function profile(partner = fixtures[0], overrides: Parameters<typeof initialProfile>[0] = {}) {
  return normalizeContext({
    ...initialProfile({ name: partner.name, category: partner.category, comer_fora: partner.comer_fora,
      dine_in: partner.dine_in, notes: "A equipe orienta clientes no caixa.", ...overrides }),
    id: runId, owner_id: owner, source: "SIMULATED_PARTNER", partner_id: partner.id, imported_context: partner, imported_at: time,
    onboarding_completed_at: time, updated_at: time, benefits: "Texto legado não autorizado",
  });
}
function common() {
  return {
    diagnosis: { summary: "Há uma oportunidade de explicar a modalidade no ponto de atendimento.", opportunities: ["Melhorar a clareza do convite."],
      gaps: [] as string[] },
    strategy: { primary: "S02", objective: "Apresentar o Comer Fora", rationale: "A equipe pode orientar o consumidor." },
    plan: { actions: [{ action: "Orientar sobre o Comer Fora", responsible: "TEAM", channel: "Caixa", timing: "No fechamento da conta",
      prerequisites: ["Confirmar disponibilidade da equipe"], indicator: "Interesse no Comer Fora" }],
      reviewCriterion: "Confirmar a divulgação com o proprietário.", followUpQuestions: [] as string[] },
  };
}
const diagnosis = () => ({ name: "save_diagnosis", args: { ...common(), outcome: "PREPARATION" } });
function organic() {
  return {
    name: "create_campaign_draft",
    args: { ...common(), campaign: { title: "Conheça o Comer Fora", message: "Conheça a novidade na demonstração.",
      durationDays: 3, promotion: null as { benefit: string; audience: string } | null } },
  };
}
function promotional() {
  const call = organic();
  call.args.campaign.promotion = { benefit: "DISCOUNT", audience: "RETURNING" };
  return call;
}
function tuesdayCourtesy() {
  const call = organic();
  call.args.campaign.promotion = { benefit: "COURTESY", audience: "COMPANION" };
  call.args.plan.actions[0].timing = "Terça-feira, em horário a confirmar";
  return call;
}

function organicProfile() {
  return profile(fixtures[3], {
    goal: "Melhorar a divulgação presencial", budget_cents: 0,
    promotional_preferences: { status: "NONE", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null },
  });
}

describe("contrato mínimo e montagem confiável", () => {
  it.each(fixtures)("projeta $name sem copiar identificadores ou snapshot privado", (partner) => {
    const input = projectAgentContext(profile(partner), time);
    expect(input.history?.channel ?? null).toBe(partner.history ? "DELIVERY" : null);
    expect(JSON.stringify(input)).not.toMatch(/Texto legado|Snapshot privado|a1b2c3d4|ownerId|partnerId/);
  });
  it("preserva desconhecido, indefinido e ausência sem expor credencial em texto livre", () => {
    expect(projectAgentContext(profile(), time).responses).toMatchObject({ budget: "UNANSWERED", dineInTicket: "UNANSWERED" });
    const context = profile(fixtures[0], { notes: "api_key=segredo-fixture", budget_undefined_declared: true, dine_in_ticket_unknown_declared: true });
    const input = projectAgentContext(context, time);
    expect(input.responses).toMatchObject({ budget: "UNDEFINED", dineInTicket: "UNKNOWN" });
    expect(input.authorizedResources.budgetCents).toBeNull();
    expect(input.profile.notes).not.toContain("segredo-fixture");
  });
  it.each(fixtures)("monta evidências canônicas e hipótese separada em $name", (partner) => {
    const context = profile(partner, { goal: "Organizar o atendimento", difficulties: "Pouca divulgação" });
    const call = partner.comer_fora === "YES" && partner.dine_in === "YES" ? organic() : diagnosis();
    call.args.diagnosis.gaps = ["Hipótese: o convite pode ficar mais claro."];
    const validated = validateToolCalls([call], projectAgentContext(context, time));
    expect(validated).toHaveProperty("result.tool", call.name);
    if (!("result" in validated)) return;
    expect(diagnosisSchema.safeParse(validated.result.args.diagnosis).success).toBe(true);
    expect(validated.result.args.diagnosis.evidence).toEqual(expect.arrayContaining([
      { ref: "profile.comer_fora", kind: "DECLARED", statement: partner.comer_fora },
      { ref: "profile.goal", kind: "DECLARED", statement: "Organizar o atendimento" },
      { ref: "profile.difficulties", kind: "DECLARED", statement: "Pouca divulgação" },
    ]));
    expect(validated.result.args.diagnosis.evidence.some(({ kind }) => kind === "HYPOTHESIS")).toBe(false);
  });
  it("Sakura preserva diagnóstico preparatório concreto e perguntas opcionais", () => {
    const call = diagnosis();
    call.args.strategy.primary = "S01";
    call.args.strategy.objective = "Preparar a avaliação da participação";
    call.args.plan.actions[0].action = "Revisar a capacidade de atendimento antes de consultar canais oficiais";
    Reflect.deleteProperty(call.args.plan, "followUpQuestions");
    expect(validateToolCalls([call], projectAgentContext(profile(fixtures[1]), time))).toMatchObject({
      result: { tool: "save_diagnosis", args: { outcome: "PREPARATION", plan: { followUpQuestions: [], actions: [expect.objectContaining({ plannedCostCents: null })] } } },
    });
  });
  it("Raiz constrói orgânico com orçamento zero e nenhuma permissão promocional", () => {
    const validation = validateToolCalls([organic()], projectAgentContext(organicProfile(), time));
    expect(validation).toMatchObject({ result: { args: { campaign: {
      kind: "ORGANIC", promotionProposal: null, budgetCents: 0,
      pendingConfirmations: expect.arrayContaining(["Vigência"]),
    }, plan: { actions: [expect.objectContaining({ plannedCostCents: null })] } } } });
    const noResources = profile(fixtures[3], { budget_cents: 0, notes: "" });
    expect(validateToolCalls([organic()], projectAgentContext(noResources, time))).toHaveProperty("result.args.plan.actions.0.plannedCostCents", null);
  });
  it("Bistrô deriva modalidades, custo pendente, compromisso zero e confirmação humana", async () => {
    const input = projectAgentContext(profile(fixtures[0], { budget_cents: 15000, dine_in_ticket_cents: 7500,
      restrictions: "Sem descontos aos finais de semana", promotional_preferences: preference(["COURTESY", "COMPANION", "RETENTION"]) }), time);
    const call = tuesdayCourtesy();
    call.args.diagnosis.opportunities = ["Testar 2 formas de convite, considerando tíquete médio presencial de R$ 75,00."];
    const validation = validateToolCalls([call], input);
    expect(validation).toMatchObject({ result: { args: { campaign: {
      kind: "PROMOTIONAL_PROPOSAL", budgetCents: 0, promotionProposal: {
        benefitTypes: ["COURTESY", "COMPANION"], missingConfirmations: expect.arrayContaining(["Custo unitário e custos adicionais"]),
      },
    }, plan: { actions: [expect.objectContaining({ plannedCostCents: null })] } } } });
    if (!("result" in validation)) throw new Error("Proposta rejeitada");
    const rpc = vi.fn().mockReturnValue({ abortSignal: vi.fn().mockResolvedValue({ data: "COMPLETED", error: null }) });
    vi.mocked(createPrivilegedSupabaseClient).mockReturnValueOnce({ rpc } as unknown as ReturnType<typeof createPrivilegedSupabaseClient>);
    await expect(createAgentRepository().complete(owner, runId, validation.result)).resolves.toBe("COMPLETED");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("complete_agent_run", expect.objectContaining({ p_tool: "create_campaign_draft",
      p_campaign: expect.objectContaining({ content: expect.objectContaining({ pendingConfirmations: expect.arrayContaining(["Vigência"]) }) }) }));
  });
  it.each(["NO", "UNKNOWN"] as const)("não aceita campanha com participação %s", (comer_fora) => {
    expect(validateToolCalls([organic()], projectAgentContext(profile(fixtures[0], { comer_fora }), time)))
      .toMatchObject({ rejection: { ruleId: "CAMPAIGN_ELIGIBILITY" } });
  });
  it.each(["NO", "UNKNOWN"] as const)("não aceita campanha com salão %s", (dine_in) => {
    expect(validateToolCalls([organic()], projectAgentContext(profile(fixtures[0], { dine_in }), time)))
      .toMatchObject({ rejection: { ruleId: "CAMPAIGN_ELIGIBILITY" } });
  });
  it.each([{ categories: [] }, { categories: ["COURTESY"] }, { categories: ["COMPANION"] }] satisfies { categories: PromotionalPreferences["allowedBenefitTypes"] }[])("bloqueia benefício combinado incompleto $categories", ({ categories }) => {
    const input = projectAgentContext(profile(fixtures[0], { promotional_preferences: categories.length ? preference([...categories]) : null }), time);
    expect(validateToolCalls([tuesdayCourtesy()], input)).toHaveProperty("issue");
  });
  it.each(["Sem descontos aos finais de semana", "Sem desconto nos fins de semana.", "Sem descontos aos sábados e domingos"])(
    "distingue cortesia do desconto proibido: %s", (restrictions) => {
      const input = projectAgentContext(profile(fixtures[0], { restrictions, budget_cents: 15000,
        promotional_preferences: preference(["COURTESY", "COMPANION", "DISCOUNT", "RETENTION"]) }), time);
      expect(validateToolCalls([tuesdayCourtesy()], input)).toHaveProperty("result");
      expect(validateToolCalls([promotional()], input)).toMatchObject({ rejection: { ruleId: "PROFILE_RESTRICTIONS" } });
    });
  it.each(["Sem descontos, exceto feriados", "Condições especiais a confirmar", "Sem cortesias aos domingos", "Sem benefícios promocionais"])(
    "bloqueia restrição ambígua ou incompatível: %s", (restrictions) => {
      const input = projectAgentContext(profile(fixtures[0], { restrictions, promotional_preferences: preference(["COURTESY", "COMPANION"]) }), time);
      expect(validateToolCalls([tuesdayCourtesy()], input)).toMatchObject({ rejection: { ruleId: "PROFILE_RESTRICTIONS" } });
      expect(validateToolCalls([diagnosis()], input)).toHaveProperty("result");
    });
  it("não deixa OTHER ocultar desconto e aceita somente degustação declarada", () => {
    const call = organic();
    call.args.campaign.promotion = { benefit: "TASTING", audience: "GENERAL" };
    const input = (description: string) => projectAgentContext(profile(fixtures[0], { promotional_preferences: preference(["OTHER"], description) }), time);
    expect(validateToolCalls([call], input("Degustação de produto da casa"))).toHaveProperty("result");
    expect(validateToolCalls([call], input("Degustação com desconto"))).toHaveProperty("issue");
    expect(validateToolCalls([call], input("Condição especial"))).toHaveProperty("issue");
  });
  it("não mascara incentivo por derivar o tipo orgânico ou por trocar o nome da mecânica", () => {
    const call = organic(); call.args.campaign.message = "Receba cortesia.";
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), time))).toHaveProperty("issue");
    const courtesy = tuesdayCourtesy(); courtesy.args.campaign.message = "Ganhe desconto na conta.";
    expect(validateToolCalls([courtesy], projectAgentContext(profile(fixtures[0], { promotional_preferences: preference(["COURTESY", "COMPANION", "DISCOUNT"]) }), time)))
      .toMatchObject({ rejection: { ruleId: "PROMOTION_MECHANICS" } });
  });
  it.each(["NONE", "UNDEFINED"] as const)("não concede promoção com preferências %s", (status) => {
    const input = projectAgentContext(profile(fixtures[0], { promotional_preferences: { status, allowedBenefitTypes: [], additionalDetails: null, otherDescription: null } }), time);
    expect(validateToolCalls([promotional()], input)).toHaveProperty("issue");
  });
  it("não compromete orçamento indefinido e bloqueia incentivo quando orçamento é zero", () => {
    const input = (budget_cents: number | null) => projectAgentContext(profile(fixtures[0], { budget_cents, promotional_preferences: preference(["DISCOUNT", "RETENTION"]) }), time);
    expect(validateToolCalls([promotional()], input(0))).toHaveProperty("issue");
    expect(validateToolCalls([promotional()], input(null))).toHaveProperty("result.args.campaign.budgetCents", 0);
  });
  it.each(["Contratar mídia paga.", "Imprimir novos folhetos.", "Criar material de orientação (folhetos e sinalização)."])(
    "não presume custo orgânico zero para %s", (action) => {
      const call = organic(); call.args.plan.actions[0].action = action;
      expect(validateToolCalls([call], projectAgentContext(organicProfile(), time))).toMatchObject({ rejection: { ruleId: "ORGANIC_NO_INCENTIVES" } });
    });
  it.each([0, 15000, null, "conteudo-sensivel"])("recusa valor financeiro injetado sem repeti-lo: %s", (value) => {
    const call = organic(); Object.assign(call.args.campaign, { budgetCents: value });
    const result = validateToolCalls([call], projectAgentContext(organicProfile(), time));
    expect(result).toMatchObject({ rejection: { stage: "schema", fields: [expect.objectContaining({ path: "campaign.budgetCents", valueOrigin: "model" })] } });
    expect(JSON.stringify(result)).not.toContain("conteudo-sensivel");
    const action = organic(); Object.assign(action.args.plan.actions[0], { plannedCostCents: value });
    expect(validateToolCalls([action], projectAgentContext(organicProfile(), time))).toHaveProperty("issue");
  });
  it.each(["evidence", "ownerId"])("rejeita referências e campos extras fornecidos pela IA: %s", (field) => {
    const call = diagnosis(); Object.assign(call.args.diagnosis, { [field]: [{ ref: "inexistente" }] });
    const result = validateToolCalls([call], projectAgentContext(profile(), time));
    expect(result).toMatchObject({ rejection: { stage: "schema" } });
    expect(JSON.stringify(result)).not.toContain("inexistente");
  });
  it.each([0, 60, 1.5])("recusa duração %s", (durationDays) => {
    const call = organic(); call.args.campaign.durationDays = durationDays;
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), time))).toHaveProperty("issue");
  });
  it.each(["2026-11-27T23:59:59-03:00", "2026-11-28T02:59:59Z", "2026-11-28T08:29:59+05:30"])(
    "usa a mesma janela em fusos equivalentes %s", (reference) => {
      const call = organic(); call.args.campaign.durationDays = 1;
      expect(validateToolCalls([call], projectAgentContext(organicProfile(), reference))).toHaveProperty("result.args.campaign.endsAt", "2026-11-30T02:59:59.000Z");
      Object.assign(call.args.campaign, { startsAt: reference });
      expect(validateToolCalls([call], projectAgentContext(organicProfile(), reference))).toHaveProperty("issue");
    });
  it.each([diagnosis, organic])("permite recomendações operacionais e metas rotuladas em %s", (fixture) => {
    const call = fixture();
    call.args.diagnosis.opportunities = ["Testar 2 formas de abordagem com 10 clientes, como amostra proposta."];
    call.args.strategy.rationale = "Hipótese: testar o roteiro por 7 dias pode ajudar a entender o interesse.";
    call.args.plan.actions[0].timing = "Dia 1, repetir 2 vezes por turno";
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), time))).toHaveProperty("result");
  });
  it.each([
    "A campanha garantirá aumento de vendas.", "A recorrência no delivery comprova baixa recorrência no salão.",
    "Campanha foi publicada.", "Adesão oficial confirmada.", "Reserve agora sua mesa.", "Consulte https://inventado.exemplo",
  ])("bloqueia alegação indevida em narrativa: %s", (summary) => {
    const call = organic(); call.args.diagnosis.summary = summary;
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), time))).toHaveProperty("issue");
  });
  it.each(["Visitação de 120 clientes por dia.", "Ganhe 90% de retorno.", "Oferta oficial ativada.", "Cortesia por R$ 10,00."])(
    "preserva validação rigorosa de comunicação pública: %s", (message) => {
      const call = organic(); call.args.campaign.message = message;
      expect(validateToolCalls([call], projectAgentContext(organicProfile(), time))).toHaveProperty("issue");
    });
  it("mantém contrato de leitura legado, mas recusa argumentos da ferramenta antiga", () => {
    const validation = validateToolCalls([organic()], projectAgentContext(organicProfile(), time));
    if (!("result" in validation) || validation.result.tool !== "create_campaign_draft") throw new Error("Rascunho inválido");
    const content = { ...validation.result.args.campaign };
    for (const key of ["startsAt", "endsAt", "budgetCents"]) Reflect.deleteProperty(content, key);
    expect(storedCampaignContent.safeParse(content).success).toBe(true);
    const legacy = { ...validation.result.args, strategy: { ...validation.result.args.strategy, complementary: ["S07"] } };
    expect(toolSchemas.create_campaign_draft.safeParse(legacy).success).toBe(false);
    const legacyDiagnosis = { ...validation.result.args.diagnosis, evidence: [{ kind: "HYPOTHESIS", ref: "profile.notes", statement: "Hipótese antiga" }] };
    expect(diagnosisSchema.safeParse(legacyDiagnosis).success).toBe(true);
  });
  it("não chama RPC para contrato de persistência inválido", () => {
    const rpc = vi.fn();
    vi.mocked(createPrivilegedSupabaseClient).mockReturnValueOnce({ rpc } as unknown as ReturnType<typeof createPrivilegedSupabaseClient>);
    const validation = validateToolCalls([organic()], projectAgentContext(organicProfile(), time));
    if (!("result" in validation) || validation.result.tool !== "create_campaign_draft") throw new Error("Inválido");
    validation.result.args.campaign.budgetCents = 100 as 0;
    expect(() => createAgentRepository().complete(owner, runId, validation.result)).toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("buildValidatedResult é determinístico, valida chamadas diretas e preserva a referência fixa", () => {
    const input = projectAgentContext(organicProfile(), time);
    const proposal = { tool: "create_campaign_draft" as const, args: toolSchemas.create_campaign_draft.parse(organic().args) };
    expect(buildValidatedResult(proposal, input)).toEqual(buildValidatedResult(proposal, input));
    Object.assign(proposal.args.campaign, { endsAt: "2026-12-01T00:00:00Z" });
    expect(buildValidatedResult(proposal, input)).toMatchObject({ rejection: { stage: "schema" } });
  });
  it("mantém horizonte de sessenta dias e rejeita referência temporal inválida", () => {
    const call = organic(); call.args.campaign.durationDays = 59;
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), time)))
      .toHaveProperty("result.args.campaign.endsAt", "2027-01-25T12:00:00.000Z");
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), "referência inválida")))
      .toMatchObject({ rejection: { ruleId: "CAMPAIGN_WINDOW", valueOrigin: "backend" } });
  });
  it.each(["Campo de condição a confirmar", "Sem exposição de produtos específicos"])(
    "pede esclarecimento para detalhes promocionais livres: %s", (additionalDetails) => {
      const prefs = { ...preference(["COURTESY", "COMPANION"]), additionalDetails };
      expect(validateToolCalls([tuesdayCourtesy()], projectAgentContext(profile(fixtures[0], { promotional_preferences: prefs }), time)))
        .toMatchObject({ rejection: { ruleId: "PROMOTION_ELIGIBILITY" } });
    });
  it.each(["plan.actions", "plan.reviewCriterion", "strategy.objective"])("não bloqueia quantidades operacionais internas em %s", (field) => {
    const call = organic();
    if (field === "plan.actions") call.args.plan.actions[0].indicator = "Perguntar a 10 visitantes como amostra proposta";
    if (field === "plan.reviewCriterion") call.args.plan.reviewCriterion = "Revisar 2 abordagens propostas ao fim de 7 dias";
    if (field === "strategy.objective") call.args.strategy.objective = "Testar 2 formas de abordagem";
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), time))).toHaveProperty("result");
  });
  it("aceita valor declarado correto e recusa contradição financeira objetiva", () => {
    const input = projectAgentContext(profile(fixtures[0], { dine_in_ticket_cents: 7500 }), time);
    const call = diagnosis(); call.args.diagnosis.summary = "O tíquete médio presencial é de R$ 75,00.";
    expect(validateToolCalls([call], input)).toHaveProperty("result");
    call.args.diagnosis.summary = "O tíquete médio presencial é de R$ 90,00.";
    expect(validateToolCalls([call], input)).toMatchObject({ rejection: { category: "unsupported_metric" } });
  });
  it("bloqueia incentivo não autorizado em plano de diagnóstico", () => {
    const call = diagnosis(); call.args.plan.actions[0].action = "Oferecer cortesia para acompanhantes";
    expect(validateToolCalls([call], projectAgentContext(organicProfile(), time)))
      .toMatchObject({ rejection: { ruleId: "DIAGNOSIS_INCENTIVE" } });
  });
  it("exige uma única ferramenta conhecida e sanitiza nomes não reconhecidos", () => {
    const input = projectAgentContext(profile(), time);
    expect(validateToolCalls([], input)).toHaveProperty("issue");
    const result = validateToolCalls([organic(), { name: "segredo" }], input);
    expect(result).toHaveProperty("rejection.recognizedTools", ["create_campaign_draft"]);
    expect(JSON.stringify(result)).not.toContain("segredo");
    expect(validateToolCalls([{ name: "publish_campaign" }], input)).toHaveProperty("issue");
  });
});


const limits = { ownerRuns: 3, ownerWindowSeconds: 600, providerMinute: 10, providerDay: 200, attempts: 2, leaseSeconds: 45, maxOutputTokens: 4096 };

it("recusa ID injetado, sessão ausente e perfil inexistente na Server Action", async () => {
  expect(await generateCommercialAnalysis({ idempotencyKey: runId, ownerId: owner })).toEqual({ state: "FAILED", code: "INVALID_REQUEST" });
  expect(getRequestSession).not.toHaveBeenCalled();
  const client = {} as Awaited<ReturnType<typeof getRequestSession>>["client"];
  const signOutCurrentSession = vi.fn();
  vi.mocked(getRequestSession).mockResolvedValueOnce({ client, user: null, signOutCurrentSession });
  expect(await generateCommercialAnalysis({ idempotencyKey: runId })).toEqual({ state: "FAILED", code: "UNAUTHORIZED" });
  expect(getCommercialContext).not.toHaveBeenCalled();
  const user = { id: owner } as NonNullable<Awaited<ReturnType<typeof getRequestSession>>["user"]>;
  vi.mocked(getRequestSession).mockResolvedValueOnce({ client, user, signOutCurrentSession });
  vi.mocked(getCommercialContext).mockResolvedValueOnce(null);
  expect(await generateCommercialAnalysis({ idempotencyKey: runId })).toEqual({ state: "FAILED", code: "PROFILE_REQUIRED" });
  expect(getCommercialContext).toHaveBeenCalledExactlyOnceWith(client, owner);
});

function repository() {
  return {
    reserve: vi.fn<AgentRepository["reserve"]>().mockResolvedValue({ state: "RESERVED", runId, leaseUntil: new Date(Date.now() + 20_000).toISOString() }),
    providerCall: vi.fn<AgentRepository["providerCall"]>().mockResolvedValue("RESERVED"),
    complete: vi.fn<AgentRepository["complete"]>().mockResolvedValue("COMPLETED"),
    fail: vi.fn<AgentRepository["fail"]>().mockResolvedValue("FAILED"),
  };
}

type ProviderResponse = Awaited<ReturnType<AgentProvider["call"]>>;
const response = (calls: ProviderResponse["calls"]): ProviderResponse => ({ calls, finishReason: undefined, blockReason: undefined, tokens: undefined });

describe("execução do agente com provedor simulado", () => {
  beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(Date.parse(time)); });

  it("corrige o campo financeiro injetado, registra apenas metadados e grava um único rascunho", async () => {
    const repo = repository();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const bistro = profile(fixtures[0], {
      budget_cents: 15000, dine_in_ticket_cents: 7500,
      restrictions: "Sem descontos aos finais de semana",
      promotional_preferences: preference(["COURTESY", "COMPANION", "RETENTION"]),
    });
    const invalid = tuesdayCourtesy();
    Object.assign(invalid.args.campaign, { budgetCents: "conteudo-privado-nao-registravel" });
    const call = vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(response([invalid]))
      .mockResolvedValueOnce(response([tuesdayCourtesy()]));
    const deps = { repository: repo, provider: { call }, limits };
    await expect(runCommercialAnalysis(bistro, runId, deps)).resolves.toEqual({ state: "COMPLETED" });
    expect(call.mock.calls[1][1]).toContain("Omita no argumento");
    expect(warn).toHaveBeenCalledExactlyOnceWith(jsonLog("agent.attempt.rejected", expect.objectContaining({
      failureClass: "schema", fields: [expect.objectContaining({
        path: "campaign.budgetCents", receivedType: "string", valueOrigin: "model",
      })],
    })));
    expect(JSON.stringify([warn.mock.calls, call.mock.calls[1][1]])).not.toContain("conteudo-privado-nao-registravel");
    expect(repo.complete).toHaveBeenCalledExactlyOnceWith(owner, runId, expect.objectContaining({
      tool: "create_campaign_draft", args: expect.objectContaining({
        campaign: expect.objectContaining({ budgetCents: 0 }),
        plan: expect.objectContaining({ actions: [expect.objectContaining({ plannedCostCents: null })] }),
      }),
    }));
    repo.reserve.mockResolvedValueOnce({ state: "COMPLETED", runId });
    await expect(runCommercialAnalysis(bistro, runId, deps)).resolves.toEqual({ state: "COMPLETED" });
    expect(call).toHaveBeenCalledTimes(2);
    expect(repo.complete).toHaveBeenCalledTimes(1);
  });

  it("reserva cada tentativa, corrige uma vez e finaliza sem chamada de paráfrase", async () => {
    const repo = repository();
    const call = vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([diagnosis()]));
    await expect(runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits })).resolves.toEqual({ state: "COMPLETED" });
    expect(call).toHaveBeenCalledTimes(2);
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[1][1]).toContain("exatamente uma");
    expect(repo.complete).toHaveBeenCalledExactlyOnceWith(owner, runId, expect.objectContaining({ tool: "save_diagnosis" }));
    expect(repo.fail).not.toHaveBeenCalled();
  });
  it.each(["COMPLETED", "RUNNING", "RATE_LIMITED", "IDEMPOTENCY_CONFLICT"])("respeita a reserva %s sem chamar o modelo", async (state) => {
    const repo = repository();
    repo.reserve.mockResolvedValue({ state, runId });
    const call = vi.fn();
    const result = await runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits });
    expect(result).toEqual(state === "COMPLETED" || state === "RUNNING" ? { state }
      : { state: "FAILED", code: state === "RATE_LIMITED" ? "PROFILE_RATE_LIMITED" : state });
    expect(call).not.toHaveBeenCalled();
  });
  it("não repete falha de provedor e preserva sucesso se a finalização foi ambígua", async () => {
    const repo = repository();
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValueOnce({ status: 429 }).mockResolvedValueOnce(response([organic()]));
    await expect(runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits })).resolves.toEqual({ state: "FAILED", code: "PROVIDER_RATE_LIMITED" });
    expect(call).toHaveBeenCalledTimes(1);
    expect(repo.complete).not.toHaveBeenCalled();
    repo.complete.mockRejectedValueOnce(new Error("Resposta de transporte inconclusiva"));
    repo.fail.mockResolvedValueOnce("COMPLETED");
    await expect(runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits })).resolves.toEqual({ state: "COMPLETED" });
    expect(repo.complete).toHaveBeenCalledTimes(1);
  });
  it("encerra por prazo expirado ou contexto alterado sem gravação terminal", async () => {
    const repo = repository();
    const call = vi.fn();
    repo.reserve.mockResolvedValueOnce({ state: "RESERVED", runId, leaseUntil: new Date(Date.now() - 1000).toISOString() });
    await expect(runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits })).resolves.toEqual({ state: "FAILED", code: "PROVIDER_TIMEOUT" });
    repo.providerCall.mockResolvedValueOnce("PROFILE_CHANGED");
    await expect(runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits })).resolves.toEqual({ state: "FAILED", code: "PROFILE_CHANGED" });
    expect(call).not.toHaveBeenCalled();
    expect(repo.complete).not.toHaveBeenCalled();
  });
  it("desconta o tempo da reserva dos 45 s e preserva a margem diante de timeout no primeiro HTTP", async () => {
    const repo = repository();
    const start = Date.parse(time);
    repo.reserve.mockResolvedValue({ state: "RESERVED", runId, leaseUntil: new Date(start + 45_000).toISOString() });
    repo.providerCall.mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(start + 949);
      return "RESERVED";
    });
    repo.fail.mockImplementationOnce(async () => {
      vi.mocked(Date.now).mockReturnValue(start + 34_901);
      return "FAILED";
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const call = vi.fn<AgentProvider["call"]>().mockImplementationOnce(async (_input, _correction, _signal, maxOutputTokens, timeoutMs) => {
      expect(maxOutputTokens).toBe(4096);
      expect(timeoutMs).toBe(33_051);
      vi.mocked(Date.now).mockReturnValue(start + 34_000);
      throw new DOMException("fixture", "TimeoutError");
    });
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: "PROVIDER_TIMEOUT" });
    expect(call).toHaveBeenCalledTimes(1);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(repo.fail).toHaveBeenCalledExactlyOnceWith(owner, runId, "PROVIDER_TIMEOUT");
    expect(warn).toHaveBeenCalledWith(jsonLog("agent.run.failed", expect.objectContaining({
      stage: "provider", attempt: 1, durationMs: 34_901, remainingMs: 10_099, timeoutMs: 33_051,
    })));
  });
  it("encerra com segurança a primeira chamada no modo de 90 s e reaproveita a falha pela chave", async () => {
    const repo = repository();
    const start = Date.now();
    repo.reserve.mockResolvedValueOnce({ state: "RESERVED", runId, leaseUntil: new Date(start + 90_000).toISOString() })
      .mockResolvedValueOnce({ state: "FAILED", runId, error: "PROVIDER_TIMEOUT" });
    const call = vi.fn<AgentProvider["call"]>().mockImplementationOnce(async (_input, _correction, _signal, _tokens, timeoutMs) => {
      expect(timeoutMs).toBe(40_000);
      vi.mocked(Date.now).mockReturnValue(start + timeoutMs);
      throw new DOMException("fixture", "TimeoutError");
    });
    const configuration = { ...limits, leaseSeconds: 90 };
    const deps = { repository: repo, provider: { call }, limits: configuration };
    const timeout = { state: "FAILED", code: "PROVIDER_TIMEOUT" };
    await expect(runCommercialAnalysis(organicProfile(), runId, deps)).resolves.toEqual(timeout);
    await expect(runCommercialAnalysis(organicProfile(), runId, deps)).resolves.toEqual(timeout);
    expect(repo.reserve).toHaveBeenCalledTimes(2);
    expect(repo.providerCall).toHaveBeenCalledExactlyOnceWith(owner, runId, configuration);
    expect(repo.fail).toHaveBeenCalledExactlyOnceWith(owner, runId, "PROVIDER_TIMEOUT");
    expect(call).toHaveBeenCalledTimes(1);
    expect(repo.complete).not.toHaveBeenCalled();
  });
  it.each([1, 2])("aborta a chamada %i com margem para registrar a falha e dispensa gravação de resultados", async (timeoutOn) => {
    const repo = repository();
    const now = Date.now();
    repo.reserve.mockResolvedValue({ state: "RESERVED", runId, leaseUntil: new Date(now + 90_000).toISOString() });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const call = vi.fn<AgentProvider["call"]>();
    if (timeoutOn === 2) {
      const invalid = diagnosis();
      invalid.args.diagnosis.summary = "Campanha foi publicada.";
      call.mockImplementationOnce(async () => {
        vi.mocked(Date.now).mockReturnValue(now + 5000);
        return response([invalid]);
      });
    }
    const controller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    call.mockImplementationOnce(async (_input, _correction, signal, _tokens, timeoutMs) => {
      expect(signal).toBe(controller.signal);
      vi.mocked(Date.now).mockReturnValue(Date.now() + timeoutMs);
      controller.abort(new DOMException("limite de teste", "TimeoutError"));
      throw signal.reason;
    });
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits: { ...limits, leaseSeconds: 90 } }))
      .resolves.toEqual({ state: "FAILED", code: "PROVIDER_TIMEOUT" });
    expect(call).toHaveBeenCalledTimes(timeoutOn);
    expect(timeout).toHaveBeenLastCalledWith(timeoutOn === 1 ? 40_000 : 45_000);
    expect(repo.providerCall).toHaveBeenCalledTimes(timeoutOn);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(repo.fail).toHaveBeenCalledExactlyOnceWith(owner, runId, "PROVIDER_TIMEOUT");
    expect(warn).toHaveBeenLastCalledWith(jsonLog("agent.run.failed", expect.objectContaining({
      stage: "provider", attempt: timeoutOn, attemptDurationMs: timeoutOn === 1 ? 40_000 : 45_000, remainingMs: timeoutOn === 1 ? 50_000 : 40_000,
      ...(timeoutOn === 2 ? { correction: "interrupted" } : {}),
    })));
  });
  it("descarta resposta tardia e evita consumir outra reserva sem margem para persistência", async () => {
    const repo = repository();
    const now = Date.now();
    repo.reserve.mockResolvedValue({ state: "RESERVED", runId, leaseUntil: new Date(now + 45_000).toISOString() });
    const provider: AgentProvider = {
      call: vi.fn<AgentProvider["call"]>().mockImplementationOnce(async (_input, _correction, _signal, _tokens, timeoutMs) => {
        expect(timeoutMs).toBe(34_000);
        vi.mocked(Date.now).mockReturnValue(now + timeoutMs);
        return response([organic()]);
      }),
    };
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider, limits }))
      .resolves.toEqual({ state: "FAILED", code: "PROVIDER_TIMEOUT" });
    expect(repo.providerCall).toHaveBeenCalledTimes(1);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(repo.fail).toHaveBeenCalledWith(owner, runId, "PROVIDER_TIMEOUT");
  });
  it("interrompe a correção antes de reservar outra chamada se a janela restante for insuficiente", async () => {
    const repo = repository();
    const now = Date.now();
    repo.reserve.mockResolvedValue({ state: "RESERVED", runId, leaseUntil: new Date(now + 45_000).toISOString() });
    // O primeiro transporte termina a tempo. A validação e o registro do evento consomem a margem da correção.
    vi.spyOn(console, "warn").mockImplementation((event) => {
      if (JSON.parse(String(event)).event === "agent.attempt.rejected") vi.mocked(Date.now).mockReturnValue(now + 34_000);
    });
    const call = vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(response([]));
    await expect(runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: "PROVIDER_TIMEOUT" });
    expect(repo.providerCall).toHaveBeenCalledTimes(1);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(repo.fail).toHaveBeenCalledWith(owner, runId, "PROVIDER_TIMEOUT");
  });
  it("envia apenas as duas ferramentas via SDK e desativa repetição HTTP", async () => {
    vi.stubEnv("GEMINI_API_KEY", "fixture");
    const transport = vi.fn()
      .mockResolvedValueOnce(Response.json({
        candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ functionCall: diagnosis() }] } }],
        usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 120, thoughtsTokenCount: 1, totalTokenCount: 521 },
      }))
      .mockResolvedValueOnce(Response.json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "fixture" } }, { status: 429 }));
    vi.stubGlobal("fetch", transport);
    const provider = createAgentProvider();
    const input = projectAgentContext(profile(), time);
    expect(await provider.call(input, undefined, new AbortController().signal, 2048, 4000)).toMatchObject({
      calls: [diagnosis()], finishReason: "STOP", tokens: { prompt: 400, output: 120, thinking: 1, total: 521 },
    });
    const body = JSON.parse(transport.mock.calls[0][1].body);
    expect(body.tools[0].functionDeclarations.map(({ name }: { name:string }) => name)).toEqual(["save_diagnosis", "create_campaign_draft"]);
    expect(body.toolConfig.functionCallingConfig.mode).toBe("ANY");
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "MINIMAL" });
    expect(body.generationConfig.maxOutputTokens).toBe(2048);
    expect(new Headers(transport.mock.calls[0][1].headers).get("x-server-timeout")).toBe("4");
    expect(JSON.parse(body.contents[0].parts[0].text)).not.toHaveProperty("evidenceReferences");
    const campaignDeclaration = body.tools[0].functionDeclarations[1].parametersJsonSchema;
    expect(campaignDeclaration.additionalProperties).toBe(false);
    expect(campaignDeclaration.properties.diagnosis.properties).not.toHaveProperty("evidence");
    expect(campaignDeclaration.properties.strategy.properties).not.toHaveProperty("complementary");
    expect(campaignDeclaration.properties.campaign.required).toContain("promotion");
    expect(campaignDeclaration.properties.campaign.required).toContain("durationDays");
    expect(campaignDeclaration.properties.campaign.properties).not.toHaveProperty("budgetCents");
    const actionProperties = campaignDeclaration.properties.plan.properties.actions.items.properties;
    expect(actionProperties).not.toHaveProperty("plannedCostCents");
    expect(actionProperties).not.toHaveProperty("costStatus");
    expect(campaignDeclaration.properties.campaign.properties).not.toHaveProperty("startsAt");
    expect(campaignDeclaration.properties.campaign.properties).not.toHaveProperty("endsAt");
    expect(JSON.stringify(body)).not.toContain(owner);
    expect(body.systemInstruction.parts[0].text).toContain(guidelinesVersion);
    await expect(provider.call(input, "Use uma chamada terminal.", new AbortController().signal, 2048, 4000)).rejects.toMatchObject({ status: 429 });
    const retryBody = JSON.parse(transport.mock.calls[1][1].body);
    expect(retryBody.systemInstruction.parts[0].text).toContain("Correção do backend: Use uma chamada terminal.");
    expect(JSON.stringify(retryBody.contents)).not.toContain("Correção do backend");
    expect(transport).toHaveBeenCalledTimes(2);
  });
  it("propaga o cancelamento do orquestrador até o fetch do SDK sem repetir o HTTP", async () => {
    vi.stubEnv("GEMINI_API_KEY", "fixture");
    const controller = new AbortController();
    const transport = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      controller.abort();
    }));
    vi.stubGlobal("fetch", transport);
    const provider = createAgentProvider();
    await expect(provider.call(projectAgentContext(profile(), time), undefined, controller.signal, 4096, 4000))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][1].signal?.aborted).toBe(true);
  });
  it("corrige a prosa pelo campo e grava apenas o rascunho terminal validado", async () => {
    const repo = repository();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const invalid = organic();
    invalid.args.strategy.rationale = "Campanha foi publicada.";
    const corrected = organic();
    corrected.args.strategy.rationale = "Recomenda-se orientar os visitantes no caixa e acompanhar manifestações de interesse.";
    const call = vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(response([invalid]))
      .mockResolvedValueOnce({ ...response([corrected]), tokens: { prompt: 500, output: 200, thinking: 4, total: 704 } });
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits }))
      .resolves.toEqual({ state: "COMPLETED" });
    expect(call.mock.calls[1][1]).toContain("strategy.rationale");
    expect(call.mock.calls[1][1]).toContain("alegações de execução");
    expect(call.mock.calls[1][1]).not.toContain(invalid.args.strategy.rationale);
    expect(warn).toHaveBeenCalledWith(jsonLog("agent.attempt.rejected", expect.objectContaining({
      category: "external_claim", field: "strategy.rationale", attempt: 1,
    })));
    expect(info).toHaveBeenCalledWith(jsonLog("agent.attempt.accepted", expect.objectContaining({
      attempt: 2, correction: "accepted", tokens: { prompt: 500, output: 200, thinking: 4, total: 704 },
    })));
    expect(JSON.stringify([warn.mock.calls, info.mock.calls])).not.toContain(invalid.args.strategy.rationale);
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).toHaveBeenCalledExactlyOnceWith(owner, runId, expect.objectContaining({
      tool: "create_campaign_draft",
      args: expect.objectContaining({
        diagnosis: expect.objectContaining({ evidence: expect.arrayContaining([
          { ref: "profile.comer_fora", kind: "DECLARED", statement: "YES" },
          { ref: "profile.dine_in", kind: "DECLARED", statement: "YES" },
        ]) }),
      }),
    }));
    expect(repo.fail).not.toHaveBeenCalled();
  });

  it("orienta diagnóstico na correção quando o perfil realmente não pode receber campanha", async () => {
    const repo = repository();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const corrected = diagnosis();
    corrected.args.diagnosis.summary = "A participação ainda não consta como ativa na declaração do proprietário.";
    const call = vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(response([organic()])).mockResolvedValueOnce(response([corrected]));
    await expect(runCommercialAnalysis(profile(fixtures[1]), runId, { repository: repo, provider: { call }, limits }))
      .resolves.toEqual({ state: "COMPLETED" });
    expect(call.mock.calls[1][1]).toContain("Use save_diagnosis");
    expect(call.mock.calls[1][1]).toContain("sem alegar verificação oficial");
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).toHaveBeenCalledExactlyOnceWith(owner, runId, expect.objectContaining({ tool: "save_diagnosis" }));
  });

  it("usa o caminho estrutural no feedback, aceita a segunda tentativa e correlaciona os logs", async () => {
    const repo = repository();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const invalid = organic();
    Reflect.deleteProperty(invalid.args.campaign, "promotion");
    invalid.args.campaign.title = "Dado privado de teste";
    const call = vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(response([invalid])).mockResolvedValueOnce(response([organic()]));
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits })).resolves.toEqual({ state: "COMPLETED" });
    expect(call.mock.calls[1][1]).toContain("campaign.promotion");
    expect(call.mock.calls[1][1]).not.toContain("Dado privado de teste");
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledExactlyOnceWith(jsonLog("agent.attempt.rejected", expect.objectContaining({
      correlationId: expect.any(String), runId, attempt: 1, callCount: 1, stage: "schema", tool: "create_campaign_draft",
      fields: [expect.objectContaining({ code: "invalid_type", path: "campaign.promotion", receivedType: "missing", valueOrigin: "model" })],
    })));
    expect(info).toHaveBeenCalledWith(jsonLog("agent.attempt.accepted", expect.objectContaining({
      correlationId: JSON.parse(String(warn.mock.calls[0][0])).correlationId, runId, attempt: 2, correction: "accepted", durationMs: 0,
    })));
    expect(info).toHaveBeenCalledWith(jsonLog("agent.run.completed", expect.objectContaining({
      correlationId: JSON.parse(String(warn.mock.calls[0][0])).correlationId, runId, stage: "completion", attempt: 2, durationMs: 0,
    })));
    expect(JSON.stringify([warn.mock.calls, info.mock.calls])).not.toMatch(/Dado privado de teste|ownerId|promotionProposal.*budgetCents/);
  });

  it("encerra na segunda rejeição e registra seleção, término e regra comercial sem valores", async () => {
    const repo = repository();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const invalid = organic();
    invalid.args.plan.actions[0].action = "Contratar mídia paga.";
    const call = vi.fn<AgentProvider["call"]>()
      .mockResolvedValueOnce({ ...response([]), finishReason: "MAX_TOKENS" as ProviderResponse["finishReason"] })
      .mockResolvedValueOnce(response([invalid]));
    expect(await runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits }))
      .toEqual({ state: "FAILED", code: "INVALID_TOOL_OUTPUT", failureCategory: "commercial_safety" });
    expect(call.mock.calls[1][1]).toContain("geração anterior ficou incompleta");
    expect(warn.mock.calls).toEqual([
      [jsonLog("agent.attempt.rejected", expect.objectContaining({ attempt: 1, reason: "NO_TOOL_CALL", callCount: 0, finishReason: "MAX_TOKENS" }))],
      [jsonLog("agent.attempt.rejected", expect.objectContaining({ attempt: 2, stage: "commercial", ruleId: "ORGANIC_NO_INCENTIVES", correction: "rejected" }))],
      [jsonLog("agent.run.failed", expect.objectContaining({ stage: "validation_exhausted", attempt: 2, code: "INVALID_TOOL_OUTPUT" }))],
    ]);
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).not.toHaveBeenCalled();
  });

  it("diferencia a cota global recusada pela RPC da cota do Gemini e preserva a gravação compatível", async () => {
    const repo = repository();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValueOnce({ status: 429, message: "token-privado-fixture" });
    repo.providerCall.mockResolvedValueOnce("RATE_LIMITED");
    expect(await runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits }))
      .toEqual({ state: "FAILED", code: "GLOBAL_RATE_LIMITED" });
    expect(call).not.toHaveBeenCalled();
    expect(await runCommercialAnalysis(profile(), runId, { repository: repo, provider: { call }, limits }))
      .toEqual({ state: "FAILED", code: "PROVIDER_RATE_LIMITED" });
    expect(warn.mock.calls).toEqual([
      [jsonLog("agent.run.failed", expect.objectContaining({ stage: "provider_reservation", quotaOrigin: "global" }))],
      [jsonLog("agent.run.failed", expect.objectContaining({ stage: "provider", quotaOrigin: "provider", httpStatus: 429 }))],
    ]);
    expect(repo.fail).toHaveBeenNthCalledWith(1, owner, runId, "RATE_LIMITED");
    expect(repo.fail).toHaveBeenNthCalledWith(2, owner, runId, "RATE_LIMITED");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("token-privado-fixture");
    expect(new Set([failureMessages.PROFILE_RATE_LIMITED, failureMessages.GLOBAL_RATE_LIMITED, failureMessages.PROVIDER_RATE_LIMITED]).size).toBe(3);
  });
});

describe("retentativa após HTTP 503", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(time));
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); });

  it.each(["1", "Thu, 26 Nov 2026 12:00:01 GMT"])("reserva cada HTTP, respeita Retry-After %s e conclui só um rascunho", async (retryAfter) => {
    vi.stubEnv("GEMINI_API_KEY", "fixture");
    const repo = repository();
    const transport = vi.fn()
      .mockImplementationOnce(() => {
        expect(repo.providerCall).toHaveBeenCalledTimes(1);
        return Response.json({ error: { message: "detalhe privado do provedor" } }, { status: 503, headers: { "Retry-After": retryAfter } });
      })
      .mockImplementationOnce(() => {
        expect(repo.providerCall).toHaveBeenCalledTimes(2);
        return Response.json({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ functionCall: organic() }] } }] });
      });
    vi.stubGlobal("fetch", transport);
    const options = { repository: repo, provider: createAgentProvider(), limits };
    const running = runCommercialAnalysis(organicProfile(), runId, options);
    await vi.advanceTimersByTimeAsync(1074);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(repo.providerCall).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(running).resolves.toEqual({ state: "COMPLETED" });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[0][1]).toMatchObject({ redirect: "error" });
    expect(repo.providerCall).toHaveBeenLastCalledWith(owner, runId, limits);
    expect(console.info).not.toHaveBeenCalledWith(jsonLog("agent.attempt.accepted", expect.objectContaining({ correction: "accepted" })));
    repo.reserve.mockResolvedValueOnce({ state: "COMPLETED", runId });
    await expect(runCommercialAnalysis(organicProfile(), runId, options)).resolves.toEqual({ state: "COMPLETED" });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(repo.complete).toHaveBeenCalledExactlyOnceWith(owner, runId, expect.objectContaining({ tool: "create_campaign_draft" }));
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(jsonLog("agent.provider.retry", {
      correlationId: expect.any(String), provider: "gemini", attempt: 1, stage: "provider", httpStatus: 503, durationMs: 0, decision: "scheduled",
    }));
    const retryEvent = JSON.parse(String(vi.mocked(console.warn).mock.calls[0][0]));
    expect(console.info).toHaveBeenCalledWith(jsonLog("agent.run.completed", expect.objectContaining({correlationId:retryEvent.correlationId,provider:"gemini"})));
  });

  it("encerra após dois erros 503 e usa jitter mesmo sem Retry-After", async () => {
    const repo = repository();
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValue(new ProviderUnavailable());
    const running = runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits });
    await vi.advanceTimersByTimeAsync(274);
    expect(call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(running).resolves.toEqual({ state: "FAILED", code: "PROVIDER_UNAVAILABLE" });
    expect(call).toHaveBeenCalledTimes(2);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(repo.fail).toHaveBeenCalledExactlyOnceWith(owner, runId, "PROVIDER_UNAVAILABLE");
    expect(console.warn).toHaveBeenCalledWith(jsonLog("agent.provider.retry", {
      attempt: 2, stage: "provider", httpStatus: 503, durationMs: 275, decision: "attempt_limit",
    }));
  });

  it.each([0, 4000])("preserva o erro 503 se a janela após Retry-After de %i ms não comportar outra chamada", async (retryAfterMs) => {
    const repo = repository();
    const call = vi.fn<AgentProvider["call"]>().mockImplementationOnce(async () => {
      if (retryAfterMs === 0) vi.setSystemTime(Date.parse(time) + 3001);
      throw new ProviderUnavailable(retryAfterMs);
    });
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: "PROVIDER_UNAVAILABLE" });
    expect(call).toHaveBeenCalledTimes(1);
    expect(repo.providerCall).toHaveBeenCalledTimes(1);
    expect(repo.fail).toHaveBeenCalledExactlyOnceWith(owner, runId, "PROVIDER_UNAVAILABLE");
    expect(console.warn).toHaveBeenCalledWith(jsonLog("agent.provider.retry", expect.objectContaining({ decision: "deadline", attempt: 1 })));
  });

  it("preserva a margem de finalização se a reserva do retry consumir o prazo restante", async () => {
    const repo = repository();
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValue(new ProviderUnavailable());
    repo.providerCall.mockResolvedValueOnce("RESERVED").mockImplementationOnce(async () => {
      vi.setSystemTime(Date.parse(time) + 8100);
      return "RESERVED";
    });
    const running = runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits });
    await vi.advanceTimersByTimeAsync(275);
    await expect(running).resolves.toEqual({ state: "FAILED", code: "PROVIDER_UNAVAILABLE" });
    expect(call).toHaveBeenCalledTimes(1);
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(jsonLog("agent.provider.retry", expect.objectContaining({
      decision: "deadline", stage: "provider_reservation", attempt: 2,
    })));
  });

  it.each([
    ["RATE_LIMITED", "quota"],
    ["INVALID_TOOL_OUTPUT", "attempt_limit"],
    ["PROVIDER_TIMEOUT", "deadline"],
  ])("encerra sem enviar novo HTTP quando a RPC responde %s", async (ticket, decision) => {
    const repo = repository();
    repo.providerCall.mockResolvedValueOnce("RESERVED").mockResolvedValueOnce(ticket);
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValue(new ProviderUnavailable());
    const running = runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits });
    await vi.advanceTimersByTimeAsync(275);
    await expect(running).resolves.toEqual({ state: "FAILED", code: "PROVIDER_UNAVAILABLE" });
    expect(call).toHaveBeenCalledTimes(1);
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(jsonLog("agent.provider.retry", expect.objectContaining({
      decision, stage: "provider_reservation", attempt: 2,
    })));
  });

  it("mantém a segunda chamada como teto se a correção de argumentos retornar 503", async () => {
    const repo = repository();
    const call = vi.fn<AgentProvider["call"]>().mockResolvedValueOnce(response([])).mockRejectedValueOnce(new ProviderUnavailable());
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: "PROVIDER_UNAVAILABLE" });
    expect(call.mock.calls[1][1]).toContain("Nenhuma chamada");
    expect(call).toHaveBeenCalledTimes(2);
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(jsonLog("agent.provider.retry", expect.objectContaining({ decision: "attempt_limit" })));
  });

  it("não abre uma terceira chamada para corrigir rejeição comercial após o retry", async () => {
    const repo = repository();
    const invalid = organic();
    invalid.args.diagnosis.summary = "A campanha garantirá aumento de vendas.";
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValueOnce(new ProviderUnavailable())
      .mockResolvedValueOnce(response([invalid]));
    const running = runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits });
    await vi.advanceTimersByTimeAsync(275);
    await expect(running).resolves.toEqual({ state: "FAILED", code: "INVALID_TOOL_OUTPUT", failureCategory: "commercial_safety" });
    expect(call.mock.calls[1][1]).toBeUndefined();
    expect(call).toHaveBeenCalledTimes(2);
    expect(repo.providerCall).toHaveBeenCalledTimes(2);
    expect(repo.complete).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(jsonLog("agent.attempt.rejected", expect.objectContaining({
      attempt: 2, category: "outcome_promise",
    })));
  });

  it.each([400, 401, 429, 500])("não aplica o retry ao status %i", async (status) => {
    const repo = repository();
    const call = vi.fn<AgentProvider["call"]>().mockRejectedValueOnce({ status });
    await expect(runCommercialAnalysis(organicProfile(), runId, { repository: repo, provider: { call }, limits }))
      .resolves.toEqual({ state: "FAILED", code: status === 429 ? "PROVIDER_RATE_LIMITED" : "PROVIDER_UNAVAILABLE" });
    expect(repo.providerCall).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledTimes(1);
    expect(console.warn).not.toHaveBeenCalledWith(jsonLog("agent.provider.retry", expect.anything()));
  });
});

it("mostra uma preparação persistida mesmo quando a última execução falhou", () => {
  const validation = validateToolCalls([diagnosis()], projectAgentContext(profile(fixtures[1]), time));
  if (!("result" in validation) || validation.result.tool !== "save_diagnosis") throw new Error("Diagnóstico inválido no teste");
  const result = validation.result.args;
  const hypothesis = "Clareza do convite ao visitante";
  const persisted = diagnosisSchema.parse({
    ...result.diagnosis,
    evidence: [...result.diagnosis.evidence, { ref: "profile.notes", statement: hypothesis, kind: "HYPOTHESIS" }],
  });
  const saved: NonNullable<RunView["completed"]> = {
    id: runId, status: "COMPLETED", error_code: null, created_at: time, finished_at: time, lease_until: time,
    guidelines_version: guidelinesVersion, provider_calls: 1, diagnosis: persisted, strategy: result.strategy,
    plans: { ...result.plan, outcome: result.outcome }, tool_summary: [{ tool: "save_diagnosis", status: "COMPLETED", at: time }],
  };
  const markup = renderToStaticMarkup(createElement(AnalysisResult, { view: {
    latest: { ...saved, id: owner, status: "FAILED", error_code: "PROVIDER_UNAVAILABLE" }, completed: saved, campaign: null,
  } }));
  expect(markup).toContain("Preparação para o Comer Fora");
  expect(markup).toContain("A validação automática de segurança não comprova todas as afirmações.");
  // Falha posterior: aviso explícito de que não houve novo resultado (substitui a frase discreta anterior).
  expect(markup).toContain("A tentativa mais recente não gerou um novo resultado. Você está vendo o último resultado concluído.");
  expect(markup).toContain("Lacunas e hipóteses a validar");
  expect(markup.indexOf(hypothesis)).toBeLessThan(markup.indexOf("Evidências"));
  expect(markup).toContain("Análise concluída");
  // O registro técnico da execução não aparece na interface; segue persistido em agent_runs e nos logs.
  expect(markup).not.toContain("Salvar diagnóstico");
  expect(markup).not.toContain("Registro da execução");
  expect(markup).not.toContain(guidelinesVersion);
});

it("apresenta as datas de um rascunho lido do contrato existente como provisórias", () => {
  const validated = validateToolCalls([organic()], projectAgentContext(organicProfile(), time));
  if (!("result" in validated) || validated.result.tool !== "create_campaign_draft") throw new Error("Rascunho inválido no teste");
  const { diagnosis, strategy, plan, campaign } = validated.result.args;
  const { startsAt, endsAt, budgetCents, ...content } = campaign;
  expect(draftWindowSchema.safeParse({ startsAt, endsAt }).success).toBe(true);
  expect(budgetCents).toBe(0);
  const view: RunView = {
    latest: null,
    completed: {
      id: runId, status: "COMPLETED", error_code: null, created_at: time, finished_at: time, lease_until: time,
      guidelines_version: "playbook-1.1.0/prompt-1.0.5/tools-1.0.4", provider_calls: 1, diagnosis, strategy,
      plans: { ...plan, outcome: null }, tool_summary: [{ tool: "create_campaign_draft", status: "COMPLETED", at: time }],
    },
    campaign: {
      id: runId, slug: "fixture", content: storedCampaignContent.parse({ ...content, pendingConfirmations: [] }),
      starts_at: "2026-11-27T00:30:00.000Z", ends_at: "2026-11-28T00:30:00.000Z", state: "DRAFT", version: 1,
    },
  };
  const html = renderToStaticMarkup(createElement(AnalysisResult, { view }));
  expect(html).toContain("Janela provisória · Datas a confirmar");
  expect(html).toContain("26 de nov. de 2026, 21:30");
  expect(html).toContain("27 de nov. de 2026, 21:30");
});
