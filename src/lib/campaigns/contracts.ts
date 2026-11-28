import { z } from 'zod';
import type { ToolResult } from '@/lib/agent/schemas';
export const confirmations = z.strictObject({ contentReviewed: z.literal(true), resourcesConfirmed: z.literal(true), windowReviewed: z.literal(true), noIncrementalCost: z.boolean() });
export type CampaignConfirmations = z.infer<typeof confirmations>;
const cents = z.number().int().min(0).max(2147483647);
export const finalTermsSchema = z.strictObject({ benefit: z.enum(['DISCOUNT', 'COURTESY', 'TWO_FOR_ONE', 'COMBO', 'TASTING']), audience: z.enum(['GENERAL', 'COMPANION', 'RETURNING']), description: z.string().trim().min(1).max(500), conditions: z.array(z.string().trim().min(1).max(500)).min(1).max(4), unitCostCents: cents, maxRedemptions: z.number().int().min(1).max(1000000), additionalCostCents: cents, budgetCents: cents, discountBps: z.number().int().min(1).max(10000).optional(), comboPriceCents: cents.optional(), days: z.array(z.number().int().min(0).max(6)).min(1).max(7), conditionsConfirmed: z.literal(true) }).refine(x => new Set(x.days).size === x.days.length).refine(x => x.benefit !== 'DISCOUNT' || x.discountBps !== undefined).refine(x => x.benefit !== 'COMBO' || x.comboPriceCents !== undefined).refine(x => x.discountBps === undefined || x.benefit === 'DISCOUNT').refine(x => x.comboPriceCents === undefined || x.benefit === 'COMBO');
export type FinalTerms = z.infer<typeof finalTermsSchema>;
export function exposure(t: FinalTerms) { return t.unitCostCents * t.maxRedemptions + t.additionalCostCents; }
// Drafts retain unanswered values; only finalTermsSchema permits financial activation.
export const draftFinalTermsSchema = z.strictObject({
    benefit: z.enum(['DISCOUNT', 'COURTESY', 'TWO_FOR_ONE', 'COMBO', 'TASTING']).nullable(),
    audience: z.enum(['GENERAL', 'COMPANION', 'RETURNING']).nullable(),
    description: z.string().trim().min(1).max(500).nullable(),
    conditions: z.array(z.string().trim().min(1).max(500)).max(4),
    unitCostCents: cents.nullable(), maxRedemptions: z.number().int().min(1).max(1000000).nullable(),
    additionalCostCents: cents.nullable(), budgetCents: cents.nullable(),
    discountBps: z.number().int().min(1).max(10000).optional(), comboPriceCents: cents.optional(),
    days: z.array(z.number().int().min(0).max(6)).max(7), conditionsConfirmed: z.literal(true),
}).refine(x => new Set(x.days).size === x.days.length).refine(x => x.discountBps === undefined || x.benefit === 'DISCOUNT').refine(x => x.comboPriceCents === undefined || x.benefit === 'COMBO');
export type DraftFinalTerms = z.infer<typeof draftFinalTermsSchema>;
export const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export const promotionalConditionsSchema = z.strictObject({
    mechanic: draftFinalTermsSchema.shape.benefit, audience: draftFinalTermsSchema.shape.audience,
    benefitDescription: draftFinalTermsSchema.shape.description, conditions: draftFinalTermsSchema.shape.conditions,
    applicableDays: z.array(z.enum(weekdays)).max(7).refine(x => new Set(x).size === x.length),
    unitCostCents: cents.nullable(), maxQuantity: draftFinalTermsSchema.shape.maxRedemptions,
    additionalCostsCents: cents.nullable(), budgetCapCents: cents.nullable(),
    suggestionConfirmed: z.literal(true), noAdditionalCosts: z.boolean(),
    discountBps: z.number().int().min(1).max(10000).optional(), comboPriceCents: cents.optional(),
}).refine(x => !x.noAdditionalCosts || x.additionalCostsCents === 0);
export type PromotionalConditionsInput = z.infer<typeof promotionalConditionsSchema>;
export type PromotionalConditionsConfirmed = Omit<PromotionalConditionsInput, 'suggestionConfirmed' | 'noAdditionalCosts'>;
export type PromotionalConditionsView = {
    suggestion: {
        mechanic: DraftFinalTerms['benefit'];
        audience: DraftFinalTerms['audience'];
        description: string;
        conditions: string[];
    };
    confirmed: PromotionalConditionsConfirmed | null;
};
export function toFinalTerms(input: PromotionalConditionsInput): DraftFinalTerms {
    return draftFinalTermsSchema.parse({ benefit: input.mechanic, audience: input.audience, description: input.benefitDescription,
        conditions: input.conditions, days: input.applicableDays.map(day => weekdays.indexOf(day)),
        unitCostCents: input.unitCostCents, maxRedemptions: input.maxQuantity, additionalCostCents: input.additionalCostsCents,
        budgetCents: input.budgetCapCents, conditionsConfirmed: input.suggestionConfirmed,
        ...(input.discountBps === undefined ? {} : { discountBps: input.discountBps }), ...(input.comboPriceCents === undefined ? {} : { comboPriceCents: input.comboPriceCents }) });
}
export function promotionalConditionsView(proposal: CampaignContent['promotionProposal'], terms: DraftFinalTerms | null): PromotionalConditionsView | null {
    if (!proposal)
        return null;
    return { suggestion: { mechanic: proposal.benefit, audience: proposal.audience, description: proposal.description, conditions: proposal.proposedConditions },
        confirmed: terms ? { mechanic: terms.benefit, audience: terms.audience, benefitDescription: terms.description, conditions: terms.conditions,
            applicableDays: terms.days.map(day => weekdays[day]), unitCostCents: terms.unitCostCents, maxQuantity: terms.maxRedemptions,
            additionalCostsCents: terms.additionalCostCents, budgetCapCents: terms.budgetCents,
            ...(terms.discountBps === undefined ? {} : { discountBps: terms.discountBps }), ...(terms.comboPriceCents === undefined ? {} : { comboPriceCents: terms.comboPriceCents }) } : null };
}
export function draftExposure(terms: DraftFinalTerms | null): number | null {
    return terms && terms.unitCostCents !== null && terms.maxRedemptions !== null && terms.additionalCostCents !== null
        ? terms.unitCostCents * terms.maxRedemptions + terms.additionalCostCents : null;
}
export const editSchema = z.strictObject({ title: z.string().trim().min(1).max(160), message: z.string().trim().min(1).max(500), placement: z.string().trim().min(1).max(160), staffGuidance: z.string().trim().min(1).max(500), startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }), finalTerms: draftFinalTermsSchema.nullable().optional(), promotionalConditions: promotionalConditionsSchema.optional() });
export const saveCampaignSchema = z.strictObject({ campaignId: z.uuid(), expectedVersion: z.number().int().positive(), expectedProfileUpdatedAt: z.iso.datetime({ offset: true }), edits: editSchema.refine(e => !(e.finalTerms !== undefined && e.promotionalConditions !== undefined), "Use apenas um formato de condições") });
export const approveCampaignSchema = z.strictObject({ campaignId: z.uuid(), version: z.number().int().positive(), idempotencyKey: z.uuid(), expectedProfileUpdatedAt: z.iso.datetime({ offset: true }), accepted: z.literal(true), confirmations });
export const campaignVersionSchema = z.strictObject({ campaignId: z.uuid(), expectedVersion: z.number().int().positive() });
export type SaveCampaignInput = z.infer<typeof saveCampaignSchema>;
export type ApproveCampaignInput = z.infer<typeof approveCampaignSchema>;
export type CampaignVersionInput = z.infer<typeof campaignVersionSchema>;
export type CampaignError = 'UNAUTHORIZED' | 'NOT_FOUND' | 'VALIDATION_FAILED' | 'VERSION_CONFLICT' | 'VERSION_MISMATCH' | 'NOT_EDITABLE' | 'PENDING_CONFIRMATIONS' | 'PROFILE_CHANGED' | 'NOT_ELIGIBLE' | 'BUDGET_EXCEEDED' | 'INVALID_WINDOW' | 'OVERLAP' | 'IDEMPOTENCY_CONFLICT' | 'NOT_LIVE' | 'PERSISTENCE_FAILED';
export type CampaignOutcome = {
    ok: true;
    data: {
        version: number;
        state: string;
        slug: string;
        at: string | null;
    };
} | {
    ok: false;
    code: CampaignError;
};
export function displayStatus(state: string, start: string, end: string, now = Date.now()): CampaignStatus { return state === 'ACTIVE' ? now < Date.parse(start) ? 'SCHEDULED' : now >= Date.parse(end) ? 'EXPIRED' : 'LIVE' : state as CampaignStatus; }
// Read contracts are exported alongside validated command inputs; all amounts use cents.
export type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'EXPIRED' | 'ENDED';
export type CampaignListItem = {
    id: string;
    slug: string;
    title: string;
    kind: 'ORGANIC' | 'PROMOTIONAL_PROPOSAL';
    version: number;
    startsAt: string;
    endsAt: string;
    status: CampaignStatus;
    href: string;
    createdAt?: string;
    attention?: CampaignAttention | null;
};
/** Situação que pede ação do proprietário, derivada das mesmas condições usadas pela aprovação e pela página pública. */
export type CampaignAttention = 'REVIEW_PENDING' | 'PUBLIC_UNAVAILABLE';
export function campaignAttention(input: { state: string; status: CampaignStatus; reviewedProfileUpdatedAt: string | null; profileUpdatedAt: string; eligible: boolean }): CampaignAttention | null {
    if (input.state === 'DRAFT')
        return 'REVIEW_PENDING';
    if (input.status !== 'LIVE' && input.status !== 'SCHEDULED')
        return null;
    const reviewed = input.reviewedProfileUpdatedAt ? Date.parse(input.reviewedProfileUpdatedAt) : NaN;
    // A página pública exige perfil elegível e inalterado desde a revisão aprovada (getPublicCampaign).
    return !input.eligible || !Number.isFinite(reviewed) || reviewed !== Date.parse(input.profileUpdatedAt) ? 'PUBLIC_UNAVAILABLE' : null;
}
export type CampaignContent = Omit<Extract<ToolResult, {
    tool: 'create_campaign_draft';
}>['args']['campaign'], 'startsAt' | 'endsAt' | 'budgetCents'>;
export type CampaignReviewView = {
    id: string;
    slug: string;
    status: CampaignStatus;
    version: number;
    approvedVersion: number | null;
    startsAt: string;
    endsAt: string;
    content: CampaignContent;
    pendingConfirmations: string[];
    approvalBlockers: string[];
    finalTerms: DraftFinalTerms | null;
    promotionalConditions: PromotionalConditionsView | null;
    financialExposureCents: number | null;
    profileUpdatedAt: string;
    confirmedAt: string | null;
    canConfirm: boolean;
};
export type PublicCampaignView = {
    restaurantName: string;
    title: string;
    message: string;
    benefit: {
        description: string;
        conditions: string[];
    } | null;
    startsAt: string;
    endsAt: string;
    availability: 'LIVE' | 'NOT_STARTED' | 'EXPIRED' | 'ENDED';
};
export type PublicEventInput = {
    slug: string;
    type: 'VIEW' | 'COMER_FORA_INTEREST' | 'RETURN_INTENT';
};
export type PublicEventOutcome = {
    state: 'RECORDED' | 'DUPLICATE';
} | {
    state: 'FAILED';
    code: 'INVALID_VISIT' | 'UNAVAILABLE' | 'RATE_LIMITED';
};
export type CampaignIndicators = {
    campaignsActivated: number;
    firstActivatedAt: string | null;
    disclosureConfirmedAt: string | null;
    secondsToFirstActivation: number | null;
    byOrigin: {
        origin: 'LIVE_DEMO' | 'SYNTHETIC';
        views: number;
        comerForaInterest: number;
        returnIntent: number;
        interestRate: number | null;
        returnRate: number | null;
    }[];
};
const errorCode = z.enum(['UNAUTHORIZED', 'NOT_FOUND', 'VALIDATION_FAILED', 'VERSION_CONFLICT', 'VERSION_MISMATCH', 'NOT_EDITABLE', 'PENDING_CONFIRMATIONS', 'PROFILE_CHANGED', 'NOT_ELIGIBLE', 'BUDGET_EXCEEDED', 'INVALID_WINDOW', 'OVERLAP', 'IDEMPOTENCY_CONFLICT', 'NOT_LIVE', 'PERSISTENCE_FAILED']);
export const campaignOutcomeSchema = z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), data: z.object({ version: z.number().int().positive(), state: z.enum(['DRAFT', 'ACTIVE', 'ENDED']), slug: z.string(), at: z.string().nullable() }) }),
    z.object({ ok: z.literal(false), code: errorCode }),
]);
