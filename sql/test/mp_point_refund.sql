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
 reset role;
 insert into public.mercadopago_connections(business_id,mercadopago_user_id,access_token,live_mode) values(b,b::text,'fixture',true);
 insert into public.mercadopago_point_assignments(branch_id,business_id,mercadopago_user_id,terminal_id) values(br,b,b::text,'TEST__'||br::text);
 set local role authenticated;
 args:=jsonb_build_object('p_client_operation_id',op,'p_items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1)),
   'p_paid_amount',15,'p_payment_method','card','p_point',true,'p_terminal_id','TEST__'||br::text,'p_branch_id',br,'p_expected_total',15);
 assert public.prepare_recoverable_web_sale(args)->>'status'='pending';
 begin
   perform public.confirm_recoverable_web_sale(br,op);
   raise exception 'Uncredited order committed' using errcode='XX000';
 exception when raise_exception then null; end;
 reset role;
 assert not exists(select from public.sales where client_operation_id=op);
 assert not has_function_privilege('authenticated','public.claim_point_dispatch(uuid,uuid,uuid,uuid,text,text)','execute');
 assert public.claim_point_dispatch(op,other_b,br,u,b::text,'TEST__'||br::text) is null;
 assert public.claim_point_dispatch(op,b,other_br,u,b::text,'TEST__'||br::text) is null;
 assert public.claim_point_dispatch(op,b,br,foreign_user,b::text,'TEST__'||br::text) is null;
 assert public.claim_point_dispatch(op,b,br,u,b::text,'TEST__'||br::text) is not null;
 assert public.claim_point_dispatch(op,b,br,u,b::text,'TEST__'||br::text) is null;
 begin
   update public.mercadopago_connections set mercadopago_user_id=other_b::text where business_id=b;
   raise exception 'Changed owner during collection' using errcode='XX000';
 exception when raise_exception then null; end;
 update public.pos_point_orders set outcome='paid',order_id='ORD'||op,payment_id='PAY'||op where operation_id=op;
 begin
   update public.pos_point_orders set payment_id='another' where operation_id=op;
   raise exception 'Changed payment ID' using errcode='XX000';
 exception when raise_exception then null; end;
 -- An approved charge must survive stock, price and cash session conflicts.
 for i in 1..3 loop
   begin
     if i=1 then update public.branch_inventory set stock=0 where product_id=p and branch_id=br;
     elsif i=2 then
       if to_regclass('public.product_price_versions') is not null then
       insert into public.product_price_versions(business_id,product_id,version,sale_price,valid_from)
       select b,p,1,15,now()-interval '1 hour' where not exists(select from public.product_price_versions where product_id=p);
       end if;
       update public.products set sale_price=18 where id=p;
     else update public.cash_sessions set status='closed',closed_at=now() where branch_id=br; end if;
     begin
       result:=public.finish_point_sale(op);
       raise exception 'Unexpected result %',result using errcode='XX000';
     exception when raise_exception then null; end;
     assert not exists(select from public.sales where client_operation_id=op);
     assert (select outcome='paid' from public.pos_point_orders where operation_id=op);
     raise exception using errcode='ZX123';
   exception when sqlstate 'ZX123' then null; end;
 end loop;
 set local role service_role;
 result:=public.finish_point_sale(op);
 assert result->>'status'='committed', result::text;
 assert public.finish_point_sale(op)=result;
 reset role;
 assert (select count(*) from public.sales where client_operation_id=op)=1;
 assert (select stock from public.branch_inventory where product_id=p and branch_id=br)=9;
 -- A confirmed Point refund does not create another sale or restore merchandise.
 set local role service_role;
 perform public.record_point_refund(op,'ORD'||op,'PAY'||op,4);
 perform public.record_point_refund(op,'ORD'||op,'PAY'||op,4);
 perform public.record_point_refund(op,'ORD'||op,'PAY'||op,7);
 perform public.record_point_refund(op,'ORD'||op,'PAY'||op,4);
 reset role;
 assert (select sum(delta) from pos_internal.mp_financial_events e join public.sales s on s.id=e.sale_id where s.client_operation_id=op)=7;
 assert (select stock from public.branch_inventory where product_id=p and branch_id=br)=9;
 assert not has_function_privilege('authenticated','public.record_point_refund(uuid,text,text,numeric)','execute');
 perform public.acknowledge_recoverable_web_sale(br,op);
 args:=jsonb_set(args,'{p_client_operation_id}',to_jsonb(op2));
 perform public.prepare_recoverable_web_sale(args);
 update public.pos_point_orders set outcome='unpaid' where operation_id=op2;
 assert public.finish_point_sale(op2)->>'status'='rejected';
 assert not exists(select from public.sales where client_operation_id=op2);
end $qa$;
select 'Point assertions passed' result;
rollback;
