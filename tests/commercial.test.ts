import { describe, expect, it, vi } from "vitest";
import { commercialProfile, commercialResponses, deliveryHistory, initialProfile, intakeDefaults, moneyInCents, normalizeContext, partnerPrefill, profileSubmission, restaurantRow, type CommercialProfile, type PartnerProfile } from "@/lib/commercial/contracts";
import { canSuggestBenefitTypes, promotionalPreferences } from "@/lib/commercial/promotional-preferences";
import { MockPartnerDataProvider } from "@/lib/commercial/partners";
import { getCommercialContext, saveCommercialProfile } from "@/lib/commercial/restaurants";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

const fixture: PartnerProfile = {
  id: "bistro-da-vila", name: "Bistrô da Vila", category: "Italiana",
  delivery_partner: true, comer_fora: "YES", dine_in: "YES", delivery_ticket_cents: 8500,
  summary: "Cenário fictício", gaps: [], scenario_version: 1, synthetic: true,
  history: { start: "2026-10-01", end: "2026-10-31", orders: 7, weekday_orders: [1, 1, 1, 1, 1, 1, 1] },
};

const ids = ["bistro-da-vila", "sakura-kitchen", "urban-burger", "raiz-natural", "tempero-da-casa", "cafe-horizonte"];
const owner = "a1b2c3d4-0000-4000-9000-000000000001";
const timestamp = "2026-11-25T12:00:00+00:00";
const undefinedPreferences = { status: "UNDEFINED", allowedBenefitTypes: Array<string>(), additionalDetails: null, otherDescription: null };
const selectedPreferences = { ...undefinedPreferences, status: "DEFINED", allowedBenefitTypes: ["COURTESY", "DISCOUNT"] };

function explicitIntake(profile: CommercialProfile) {
  return {
    restaurant: {
      name: profile.name, category: profile.category, comer_fora: profile.comer_fora, dine_in: profile.dine_in,
      delivery_ticket_cents: profile.delivery_ticket_cents, dine_in_ticket_cents: null, ticketChoice: "UNKNOWN",
    },
    objectives: {
      goalChoice: "NEEDS_HELP", difficultiesChoice: "NOT_IDENTIFIED", lowDemandChoice: "",
      goal: "", difficulties: "", low_demand: "", notes: "",
    },
    resources: { budgetChoice: "UNDEFINED", promotional_preferences: undefinedPreferences, budget_cents: null, restrictions: "" },
  };
}

describe("contrato comercial", () => {
  it("distingue orçamento zero, ausente e inválido", () => {
    const base = partnerPrefill(fixture);
    expect(commercialProfile.parse({ ...base, budget_cents: 0 }).budget_cents).toBe(0);
    expect(commercialProfile.parse(base).budget_cents).toBeNull();
    expect(commercialProfile.safeParse({ ...base, budget_cents: -1 }).success).toBe(false);
    expect(commercialProfile.safeParse({ ...base, budget_cents: 1.4 }).success).toBe(false);
    expect(moneyInCents("0")).toBe(0);
    expect(moneyInCents("85,01")).toBe(8501);
    expect(moneyInCents(" ")).toBeNull();
    expect(moneyInCents("1.000,00")).toBeNaN();
  });

  it("lê registros antigos e exige respostas explícitas para novas submissões", () => {
    const form = initialProfile({ name: "Casa fictícia", category: "Café" });
    expect(commercialProfile.safeParse(form).success).toBe(true);
    expect(commercialProfile.safeParse({ ...form, name: " " }).success).toBe(false);
    expect(profileSubmission.safeParse({ mode: "manual", profile: form }).success).toBe(false);
    const draft = intakeDefaults(form);
    expect(draft).toMatchObject({ comerFora: "", dineIn: "", budgetChoice: "", goalChoice: "", profile: { promotional_preferences: null } });
    const saved = profileSubmission.parse({ mode: "manual", profile: explicitIntake(form) }).profile;
    expect(commercialResponses(saved)).toMatchObject({ goal: "NEEDS_HELP", difficulties: "NOT_IDENTIFIED", dineInTicket: "UNKNOWN", budget: "UNDEFINED", promotionalPreferences: "UNDEFINED" });
  });

  it("separa declaração, valores confirmados e snapshot sintético", () => {
    const context = normalizeContext({
      ...partnerPrefill(fixture), benefits: "Sobremesa cortesia", name: "Nome corrigido", id: owner, owner_id: owner,
      source: "SIMULATED_PARTNER", partner_id: fixture.id, imported_context: fixture,
      imported_at: timestamp, onboarding_completed_at: timestamp, updated_at: timestamp,
    });
    expect(context.source).toBe("SIMULATED_PARTNER");
    expect(context.imported?.name).toBe("Bistrô da Vila");
    expect(context.profile.name).toBe("Nome corrigido");
    expect(context.confirmedCatalogFields).not.toContain("name");
    expect(context.confirmedCatalogFields).toContain("delivery_ticket_cents");
    expect(context.gaps).toContain("Orçamento não informado.");
    expect(context.authorizedResources).toEqual({ budgetCents: null });
    expect(context.legacyBenefits).toBe("Sobremesa cortesia");
    expect(context.responses.promotionalPreferences).toBe("UNCONFIRMED");
    expect(context.gaps).toContain("Preferências promocionais aguardam confirmação.");
  });

  it("distingue saldo zero, tíquete não aplicável e nenhum benefício", () => {
    const input = explicitIntake({ ...partnerPrefill(fixture), dine_in: "NO" });
    input.restaurant.ticketChoice = "";
    input.resources.budgetChoice = "NONE";
    input.resources.promotional_preferences = { ...undefinedPreferences, status: "NONE" };
    const profile = profileSubmission.parse({ mode: "manual", profile: input }).profile;
    expect(profile.budget_cents).toBe(0);
    expect(profile.dine_in_ticket_cents).toBeNull();
    expect(commercialResponses(profile)).toMatchObject({ budget: "NONE", promotionalPreferences: "NONE", dineInTicket: "NOT_APPLICABLE" });
    expect(intakeDefaults(profile)).toMatchObject({ budgetChoice: "NONE", ticketChoice: "", profile: { promotional_preferences: { status: "NONE" } } });
  });

  it("exige valor ou alternativa explícita e só exige baixa demanda se escolhida como objetivo", () => {
    const input = explicitIntake(partnerPrefill(fixture));
    const parse = () => profileSubmission.safeParse({ mode: "manual", profile: input });
    input.restaurant.ticketChoice = "KNOWN";
    expect(parse().success).toBe(false);
    input.restaurant.ticketChoice = "UNKNOWN";
    input.objectives.goalChoice = "LOW_DEMAND";
    expect(parse().success).toBe(false);
    input.objectives.lowDemandChoice = "KNOWN";
    expect(parse().success).toBe(false);
    input.objectives.lowDemandChoice = "NOT_IDENTIFIED";
    input.resources.budgetChoice = "DEFINED";
    expect(parse().success).toBe(false);
    input.resources.budgetChoice = "UNDEFINED";
    const parsed = parse();
    expect(parsed.success && commercialResponses(parsed.data.profile).lowDemand).toBe("NOT_IDENTIFIED");
  });

  it("preserva valores declarados, separa benefícios de histórico e reabre seleção conhecida", () => {
    const input = explicitIntake(partnerPrefill(fixture));
    const profile = profileSubmission.parse({ mode: "manual", profile: {
      ...input,
      restaurant: { ...input.restaurant, ticketChoice: "KNOWN", dine_in_ticket_cents: 7500 },
      resources: { budgetChoice: "DEFINED", budget_cents: 12500, promotional_preferences: selectedPreferences, restrictions: "Apenas às terças" },
    } }).profile;
    expect(profile).toMatchObject({ delivery_ticket_cents: 8500, dine_in_ticket_cents: 7500, budget_cents: 12500 });
    expect(intakeDefaults(profile)).toMatchObject({ budgetChoice: "DEFINED", ticketChoice: "KNOWN", profile: { promotional_preferences: selectedPreferences } });
    const context = normalizeContext({ ...profile, benefits: "", id: owner, owner_id: owner, source: "MANUAL",
      partner_id: null, imported_context: null, imported_at: null, onboarding_completed_at: timestamp, updated_at: timestamp });
    expect(context.authorizedResources).toEqual({ budgetCents: 12500 });
    expect(context.profile.promotional_preferences).toEqual(selectedPreferences);
  });

  it("rejeita histórico com período ou contagens inconsistentes", () => {
    expect(deliveryHistory.safeParse(fixture.history).success).toBe(true);
    expect(deliveryHistory.safeParse({ ...fixture.history, orders: 6 }).success).toBe(false);
    expect(deliveryHistory.safeParse({ ...fixture.history, end: "2026-09-30" }).success).toBe(false);
  });
});

describe("preferências promocionais", () => {
  it.each([{ types: ["DISCOUNT"] }, { types: ["COURTESY", "DISCOUNT"] }])("aceita as modalidades $types", ({ types }) => {
    expect(promotionalPreferences.parse({ ...selectedPreferences, allowedBenefitTypes: types }).allowedBenefitTypes).toEqual(types);
  });

  it.each([
    { label: "seleção vazia", payload: { allowedBenefitTypes: [] } },
    { label: "modalidade desconhecida", payload: { allowedBenefitTypes: ["CASHBACK"] } },
    { label: "modalidade duplicada", payload: { allowedBenefitTypes: ["DISCOUNT", "DISCOUNT"] } },
    { label: "OTHER sem descrição", payload: { allowedBenefitTypes: ["OTHER"] } },
    { label: "OTHER com descrição em branco", payload: { allowedBenefitTypes: ["OTHER"], otherDescription: " \t\n " } },
    { label: "OTHER com espaços Unicode", payload: { allowedBenefitTypes: ["OTHER"], otherDescription: "\u00a0\ufeff" } },
    { label: "descrição sem OTHER", payload: { otherDescription: "Degustação" } },
    { label: "NONE com seleção", payload: { status: "NONE" } },
    { label: "UNDEFINED com seleção", payload: { status: "UNDEFINED" } },
    { label: "permissão de publicação adulterada", payload: { publishAuthorized: true } },
  ])("rejeita $label no contrato e na submissão", ({ payload }) => {
    const preferences = { ...selectedPreferences, ...payload };
    expect(promotionalPreferences.safeParse(preferences).success).toBe(false);
    const input = explicitIntake(partnerPrefill(fixture));
    expect(profileSubmission.safeParse({ mode: "manual", profile: {
      ...input, resources: { ...input.resources, promotional_preferences: preferences },
    } }).success).toBe(false);
  });

  it("distingue ausência, indefinição e confirmação pendente", () => {
    for (const status of ["NONE", "UNDEFINED"]) {
      const preferences = promotionalPreferences.parse({ ...undefinedPreferences, status });
      expect(commercialResponses(initialProfile({ promotional_preferences: preferences })).promotionalPreferences).toBe(status);
      expect(canSuggestBenefitTypes(preferences, ["DISCOUNT"])).toBe(false);
    }
    expect(commercialResponses(initialProfile()).promotionalPreferences).toBe("UNCONFIRMED");
    expect(canSuggestBenefitTypes(null, ["DISCOUNT"])).toBe(false);
  });

  it("exige todas as modalidades aplicáveis, sem usar OTHER como permissão genérica", () => {
    const preferences = promotionalPreferences.parse({ ...selectedPreferences, allowedBenefitTypes: ["RETENTION", "OTHER"], otherDescription: " Degustação " });
    expect(preferences.otherDescription).toBe("Degustação");
    expect(canSuggestBenefitTypes(preferences, [])).toBe(false);
    expect(canSuggestBenefitTypes(preferences, ["RETENTION"])).toBe(true);
    expect(canSuggestBenefitTypes(preferences, ["RETENTION", "DISCOUNT"])).toBe(false);
    expect(canSuggestBenefitTypes(preferences, ["OTHER", "DISCOUNT"])).toBe(false);
    expect(canSuggestBenefitTypes(promotionalPreferences.parse(selectedPreferences), ["COURTESY", "DISCOUNT"])).toBe(true);
  });

  it("lê perfil legado com preferências nulas e mantém a resposta anterior como histórica", () => {
    const row = restaurantRow.parse({ ...partnerPrefill(fixture), benefits: "Desconto de 10%", id: owner, owner_id: owner,
      source: "SIMULATED_PARTNER", partner_id: fixture.id, imported_context: fixture,
      imported_at: timestamp, onboarding_completed_at: timestamp, updated_at: timestamp });
    const context = normalizeContext(row);
    expect(context.imported).toEqual(fixture);
    expect(context.legacyBenefits).toBe("Desconto de 10%");
    expect(context.profile.promotional_preferences).toBeNull();
    expect(context.profile).not.toHaveProperty("benefits");
  });
});

describe("compatibilidade durante a aplicação da migration", () => {
  const legacyRow = {
    name: fixture.name, category: fixture.category, delivery_ticket_cents: 8500, dine_in_ticket_cents: null,
    comer_fora: "YES", dine_in: "YES", goal: "", difficulties: "", low_demand: "", notes: "",
    budget_cents: 0, benefits: "Cortesia antiga", restrictions: "", id: owner, owner_id: owner,
    source: "MANUAL", partner_id: null, imported_context: null, imported_at: null,
    onboarding_completed_at: timestamp, updated_at: timestamp,
  };

  function readClient(result: { data: unknown; error: { code: string } | null }) {
    const select = vi.fn().mockReturnThis();
    const eq = vi.fn().mockReturnThis();
    const maybeSingle = vi.fn().mockResolvedValue(result);
    const client = { from: () => ({ select, eq, maybeSingle }) } as unknown as ReturnType<typeof createSupabaseServerClient>;
    return { client, select, eq };
  }

  it.each([
    { label: "antes da migration", data: legacyRow },
    { label: "após a migration, antes da confirmação", data: { ...legacyRow, promotional_preferences: null } },
  ])("lê o perfil $label sem conceder permissões", async ({ data }) => {
    const { client, select, eq } = readClient({ data, error: null });
    const context = await getCommercialContext(client, owner);
    expect(select).toHaveBeenCalledWith("*");
    expect(eq).toHaveBeenCalledWith("owner_id", owner);
    expect(context).toMatchObject({ profile: { promotional_preferences: null }, legacyBenefits: "Cortesia antiga",
      responses: { promotionalPreferences: "UNCONFIRMED" } });
    expect(canSuggestBenefitTypes(context?.profile.promotional_preferences ?? null, ["COURTESY"])).toBe(false);
  });

  it("lê preferências confirmadas após a migration", async () => {
    const { client } = readClient({ data: { ...legacyRow, promotional_preferences: selectedPreferences }, error: null });
    const context = await getCommercialContext(client, owner);
    expect(context?.profile.promotional_preferences).toEqual(selectedPreferences);
    expect(context?.responses.promotionalPreferences).toBe("DEFINED");
  });

  it.each(["42501", "08006"])("propaga a falha de consulta %s sem retornar perfil legado", async (code) => {
    const { client } = readClient({ data: null, error: { code } });
    await expect(getCommercialContext(client, owner)).rejects.toThrow("Perfil comercial indisponível.");
  });

  it.each(["PGRST204", "42501", "08006"])("uma falha de gravação %s não gera gravação parcial", async (code) => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const insert = vi.fn().mockResolvedValue({ error: { code, message: "Detalhe privado de teste" }, status: 400 });
      const client = { from: () => ({ insert }) } as unknown as ReturnType<typeof createSupabaseServerClient>;
      const profile = explicitIntake(partnerPrefill(fixture));
      await expect(saveCommercialProfile(client, owner, { mode: "manual", profile })).resolves.toBe("unavailable");
      expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ promotional_preferences: undefinedPreferences }));
      expect(report).toHaveBeenCalledExactlyOnceWith("commercial.profile.write_failed", { operation: "insert", code, status: 400 });
    } finally {
      report.mockRestore();
    }
  });
});

describe("integração simulada e persistência", () => {
  it("lista só os três cenários da demonstração e não oferece os demais registros do banco", async () => {
    const records = ids.map((id) => ({ ...fixture, id }));
    const filtered = {
      order: vi.fn().mockResolvedValue({ data: records, error: null }),
      eq: vi.fn((_: string, id: string) => ({
        maybeSingle: async () => ({ data: records.find((record) => record.id === id) ?? null, error: null }),
      })),
    };
    const from = vi.fn().mockReturnValue({ select: () => ({ eq: () => filtered }) });
    const provider = new MockPartnerDataProvider({ from } as unknown as ReturnType<typeof createSupabaseServerClient>);

    expect((await provider.listPartners()).map(({ id }) => id)).toEqual(["raiz-natural", "sakura-kitchen", "bistro-da-vila"]);
    expect(await provider.getPartnerProfile(fixture.id)).toEqual(fixture);
    expect(await provider.getPartnerProfile("urban-burger")).toBeNull();
    expect(await provider.getPartnerProfile("inexistente")).toBeNull();
    expect(from).toHaveBeenCalledWith("demo_partner_restaurants");
  });

  it("relê o catálogo, envia só campos declarados e trata duplicatas sem sobrescrever", async () => {
    const insert = vi.fn().mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: "23505" } });
    const client = { from: () => ({ insert }) } as unknown as ReturnType<typeof createSupabaseServerClient>;
    const partners = { listPartners: vi.fn(), getPartnerProfile: vi.fn().mockResolvedValue(fixture) };
    const input = { mode: "partner", partnerId: fixture.id, scenarioVersion: 1, confirmed: true, profile: explicitIntake(partnerPrefill(fixture)) };

    expect(await saveCommercialProfile(client, owner, input, partners)).toBe("saved");
    expect(partners.getPartnerProfile).toHaveBeenCalledWith(fixture.id);
    expect(insert).toHaveBeenCalledWith({ ...profileSubmission.parse(input).profile, partner_id: fixture.id });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ name: fixture.name, delivery_ticket_cents: 8500, budget_cents: null, promotional_preferences: undefinedPreferences }));
    expect(insert.mock.calls[0][0]).not.toHaveProperty("benefits");
    expect(insert.mock.calls[0][0]).not.toHaveProperty("imported_context");
    expect(await saveCommercialProfile(client, owner, input, partners)).toBe("conflict");
    expect(await saveCommercialProfile(client, owner, { ...input, scenarioVersion: 2 }, partners)).toBe("partner_changed");
    expect(insert).toHaveBeenCalledTimes(2);
  });

  it("rejeita indicadores e proprietário enviados pelo cliente", async () => {
    const from = vi.fn();
    const client = { from } as unknown as ReturnType<typeof createSupabaseServerClient>;
    const profile = explicitIntake(partnerPrefill(fixture));
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile, owner_id: owner })).toBe("invalid");
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile: { ...profile, imported_context: fixture } })).toBe("invalid");
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile: { ...profile, resources: { ...profile.resources, benefits: "Desconto autorizado" } } })).toBe("invalid");
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile: { ...profile, resources: { ...profile.resources, promotional_preferences: null } } })).toBe("invalid");
    expect(from).not.toHaveBeenCalled();
  });

  it("edita o próprio perfil apenas para a versão de atualização exibida", async () => {
    const query = {
      eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValueOnce({ data: { id: owner }, error: null }).mockResolvedValueOnce({ data: null, error: null }),
    };
    const update = vi.fn<(profile: CommercialProfile) => typeof query>().mockReturnValue(query);
    const client = { from: () => ({ update }) } as unknown as ReturnType<typeof createSupabaseServerClient>;
    const input = { mode: "edit", profile: explicitIntake(partnerPrefill(fixture)), updatedAt: timestamp };
    input.profile.resources.promotional_preferences = selectedPreferences;
    expect(await saveCommercialProfile(client, owner, input)).toBe("saved");
    expect(query.eq).toHaveBeenCalledWith("owner_id", owner);
    expect(query.eq).toHaveBeenCalledWith("updated_at", timestamp);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ promotional_preferences: selectedPreferences }));
    expect(update.mock.calls[0][0]).not.toHaveProperty("benefits");
    expect(update.mock.calls[0][0]).not.toHaveProperty("imported_context");
    expect(await saveCommercialProfile(client, owner, input)).toBe("conflict");
  });
});
