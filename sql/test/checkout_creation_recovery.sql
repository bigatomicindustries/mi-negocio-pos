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
 claim:=public.prepare_checkout_link_recoverable(op,br,cart,null,null,15,null,null);
 rid:=(claim->>'id')::uuid;
 assert (claim->>'new')::boolean;
 assert public.prepare_checkout_link_recoverable(op,br,cart,null,null,15,null,null)->>'new'='false';
 assert public.prepare_checkout_link_recoverable(other,br,cart,null,null,15,null,null)->>'id'=rid::text;
 assert jsonb_array_length(public.list_checkout_creation_recovery(br))=1;
 begin
  perform public.acknowledge_checkout_creation(rid);
  raise exception 'Acknowledged unknown request' using errcode='XX000';
 exception when raise_exception then null; end;
 reset role;
 update public.pos_payment_requests set preference_id='fixture-pref',checkout_url='https://www.mercadopago.com.mx/checkout/v1/redirect?pref_id=fixture',status='pending' where id=rid;
 set local role authenticated;
 perform public.acknowledge_checkout_creation(rid);
 assert jsonb_array_length(public.list_checkout_creation_recovery(br))=0;
 perform public.abandon_checkout_intent(br,other);
 begin
  perform public.prepare_checkout_link_recoverable(other,br,cart,null,null,15,null,null);
  raise exception 'Abandoned intent dispatched' using errcode='XX000';
 exception when raise_exception then null; end;
 claim:=public.prepare_checkout_link_recoverable(gen_random_uuid(),br,cart,null,null,15,null,null);
 assert (claim->>'new')::boolean;
 reset role;
 assert (select count(*) from public.pos_payment_requests where business_id=b)=2;
end $test$;
select 'PASS POS-004 durable checkout recovery and late request fence' as result;
rollback;
