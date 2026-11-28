-- Corrige o tempo até a primeira ativação em campaign_indicators, sem alterar migrations anteriores.
-- Antes: greatest(0, ...) devolvia 0 quando onboarding_completed_at faltava (greatest ignora NULL)
-- e escondia intervalos negativos. Agora a ausência ou a incoerência dos timestamps devolve null.
-- Também deixa de listar a origem SYNTHETIC, que nenhum fluxo grava (record_campaign_event só grava
-- LIVE_DEMO) e aparecia sempre com contagens zero. As contagens LIVE_DEMO, as taxas e o isolamento
-- por proprietário são os mesmos da versão anterior. Nenhum dado é alterado ou removido.
begin;
create or replace function public.campaign_indicators(p_owner uuid) returns jsonb language sql security invoker set search_path='' as $$
 with owned as (select c.* from public.campaigns c join public.restaurants r on r.id=c.restaurant_id where r.owner_id=p_owner),
 onboarding as (select onboarding_completed_at as at from public.restaurants where owner_id=p_owner),
 totals as (select count(*) filter(where activated_at is not null) as n,min(activated_at) as first,max(confirmed_at) as confirmed from owned),
 counts as (select 'LIVE_DEMO'::text as origin,count(e.id) filter(where e.type='VIEW') as views,count(e.id) filter(where e.type='COMER_FORA_INTEREST') as interest,count(e.id) filter(where e.type='RETURN_INTENT') as returns from public.campaign_events e where e.origin='LIVE_DEMO' and e.campaign_id in(select id from owned))
 select jsonb_build_object(
  'campaignsActivated',totals.n,
  'firstActivatedAt',totals.first,
  'disclosureConfirmedAt',totals.confirmed,
  'secondsToFirstActivation',(select case when totals.first is null or o.at is null or totals.first<o.at then null else extract(epoch from totals.first-o.at) end from (select (select at from onboarding) as at) o),
  'byOrigin',(select jsonb_agg(jsonb_build_object('origin',origin,'views',views,'comerForaInterest',interest,'returnIntent',returns,'interestRate',interest::numeric/nullif(views,0),'returnRate',returns::numeric/nullif(views,0))) from counts))
 from totals;
$$;
revoke all on function public.campaign_indicators(uuid) from public,anon,authenticated;
grant execute on function public.campaign_indicators(uuid) to service_role;
notify pgrst,'reload schema';
commit;
