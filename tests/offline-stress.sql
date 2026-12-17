-- Synthetic fixtures only, rolled back even on success.
begin;
set local statement_timeout='110s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); c uuid; l uuid:=gen_random_uuid(); product jsonb; data jsonb; qty numeric; r jsonb; ids uuid[]:='{}'; i integer; args jsonb; args2 jsonb; result jsonb; replay jsonb; list jsonb;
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
 select id into strict c from public.cash_sessions where branch_id=br and status='open';
 update pos_internal.offline_policy set allow_v2=true;
 insert into pos_internal.offline_pilots values(b,br,now()+interval '24 hours');
 assert public.offline_pilot_enabled(br);
 assert not public.offline_pilot_enabled(other_br);
 for i in 1..10 loop
   p:=gen_random_uuid();
   insert into public.products(id,business_id,name,cost_price,sale_price,sale_unit) values(p,b,'QA '||i,5,15,'piece');
   insert into public.branch_inventory(business_id,branch_id,product_id,stock) values(b,br,p,100) on conflict(branch_id,product_id) do update set stock=100;
 end loop;
 set local role authenticated;
 r:=public.offline_pos_v1(br,'open',l,jsonb_build_object('cash',c,'limit',100,'protocol',2));
 select jsonb_agg(value) into list from jsonb_array_elements(r->'catalog') where (value->>'stock')::int=100;
 for i in 1..1000 loop
   op:=gen_random_uuid();
   ids:=array_append(ids,op);
   product:=list->((i-1)/100);
   data:=jsonb_build_object('id',op,'sequence',i,'createdAt',clock_timestamp(),'lines',jsonb_build_array(jsonb_build_object('product_id',product->>'id','unitPrice',1500,'quantity',1)),'total',1500,'paid',2000);
   result:=public.offline_pos_v1(br,'sale',l,data);
   assert result->>'status'='synced' and result=public.offline_pos_v1(br,'sale',l,data);
 end loop;
 assert public.offline_pos_v1(br,'finish',l,jsonb_build_object('manifest',ids))->>'finished'='true';
 result:=public.get_pos_cash_summary(c);
 assert (result->>'cash_net')::numeric=15000;
 assert (result->>'expected')::numeric=15100;
 assert (result->>'net_income')::numeric=15000;
 assert (result->>'net_cost')::numeric=5000;
 assert (result->>'gross_profit')::numeric=10000;
 reset role;
 assert (select count(distinct client_operation_id)=1000 and count(*)=1000 and sum(total)=15000 and sum(paid_amount-change_due)=15000 from public.sales where cash_session_id=c);
 assert (select sum(stock)=10 from public.branch_inventory where branch_id=br);
 assert (select sum(quantity)=-1000 and count(*)=1000 from public.inventory_movements where branch_id=br and movement_type='sale');
end $qa$;
select '1000 sales + 1000 retries' as stress;
rollback;
