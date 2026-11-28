import { z } from "zod";

const benefitType = z.enum(["DISCOUNT", "COURTESY", "TWO_FOR_ONE", "COMPANION", "RETENTION", "COMBO", "OTHER"]);
export type BenefitType = z.infer<typeof benefitType>;

export const promotionalDetailLimit = 500;
const detail = z.string().trim().min(1, "Informe um texto ou deixe vazio quando for opcional.")
  .refine((text) => [...text].length <= promotionalDetailLimit, `Use até ${promotionalDetailLimit} caracteres.`).nullable();
const noModalities = {
  allowedBenefitTypes: z.tuple([]),
  additionalDetails: z.null(),
  otherDescription: z.null(),
};

export const promotionalPreferences = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("DEFINED"),
    allowedBenefitTypes: z.array(benefitType).min(1, "Selecione pelo menos um benefício."),
    additionalDetails: detail,
    otherDescription: detail,
  }).superRefine(({ allowedBenefitTypes, otherDescription }, ctx) => {
    if (new Set(allowedBenefitTypes).size !== allowedBenefitTypes.length) {
      ctx.addIssue({ code: "custom", path: ["allowedBenefitTypes"], message: "Selecione cada modalidade apenas uma vez." });
    }
    if (allowedBenefitTypes.includes("OTHER") !== (otherDescription !== null)) {
      ctx.addIssue({ code: "custom", path: ["otherDescription"], message: "Descreva outros benefícios apenas quando selecionados." });
    }
  }),
  z.strictObject({ status: z.literal("NONE"), ...noModalities }),
  z.strictObject({ status: z.literal("UNDEFINED"), ...noModalities }),
]);
export type PromotionalPreferences = z.infer<typeof promotionalPreferences>;

// A proposta deve informar todas as modalidades aplicáveis, inclusive quando se sobrepõem.
export function canSuggestBenefitTypes(preferences: PromotionalPreferences | null, requiredTypes: readonly BenefitType[]) {
  return preferences?.status === "DEFINED" && requiredTypes.length > 0
    && requiredTypes.every((type) => preferences.allowedBenefitTypes.includes(type));
}
