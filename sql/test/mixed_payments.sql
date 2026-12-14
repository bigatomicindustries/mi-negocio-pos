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

 begin perform public.prepare_recoverable_web_sale(jsonb_set(args,'{p_payments}','{"cash":8,"card":8}')); raise exception 'invalid parts accepted' using errcode='XX000'; exception when raise_exception then null; end;
 assert public.prepare_recoverable_web_sale(args)->>'status'='pending';
 result:=public.confirm_recoverable_web_sale(br,op);
 assert result->>'status'='committed',result::text;
 assert public.confirm_recoverable_web_sale(br,op)=result;
 assert result->'response'->'payment_parts'=args->'p_payments';
 assert public.acknowledge_recoverable_web_sale(br,op);
 reset role;
 assert (select count(*) from public.sales where business_id=b)=1;
 assert (select stock from public.branch_inventory where branch_id=br and product_id=p)=9;
 declare sid uuid; cid uuid; itemid uuid; summary jsonb; ret jsonb; today date:=(now() at time zone 'America/Mexico_City')::date;
 begin
 select id,cash_session_id into sid,cid from public.sales where business_id=b;
 select id into itemid from public.sale_items where sale_id=sid;
 set local role authenticated;
 summary:=public.get_pos_cash_summary(cid);
 assert (summary->>'cash_total')::numeric=8 and (summary->>'card_total')::numeric=7 and (summary->>'expected')::numeric=108,summary::text;
 summary:=public.get_pos_reports(today,today,br);
 assert (summary->'cash'->>'sales_cash')::numeric=8 and (summary->'cash'->>'card_net')::numeric=7 and (summary->'summary'->>'tickets')::numeric=1,summary::text;
 ret:=public.create_sale_return(sid,jsonb_build_array(jsonb_build_object('sale_item_id',itemid,'quantity',1)),op2,'QA mixed return');
 assert ret->'refund_parts'='{"cash":8,"card":7}'::jsonb,ret::text;
 summary:=public.get_pos_cash_summary(cid);
 assert (summary->>'expected')::numeric=100,summary::text;
 summary:=public.get_pos_reports(today,today,br);
 assert (summary->'cash'->>'card_net')::numeric=0 and (summary->'summary'->>'net')::numeric=0,summary::text;
 assert (public.close_cash_session(cid,100)).difference=0;
 reset role;
 assert (select stock from public.branch_inventory where branch_id=br and product_id=p)=10;
 end;
end $qa$;
select 'PASS POS-005: one sale, exact splits, recovery, return, report and close' as result;
rollback;
