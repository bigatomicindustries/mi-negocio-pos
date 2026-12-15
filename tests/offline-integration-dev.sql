-- Synthetic fixtures only, rolled back even on success.
begin;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); c uuid; l uuid:=gen_random_uuid(); product jsonb; data jsonb; qty numeric; r jsonb; args jsonb; args2 jsonb; result jsonb; replay jsonb; list jsonb;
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
 r:=public.offline_pos_v1(br,'open',l,jsonb_build_object('cash',c,'limit',1));
 product:=r->'catalog'->0;
 select stock into qty from branch_inventory where branch_id=br and product_id=(product->>'id')::uuid;
 begin
 update public.cash_sessions set status='closed' where id=c;
 raise exception 'cash guard failed';
 exception when raise_exception then if sqlerrm not like 'Finaliza%' then raise;end if;end;
 begin
 update public.branch_inventory set stock=0 where branch_id=br and product_id=(product->>'id')::uuid;
 raise exception 'inventory guard failed';
 exception when raise_exception then if sqlerrm not like 'Existencias reservadas%' then raise;end if;end;
 data:=jsonb_build_object('id',op,'createdAt',clock_timestamp(),'lines',jsonb_build_array(jsonb_build_object('product_id',product->>'id','unitPrice',product->'price','quantity',1)),'total',product->'price','paid',product->'price');
 begin
 perform public.offline_pos_v1(br,'sale',gen_random_uuid(),data);
 raise exception 'wrong session accepted';
 exception when raise_exception then if sqlerrm not like 'La autorización%' then raise;end if;end;
 result:=public.offline_pos_v1(br,'sale',l,data);
 if result->>'status'<>'synced' or result<>public.offline_pos_v1(br,'sale',l,data) or result<>public.offline_pos_v1(br,'refund',l,data) then raise exception 'retry failed'; end if;
 if (select count(*) from sales where client_operation_id=op and cash_session_id=c)<>1 then raise exception 'not one sale';end if;
 if (select stock from branch_inventory where branch_id=br and product_id=(product->>'id')::uuid)<>qty-1 then raise exception 'wrong inventory';end if;
 data:=data||jsonb_build_object('id',gen_random_uuid());
 begin
 perform public.offline_pos_v1(br,'sale',l,data);
 raise exception 'oversold';
 exception when raise_exception then if sqlerrm not like 'Cantidad superior%' then raise;end if;end;
 result:=public.offline_pos_v1(br,'refund',l,data);
 if result->>'status'<>'refunded' or public.offline_pos_v1(br,'sale',l,data)<>result then raise exception 'refund failed';end if;
 perform public.offline_pos_v1(br,'finish',l);
 if exists(select 1 from pos_internal.offline_stock where session_id=l) then raise exception 'stock not released';end if;
end $qa$; select 'ok' as integration; rollback;
