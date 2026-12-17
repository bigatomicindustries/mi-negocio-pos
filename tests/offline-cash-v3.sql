-- Synthetic fixtures only, rolled back even on success.
begin;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); device uuid:=gen_random_uuid(); m1 uuid:=gen_random_uuid(); m2 uuid:=gen_random_uuid(); closing uuid:=gen_random_uuid(); c uuid; l uuid:=gen_random_uuid(); product jsonb; data jsonb; qty numeric; r jsonb; args jsonb; args2 jsonb; result jsonb; replay jsonb; list jsonb;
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
 insert into pos_internal.offline_cash_v3_pilots values(b,br,now()+interval '24 hours');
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
 begin
   perform public.offline_cash_v3(br,l,device,'enroll');
   raise exception 'disabled v3 accepted' using errcode='XX000';
 exception when sqlstate '55000' then null; end;
 reset role;
 update pos_internal.offline_policy set allow_cash_v3=true;
 set local role authenticated;
 result:=public.offline_cash_v3(br,l,device,'enroll');
 assert result->>'protocol'='3' and result->>'cashId'=c::text and (result->>'expectedCents')::numeric=10000;
 assert result=public.offline_cash_v3(br,l,device,'enroll');
 begin
   perform public.offline_cash_v3(br,l,gen_random_uuid(),'audit');
   raise exception 'wrong device accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 begin
   perform public.offline_pos_v1(br,'finish',l,'{"manifest":[]}');
   raise exception 'legacy finish accepted' using errcode='XX000';
 exception when sqlstate '55000' then null; end;
 reset role;
 update pos_internal.offline_policy set allow_cash_v3=false;
 set local role authenticated;
 data:=jsonb_build_object('id',op,'sequence',1,'createdAt',clock_timestamp(),'lines',jsonb_build_array(jsonb_build_object('product_id',p,'unitPrice',1500,'quantity',1)),'total',1500,'paid',2000);
 assert public.offline_pos_v1(br,'sale',l,data)->>'status'='synced';
 args2:=jsonb_build_object('id',m1,'sequence',1,'createdAt',clock_timestamp(),'salesManifest',jsonb_build_array(op),'movementType','income','amountCents',2000,'concept','QA entrada');
 result:=public.offline_cash_v3(br,l,device,'movement',args2);
 assert result->>'status'='synced' and (result->>'amountCents')::numeric=2000;
 assert result=public.offline_cash_v3(br,l,device,'movement',args2);
 begin
   perform public.offline_cash_v3(br,l,device,'movement',args2||'{"amountCents":3000}');
   raise exception 'changed replay accepted' using errcode='XX000';
 exception when unique_violation then null; end;
 args2:=jsonb_build_object('id',m2,'sequence',2,'createdAt',clock_timestamp(),'salesManifest',jsonb_build_array(op),'movementType','expense','amountCents',500,'concept','QA retiro');
 begin
   perform public.offline_cash_v3(br,l,device,'movement',args2||'{"sequence":3}');
   raise exception 'sequence gap accepted' using errcode='XX000';
 exception when invalid_parameter_value then null; end;
 begin
   perform public.offline_cash_v3(br,l,device,'movement',args2||'{"salesManifest":[]}');
   raise exception 'missing sales accepted' using errcode='XX000';
 exception when invalid_parameter_value then null; end;
 assert public.offline_cash_v3(br,l,device,'movement',args2)->>'status'='synced';
 result:=public.offline_cash_v3(br,l,device,'audit');
 assert (result->>'expectedCents')::numeric=13000;
 assert result->'cashManifest'=jsonb_build_array(m1,m2);
 args2:=jsonb_build_object('id',closing,'sequence',3,'createdAt',clock_timestamp(),'salesManifest',jsonb_build_array(op),'cashManifest',jsonb_build_array(m1,m2),'countedCents',12900,'expectedCents',13000,'confirmSharedDrawer',true);
 begin
   perform public.offline_cash_v3(br,l,device,'close',args2||'{"cashManifest":[]}');
   raise exception 'partial manifest accepted' using errcode='XX000';
 exception when invalid_parameter_value then null; end;
 begin
   perform public.offline_cash_v3(br,l,device,'close',args2||'{"expectedCents":10000}');
   raise exception 'stale count accepted' using errcode='XX000';
 exception when sqlstate '55000' then null; end;
 reset role;
 assert exists(select 1 from pos_internal.offline_stock where session_id=l);
 assert (select status='open' from public.cash_sessions where id=c);
 assert not has_table_privilege('authenticated','pos_internal.offline_cash_events','SELECT');
 assert not has_function_privilege('anon','public.offline_cash_v3(uuid,uuid,uuid,text,jsonb)','EXECUTE');
 perform set_config('request.jwt.claim.sub',foreign_user::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',foreign_user,'role','authenticated')::text,true);
 set local role authenticated;
 begin
   perform public.offline_cash_v3(br,l,device,'audit');
   raise exception 'cross tenant accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 reset role;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 set local role authenticated;
 result:=public.offline_cash_v3(br,l,device,'close',args2);
 assert result->>'status'='closed' and (result->>'differenceCents')::numeric=-100;
 assert result=public.offline_cash_v3(br,l,device,'close',args2);
 reset role;
 assert (select status='closed' and expected_amount=130 and closing_amount=129 and difference=-1 from public.cash_sessions where id=c);
 assert (select count(*) from public.cash_movements where reference_id in (m1,m2))=2;
 assert (select count(*) from public.sales where client_operation_id=op)=1;
 assert not exists(select 1 from pos_internal.offline_stock where session_id=l);
 assert (select count(*) from pos_internal.offline_cash_events where session_id=l)=3;
end $qa$;
select 'ok' as offline_cash_v3;
rollback;
