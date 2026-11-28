begin;
alter table public.campaigns add column reviewed_profile_updated_at timestamptz, add column final_terms jsonb check(final_terms is null or jsonb_typeof(final_terms)='object');
alter table public.campaign_approvals add column idempotency_key uuid, add column confirmations jsonb check(confirmations is null or jsonb_typeof(confirmations)='object');
create unique index campaign_approval_request on public.campaign_approvals(owner_id,idempotency_key) where idempotency_key is not null;
grant select,update on public.campaigns to service_role;
grant select,insert on public.campaign_approvals to service_role;
grant select on public.campaign_approvals to authenticated;
create policy read_owned_approvals on public.campaign_approvals for select to authenticated using(owner_id=(select auth.uid()));
create function public.manage_campaign(p_owner uuid,p_campaign uuid,p_version integer,p_operation text,p_payload jsonb,p_key uuid default null,p_profile_version timestamptz default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.restaurants%rowtype; c public.campaigns%rowtype; a public.campaign_approvals%rowtype; t timestamptz:=clock_timestamp(); v_start timestamptz; v_end timestamptz; terms jsonb; required_types text[]; exp bigint; v_content jsonb;
begin
 select rr.* into r from public.restaurants rr join public.campaigns cc on cc.restaurant_id=rr.id where cc.id=p_campaign and rr.owner_id=p_owner for update of rr;
 if not found then return jsonb_build_object('ok',false,'code','NOT_FOUND'); end if;
 select * into c from public.campaigns where id=p_campaign for update;
 t:=clock_timestamp();
 if p_operation='approve' and p_key is not null then
  select * into a from public.campaign_approvals where owner_id=p_owner and idempotency_key=p_key;
  if found then
   if a.campaign_id<>c.id or a.campaign_version<>p_version then return jsonb_build_object('ok',false,'code','IDEMPOTENCY_CONFLICT'); end if;
   return jsonb_build_object('ok',true,'data',jsonb_build_object('version',c.version,'state',c.state,'slug',c.slug,'at',a.approved_at));
  end if;
 end if;
 if c.version is distinct from p_version then return jsonb_build_object('ok',false,'code',case when p_operation='approve' then 'VERSION_MISMATCH' else 'VERSION_CONFLICT' end); end if;
 if p_operation in ('save','approve') and p_profile_version is distinct from r.updated_at then return jsonb_build_object('ok',false,'code','PROFILE_CHANGED'); end if;
 if p_operation='save' then
  if c.state<>'DRAFT' then return jsonb_build_object('ok',false,'code','NOT_EDITABLE'); end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' or not (p_payload ?& array['title','message','placement','staffGuidance','startsAt','endsAt']) or (p_payload-array['title','message','placement','staffGuidance','startsAt','endsAt','finalTerms'])<>'{}'::jsonb then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED'); end if;
  if exists(select 1 from jsonb_each(p_payload-'finalTerms') x where jsonb_typeof(x.value)<>'string') or length(btrim(p_payload->>'title')) not between 1 and 160 or length(btrim(p_payload->>'message')) not between 1 and 500 or length(btrim(p_payload->>'placement')) not between 1 and 160 or length(btrim(p_payload->>'staffGuidance')) not between 1 and 500 then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED'); end if;
  begin v_start:=(p_payload->>'startsAt')::timestamptz; v_end:=(p_payload->>'endsAt')::timestamptz; exception when others then return jsonb_build_object('ok',false,'code','INVALID_WINDOW'); end;
  if v_end<=v_start then return jsonb_build_object('ok',false,'code','INVALID_WINDOW'); end if;
  terms:=case when p_payload ? 'finalTerms' then nullif(p_payload->'finalTerms','null'::jsonb) else c.final_terms end;
  if terms is not null and c.content->>'kind'<>'PROMOTIONAL_PROPOSAL' then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED');end if;
  v_content:=c.content||(p_payload-'startsAt'-'endsAt'-'finalTerms');
  if terms is not null then
   required_types:=array[case coalesce(terms->>'benefit',c.content->'promotionProposal'->>'benefit') when 'TASTING' then 'OTHER' else coalesce(terms->>'benefit',c.content->'promotionProposal'->>'benefit') end];
   if coalesce(terms->>'audience',c.content->'promotionProposal'->>'audience')='COMPANION' then required_types:=array_append(required_types,'COMPANION');elsif coalesce(terms->>'audience',c.content->'promotionProposal'->>'audience')='RETURNING' then required_types:=array_append(required_types,'RETENTION');end if;
   v_content:=jsonb_set(v_content,'{promotionProposal}',(c.content->'promotionProposal')||jsonb_strip_nulls(jsonb_build_object('benefit',terms->>'benefit','audience',terms->>'audience','description',terms->>'description','benefitTypes',to_jsonb(required_types)))||case when jsonb_array_length(terms->'conditions')>0 then jsonb_build_object('proposedConditions',terms->'conditions') else '{}'::jsonb end);
  end if;
  update public.campaigns set content=v_content,final_terms=case when p_payload ? 'finalTerms' then nullif(p_payload->'finalTerms','null'::jsonb) else final_terms end, starts_at=v_start,ends_at=v_end,version=version+1,reviewed_profile_updated_at=r.updated_at where id=c.id returning * into c;
 elsif p_operation='approve' then
  if c.state<>'DRAFT' then return jsonb_build_object('ok',false,'code','NOT_EDITABLE'); end if;
  if p_key is null or (p_payload-'noIncrementalCost') is distinct from '{"accepted":true,"contentReviewed":true,"resourcesConfirmed":true,"windowReviewed":true}'::jsonb then return jsonb_build_object('ok',false,'code','PENDING_CONFIRMATIONS'); end if;
  if r.comer_fora<>'YES' or r.dine_in<>'YES' then return jsonb_build_object('ok',false,'code','NOT_ELIGIBLE'); end if;
  if c.reviewed_profile_updated_at is null or c.reviewed_profile_updated_at<>r.updated_at then return jsonb_build_object('ok',false,'code','PROFILE_CHANGED'); end if;
  if c.budget_cents<>0 or c.benefit is not null then return jsonb_build_object('ok',false,'code','PENDING_CONFIRMATIONS'); end if;
  if c.content->>'kind'='ORGANIC' then
   if c.content->'promotionProposal' is distinct from 'null'::jsonb or p_payload->'noIncrementalCost' is distinct from 'true'::jsonb or c.final_terms is not null then return jsonb_build_object('ok',false,'code','PENDING_CONFIRMATIONS'); end if;
  elsif c.content->>'kind'='PROMOTIONAL_PROPOSAL' then
   terms:=c.final_terms;
   if terms is null or terms->'conditionsConfirmed' is distinct from 'true'::jsonb or terms->>'benefit' is distinct from c.content->'promotionProposal'->>'benefit' or terms->>'audience' is distinct from c.content->'promotionProposal'->>'audience' then return jsonb_build_object('ok',false,'code','PENDING_CONFIRMATIONS'); end if;
   if not (terms ?& array['description','conditions','days','unitCostCents','maxRedemptions','additionalCostCents','budgetCents']) then return jsonb_build_object('ok',false,'code','PENDING_CONFIRMATIONS');end if;
   if exists(select 1 from unnest(array['description','unitCostCents','maxRedemptions','additionalCostCents','budgetCents']) k where terms->k='null'::jsonb) or terms->'conditions'='[]'::jsonb or terms->'days'='[]'::jsonb then return jsonb_build_object('ok',false,'code','PENDING_CONFIRMATIONS');end if;
   if jsonb_typeof(terms->'description')<>'string' or length(btrim(terms->>'description')) not between 1 and 500 or jsonb_typeof(terms->'conditions')<>'array' or jsonb_typeof(terms->'days')<>'array' then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED');end if;
   if jsonb_array_length(terms->'conditions') not between 1 and 4 or exists(select 1 from jsonb_array_elements(terms->'conditions') x where jsonb_typeof(x)<>'string' or length(btrim(x#>>'{}')) not between 1 and 500) or jsonb_array_length(terms->'days') not between 1 and 7 or exists(select 1 from jsonb_array_elements_text(terms->'days') x where x !~ '^[0-6]$') then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED');end if;
   if exists(select 1 from unnest(array['unitCostCents','maxRedemptions','additionalCostCents','budgetCents']) k where jsonb_typeof(terms->k)<>'number' or (terms->>k) !~ '^[0-9]+$' or (terms->>k)::numeric>2147483647) or (terms->>'maxRedemptions')::numeric>1000000 then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED');end if;
   if (terms ? 'discountBps' and terms->>'benefit'<>'DISCOUNT') or (terms ? 'comboPriceCents' and terms->>'benefit'<>'COMBO') then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED');end if;
   if r.promotional_preferences->>'status' is distinct from 'DEFINED' or r.budget_cents is null or r.budget_cents=0 then return jsonb_build_object('ok',false,'code','NOT_ELIGIBLE'); end if;
   if (terms->>'benefit'='DISCOUNT' and (not (terms ? 'discountBps') or (terms->>'discountBps')::numeric not between 1 and 10000)) or (terms->>'benefit'='COMBO' and (not (terms ? 'comboPriceCents') or (terms->>'comboPriceCents')::numeric<0)) then return jsonb_build_object('ok',false,'code','PENDING_CONFIRMATIONS');end if;
   required_types:=array[case terms->>'benefit' when 'TASTING' then 'OTHER' else terms->>'benefit' end];
   if terms->>'audience'='COMPANION' then required_types:=array_append(required_types,'COMPANION'); elsif terms->>'audience'='RETURNING' then required_types:=array_append(required_types,'RETENTION'); end if;
   if not ((r.promotional_preferences->'allowedBenefitTypes') ?& required_types) then return jsonb_build_object('ok',false,'code','NOT_ELIGIBLE'); end if;
   begin
    exp:=(terms->>'unitCostCents')::bigint*(terms->>'maxRedemptions')::bigint+(terms->>'additionalCostCents')::bigint;
    if exp is null or (terms->>'unitCostCents')::bigint<0 or (terms->>'maxRedemptions')::bigint<1 or (terms->>'additionalCostCents')::bigint<0 or exp>(terms->>'budgetCents')::bigint or (terms->>'budgetCents')::bigint>r.budget_cents then return jsonb_build_object('ok',false,'code','BUDGET_EXCEEDED'); end if;
   exception when others then return jsonb_build_object('ok',false,'code','VALIDATION_FAILED'); end;
  else return jsonb_build_object('ok',false,'code','VALIDATION_FAILED'); end if;
  if c.ends_at<=t or c.ends_at<=c.starts_at then return jsonb_build_object('ok',false,'code','INVALID_WINDOW'); end if;
  if exists(select 1 from public.campaigns x where x.restaurant_id=r.id and x.id<>c.id and x.state='ACTIVE' and x.starts_at<c.ends_at and x.ends_at>c.starts_at) then return jsonb_build_object('ok',false,'code','OVERLAP'); end if;
  insert into public.campaign_approvals(campaign_id,campaign_version,restaurant_id,owner_id,idempotency_key,approved_at,confirmations) values(c.id,c.version,r.id,p_owner,p_key,t,p_payload);
  update public.campaigns set state='ACTIVE',activated_at=t,budget_cents=case when final_terms is null then 0 else (final_terms->>'budgetCents')::integer end,benefit=case when final_terms is null then null else final_terms->>'description' end where id=c.id returning * into c;
 elsif p_operation='end' then
  if c.state='ENDED' then return jsonb_build_object('ok',true,'data',jsonb_build_object('version',c.version,'state',c.state,'slug',c.slug,'at',c.ended_at)); end if;
  if c.state<>'ACTIVE' then return jsonb_build_object('ok',false,'code','NOT_EDITABLE'); end if;
  update public.campaigns set state='ENDED',ended_at=t,ended_by=p_owner where id=c.id returning * into c;
 elsif p_operation='confirm' then
  if c.confirmed_at is null then
   if c.state<>'ACTIVE' or t<c.starts_at or t>=c.ends_at or r.comer_fora<>'YES' or r.dine_in<>'YES' or c.reviewed_profile_updated_at is distinct from r.updated_at or not exists(select 1 from public.campaign_approvals where campaign_id=c.id and campaign_version=c.version) then return jsonb_build_object('ok',false,'code','NOT_LIVE'); end if;
   update public.campaigns set confirmed_at=t,confirmed_by=p_owner where id=c.id returning * into c;
  end if;
 else return jsonb_build_object('ok',false,'code','VALIDATION_FAILED'); end if;
 return jsonb_build_object('ok',true,'data',jsonb_build_object('version',c.version,'state',c.state,'slug',c.slug,'at',case p_operation when 'approve' then c.activated_at when 'end' then c.ended_at when 'confirm' then c.confirmed_at else null end));
end;
$$;
revoke all on function public.manage_campaign(uuid,uuid,integer,text,jsonb,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.manage_campaign(uuid,uuid,integer,text,jsonb,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
