
-- Synthetic fixture; execute only in disposable database.
begin;
insert into auth.users(id) values ('fa410000-4f10-4000-8000-000000000021'),('fa410000-4f10-4000-8000-000000000022');
set local role authenticated;
set local request.jwt.claim.sub='fa410000-4f10-4000-8000-000000000021';
do $$
declare c uuid; e uuid; i uuid; k uuid:=gen_random_uuid(); p jsonb; r jsonb;
 t date:=(now() at time zone 'America/Mexico_City')::date;
 cut date:=date_trunc('month',t::timestamp)::date+20;
begin
 if cut<t then cut:=(date_trunc('month',t::timestamp)+interval '1 month')::date+20; end if;
 c:=public.personal_budget_open(gen_random_uuid(),jsonb_build_object('action','card','owner',auth.uid(),'name','QA Edit','card_type','Crédito','opening_available',10000,'credit_limit',10000,'cutoff_day',21,'payment_day',2));
 e:=public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','expense','amount',1200,'card_id',c,'date',t,'msi',jsonb_build_object('months',6,'first_number',1,'first_cutoff',cut,'imported',false)));
 perform public.personal_budget_post(gen_random_uuid(),'{"action":"create","operation":"income","amount":100}');
 perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','payment','amount',100,'card_id',c,'source','cash'));
 p:=jsonb_build_object('action','edit','id',e,'revision',0,'amount',1800,'date',t-1,'concept','Corregido','category','Hogar','msi',jsonb_build_object('months',9,'first_number',1,'first_cutoff',cut,'imported',false));
 if public.personal_budget_post(k,p)<>e or public.personal_budget_post(k,p)<>e then raise exception 'edit replay'; end if;
 r:=public.personal_budget_overview(t-1,t+1,t);
 if (r#>>'{cards,0,available}')::numeric<>8300 or jsonb_array_length(r#>'{cards,0,installments}')<>1 or (r#>>'{cards,0,installments,0,months}')::int<>9 or (select sum(amount) from public.personal_ledger where op='expense')<>1800 then raise exception 'edit balances'; end if;
 if not exists(select 1 from public.personal_entries where id=e and revision=1 and date_only=t-1 and concept='Corregido' and category='Hogar') then raise exception 'edit metadata'; end if;
 if not exists(select 1 from budget_private.events where entity_id=e and action='edit' and after_state#>>'{msi,months}'='9') then raise exception 'audit'; end if;
 begin perform public.personal_budget_post(gen_random_uuid(),p); raise exception 'stale accepted'; exception when raise_exception then if sqlerrm<>'Registro no disponible o modificado' then raise; end if; end;
 i:=public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','expense','amount',800,'card_id',c,'msi',jsonb_build_object('months',8,'first_number',3,'first_cutoff',cut,'imported',true)));
 perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','edit','id',i,'revision',0,'amount',1000,'msi',jsonb_build_object('months',10,'first_number',4,'first_cutoff',cut,'imported',true,'purchase_date',t-60)));
 if not exists(select 1 from public.personal_entries where id=i and amount=700 and operation='adjustment' and date_only is null and msi->>'purchase_date'=(t-60)::text) then raise exception 'import edit'; end if;
 if (public.personal_budget_overview(t-1,t+1,t)#>>'{cards,0,available}')::numeric<>7600 then raise exception 'import balance'; end if;
 perform set_config('qa.msi_edit_id',e::text,true);
end $$;
set local request.jwt.claim.sub='fa410000-4f10-4000-8000-000000000022';
do $$ begin
 if exists(select from public.personal_entries) then raise exception 'isolation'; end if;
 begin perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','edit','id',current_setting('qa.msi_edit_id'),'revision',1,'amount',1,'msi',jsonb_build_object('months',2))); raise exception 'cross-owner accepted'; exception when raise_exception then if sqlerrm<>'Registro no disponible o modificado' then raise; end if; end;
end $$;
select 'PASS MSI in-place edit, imported balance, payment preservation, replay, audit and ownership' as budget;
rollback;
