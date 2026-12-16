-- Synthetic fixture: run only on disposable local PostgreSQL, rollback all changes.
begin;
insert into auth.users(id) values ('fa410000-4f10-4000-8000-000000000011');
set local role authenticated;
set local request.jwt.claim.sub='fa410000-4f10-4000-8000-000000000011';
do $$
declare
  c uuid; e uuid; k uuid:=gen_random_uuid(); p jsonb; r jsonb;
  t date:=(now() at time zone 'America/Mexico_City')::date;
  cut date:=date_trunc('month',t::timestamp)::date+20;
begin
  if cut<t then cut:=(date_trunc('month',t::timestamp)+interval '1 month')::date+20; end if;
  c:=public.personal_budget_open(gen_random_uuid(),jsonb_build_object('action','card','owner',auth.uid(),'name','QA MSI','card_type','Crédito','opening_available',16600,'credit_limit',16600,'cutoff_day',21,'payment_day',2));
  p:=jsonb_build_object('action','create','operation','expense','amount',1658.96,'card_id',c,'owner',auth.uid(),'msi',jsonb_build_object('months',8,'first_number',2,'first_cutoff',cut,'imported',true));
  e:=public.personal_budget_post(k,p);
  if public.personal_budget_post(k,p)<>e then raise exception 'MSI replay'; end if;
  r:=public.personal_budget_overview(t,t+1,t);
  if (r#>>'{cards,0,available}')::numeric<>15148.41 or jsonb_array_length(r#>'{cards,0,credit_charges}')<>0 or jsonb_array_length(r#>'{cards,0,installments}')<>1 then raise exception 'MSI imported balance'; end if;
  if (select op from public.personal_ledger where id=e)<>'adjustment' then raise exception 'MSI imported expense'; end if;
  if not exists(select 1 from jsonb_array_elements(public.personal_budget_history(t,t+1,'Todos','',0)) x where x->>'id'=e::text and x#>>'{msi,first_number}'='2') then raise exception 'MSI history'; end if;
  perform public.personal_budget_post(gen_random_uuid(),p||jsonb_build_object('amount',100.01,'date',t,'msi',jsonb_build_object('months',3,'first_number',1,'first_cutoff',cut,'imported',false)));
  r:=public.personal_budget_overview(t,t+1,t);
  if (r#>>'{cards,0,available}')::numeric<>15048.40 or (select sum(amount) from public.personal_ledger where op='expense')<>100.01 then raise exception 'MSI new balance'; end if;
  perform public.personal_budget_post(gen_random_uuid(),'{"action":"create","operation":"income","amount":100}');
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','payment','amount',100,'card_id',c,'source','cash'));
  r:=public.personal_budget_overview(t,t+1,t);
  if (r#>>'{cards,0,available}')::numeric<>15148.40 or (r->>'cash_available')::numeric<>0 or jsonb_array_length(r#>'{cards,0,credit_payments}')<>1 then raise exception 'MSI payment'; end if;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','reverse','id',e,'revision',0));
  if jsonb_array_length(public.personal_budget_overview(t,t+1,t)#>'{cards,0,installments}')<>1 then raise exception 'MSI reverse'; end if;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','restore','id',e,'revision',1));
  if jsonb_array_length(public.personal_budget_overview(t,t+1,t)#>'{cards,0,installments}')<>2 then raise exception 'MSI restore'; end if;
end $$;
select 'PASS MSI new, imported, replay, payments, reversal and history' as budget;
rollback;
