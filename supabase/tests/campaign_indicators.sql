-- Execute somente em banco isolado após todas as migrations, inclusive 20261127000100. O teste é revertido.
begin;
insert into auth.users(id) values
  ('a4400000-0000-4000-9000-000000000001'), ('a4400000-0000-4000-9000-000000000002'), ('a4400000-0000-4000-9000-000000000003');
insert into public.restaurants(id,owner_id,name,category,comer_fora,dine_in,onboarding_completed_at) values
  ('a4400000-0000-4000-9000-000000000011','a4400000-0000-4000-9000-000000000001','Válido','Cafe','YES','YES','2026-11-27T12:00:00Z'),
  ('a4400000-0000-4000-9000-000000000022','a4400000-0000-4000-9000-000000000002','Zero','Cafe','YES','YES','2026-11-27T12:00:00Z'),
  ('a4400000-0000-4000-9000-000000000033','a4400000-0000-4000-9000-000000000003','Fora de ordem','Cafe','YES','YES','2026-11-27T12:00:00Z');
insert into public.campaigns(id,restaurant_id,content,objective,budget_cents,starts_at,ends_at,state,activated_at) values
  ('a4400000-0000-4000-9000-000000000111','a4400000-0000-4000-9000-000000000011','{"kind":"ORGANIC"}','Divulgar',0,'2026-11-27T12:00:00Z','2026-12-27T12:00:00Z','ACTIVE','2026-11-27T13:30:00Z'),
  ('a4400000-0000-4000-9000-000000000112','a4400000-0000-4000-9000-000000000011','{"kind":"ORGANIC"}','Divulgar',0,'2026-11-27T12:00:00Z','2026-12-27T12:00:00Z','DRAFT',null),
  ('a4400000-0000-4000-9000-000000000222','a4400000-0000-4000-9000-000000000022','{"kind":"ORGANIC"}','Divulgar',0,'2026-11-27T12:00:00Z','2026-12-27T12:00:00Z','ACTIVE','2026-11-27T12:00:00Z'),
  ('a4400000-0000-4000-9000-000000000333','a4400000-0000-4000-9000-000000000033','{"kind":"ORGANIC"}','Divulgar',0,'2026-11-27T12:00:00Z','2026-12-27T12:00:00Z','ACTIVE','2026-11-27T11:00:00Z');
insert into public.campaign_events(campaign_id,type,origin,visit_key) values
  ('a4400000-0000-4000-9000-000000000111','VIEW','LIVE_DEMO','v1'),
  ('a4400000-0000-4000-9000-000000000111','VIEW','LIVE_DEMO','v2'),
  ('a4400000-0000-4000-9000-000000000111','RETURN_INTENT','LIVE_DEMO','v1'),
  ('a4400000-0000-4000-9000-000000000222','VIEW','LIVE_DEMO','outro');

set local role service_role;
do $$
declare
  valid jsonb := public.campaign_indicators('a4400000-0000-4000-9000-000000000001');
  zero jsonb := public.campaign_indicators('a4400000-0000-4000-9000-000000000002');
  reversed jsonb := public.campaign_indicators('a4400000-0000-4000-9000-000000000003');
  nobody jsonb := public.campaign_indicators(gen_random_uuid());
begin
  -- Timestamps válidos: diferença real, em segundos.
  if (valid->>'secondsToFirstActivation')::numeric <> 5400 then raise exception 'valid interval: %', valid; end if;
  if (valid->>'campaignsActivated')::int <> 1 then raise exception 'activated count'; end if;
  -- Zero legítimo é preservado.
  if (zero->>'secondsToFirstActivation')::numeric <> 0 then raise exception 'legit zero: %', zero; end if;
  -- Ativação anterior ao onboarding não vira zero.
  if reversed->'secondsToFirstActivation' <> 'null'::jsonb then raise exception 'reversed must be null: %', reversed; end if;
  -- Sem restaurante/ativação: indisponível, nunca zero.
  if nobody->'secondsToFirstActivation' <> 'null'::jsonb or nobody->'firstActivatedAt' <> 'null'::jsonb then raise exception 'missing must be null: %', nobody; end if;
  -- Somente LIVE_DEMO, contagens e taxas inalteradas e isoladas por proprietário.
  if jsonb_array_length(valid->'byOrigin') <> 1 or valid->'byOrigin'->0->>'origin' <> 'LIVE_DEMO' then raise exception 'origins: %', valid; end if;
  if (valid->'byOrigin'->0->>'views')::int <> 2 or (valid->'byOrigin'->0->>'returnIntent')::int <> 1 then raise exception 'counts: %', valid; end if;
  if (valid->'byOrigin'->0->>'returnRate')::numeric <> 0.5 then raise exception 'rate: %', valid; end if;
  if (nobody->'byOrigin'->0->>'views')::int <> 0 or nobody->'byOrigin'->0->'interestRate' <> 'null'::jsonb then raise exception 'empty owner: %', nobody; end if;
end;
$$;

set local role authenticated;
do $$begin
  begin perform public.campaign_indicators('a4400000-0000-4000-9000-000000000001'); raise exception 'authenticated executed';
  exception when insufficient_privilege then null; end;
end;$$;
rollback;
