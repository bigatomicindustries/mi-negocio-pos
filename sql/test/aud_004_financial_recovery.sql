-- AUD-004: journal persistence and atomic financial posting; rollback-only fixtures.
begin;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); br2 uuid:=gen_random_uuid(); foreign_b uuid:=gen_random_uuid(); foreign_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); mgr uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); op3 uuid:=gen_random_uuid(); op4 uuid:=gen_random_uuid(); args jsonb; r jsonb; r2 jsonb; d date:=(now() at time zone 'America/Mexico_City')::date; mv uuid; cs uuid;
begin
 select id into strict plan from public.plans where active and max_users>=3 order by max_users desc,id limit 1;
 insert into auth.users(id,email,aud,role,email_confirmed_at) select x,x::text||'@example.test','authenticated','authenticated',now() from unnest(array[u,mgr,cashier,outsider]) x;
 insert into public.businesses(id,name,slug) values(b,'QA financial',b::text),(foreign_b,'QA foreign',foreign_b::text);
 insert into public.subscriptions(business_id,plan_id,status,current_period_ends_at) values(b,plan,'active',now()+interval '30 days'),(foreign_b,plan,'active',now()+interval '30 days');
 insert into public.profiles(id,full_name,role,business_id) values(u,'QA admin','admin',b),(mgr,'QA manager','manager',b),(cashier,'QA cashier','cashier',b),(outsider,'QA foreign','admin',foreign_b);
 insert into public.branches(id,business_id,name,is_main) values(br,b,'QA branch',true),(br2,b,'QA branch two',false),(foreign_br,foreign_b,'QA foreign branch',true);
 insert into public.profile_branches(profile_id,branch_id,business_id) values(u,br,b),(u,br2,b),(mgr,br,b),(cashier,br,b),(outsider,foreign_br,foreign_b);
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 set local role authenticated;
 assert not has_function_privilege('authenticated','public.register_result_entry(uuid,uuid,date,text,numeric,text,text,uuid)','EXECUTE');
 assert not has_function_privilege('anon','public.register_result_entry(uuid,uuid,date,text,numeric,text,text,uuid)','EXECUTE');
 args:=jsonb_build_object('p_id',op,'p_branch',br,'p_date',d,'p_category','rent','p_amount',5000,'p_concept','QA renta','p_reference','QA receipt','p_cash',null);
 r:=public.prepare_pos_operation('result_entry',br,null,op,args);
 assert r->>'status'='pending' and r->'args'=args,r::text;
 assert public.prepare_pos_operation('result_entry',br,null,op,args)=r;
 assert public.get_pending_pos_operation('result_entry',br,null)=r;
 assert public.get_pending_pos_operation('result_entry',br2,null) is null;
 begin
  perform public.prepare_pos_operation('result_entry',br,null,op2,jsonb_set(args,'{p_id}',to_jsonb(op2)));
  raise exception 'second pending accepted' using errcode='XX000';
 exception when unique_violation then null; end;
 begin
  perform public.prepare_pos_operation('result_entry',br,null,op,jsonb_set(args,'{p_amount}','6000'));
  raise exception 'changed request accepted' using errcode='XX000';
 exception when unique_violation then null; end;
 begin
  perform public.ack_pos_operation(br,op);
  raise exception 'pending acknowledgement accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 reset role;
 assert (select count(*) from pos_internal.result_entries where business_id=b)=0;
 set local role authenticated;
 r:=public.confirm_pos_operation(br,op);
 assert r->>'status'='committed' and (r->'response'->>'amount')::numeric=5000,r::text;
 assert public.get_pending_pos_operation('result_entry',br,null)=r;
 assert public.confirm_pos_operation(br,op)=r;
 assert public.prepare_pos_operation('result_entry',br,null,op,args)=r;
 begin
  perform public.prepare_pos_operation('result_entry',br,null,op2,jsonb_set(args,'{p_id}',to_jsonb(op2)));
  raise exception 'unacknowledged committed operation bypassed' using errcode='XX000';
 exception when unique_violation then null; end;
 reset role;
 assert (select count(*) from pos_internal.result_entries where business_id=b)=1;
 assert (select sum(amount) from pos_internal.result_entries where business_id=b)=5000;
 -- Ownership and tenant isolation, including manager with same branch access.
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',mgr,'role','authenticated')::text,true);
 assert public.get_pending_pos_operation('result_entry',br,null) is null;
 begin perform public.confirm_pos_operation(br,op);raise exception 'other actor confirm' using errcode='XX000';exception when insufficient_privilege then null;end;
 begin perform public.ack_pos_operation(br,op);raise exception 'other actor ack' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',cashier::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
 begin perform public.get_pending_pos_operation('result_entry',br,null);raise exception 'cashier access' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'role','authenticated')::text,true);
 begin perform public.get_pending_pos_operation('result_entry',br,null);raise exception 'foreign access' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 assert public.ack_pos_operation(br,op);
 assert public.ack_pos_operation(br,op);
 assert public.get_pending_pos_operation('result_entry',br,null) is null;
 -- Legitimate repeated amounts are not deduplicated after acknowledgement.
 args:=jsonb_set(args,'{p_id}',to_jsonb(op2));
 assert public.prepare_pos_operation('result_entry',br,null,op2,args)->>'status'='pending';
 assert public.confirm_pos_operation(br,op2)->>'status'='committed';
 assert public.ack_pos_operation(br,op2);
 -- A deterministic validation error remains recoverable and has no financial side effects.
 args:=jsonb_set(jsonb_set(args,'{p_id}',to_jsonb(op3)),'{p_amount}','-1');
 assert public.prepare_pos_operation('result_entry',br,null,op3,args)->>'status'='pending';
 r:=public.confirm_pos_operation(br,op3);
 assert r->>'status'='rejected',r::text;
 assert public.confirm_pos_operation(br,op3)=r;
 assert public.ack_pos_operation(br,op3);
 -- Manager can record income; the result scope allows historical branches.
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',mgr,'role','authenticated')::text,true);
 args:=jsonb_build_object('p_id',op4,'p_branch',br,'p_date',d,'p_category','other_income','p_amount',125,'p_concept','QA income','p_reference',null,'p_cash',null);
 assert public.prepare_pos_operation('result_entry',br,null,op4,args)->>'status'='pending';
 r:=public.confirm_pos_operation(br,op4);
 assert r->>'status'='committed' and r->'response'->>'category'='other_income',r::text;
 assert public.ack_pos_operation(br,op4);
 reset role;
 assert (select count(*) from pos_internal.result_entries where business_id=b)=3;
 assert (select sum(amount) from pos_internal.result_entries where business_id=b and category='rent')=10000;
 assert (select count(*) from public.cash_movements where business_id=b)=0;
end $qa$;
select 'PASS AUD-004: prepare, lost response recovery, exact UUID replay, blocked duplicate until ack, valid repeated expenses, income and tenant/role isolation' as result;
rollback;
