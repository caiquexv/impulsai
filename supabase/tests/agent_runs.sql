-- Execute somente em banco isolado após as migrations do agente. O teste é revertido.
begin;

insert into auth.users(id) values ('a4400000-0000-4000-9000-000000000001'), ('a4400000-0000-4000-9000-000000000002');
insert into public.restaurants(id, owner_id, name, category, comer_fora, dine_in) values
  ('a4400000-0000-4000-9000-000000000011','a4400000-0000-4000-9000-000000000001','Cenário A','Café','YES','YES'),
  ('a4400000-0000-4000-9000-000000000022','a4400000-0000-4000-9000-000000000002','Cenário B','Café','NO','UNKNOWN');

create function pg_temp.reject_test_completion() returns trigger language plpgsql as $$
begin
  if new.status = 'COMPLETED' and new.strategy->>'objective' = 'Falha após inserção' then
    raise exception 'Forçar rollback do rascunho' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger reject_test_completion before update on public.agent_runs
  for each row execute function pg_temp.reject_test_completion();

set local role service_role;
do $$
declare oa constant uuid := 'a4400000-0000-4000-9000-000000000001';
  ob constant uuid := 'a4400000-0000-4000-9000-000000000002';
  ra constant uuid := 'a4400000-0000-4000-9000-000000000011';
  rb constant uuid := 'a4400000-0000-4000-9000-000000000022';
  ka constant uuid := 'a4400000-0000-4000-9000-000000000031';
  kb constant uuid := 'a4400000-0000-4000-9000-000000000032';
  kc constant uuid := 'a4400000-0000-4000-9000-000000000033';
  version_a timestamptz;
  version_b timestamptz;
  one uuid;
  two uuid;
  three uuid;
  result constant jsonb := '{"diagnosis":{"summary":"fixture","opportunities":["Orientar visitantes"],"gaps":[],"evidence":[{"kind":"DECLARED","ref":"profile.comer_fora","statement":"YES"}]},"strategy":{"primary":"S02","complementary":[],"objective":"Divulgar","rationale":"Participação declarada"},"plans":{"actions":[{"action":"Orientar verbalmente","responsible":"OWNER","channel":"Salão","timing":"A confirmar","prerequisites":[],"indicator":"Dúvidas recebidas","plannedCostCents":null}],"reviewCriterion":"Revisar dúvidas","followUpQuestions":[],"outcome":null}}';
  draft constant jsonb := '{"content":{"kind":"ORGANIC","title":"Conheça o Comer Fora","message":"Pergunte à equipe sobre a modalidade.","targetAudience":"Visitantes do salão","callToAction":"COMER_FORA_INTEREST","placement":"Canal a confirmar","staffGuidance":"Revisar antes de divulgar","promotionProposal":null,"pendingConfirmations":["Vigência","Recursos e capacidade de execução"]},"startsAt":"2026-11-29T02:59:59.000Z","endsAt":"2026-11-30T02:59:59.000Z"}';
begin
  select updated_at into version_a from public.restaurants where id = ra;
  select updated_at into version_b from public.restaurants where id = rb;
  if public.reserve_agent_run(ob,ra,version_a,ka,'fixture',3,600,45)->>'state' <> 'PROFILE_REQUIRED' then
    raise exception 'Reserva aceitou proprietário alheio';
  end if;
  one := (public.reserve_agent_run(oa,ra,version_a,ka,'fixture',3,600,45)->>'runId')::uuid;
  if one is null or (public.reserve_agent_run(oa,ra,version_a,ka,'fixture',3,600,45)->>'runId')::uuid is distinct from one
    or public.reserve_agent_run(oa,ra,version_a,kb,'fixture',3,600,45)->>'state' <> 'RUNNING'
    or public.reserve_agent_run(oa,ra,version_a,ka,'outra-versao',3,600,45)->>'state' <> 'IDEMPOTENCY_CONFLICT'
  then raise exception 'Idempotência ou exclusão por restaurante falhou'; end if;
  if public.reserve_agent_provider_call(ob,one,10,200,2) <> 'PROFILE_REQUIRED'
    or public.complete_agent_run(ob,one,'save_diagnosis',result,null) <> 'PROFILE_REQUIRED'
    or public.fail_agent_run(ob,one,'PROVIDER_TIMEOUT') <> 'PROFILE_REQUIRED'
  then raise exception 'Acesso cruzado aceito em RPC'; end if;
  if public.reserve_agent_provider_call(oa,one,10,200,2) <> 'RESERVED' then raise exception 'Reserva de chamada falhou'; end if;
  if public.reserve_agent_provider_call(oa,one,1,200,2) <> 'RATE_LIMITED'
    or public.reserve_agent_provider_call(oa,one,10,1,2) <> 'RATE_LIMITED' then raise exception 'Cota global não imposta'; end if;
  if public.reserve_agent_provider_call(oa,one,10,200,2) <> 'RESERVED'
    or public.reserve_agent_provider_call(oa,one,10,200,2) <> 'INVALID_TOOL_OUTPUT' then raise exception 'Limite por execução falhou'; end if;
  begin
    perform public.complete_agent_run(oa,one,'create_campaign_draft',result,draft || '{"endsAt":"2026-11-26T10:00:00Z"}');
    raise exception 'Janela inválida aceita';
  exception when check_violation then null;
  end;
  begin
    perform public.complete_agent_run(oa,one,'create_campaign_draft',
      jsonb_set(result, '{strategy,objective}', '"Falha após inserção"'),draft);
    raise exception 'Falha de finalização deveria reverter todo o rascunho';
  exception when check_violation then null;
  end;
  if not exists(select 1 from public.agent_runs where id = one and status = 'RUNNING' and diagnosis is null)
    or exists(select 1 from public.campaigns where agent_run_id = one) then raise exception 'Gravação parcial'; end if;
  if public.complete_agent_run(oa,one,'create_campaign_draft',result,draft) <> 'COMPLETED' then raise exception 'Finalização falhou'; end if;
  if public.complete_agent_run(oa,one,'create_campaign_draft',result,draft) <> 'COMPLETED'
    or public.fail_agent_run(oa,one,'PERSISTENCE_FAILED') <> 'COMPLETED' then raise exception 'Finalização idempotente falhou'; end if;
  if (select count(*) from public.campaigns where agent_run_id = one and state = 'DRAFT' and version = 1
      and benefit is null and budget_cents = 0 and activated_at is null and confirmed_at is null
      and starts_at = '2026-11-28T23:59:59-03:00'::timestamptz
      and ends_at = '2026-11-29T23:59:59-03:00'::timestamptz) <> 1
  then raise exception 'Campos de rascunho incorretos'; end if;
  if not exists(select 1 from public.agent_runs where id = one
    and plans->'actions'->0->'plannedCostCents' = 'null'::jsonb)
    or not exists(select 1 from public.campaigns where agent_run_id = one
      and content->'promotionProposal' = 'null'::jsonb
      and content->'pendingConfirmations' ? 'Vigência')
  then raise exception 'Custo pendente ou contrato compatível perdido'; end if;
  if public.reserve_agent_run(oa,ra,version_a,kb,'fixture',1,600,45)->>'state' <> 'RATE_LIMITED' then
    raise exception 'Cota por proprietário não imposta';
  end if;

  two := (public.reserve_agent_run(ob,rb,version_b,ka,'fixture',3,600,45)->>'runId')::uuid;
  if public.reserve_agent_provider_call(ob,two,10,200,2) <> 'RESERVED'
    or public.complete_agent_run(ob,two,'create_campaign_draft',result,draft) <> 'INVALID_TOOL_OUTPUT'
    or public.complete_agent_run(ob,two,'save_diagnosis',result,null) <> 'COMPLETED'
    or exists(select 1 from public.campaigns where agent_run_id = two)
  then raise exception 'Diagnóstico ou trava comercial incorreta'; end if;

  three := (public.reserve_agent_run(oa,ra,version_a,kb,'fixture',3,600,45)->>'runId')::uuid;
  if public.reserve_agent_provider_call(oa,three,10,200,2) <> 'RESERVED' then raise exception 'Reserva para mudança falhou'; end if;
  -- O trigger usa statement_timestamp, igual neste bloco DO. Simular o fim de outro statement.
  update public.agent_runs set profile_updated_at = version_a - interval '1 second' where id = three;
  if public.complete_agent_run(oa,three,'create_campaign_draft',result,draft) <> 'PROFILE_CHANGED'
    or public.reserve_agent_provider_call(oa,three,10,200,2) <> 'PROFILE_CHANGED'
    or exists(select 1 from public.campaigns where agent_run_id = three)
  then raise exception 'Execução obsoleta conseguiu gravar'; end if;
  perform public.fail_agent_run(oa,three,'PROFILE_CHANGED');

  three := (public.reserve_agent_run(oa,ra,version_a,kc,'fixture',3,600,45)->>'runId')::uuid;
  perform public.reserve_agent_provider_call(oa,three,10,200,2);
  update public.agent_runs set lease_until = clock_timestamp() - interval '1 second' where id = three;
  if public.complete_agent_run(oa,three,'save_diagnosis',result,null) <> 'PROVIDER_TIMEOUT' then raise exception 'Lease expirado permitiu finalizar'; end if;
  if public.reserve_agent_run(oa,ra,version_a,kc,'fixture',4,600,45)->>'state' <> 'FAILED' then raise exception 'Reserva expirou sem reconciliar'; end if;
  if not exists(select 1 from public.agent_runs where id = three and error_code = 'PROVIDER_TIMEOUT') then raise exception 'Código de timeout ausente'; end if;

  if public.reserve_agent_run(ob,rb,version_b,kb,'fixture',3,600,91)->>'state' <> 'PERSISTENCE_FAILED' then
    raise exception 'Lease acima do teto aceito';
  end if;
  three := (public.reserve_agent_run(ob,rb,version_b,kb,'fixture',3,600,90)->>'runId')::uuid;
  if three is null or not exists (
    select 1 from public.agent_runs where id = three and lease_until - created_at = interval '90 seconds'
  ) or public.reserve_agent_run(ob,rb,version_b,kb,'fixture',3,600,90)->>'state' <> 'RUNNING' then
    raise exception 'Lease de noventa segundos ou idempotência incorreta';
  end if;
  if public.reserve_agent_provider_call(ob,three,10,200,2) <> 'RESERVED'
    or public.fail_agent_run(ob,three,'PROVIDER_TIMEOUT') <> 'FAILED'
    or public.complete_agent_run(ob,three,'save_diagnosis',result,null) <> 'PERSISTENCE_FAILED'
    or exists(select 1 from public.campaigns where agent_run_id = three)
  then raise exception 'Finalização tardia após timeout'; end if;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a4400000-0000-4000-9000-000000000001', true);
do $$
begin
  if (select count(*) from public.agent_runs) <> 3 or (select count(*) from public.campaigns) <> 1 then
    raise exception 'Isolamento da leitura falhou';
  end if;
  begin
    perform public.reserve_agent_run(null,null,null,null,null,3,600,90);
    raise exception 'Reserva privilegiada disponível ao proprietário';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.fail_agent_run(null,null,'PROVIDER_TIMEOUT');
    raise exception 'RPC privilegiada disponível ao proprietário';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.agent_runs set status = 'COMPLETED';
    raise exception 'Gravação direta de execução permitida';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.campaigns set state = 'ACTIVE';
    raise exception 'Ativação direta permitida';
  exception when insufficient_privilege then null;
  end;
end;
$$;
set local role anon;
do $$
begin
  begin
    perform id from public.agent_runs;
    raise exception 'Leitura da execução anônima permitida';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
