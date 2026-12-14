-- Synthetic test fixtures; run only against disposable CI or DEV. All writes roll back.
BEGIN;
SET LOCAL statement_timeout='45s';
SET LOCAL plpgsql.check_asserts=on;
DO $qa$
<<fixture>>
DECLARE
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); br2 uuid; u uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); p uuid; plan uuid;
 cash uuid; sale_id uuid; sale_item uuid; purchase_id uuid; purchase_item uuid;
 op uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); r jsonb; a jsonb; r2 jsonb; op_return uuid:=gen_random_uuid();
 op_purchase uuid:=gen_random_uuid(); op_supplier uuid:=gen_random_uuid(); op_paid uuid:=gen_random_uuid(); op_unpaid uuid:=gen_random_uuid(); op_closed uuid:=gen_random_uuid();
 sale_args jsonb; page1 jsonb; page2 jsonb; cashier_row uuid:=gen_random_uuid();
BEGIN
 SELECT id INTO STRICT plan FROM public.plans WHERE active AND max_users>=2 AND max_branches>=2 ORDER BY max_branches DESC,id LIMIT 1;
 INSERT INTO auth.users(id,email,aud,role,email_confirmed_at) VALUES(u,u::text||'@example.test','authenticated','authenticated',now()),(c,c::text||'@example.test','authenticated','authenticated',now());
 INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA durable operations',b::text);
 INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at) VALUES(b,plan,'active',now()+interval '30 days');
 INSERT INTO public.profiles(id,full_name,role,business_id) VALUES(u,'QA supervisor','admin',b),(c,'QA original cashier','cashier',b);
 INSERT INTO public.branches(id,business_id,name,is_main) VALUES(br,b,'QA source',true);
 INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES(u,br,b),(c,br,b);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 br2:=public.create_branch('QA destination','QA2');
 p:=(public.create_product('QA item','QA-'||b,5,15,100,1,br,'piece')->>'product_id')::uuid;
 cash:=(public.open_cash_session(1000,br)).id;

 -- Transfer: one immutable intent across browser reload and device changes.
 a:=jsonb_build_object('p_transfer_id',op,'p_source_branch_id',br,'p_destination_branch_id',br2,'p_items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',20)),'p_note','QA transfer');
 ASSERT public.get_pending_pos_operation('transfer',br,null) is null;
 ASSERT public.prepare_pos_operation('transfer',br,null,op,a)->>'status'='pending';
 BEGIN
  PERFORM public.prepare_pos_operation('transfer',br,null,other,jsonb_set(a,'{p_transfer_id}',to_jsonb(other)));
  RAISE EXCEPTION 'second intent accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  PERFORM public.prepare_pos_operation('transfer',br,null,op,jsonb_set(a,'{p_note}','"changed"'));
  RAISE EXCEPTION 'changed payload accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 r:=public.confirm_pos_operation(br,op);
 ASSERT r->>'status'='committed',r::text;
 ASSERT public.get_pending_pos_operation('transfer',br,null)->>'operation_id'=op::text;
 ASSERT public.confirm_pos_operation(br,op)=r;
 ASSERT public.ack_pos_operation(br,op);
 ASSERT public.get_pending_pos_operation('transfer',br,null) is null;
 PERFORM public.receive_inventory_transfer(op);

 -- Purchase and supplier return: exact server replay across active branch changes.
 a:=jsonb_build_object('p_client_operation_id',op_purchase,'p_branch_id',br,'p_number','QA-C-'||b,'p_supplier_id',null,'p_notes',null,'p_cash_session_id',cash,'p_items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',10,'unit_cost',5)));
 ASSERT public.prepare_pos_operation('purchase',br,null,op_purchase,a)->>'status'='pending';
 ASSERT public.get_pending_pos_operation('purchase',br2,null)->>'operation_id'=op_purchase::text;
 r:=public.confirm_pos_operation(br,op_purchase);
 ASSERT r->>'status'='committed',r::text;
 ASSERT public.confirm_pos_operation(br,op_purchase)=r;
 purchase_id:=(r->'response'->>'id')::uuid;
 ASSERT public.ack_pos_operation(br,op_purchase);
 RESET ROLE;
 SELECT id INTO STRICT purchase_item FROM public.purchase_items WHERE purchase_items.purchase_id=fixture.purchase_id;
 SET LOCAL ROLE authenticated;
 a:=jsonb_build_object('p_client_operation_id',op_supplier,'p_branch_id',br,'p_number','QA-D-'||b,'p_purchase_id',purchase_id,'p_notes',null,'p_cash_session_id',cash,'p_items',jsonb_build_array(jsonb_build_object('purchase_item_id',purchase_item,'quantity',2)));
 ASSERT public.prepare_pos_operation('supplier_return',br,null,op_supplier,a)->>'status'='pending';
 ASSERT public.get_pending_pos_operation('purchase',br,null)->>'kind'='supplier_return';
 r:=public.confirm_pos_operation(br,op_supplier);
 ASSERT r->>'status'='committed',r::text;
 ASSERT public.confirm_pos_operation(br,op_supplier)=r;
 ASSERT public.ack_pos_operation(br,op_supplier);

 r:=public.create_pos_sale_with_promotions(jsonb_build_array(jsonb_build_object('product_id',p,'quantity',10)),150,'cash',br,150,null,null,gen_random_uuid());
 sale_id:=(r->>'sale_id')::uuid;
 RESET ROLE;
 SELECT id INTO STRICT sale_item FROM public.sale_items WHERE sale_items.sale_id=fixture.sale_id;
 SET LOCAL ROLE authenticated;
 a:=jsonb_build_object('p_sale_id',sale_id,'p_request_id',op_return,'p_items',jsonb_build_array(jsonb_build_object('sale_item_id',sale_item,'quantity',2)),'p_reason','QA return');
 a:=a||jsonb_build_object('p_expected_quote',public.quote_sale_return(sale_id,a->'p_items'));
 ASSERT public.prepare_pos_operation('sale_return',br,sale_id,op_return,a)->>'status'='pending';
 r:=public.confirm_pos_operation(br,op_return);
 ASSERT r->>'status'='committed',r::text;
 ASSERT public.confirm_pos_operation(br,op_return)=r;
 ASSERT public.get_pending_pos_operation('sale_return',br,sale_id)->>'operation_id'=op_return::text;
 BEGIN
  PERFORM public.prepare_pos_operation('sale_return',br,sale_id,other,jsonb_set(a,'{p_request_id}',to_jsonb(other)));
  RAISE EXCEPTION 'duplicate partial return intent accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 ASSERT public.ack_pos_operation(br,op_return);
 RESET ROLE;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=p)=80;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br2 AND product_id=p)=20;
 ASSERT (SELECT count(*) FROM public.sale_returns WHERE business_id=b)=1;
 ASSERT (SELECT count(*) FROM public.purchases WHERE business_id=b)=1;
 ASSERT (SELECT count(*) FROM public.purchase_returns WHERE business_id=b)=1;

 -- Original cashier can be inactive, but attributed profile must remain.
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 sale_args:=jsonb_build_object('p_client_operation_id',op_paid,'p_items',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1)),'p_paid_amount',15,'p_payment_method','cash','p_branch_id',br,'p_expected_total',15,'p_manual_kind',null,'p_manual_value',null);
 ASSERT public.prepare_recoverable_web_sale(sale_args)->>'status'='pending';
 BEGIN
  PERFORM public.resolve_web_sale_as_supervisor(br,op_paid,'confirm_paid','Verificación de prueba','Efectivo revisado');
  RAISE EXCEPTION 'cashier accepted as supervisor' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 UPDATE public.profiles SET active=false WHERE id=c;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 BEGIN
  PERFORM public.resolve_web_sale_as_supervisor(br,op_paid,'confirm_paid','x','x');
  RAISE EXCEPTION 'missing evidence accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.resolve_web_sale_as_supervisor(br,op_paid,'confirm_paid','Verificación de prueba','Efectivo revisado');
 ASSERT r->>'status'='committed',r::text;
 ASSERT public.resolve_web_sale_as_supervisor(br,op_paid,'confirm_paid','Verificación de prueba','Efectivo revisado')=r;
 RESET ROLE;
 ASSERT (SELECT count(*) FROM public.sales WHERE business_id=b AND client_operation_id=op_paid AND user_id=c)=1;
 ASSERT (SELECT receipt_snapshot->>'cashier_name' FROM public.sales WHERE business_id=b AND client_operation_id=op_paid)='QA original cashier';
 ASSERT (SELECT count(*) FROM pos_internal.web_sale_supervisor_audit WHERE business_id=b AND operation_id=op_paid AND cashier_id=c AND supervisor_id=u AND action='confirm_paid')=1;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=p)=79;
 UPDATE public.profiles SET active=true WHERE id=c;

 -- Rejected unpaid operations may not be revived by a legacy direct sale RPC.
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 sale_args:=jsonb_set(sale_args,'{p_client_operation_id}',to_jsonb(op_unpaid));
 ASSERT public.prepare_recoverable_web_sale(sale_args)->>'status'='pending';
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 ASSERT public.resolve_web_sale_as_supervisor(br,op_unpaid,'reject_unpaid','Sin pago confirmado','Corte de caja revisado')->>'status'='rejected';
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 BEGIN
  PERFORM public.create_pos_sale_with_promotions(sale_args->'p_items',15,'cash',br,15,null,null,op_unpaid);
  RAISE EXCEPTION 'rejected legacy sale revived' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;

 -- Do not post a paid pending operation into a different cash session.
 sale_args:=jsonb_set(sale_args,'{p_client_operation_id}',to_jsonb(op_closed));
 ASSERT public.prepare_recoverable_web_sale(sale_args)->>'status'='pending';
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 PERFORM public.close_cash_session(cash,1095);
 RESET ROLE;
 -- Ensure the new shift is chronologically later even in this one transaction.
 UPDATE pos_internal.web_sale_recovery SET created_at=now()-interval '1 minute' WHERE business_id=b AND client_operation_id=op_closed;
 SET LOCAL ROLE authenticated;
 PERFORM public.open_cash_session(100,br);
 BEGIN
  PERFORM public.resolve_web_sale_as_supervisor(br,op_closed,'confirm_paid','Verificación de prueba','Efectivo revisado');
  RAISE EXCEPTION 'closed shift accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%turno original%'; END;
 ASSERT public.resolve_web_sale_as_supervisor(br,op_closed,'reject_unpaid','Sin pago confirmado','Corte de caja revisado')->>'status'='rejected';
 RESET ROLE;
 ASSERT NOT EXISTS(SELECT 1 FROM public.sales WHERE business_id=b AND client_operation_id IN(op_unpaid,op_closed));

 -- A real supervisor can search beyond the former 100-operation cap.
 INSERT INTO pos_internal.web_sale_recovery(business_id,client_operation_id,user_id,branch_id,args,status,response,created_at)
 SELECT b,gen_random_uuid(),gen_random_uuid(),br,jsonb_build_object('p_expected_total',15,'p_payment_method','cash'),'committed',jsonb_build_object('number','QA-PAGE-'||i),now()+i*interval '1 second' FROM generate_series(1,130) i;
 INSERT INTO pos_internal.web_sale_recovery(business_id,client_operation_id,user_id,branch_id,args,status,created_at)
 VALUES(b,cashier_row,c,br,jsonb_build_object('p_expected_total',15,'p_payment_method','cash'),'pending',now()-interval '2 days');
 SET LOCAL ROLE authenticated;
 page1:=public.list_recoverable_web_sales_page(br,0,25);
 page2:=public.list_recoverable_web_sales_page(br,125,25);
 ASSERT (page1->>'total')::integer=131 AND (page1->>'pending_total')::integer=131;
 ASSERT jsonb_array_length(page1->'rows')=25 AND jsonb_array_length(page2->'rows')=6;
 ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(page1->'rows') x JOIN jsonb_array_elements(page2->'rows') y ON x->>'operation_id'=y->>'operation_id');
 ASSERT (public.list_recoverable_web_sales_page(br,0,25,'QA-PAGE-129')->>'total')::int=1;
 ASSERT (public.list_recoverable_web_sales_page(br,0,25,null,'pending',null,now()-interval '1 day','QA original')->>'total')::int=1;
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 ASSERT (public.list_recoverable_web_sales_page(br,0,25)->>'total')::integer=1;
 BEGIN
  PERFORM public.get_pending_pos_operation('purchase',br,null);
  RAISE EXCEPTION 'cashier purchase journal access' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 ASSERT NOT has_function_privilege('anon','public.prepare_pos_operation(text,uuid,uuid,uuid,jsonb)','EXECUTE');
 ASSERT NOT has_function_privilege('authenticated','pos_internal.create_web_sale_attributed(uuid,jsonb,numeric,text,uuid,numeric,text,numeric,boolean,uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','public.resolve_web_sale_as_supervisor(uuid,uuid,text,text,text)','EXECUTE');
END $qa$;
ROLLBACK;
SELECT 'PASS: durable transfers/returns/purchases, original cashier supervisor attribution, payment evidence, shift isolation and 131-operation paging' AS result;
