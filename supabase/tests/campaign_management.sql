begin;
insert into auth.users(id) values('a4400000-0000-4000-9000-000000000001');
insert into public.restaurants(id,owner_id,name,category,comer_fora,dine_in) values('a4400000-0000-4000-9000-000000000011','a4400000-0000-4000-9000-000000000001','Teste','Cafe','YES','YES');
insert into public.campaigns(id,restaurant_id,content,objective,budget_cents,starts_at,ends_at) values('a4400000-0000-4000-9000-000000000021','a4400000-0000-4000-9000-000000000011','{"kind":"ORGANIC","promotionProposal":null}','Divulgar',0,now()-interval '1 minute',now()+interval '1 day');
set local role service_role;
do $$
declare o uuid:='a4400000-0000-4000-9000-000000000001';c uuid:='a4400000-0000-4000-9000-000000000021';k uuid:='a4400000-0000-4000-9000-000000000031'; v timestamptz; e jsonb; a jsonb:='{"accepted":true,"contentReviewed":true,"resourcesConfirmed":true,"windowReviewed":true,"noIncrementalCost":true}';
begin
 select updated_at into v from public.restaurants where owner_id=o;
 e:=jsonb_build_object('title','Conheça','message','Pergunte à equipe','placement','Caixa','staffGuidance','Orientar','startsAt',now()-interval '1 minute','endsAt',now()+interval '1 day');
 if public.manage_campaign(o,c,1,'save',e,null,v)->>'ok'<>'true' then raise exception 'save';end if;
 if public.manage_campaign(o,c,1,'save',e,null,v)->>'code'<>'VERSION_CONFLICT' then raise exception 'version';end if;
 if public.manage_campaign(o,c,2,'approve',a-'windowReviewed',k,v)->>'code'<>'PENDING_CONFIRMATIONS' then raise exception 'missing window confirmation';end if;
 if public.manage_campaign(o,c,2,'approve',a||'{"windowReviewed":false}',k,v)->>'code'<>'PENDING_CONFIRMATIONS' then raise exception 'false window confirmation';end if;
 if exists(select 1 from public.campaign_approvals where campaign_id=c) then raise exception 'approval on rejected confirmation';end if;
 if public.manage_campaign(o,c,2,'approve','{}',k,v)->>'code'<>'PENDING_CONFIRMATIONS' then raise exception 'human';end if;
 if public.manage_campaign(o,c,2,'approve',a,k,v-interval '1 second')->>'code'<>'PROFILE_CHANGED' then raise exception 'profile';end if;
 if public.manage_campaign(o,c,2,'approve',a,k,v)->>'ok'<>'true' then raise exception 'approve';end if;
 if not exists(select 1 from public.campaign_approvals where campaign_id=c and campaign_version=2 and confirmations->'windowReviewed'='true'::jsonb) then raise exception 'window audit';end if;
 if public.manage_campaign(o,c,1,'approve',a,k,v)->>'code'<>'IDEMPOTENCY_CONFLICT' then raise exception 'key reuse';end if;
 if public.manage_campaign(o,c,2,'save',e,null,v)->>'code'<>'NOT_EDITABLE' then raise exception 'active edit';end if;
 if public.manage_campaign(o,c,2,'approve',a,k,v)->>'ok'<>'true' then raise exception 'idempotence';end if;
 if (select count(*) from public.campaign_approvals where campaign_id=c)<>1 then raise exception 'duplicate';end if;
 if public.manage_campaign(o,c,2,'confirm','{}')->>'ok'<>'true' then raise exception 'disclosure';end if;
 if public.manage_campaign(o,c,2,'end','{}')->>'ok'<>'true' then raise exception 'end';end if;
 perform public.manage_campaign(o,c,2,'approve',a,k,v);
 if (select state from public.campaigns where id=c)<>'ENDED' then raise exception 'reactivation';end if;
 if public.manage_campaign(gen_random_uuid(),c,2,'end','{}')->>'code'<>'NOT_FOUND' then raise exception 'ownership';end if;
 -- Nova proposta promocional: não aceita custo pendente ou exposição acima do teto.
 update public.restaurants set budget_cents=1500,promotional_preferences='{"status":"DEFINED","allowedBenefitTypes":["COURTESY"],"otherDescription":null,"additionalDetails":null}' where owner_id=o;
 select updated_at into v from public.restaurants where owner_id=o;
 insert into public.campaigns(id,restaurant_id,content,objective,budget_cents,starts_at,ends_at,reviewed_profile_updated_at) values('a4400000-0000-4000-9000-000000000022','a4400000-0000-4000-9000-000000000011','{"kind":"PROMOTIONAL_PROPOSAL","promotionProposal":{"benefit":"COURTESY","audience":"GENERAL"}}','Divulgar',0,now()-interval '1 minute',now()+interval '1 day',v);
 c:='a4400000-0000-4000-9000-000000000022';k:='a4400000-0000-4000-9000-000000000032';
 if public.manage_campaign(o,c,1,'approve',a,k,v)->>'code'<>'PENDING_CONFIRMATIONS' then raise exception 'unknown cost';end if;
 -- Unknown cost is retained on the versioned draft and cannot be approved.
 e:=e||jsonb_build_object('finalTerms','{"benefit":"COURTESY","audience":"GENERAL","description":"Cortesia","conditions":["Terça-feira"],"days":[2],"unitCostCents":null,"maxRedemptions":10,"additionalCostCents":0,"budgetCents":1500,"conditionsConfirmed":true}'::jsonb);
 if public.manage_campaign(o,c,1,'save',e,null,v)->>'ok'<>'true' then raise exception 'save unknown cost';end if;
 if (select final_terms->'unitCostCents' from public.campaigns where id=c) is distinct from 'null'::jsonb then raise exception 'invented cost';end if;
 if public.manage_campaign(o,c,2,'approve',a,k,v)->>'code'<>'PENDING_CONFIRMATIONS' then raise exception 'approve unknown cost';end if;
 if public.manage_campaign(o,c,1,'approve',a,k,v)->>'code'<>'VERSION_MISMATCH' then raise exception 'approval of old terms';end if;
 update public.campaigns set final_terms='{"benefit":"COURTESY","audience":"GENERAL","conditionsConfirmed":true,"unitCostCents":1000,"maxRedemptions":10,"additionalCostCents":0,"budgetCents":1500,"description":"Cortesia confirmada","conditions":["Terça-feira"],"days":[2]}' where id=c;
 if public.manage_campaign(o,c,2,'approve',a,k,v)->>'code'<>'BUDGET_EXCEEDED' then raise exception 'exposure';end if;
 if (select state from public.campaigns where id=c)<>'DRAFT' or exists(select 1 from public.campaign_approvals where campaign_id=c) then raise exception 'partial approval';end if;
 update public.campaigns set final_terms=final_terms||'{"unitCostCents":100,"description":"Cortesia confirmada","conditions":["Dias confirmados"]}' where id=c;
 update public.campaigns set state='ACTIVE',ended_at=null,ended_by=null where id='a4400000-0000-4000-9000-000000000021';
 if public.manage_campaign(o,c,2,'approve',a,k,v)->>'code'<>'OVERLAP' then raise exception 'overlap';end if;
 update public.campaigns set state='ENDED',ended_at=clock_timestamp(),ended_by=o where state='ACTIVE';
 if public.manage_campaign(o,c,2,'approve',a,k,v)->>'ok'<>'true' then raise exception 'promotion';end if;
 if public.record_campaign_event((select slug from public.campaigns where id=c),repeat('a',64),'COMER_FORA_INTEREST')<>'INVALID_VISIT' then raise exception 'unissued visit';end if;
 if public.record_campaign_event((select slug from public.campaigns where id=c),repeat('a',64),'VIEW')<>'RECORDED' then raise exception 'view';end if;
 if public.record_campaign_event((select slug from public.campaigns where id=c),repeat('a',64),'VIEW')<>'DUPLICATE' then raise exception 'view duplicate';end if;
 if public.record_campaign_event((select slug from public.campaigns where id=c),repeat('a',64),'RETURN_INTENT')<>'RECORDED' then raise exception 'cta';end if;
 if public.campaign_indicators(o)->>'campaignsActivated'<>'2' then raise exception 'indicators';end if;
 if (public.campaign_indicators(gen_random_uuid())->>'campaignsActivated')::int<>0 then raise exception 'indicator isolation';end if;
 for i in 1..99 loop perform public.record_campaign_event((select slug from public.campaigns where id=c),md5(i::text)||md5(i::text),'VIEW');end loop;
 if public.record_campaign_event((select slug from public.campaigns where id=c),repeat('f',64),'VIEW')<>'RATE_LIMITED' then raise exception 'rate limit';end if;
 perform public.manage_campaign(o,c,2,'end','{}');
 if public.record_campaign_event((select slug from public.campaigns where id=c),repeat('e',64),'VIEW')<>'UNAVAILABLE' then raise exception 'ended event';end if;
end;$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a4400000-0000-4000-9000-000000000001',true);
do $$begin
 if (select count(*) from public.campaigns)<>2 then raise exception 'owner read';end if;
 if (select count(*) from public.campaign_approvals)<>2 then raise exception 'owner approvals';end if;
 begin update public.campaigns set state='ACTIVE';raise exception 'direct write allowed';exception when insufficient_privilege then null;end;
end;$$;
select set_config('request.jwt.claim.sub','a4400000-0000-4000-9000-000000000099',true);
do $$begin
 if exists(select 1 from public.campaigns) or exists(select 1 from public.campaign_approvals) then raise exception 'RLS isolation';end if;
end;$$;
do $$begin
 begin perform public.manage_campaign(null,null,1,'end','{}');raise exception 'privilege';exception when insufficient_privilege then null;end;
end;$$;
rollback;
