begin;

alter table public.agent_runs
  add column profile_updated_at timestamptz,
  add column lease_until timestamptz,
  add column finished_at timestamptz,
  add column provider_calls integer not null default 0 check (provider_calls between 0 and 2);

create unique index agent_runs_one_active_per_restaurant on public.agent_runs(restaurant_id)
  where status = 'RUNNING' and lease_until is not null;
create index agent_runs_restaurant_recent on public.agent_runs(restaurant_id, created_at desc);
create unique index campaigns_one_per_agent_run on public.campaigns(agent_run_id) where agent_run_id is not null;

create table restaurant_internal.agent_provider_calls (
  run_id uuid not null,
  attempt integer not null check (attempt between 1 and 2),
  reserved_at timestamptz not null,
  primary key (run_id, attempt)
);
create index agent_provider_calls_recent on restaurant_internal.agent_provider_calls(reserved_at);
alter table restaurant_internal.agent_provider_calls enable row level security;
revoke all on restaurant_internal.agent_provider_calls from public, anon, authenticated;
grant usage on schema restaurant_internal to service_role;
grant select, insert, delete on restaurant_internal.agent_provider_calls to service_role;
grant select, update on public.restaurants to service_role;
grant select, insert, update on public.agent_runs to service_role;
grant select, insert on public.campaigns to service_role;

grant select on public.agent_runs, public.campaigns to authenticated;
create policy read_owned_agent_runs on public.agent_runs for select to authenticated using (
  exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
);
create policy read_owned_campaigns on public.campaigns for select to authenticated using (
  exists (select 1 from public.restaurants r where r.id = restaurant_id and r.owner_id = (select auth.uid()))
);

create function public.reserve_agent_run(
  p_owner uuid, p_restaurant uuid, p_profile_version timestamptz, p_key uuid, p_guidelines text,
  p_limit integer, p_window_seconds integer, p_lease_seconds integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare profile public.restaurants%rowtype;
run public.agent_runs%rowtype;
now_at timestamptz;
begin
  if p_limit not between 1 and 100 or p_window_seconds not between 1 and 86400
    or p_lease_seconds not between 1 and 45 or p_key is null or pg_catalog.length(p_guidelines) not between 1 and 100
  then return jsonb_build_object('state','PERSISTENCE_FAILED'); end if;
  select * into profile from public.restaurants where id = p_restaurant and owner_id = p_owner for update;
  if not found then return jsonb_build_object('state','PROFILE_REQUIRED'); end if;
  now_at := clock_timestamp();
  update public.agent_runs set status = 'FAILED', error_code = 'PROVIDER_TIMEOUT', finished_at = now_at
    where restaurant_id = p_restaurant and status = 'RUNNING' and lease_until <= now_at;
  select * into run from public.agent_runs where restaurant_id = p_restaurant and idempotency_key = p_key::text;
  if found then
    if run.profile_updated_at is distinct from p_profile_version or run.guidelines_version <> p_guidelines then
      return jsonb_build_object('state','IDEMPOTENCY_CONFLICT');
    end if;
    return jsonb_build_object('state',run.status,'runId',run.id,'error',run.error_code);
  end if;
  if profile.updated_at is distinct from p_profile_version then return jsonb_build_object('state','PROFILE_CHANGED'); end if;
  if exists (select 1 from public.agent_runs where restaurant_id = p_restaurant and status = 'RUNNING' and lease_until > now_at) then
    return jsonb_build_object('state','RUNNING');
  end if;
  if (select count(*) from public.agent_runs where restaurant_id = p_restaurant
      and created_at > now_at - make_interval(secs => p_window_seconds)) >= p_limit then
    return jsonb_build_object('state','RATE_LIMITED');
  end if;
  insert into public.agent_runs(restaurant_id, objective, status, idempotency_key, guidelines_version, profile_updated_at, lease_until, created_at)
    values(p_restaurant, coalesce(nullif(profile.goal,''),'Definir prioridade comercial'), 'RUNNING', p_key::text, p_guidelines,
      profile.updated_at, now_at + make_interval(secs => p_lease_seconds), now_at) returning * into run;
  return jsonb_build_object('state','RESERVED','runId',run.id,'leaseUntil',run.lease_until);
end;
$$;

create function public.reserve_agent_provider_call(
  p_owner uuid, p_run uuid, p_minute_limit integer, p_day_limit integer, p_attempt_limit integer
) returns text language plpgsql security invoker set search_path = '' as $$
declare run public.agent_runs%rowtype;
version_at timestamptz;
now_at timestamptz;
begin
  if p_minute_limit not between 1 and 100 or p_day_limit not between 1 and 10000
    or p_attempt_limit not between 1 and 2 then return 'PERSISTENCE_FAILED'; end if;
  select r.updated_at into version_at from public.restaurants r join public.agent_runs a on a.restaurant_id = r.id
    where a.id = p_run and r.owner_id = p_owner for update of r;
  if not found then return 'PROFILE_REQUIRED'; end if;
  select * into run from public.agent_runs where id = p_run for update;
  if run.profile_updated_at is distinct from version_at then return 'PROFILE_CHANGED'; end if;
  if run.status <> 'RUNNING' or run.lease_until is null then return 'PERSISTENCE_FAILED'; end if;
  perform pg_advisory_xact_lock(714204, 1);
  now_at := clock_timestamp();
  if run.lease_until <= now_at then return 'PROVIDER_TIMEOUT'; end if;
  if run.provider_calls >= p_attempt_limit then return 'INVALID_TOOL_OUTPUT'; end if;
  delete from restaurant_internal.agent_provider_calls where reserved_at <= now_at - interval '24 hours';
  if (select count(*) from restaurant_internal.agent_provider_calls where reserved_at > now_at - interval '1 minute') >= p_minute_limit
    or (select count(*) from restaurant_internal.agent_provider_calls) >= p_day_limit then return 'RATE_LIMITED'; end if;
  insert into restaurant_internal.agent_provider_calls values (p_run, run.provider_calls + 1, now_at);
  update public.agent_runs set provider_calls = run.provider_calls + 1 where id = p_run;
  return 'RESERVED';
end;
$$;

create function public.complete_agent_run(p_owner uuid, p_run uuid, p_tool text, p_result jsonb, p_campaign jsonb)
returns text language plpgsql security invoker set search_path = '' as $$
declare profile public.restaurants%rowtype;
run public.agent_runs%rowtype;
now_at timestamptz;
begin
  select r.* into profile from public.restaurants r join public.agent_runs a on a.restaurant_id = r.id
    where a.id = p_run and r.owner_id = p_owner for update of r;
  if not found then return 'PROFILE_REQUIRED'; end if;
  select * into run from public.agent_runs where id = p_run for update;
  if run.status = 'COMPLETED' then return 'COMPLETED'; end if;
  now_at := clock_timestamp();
  if run.profile_updated_at is distinct from profile.updated_at then return 'PROFILE_CHANGED'; end if;
  if run.status <> 'RUNNING' or run.provider_calls < 1 or run.lease_until is null then return 'PERSISTENCE_FAILED'; end if;
  if run.lease_until <= now_at then return 'PROVIDER_TIMEOUT'; end if;
  if jsonb_typeof(p_result->'diagnosis') is distinct from 'object'
    or jsonb_typeof(p_result->'strategy') is distinct from 'object'
    or jsonb_typeof(p_result->'plans') is distinct from 'object' then return 'INVALID_TOOL_OUTPUT'; end if;
  if p_tool = 'create_campaign_draft' then
    if profile.comer_fora <> 'YES' or profile.dine_in <> 'YES'
      or jsonb_typeof(p_campaign->'content') is distinct from 'object' then return 'INVALID_TOOL_OUTPUT'; end if;
    insert into public.campaigns(restaurant_id, agent_run_id, content, objective, benefit, budget_cents, starts_at, ends_at, state, version)
      values(run.restaurant_id, run.id, p_campaign->'content', p_result->'strategy'->>'objective', null, 0,
        (p_campaign->>'startsAt')::timestamptz, (p_campaign->>'endsAt')::timestamptz, 'DRAFT', 1);
  elsif p_tool is distinct from 'save_diagnosis' or p_campaign is not null then
    return 'INVALID_TOOL_OUTPUT';
  end if;
  update public.agent_runs set diagnosis = p_result->'diagnosis', strategy = p_result->'strategy',
    plans = p_result->'plans', status = 'COMPLETED', finished_at = now_at, error_code = null,
    tool_summary = jsonb_build_array(jsonb_build_object('tool',p_tool,'status','COMPLETED','at',now_at))
    where id = p_run;
  return 'COMPLETED';
end;
$$;

create function public.fail_agent_run(p_owner uuid, p_run uuid, p_code text)
returns text language plpgsql security invoker set search_path = '' as $$
declare result text;
begin
  select a.status into result from public.agent_runs a join public.restaurants r on r.id = a.restaurant_id
    where a.id = p_run and r.owner_id = p_owner for update of a;
  if not found then return 'PROFILE_REQUIRED'; end if;
  if result <> 'RUNNING' then return result; end if;
  update public.agent_runs set status = 'FAILED', finished_at = clock_timestamp(), error_code = case
    when p_code in ('PROFILE_CHANGED','RATE_LIMITED','PROVIDER_UNAVAILABLE','PROVIDER_TIMEOUT','INVALID_TOOL_OUTPUT','PERSISTENCE_FAILED','CONFIGURATION_REQUIRED')
    then p_code else 'PERSISTENCE_FAILED' end where id = p_run;
  return 'FAILED';
end;
$$;

revoke execute on function public.reserve_agent_run(uuid,uuid,timestamptz,uuid,text,integer,integer,integer),
  public.reserve_agent_provider_call(uuid,uuid,integer,integer,integer), public.complete_agent_run(uuid,uuid,text,jsonb,jsonb),
  public.fail_agent_run(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.reserve_agent_run(uuid,uuid,timestamptz,uuid,text,integer,integer,integer),
  public.reserve_agent_provider_call(uuid,uuid,integer,integer,integer), public.complete_agent_run(uuid,uuid,text,jsonb,jsonb),
  public.fail_agent_run(uuid,uuid,text) to service_role;

notify pgrst, 'reload schema';
commit;
