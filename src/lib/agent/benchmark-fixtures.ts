import "server-only";

import { readFile } from "node:fs/promises";
import { initialProfile, normalizeContext, partnerProfile } from "@/lib/commercial/contracts";

// Reusa exclusivamente o catálogo SQL local. O padrão falha fechado se a seed mudar de formato.
export async function benchmarkFixtures(seedPath: string) {
  const sql = await readFile(seedPath, "utf8");
  const rows = [...sql.matchAll(/\('([^']+)', '([^']+)', '([^']+)', true, '(YES|NO|UNKNOWN)', '(YES|NO|UNKNOWN)', (\d+|null),\s*'([^']+)',\s*array\[([^\]]*)\],\s*(?:'([^']+)'|(null)), 1\)/g)];
  if (rows.length !== 6) throw new Error("SYNTHETIC_FIXTURES_CHANGED");
  return rows.map((row, index) => {
    const partner = partnerProfile.parse({
      id: row[1], name: row[2], category: row[3], delivery_partner: true,
      comer_fora: row[4], dine_in: row[5], delivery_ticket_cents: row[6] === "null" ? null : Number(row[6]),
      summary: row[7], gaps: [...row[8].matchAll(/'([^']+)'/g)].map((match) => match[1]),
      history: row[9] ? JSON.parse(row[9]) : null, scenario_version: 1, synthetic: true,
    });
    const bistro = partner.id === "bistro-da-vila";
    const raiz = partner.id === "raiz-natural";
    const profile = initialProfile({
      name: partner.name, category: partner.category, comer_fora: partner.comer_fora, dine_in: partner.dine_in,
      delivery_ticket_cents: partner.delivery_ticket_cents,
      goal: bistro ? "Investigar a divulgação presencial em dias úteis" : raiz ? "Melhorar a divulgação presencial" : "",
      notes: bistro || raiz ? "A equipe pode orientar no caixa, com recursos existentes." : "",
      dine_in_ticket_cents: bistro ? 7500 : null, budget_cents: bistro ? 15000 : raiz ? 0 : null,
      restrictions: bistro ? "Sem descontos aos finais de semana" : "",
      promotional_preferences: bistro
        ? { status: "DEFINED", allowedBenefitTypes: ["COURTESY", "COMPANION", "RETENTION"], otherDescription: null, additionalDetails: null }
        : raiz ? { status: "NONE", allowedBenefitTypes: [], otherDescription: null, additionalDetails: null } : null,
    });
    return { id: partner.id, context: normalizeContext({
      ...profile, benefits: "", id: "a4400000-0000-4000-9000-" + String(index + 1).padStart(12, "0"),
      owner_id: "a4400000-0000-4000-9000-000000000099", source: "SIMULATED_PARTNER",
      partner_id: partner.id, imported_context: partner, imported_at: "2026-11-26T12:00:00Z",
      onboarding_completed_at: "2026-11-26T12:00:00Z", updated_at: "2026-11-26T12:00:00Z",
    }) };
  });
}
