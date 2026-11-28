-- Execute como administrador após as três migrations em um banco local. O teste é revertido.
begin;
insert into auth.users (id) values
  ('0a000000-0000-4000-9000-000000000001'),
  ('0b000000-0000-4000-9000-000000000002');

set local role authenticated;
select set_config('request.jwt.claim.sub', '0a000000-0000-4000-9000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-9000-000000000001"}', true);
insert into public.restaurants (partner_id, name, category, comer_fora, dine_in, benefits)
  values ('bistro-da-vila', 'Restaurante A', 'Italiana', 'YES', 'YES', 'Desconto de 10%');
select set_config('test.promotional_restaurant_a', (select id::text from public.restaurants), true);
select set_config('test.promotional_snapshot_a', (select imported_context::text from public.restaurants), true);

do $$
declare invalid_preferences jsonb;
begin
  if not exists (select 1 from public.restaurants where promotional_preferences is null and benefits = 'Desconto de 10%') then
    raise exception 'Texto anterior ou preferência nula não preservados';
  end if;

  foreach invalid_preferences in array array[
    'null', '{}', '[]',
    '{"status":"DEFINED","allowedBenefitTypes":null,"additionalDetails":null,"otherDescription":null}',
    '{"status":"DEFINED","allowedBenefitTypes":[],"additionalDetails":null,"otherDescription":null}',
    '{"status":"DEFINED","allowedBenefitTypes":["UNKNOWN"],"additionalDetails":null,"otherDescription":null}',
    '{"status":"DEFINED","allowedBenefitTypes":[["DISCOUNT"]],"additionalDetails":null,"otherDescription":null}',
    '{"status":"DEFINED","allowedBenefitTypes":["COURTESY","COURTESY"],"additionalDetails":null,"otherDescription":null}',
    '{"status":"DEFINED","allowedBenefitTypes":["OTHER"],"additionalDetails":null,"otherDescription":null}',
    '{"status":"DEFINED","allowedBenefitTypes":["OTHER"],"additionalDetails":null,"otherDescription":" \t\n "}',
    '{"status":"DEFINED","allowedBenefitTypes":["OTHER"],"additionalDetails":null,"otherDescription":"\u00a0\ufeff"}',
    '{"status":"DEFINED","allowedBenefitTypes":["COURTESY"],"additionalDetails":null,"otherDescription":"Degustação"}',
    '{"status":"NONE","allowedBenefitTypes":["DISCOUNT"],"additionalDetails":null,"otherDescription":null}',
    '{"status":"UNDEFINED","allowedBenefitTypes":[],"additionalDetails":"Desconto","otherDescription":null}',
    '{"status":"UNDEFINED","allowedBenefitTypes":[],"additionalDetails":null,"otherDescription":null,"publishAuthorized":true}'
  ]::jsonb[] loop
    begin
      update public.restaurants set promotional_preferences = invalid_preferences;
      raise exception 'Preferências inválidas aceitas';
    exception when check_violation then null;
    end;
  end loop;

  update public.restaurants set promotional_preferences =
    '{"status":"DEFINED","allowedBenefitTypes":["COURTESY","OTHER"],"additionalDetails":"Apenas no almoço","otherDescription":"Degustação"}';
  if not exists (select 1 from public.restaurants where benefits = 'Desconto de 10%'
    and imported_context = current_setting('test.promotional_snapshot_a')::jsonb
    and promotional_preferences->'allowedBenefitTypes' = '["COURTESY","OTHER"]'::jsonb) then
    raise exception 'Preferências, texto anterior ou histórico importado incorretos após edição';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '0b000000-0000-4000-9000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"0b000000-0000-4000-9000-000000000002"}', true);
insert into public.restaurants (partner_id, name, category, comer_fora, dine_in, promotional_preferences)
  values ('bistro-da-vila', 'Restaurante B', 'Italiana', 'YES', 'YES',
    '{"status":"NONE","allowedBenefitTypes":[],"additionalDetails":null,"otherDescription":null}');

do $$
begin
  if (select count(*) from public.restaurants) <> 1 or not exists (
    select 1 from public.restaurants where name = 'Restaurante B' and promotional_preferences->>'status' = 'NONE'
  ) then raise exception 'Sessão B acessou preferências de A ou perdeu sua própria seleção'; end if;

  update public.restaurants set promotional_preferences =
    '{"status":"UNDEFINED","allowedBenefitTypes":[],"additionalDetails":null,"otherDescription":null}'
    where id = current_setting('test.promotional_restaurant_a')::uuid;
  if found then raise exception 'Sessão B alterou preferências de A'; end if;

  update public.restaurants set promotional_preferences =
    '{"status":"UNDEFINED","allowedBenefitTypes":[],"additionalDetails":null,"otherDescription":null}';
  if not found then raise exception 'Sessão B não conseguiu editar seu próprio perfil'; end if;

  begin
    update public.restaurants set promotional_preferences = null, imported_context = '{}'::jsonb;
    raise exception 'Snapshot adulterado junto das preferências';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role anon;
do $$
begin
  begin
    update public.restaurants set promotional_preferences = null;
    raise exception 'Papel anon editou preferências';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
