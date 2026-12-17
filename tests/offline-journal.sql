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
 update pos_internal.offline_policy set allow_v2=true;
 set local role authenticated;
 assert not public.offline_pilot_enabled(br);
 begin
   perform public.offline_pos_v1(br,'open',l,jsonb_build_object('cash',c,'protocol',2,'limit',3));
   raise exception 'pilot not enforced' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Sucursal no autorizada%'; end;
 reset role;
 assert not exists(select from pos_internal.offline_stock where session_id=l);
 assert not exists(select from pos_internal.offline_sessions where id=l);
 insert into pos_internal.offline_pilots values(b,br,now()+interval '24 hours');
 assert public.offline_pilot_enabled(br);
 assert not public.offline_pilot_enabled(other_br);
 args:=jsonb_build_object('cash',c,'limit',3,'protocol',2);
 set local role authenticated;
 assert public.offline_pos_v1(br,'abandon',op2)->>'abandoned'='true';
 begin
   perform public.offline_pos_v1(br,'open',op2,args);
   raise exception 'late open accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Solicitud descartada%'; end;
 r:=public.offline_pos_v1(br,'open',l,args);
 assert r=public.offline_pos_v1(br,'open',l,args);
 reset role;
 insert into public.product_price_versions(business_id,product_id,version,sale_price,valid_from) values(b,p,1,15,statement_timestamp()-interval '1 hour');
 update public.products set sale_price=18 where id=p;
 update pos_internal.offline_pilots set valid_until=now()-interval '1 second' where branch_id=br;
 assert not public.offline_pilot_enabled(br);
 update pos_internal.offline_policy set allow_open=false;
 set local role authenticated;
 data:=jsonb_build_object('id',op,'sequence',1,'createdAt',clock_timestamp(),'lines',jsonb_build_array(jsonb_build_object('product_id',p,'unitPrice',1500,'quantity',1)),'total',1500,'paid',2000);
 begin
   perform public.offline_pos_v1(br,'sale',l,jsonb_set(data,'{lines,0,unitPrice}','1000'));
   raise exception 'price accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Precio%'; end;
 begin
   perform public.offline_pos_v1(br,'sale',l,data||'{"sequence":2}');
   raise exception 'gap accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Secuencia%'; end;
 result:=public.offline_pos_v1(br,'sale',l,data);
 assert result->>'status'='synced' and result->>'operation'=op::text and result->>'total'='1500';
 assert result=public.offline_pos_v1(br,'sale',l,data);
 assert result=public.offline_pos_v1(br,'refund',l,data);
 begin
   perform public.offline_pos_v1(br,'finish',l,'{"manifest":[]}');
   raise exception 'partial backup accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Manifiesto%'; end;
 args2:=jsonb_build_object('manifest',jsonb_build_array(op));
 assert public.offline_pos_v1(br,'audit',l)->'manifest'=args2->'manifest';
 assert public.offline_pos_v1(br,'finish',l,args2)->>'finished'='true';
 assert public.offline_pos_v1(br,'finish',l,args2)->>'finished'='true';
 begin
   perform public.offline_pos_v1(br,'open',gen_random_uuid(),args);
   raise exception 'flag ignored' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Nuevas%'; end;
 reset role;
 assert (select count(*) from public.sales where client_operation_id=op)=1;
 assert (select total=15 and paid_amount=20 and change_due=5 and cash_session_id=c from public.sales where client_operation_id=op);
 assert (select count(*)=1 and sum(subtotal)=15 and min(unit_price)=15 from public.sale_items where product_id=p);
 assert (select stock=9 from public.branch_inventory where branch_id=br and product_id=p);
 assert (select count(*)=1 and sum(quantity)=-1 from public.inventory_movements where product_id=p and movement_type='sale');
 assert not exists(select from pos_internal.offline_stock where session_id=l);
end $qa$;
select 'ok' as journal;
rollback;
