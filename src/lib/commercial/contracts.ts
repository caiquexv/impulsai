import { z } from "zod";
import { promotionalPreferences } from "./promotional-preferences";

export const knownStatus = z.enum(["YES", "NO", "UNKNOWN"]);
const cents = z.number().int().min(0).max(2_147_483_647);
const required = (max: number) => z.string().trim().min(2, "Informe pelo menos dois caracteres.").max(max);
const optional = (max: number) => z.string().trim().max(max);
export const requiredProfileText = { name: 100, category: 80 } as const;

export const commercialProfile = z.strictObject({
  name: required(requiredProfileText.name),
  category: required(requiredProfileText.category),
  delivery_ticket_cents: cents.nullable(),
  dine_in_ticket_cents: cents.nullable(),
  dine_in_ticket_unknown_declared: z.boolean().default(false),
  comer_fora: knownStatus,
  dine_in: knownStatus,
  goal: optional(240),
  difficulties: optional(800),
  low_demand: optional(240),
  notes: optional(800),
  budget_cents: cents.nullable(),
  budget_undefined_declared: z.boolean().default(false),
  promotional_preferences: promotionalPreferences.nullable(),
  restrictions: optional(500),
});
export type CommercialProfile = z.infer<typeof commercialProfile>;

export const partnerId = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const count = z.number().int().nonnegative();

export const deliveryHistory = z.strictObject({
  start: z.iso.date(),
  end: z.iso.date(),
  orders: count,
  weekday_orders: z.array(count).length(7).optional(),
  repeat_rate_bps: z.number().int().min(0).max(10_000).optional(),
  rating_tenths: z.number().int().min(10).max(50).optional(),
  lunch_orders: count.optional(),
}).refine(({ start, end, orders, weekday_orders, lunch_orders }) =>
  start <= end
  && (!weekday_orders || weekday_orders.reduce((total, day) => total + day, 0) === orders)
  && (lunch_orders === undefined || lunch_orders <= orders),
"Período ou contagem de pedidos inconsistente.");

export const partnerProfile = commercialProfile.pick({
  name: true, category: true, comer_fora: true, dine_in: true, delivery_ticket_cents: true,
}).extend({
  id: partnerId,
  delivery_partner: z.boolean(),
  summary: z.string(),
  gaps: z.array(z.string()),
  history: deliveryHistory.nullable(),
  scenario_version: z.number().int().positive(),
  synthetic: z.literal(true),
});
export type PartnerProfile = z.infer<typeof partnerProfile>;

export const restaurantRow = commercialProfile.extend({
  benefits: z.string(),
  promotional_preferences: commercialProfile.shape.promotional_preferences.default(null),
  id: z.uuid(),
  owner_id: z.uuid(),
  source: z.enum(["MANUAL", "SIMULATED_PARTNER"]),
  partner_id: partnerId.nullable(),
  imported_context: partnerProfile.nullable(),
  imported_at: z.iso.datetime({ offset: true }).nullable(),
  onboarding_completed_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
});

// Estados textuais reservados permitem distinguir respostas sem alterar as colunas aplicadas.
const answers = {
  goalHelp: "Preciso de ajuda para definir o objetivo.",
  goalLowDemand: "Aumentar a demanda em períodos de baixo movimento.",
  difficultiesUnknown: "Ainda não identifiquei as dificuldades.",
  lowDemandUnknown: "Ainda não identifiquei os períodos de baixa demanda.",
} as const;

export const restaurantIntake = commercialProfile.pick({
  name: true, category: true, delivery_ticket_cents: true, dine_in_ticket_cents: true,
  comer_fora: true, dine_in: true,
}).extend({
  ticketChoice: z.enum(["", "KNOWN", "UNKNOWN"]),
}).superRefine((value, ctx) => {
  if (value.dine_in !== "NO" && !value.ticketChoice) {
    ctx.addIssue({ code: "custom", path: ["ticketChoice"], message: "Informe se você conhece o tíquete médio do salão." });
  }
  if (value.dine_in !== "NO" && value.ticketChoice === "KNOWN" && value.dine_in_ticket_cents === null) {
    ctx.addIssue({ code: "custom", path: ["dine_in_ticket_cents"], message: "Informe o valor do tíquete médio do salão." });
  }
});

export const objectivesIntake = commercialProfile.pick({
  goal: true, difficulties: true, low_demand: true, notes: true,
}).extend({
  goalChoice: z.enum(["DEFINED", "LOW_DEMAND", "NEEDS_HELP"]),
  difficultiesChoice: z.enum(["KNOWN", "NOT_IDENTIFIED"]),
  lowDemandChoice: z.enum(["", "KNOWN", "NOT_IDENTIFIED"]),
}).superRefine((value, ctx) => {
  if (value.goalChoice === "DEFINED" && (!value.goal || value.goal === answers.goalLowDemand || value.goal === answers.goalHelp)) {
    ctx.addIssue({ code: "custom", path: ["goal"], message: "Descreva seu objetivo ou escolha a alternativa correspondente." });
  }
  if (value.difficultiesChoice === "KNOWN" && (!value.difficulties || value.difficulties === answers.difficultiesUnknown)) {
    ctx.addIssue({ code: "custom", path: ["difficulties"], message: "Descreva as principais dificuldades." });
  }
  if (value.goalChoice !== "LOW_DEMAND") return;
  if (!value.lowDemandChoice) {
    ctx.addIssue({ code: "custom", path: ["lowDemandChoice"], message: "Informe se você identificou períodos de baixa demanda." });
  } else if (value.lowDemandChoice === "KNOWN" && (!value.low_demand || value.low_demand === answers.lowDemandUnknown)) {
    ctx.addIssue({ code: "custom", path: ["low_demand"], message: "Descreva o período de baixa demanda." });
  }
});

export const resourcesIntake = commercialProfile.pick({
  budget_cents: true, restrictions: true,
}).extend({
  budgetChoice: z.enum(["DEFINED", "NONE", "UNDEFINED"]),
  promotional_preferences: promotionalPreferences,
}).superRefine((value, ctx) => {
  if (value.budgetChoice === "DEFINED" && !value.budget_cents) {
    ctx.addIssue({ code: "custom", path: ["budget_cents"], message: "Informe um orçamento acima de zero ou escolha que não possui orçamento." });
  }
});

const submittedProfile = z.strictObject({
  restaurant: restaurantIntake,
  objectives: objectivesIntake,
  resources: resourcesIntake,
}).transform(({ restaurant, objectives, resources }) => {
  const { ticketChoice, ...place } = restaurant;
  return {
    ...place,
    dine_in_ticket_cents: place.dine_in !== "NO" && ticketChoice === "KNOWN" ? place.dine_in_ticket_cents : null,
    dine_in_ticket_unknown_declared: place.dine_in !== "NO" && ticketChoice === "UNKNOWN",
    goal: objectives.goalChoice === "NEEDS_HELP" ? answers.goalHelp
      : objectives.goalChoice === "LOW_DEMAND" ? answers.goalLowDemand : objectives.goal,
    difficulties: objectives.difficultiesChoice === "NOT_IDENTIFIED" ? answers.difficultiesUnknown : objectives.difficulties,
    low_demand: objectives.goalChoice === "LOW_DEMAND" && objectives.lowDemandChoice === "NOT_IDENTIFIED"
      ? answers.lowDemandUnknown : objectives.low_demand === answers.lowDemandUnknown ? "" : objectives.low_demand,
    notes: objectives.notes,
    budget_cents: resources.budgetChoice === "DEFINED" ? resources.budget_cents : resources.budgetChoice === "NONE" ? 0 : null,
    budget_undefined_declared: resources.budgetChoice === "UNDEFINED",
    promotional_preferences: resources.promotional_preferences,
    restrictions: resources.restrictions,
  } satisfies CommercialProfile;
});

export const profileSubmission = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("manual"), profile: submittedProfile }),
  z.strictObject({ mode: z.literal("partner"), profile: submittedProfile, partnerId, scenarioVersion: z.number().int().positive(), confirmed: z.literal(true) }),
  z.strictObject({ mode: z.literal("edit"), profile: submittedProfile, updatedAt: z.iso.datetime({ offset: true }) }),
]);
export type ProfileSubmission = z.infer<typeof profileSubmission>;

export function initialProfile(known: Partial<CommercialProfile> = {}): CommercialProfile {
  return {
    name: "", category: "", delivery_ticket_cents: null, dine_in_ticket_cents: null,
    dine_in_ticket_unknown_declared: false,
    comer_fora: "UNKNOWN", dine_in: "UNKNOWN",
    goal: "", difficulties: "", low_demand: "", notes: "", budget_cents: null,
    budget_undefined_declared: false,
    promotional_preferences: null, restrictions: "", ...known,
  };
}

export function partnerPrefill({ name, category, delivery_ticket_cents, comer_fora, dine_in }: PartnerProfile) {
  return initialProfile({ name, category, delivery_ticket_cents, comer_fora, dine_in });
}

export function commercialResponses(profile: CommercialProfile) {
  return {
    goal: profile.goal === answers.goalHelp ? "NEEDS_HELP"
      : profile.goal === answers.goalLowDemand ? "LOW_DEMAND" : profile.goal ? "DEFINED" : "UNANSWERED",
    difficulties: profile.difficulties === answers.difficultiesUnknown ? "NOT_IDENTIFIED" : profile.difficulties ? "KNOWN" : "UNANSWERED",
    lowDemand: profile.low_demand === answers.lowDemandUnknown
      ? profile.goal === answers.goalLowDemand ? "NOT_IDENTIFIED" : "UNANSWERED"
      : profile.low_demand ? "KNOWN" : "UNANSWERED",
    dineInTicket: profile.dine_in === "NO" ? "NOT_APPLICABLE" : profile.dine_in_ticket_cents !== null ? "KNOWN"
      : profile.dine_in_ticket_unknown_declared ? "UNKNOWN" : "UNANSWERED",
    budget: profile.budget_cents === 0 ? "NONE" : profile.budget_cents !== null ? "DEFINED"
      : profile.budget_undefined_declared ? "UNDEFINED" : "UNANSWERED",
    promotionalPreferences: profile.promotional_preferences?.status ?? "UNCONFIRMED",
  } as const;
}

export function intakeDefaults(profile: CommercialProfile, editing = false) {
  const response = commercialResponses(profile);
  return {
    profile: {
      ...profile,
      goal: response.goal === "DEFINED" ? profile.goal : "",
      difficulties: response.difficulties === "KNOWN" ? profile.difficulties : "",
      low_demand: response.lowDemand === "KNOWN" ? profile.low_demand : "",
    },
    comerFora: !editing && profile.comer_fora === "UNKNOWN" ? "" : profile.comer_fora,
    dineIn: !editing && profile.dine_in === "UNKNOWN" ? "" : profile.dine_in,
    ticketChoice: response.dineInTicket === "KNOWN" || response.dineInTicket === "UNKNOWN" ? response.dineInTicket : "",
    goalChoice: response.goal === "UNANSWERED" ? "" : response.goal,
    difficultiesChoice: response.difficulties === "UNANSWERED" ? "" : response.difficulties,
    lowDemandChoice: response.goal === "LOW_DEMAND" && response.lowDemand !== "UNANSWERED" ? response.lowDemand : "",
    budgetChoice: response.budget === "UNANSWERED" ? "" : response.budget,
  };
}

export function normalizeContext(row: z.infer<typeof restaurantRow>) {
  const { id, owner_id, source, partner_id, imported_at, imported_context, onboarding_completed_at, updated_at, benefits, ...profile } = row;
  const responses = commercialResponses(profile);
  const catalogFields = ["name", "category", "delivery_ticket_cents", "comer_fora", "dine_in"] as const;
  return {
    id, ownerId: owner_id, source, partnerId: partner_id, importedAt: imported_at,
    onboardingCompletedAt: onboarding_completed_at, updatedAt: updated_at,
    profile: {
      ...profile,
      dine_in_ticket_cents: responses.dineInTicket === "NOT_APPLICABLE" ? null : profile.dine_in_ticket_cents,
      low_demand: responses.lowDemand === "UNANSWERED" ? "" : profile.low_demand,
    },
    responses,
    legacyBenefits: benefits.trim() || null,
    authorizedResources: {
      budgetCents: responses.budget === "DEFINED" || responses.budget === "NONE" ? profile.budget_cents : null,
    },
    imported: imported_context,
    confirmedCatalogFields: imported_context
      ? catalogFields.filter((field) => imported_context[field] !== null
          && imported_context[field] !== "UNKNOWN" && profile[field] === imported_context[field])
      : [],
    gaps: [
      ...(responses.goal === "UNANSWERED" ? ["Objetivo comercial não informado."] : []),
      ...(responses.goal === "NEEDS_HELP" ? ["O proprietário precisa de ajuda para definir o objetivo."] : []),
      ...(responses.difficulties !== "KNOWN" ? ["Dificuldades comerciais ainda não identificadas."] : []),
      ...(responses.goal === "LOW_DEMAND" && responses.lowDemand !== "KNOWN" ? ["Períodos de baixa demanda ainda não identificados."] : []),
      ...(responses.dineInTicket === "UNKNOWN" ? ["Tíquete médio do salão desconhecido."] : []),
      ...(responses.dineInTicket === "UNANSWERED" ? ["Tíquete médio do salão não informado."] : []),
      ...(responses.promotionalPreferences === "UNCONFIRMED" ? ["Preferências promocionais aguardam confirmação."] : []),
      ...(responses.promotionalPreferences === "UNDEFINED" ? ["Preferências promocionais ainda não definidas."] : []),
      ...(responses.budget === "UNDEFINED" ? ["Orçamento ainda não definido."] : []),
      ...(responses.budget === "UNANSWERED" ? ["Orçamento não informado."] : []),
      ...(profile.delivery_ticket_cents === null ? ["Tíquete de delivery não informado."] : []),
      ...(profile.dine_in === "UNKNOWN" ? ["Situação da operação presencial não informada."] : []),
      ...(profile.comer_fora === "UNKNOWN" ? ["Participação no Comer Fora não informada."] : []),
    ],
  };
}

export type CommercialContext = ReturnType<typeof normalizeContext>;

export function moneyInCents(value: string) {
  const clean = value.trim();
  if (!clean) return null;
  if (!/^\d{1,8}(?:[,.]\d{1,2})?$/.test(clean)) return Number.NaN;
  const [whole, fraction = ""] = clean.split(/[,.]/);
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
