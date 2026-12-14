-- Execute after the checkout_links migration on DEV or a disposable test database.
begin;
do $test$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();
 item uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); rid uuid; other uuid:=gen_random_uuid();
 cart jsonb; claim jsonb; method text; result text;
begin
 insert into auth.users(id,email,aud,role,email_confirmed_at) values(u,u||'@example.test','authenticated','authenticated',now());
 insert into public.businesses(id,name,slug) values(b,'QA Checkout',b::text);
 insert into public.profiles(id,full_name,role,business_id) values(u,'QA','admin',b);
 insert into public.subscriptions(business_id,plan_id,status,current_period_ends_at)
 select b,id,'active',now()+interval '1 month' from public.plans where active limit 1;
 insert into public.branches(id,business_id,name,is_main) values(br,b,'QA',true);
 insert into public.profile_branches(profile_id,branch_id,business_id) values(u,br,b);
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 insert into public.products(id,business_id,name,cost_price,sale_price,sale_unit) values(item,b,'Café',5,15,'piece');
 insert into public.branch_inventory(business_id,branch_id,product_id,stock) values(b,br,item,1)
 on conflict(branch_id,product_id) do update set stock=1;
 insert into public.mercadopago_connections(business_id,mercadopago_user_id,access_token,live_mode)
 values (b,'1234567','QA-FIXTURE',true);
 cart:=jsonb_build_array(jsonb_build_object('product_id',item,'quantity',1));
 set local role authenticated;
 perform public.open_cash_session(10,br);
 claim:=public.prepare_checkout_link(op,br,cart,null,null,15,null,null);
 rid:=(claim->>'id')::uuid;
 assert (claim->>'new')::boolean;
 assert public.prepare_checkout_link(op,br,cart,null,null,15,null,null)->>'new'='false';
 assert not has_function_privilege('authenticated','public.record_checkout_payment(uuid,text,text,timestamptz,numeric,text,text,timestamptz)','execute');
 begin
  perform public.prepare_checkout_link(other,br,cart,null,null,1,null,null);
  raise exception using errcode='XX000',message='Altered price accepted';
 exception when raise_exception then null; end;
 reset role;
 perform public.record_checkout_payment(rid,'fixture1','pending',now(),15,'MXN','1234567',null);
 perform public.record_checkout_payment(rid,'fixture1','approved',now(),15,'MXN','1234567',now());
 perform public.record_checkout_payment(rid,'fixture1','approved',now(),15,'MXN','1234567',now());
 perform public.record_checkout_payment(rid,'fixture2','rejected',now(),15,'MXN','1234567',null);
 select s.payment_method,r.status into method,result from public.pos_payment_requests r left join public.sales s on s.id=r.sale_id where r.id=rid;
 assert result='approved' and method='payment_link','Expected a recorded sale, got '||result;
 assert (select count(*) from public.sales where business_id=b)=1;
 assert (select stock from public.branch_inventory where branch_id=br and product_id=item)=0;
 assert (select count(*) from public.inventory_movements where business_id=b and movement_type='sale')=1;

 -- Another customer consumes the only remaining unit after the link exists.
 update public.branch_inventory set stock=1 where branch_id=br and product_id=item;
 set local role authenticated;
 claim:=public.prepare_checkout_link(other,br,cart,null,null,15,null,null);
 reset role;
 rid:=(claim->>'id')::uuid;
 update public.branch_inventory set stock=0 where branch_id=br and product_id=item;
 perform public.record_checkout_payment_reconciled(rid,'fixture3','approved',now(),15,'MXN','1234567',now(),0,'accredited');
 assert (select status='paid_unrecorded' and fulfillment_issue='stock' and sale_id is null from public.pos_payment_requests where id=rid);
 set local role authenticated;
 assert (public.get_checkout_fulfillment(rid)->'items'->0->>'shortage')::numeric=1;
 assert (public.get_checkout_fulfillment(rid)->>'can_request_refund')::boolean;
 reset role;
 update public.branch_inventory set stock=1 where branch_id=br and product_id=item;
 perform public.record_checkout_payment_reconciled(rid,'fixture3','approved',now(),15,'MXN','1234567',now(),0,'accredited');
 perform public.record_checkout_payment_reconciled(rid,'fixture3','approved',now(),15,'MXN','1234567',now(),0,'accredited');
 assert (select status='approved' and sale_id is not null and fulfillment_issue is null from public.pos_payment_requests where id=rid);
 assert (select count(*) from public.sales where business_id=b)=2;
 assert (select stock from public.branch_inventory where branch_id=br and product_id=item)=0;
 -- Third payment has no stock; choose the refund path instead.
 update public.branch_inventory set stock=1 where branch_id=br and product_id=item;
 set local role authenticated;
 claim:=public.prepare_checkout_link(gen_random_uuid(),br,cart,null,null,15,null,null);
 reset role;
 rid:=(claim->>'id')::uuid;
 update public.branch_inventory set stock=0 where branch_id=br and product_id=item;
 perform public.record_checkout_payment_reconciled(rid,'fixture4','approved',now(),15,'MXN','1234567',now(),0,'accredited');
 set local role authenticated;
 perform public.hold_checkout_for_refund(rid);
 perform public.hold_checkout_for_refund(rid);
 reset role;
 update public.branch_inventory set stock=1 where branch_id=br and product_id=item;
 perform public.record_checkout_payment_reconciled(rid,'fixture4','approved',now()+interval '1 second',15,'MXN','1234567',now(),0,'accredited');
 assert (select sale_id is null and refund_requested_at is not null from public.pos_payment_requests where id=rid);
 assert (select stock from public.branch_inventory where branch_id=br and product_id=item)=1;
 perform public.record_checkout_payment_reconciled(rid,'fixture4','approved',now()+interval '2 seconds',15,'MXN','1234567',now(),5,'partially_refunded');
 assert (select status='review' and refund_confirmed_at is null from public.pos_payment_requests where id=rid);
 perform public.record_checkout_payment_reconciled(rid,'fixture4','refunded',now()+interval '3 seconds',15,'MXN','1234567',now(),15,'refunded');
 perform public.record_checkout_payment_reconciled(rid,'fixture4','approved',now()+interval '1 second',15,'MXN','1234567',now(),0,'accredited');
 assert (select status='refunded' and sale_id is null and refund_confirmed_at is not null from public.pos_payment_requests where id=rid);
 assert (select stock from public.branch_inventory where branch_id=br and product_id=item)=1;
 assert (select count(*) from public.sales where business_id=b)=2;
 assert not has_function_privilege('anon','public.hold_checkout_for_refund(uuid)','execute');
end $test$;
select 'PASS POS-003: stock shortage, recovery, refund hold, verified refund and no duplicate sale' as result;
rollback;
