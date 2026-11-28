begin;
grant select,insert on public.campaign_events to service_role;
create index campaign_events_recent on public.campaign_events(occurred_at);
create function public.record_campaign_event(p_slug text,p_visit text,p_type text) returns text language plpgsql security invoker set search_path='' as $$
declare c public.campaigns%rowtype; t timestamptz:=clock_timestamp();
begin
 if p_type not in ('VIEW','COMER_FORA_INTEREST','RETURN_INTENT') or p_visit is null or p_visit !~ '^[a-f0-9]{64}$' then return 'INVALID_VISIT';end if;
 select * into c from public.campaigns where slug=p_slug for update;
 if not found then return 'UNAVAILABLE';end if;
 perform pg_advisory_xact_lock(714205,1);
 t:=clock_timestamp();
 if c.state<>'ACTIVE' or t<c.starts_at or t>=c.ends_at or not exists(select 1 from public.campaign_approvals where campaign_id=c.id and campaign_version=c.version) or not exists(select 1 from public.restaurants where id=c.restaurant_id and comer_fora='YES' and dine_in='YES' and updated_at=c.reviewed_profile_updated_at) then return 'UNAVAILABLE';end if;
 if p_type<>'VIEW' and not exists(select 1 from public.campaign_events where campaign_id=c.id and origin='LIVE_DEMO' and visit_key=p_visit and type='VIEW' and occurred_at>t-interval '1 hour') then return 'INVALID_VISIT';end if;
 if exists(select 1 from public.campaign_events where campaign_id=c.id and origin='LIVE_DEMO' and visit_key=p_visit and type=p_type) then return 'DUPLICATE';end if;
 if (select count(*) from public.campaign_events where occurred_at>t-interval '1 minute')>=1000 or (select count(*) from public.campaign_events where campaign_id=c.id and occurred_at>t-interval '1 minute')>=100 then return 'RATE_LIMITED';end if;
 insert into public.campaign_events(campaign_id,type,origin,visit_key,occurred_at) values(c.id,p_type,'LIVE_DEMO',p_visit,t);
 return 'RECORDED';
end;$$;
revoke all on function public.record_campaign_event(text,text,text) from public,anon,authenticated;
grant execute on function public.record_campaign_event(text,text,text) to service_role;
create function public.campaign_indicators(p_owner uuid) returns jsonb language sql security invoker set search_path='' as $$
 with owned as (select c.* from public.campaigns c join public.restaurants r on r.id=c.restaurant_id where r.owner_id=p_owner),
 totals as(select count(*) filter(where activated_at is not null) as n,min(activated_at) as first,max(confirmed_at) as confirmed from owned),
 origins as(select unnest(array['LIVE_DEMO','SYNTHETIC']) as origin),
 counts as(select o.origin,count(e.id) filter(where e.type='VIEW') as views,count(e.id) filter(where e.type='COMER_FORA_INTEREST') as interest,count(e.id) filter(where e.type='RETURN_INTENT') as returns from origins o left join public.campaign_events e on e.origin=o.origin and e.campaign_id in(select id from owned) group by o.origin)
 select jsonb_build_object('campaignsActivated',totals.n,'firstActivatedAt',totals.first,'disclosureConfirmedAt',totals.confirmed,'secondsToFirstActivation',case when totals.first is null then null else greatest(0,extract(epoch from totals.first-(select onboarding_completed_at from public.restaurants where owner_id=p_owner))) end,'byOrigin',(select jsonb_agg(jsonb_build_object('origin',origin,'views',views,'comerForaInterest',interest,'returnIntent',returns,'interestRate',interest::numeric/nullif(views,0),'returnRate',returns::numeric/nullif(views,0))) from counts)) from totals;
$$;
revoke all on function public.campaign_indicators(uuid) from public,anon,authenticated;
grant execute on function public.campaign_indicators(uuid) to service_role;
notify pgrst,'reload schema';
commit;
