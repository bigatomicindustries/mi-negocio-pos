begin;
-- Disposable CI snapshot lacks live SELECT grants; restore only for this rollback-only test.
grant select on public.inventory_transfers,public.inventory_transfer_items,public.branches,public.products,public.profile_branches to authenticated;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 dest uuid:=gen_random_uuid(); dest2 uuid:=gen_random_uuid(); foreign_dest uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid();
 oldest uuid:=gen_random_uuid(); row_id uuid; result jsonb; a jsonb; page2 jsonb; page3 jsonb; n integer;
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

 insert into public.branches(id,business_id,name,is_main) values(dest,b,'QA destino A',false),(dest2,b,'QA destino B',false),(foreign_dest,other_b,'QA foreign destination',false);
 insert into public.profile_branches(profile_id,branch_id,business_id) values(u,dest,b),(u,dest2,b),(foreign_user,foreign_dest,other_b);
 insert into public.products(id,business_id,name,barcode,cost_price,sale_price,sale_unit) values(p2,b,'QA present name','QA-AF04-BAR',3,12,'piece');
 for n in 1..61 loop
  row_id:=case when n=1 then oldest else gen_random_uuid() end;
  insert into public.inventory_transfers(id,business_id,source_branch_id,destination_branch_id,status,sent_at,sent_by,received_at,received_by,request_items)
  values(row_id,b,case when n=2 then dest else br end,case when n=2 then br when n=1 then dest2 else dest end,
    case when n=1 then 'cancelled' when n=2 then 'in_transit' else 'received' end,
    case when n=1 then '2025-01-01 06:00:00+00'::timestamptz else '2025-01-02 06:00:00+00'::timestamptz end,u,
    case when n>2 then '2025-01-02 08:00:00+00'::timestamptz end,case when n>2 then u end,
    jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1)));
  insert into public.inventory_transfer_items(transfer_id,product_id,product_name,sale_unit,quantity) values(row_id,p,'QA common','piece',1);
  if n=1 then insert into public.inventory_transfer_items(transfer_id,product_id,product_name,sale_unit,quantity) values(row_id,p2,'QA historical name','piece',2);end if;
 end loop;
 insert into public.inventory_transfers(id,business_id,source_branch_id,destination_branch_id,status,sent_at,sent_by,request_items)
 values(gen_random_uuid(),other_b,other_br,foreign_dest,'cancelled','2025-01-01 06:00:00+00',foreign_user,'[]');
 set local role authenticated;
 a:=public.list_inventory_transfer_history(br);
 page2:=public.list_inventory_transfer_history(br,p_offset=>25);
 page3:=public.list_inventory_transfer_history(br,p_offset=>50);
 assert (a->>'total')::int=61 and jsonb_array_length(a->'rows')=25 and jsonb_array_length(page2->'rows')=25 and jsonb_array_length(page3->'rows')=11;
 assert page3->'rows'->10->>'id'=oldest::text;
 assert (select count(distinct x->>'id') from jsonb_array_elements((a->'rows')||(page2->'rows')||(page3->'rows')) x)=61;
 result:=public.list_inventory_transfer_history(br,p_folio=>left(oldest::text,12));
 assert (result->>'total')::int=1 and result->'rows'->0->>'id'=oldest::text;
 result:=public.list_inventory_transfer_history(br,p_from=>'2025-01-01',p_to=>'2025-01-01',p_product=>'historical NAME',p_counterparty=>dest2,p_status=>'cancelled');
 assert (result->>'total')::int=1 and jsonb_array_length(result->'rows'->0->'items')=2;
 assert (public.list_inventory_transfer_history(br,p_product=>'QA-AF04-BAR')->>'total')::int=1;
 assert (public.list_inventory_transfer_history(br,p_product=>'%')->>'total')::int=0;
 assert (public.list_inventory_transfer_history(br,p_counterparty=>foreign_dest)->>'total')::int=0;
 assert (public.list_inventory_transfer_history(br,p_status=>'in_transit')->>'total')::int=1;
 assert jsonb_array_length(a->'branches')=2;
 begin perform public.list_inventory_transfer_history(other_br);raise exception 'foreign access accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
 begin perform public.list_inventory_transfer_history(br,p_from=>'2025-02-01',p_to=>'2025-01-01');raise exception 'invalid dates accepted' using errcode='XX000';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claim.sub',cashier::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
 begin perform public.list_inventory_transfer_history(br);raise exception 'cashier access accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
 reset role;
end $qa$;
rollback;
select 'PASS AF-04: 61 transfers, stable pages, old folio, combined filters, all items, permissions' result;
