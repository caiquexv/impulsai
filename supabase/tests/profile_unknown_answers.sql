-- Execute como administrador após as quatro migrations em banco local. O teste é revertido.
begin;

insert into auth.users (id) values
  ('0a000000-0000-4000-9000-000000000007'),
  ('0b000000-0000-4000-9000-000000000007');

set local role authenticated;
select set_config('request.jwt.claim.sub', '0a000000-0000-4000-9000-000000000007', true);
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-9000-000000000007"}', true);

insert into public.restaurants (
  name, category, comer_fora, dine_in, dine_in_ticket_cents, dine_in_ticket_unknown_declared,
  goal, difficulties, budget_cents, budget_undefined_declared, promotional_preferences
) values (
  'Restaurante T03.07', 'Café', 'UNKNOWN', 'YES', null, true,
  'Preciso de ajuda para definir o objetivo.', 'Ainda não identifiquei as dificuldades.', null, true,
  '{"status":"UNDEFINED","allowedBenefitTypes":[],"additionalDetails":null,"otherDescription":null}'
);
select set_config('test.unknown_answers_restaurant', (select id::text from public.restaurants), true);

update public.restaurants set restrictions = 'Somente no almoço';

do $$
begin
  if not exists (
    select 1 from public.restaurants
    where name = 'Restaurante T03.07' and comer_fora = 'UNKNOWN' and dine_in = 'YES'
      and dine_in_ticket_cents is null and dine_in_ticket_unknown_declared
      and goal = 'Preciso de ajuda para definir o objetivo.'
      and difficulties = 'Ainda não identifiquei as dificuldades.'
      and budget_cents is null and budget_undefined_declared
      and promotional_preferences = '{"status":"UNDEFINED","allowedBenefitTypes":[],"additionalDetails":null,"otherDescription":null}'::jsonb
      and restrictions = 'Somente no almoço'
  ) then raise exception 'T03.07 perdeu respostas declaradas após a edição'; end if;

  begin
    update public.restaurants set budget_cents = 0;
    raise exception 'Orçamento indefinido aceitou valor numérico';
  exception when check_violation then null;
  end;
  begin
    update public.restaurants set dine_in_ticket_cents = 0;
    raise exception 'Tíquete desconhecido aceitou valor numérico';
  exception when check_violation then null;
  end;
  begin
    update public.restaurants set dine_in = 'NO';
    raise exception 'Tíquete desconhecido foi aceito sem atendimento presencial';
  exception when check_violation then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '0b000000-0000-4000-9000-000000000007', true);
select set_config('request.jwt.claims', '{"sub":"0b000000-0000-4000-9000-000000000007"}', true);

do $$
begin
  if exists (select 1 from public.restaurants where id = current_setting('test.unknown_answers_restaurant')::uuid) then
    raise exception 'Segunda sessão conseguiu ler o perfil T03.07';
  end if;
  update public.restaurants set budget_undefined_declared = false, dine_in_ticket_unknown_declared = false
    where id = current_setting('test.unknown_answers_restaurant')::uuid;
  if found then raise exception 'Segunda sessão conseguiu alterar as declarações do perfil T03.07'; end if;
end;
$$;

rollback;
