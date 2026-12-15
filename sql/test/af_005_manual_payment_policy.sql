begin;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); fingerprint text; args jsonb; args2 jsonb; result jsonb; replay jsonb; list jsonb;
begin
 select id into strict plan from public.plans where active and max_users>=2 order by max_users desc,id limit 1;
 insert into auth.users(id,email,aud,role,email_confirmed_at) values(u,u::text||'@example.test','authenticated','authenticated',now()),(cashier,cashier::text||'@example.test','authenticated','authenticated',now()),(foreign_user,foreign_user::text||'@example.test','authenticated','authenticated',now());
 insert into public.businesses(id,name,slug) values(b,'QA recovery',b::text),(other_b,'QA foreign',other_b::text);
 insert into public.subscriptions(business_id,plan_id,status,current_period_ends_at) values(b,plan,'active',now()+interval '30 days'),(other_b,plan,'active',now()+interval '30 days');
 insert into public.profiles(id,full_name,role,business_id) values(u,'QA admin','admin',b),(cashier,'QA cashier','cashier',b),(foreign_user,'QA foreign','admin',other_b);
 insert into public.branches(id,business_id,name,is_main) values(br,b,'QA branch',true),(other_br,other_b,'QA other branch',true);
 insert into public.profile_branches(profile_id,branch_id,business_id) values(u,br,b),(cashier,br,b),(foreign_user,other_br,other_b);
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 insert into public.products(id,business_id,name,cost_price,sale_price,sale_unit) values(p,b,'QA product',5,15,'piece');
 insert into public.branch_inventory(business_id,branch_id,product_id,stock) values(b,br,p,10) on conflict(branch_id,product_id) do update set stock=10;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 set local role authenticated;
 perform public.open_cash_session(100,br);
 args:=jsonb_build_object('p_client_operation_id',op,'p_items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1)),'p_paid_amount',15,'p_payment_method','mixed','p_payments',jsonb_build_object('cash',8,'card',7),'p_branch_id',br,'p_expected_total',15,'p_manual_kind',null,'p_manual_value',null);



 assert public.get_manual_payment_policy()=jsonb_build_object('require_reference',false,'approval_threshold',null);
 perform public.set_manual_payment_policy(true,7);
 begin
  perform public.create_pos_sale_with_promotions(args->'p_items',15,'card',br,15,null,null,op2);
  set constraints public.af005_guard_manual_sale immediate;
  raise exception 'legacy bypass' using errcode='XX000';
 exception when insufficient_privilege then null;end;
 set constraints public.af005_guard_manual_sale deferred;
 -- A caller cannot claim Point without a paid order and evade the policy.
 begin
  args2:=(args-'p_payments')||jsonb_build_object('p_client_operation_id',op2,'p_payment_method','card','p_point',true,'p_terminal_id','fake-terminal');
  perform public.prepare_recoverable_web_sale(args2);
  perform public.confirm_recoverable_web_sale(br,op2);
  set constraints public.af005_guard_manual_sale immediate;
  raise exception 'unverified Point bypass' using errcode='XX000';
 exception when insufficient_privilege or no_data_found then null;end;
 set constraints public.af005_guard_manual_sale deferred;
 assert public.request_manual_payment_approval(jsonb_set(args,'{p_payment_method}','"cash"')-'p_payments')->>'status'='not_required';
 begin perform public.prepare_recoverable_web_sale(args);raise exception 'reference bypass' using errcode='XX000';exception when invalid_parameter_value then null;end;
 args:=args||jsonb_build_object('p_manual_payment_meta',jsonb_build_object('card',jsonb_build_object('reference','AUTH-123','evidence','QA receipt')));
 assert public.request_manual_payment_approval(args)->>'status'='pending';
 begin perform public.prepare_recoverable_web_sale(args);raise exception 'approval bypass' using errcode='XX000';exception when insufficient_privilege then null;end;
 fingerprint:=public.list_manual_payment_approvals(br)->0->>'fingerprint';
 perform set_config('request.jwt.claim.sub',foreign_user::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',foreign_user,'role','authenticated')::text,true);
 begin perform public.approve_manual_payment(br,op,fingerprint);raise exception 'foreign approval' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 begin perform public.approve_manual_payment(br,op,fingerprint);raise exception 'self approval' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',cashier::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
 begin perform public.set_manual_payment_policy(false,null);raise exception 'cashier setting' using errcode='XX000';exception when insufficient_privilege then null;end;
 begin perform public.approve_manual_payment(br,op,fingerprint);raise exception 'cashier approval' using errcode='XX000';exception when insufficient_privilege then null;end;
 reset role;
 update public.profiles set role='manager' where id=cashier;
 set local role authenticated;
 begin perform public.approve_manual_payment(br,op,repeat('0',64));raise exception 'wrong fingerprint' using errcode='XX000';exception when insufficient_privilege then null;end;
 assert public.approve_manual_payment(br,op,fingerprint);
 reset role;
 update pos_internal.manual_payment_approvals set approved_at=now()-interval '16 minutes' where business_id=b and operation_id=op;
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 begin perform public.prepare_recoverable_web_sale(args);raise exception 'expired approval accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
 assert public.request_manual_payment_approval(args)->>'status'='pending';
 perform set_config('request.jwt.claim.sub',cashier::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
 assert public.approve_manual_payment(br,op,fingerprint);
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 assert public.request_manual_payment_approval(args)->>'status'='approved';
 begin perform public.prepare_recoverable_web_sale(jsonb_set(args,'{p_manual_payment_meta,card,reference}','"OTHER"'));raise exception 'changed reference accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
 assert public.prepare_recoverable_web_sale(args)->>'status'='pending';
 result:=public.confirm_recoverable_web_sale(br,op);
 assert result->>'status'='committed',result::text;
 set constraints public.af005_guard_manual_sale immediate;
 assert public.confirm_recoverable_web_sale(br,op)=result;
 assert public.acknowledge_recoverable_web_sale(br,op);
 assert public.prepare_recoverable_web_sale(args)->>'status'='committed';
 assert public.list_manual_payments(br,'pending',0,null)->'rows'->0->>'reference'='AUTH-123';
 reset role;
 assert (select count(*) from pos_internal.manual_payment_approvals where business_id=b and consumed_at is not null)=1;
 assert (select count(*) from public.sales where business_id=b)=1;
 assert (select stock from public.branch_inventory where branch_id=br and product_id=p)=9;
end $qa$;
select 'PASS AF-005: reference, independent approval, exact payload, pending settlement and replay' as result;
rollback;
