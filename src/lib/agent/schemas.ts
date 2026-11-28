import { z } from "zod";

const short = z.string().trim().min(1).max(160);
const prose = z.string().trim().min(1).max(500);
const strategyId = z.enum(["S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08"]);
const cents = z.number().int().min(0).max(2_147_483_647);
export const benefitTypes = z.enum(["DISCOUNT", "COURTESY", "TWO_FOR_ONE", "COMPANION", "RETENTION", "COMBO", "OTHER"]);

const sourceKind = z.enum(["DECLARED", "SYNTHETIC_DELIVERY", "PLAYBOOK"]);
const evidenceReference = z.strictObject({
  kind: sourceKind,
  ref: z.string().min(1).max(80).describe("Use a ref exata de evidenceReferences ou ID do Playbook, com o kind da fonte."),
  statement: prose.nullable().optional().describe("Pode omitir. O backend lê o texto e os valores da fonte."),
});
const storedEvidence = evidenceReference.extend({
  kind: sourceKind.or(z.literal("HYPOTHESIS")),
  statement: prose.nullable(),
});
export const diagnosisEvidenceLimit = 8;
const diagnosisFields = {
  summary: prose, opportunities: z.array(prose).min(1).max(5),
  gaps: z.array(prose).max(6).describe("Lacunas relevantes e hipóteses qualitativas a verificar; não apresente hipóteses como fatos."),
};
export const diagnosisSchema = z.strictObject({
  ...diagnosisFields, evidence: z.array(storedEvidence).min(1).max(diagnosisEvidenceLimit),
});
export const strategySchema = z.strictObject({
  primary: strategyId, complementary: z.array(strategyId).max(2), objective: short, rationale: prose,
});
const actionFields = {
  action: prose, responsible: z.enum(["OWNER", "TEAM"]), channel: short,
  timing: short.describe("Momento ou cadência propostos, como 'por 7 dias'. Não declare horários não confirmados."),
  prerequisites: z.array(short).max(4),
  indicator: short.describe("Sinal a observar. Não forneça um valor medido ou previsto."),
};
const planFields = {
  reviewCriterion: prose, followUpQuestions: z.array(prose).max(3),
};
export const planSchema = z.strictObject({
  ...planFields,
  actions: z.array(z.strictObject({ ...actionFields, plannedCostCents: cents.nullable() })).min(1).max(5),
});
const proposedPlan = z.strictObject({
  ...planFields, followUpQuestions: planFields.followUpQuestions.optional().default([]),
  actions: z.array(z.strictObject(actionFields)).min(1).max(5),
});
export const outcome = z.enum(["PREPARATION", "NEEDS_INFORMATION", "NO_VIABLE_CAMPAIGN"]);
const promotion = z.strictObject({
  benefitTypes: z.array(benefitTypes).min(1).max(7),
  benefit: z.enum(["DISCOUNT", "COURTESY", "TWO_FOR_ONE", "COMBO", "TASTING"]),
  audience: z.enum(["GENERAL", "COMPANION", "RETURNING"]),
  description: prose, proposedConditions: z.array(prose).min(1).max(4), missingConfirmations: z.array(prose).min(1).max(6),
});
const campaignContent = z.strictObject({
  kind: z.enum(["ORGANIC", "PROMOTIONAL_PROPOSAL"]), title: short, message: prose, targetAudience: short,
  callToAction: z.enum(["COMER_FORA_INTEREST", "RETURN_INTENT"]), placement: short, staffGuidance: prose,
  promotionProposal: promotion.nullable().describe("Campo obrigatório. Use null em ORGANIC. Em PROMOTIONAL_PROPOSAL inclua objeto completo com mecânica, condições e pendências."),
});
export const storedCampaignContent = campaignContent.extend({
  pendingConfirmations: z.array(z.string()).max(8),
});
export const draftLeadDays = 1;
export const draftHorizonDays = 60;
// Contrato generativo: nenhuma evidência, condição final, valor ou data absoluta.
const campaign = z.strictObject({
  title: short, message: prose,
  durationDays: z.number().int().min(1).max(draftHorizonDays - draftLeadDays),
  promotion: z.strictObject({ benefit: promotion.shape.benefit, audience: promotion.shape.audience }).nullable()
    .describe("null para comunicação orgânica. Benefício e público da proposta privada; condições e custo serão confirmados pelo proprietário."),
});
export const draftWindowSchema = z.strictObject({
  startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }),
}).refine(({ startsAt, endsAt }) => Date.parse(endsAt) > Date.parse(startsAt));
const result = {
  diagnosis: z.strictObject(diagnosisFields),
  strategy: strategySchema.omit({ complementary: true }), plan: proposedPlan,
};
export const toolSchemas = {
  save_diagnosis: z.strictObject({ ...result, outcome }),
  create_campaign_draft: z.strictObject({ ...result, campaign }),
};
export type ToolName = keyof typeof toolSchemas;
export type ToolProposal = {
  [Name in ToolName]: { tool: Name; args: z.infer<(typeof toolSchemas)[Name]> }
}[ToolName];
const persistedFields = { diagnosis: diagnosisSchema, strategy: strategySchema, plan: planSchema };
export const validatedResultSchema = z.discriminatedUnion("tool", [
  z.strictObject({ tool: z.literal("save_diagnosis"), args: z.strictObject({ ...persistedFields, outcome }) }),
  z.strictObject({ tool: z.literal("create_campaign_draft"), args: z.strictObject({
    ...persistedFields,
    campaign: storedCampaignContent.extend({ ...draftWindowSchema.shape, budgetCents: z.literal(0) }),
  }) }),
]);
export type ToolResult = z.infer<typeof validatedResultSchema>;

export function toolDeclarations() {
  return (Object.keys(toolSchemas) as ToolName[]).map((name) => {
    const parametersJsonSchema = z.toJSONSchema(toolSchemas[name], { target: "draft-07" });
    delete parametersJsonSchema.$schema;
    return {
      name, parametersJsonSchema,
      description: name === "save_diagnosis" ? "Diagnóstico privado e plano de preparação, esclarecimento essencial ou inviabilidade. Não é campanha publicável: plan.actions sem mecânicas de benefício; avaliação de benefícios vai para followUpQuestions."
        : "Rascunho privado somente com comer_fora e dine_in YES. Use promotion null para comunicação orgânica; incentivo exige todas as preferências autorizadas.",
    };
  });
}
