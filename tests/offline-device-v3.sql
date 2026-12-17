-- Synthetic fixtures only, rolled back even on success.
begin;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); device uuid:=gen_random_uuid(); key_hex text:=repeat('ab',32); wire text; mac text; activation jsonb; movement uuid:=gen_random_uuid(); closing uuid:=gen_random_uuid(); c uuid; l uuid:=gen_random_uuid(); product jsonb; data jsonb; qty numeric; r jsonb; args jsonb; args2 jsonb; result jsonb; replay jsonb; list jsonb;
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
 c:=gen_random_uuid();
 update pos_internal.offline_policy set allow_v2=true,allow_cash_v3=true;
 insert into pos_internal.offline_pilots values(b,br,now()+interval '24 hours');
 insert into pos_internal.offline_cash_v3_pilots values(b,br,now()+interval '24 hours');
 set local role authenticated;
 begin
   perform public.offline_device_prepare(br,l,device,c,10000,3,key_hex);
   raise exception 'disabled accepted' using errcode='XX000';
 exception when sqlstate '55000' then null; end;
 reset role;
 update pos_internal.offline_policy set allow_device_v3=true;
 set local role authenticated;
 r:=public.offline_device_prepare(br,l,device,c,10000,3,key_hex);
 assert r=public.offline_device_prepare(br,l,device,c,10000,3,key_hex);
 assert (r->>'fundCents')::numeric=10000;
 begin
   perform public.register_web_cash_movement(c,'income',1,'QA no autorizado',gen_random_uuid());
   raise exception 'other cash writer accepted' using errcode='XX000';
 exception when sqlstate '55000' then null; end;
 begin
   perform public.close_cash_session(c,100);
   raise exception 'legacy cash close accepted' using errcode='XX000';
 exception when raise_exception then assert sqlerrm like 'Finaliza la terminal%'; end;
 begin
   perform public.offline_device_prepare(br,l,device,c,20000,3,key_hex);
   raise exception 'changed preparation accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 data:=jsonb_build_object('id',op,'sequence',1,'createdAt',clock_timestamp(),'lines',jsonb_build_array(jsonb_build_object('product_id',p,'unitPrice',1500,'quantity',1)),'total',1500,'paid',2000);
 begin
   perform public.offline_pos_v1(br,'sale',l,data);
   raise exception 'unsigned sale accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 begin
   perform public.offline_cash_v3(br,l,device,'audit');
   raise exception 'unsigned cash accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 activation:=jsonb_build_object('createdAt',clock_timestamp(),'fundCents',10000);
 wire:=activation::text;
 begin
   perform public.offline_device_submit(br,l,device,'activate',wire,repeat('00',32));
   raise exception 'bad signature accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 reset role;
 mac:=encode(extensions.hmac(convert_to('mi-negocio-v3:'||l::text||':'||device::text||':activate:'||wire,'UTF8'),decode(key_hex,'hex'),'sha256'),'hex');
 set local role authenticated;
 result:=public.offline_device_submit(br,l,device,'activate',wire,mac);
 assert result->>'status'='activated';
 assert result=public.offline_device_submit(br,l,device,'activate',wire,mac);
 reset role;
 data:=data||jsonb_build_object('createdAt',clock_timestamp());
 wire:=data::text;
 mac:=encode(extensions.hmac(convert_to('mi-negocio-v3:'||l::text||':'||device::text||':sale:'||wire,'UTF8'),decode(key_hex,'hex'),'sha256'),'hex');
 set local role authenticated;
 result:=public.offline_device_submit(br,l,device,'sale',wire,mac);
 assert result->>'status'='synced';
 assert result=public.offline_device_submit(br,l,device,'sale',wire,mac);
 begin
   perform public.offline_device_submit(br,l,device,'sale',(data||'{"total":1}')::text,mac);
   raise exception 'tampering accepted' using errcode='XX000';
 exception when insufficient_privilege then null; end;
 reset role;
 wire:=jsonb_build_object('id',movement,'sequence',1,'createdAt',clock_timestamp(),'salesManifest',jsonb_build_array(op),'movementType','income','amountCents',500,'concept','QA')::text;
 mac:=encode(extensions.hmac(convert_to('mi-negocio-v3:'||l::text||':'||device::text||':movement:'||wire,'UTF8'),decode(key_hex,'hex'),'sha256'),'hex');
 set local role authenticated;
 result:=public.offline_device_submit(br,l,device,'movement',wire,mac);
 assert result->>'status'='synced';
 assert result=public.offline_device_submit(br,l,device,'movement',wire,mac);
 reset role;
 wire:=jsonb_build_object('id',closing,'sequence',2,'createdAt',clock_timestamp(),'salesManifest',jsonb_build_array(op),'cashManifest',jsonb_build_array(movement),'countedCents',12000,'expectedCents',12000,'confirmSharedDrawer',true)::text;
 mac:=encode(extensions.hmac(convert_to('mi-negocio-v3:'||l::text||':'||device::text||':close:'||wire,'UTF8'),decode(key_hex,'hex'),'sha256'),'hex');
 set local role authenticated;
 result:=public.offline_device_submit(br,l,device,'close',wire,mac);
 assert result->>'status'='closed';
 assert result=public.offline_device_submit(br,l,device,'close',wire,mac);
 reset role;
 assert (select status='closed' and expected_amount=120 from public.cash_sessions where id=c);
 assert (select count(*) from public.sales where client_operation_id=op)=1;
 assert (select count(*) from public.cash_movements where reference_id=movement)=1;
 assert not has_table_privilege('authenticated','pos_internal.offline_device_v3','SELECT');
 assert not has_table_privilege('authenticated','pos_internal.offline_device_write_context','INSERT');
 assert not exists(select 1 from pos_internal.offline_device_write_context);
 assert not has_function_privilege('authenticated','pos_internal.offline_pos_v1(uuid,text,uuid,jsonb)','EXECUTE');
end $qa$;
select 'ok' as offline_device_v3;
rollback;
