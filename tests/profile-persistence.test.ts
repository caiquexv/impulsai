import { createClient, type User } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { submitProfile } from "@/app/actions";
import { intakeDefaults, partnerPrefill, type CommercialContext, type PartnerProfile } from "@/lib/commercial/contracts";
import { getCommercialContext, saveCommercialProfile } from "@/lib/commercial/restaurants";
import { getRequestSession } from "@/lib/supabase/session";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/session", () => ({ getRequestSession: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

const owner = "a1b2c3d4-0000-4000-9000-000000000001";
const partner: PartnerProfile = {
  id: "bistro-da-vila", name: "Bistrô da Vila", category: "Italiana", comer_fora: "UNKNOWN", dine_in: "UNKNOWN",
  delivery_partner: true, delivery_ticket_cents: 0, summary: "Parceiro fictício", gaps: [], scenario_version: 1, synthetic: true,
  history: { start: "2026-10-01", end: "2026-10-31", orders: 7 },
};
const preferences = {
  status: "DEFINED", allowedBenefitTypes: ["COURTESY", "OTHER"],
  additionalDetails: "Só no almoço.", otherDescription: "Degustação de entrada.",
};
const input = () => ({
  restaurant: {
    name: partner.name, category: partner.category, comer_fora: "UNKNOWN", dine_in: "UNKNOWN",
    ticketChoice: "UNKNOWN", delivery_ticket_cents: 0 as number | null, dine_in_ticket_cents: null as number | null,
  },
  objectives: {
    goalChoice: "LOW_DEMAND", goal: "", difficultiesChoice: "NOT_IDENTIFIED", difficulties: "",
    lowDemandChoice: "NOT_IDENTIFIED", low_demand: "", notes: "Contexto adicional.",
  },
  resources: {
    budgetChoice: "UNDEFINED", budget_cents: null as number | null, restrictions: "Sem oferta à noite.",
    promotional_preferences: { ...preferences, allowedBenefitTypes: [...preferences.allowedBenefitTypes] } as {
      status: string; allowedBenefitTypes: string[]; additionalDetails: string | null; otherDescription: string | null;
    },
  },
});

const undefinedPreferences = { status: "UNDEFINED", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null };

function caseT0307() {
  const profile = input();
  Object.assign(profile.restaurant, { dine_in: "YES", delivery_ticket_cents: null });
  Object.assign(profile.objectives, { goalChoice: "NEEDS_HELP", lowDemandChoice: "" });
  profile.resources.promotional_preferences = undefinedPreferences;
  return profile;
}

function simulatedDataApi(schema = { monetaryColumns: true }) {
  let row: Record<string, unknown> | undefined;
  let revision = 0;
  const timestamp = () => `2026-11-25T12:00:${String(revision++).padStart(2, "0")}+00:00`;
  const fetch: typeof globalThis.fetch = async (request, init) => {
    const url = new URL(String(request));
    if (url.pathname.endsWith("/demo_partner_restaurants")) return Response.json([partner]);
    if (!url.pathname.endsWith("/restaurants")) throw new Error("Requisição inesperada");
    if (!schema.monetaryColumns && (init?.method === "POST" || init?.method === "PATCH")) {
      const values = JSON.parse(String(init.body));
      if ("dine_in_ticket_unknown_declared" in values || "budget_undefined_declared" in values) {
        return Response.json({ code: "PGRST204", message: "Coluna ausente", details: "Detalhe privado de teste", hint: null }, { status: 400 });
      }
    }
    if (init?.method === "POST") {
      const values = JSON.parse(String(init.body));
      const imported = values.partner_id === partner.id;
      const date = timestamp();
      row = { ...values, owner_id: owner, id: owner, benefits: "", source: imported ? "SIMULATED_PARTNER" : "MANUAL",
        imported_context: imported ? partner : null, imported_at: imported ? date : null, onboarding_completed_at: date, updated_at: date };
      return new Response(null, { status: 201 });
    }
    if (url.searchParams.get("owner_id") !== `eq.${owner}`) throw new Error("Filtro de proprietário ausente");
    if (init?.method === "PATCH") {
      if (url.searchParams.get("updated_at") !== `eq.${row?.updated_at}`) return Response.json([]);
      row = { ...row, ...JSON.parse(String(init.body)), updated_at: timestamp() };
      return Response.json([{ id: owner }]);
    }
    return Response.json(row ? [row] : []);
  };
  const client = createClient("https://supabase.test", "sb_publishable_fixture", {
    global: { fetch }, auth: { autoRefreshToken: false, persistSession: false },
  });
  return {
    client,
    async read() {
      const context = await getCommercialContext(client, owner);
      if (!context) throw new Error("Perfil não encontrado após a gravação");
      return context;
    },
    forgetDeclarations() {
      delete row?.budget_undefined_declared;
      delete row?.dine_in_ticket_unknown_declared;
    },
  };
}

function reopen(context: CommercialContext) {
  const draft = intakeDefaults(context.profile, true);
  const { profile } = draft;
  return {
    restaurant: {
      name: profile.name, category: profile.category, comer_fora: draft.comerFora, dine_in: draft.dineIn,
      ticketChoice: draft.ticketChoice, delivery_ticket_cents: profile.delivery_ticket_cents, dine_in_ticket_cents: profile.dine_in_ticket_cents,
    },
    objectives: {
      goalChoice: draft.goalChoice, goal: profile.goal, difficultiesChoice: draft.difficultiesChoice, difficulties: profile.difficulties,
      lowDemandChoice: draft.lowDemandChoice, low_demand: profile.low_demand, notes: profile.notes,
    },
    resources: { budgetChoice: draft.budgetChoice, budget_cents: profile.budget_cents, restrictions: profile.restrictions,
      promotional_preferences: profile.promotional_preferences },
  };
}

describe("T03.07 — perfil com respostas desconhecidas e indefinidas", () => {
  it.each(["YES", "UNKNOWN"])("salva pela Server Action e reedita com atendimento %s", async (dineIn) => {
    const { client, read } = simulatedDataApi();
    vi.mocked(getRequestSession).mockResolvedValue({ client, user: { id: owner } as User, signOutCurrentSession: vi.fn() });
    const profile = caseT0307();
    profile.restaurant.dine_in = dineIn;
    expect(await submitProfile({ mode: "manual", profile })).toBe("saved");

    const first = await read();
    expect(first.responses).toMatchObject({ goal: "NEEDS_HELP", difficulties: "NOT_IDENTIFIED", dineInTicket: "UNKNOWN",
      budget: "UNDEFINED", promotionalPreferences: "UNDEFINED" });
    expect(first.profile).toMatchObject({ budget_cents: null, budget_undefined_declared: true,
      dine_in_ticket_cents: null, dine_in_ticket_unknown_declared: true });
    expect(first.authorizedResources.budgetCents).toBeNull();
    expect(reopen(first)).toEqual(profile);

    const edit = reopen(first);
    edit.resources.restrictions = "Somente no almoço.";
    expect(await submitProfile({ mode: "edit", updatedAt: first.updatedAt, profile: edit })).toBe("saved");
    expect(reopen(await read())).toEqual(edit);
  });

  it.each([true, false])("reproduz a falha sem a migration com marcadores %s", async (unknownAnswers) => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const { client } = simulatedDataApi({ monetaryColumns: false });
    const profile = caseT0307();
    if (!unknownAnswers) {
      Object.assign(profile.restaurant, { dine_in: "NO", ticketChoice: "" });
      profile.resources.budgetChoice = "NONE";
    }
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile })).toBe("unavailable");
    expect(await getCommercialContext(client, owner)).toBeNull();
    expect(report).toHaveBeenCalledExactlyOnceWith("commercial.profile.write_failed", { operation: "insert", code: "PGRST204", status: 400 });
  });

  it("uma edição sem a migration retorna erro e preserva o perfil legado", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => {});
    const schema = { monetaryColumns: true };
    const { client, read, forgetDeclarations } = simulatedDataApi(schema);
    const profile = caseT0307();
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile })).toBe("saved");
    forgetDeclarations();
    schema.monetaryColumns = false;
    const legacy = await read();
    expect(legacy.responses).toMatchObject({ dineInTicket: "UNANSWERED", budget: "UNANSWERED" });

    profile.resources.restrictions = "Alteração que deve ser rejeitada.";
    vi.mocked(getRequestSession).mockResolvedValue({ client, user: { id: owner } as User, signOutCurrentSession: vi.fn() });
    expect(await submitProfile({ mode: "edit", updatedAt: legacy.updatedAt, profile })).toBe("unavailable");
    expect(await read()).toEqual(legacy);
    expect(report).toHaveBeenCalledExactlyOnceWith("commercial.profile.write_failed", { operation: "update", code: "PGRST204", status: 400 });
  });
});

describe("salvar, reabrir e editar o perfil comercial", () => {
  it.each(["manual", "partner"] as const)("preserva respostas e detalhes declarados na jornada %s", async (mode) => {
    const { client, read } = simulatedDataApi();
    const profile = input();
    const journey = mode === "partner" ? { mode, partnerId: partner.id, scenarioVersion: 1, confirmed: true } : { mode };
    expect(await saveCommercialProfile(client, owner, { ...journey, profile })).toBe("saved");

    const first = await read();
    expect(first.responses).toMatchObject({ dineInTicket: "UNKNOWN", budget: "UNDEFINED", lowDemand: "NOT_IDENTIFIED" });
    expect(reopen(first)).toEqual(profile);
    expect(first.imported).toEqual(mode === "partner" ? partner : null);

    const edit = reopen(first);
    edit.restaurant.name = "Restaurante com novo nome";
    expect(await saveCommercialProfile(client, owner, { mode: "edit", updatedAt: first.updatedAt, profile: edit })).toBe("saved");
    const second = await read();
    expect(reopen(second)).toEqual(edit);
    expect(second.imported).toEqual(first.imported);
    expect(second.authorizedResources.budgetCents).toBeNull();
  });

  it("distingue lacunas legadas de declarações novas sem apagar as demais escolhas", async () => {
    const { client, read, forgetDeclarations } = simulatedDataApi();
    expect(intakeDefaults(partnerPrefill(partner))).toMatchObject({ comerFora: "", dineIn: "", ticketChoice: "", budgetChoice: "" });
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile: input() })).toBe("saved");
    forgetDeclarations();
    const legacy = await read();
    expect(legacy.responses).toMatchObject({ dineInTicket: "UNANSWERED", budget: "UNANSWERED" });
    expect(reopen(legacy).restaurant).toMatchObject({ comer_fora: "UNKNOWN", dine_in: "UNKNOWN", ticketChoice: "" });
    const edit = reopen(legacy);
    expect(edit.resources.budgetChoice).toBe("");
    edit.restaurant.ticketChoice = "UNKNOWN";
    edit.resources.budgetChoice = "UNDEFINED";
    expect(await saveCommercialProfile(client, owner, { mode: "edit", updatedAt: legacy.updatedAt, profile: edit })).toBe("saved");
    expect(reopen(await read())).toEqual(input());
  });

  it("normaliza mudanças condicionais e reabre o estado persistido a cada edição", async () => {
    const { client, read } = simulatedDataApi();
    const profile = input();
    Object.assign(profile.restaurant, { comer_fora: "YES", dine_in: "YES", ticketChoice: "KNOWN", dine_in_ticket_cents: 0 });
    Object.assign(profile.objectives, { difficultiesChoice: "KNOWN", difficulties: "Baixa recorrência.", lowDemandChoice: "KNOWN", low_demand: "Terças à tarde." });
    Object.assign(profile.resources, { budgetChoice: "DEFINED", budget_cents: 15000 });
    expect(await saveCommercialProfile(client, owner, { mode: "manual", profile })).toBe("saved");
    const known = await read();
    expect(reopen(known)).toEqual(profile);

    const edit = reopen(known);
    edit.restaurant.ticketChoice = "UNKNOWN";
    edit.resources.budgetChoice = "UNDEFINED";
    edit.resources.promotional_preferences = { status: "NONE", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null };
    expect(await saveCommercialProfile(client, owner, { mode: "edit", updatedAt: known.updatedAt, profile: edit })).toBe("saved");
    const unresolved = await read();
    expect(unresolved.profile).toMatchObject({ dine_in_ticket_cents: null, budget_cents: null });
    expect(reopen(unresolved)).toMatchObject({
      restaurant: { ticketChoice: "UNKNOWN" }, resources: { budgetChoice: "UNDEFINED", promotional_preferences: edit.resources.promotional_preferences },
    });

    const next = reopen(unresolved);
    next.restaurant.dine_in = "NO";
    next.resources.budgetChoice = "NONE";
    next.resources.promotional_preferences = { status: "UNDEFINED", allowedBenefitTypes: [], additionalDetails: null, otherDescription: null };
    Object.assign(next.objectives, { goalChoice: "DEFINED", goal: "Melhorar a recorrência.", lowDemandChoice: "", low_demand: "" });
    expect(await saveCommercialProfile(client, owner, { mode: "edit", updatedAt: unresolved.updatedAt, profile: next })).toBe("saved");
    const changed = await read();
    expect(changed.responses).toMatchObject({ dineInTicket: "NOT_APPLICABLE", budget: "NONE", lowDemand: "UNANSWERED", promotionalPreferences: "UNDEFINED" });
    expect(changed.profile).toMatchObject({ dine_in_ticket_cents: null, dine_in_ticket_unknown_declared: false,
      budget_cents: 0, budget_undefined_declared: false, low_demand: "", restrictions: profile.resources.restrictions });
    const resumed = reopen(changed);
    resumed.restaurant.dine_in = "YES";
    expect(resumed.restaurant.ticketChoice).toBe("");
    expect(await saveCommercialProfile(client, owner, { mode: "edit", updatedAt: changed.updatedAt, profile: resumed })).toBe("invalid");
    resumed.restaurant.ticketChoice = "UNKNOWN";
    expect(await saveCommercialProfile(client, owner, { mode: "edit", updatedAt: changed.updatedAt, profile: resumed })).toBe("saved");
    expect(reopen(await read())).toEqual(resumed);
  });
});
