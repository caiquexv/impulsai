begin;

-- Perfis antigos continuam sem confirmação quando o valor monetário é NULL.
alter table public.restaurants
  add column budget_undefined_declared boolean not null default false,
  add column dine_in_ticket_unknown_declared boolean not null default false,
  add constraint restaurants_declared_budget_check
    check (not budget_undefined_declared or budget_cents is null),
  add constraint restaurants_declared_dine_in_ticket_check
    check (not dine_in_ticket_unknown_declared or (dine_in <> 'NO' and dine_in_ticket_cents is null));

grant insert (budget_undefined_declared, dine_in_ticket_unknown_declared),
      update (budget_undefined_declared, dine_in_ticket_unknown_declared)
  on public.restaurants to authenticated;

notify pgrst, 'reload schema';

commit;
