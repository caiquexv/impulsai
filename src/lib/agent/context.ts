import "server-only";

import type { CommercialContext } from "@/lib/commercial/contracts";
import { commercialRules, strategies } from "./guidelines";

function commercialText(value: string) {
  return value.replace(/\b(?:sb_(?:secret|publishable)_[\w-]+|AIza[\w-]{35}|eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+|(?:bearer|cookie|api[_ -]?key)\s*[:=]?\s*[^\s,;]+)\b/gi, "[omitido]");
}

export function projectAgentContext(context: CommercialContext, referenceAt: string) {
  const { profile, responses, imported } = context;
  const historical = imported?.history;
  const preferences = profile.promotional_preferences;
  const projectedPreferences = preferences?.status === "DEFINED" ? {
    ...preferences,
    additionalDetails: preferences.additionalDetails ? commercialText(preferences.additionalDetails) : null,
    otherDescription: preferences.otherDescription ? commercialText(preferences.otherDescription) : null,
  } : preferences;
  return {
    referenceAt,
    source: context.source,
    profile: {
      name: commercialText(profile.name), category: commercialText(profile.category), comer_fora: profile.comer_fora, dine_in: profile.dine_in,
      goal: responses.goal === "DEFINED" ? commercialText(profile.goal) : null,
      difficulties: responses.difficulties === "KNOWN" ? commercialText(profile.difficulties) : null,
      low_demand: responses.lowDemand === "KNOWN" ? commercialText(profile.low_demand) : null,
      notes: profile.notes ? commercialText(profile.notes) : null, restrictions: profile.restrictions ? commercialText(profile.restrictions) : null,
      delivery_ticket_cents: profile.delivery_ticket_cents, dine_in_ticket_cents: profile.dine_in_ticket_cents,
      promotional_preferences: projectedPreferences,
    },
    responses,
    authorizedResources: { budgetCents: context.authorizedResources.budgetCents },
    history: historical ? {
      channel: "DELIVERY" as const, origin: "SYNTHETIC" as const,
      start: historical.start, end: historical.end, orders: historical.orders,
      weekday_orders: historical.weekday_orders, repeat_rate_bps: historical.repeat_rate_bps,
      rating_tenths: historical.rating_tenths, lunch_orders: historical.lunch_orders,
    } : null,
    confirmedCatalogFields: context.confirmedCatalogFields,
    gaps: context.gaps,
  };
}

export type AgentInput = ReturnType<typeof projectAgentContext>;

export function evidenceReferences(input: AgentInput) {
  const references = new Map<string, { kind: "DECLARED" | "SYNTHETIC_DELIVERY" | "PLAYBOOK"; statement: string }>();
  for (const [key, value] of Object.entries(input.profile)) {
    if (value !== null) references.set(`profile.${key}`, { kind: "DECLARED", statement: (typeof value === "string" ? value : JSON.stringify(value)).slice(0, 500) });
  }
  for (const [key, value] of Object.entries(input.responses)) {
    references.set(`responses.${key}`, { kind: "DECLARED", statement: value });
  }
  if (input.authorizedResources.budgetCents !== null) {
    references.set("authorizedResources.budgetCents", { kind: "DECLARED", statement: `${input.authorizedResources.budgetCents} centavos` });
  }
  if (input.history) {
    const { channel, origin, start, end, ...metrics } = input.history;
    for (const [key, value] of Object.entries(metrics)) {
      if (value === undefined) continue;
      const unit = key === "repeat_rate_bps" ? " pontos-base" : key === "rating_tenths" ? " décimos" : " pedidos";
      references.set(`history.${key}`, { kind: "SYNTHETIC_DELIVERY", statement: `${JSON.stringify(value)}${unit} · ${channel} ${origin} · ${start} a ${end}` });
    }
  }
  for (const [key, statement] of Object.entries({ ...strategies, ...commercialRules })) {
    references.set(key, { kind: "PLAYBOOK", statement });
  }
  return references;
}
