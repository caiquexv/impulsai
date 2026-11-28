import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PartnerList } from "@/components/partner-list";
import { initialFormState, intakePayload, ProfileForm } from "@/components/profile-form";
import { initialProfile, intakeDefaults, normalizeContext, objectivesIntake, profileSubmission, resourcesIntake, restaurantIntake, type CommercialProfile, type PartnerProfile } from "@/lib/commercial/contracts";
import { demoPartnerIds, demoPartnerPrefill, demoScenarios } from "@/lib/commercial/demo-scenarios";
import { MockPartnerDataProvider } from "@/lib/commercial/partners";
import { saveCommercialProfile } from "@/lib/commercial/restaurants";
import { projectAgentContext } from "@/lib/agent/context";
import { validateToolCalls } from "@/lib/agent/rules";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ submitProfile: vi.fn() }));

type Client = ReturnType<typeof createSupabaseServerClient>;
const owner = "a1b2c3d4-0000-4000-9000-000000000001";
const time = "2026-11-27T12:00:00+00:00";
const period = { start: "2026-10-01", end: "2026-10-31" };
// Valores do catálogo atual (seed 20261125000200).
const catalog: Record<string, PartnerProfile> = {
  "bistro-da-vila": { id: "bistro-da-vila", name: "Bistrô da Vila", category: "Italiana", delivery_partner: true, comer_fora: "YES", dine_in: "YES", delivery_ticket_cents: 8500,
    summary: "Cenário para investigar períodos de menor movimento no salão.", gaps: ["Movimento no salão por dia a confirmar."], scenario_version: 1, synthetic: true,
    history: { ...period, orders: 560, weekday_orders: [44, 48, 56, 72, 100, 132, 108], rating_tenths: 46 } },
  "sakura-kitchen": { id: "sakura-kitchen", name: "Sakura Kitchen", category: "Japonesa", delivery_partner: true, comer_fora: "NO", dine_in: "YES", delivery_ticket_cents: 11000,
    summary: "Cenário de preparação para uma eventual entrada no Comer Fora.", gaps: ["Objetivos e capacidade presencial a confirmar."], scenario_version: 1, synthetic: true,
    history: { ...period, orders: 420, rating_tenths: 47 } },
  "urban-burger": { id: "urban-burger", name: "Urban Burger", category: "Hamburgueria", delivery_partner: true, comer_fora: "YES", dine_in: "YES", delivery_ticket_cents: 4800,
    summary: "Recorrência baixa.", gaps: [], scenario_version: 1, synthetic: true, history: { ...period, orders: 820, repeat_rate_bps: 1200 } },
  "raiz-natural": { id: "raiz-natural", name: "Raiz Natural", category: "Alimentação saudável", delivery_partner: true, comer_fora: "YES", dine_in: "YES", delivery_ticket_cents: 5500,
    summary: "Cenário de divulgação orgânica.", gaps: ["Orçamento e benefícios dependem do proprietário."], scenario_version: 1, synthetic: true,
    history: { ...period, orders: 380, repeat_rate_bps: 3600 } },
  "tempero-da-casa": { id: "tempero-da-casa", name: "Tempero da Casa", category: "Comida brasileira", delivery_partner: true, comer_fora: "NO", dine_in: "UNKNOWN", delivery_ticket_cents: 3500,
    summary: "Almoço.", gaps: [], scenario_version: 1, synthetic: true, history: { ...period, orders: 610, lunch_orders: 430 } },
  "cafe-horizonte": { id: "cafe-horizonte", name: "Café Horizonte", category: "Cafeteria", delivery_partner: true, comer_fora: "UNKNOWN", dine_in: "UNKNOWN", delivery_ticket_cents: null,
    summary: "Recente.", gaps: [], scenario_version: 1, synthetic: true, history: null },
};

function catalogClient() {
  const records = Object.values(catalog).sort((a, b) => a.name.localeCompare(b.name));
  const filtered = {
    order: vi.fn().mockResolvedValue({ data: records, error: null }),
    eq: vi.fn((_: string, id: string) => ({ maybeSingle: async () => ({ data: records.find((record) => record.id === id) ?? null, error: null }) })),
  };
  return { from: vi.fn().mockReturnValue({ select: () => ({ eq: () => filtered }) }) } as unknown as Client;
}

/** Respostas do formulário a partir do pré-preenchimento, como o proprietário as envia. */
function submitted(profile: CommercialProfile, answers: { ticketChoice?: "KNOWN" | "UNKNOWN"; difficultiesChoice?: "KNOWN" | "NOT_IDENTIFIED" } = {}) {
  const defaults = intakeDefaults(profile);
  return {
    restaurant: {
      name: profile.name, category: profile.category, comer_fora: defaults.comerFora, dine_in: defaults.dineIn,
      delivery_ticket_cents: profile.delivery_ticket_cents, dine_in_ticket_cents: null, ticketChoice: answers.ticketChoice ?? defaults.ticketChoice,
    },
    objectives: {
      goalChoice: defaults.goalChoice, difficultiesChoice: answers.difficultiesChoice ?? defaults.difficultiesChoice, lowDemandChoice: defaults.lowDemandChoice,
      goal: defaults.profile.goal, difficulties: defaults.profile.difficulties, low_demand: defaults.profile.low_demand, notes: profile.notes,
    },
    resources: {
      budgetChoice: defaults.budgetChoice, budget_cents: defaults.budgetChoice === "DEFINED" ? profile.budget_cents : null,
      restrictions: profile.restrictions, promotional_preferences: profile.promotional_preferences,
    },
  };
}
const ownerAnswers = { ticketChoice: "UNKNOWN", difficultiesChoice: "NOT_IDENTIFIED" } as const;

function agentInput(profile: CommercialProfile, partner: PartnerProfile) {
  const parsed = profileSubmission.parse({ mode: "partner", partnerId: partner.id, scenarioVersion: 1, confirmed: true,
    profile: intakePayload(initialFormState(profile, false)) });
  const context = normalizeContext({ ...parsed.profile, benefits: "", id: owner, owner_id: owner, source: "SIMULATED_PARTNER", partner_id: partner.id,
    imported_context: partner, imported_at: time, onboarding_completed_at: time, updated_at: time });
  return projectAgentContext(context, "2026-11-27T12:00:00Z");
}
function draft(promotion: { benefit: string; audience: string } | null) {
  return { name: "create_campaign_draft", args: {
    diagnosis: { summary: "O perfil declara participação e atendimento no salão.", opportunities: ["Melhorar a apresentação no salão."], gaps: [] as string[] },
    strategy: { primary: "S02", objective: "Melhorar a divulgação presencial", rationale: "A equipe pode orientar o consumidor." },
    plan: { actions: [{ action: "Orientar sobre a modalidade no salão.", responsible: "TEAM", channel: "Salão", timing: "Durante o atendimento", prerequisites: [] as string[], indicator: "Interesse na modalidade" }],
      reviewCriterion: "Revisar com o proprietário.", followUpQuestions: [] as string[] },
    campaign: { title: "Conheça a modalidade", message: "Converse com a equipe sobre a modalidade.", durationDays: 3, promotion },
  } };
}
const diagnosis = () => {
  const { diagnosis: summary, plan } = draft(null).args;
  return { name: "save_diagnosis", args: { diagnosis: summary, plan, outcome: "PREPARATION",
    strategy: { primary: "S01", objective: "Preparar a adesão", rationale: "A participação ainda não foi declarada." } } };
};
const ruleOf = (result: ReturnType<typeof validateToolCalls>) => "result" in result ? "ACCEPTED" : "ruleId" in result.rejection ? result.rejection.ruleId : result.rejection.stage;

describe("catálogo da demonstração", () => {
  it("exibe somente Raiz Natural, Sakura Kitchen e Bistrô da Vila, na ordem definida, e nega os demais", async () => {
    const provider = new MockPartnerDataProvider(catalogClient());
    expect((await provider.listPartners()).map(({ name }) => name)).toEqual(["Raiz Natural", "Sakura Kitchen", "Bistrô da Vila"]);
    for (const hidden of ["urban-burger", "tempero-da-casa", "cafe-horizonte"]) expect(await provider.getPartnerProfile(hidden)).toBeNull();
    expect(await provider.getPartnerProfile("bistro-da-vila")).toEqual(catalog["bistro-da-vila"]);
    expect(demoPartnerIds).toEqual(["raiz-natural", "sakura-kitchen", "bistro-da-vila"]);
  });

  it("mostra os três cenários com aviso discreto e a opção Cadastrar meu restaurante", async () => {
    const partners = await new MockPartnerDataProvider(catalogClient()).listPartners();
    const markup = renderToStaticMarkup(createElement(PartnerList, { partners }));
    expect(markup.match(/type="radio"/g)).toHaveLength(3);
    expect(markup).not.toMatch(/Urban Burger|Tempero da Casa|Café Horizonte/);
    expect(markup).toContain("Cadastrar meu restaurante");
    expect(markup).toContain('href="/onboarding/revisao"');
    expect(markup.match(/Dados simulados para demonstração/g)).toHaveLength(3);
  });

  it("sem catálogo, o cadastro manual continua disponível", () => {
    const markup = renderToStaticMarkup(createElement(PartnerList, { partners: [] }));
    expect(markup).toContain("Cadastrar meu restaurante");
    expect(markup).toContain("O cadastro manual continua disponível.");
  });
});

describe("perfis predefinidos", () => {
  it("preserva os campos do catálogo e carrega o cenário comercial completo", () => {
    const raiz = demoPartnerPrefill(catalog["raiz-natural"]);
    expect(raiz).toMatchObject({ name: "Raiz Natural", category: "Alimentação saudável", delivery_ticket_cents: 5500, comer_fora: "YES", dine_in: "YES",
      budget_cents: 0, promotional_preferences: { status: "NONE", allowedBenefitTypes: [] } });
    expect(raiz.goal).toMatch(/divulgação orgânica e a descoberta presencial/);

    const sakura = demoPartnerPrefill(catalog["sakura-kitchen"]);
    expect(sakura).toMatchObject({ name: "Sakura Kitchen", delivery_ticket_cents: 11000, comer_fora: "NO", dine_in: "YES",
      budget_cents: null, budget_undefined_declared: true, promotional_preferences: { status: "NONE" } });
    expect(sakura.goal).toMatch(/viabilidade de adesão.*requisitos oficiais.*capacidade operacional.*custos/);

    const bistro = demoPartnerPrefill(catalog["bistro-da-vila"]);
    expect(bistro).toMatchObject({ name: "Bistrô da Vila", category: "Italiana", delivery_ticket_cents: 8500, comer_fora: "YES", dine_in: "YES",
      budget_cents: 20_000, goal: "Aumentar a demanda em períodos de baixo movimento.", low_demand: "Terça e quarta-feira no jantar (premissa sintética do cenário).",
      promotional_preferences: { status: "DEFINED", allowedBenefitTypes: ["DISCOUNT"], additionalDetails: "Desconto máximo informado: 10%.", otherDescription: null },
      restrictions: "Sem brindes, cortesias ou combos promocionais." });
    // Restrições e teto ficam nos campos próprios; o contexto adicional não os repete nem os contorna.
    expect(bistro.notes).not.toMatch(/brinde|cortesia|combo|%|desconto/i);
  });

  it("não inventa valores desconhecidos e não altera o catálogo", () => {
    for (const id of demoPartnerIds) {
      const partner = structuredClone(catalog[id]);
      const profile = demoPartnerPrefill(partner);
      // Tíquete no salão: "Não sei informar", sem valor monetário criado.
      expect(profile.dine_in_ticket_cents).toBeNull();
      expect(profile.dine_in_ticket_unknown_declared).toBe(true);
      expect(profile.difficulties.length).toBeGreaterThan(20);
      expect(profile.notes).toMatch(/^Cenário sintético\./);
      expect(partner).toEqual(catalog[id]);
      const defaults = intakeDefaults(profile);
      expect(defaults).toMatchObject({ ticketChoice: "UNKNOWN", difficultiesChoice: "KNOWN" });
    }
    expect(demoPartnerPrefill(catalog["urban-burger"])).toEqual(initialProfile({ name: "Urban Burger", category: "Hamburgueria", delivery_ticket_cents: 4800, comer_fora: "YES", dine_in: "YES" }));
    for (const scenario of Object.values(demoScenarios)) {
      for (const field of ["name", "category", "delivery_ticket_cents", "comer_fora", "dine_in", "dine_in_ticket_cents"]) expect(scenario).not.toHaveProperty(field);
    }
  });

  it("formulário abre preenchido, editável e com confirmação obrigatória", () => {
    const markup = renderToStaticMarkup(createElement(ProfileForm, { initial: demoPartnerPrefill(catalog["bistro-da-vila"]),
      journey: { mode: "partner", partnerId: "bistro-da-vila", scenarioVersion: 1 } }));
    expect(markup).toContain('value="Bistrô da Vila"');
    expect(markup).not.toMatch(/\sreadonly|\sreadOnly/i);
    expect(markup).not.toMatch(/<input[^>]*name="name"[^>]*disabled/);
  });
});

describe("persistência", () => {
  const insertClient = (result: { error: { code: string } | null } = { error: null }) => {
    const insert = vi.fn().mockResolvedValue(result);
    return { client: { from: vi.fn().mockReturnValue({ insert }) } as unknown as Client, insert };
  };
  const partners = { listPartners: vi.fn(), getPartnerProfile: vi.fn(async (id: string) => catalog[id] ?? null) };

  it("só persiste após a confirmação explícita", async () => {
    const { client, insert } = insertClient();
    const profile = submitted(demoPartnerPrefill(catalog["raiz-natural"]), ownerAnswers);
    const base = { mode: "partner", partnerId: "raiz-natural", scenarioVersion: 1, profile };
    expect(await saveCommercialProfile(client, owner, base, partners)).toBe("invalid");
    expect(await saveCommercialProfile(client, owner, { ...base, confirmed: false }, partners)).toBe("invalid");
    expect(insert).not.toHaveBeenCalled();
    expect(await saveCommercialProfile(client, owner, { ...base, confirmed: true }, partners)).toBe("saved");
    expect(insert).toHaveBeenCalledTimes(1);
  });

  it("cada perfil predefinido conclui o onboarding sem preencher nenhum campo, apenas confirmando", async () => {
    for (const id of demoPartnerIds) {
      const { client, insert } = insertClient();
      const payload = intakePayload(initialFormState(demoPartnerPrefill(catalog[id]), false));
      expect(restaurantIntake.safeParse(payload.restaurant).success, `${id} etapa 1`).toBe(true);
      expect(objectivesIntake.safeParse(payload.objectives).success, `${id} etapa 2`).toBe(true);
      expect(resourcesIntake.safeParse(payload.resources).success, `${id} etapa 3`).toBe(true);
      expect(await saveCommercialProfile(client, owner, { mode: "partner", partnerId: id, scenarioVersion: 1, profile: payload }, partners), id).toBe("invalid");
      expect(await saveCommercialProfile(client, owner, { mode: "partner", partnerId: id, scenarioVersion: 1, confirmed: true, profile: payload }, partners), id).toBe("saved");
      expect(insert).toHaveBeenCalledTimes(1);
      expect(insert.mock.calls[0][0]).toMatchObject({ dine_in_ticket_cents: null, dine_in_ticket_unknown_declared: true, ...demoScenarios[id] });
    }
  });

  it("cadastro manual continua exigindo as próprias informações", () => {
    const payload = intakePayload(initialFormState(initialProfile(), false));
    expect(restaurantIntake.safeParse(payload.restaurant).success).toBe(false);
    expect(objectivesIntake.safeParse(payload.objectives).success).toBe(false);
    expect(resourcesIntake.safeParse(payload.resources).success).toBe(false);
  });

  it("grava os dados do cenário editados pelo proprietário, sem proprietário nem snapshot no payload", async () => {
    const { client, insert } = insertClient();
    const profile = submitted(demoPartnerPrefill(catalog["bistro-da-vila"]), ownerAnswers);
    profile.objectives.notes = "Observação editada pelo proprietário.";
    expect(await saveCommercialProfile(client, owner, { mode: "partner", partnerId: "bistro-da-vila", scenarioVersion: 1, confirmed: true, profile }, partners)).toBe("saved");
    const payload = insert.mock.calls[0][0];
    expect(payload).toMatchObject({ partner_id: "bistro-da-vila", budget_cents: 20_000, notes: "Observação editada pelo proprietário.",
      low_demand: "Terça e quarta-feira no jantar (premissa sintética do cenário).", dine_in_ticket_cents: null, dine_in_ticket_unknown_declared: true,
      restrictions: "Sem brindes, cortesias ou combos promocionais.",
      promotional_preferences: { status: "DEFINED", allowedBenefitTypes: ["DISCOUNT"], additionalDetails: "Desconto máximo informado: 10%.", otherDescription: null } });
    for (const field of ["owner_id", "imported_context", "source", "id"]) expect(payload).not.toHaveProperty(field);
  });

  it("não sobrescreve restaurante já cadastrado e não aceita cenário oculto", async () => {
    const { client, insert } = insertClient({ error: { code: "23505" } });
    const profile = submitted(demoPartnerPrefill(catalog["raiz-natural"]), ownerAnswers);
    expect(await saveCommercialProfile(client, owner, { mode: "partner", partnerId: "raiz-natural", scenarioVersion: 1, confirmed: true, profile }, partners)).toBe("conflict");
    expect(insert).toHaveBeenCalledTimes(1);
    const hiddenProvider = new MockPartnerDataProvider(catalogClient());
    const hidden = submitted(initialProfile({ name: "Urban Burger", category: "Hamburgueria", comer_fora: "YES", dine_in: "YES" }), ownerAnswers);
    hidden.objectives.goalChoice = "NEEDS_HELP";
    hidden.resources.budgetChoice = "UNDEFINED";
    hidden.resources.promotional_preferences = { status: "UNDEFINED", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null };
    expect(await saveCommercialProfile(insertClient().client, owner, { mode: "partner", partnerId: "urban-burger", scenarioVersion: 1, confirmed: true, profile: hidden }, hiddenProvider)).toBe("partner_changed");
  });

  it("cadastro manual continua independente dos exemplos", async () => {
    const { client, insert } = insertClient();
    const manual = submitted(initialProfile({ name: "Meu Restaurante", category: "Pizzaria", comer_fora: "YES", dine_in: "YES" }), ownerAnswers);
    manual.objectives.goalChoice = "NEEDS_HELP";
    manual.resources.budgetChoice = "UNDEFINED";
    manual.resources.promotional_preferences = { status: "UNDEFINED", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null };
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile: manual }, partners)).toBe("saved");
    expect(insert.mock.calls[0][0]).toMatchObject({ name: "Meu Restaurante", partner_id: null });
    expect(partners.getPartnerProfile).not.toHaveBeenCalledWith(expect.stringContaining("meu"));
  });
});

describe("compatibilidade com o agente", () => {
  it("Raiz Natural: orgânico aceito, promoção recusada (orçamento zero e preferência NONE)", () => {
    const input = agentInput(demoPartnerPrefill(catalog["raiz-natural"]), catalog["raiz-natural"]);
    expect(input.authorizedResources.budgetCents).toBe(0);
    expect(ruleOf(validateToolCalls([draft(null)], input))).toBe("ACCEPTED");
    expect(ruleOf(validateToolCalls([draft({ benefit: "DISCOUNT", audience: "GENERAL" })], input))).toBe("PROMOTION_ELIGIBILITY");
  });

  it("Sakura Kitchen: sem participação, só diagnóstico", () => {
    const input = agentInput(demoPartnerPrefill(catalog["sakura-kitchen"]), catalog["sakura-kitchen"]);
    expect(input.responses.budget).toBe("UNDEFINED");
    expect(ruleOf(validateToolCalls([draft(null)], input))).toBe("CAMPAIGN_ELIGIBILITY");
    expect(ruleOf(validateToolCalls([diagnosis()], input))).toBe("ACCEPTED");
  });

  it("Bistrô da Vila: com restrição composta e detalhes declarados, só diagnóstico de esclarecimento", () => {
    const input = agentInput(demoPartnerPrefill(catalog["bistro-da-vila"]), catalog["bistro-da-vila"]);
    expect(input.authorizedResources.budgetCents).toBe(20_000);
    expect(input.profile.restrictions).toBe("Sem brindes, cortesias ou combos promocionais.");
    expect(input.profile.promotional_preferences).toMatchObject({ status: "DEFINED", allowedBenefitTypes: ["DISCOUNT"], additionalDetails: "Desconto máximo informado: 10%." });
    expect(input.profile.notes ?? "").not.toMatch(/brinde|cortesia|combo|%|desconto/i);
    // Restrição composta não é interpretada automaticamente: qualquer rascunho é recusado, inclusive orgânico.
    for (const promotion of [{ benefit: "DISCOUNT", audience: "GENERAL" }, { benefit: "COURTESY", audience: "GENERAL" }, { benefit: "COMBO", audience: "GENERAL" }, null]) {
      expect(ruleOf(validateToolCalls([draft(promotion)], input)), JSON.stringify(promotion)).toBe("PROFILE_RESTRICTIONS");
    }
    const clarification = diagnosis();
    clarification.args.outcome = "NEEDS_INFORMATION";
    expect(ruleOf(validateToolCalls([clarification], input))).toBe("ACCEPTED");
    expect(ruleOf(validateToolCalls([diagnosis()], input))).toBe("ACCEPTED");
  });

  it("sem a restrição composta, os detalhes livres ainda impedem proposta automática; o teto não é validado pelo agente", () => {
    const withoutRestriction = { ...demoPartnerPrefill(catalog["bistro-da-vila"]), restrictions: "" };
    expect(ruleOf(validateToolCalls([draft({ benefit: "DISCOUNT", audience: "GENERAL" })], agentInput(withoutRestriction, catalog["bistro-da-vila"])))).toBe("PROMOTION_ELIGIBILITY");
  });
});

describe("estado inicial de todos os controles", () => {
  const expected = {
    "raiz-natural": { comerFora: "YES", dineIn: "YES", ticketChoice: "UNKNOWN", goalChoice: "DEFINED", difficultiesChoice: "KNOWN", lowDemandChoice: "", budgetChoice: "NONE", preference: "NONE", budget: "" },
    "sakura-kitchen": { comerFora: "NO", dineIn: "YES", ticketChoice: "UNKNOWN", goalChoice: "DEFINED", difficultiesChoice: "KNOWN", lowDemandChoice: "", budgetChoice: "UNDEFINED", preference: "NONE", budget: "" },
    "bistro-da-vila": { comerFora: "YES", dineIn: "YES", ticketChoice: "UNKNOWN", goalChoice: "LOW_DEMAND", difficultiesChoice: "KNOWN", lowDemandChoice: "KNOWN", budgetChoice: "DEFINED", preference: "DEFINED", budget: "200,00" },
  } as const;

  it.each(demoPartnerIds)("%s: selects, campos dependentes e valores correspondem aos enums do formulário", (id) => {
    const state = initialFormState(demoPartnerPrefill(catalog[id]), false);
    const { profile, ...choices } = state.draft;
    const want = expected[id];
    expect(choices).toEqual({ comerFora: want.comerFora, dineIn: want.dineIn, ticketChoice: want.ticketChoice, goalChoice: want.goalChoice,
      difficultiesChoice: want.difficultiesChoice, lowDemandChoice: want.lowDemandChoice, budgetChoice: want.budgetChoice });
    // Valores pertencem aos enums reais do formulário.
    expect(["YES", "NO", "UNKNOWN"]).toContain(choices.comerFora);
    expect(["KNOWN", "UNKNOWN"]).toContain(choices.ticketChoice);
    expect(["DEFINED", "LOW_DEMAND", "NEEDS_HELP"]).toContain(choices.goalChoice);
    expect(["KNOWN", "NOT_IDENTIFIED"]).toContain(choices.difficultiesChoice);
    expect(["DEFINED", "NONE", "UNDEFINED"]).toContain(choices.budgetChoice);
    expect(state.preferenceStatus).toBe(want.preference);
    expect(state.amounts).toEqual({ delivery_ticket_cents: (catalog[id].delivery_ticket_cents! / 100).toFixed(2).replace(".", ","), dine_in_ticket_cents: "", budget_cents: want.budget });
    // Campos dependentes preenchidos conforme as seleções.
    expect(profile.difficulties).toBe(demoScenarios[id].difficulties);
    expect(profile.notes).toBe(demoScenarios[id].notes);
    if (want.goalChoice === "DEFINED") expect(profile.goal).toBe(demoScenarios[id].goal);
    if (want.goalChoice === "LOW_DEMAND") expect(profile.low_demand).toBe(demoScenarios[id].low_demand);
    if (id === "bistro-da-vila") {
      expect(state.selectedBenefits).toEqual(["DISCOUNT"]);
      expect(state.benefitDetails).toBe("Desconto máximo informado: 10%.");
      expect(state.otherBenefit).toBe("");
      expect(profile.restrictions).toBe("Sem brindes, cortesias ou combos promocionais.");
    } else {
      expect(state.selectedBenefits).toEqual([]);
      expect(state.benefitDetails).toBe("");
      expect(profile.restrictions).toBe("");
    }
  });

  it.each(demoPartnerIds)("%s: a primeira etapa renderiza as seleções e não mostra campo de valor do tíquete no salão", (id) => {
    const markup = renderToStaticMarkup(createElement(ProfileForm, { initial: demoPartnerPrefill(catalog[id]), journey: { mode: "partner", partnerId: id, scenarioVersion: 1 } }));
    const want = expected[id];
    expect(markup).toMatch(new RegExp(`<select id="comerFora"[\\s\\S]*?<option value="${want.comerFora}" selected=""`));
    expect(markup).toMatch(new RegExp(`<select id="dineIn"[\\s\\S]*?<option value="${want.dineIn}" selected=""`));
    expect(markup).toMatch(/<select id="ticketChoice"[\s\S]*?<option value="UNKNOWN" selected=""/);
    expect(markup).not.toContain('id="dine_in_ticket_cents"');
    expect(markup).toContain(`value="${catalog[id].name}"`);
  });
});
