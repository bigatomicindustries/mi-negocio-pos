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
 perform public.record_checkout_payment(rid,'fixture1','refunded',now()+interval '1 second',15,'MXN','1234567',now());
 assert (select status from public.pos_payment_requests where id=rid)='refunded';
 set local role authenticated;
 claim:=public.prepare_checkout_link(other,br,cart,null,null,15,null,null);
 reset role;
 rid:=(claim->>'id')::uuid;
 perform public.record_checkout_payment(rid,'fixture3','approved',now(),15,'MXN','1234567',now());
 assert (select status from public.pos_payment_requests where id=rid)='paid_unrecorded';
 update public.branch_inventory set stock=1 where branch_id=br and product_id=item;
 perform public.record_checkout_payment(rid,'fixture3','approved',now(),15,'MXN','1234567',now());
 assert (select status from public.pos_payment_requests where id=rid)='approved';
end $test$;
select 'Verified checkout SQL assertions' as result;
rollback;
