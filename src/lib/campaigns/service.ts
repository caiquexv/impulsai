import 'server-only';
import { z } from 'zod';
import { getRequestSession } from '@/lib/supabase/session';
import { getCommercialContext } from '@/lib/commercial/restaurants';
import { createPrivilegedSupabaseClient } from '@/lib/supabase/privileged';
import { projectAgentContext } from '@/lib/agent/context';
import { validatedResultSchema } from '@/lib/agent/schemas';
import { validateCommercialResult } from '@/lib/agent/rules';
import { campaignAttention, campaignOutcomeSchema, saveCampaignSchema, approveCampaignSchema, campaignVersionSchema, displayStatus, draftExposure, draftFinalTermsSchema, finalTermsSchema, toFinalTerms, promotionalConditionsView, type CampaignOutcome, type CampaignListItem, type CampaignReviewView, type CampaignIndicators, type SaveCampaignInput, type DraftFinalTerms } from './contracts';
async function session(writable = false) {
    const current = await getRequestSession(writable);
    if (!current.user)
        return null;
    const context = await getCommercialContext(current.client, current.user.id);
    return context ? { ...current, context } : null;
}
export async function listCampaigns(): Promise<CampaignListItem[]> {
    const s = await session();
    if (!s)
        return [];
    const { data, error } = await s.client.from('campaigns').select('id,slug,content,state,version,starts_at,ends_at,created_at,reviewed_profile_updated_at').eq('restaurant_id', s.context.id).order('created_at', { ascending: false }).limit(100);
    if (error)
        throw new Error('CAMPAIGN_READ_FAILED');
    const eligible = s.context.profile.comer_fora === 'YES' && s.context.profile.dine_in === 'YES';
    return (data ?? []).map(c => {
        const status = displayStatus(c.state, c.starts_at, c.ends_at);
        return { id: c.id, slug: c.slug, title: c.content.title, kind: c.content.kind, version: c.version, startsAt: c.starts_at, endsAt: c.ends_at, status, href: '/campanhas/' + c.id, createdAt: c.created_at,
            attention: campaignAttention({ state: c.state, status, reviewedProfileUpdatedAt: c.reviewed_profile_updated_at, profileUpdatedAt: s.context.updatedAt, eligible }) };
    });
}
export async function getCampaign(campaignId: string): Promise<CampaignReviewView | null> {
    if (!z.uuid().safeParse(campaignId).success)
        return null;
    const s = await session();
    if (!s)
        return null;
    const { data: c, error } = await s.client.from('campaigns').select('*').eq('restaurant_id', s.context.id).eq('id', campaignId).maybeSingle();
    if (error)
        throw new Error('CAMPAIGN_READ_FAILED');
    if (!c)
        return null;
    const blockers: string[] = [];
    if (s.context.profile.comer_fora !== 'YES' || s.context.profile.dine_in !== 'YES')
        blockers.push('NOT_ELIGIBLE');
    if ((c.content.kind !== 'ORGANIC' && !finalTermsSchema.safeParse(c.final_terms).success) || (c.content.kind === 'ORGANIC' && c.final_terms))
        blockers.push('PENDING_CONFIRMATIONS');
    if (c.reviewed_profile_updated_at !== s.context.updatedAt)
        blockers.push('PROFILE_CHANGED');
    if (Date.parse(c.ends_at) <= Date.now())
        blockers.push('INVALID_WINDOW');
    const { data: approval, error: ae } = await s.client.from('campaign_approvals').select('campaign_version').eq('campaign_id', c.id).eq('owner_id', s.user!.id).order('campaign_version', { ascending: false }).limit(1).maybeSingle();
    if (ae)
        throw new Error('APPROVAL_READ_FAILED');
    return { id: c.id, slug: c.slug, status: displayStatus(c.state, c.starts_at, c.ends_at), version: c.version, approvedVersion: approval?.campaign_version ?? null, startsAt: c.starts_at, endsAt: c.ends_at, content: c.content, pendingConfirmations: c.state === 'DRAFT' ? (c.content.pendingConfirmations ?? []) : [], approvalBlockers: blockers, finalTerms: c.final_terms ?? null, promotionalConditions: promotionalConditionsView(c.content.promotionProposal, c.final_terms ?? null), financialExposureCents: draftExposure(c.final_terms ?? null), profileUpdatedAt: s.context.updatedAt, confirmedAt: c.confirmed_at, canConfirm: c.reviewed_profile_updated_at === s.context.updatedAt && approval?.campaign_version === c.version && s.context.profile.comer_fora === 'YES' && s.context.profile.dine_in === 'YES' && c.state === 'ACTIVE' && Date.now() >= Date.parse(c.starts_at) && Date.now() < Date.parse(c.ends_at) };
}
async function mutate(operation: 'save' | 'approve' | 'end' | 'confirm', input: unknown): Promise<CampaignOutcome> {
    const parsed = (operation === 'save' ? saveCampaignSchema : operation === 'approve' ? approveCampaignSchema : campaignVersionSchema).safeParse(input);
    if (!parsed.success)
        return { ok: false, code: 'VALIDATION_FAILED' };
    try {
        const s = await session(true);
        if (!s)
            return { ok: false, code: 'UNAUTHORIZED' };
        const p = parsed.data;
        const { data: c, error } = await s.client.from('campaigns').select('*').eq('id', p.campaignId).eq('restaurant_id', s.context.id).maybeSingle();
        if (error)
            return { ok: false, code: 'PERSISTENCE_FAILED' };
        if (!c)
            return { ok: false, code: 'NOT_FOUND' };
        // A replay returns the original receipt without revalidating a newer profile.
        let approvalReplay = false;
        if (operation === 'approve' && 'idempotencyKey' in p) {
            const { data: prior, error: priorError } = await s.client.from('campaign_approvals').select('campaign_id,campaign_version').eq('owner_id', s.user!.id).eq('idempotency_key', p.idempotencyKey).maybeSingle();
            if (priorError)
                return { ok: false, code: 'PERSISTENCE_FAILED' };
            if (prior) {
                if (prior.campaign_id !== p.campaignId || prior.campaign_version !== p.version)
                    return { ok: false, code: 'IDEMPOTENCY_CONFLICT' };
                approvalReplay = true;
            }
        }
        if (!approvalReplay && (operation === 'save' || operation === 'approve')) {
            const { data: run, error: re } = await s.client.from('agent_runs').select('diagnosis,strategy,plans').eq('id', c.agent_run_id).eq('restaurant_id', s.context.id).maybeSingle();
            if (re || !run)
                return { ok: false, code: 'VALIDATION_FAILED' };
            const edits = operation === 'save' ? canonicalEdits(saveCampaignSchema.parse(input).edits, c.final_terms) : null;
            const suppliedTerms = edits?.finalTerms;
            const rawTerms = suppliedTerms === undefined ? c.final_terms : suppliedTerms;
            const parsedTerms = rawTerms == null ? null : draftFinalTermsSchema.safeParse(rawTerms);
            if (parsedTerms && !parsedTerms.success)
                return { ok: false, code: 'VALIDATION_FAILED' };
            const terms = parsedTerms?.success ? parsedTerms.data : null;
            if (c.content.kind === 'ORGANIC' && terms)
                return { ok: false, code: 'VALIDATION_FAILED' };
            if (operation === 'approve' && c.content.kind !== 'ORGANIC' && !finalTermsSchema.safeParse(terms).success)
                return { ok: false, code: 'PENDING_CONFIRMATIONS' };
            const amount = draftExposure(terms);
            const authorizedBudget = s.context.authorizedResources.budgetCents;
            if (terms && ((amount !== null && terms.budgetCents !== null && amount > terms.budgetCents)
                || (terms.budgetCents !== null && authorizedBudget !== null && terms.budgetCents > authorizedBudget)))
                return { ok: false, code: 'BUDGET_EXCEEDED' };
            const content = { ...c.content, ...(edits ? { title: edits.title, message: edits.message, placement: edits.placement, staffGuidance: edits.staffGuidance } : {}) };
            if (terms && content.promotionProposal) {
                content.promotionProposal = { ...content.promotionProposal, benefit: terms.benefit ?? content.promotionProposal.benefit, audience: terms.audience ?? content.promotionProposal.audience, benefitTypes: benefitTypesFor(terms.benefit ?? content.promotionProposal.benefit, terms.audience ?? content.promotionProposal.audience), description: terms.description ?? content.promotionProposal.description, proposedConditions: terms.conditions.length ? terms.conditions : content.promotionProposal.proposedConditions };
            }
            const plan = { ...run.plans };
            delete plan.outcome;
            const result = validatedResultSchema.safeParse({ tool: 'create_campaign_draft', args: { diagnosis: run.diagnosis, strategy: run.strategy, plan, campaign: { ...content, budgetCents: 0, startsAt: edits?.startsAt ?? c.starts_at, endsAt: edits?.endsAt ?? c.ends_at } } });
            if (!result.success || 'issue' in validateCommercialResult(result.data, projectAgentContext(s.context, new Date().toISOString())))
                return { ok: false, code: 'VALIDATION_FAILED' };
        }
        const payload = operation === 'save' ? canonicalEdits(saveCampaignSchema.parse(input).edits, c.final_terms) : operation === 'approve' && 'confirmations' in p ? { accepted: p.accepted, ...p.confirmations } : {};
        const { data, error: rpcError } = await createPrivilegedSupabaseClient().rpc('manage_campaign', { p_owner: s.user!.id, p_campaign: p.campaignId, p_version: 'version' in p ? p.version : p.expectedVersion, p_operation: operation, p_payload: payload, p_key: 'idempotencyKey' in p ? p.idempotencyKey : null, p_profile_version: 'expectedProfileUpdatedAt' in p ? p.expectedProfileUpdatedAt : null }).abortSignal(AbortSignal.timeout(5000));
        if (rpcError)
            return { ok: false, code: 'PERSISTENCE_FAILED' };
        const outcome = campaignOutcomeSchema.safeParse(data);
        return outcome.success ? outcome.data : { ok: false, code: 'PERSISTENCE_FAILED' };
    }
    catch {
        return { ok: false, code: 'PERSISTENCE_FAILED' };
    }
}
export const saveCampaignDraft = (input: unknown) => mutate('save', input);
export const approveAndActivateCampaign = (input: unknown) => mutate('approve', input);
export const endCampaign = (input: unknown) => mutate('end', input);
export const confirmInStoreDisclosure = (input: unknown) => mutate('confirm', input);
export async function getCampaignIndicators(): Promise<CampaignIndicators | null> {
    const s = await session();
    if (!s)
        return null;
    const { data, error } = await createPrivilegedSupabaseClient().rpc('campaign_indicators', { p_owner: s.user!.id }).abortSignal(AbortSignal.timeout(5000));
    if (error)
        throw new Error('INDICATORS_READ_FAILED');
    return data;
}
// Preserve a single persisted representation; UI names never reach the SQL contract.
function canonicalEdits(edits: SaveCampaignInput['edits'], previous: DraftFinalTerms | null) {
    const { promotionalConditions, ...rest } = edits;
    if (!promotionalConditions)
        return rest;
    const terms = toFinalTerms(promotionalConditions);
    if (previous?.benefit === terms.benefit) {
        if (terms.benefit === 'DISCOUNT' && terms.discountBps === undefined && previous.discountBps !== undefined)
            terms.discountBps = previous.discountBps;
        if (terms.benefit === 'COMBO' && terms.comboPriceCents === undefined && previous.comboPriceCents !== undefined)
            terms.comboPriceCents = previous.comboPriceCents;
    }
    return { ...rest, finalTerms: terms };
}
function benefitTypesFor(benefit: string, audience: string) {
    return [benefit === 'TASTING' ? 'OTHER' : benefit, ...(audience === 'COMPANION' ? ['COMPANION'] : audience === 'RETURNING' ? ['RETENTION'] : [])];
}
