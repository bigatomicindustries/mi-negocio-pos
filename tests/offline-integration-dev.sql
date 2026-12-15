-- DEV only, with one open test register and no promotions. Roll back all test rows.
begin;
do $test$
declare a uuid; br uuid; c uuid; l uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); product jsonb; data jsonb; result jsonb; qty numeric; r jsonb;
begin
 select p.id,x.branch_id,x.id into strict a,br,c from public.cash_sessions x join public.profiles p using(business_id) where p.active and p.role='admin' and x.status='open' limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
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
end $test$; select 'ok' as integration; rollback;
