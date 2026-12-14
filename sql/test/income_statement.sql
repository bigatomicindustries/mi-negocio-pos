-- Synthetic fixtures only, rolled back even on success.
begin;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); args jsonb; args2 jsonb; result jsonb; replay jsonb; list jsonb;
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


 args:=args||jsonb_build_object('p_manual_payment_meta',jsonb_build_object('card',jsonb_build_object('reference','AUTH-123','evidence','QA receipt')));
 assert public.prepare_recoverable_web_sale(args)->>'status'='pending';
 result:=public.confirm_recoverable_web_sale(br,op);
 assert result->>'status'='committed',result::text;
 assert public.confirm_recoverable_web_sale(br,op)=result;
 assert public.acknowledge_recoverable_web_sale(br,op);
 declare sid uuid:=(result->'response'->>'sale_id')::uuid; rows jsonb; report jsonb; d date:=(now() at time zone 'America/Mexico_City')::date;
 begin
 rows:=public.list_manual_payments(br,'pending',0,null)->'rows';
 assert jsonb_array_length(rows)=1 and rows->0->>'reference'='AUTH-123' and (rows->0->>'amount')::numeric=7,rows::text;
 begin
  perform public.reconcile_manual_payment(sid,'card',0,'reconciled','AUTH-123',null,1,5,d,null);
  raise exception 'invalid settlement accepted' using errcode='XX000';
 exception when raise_exception then null;end;
 perform public.reconcile_manual_payment(sid,'card',0,'review','AUTH-123','QA receipt',null,null,null,'Missing statement');
 assert jsonb_array_length(public.list_manual_payments(br,'review',0,null)->'rows')=1;
 perform public.reconcile_manual_payment(sid,'card',1,'reconciled','AUTH-123','QA receipt',0.5,6.5,d,'Verified');
 rows:=public.list_manual_payments(br,'reconciled',0,null)->'rows';
 assert jsonb_array_length(rows)=1 and (rows->0->>'deposited')::numeric=6.5 and (rows->0->>'fee')::numeric=0.5;
 begin perform public.reconcile_manual_payment(sid,'card',1,'reconciled','AUTH-123',null,0,7,d,null);raise exception 'stale update accepted' using errcode='XX000';exception when raise_exception then null;end;
 report:=public.get_pos_reports(d,d,br);
 assert (report->'manual_payments'->0->>'registered')::numeric=7 and (report->'manual_payments'->0->>'deposited')::numeric=6.5 and (report->'manual_payments'->0->>'fees')::numeric=0.5,report::text;
 assert (report->'summary'->>'net')::numeric=15;

 declare mv uuid; entry uuid:=gen_random_uuid(); rs jsonb; session uuid;
 begin
 reset role;
 select cash_session_id into session from public.sales where id=sid;
 set local role authenticated;
 mv:=(public.register_cash_movement(session,'expense',2,'QA rent',null)).id;
 perform public.register_cash_movement(session,'expense',1,'QA unrelated outflow',null);
 perform public.register_result_entry(entry,br,d,'rent',2,'QA rent',null,mv);
 perform public.register_result_entry(entry,br,d,'rent',2,'QA rent',null,mv);
 begin perform public.register_result_entry(gen_random_uuid(),br,d,'rent',2,'duplicate',null,mv);raise exception 'duplicate cash accepted' using errcode='XX000';exception when raise_exception then null;end;
 perform public.register_result_entry(gen_random_uuid(),br,d,'external_fee',1,'Point fee',null,null);
 perform public.register_result_entry(gen_random_uuid(),br,d,'financial_expense',0.5,'Interest',null,null);
 perform public.register_result_entry(gen_random_uuid(),br,d,'income_tax',1,'ISR',null,null);
 perform public.register_result_entry(gen_random_uuid(),br,d,'sales_tax',1,'Embedded sales tax',null,null);
 perform public.register_result_entry(gen_random_uuid(),br,d,'other_income',0.5,'Other income',null,null);
 rs:=public.get_pos_reports(d,d,br)->'income_statement';
 assert (rs->>'gross')::numeric=9 and (rs->>'operating')::numeric=5.5 and (rs->>'net')::numeric=4.5,rs::text;
 assert (rs->>'manual_bank_fees')::numeric=0.5 and (rs->>'unclassified_cash')::integer=1,rs::text;
 assert jsonb_array_length(public.list_result_entries(br,d,d,0)->'cash')=1;
 perform public.void_result_entry(entry,br,'QA correct');
 assert (public.get_pos_reports(d,d,br)->'income_statement'->>'operating')::numeric=7.5;
 assert jsonb_array_length(public.list_result_entries(br,d,d,0)->'cash')=2;
 perform set_config('request.jwt.claim.sub',cashier::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
 begin perform public.register_result_entry(gen_random_uuid(),br,d,'rent',1,'blocked',null,null);raise exception 'cashier register' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',foreign_user::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',foreign_user,'role','authenticated')::text,true);
 begin perform public.list_result_entries(br,d,d,0);raise exception 'foreign read' using errcode='XX000';exception when insufficient_privilege then null;end;
 reset role;
 assert (select stock from public.branch_inventory where branch_id=br and product_id=p)=9;
 assert (select count(*) from public.sales where business_id=b)=1;
 assert (select count(*) from public.cash_movements where business_id=b)=2;
 end;
 end;
end $qa$;
select 'PASS POS-009 gross/operating/net, classified cash, commissions, void, scope' as result;
rollback;
