begin;
set local statement_timeout='40s';
set local plpgsql.check_asserts=on;
do $qa$
declare
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); other_b uuid:=gen_random_uuid(); other_br uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); foreign_user uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); plan uuid;
 op uuid:=gen_random_uuid(); op2 uuid:=gen_random_uuid(); d jsonb; e jsonb; cart jsonb; book jsonb; empty jsonb:='{"version":1,"active":null,"waiting":[]}'; r jsonb; args jsonb; rev bigint; scope text; link_id uuid:=gen_random_uuid(); many jsonb; linkdraft jsonb; link_items jsonb;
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

 cart:=jsonb_build_array(jsonb_build_object('id',p,'name','QA product','barcode',null,'sale_unit','piece','stock',10,'minimum_stock',0,'sale_price',15,'quantity',1));
 d:=jsonb_build_object('id',op,'updatedAt',100,'cart',cart,'manualKind','percent','manualValue','');
 e:=jsonb_set(d,'{id}',to_jsonb(op2));
 book:=jsonb_build_object('version',1,'active',d,'waiting',jsonb_build_array(e));
 scope:=b::text||':'||u::text||':'||br::text;
 set local role authenticated;
 assert (public.get_sale_draft_book(br,scope)->>'revision')::bigint=0;
 r:=public.save_sale_draft_book(br,0,book,false,scope);assert (r->>'revision')::bigint=1;
 assert public.get_sale_draft_book(br,scope)->'book'=book;
 assert public.save_sale_draft_book(br,0,book,false,scope)->'book'=book; -- lost save response
 begin perform public.save_sale_draft_book(br,0,empty,false,scope);raise exception 'stale writer accepted' using errcode='XX000';exception when serialization_failure then null;end;
 begin perform public.get_sale_draft_book(other_br,scope);raise exception 'foreign branch accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',cashier::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
 begin perform public.get_sale_draft_book(br,scope);raise exception 'old cashier scope accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
 scope:=b::text||':'||cashier::text||':'||br::text;
 assert public.get_sale_draft_book(br,scope)->'book'=empty;
 begin perform public.save_sale_draft_book(br,0,book,false,scope);raise exception 'foreign draft ID accepted' using errcode='XX000';exception when serialization_failure then null;end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 scope:=b::text||':'||u::text||':'||br::text;
 assert public.save_sale_draft_book(br,0,book,true,scope)->'book'=book; -- duplicate import
 perform public.open_cash_session(100,br);
 args:=jsonb_build_object('p_client_operation_id',op,'p_items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',2)),'p_paid_amount',30,'p_payment_method','cash','p_branch_id',br,'p_expected_total',30,'p_manual_kind',null,'p_manual_value',null);
 begin perform public.prepare_recoverable_web_sale(args);raise exception 'changed quantity accepted' using errcode='XX000';exception when serialization_failure then null;end;
 assert public.get_sale_draft_book(br,scope)->'book'=book;
 args:=jsonb_set(jsonb_set(jsonb_set(args,'{p_items,0,quantity}','1'),'{p_paid_amount}','15'),'{p_expected_total}','15');
 assert public.prepare_recoverable_web_sale(args)->>'status'='pending';
 r:=public.get_sale_draft_book(br,scope);
 assert (r->>'revision')::bigint=2 and r->'book'->'active'='null'::jsonb and r->'book'->'waiting'=jsonb_build_array(e);
 assert public.save_sale_draft_book(br,0,book,true,scope)->'book'=r->'book'; -- imported journal UUID not resurrected
 assert public.confirm_recoverable_web_sale(br,op)->>'status'='committed';
 assert public.acknowledge_recoverable_web_sale(br,op);
 assert public.save_sale_draft_book(br,2,empty,false,scope)->'book'=empty;
 assert public.save_sale_draft_book(br,0,book,true,scope)->'book'=empty; -- discarded too
 -- More than 30 waiting records and one active draft for the payment link.
 select jsonb_agg(jsonb_set(d,'{id}',to_jsonb(gen_random_uuid()))) into many from generate_series(1,35);
 linkdraft:=jsonb_set(jsonb_set(d,'{id}',to_jsonb(link_id)),'{manualValue}','"5"');
 book:=jsonb_build_object('version',1,'active',linkdraft,'waiting',many);
 r:=public.save_sale_draft_book(br,3,book,false,scope);
 assert jsonb_array_length(public.get_sale_draft_book(br,scope)->'book'->'waiting')=35;
 args:=jsonb_set(args,'{p_client_operation_id}',to_jsonb(link_id));
 begin perform public.prepare_recoverable_web_sale(args);raise exception 'stale discount accepted' using errcode='XX000';exception when serialization_failure then null;end;
 reset role;
 -- Exercise the real link table trigger; no provider request is made.
 link_items:=jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1));
 insert into public.pos_payment_requests(business_id,branch_id,seller_id,operation_id,collector_id,input,snapshot,amount,concept)
 values(b,br,u,link_id,'QA-only',jsonb_build_object('items',link_items,'kind','percent','value',5),'{}',14.25,'QA AF06');
 set local role authenticated;
 r:=public.get_sale_draft_book(br,scope);
 assert r->'book'->'active'='null'::jsonb and jsonb_array_length(r->'book'->'waiting')=35;
 assert public.save_sale_draft_book(br,0,book,true,scope)->'book'=r->'book';
 args:=jsonb_set(jsonb_set(args,'{p_manual_kind}','"percent"'),'{p_manual_value}','5');
 begin perform public.prepare_recoverable_web_sale(args);raise exception 'link UUID accepted as cash sale' using errcode='XX000';exception when serialization_failure then null;end;
 reset role;
 assert (select state from pos_internal.sale_draft_ids where business_id=b and id=link_id)='link';
 assert (select count(*) from public.sales where business_id=b)=1;
 assert (select stock from public.branch_inventory where product_id=p and branch_id=br)=9;
 assert not has_table_privilege('authenticated','pos_internal.sale_draft_books','select');
 assert (select state from pos_internal.sale_draft_ids where business_id=b and id=op)='sale';
 assert (select state from pos_internal.sale_draft_ids where business_id=b and id=op2)='discarded';
end $qa$;
set constraints all immediate;
rollback;
select 'PASS AF-06: server drafts, 35 waiting, owner isolation, CAS, import replay, atomic sale/link handoff and no resurrection' result;
