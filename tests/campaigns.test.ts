import { expect, it, vi } from 'vitest';
import { saveCampaignSchema, approveCampaignSchema, finalTermsSchema, exposure, displayStatus } from '@/lib/campaigns/contracts';
vi.mock('server-only', () => ({}));
it('exige confirmação humana explícita e não aceita campo extra', () => {
    expect(approveCampaignSchema.safeParse({}).success).toBe(false);
    expect(saveCampaignSchema.safeParse({ ownerId: 'outro' }).success).toBe(false);
});
it('calcula exposição de condições declaradas sem inventar valores', () => {
    const terms = finalTermsSchema.parse({ benefit: 'COURTESY', audience: 'GENERAL', description: 'Cortesia', conditions: ['Confirmadas pelo proprietário'], unitCostCents: 125, maxRedemptions: 10, additionalCostCents: 50, budgetCents: 1500, days: [2], conditionsConfirmed: true });
    expect(exposure(terms)).toBe(1300);
    expect(finalTermsSchema.safeParse({ ...terms, unitCostCents: null }).success).toBe(false);
    expect(finalTermsSchema.safeParse({ ...terms, days: [2, 2] }).success).toBe(false);
});
it('deriva limites inclusivo/exclusivo de vigência sem inventar estados SQL', () => {
    const a = '2026-11-26T12:00:00Z', b = '2026-11-26T13:00:00Z';
    expect(displayStatus('ACTIVE', a, b, Date.parse(a) - 1)).toBe('SCHEDULED');
    expect(displayStatus('ACTIVE', a, b, Date.parse(a))).toBe('LIVE');
    expect(displayStatus('ACTIVE', a, b, Date.parse(b))).toBe('EXPIRED');
    expect(displayStatus('ENDED', a, b, Date.parse(a))).toBe('ENDED');
});
it('exige windowReviewed true sem aceitar omissão ou falso', () => {
    const input = { campaignId: 'a4400000-0000-4000-9000-000000000021', version: 2, idempotencyKey: 'a4400000-0000-4000-9000-000000000031', expectedProfileUpdatedAt: '2026-11-26T12:00:00Z', accepted: true, confirmations: { contentReviewed: true, resourcesConfirmed: true, noIncrementalCost: true } };
    expect(approveCampaignSchema.safeParse(input).success).toBe(false);
    expect(approveCampaignSchema.safeParse({ ...input, confirmations: { ...input.confirmations, windowReviewed: false } }).success).toBe(false);
    expect(approveCampaignSchema.safeParse({ ...input, confirmations: { ...input.confirmations, windowReviewed: true } }).success).toBe(true);
});
it('converte o formato do Claude sem inventar custo, dias ou autorização', async () => {
    const { promotionalConditionsSchema, toFinalTerms, promotionalConditionsView, draftExposure } = await import('@/lib/campaigns/contracts');
    const input = promotionalConditionsSchema.parse({ mechanic: 'COURTESY', audience: 'GENERAL', benefitDescription: 'Cortesia', conditions: ['Terça-feira'], applicableDays: ['TUE'], unitCostCents: null, maxQuantity: 10, additionalCostsCents: 0, budgetCapCents: 1000, suggestionConfirmed: true, noAdditionalCosts: true });
    const draft = toFinalTerms(input);
    expect(draft).toMatchObject({ benefit: 'COURTESY', days: [2], unitCostCents: null, additionalCostCents: 0 });
    expect(draftExposure(draft)).toBeNull();
    expect(draftExposure({ ...draft, unitCostCents: 0 })).toBe(0);
    expect(finalTermsSchema.safeParse(draft).success).toBe(false);
    const view = promotionalConditionsView({ benefit: 'COURTESY', audience: 'GENERAL', benefitTypes: ['COURTESY'], description: 'Proposta privada', proposedConditions: ['Confirmar'], missingConfirmations: ['Custo'] }, draft);
    expect(view?.suggestion.description).toBe('Proposta privada');
    expect(view?.confirmed).toMatchObject({ mechanic: 'COURTESY', applicableDays: ['TUE'], unitCostCents: null, additionalCostsCents: 0 });
    expect(promotionalConditionsSchema.safeParse({ ...input, suggestionConfirmed: false }).success).toBe(false);
    expect(promotionalConditionsSchema.safeParse({ ...input, noAdditionalCosts: true, additionalCostsCents: null }).success).toBe(false);
    expect(promotionalConditionsSchema.safeParse({ ...input, applicableDays: ['TUE', 'TUE'] }).success).toBe(false);
});
it('não permite percentual/preço de outra mecânica nem condições financeiras implícitas', () => {
    const t = { benefit: 'COURTESY', audience: 'GENERAL', description: 'Cortesia', conditions: ['Confirmada'], unitCostCents: 0, maxRedemptions: 1, additionalCostCents: 0, budgetCents: 0, days: [2], conditionsConfirmed: true };
    expect(finalTermsSchema.safeParse({ ...t, discountBps: 1000 }).success).toBe(false);
    expect(finalTermsSchema.safeParse({ ...t, comboPriceCents: 1000 }).success).toBe(false);
    expect(finalTermsSchema.safeParse({ ...t, benefit: 'DISCOUNT' }).success).toBe(false);
    expect(finalTermsSchema.safeParse({ ...t, benefit: 'COMBO' }).success).toBe(false);
});
