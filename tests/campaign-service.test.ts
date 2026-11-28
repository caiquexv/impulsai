import { beforeEach, expect, it, vi } from 'vitest';
import { initialProfile, normalizeContext } from '@/lib/commercial/contracts';
import { projectAgentContext } from '@/lib/agent/context';
import { validateToolCalls } from '@/lib/agent/rules';
import { saveCampaignDraft, approveAndActivateCampaign } from '@/lib/campaigns/service';
import { getPublicCampaign } from '@/lib/campaigns/public';
import { getRequestSession } from '@/lib/supabase/session';
import { getCommercialContext } from '@/lib/commercial/restaurants';
import { createPrivilegedSupabaseClient } from '@/lib/supabase/privileged';
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/session', () => ({ getRequestSession: vi.fn() }));
vi.mock('@/lib/commercial/restaurants', () => ({ getCommercialContext: vi.fn() }));
vi.mock('@/lib/supabase/privileged', () => ({ createPrivilegedSupabaseClient: vi.fn() }));
const id = 'a4400000-0000-4000-9000-000000000011';
const campaignId = 'a4400000-0000-4000-9000-000000000021';
const time = '2026-11-26T12:00:00Z';
const context = normalizeContext({ ...initialProfile({ name: 'Restaurante sintético', category: 'Café', comer_fora: 'YES', dine_in: 'YES', budget_cents: 0, promotional_preferences: { status: 'NONE', allowedBenefitTypes: [], otherDescription: null, additionalDetails: null } }), id, benefits: '', owner_id: id, source: 'MANUAL', partner_id: null, imported_context: null, imported_at: null, onboarding_completed_at: time, updated_at: time });
const result = validateToolCalls([{ name: 'create_campaign_draft', args: { diagnosis: { summary: 'O salão pode apresentar o Comer Fora.', opportunities: ['Explicar a modalidade no atendimento.'], gaps: [] }, strategy: { primary: 'S02', objective: 'Divulgar no salão', rationale: 'A equipe pode orientar o consumidor.' }, plan: { actions: [{ action: 'Orientar clientes', responsible: 'TEAM', channel: 'Caixa', timing: 'No atendimento', indicator: 'Interesse', prerequisites: [] }], reviewCriterion: 'Rever com o proprietário', followUpQuestions: [] }, campaign: { title: 'Conheça o Comer Fora', message: 'Pergunte à equipe sobre a modalidade.', durationDays: 3, promotion: null } } }], projectAgentContext(context, time));
if (!('result' in result) || result.result.tool !== 'create_campaign_draft')
    throw Error('invalid fixture');
const args = result.result.args;
const row = { id: campaignId, restaurant_id: id, agent_run_id: id, version: 1, state: 'DRAFT', slug: campaignId, content: Object.fromEntries(Object.entries(args.campaign).filter(([k]) => !['startsAt', 'endsAt', 'budgetCents'].includes(k))), starts_at: args.campaign.startsAt, ends_at: args.campaign.endsAt, final_terms: null };
let rows: Record<string, unknown>;
const eq = vi.fn();
function from(table: string) {
    const q: {
        select: () => unknown;
        eq: typeof eq;
        maybeSingle: () => Promise<unknown>;
    } = { select: () => q, eq, maybeSingle: async () => ({ data: rows[table], error: null }) };
    eq.mockImplementation(() => q);
    return q;
}
const rpc = vi.fn();
const request = { campaignId, expectedVersion: 1, expectedProfileUpdatedAt: time, edits: { title: args.campaign.title, message: args.campaign.message, placement: args.campaign.placement, staffGuidance: args.campaign.staffGuidance, startsAt: args.campaign.startsAt, endsAt: args.campaign.endsAt } };
beforeEach(() => {
    vi.clearAllMocks();
    rows = { campaigns: { ...row }, agent_runs: { diagnosis: args.diagnosis, strategy: args.strategy, plans: { ...args.plan, outcome: null } }, campaign_approvals: null };
    vi.mocked(getRequestSession).mockResolvedValue({ user: { id }, client: { from } } as never);
    vi.mocked(getCommercialContext).mockResolvedValue(context);
    vi.mocked(createPrivilegedSupabaseClient).mockReturnValue({ from, rpc } as never);
    rpc.mockReturnValue({ abortSignal: async () => ({ data: { ok: true, data: { version: 2, state: 'DRAFT', slug: campaignId, at: null } }, error: null }) });
});
it('salva usando proprietário da sessão e perfil validado; IDs não são confiados ao cliente', async () => {
    expect(await saveCampaignDraft(request)).toMatchObject({ ok: true });
    expect(eq).toHaveBeenCalledWith('restaurant_id', context.id);
    expect(rpc).toHaveBeenCalledWith('manage_campaign', expect.objectContaining({ p_owner: id, p_version: 1, p_operation: 'save' }));
});
it('bloqueia incentivo inserido em comunicação orgânica antes da RPC', async () => {
    expect(await saveCampaignDraft({ ...request, edits: { ...request.edits, message: 'Ganhe um desconto especial' } })).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    expect(rpc).not.toHaveBeenCalled();
});
it('não aprova quando faltam confirmações e não transforma falha em sucesso', async () => {
    expect(await approveAndActivateCampaign({ campaignId, version: 1 })).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    rpc.mockReturnValue({ abortSignal: async () => ({ error: { code: 'offline' }, data: null }) });
    expect(await saveCampaignDraft(request)).toEqual({ ok: false, code: 'PERSISTENCE_FAILED' });
});
it('reenvio da aprovação com recibo exato pode retornar sem revalidar perfil alterado', async () => {
    rows.campaign_approvals = { campaign_id: campaignId, campaign_version: 1 };
    rows.agent_runs = null;
    expect(await approveAndActivateCampaign({ campaignId, version: 1, idempotencyKey: id, expectedProfileUpdatedAt: time, accepted: true, confirmations: { contentReviewed: true, resourcesConfirmed: true, windowReviewed: true, noIncrementalCost: true } })).toMatchObject({ ok: true });
    expect(rpc).toHaveBeenCalledTimes(1);
});
it('leitura pública não revela rascunhos nem registros sem aprovação', async () => {
    expect(await getPublicCampaign(campaignId)).toBeNull();
    rows.campaigns = { ...row, state: 'ACTIVE', activated_at: time };
    expect(await getPublicCampaign(campaignId)).toBeNull();
});
it('projeção pública de campanha válida exclui contexto e dados de proprietário', async () => {
    rows.campaigns = { ...row, state: 'ACTIVE', activated_at: time, reviewed_profile_updated_at: time, starts_at: '2020-01-01T00:00:00Z', ends_at: '2099-01-01T00:00:00Z', restaurants: { name: 'Nome cadastrado', comer_fora: 'YES', dine_in: 'YES', updated_at: time }, owner_id: 'private', notes: 'private' };
    rows.campaign_approvals = { campaign_version: 1 };
    const view = await getPublicCampaign(campaignId);
    expect(view).toMatchObject({ availability: 'LIVE', restaurantName: 'Nome cadastrado', benefit: null });
    expect(JSON.stringify(view)).not.toContain('private');
});
it('resposta desconhecida da RPC não representa sucesso', async () => {
    rpc.mockReturnValue({ abortSignal: async () => ({ data: 'unexpected', error: null }) });
    expect(await saveCampaignDraft(request)).toEqual({ ok: false, code: 'PERSISTENCE_FAILED' });
});
it('não aceita condições promocionais inseridas em campanha orgânica', async () => {
    const finalTerms = { benefit: 'COURTESY', audience: 'GENERAL', description: 'Cortesia', conditions: ['Condição confirmada'], unitCostCents: 100, maxRedemptions: 5, additionalCostCents: 0, budgetCents: 500, days: [2], conditionsConfirmed: true };
    expect(await saveCampaignDraft({ ...request, edits: { ...request.edits, finalTerms } })).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    expect(rpc).not.toHaveBeenCalled();
});
const confirmed = { contentReviewed: true, resourcesConfirmed: true, windowReviewed: true, noIncrementalCost: false };
const promoInput = { mechanic: 'COURTESY', audience: 'GENERAL', benefitDescription: 'Cortesia', conditions: ['Terça-feira'], applicableDays: ['TUE'], unitCostCents: null, maxQuantity: 10, additionalCostsCents: 0, budgetCapCents: 1000, suggestionConfirmed: true, noAdditionalCosts: true };
function setupPromotion(allowed: 'COURTESY' | 'DISCOUNT' = 'COURTESY') {
    const preferences = { status: 'DEFINED' as const, allowedBenefitTypes: [allowed], additionalDetails: null, otherDescription: null };
    const current = { ...context, profile: { ...context.profile, promotional_preferences: preferences, budget_cents: 1000 }, authorizedResources: { ...context.authorizedResources, budgetCents: 1000 } };
    vi.mocked(getCommercialContext).mockResolvedValue(current);
    rows.campaigns = { ...row, content: { ...row.content, kind: 'PROMOTIONAL_PROPOSAL', promotionProposal: { benefit: 'COURTESY', audience: 'GENERAL', benefitTypes: ['COURTESY'], description: 'Cortesia', proposedConditions: ['Terça-feira'], missingConfirmations: ['Confirmar custo'] } } };
    return current;
}
it('salva custos desconhecidos sem convertê-los em zero e bloqueia aprovação', async () => {
    setupPromotion();
    expect(await saveCampaignDraft({ ...request, edits: { ...request.edits, promotionalConditions: promoInput } })).toMatchObject({ ok: true });
    const payload = rpc.mock.calls[0][1].p_payload;
    expect(payload.promotionalConditions).toBeUndefined();
    expect(payload.finalTerms).toMatchObject({ unitCostCents: null, additionalCostCents: 0, days: [2], conditionsConfirmed: true });
    (rows.campaigns as Record<string, unknown>).final_terms = payload.finalTerms;
    rpc.mockClear();
    expect(await approveAndActivateCampaign({ campaignId, version: 1, idempotencyKey: id, expectedProfileUpdatedAt: time, accepted: true, confirmations: confirmed })).toEqual({ ok: false, code: 'PENDING_CONFIRMATIONS' });
    expect(rpc).not.toHaveBeenCalled();
});
it('aprova termos completos permitidos, sem transformar confirmações em custos', async () => {
    setupPromotion();
    expect(await saveCampaignDraft({ ...request, edits: { ...request.edits, promotionalConditions: { ...promoInput, unitCostCents: 50 } } })).toMatchObject({ ok: true });
    (rows.campaigns as Record<string, unknown>).final_terms = rpc.mock.calls[0][1].p_payload.finalTerms;
    expect(await approveAndActivateCampaign({ campaignId, version: 1, idempotencyKey: id, expectedProfileUpdatedAt: time, accepted: true, confirmations: confirmed })).toMatchObject({ ok: true });
    expect(rpc.mock.calls[1][1].p_payload.windowReviewed).toBe(true);
});
it('mantém limite financeiro, modalidades autorizadas e restrições', async () => {
    setupPromotion();
    expect(await saveCampaignDraft({ ...request, edits: { ...request.edits, promotionalConditions: { ...promoInput, unitCostCents: 200 } } })).toEqual({ ok: false, code: 'BUDGET_EXCEEDED' });
    setupPromotion('DISCOUNT');
    expect(await saveCampaignDraft({ ...request, edits: { ...request.edits, promotionalConditions: promoInput } })).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    const current = setupPromotion();
    vi.mocked(getCommercialContext).mockResolvedValue({ ...current, profile: { ...current.profile, restrictions: 'Não permitir cortesias' } });
    expect(await saveCampaignDraft({ ...request, edits: { ...request.edits, promotionalConditions: promoInput } })).toEqual({ ok: false, code: 'VALIDATION_FAILED' });
    expect(rpc).not.toHaveBeenCalled();
});
