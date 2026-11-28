begin;

create schema restaurant_internal;

create table public.demo_partner_restaurants (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(id) <= 64),
  name text not null,
  category text not null,
  delivery_partner boolean not null,
  comer_fora text not null check (comer_fora in ('YES', 'NO', 'UNKNOWN')),
  dine_in text not null check (dine_in in ('YES', 'NO', 'UNKNOWN')),
  delivery_ticket_cents integer check (delivery_ticket_cents >= 0),
  summary text not null,
  gaps text[] not null default '{}',
  history jsonb check (history is null or jsonb_typeof(history) = 'object'),
  scenario_version integer not null check (scenario_version > 0),
  synthetic boolean not null default true check (synthetic)
);

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  source text not null default 'MANUAL' check (source in ('MANUAL', 'SIMULATED_PARTNER')),
  partner_id text references public.demo_partner_restaurants(id),
  imported_at timestamptz,
  imported_context jsonb,
  name text not null check (char_length(btrim(name)) between 2 and 100),
  category text not null check (char_length(btrim(category)) between 2 and 80),
  delivery_ticket_cents integer check (delivery_ticket_cents >= 0),
  dine_in_ticket_cents integer check (dine_in_ticket_cents >= 0),
  comer_fora text not null check (comer_fora in ('YES', 'NO', 'UNKNOWN')),
  dine_in text not null check (dine_in in ('YES', 'NO', 'UNKNOWN')),
  goal text not null default '' check (length(goal) <= 240),
  difficulties text not null default '' check (length(difficulties) <= 800),
  low_demand text not null default '' check (length(low_demand) <= 240),
  notes text not null default '' check (length(notes) <= 800),
  budget_cents integer check (budget_cents >= 0),
  benefits text not null default '' check (length(benefits) <= 500),
  restrictions text not null default '' check (length(restrictions) <= 500),
  onboarding_completed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  check (
    (source = 'MANUAL' and partner_id is null and imported_at is null and imported_context is null)
    or (source = 'SIMULATED_PARTNER' and partner_id is not null and imported_at is not null
        and imported_context is not null and jsonb_typeof(imported_context) = 'object')
  )
);

create function restaurant_internal.prepare_restaurant() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := statement_timestamp();
  if tg_op = 'INSERT' and new.partner_id is not null then
    select to_jsonb(partner) into new.imported_context
      from public.demo_partner_restaurants partner
      where partner.id = new.partner_id and partner.synthetic;
    if not found then
      raise exception 'Synthetic partner not found' using errcode = '23503';
    end if;
    new.source := 'SIMULATED_PARTNER';
    new.imported_at := statement_timestamp();
  end if;
  return new;
end;
$$;

create trigger prepare_restaurant before insert or update on public.restaurants
  for each row execute function restaurant_internal.prepare_restaurant();

create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  objective text not null,
  status text not null check (status in ('RUNNING', 'COMPLETED', 'FAILED')),
  idempotency_key text not null,
  diagnosis jsonb check (diagnosis is null or jsonb_typeof(diagnosis) = 'object'),
  strategy jsonb check (strategy is null or jsonb_typeof(strategy) = 'object'),
  plans jsonb check (plans is null or jsonb_typeof(plans) = 'object'),
  guidelines_version text not null,
  tool_summary jsonb not null default '[]' check (jsonb_typeof(tool_summary) = 'array'),
  error_code text,
  created_at timestamptz not null default now(),
  unique (restaurant_id, idempotency_key),
  unique (id, restaurant_id)
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  agent_run_id uuid,
  slug text not null unique default gen_random_uuid()::text,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  objective text not null,
  benefit text,
  budget_cents integer not null check (budget_cents >= 0),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  state text not null default 'DRAFT' check (state in ('DRAFT', 'ACTIVE', 'ENDED')),
  version integer not null default 1 check (version > 0),
  activated_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users(id) on delete cascade,
  ended_at timestamptz,
  ended_by uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (id, restaurant_id),
  foreign key (agent_run_id, restaurant_id) references public.agent_runs(id, restaurant_id) on delete cascade,
  foreign key (restaurant_id, confirmed_by) references public.restaurants(id, owner_id) on delete cascade,
  foreign key (restaurant_id, ended_by) references public.restaurants(id, owner_id) on delete cascade,
  check ((state = 'DRAFT') = (activated_at is null)),
  check ((state = 'ENDED') = (ended_at is not null)),
  check ((confirmed_at is null) = (confirmed_by is null)),
  check ((ended_at is null) = (ended_by is null)),
  check (confirmed_at is null or (activated_at is not null and confirmed_at >= activated_at)),
  check (ended_at is null or ended_at >= activated_at)
);

create index campaigns_restaurant_window_idx on public.campaigns(restaurant_id, starts_at, ends_at);

create table public.campaign_approvals (
  campaign_id uuid not null,
  campaign_version integer not null check (campaign_version > 0),
  restaurant_id uuid not null,
  owner_id uuid not null,
  approved_at timestamptz not null default now(),
  primary key (campaign_id, campaign_version),
  foreign key (campaign_id, restaurant_id) references public.campaigns(id, restaurant_id) on delete cascade,
  foreign key (restaurant_id, owner_id) references public.restaurants(id, owner_id) on delete cascade
);

create table public.campaign_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  type text not null check (type in ('VIEW', 'COMER_FORA_INTEREST', 'RETURN_INTENT')),
  origin text not null check (origin in ('LIVE_DEMO', 'SYNTHETIC')),
  visit_key text not null check (length(visit_key) between 1 and 128),
  occurred_at timestamptz not null default now(),
  unique (campaign_id, origin, visit_key, type)
);

create index campaign_events_cohort_idx on public.campaign_events(campaign_id, origin, occurred_at);

alter table public.demo_partner_restaurants enable row level security;
alter table public.restaurants enable row level security;
alter table public.agent_runs enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_approvals enable row level security;
alter table public.campaign_events enable row level security;

revoke all on public.demo_partner_restaurants, public.restaurants, public.agent_runs,
  public.campaigns, public.campaign_approvals, public.campaign_events from public, anon, authenticated;

grant select on public.demo_partner_restaurants, public.restaurants to authenticated;
grant insert (partner_id, name, category, delivery_ticket_cents, dine_in_ticket_cents,
  comer_fora, dine_in, goal, difficulties, low_demand, notes, budget_cents, benefits, restrictions)
  on public.restaurants to authenticated;
grant update (name, category, delivery_ticket_cents, dine_in_ticket_cents,
  comer_fora, dine_in, goal, difficulties, low_demand, notes, budget_cents, benefits, restrictions)
  on public.restaurants to authenticated;

create policy read_demo_catalog on public.demo_partner_restaurants
  for select to authenticated using (synthetic and (select auth.uid()) is not null);
create policy read_own_restaurant on public.restaurants
  for select to authenticated using (owner_id = (select auth.uid()));
create policy create_own_restaurant on public.restaurants
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy update_own_restaurant on public.restaurants
  for update to authenticated using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

commit;
