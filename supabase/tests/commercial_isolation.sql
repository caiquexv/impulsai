-- Execute como administrador em banco local, após as duas migrations.
-- As alterações deste teste são revertidas.
begin;
insert into auth.users (id) values
  ('0a000000-0000-4000-9000-000000000001'),
  ('0b000000-0000-4000-9000-000000000002');

set local role authenticated;
select set_config('request.jwt.claim.sub', '0a000000-0000-4000-9000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-9000-000000000001"}', true);
insert into public.restaurants (partner_id, name, category, comer_fora, dine_in, budget_cents)
  values ('bistro-da-vila', 'Bistrô da Vila', 'Italiana', 'YES', 'YES', 0);
select set_config('test.restaurant_a', (select id::text from public.restaurants), true);

do $$
begin
  begin
    insert into public.restaurants (name, category, comer_fora, dine_in) values ('Duplicado', 'Italiana', 'YES', 'YES');
    raise exception 'Perfil duplicado aceito';
  exception when unique_violation then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '0b000000-0000-4000-9000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"0b000000-0000-4000-9000-000000000002"}', true);
insert into public.restaurants (partner_id, name, category, comer_fora, dine_in)
  values ('bistro-da-vila', 'Bistrô da Vila', 'Italiana', 'YES', 'YES');

select set_config('request.jwt.claim.sub', '0a000000-0000-4000-9000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-9000-000000000001"}', true);
update public.restaurants set name = 'Nome alterado por A' where id::text = current_setting('test.restaurant_a');

select set_config('request.jwt.claim.sub', '0b000000-0000-4000-9000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"0b000000-0000-4000-9000-000000000002"}', true);

do $$
begin
  if (select count(*) from public.restaurants) <> 1
    or not exists (select 1 from public.restaurants where name = 'Bistrô da Vila'
      and id::text <> current_setting('test.restaurant_a') and budget_cents is null
      and source = 'SIMULATED_PARTNER' and imported_context->>'name' = 'Bistrô da Vila')
    or exists (select 1 from public.restaurants where id::text = current_setting('test.restaurant_a'))
    then raise exception 'Sessão B consegue acessar perfil de A ou sua cópia está incorreta'; end if;
  update public.restaurants set name = 'Mudança indevida' where id::text = current_setting('test.restaurant_a');
  if found then raise exception 'Sessão B conseguiu editar o perfil de A'; end if;
  if (select count(*) from public.demo_partner_restaurants) <> 6
    or not exists (select 1 from public.demo_partner_restaurants where id = 'bistro-da-vila' and name = 'Bistrô da Vila')
    then raise exception 'Catálogo inesperado'; end if;
  begin
    update public.demo_partner_restaurants set name = 'Adulterado' where id = 'bistro-da-vila';
    raise exception 'Catálogo editável';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.restaurants set imported_context = '{}'::jsonb;
    raise exception 'Snapshot adulterável';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.restaurants set owner_id = '0a000000-0000-4000-9000-000000000001';
    raise exception 'Proprietário adulterável';
  exception when insufficient_privilege then null;
  end;
  begin
    perform id from public.campaigns;
    raise exception 'Permissão antecipada em campanhas';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform id from public.restaurants;
    raise exception 'Acesso anônimo a perfil';
  exception when insufficient_privilege then null;
  end;
  begin
    perform id from public.demo_partner_restaurants;
    raise exception 'Acesso anônimo ao catálogo';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
