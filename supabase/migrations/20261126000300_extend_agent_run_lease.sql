begin;

-- Mantém assinatura, proprietário e concessões da RPC. Só amplia o teto do lease.
create or replace function public.reserve_agent_run(
  p_owner uuid, p_restaurant uuid, p_profile_version timestamptz, p_key uuid, p_guidelines text,
  p_limit integer, p_window_seconds integer, p_lease_seconds integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare profile public.restaurants%rowtype;
run public.agent_runs%rowtype;
now_at timestamptz;
begin
  if p_limit not between 1 and 100 or p_window_seconds not between 1 and 86400
    or p_lease_seconds not between 1 and 90 or p_key is null or pg_catalog.length(p_guidelines) not between 1 and 100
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

commit;
