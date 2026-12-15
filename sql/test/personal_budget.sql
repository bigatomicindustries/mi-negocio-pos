-- Only for synthetic DEV / disposable PostgreSQL. Every row rolls back.
begin;
insert into auth.users(id) values ('fa410000-4f10-4000-8000-000000000001'),('fa410000-4f10-4000-8000-000000000002');
set local role authenticated;
set local request.jwt.claim.sub='fa410000-4f10-4000-8000-000000000001';
do $$
declare
  debit uuid; second_account uuid; credit uuid; goal uuid; k uuid:=gen_random_uuid(); e uuid; deposit uuid;
  r jsonb; payload jsonb; today date:=(now() at time zone 'America/Mexico_City')::date;
begin
  payload:=jsonb_build_object('action','card','name','QA1','owner',auth.uid(),'card_type','Débito','opening_available',0);
  debit:=public.personal_budget_open(k,payload);
  if public.personal_budget_open(k,payload)<>debit then raise exception 'F account'; end if;
  k:=gen_random_uuid();
  second_account:=public.personal_budget_open(gen_random_uuid(),payload||'{"name":"QA2","opening_available":100}');
  credit:=public.personal_budget_open(gen_random_uuid(),payload||
    '{"name":"QA3","card_type":"Crédito","opening_available":5000,"credit_limit":10000,"cutoff_day":25,"payment_day":5}');
  goal:=public.personal_budget_open(gen_random_uuid(),jsonb_build_object('action','goal','owner',auth.uid(),'name','QA','target',500));
  begin
    perform public.personal_budget_post(gen_random_uuid(),'{"action":"create","owner":"fa410000-4f10-4000-8000-000000000002","operation":"income","amount":1}');
    raise exception 'G stale tab';
  exception when raise_exception then if sqlerrm<>'La sesión cambió' then raise; end if; end;
  perform set_config('qa.debit',debit::text,true),set_config('qa.credit',credit::text,true),set_config('qa.goal',goal::text,true);
  payload:=jsonb_build_object('action','create','operation','income','amount',15000,'card_id',debit);
  e:=public.personal_budget_post(k,payload);
  perform set_config('qa.entry',e::text,true);
  for i in 1..5 loop
    if public.personal_budget_post(k,payload)<>e then raise exception 'F replay'; end if;
  end loop;
  begin
    perform public.personal_budget_post(k,payload||'{"amount":1}');
    raise exception 'F conflict';
  exception when raise_exception then if sqlerrm not like 'Clave ya usada%' then raise; end if; end;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','expense','amount',4000,'card_id',debit));
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','payment','amount',3000,'card_id',credit,'source_id',debit));
  r:=public.personal_budget_overview(today,today+1,today);
  if (r#>>'{cards,0,available}')::numeric is distinct from 8000 or (r#>>'{cards,2,available}')::numeric is distinct from 8000
    or (select sum(amount) from public.personal_ledger where op='income')<>15000
    or (select sum(amount) from public.personal_ledger where op='expense')<>4000 then raise exception 'A/F'; end if;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','expense','amount',2000,'card_id',credit));
  r:=public.personal_budget_overview(today,today+1,today);
  if (r#>>'{cards,2,available}')::numeric<>6000 or (r#>>'{cards,0,available}')::numeric<>8000
    or (select sum(amount) from public.personal_ledger where op='expense')<>6000 then raise exception 'B'; end if;
  e:=public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','transfer','amount',1000,'source_id',debit,'card_id',second_account));
  r:=public.personal_budget_overview(today,today+1,today);
  if (r#>>'{cards,0,available}')::numeric<>7000 or (r#>>'{cards,1,available}')::numeric<>1100 then raise exception 'C'; end if;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','reverse','id',e,'revision',0));
  r:=public.personal_budget_overview(today,today+1,today);
  if (r#>>'{cards,0,available}')::numeric<>8000 or (r#>>'{cards,1,available}')::numeric<>100 then raise exception 'C reverse'; end if;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','restore','id',e,'revision',1));
  begin
    perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','complete','id',goal));
    raise exception 'I';
  exception when raise_exception then if sqlerrm not like 'La meta no está%' then raise; end if; end;
  deposit:=public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','save','amount',500,'goal_id',goal,'source_id',debit));
  r:=public.personal_budget_overview(today,today+1,today);
  if (r#>>'{cards,0,available}')::numeric<>6500 or (r->>'reserved')::numeric<>500 then raise exception 'D'; end if;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','complete','id',goal));
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','withdraw','amount',100,'goal_id',goal,'source_id',debit));
  if exists(select 1 from public.personal_goals where completed_at is not null) then raise exception 'D reopen'; end if;
  begin
    perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','edit','id',deposit,'amount',99,'revision',0));
    raise exception 'D negative';
  exception when raise_exception then if sqlerrm<>'Ahorro insuficiente' then raise; end if; end;
  update public.personal_cards set archived_at=now() where id=credit;
  perform public.personal_budget_post(gen_random_uuid(),'{"action":"create","operation":"income","amount":400}');
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','payment','amount',100,'card_id',credit,'source','cash'));
  r:=public.personal_budget_overview(today,today+1,today);
  if (r#>>'{cards,2,available}')::numeric<>6100 or (r#>>'{cards,2,archived_at}') is null
    or (r->>'cash_available')::numeric<>300 or jsonb_array_length(r#>'{cards,2,credit_payments}')<>1 then raise exception 'H'; end if;
  begin
    perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','payment','amount',301,'card_id',credit,'source','cash'));
    raise exception 'overspend';
  exception when raise_exception then if sqlerrm<>'Saldo insuficiente' then raise; end if; end;
  perform public.personal_budget_post(gen_random_uuid(),jsonb_build_object('action','create','operation','income','amount',999,'date',today+1));
  if (public.personal_budget_overview(today,today+2,today)->>'cash_available')::numeric<>300
    or jsonb_array_length(public.personal_budget_history(today,today+2,'Programados','',0))<>1
    or jsonb_array_length(public.personal_budget_history(today,today+2,'Abono','',0))<>2 then raise exception 'MP010'; end if;
  if (select count(*) from budget_private.events where action='reverse')<>1 or
    (select count(*) from budget_private.events where action='restore')<>1 then raise exception 'MP008'; end if;
  begin update public.personal_goals set completed_at=now() where id=goal;
    raise exception 'direct closure'; exception when insufficient_privilege then null; end;
  begin update budget_private.events set action='edit'; raise exception 'audit modification'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='fa410000-4f10-4000-8000-000000000002';
do $$
declare p jsonb;
begin
  if exists(select from public.personal_entries) or exists(select from public.personal_cards)
    or exists(select from public.personal_goals) or exists(select from public.personal_ledger)
    or exists(select from budget_private.events)
    or jsonb_array_length(public.personal_budget_history('2000-01-01','2099-12-31','Todos','',0))<>0
    or (public.personal_budget_overview(current_date,current_date+1,current_date)->'cards')<>'[]' then raise exception 'G read'; end if;
  update public.personal_cards set name='cross' where id=current_setting('qa.debit')::uuid;
  if found then raise exception 'G update'; end if;
  begin delete from public.personal_entries where id=current_setting('qa.entry')::uuid;
    raise exception 'G delete'; exception when insufficient_privilege then null; end;
  for p in select jsonb_build_object('action','create','operation','payment','amount',1,'source','cash','card_id',current_setting('qa.credit'))
    union all select jsonb_build_object('action','create','operation','transfer','amount',1,'source_id',current_setting('qa.debit'))
    union all select jsonb_build_object('action','create','operation','save','amount',1,'source','cash','goal_id',current_setting('qa.goal'))
    union all select jsonb_build_object('action','reverse','id',current_setting('qa.entry'),'revision',0)
    union all select jsonb_build_object('action','edit','id',current_setting('qa.entry'),'revision',0,'amount',1)
    union all select jsonb_build_object('action','complete','id',current_setting('qa.goal'))
  loop
    begin perform public.personal_budget_post(gen_random_uuid(),p);
      raise exception 'G mutation';
    exception when raise_exception then
      if sqlerrm not in ('Destino no disponible','Cuenta no disponible','La meta no admite esta operación',
        'Registro no disponible o modificado','La meta no está disponible o no alcanzó el objetivo') then raise; end if;
    end;
  end loop;
  if exists(select from public.personal_entries) then raise exception 'G residue'; end if;
  if has_function_privilege('anon','public.personal_budget_post(uuid,jsonb)','EXECUTE')
    or has_table_privilege('anon','public.personal_ledger','SELECT') then raise exception 'anonymous'; end if;
end $$;
select 'PASS A B C D F G H I + reversals, audit, future, direct grants' as budget;
rollback;
