import 'server-only';
import type { PublicCampaignView, PublicEventOutcome } from './contracts';
import { randomBytes, createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { createPrivilegedSupabaseClient } from '@/lib/supabase/privileged';
export async function getPublicCampaign(slug: string): Promise<PublicCampaignView | null> {
    if (!z.uuid().safeParse(slug).success)
        return null;
    const client = createPrivilegedSupabaseClient();
    const { data: c, error } = await client.from('campaigns').select('id,version,content,final_terms,state,starts_at,ends_at,activated_at,reviewed_profile_updated_at,restaurants!campaigns_restaurant_id_fkey(name,comer_fora,dine_in,updated_at)').eq('slug', slug).maybeSingle();
    if (error)
        throw new Error('PUBLIC_READ_FAILED');
    if (!c || !c.activated_at || !['ACTIVE', 'ENDED'].includes(c.state))
        return null;
    const { data: a, error: ae } = await client.from('campaign_approvals').select('campaign_version').eq('campaign_id', c.id).eq('campaign_version', c.version).maybeSingle();
    if (ae)
        throw new Error('PUBLIC_READ_FAILED');
    if (!a)
        return null;
    const r = c.restaurants as unknown as {
        name: string;
        comer_fora: string;
        dine_in: string;
        updated_at: string;
    };
    const availability = c.state === 'ENDED' ? 'ENDED' : Date.now() < Date.parse(c.starts_at) ? 'NOT_STARTED' : Date.now() >= Date.parse(c.ends_at) ? 'EXPIRED' : 'LIVE';
    if (r.comer_fora !== 'YES' || r.dine_in !== 'YES' || Date.parse(r.updated_at) !== Date.parse(c.reviewed_profile_updated_at))
        return null;
    return { restaurantName: r.name, title: c.content.title, message: availability === 'LIVE' ? c.content.message : 'Campanha indisponível neste momento.', benefit: availability === 'LIVE' && c.final_terms ? { description: c.final_terms.description, conditions: [...c.final_terms.conditions, `Limite total: ${c.final_terms.maxRedemptions} utilizações.`, `Dias: ${c.final_terms.days.map((day: number) => ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'][day]).join(', ')}.`, ...(c.final_terms.discountBps !== undefined ? [`Desconto: ${c.final_terms.discountBps / 100}%`] : []), ...(c.final_terms.comboPriceCents !== undefined ? [`Combo: R$ ${(c.final_terms.comboPriceCents / 100).toFixed(2)}`] : [])] } : null, startsAt: c.starts_at, endsAt: c.ends_at, availability };
}
export async function recordPublicEvent(input: unknown): Promise<PublicEventOutcome> {
    const parsed = z.strictObject({ slug: z.uuid(), type: z.enum(['VIEW', 'COMER_FORA_INTEREST', 'RETURN_INTENT']) }).safeParse(input);
    if (!parsed.success)
        return { state: 'FAILED' as const, code: 'INVALID_VISIT' };
    const { slug, type } = parsed.data;
    const store = await cookies();
    const name = 'visit_' + slug;
    let token = store.get(name)?.value;
    if (type === 'VIEW') {
        if (token && /^[-\w]{43}$/.test(token)) {
            const { data, error } = await createPrivilegedSupabaseClient().from('campaign_events').select('occurred_at,campaigns!inner(slug)').eq('visit_key', createHash('sha256').update(token).digest('hex')).eq('campaigns.slug', slug).eq('type', 'VIEW').eq('origin', 'LIVE_DEMO').gt('occurred_at', new Date(Date.now() - 3600000).toISOString()).maybeSingle();
            if (error)
                return { state: 'FAILED' as const, code: 'UNAVAILABLE' };
            if (!data)
                token = undefined;
        }
        else
            token = undefined;
        if (!token)
            token = randomBytes(32).toString('base64url');
    }
    if (!token || !/^[-\w]{43}$/.test(token))
        return { state: 'FAILED' as const, code: 'INVALID_VISIT' };
    try {
        const { data, error } = await createPrivilegedSupabaseClient().rpc('record_campaign_event', { p_slug: slug, p_visit: createHash('sha256').update(token).digest('hex'), p_type: type }).abortSignal(AbortSignal.timeout(5000));
        if (error)
            return { state: 'FAILED' as const, code: 'UNAVAILABLE' };
        if (data === 'RECORDED' || data === 'DUPLICATE') {
            if (type === 'VIEW')
                store.set(name, token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: 3600, path: '/' });
            return { state: data as 'RECORDED' | 'DUPLICATE' };
        }
        return { state: 'FAILED' as const, code: ['INVALID_VISIT', 'UNAVAILABLE', 'RATE_LIMITED'].includes(data) ? data : 'UNAVAILABLE' };
    }
    catch {
        return { state: 'FAILED' as const, code: 'UNAVAILABLE' };
    }
}
export function campaignPublicUrl(slug: string) {
    if (!z.uuid().safeParse(slug).success)
        throw new Error('INVALID_SLUG');
    const origin = z.url().parse(process.env.APP_URL);
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
        throw new Error('INVALID_ORIGIN');
    return new URL('/c/' + slug, url.origin).toString();
}
