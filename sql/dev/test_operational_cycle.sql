-- Operational regression suite: synthetic fixtures only; no persistent writes.
-- Run against an isolated, migrated DEV database with psql -v ON_ERROR_STOP=1.
BEGIN;
SET LOCAL statement_timeout = '45s';
SET LOCAL lock_timeout = '5s';
SET LOCAL plpgsql.check_asserts = on;
DO $test$
<<operational>>
DECLARE
  b uuid := gen_random_uuid();
  other_b uuid := gen_random_uuid();
  br uuid := gen_random_uuid();
  other_br uuid := gen_random_uuid();
  u uuid := gen_random_uuid();
  cashier uuid := gen_random_uuid();
  product uuid := gen_random_uuid();
  plan uuid;
  session_id uuid;
  purchase_id uuid;
  purchase_item_id uuid;
  purchase_return_id uuid;
  sale_id uuid;
  sale_item_id uuid;
  operation_id uuid := gen_random_uuid();
  request_id uuid := gen_random_uuid();
  sale_payload jsonb;
  sale_result jsonb;
  return_payload jsonb;
  return_result jsonb;
  replay jsonb;
  closed public.cash_sessions;
BEGIN
  SELECT id INTO STRICT plan FROM public.plans WHERE active ORDER BY (slug IN ('business','business-v1')) DESC, id LIMIT 1;
  INSERT INTO auth.users(id,email,aud,role,email_confirmed_at)
    VALUES (u,u::text||'@example.test','authenticated','authenticated',now()),
           (cashier,cashier::text||'@example.test','authenticated','authenticated',now());
  INSERT INTO public.businesses(id,name,slug) VALUES
    (b,'QA operational fixture',b::text),(other_b,'QA isolated fixture',other_b::text);
  INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at)
    VALUES (b,plan,'active',now()+interval '30 days');
  INSERT INTO public.profiles(id,full_name,role,business_id) VALUES
    (u,'QA admin','admin',b),(cashier,'QA cashier','cashier',b);
  INSERT INTO public.branches(id,business_id,name,is_main) VALUES
    (br,b,'QA branch',true),(other_br,other_b,'QA other branch',true);
  INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES
    (u,br,b),(cashier,br,b);
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  INSERT INTO public.products(id,business_id,name,cost_price,sale_price,sale_unit)
    VALUES (product,b,'QA product',5,15,'piece');
  INSERT INTO public.branch_inventory(business_id,branch_id,product_id,stock)
    VALUES (b,br,product,0) ON CONFLICT (branch_id,product_id) DO NOTHING;

  SET LOCAL ROLE authenticated;
  session_id := (public.open_cash_session(1000,br)).id;
  BEGIN
    PERFORM public.open_cash_session(1000,br);
    RAISE EXCEPTION 'QA: duplicate opening accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM LIKE '%caja abierta%', SQLERRM;
  END;
  BEGIN
    PERFORM public.open_cash_session(1000,other_br);
    RAISE EXCEPTION 'QA: foreign branch accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM LIKE '%acceso%', SQLERRM;
  END;
  purchase_id := public.register_purchase('QA-'||b::text,NULL,NULL,
    jsonb_build_array(jsonb_build_object('product_id',product,'quantity',100,'unit_cost',5)),session_id,br);
  RESET ROLE;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=100, 'purchase stock';
  ASSERT (SELECT total FROM public.purchases WHERE id=purchase_id)=500, 'purchase total';
  ASSERT (SELECT count(*) FROM public.cash_movements WHERE reference_id=purchase_id AND movement_type='expense' AND amount=500)=1, 'purchase cash';
  SELECT id INTO STRICT purchase_item_id FROM public.purchase_items WHERE purchase_items.purchase_id=operational.purchase_id;
  sale_payload := jsonb_build_array(jsonb_build_object('product_id',product,'quantity',10));
  SET LOCAL ROLE authenticated;
  INSERT INTO public.business_receipt_settings(business_id,commercial_name,address,phone,paper_mm)
    VALUES (b,'QA ticket original','General address','5551234567',58);
  INSERT INTO public.branch_receipt_settings(branch_id,address) VALUES (br,'Branch address');
  BEGIN
    INSERT INTO public.business_receipt_settings(business_id,commercial_name) VALUES (other_b,'Foreign');
    RAISE EXCEPTION 'QA: foreign receipt settings accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
  ASSERT NOT EXISTS (SELECT 1 FROM public.business_receipt_settings), 'cashier cannot read settings';
  BEGIN
    INSERT INTO public.business_receipt_settings(business_id,commercial_name) VALUES (b,'Cashier');
    RAISE EXCEPTION 'QA: cashier receipt settings accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  sale_result := public.create_pos_sale_with_promotions(sale_payload,200,'cash',br,150,NULL,NULL,operation_id);
  replay := public.create_pos_sale_with_promotions(sale_payload,200,'cash',br,150,NULL,NULL,operation_id);
  ASSERT replay=sale_result, 'sale replay response';
  BEGIN
    PERFORM public.create_pos_sale_with_promotions(sale_payload,201,'cash',br,150,NULL,NULL,operation_id);
    RAISE EXCEPTION 'QA: modified replay accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RESET ROLE;
  sale_id := (sale_result->>'sale_id')::uuid;
  ASSERT (SELECT count(*) FROM public.sales WHERE business_id=b AND client_operation_id=operation_id)=1, 'one sale per operation';
  ASSERT (SELECT total FROM public.sales WHERE id=sale_id)=150, 'sale total';
  ASSERT (SELECT change_due FROM public.sales WHERE id=sale_id)=50, 'cash change';
  ASSERT (SELECT receipt_snapshot->>'commercial_name' FROM public.sales WHERE id=sale_id)='QA ticket original', 'persisted commercial name';
  ASSERT (SELECT receipt_snapshot->>'address' FROM public.sales WHERE id=sale_id)='Branch address', 'branch override';
  ASSERT (SELECT receipt_snapshot->>'phone' FROM public.sales WHERE id=sale_id)='5551234567', 'general phone inherited';
  ASSERT (SELECT receipt_snapshot->>'paper_mm' FROM public.sales WHERE id=sale_id)='58', 'thermal paper width';
  ASSERT (SELECT receipt_snapshot->>'cashier_name' FROM public.sales WHERE id=sale_id)='QA admin', 'persisted employee';
  UPDATE public.business_receipt_settings SET commercial_name='New QA name' WHERE business_id=b;
  ASSERT (SELECT receipt_snapshot->>'commercial_name' FROM public.sales WHERE id=sale_id)='QA ticket original', 'historical ticket unchanged';
  BEGIN
    UPDATE public.sales SET receipt_snapshot='{}' WHERE id=sale_id;
    RAISE EXCEPTION 'QA: receipt snapshot mutation accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT SQLERRM='No se puede modificar el ticket histórico', SQLERRM;
  END;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=90, 'sale stock / replay';
  SELECT id INTO STRICT sale_item_id FROM public.sale_items WHERE sale_items.sale_id=operational.sale_id;
  ASSERT (SELECT sale_unit FROM public.sale_items WHERE id=sale_item_id)='piece', 'persisted ticket unit';
  ASSERT (SELECT count(*) FROM public.inventory_movements WHERE reference_id=sale_item_id AND movement_type='sale' AND quantity=-10)=1, 'one inventory sale movement';
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.create_pos_sale_with_promotions(jsonb_build_array(jsonb_build_object('product_id',product,'quantity',91)),2000,'cash',br,1365,NULL,NULL,gen_random_uuid());
    RAISE EXCEPTION 'QA: overselling accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%stock%' OR lower(SQLERRM) LIKE '%inventario%', SQLERRM;
  END;
  BEGIN
    PERFORM public.create_pos_sale_with_promotions(sale_payload,1,'cash',br,150,NULL,NULL,gen_random_uuid());
    RAISE EXCEPTION 'QA: underpayment accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%efectivo%' OR lower(SQLERRM) LIKE '%pago%', SQLERRM;
  END;
  BEGIN
    PERFORM public.register_purchase('QA-fail-'||b::text,NULL,NULL,
      jsonb_build_array(jsonb_build_object('product_id',product,'quantity',1,'unit_cost',99999)),session_id,br);
    RAISE EXCEPTION 'QA: purchase without funds accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%fondos%', SQLERRM;
  END;
  RESET ROLE;
  ASSERT (SELECT count(*) FROM public.sales WHERE business_id=b)=1, 'failed sales rolled back';
  ASSERT (SELECT count(*) FROM public.purchases WHERE business_id=b)=1, 'failed purchase rolled back';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=90, 'failed operations preserve stock';
  ASSERT (SELECT cost_price FROM public.products WHERE id=product)=5, 'failed purchase preserves cost';

  return_payload := jsonb_build_array(jsonb_build_object('sale_item_id',sale_item_id,'quantity',2));
  SET LOCAL ROLE authenticated;
  return_result := public.create_sale_return(sale_id,return_payload,request_id,'QA return');
  replay := public.create_sale_return(sale_id,return_payload,request_id,'QA return');
  ASSERT replay=return_result, 'return replay response';
  BEGIN
    PERFORM public.create_sale_return(sale_id,jsonb_build_array(jsonb_build_object('sale_item_id',sale_item_id,'quantity',9)),gen_random_uuid(),'QA excessive return');
    RAISE EXCEPTION 'QA: excessive return accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%devolver%', SQLERRM;
  END;
  purchase_return_id := public.register_purchase_return('QA-ret-'||b::text,purchase_id,NULL,
    jsonb_build_array(jsonb_build_object('purchase_item_id',purchase_item_id,'quantity',3)),session_id);
  BEGIN
    PERFORM public.register_purchase_return('QA-over-'||b::text,purchase_id,NULL,
      jsonb_build_array(jsonb_build_object('purchase_item_id',purchase_item_id,'quantity',98)),session_id);
    RAISE EXCEPTION 'QA: supplier overreturn accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%devolver%', SQLERRM;
  END;
  BEGIN
    PERFORM public.cancel_purchase(purchase_id);
    RAISE EXCEPTION 'QA: cancellation of returned purchase accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%devoluciones%', SQLERRM;
  END;
  RESET ROLE;
  ASSERT (SELECT count(*) FROM public.purchase_returns WHERE business_id=b)=1, 'failed supplier return rolled back';
  ASSERT (return_result->>'total')::numeric=30, 'refund total';
  ASSERT (SELECT count(*) FROM public.sale_returns WHERE business_id=b)=1, 'one refund after retry';
  ASSERT (SELECT count(*) FROM public.cash_movements WHERE cash_movements.cash_session_id=session_id AND movement_type='expense' AND amount=30)=1, 'one cash refund';
  ASSERT (SELECT total FROM public.purchase_returns WHERE id=purchase_return_id)=15, 'supplier refund total';
  ASSERT (SELECT count(*) FROM public.cash_movements WHERE reference_id=purchase_return_id AND movement_type='income' AND amount=15)=1, 'supplier refund cash';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=89, 'stock after both returns';

  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
  BEGIN
    PERFORM public.register_purchase('QA-denied-'||b::text,NULL,NULL,sale_payload,NULL,br);
    RAISE EXCEPTION 'QA: cashier purchase accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%permisos%', SQLERRM;
  END;
  BEGIN
    PERFORM public.create_sale_return(sale_id,return_payload,gen_random_uuid(),'QA denied');
    RAISE EXCEPTION 'QA: cashier refund accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%permisos%', SQLERRM;
  END;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  PERFORM public.create_pos_sale_with_promotions(jsonb_build_array(jsonb_build_object('product_id',product,'quantity',1)),15,'card',br,15,NULL,NULL,gen_random_uuid());
  PERFORM public.register_cash_movement(session_id,'income',20,'QA income');
  PERFORM public.register_cash_movement(session_id,'expense',10,'QA expense');
  BEGIN
    PERFORM public.register_cash_movement(session_id,'expense',100000,'QA overdraft');
    RAISE EXCEPTION 'QA: overdraft accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%fondos%', SQLERRM;
  END;
  closed := public.close_cash_session(session_id,640);
  ASSERT closed.status='closed' AND closed.expected_amount=645 AND closed.difference=-5, 'cash reconciliation (card excluded)';
  BEGIN
    PERFORM public.register_cash_movement(session_id,'income',1,'QA closed');
    RAISE EXCEPTION 'QA: closed cash movement accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%cerrada%', SQLERRM;
  END;
  BEGIN
    PERFORM public.create_sale_return(sale_id,jsonb_build_array(jsonb_build_object('sale_item_id',sale_item_id,'quantity',1)),gen_random_uuid(),'QA closed refund');
    RAISE EXCEPTION 'QA: refund without open cash accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%caja abierta%', SQLERRM;
  END;
  BEGIN
    PERFORM public.create_pos_sale_with_promotions(sale_payload,200,'cash',br,150,NULL,NULL,gen_random_uuid());
    RAISE EXCEPTION 'QA: sale without open cash accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%caja abierta%', SQLERRM;
  END;
  RESET ROLE;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=88, 'final stock and rollback of closed refund';
  ASSERT (SELECT count(*) FROM public.sale_returns WHERE business_id=b)=1, 'closed refund header rolled back';
  ASSERT (SELECT count(*) FROM public.sales WHERE business_id=b)=2, 'final sale count';
  SET LOCAL ROLE authenticated;
  DECLARE
    report jsonb;
    day date := (now() AT TIME ZONE 'America/Mexico_City')::date;
  BEGIN
    report := public.get_pos_reports(day,day,br);
    ASSERT (report->'summary'->>'net')::numeric=135, 'reports net';
    ASSERT (report->'summary'->>'cost')::numeric=45, 'reports historical cost';
    ASSERT (report->'summary'->>'sales_before_discounts')::numeric=165, 'report gross before discounts';
    ASSERT (report->'summary'->>'sales_cost')::numeric=55 AND (report->'summary'->>'returned_cost')::numeric=10, 'report cost split';
    ASSERT (report->'summary'->>'sales_reconciliation_difference')::numeric=0, 'report historical headers reconcile';
    ASSERT (report->'summary'->>'gross_profit')::numeric=90, 'reports gross profit';
    ASSERT (report->'summary'->>'inventory_value')::numeric=440, 'reports inventory value';
    ASSERT (report->'summary'->>'return_count')::int=1, 'reports returns';
    ASSERT (report->'cash'->>'net_cash')::numeric=-355, 'reports cash flow without opening fund';
    ASSERT (report->'cash'->>'card_net')::numeric=15, 'reports card';
    ASSERT jsonb_array_length(report->'hourly')=24, 'reports hours';
    ASSERT jsonb_array_length(report->'branches')=1, 'reports branch filter';
    ASSERT (report->'summary'->>'profit_after_losses')::numeric=85, 'reports shortages deducted';
    ASSERT (report->'products'->0->>'quantity')::numeric=9, 'reports net quantity';
    ASSERT (report->'summary'->>'average_ticket')::numeric=82.5, 'reports average ticket';
    ASSERT (public.get_pos_reports(day,day,NULL)->'summary'->>'net')::numeric=135, 'reports all authorized';
    ASSERT (public.get_pos_reports(day-1,day-1,br)->'summary'->>'net')::numeric=0, 'reports empty period';
    BEGIN
      PERFORM public.get_pos_reports(day,day,other_br);
      RAISE EXCEPTION 'foreign branch accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
    BEGIN
      PERFORM public.get_pos_reports(day,day,br);
      RAISE EXCEPTION 'cashier accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END;
  RESET ROLE;
  SET LOCAL ROLE authenticated;
  DECLARE
    dash jsonb;
    page jsonb;
    items record;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub',u::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
    dash:=public.get_pos_dashboard(br,false);
    ASSERT (dash->>'sales_count')::int=2 AND (dash->>'income')::numeric=165, 'dashboard today gross sales';
    ASSERT (dash->>'gross_sales')::numeric=165 AND (dash->>'discounts')::numeric=0, 'dashboard gross and discounts';
    ASSERT (dash->>'refunds')::numeric=30 AND (dash->>'return_count')::int=1 AND (dash->>'net_sales')::numeric=135, 'dashboard refunds and net';
    ASSERT (dash->>'sales_cost')::numeric=55 AND (dash->>'returned_cost')::numeric=10 AND (dash->>'net_cost')::numeric=45, 'dashboard historical cost net';
    ASSERT (dash->>'gross_profit')::numeric=90, 'dashboard gross profit after returns';
    ASSERT (dash->>'average_ticket')::numeric=82.5, 'dashboard ticket before returns';
    ASSERT (dash->>'sales_reconciliation_difference')::numeric=0, 'dashboard gross reconciliation';
    ASSERT (dash->>'inventory_count')::int=1, 'dashboard inventory';
    ASSERT (public.get_pos_inventory_summary(br)->>'value')::numeric=440, 'inventory summary value';
    ASSERT (SELECT cost_price FROM public.get_pos_inventory_rows(br) WHERE id=product)=5, 'inventory row cost';
    page:=public.get_pos_sales_page(br,NULL,NULL,1);
    ASSERT jsonb_array_length(page->'rows')=1 AND (page->>'has_more')::boolean, 'history first page';
    page:=public.get_pos_sales_page(br,(page->'rows'->0->>'created_at')::timestamptz,(page->'rows'->0->>'id')::uuid,1);
    ASSERT jsonb_array_length(page->'rows')=1 AND NOT (page->>'has_more')::boolean, 'history next page';
    SELECT * INTO items FROM public.get_pos_sale_items(sale_id) WHERE id=sale_item_id;
    ASSERT items.unit_cost=5, 'exact line cost';
    BEGIN
      PERFORM public.get_pos_dashboard(other_br,false);
      RAISE EXCEPTION 'foreign dashboard accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
      PERFORM public.get_pos_sales_page(other_br,NULL,NULL,50);
      RAISE EXCEPTION 'foreign history accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
    dash:=public.get_pos_dashboard(br,false);
    ASSERT dash->'gross_profit'='null'::jsonb AND dash->'sales_cost'='null'::jsonb AND dash->'returned_cost'='null'::jsonb AND dash->'net_cost'='null'::jsonb, 'cashier cost hidden';
    ASSERT (dash->>'net_sales')::numeric=135, 'cashier sees net sales';
    ASSERT (SELECT unit_cost FROM public.get_pos_sale_items(sale_id) WHERE id=sale_item_id)=0, 'cashier item cost hidden';
    ASSERT (SELECT cost_price FROM public.get_pos_inventory_rows(br) WHERE id=product)=0, 'cashier inventory cost hidden';
    BEGIN
      PERFORM public.get_pos_dashboard(br,true);
      RAISE EXCEPTION 'cashier global dashboard accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END;
  RESET ROLE;
  -- Synthetic volume beyond PostgREST's typical 1000-row cap, same timestamp exercises cursor tie-break.
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  session_id := (public.open_cash_session(100,br)).id;
  RESET ROLE;
  INSERT INTO public.sales(business_id,branch_id,number,total,subtotal,paid_amount,payment_method,user_id,cash_session_id)
    SELECT b,br,'QA-bulk-'||g,10,10,10,'cash',u,session_id FROM generate_series(1,1205) g;
  INSERT INTO public.cash_movements(business_id,branch_id,cash_session_id,movement_type,amount,concept,user_id)
    SELECT b,br,session_id,'income',1,'QA bulk income',u FROM generate_series(1,1205);
  INSERT INTO public.sale_items(sale_id,business_id,product_id,name,quantity,unit_price,unit_cost,subtotal)
    SELECT s.id,b,product,'QA product',1,10,5,10 FROM public.sales s WHERE s.business_id=b AND s.number LIKE 'QA-bulk-%';
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  DECLARE
    dash jsonb; page jsonb; cursor_at timestamptz; cursor_id uuid; seen uuid[]:='{}'; item jsonb;
  BEGIN
    dash:=public.get_pos_dashboard(br,false);
    ASSERT (dash->>'sales_count')::int=1207 AND (dash->>'income')::numeric=12215, 'dashboard >1000 sales';
    ASSERT (dash->>'net_sales')::numeric=12185 AND (dash->>'net_cost')::numeric=6070 AND (dash->>'gross_profit')::numeric=6115, 'dashboard >1000 sales and costs net';
    ASSERT jsonb_array_length(dash->'recent_sales')=5, 'dashboard bounded recent rows';
    ASSERT (dash->>'cash_sales_count')::int=1205 AND (dash->>'cash_expected')::numeric=13355, 'dashboard >1000 cash sales and movements';
    LOOP
      page:=public.get_pos_sales_page(br,cursor_at,cursor_id,50);
      FOR item IN SELECT value FROM jsonb_array_elements(page->'rows') LOOP
        cursor_at:=(item->>'created_at')::timestamptz;cursor_id:=(item->>'id')::uuid;
        ASSERT NOT cursor_id=ANY(seen), 'duplicate history row';
        seen:=array_append(seen,cursor_id);
      END LOOP;
      EXIT WHEN NOT (page->>'has_more')::boolean;
    END LOOP;
    ASSERT cardinality(seen)=1207, 'history >1000 no omissions';
  END;
  RESET ROLE;
  RESET ROLE;
  DECLARE
    purchase_op uuid:=gen_random_uuid();
    return_op uuid:=gen_random_uuid();
    rejected_op uuid:=gen_random_uuid();
    bought jsonb; returned jsonb; rejected jsonb; replayed jsonb;
    bought_id uuid; item_id uuid; cash_id uuid; stock_before numeric;
    other_manager uuid:=gen_random_uuid();
    purchase_items jsonb; return_items jsonb;
  BEGIN
    SELECT stock INTO stock_before FROM public.branch_inventory WHERE branch_id=br AND product_id=product;
    INSERT INTO auth.users(id,email,aud,role,email_confirmed_at) VALUES(other_manager,other_manager::text||'@example.test','authenticated','authenticated',now());
    INSERT INTO public.profiles(id,full_name,role,business_id) VALUES(other_manager,'QA manager','manager',b);
    INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES(other_manager,br,b);
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub',u::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
    cash_id:=session_id;
    purchase_items:=jsonb_build_array(jsonb_build_object('product_id',product,'quantity',4,'unit_cost',5));
    bought:=public.register_purchase('QA-once-'||b,NULL,'original',purchase_items,cash_id,br,purchase_op);
    ASSERT bought->>'status'='committed','purchase committed';
    bought_id:=(bought->>'id')::uuid;
    replayed:=public.register_purchase('QA-once-'||b,NULL,'original',purchase_items,cash_id,br,purchase_op);
    ASSERT replayed=bought,'purchase replay exact';
    BEGIN
      PERFORM public.register_purchase('QA-once-'||b,NULL,'modified',purchase_items,cash_id,br,purchase_op);
      RAISE EXCEPTION 'changed purchase accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    RESET ROLE;
    SELECT pi.id INTO STRICT item_id FROM public.purchase_items pi WHERE pi.purchase_id=bought_id;
    ASSERT (SELECT count(*) FROM public.cash_movements WHERE reference_id=bought_id)=1,'one expense';
    ASSERT (SELECT count(*) FROM public.inventory_movements WHERE reference_id=item_id AND movement_type='purchase')=1,'one stock entry';
    SET LOCAL ROLE authenticated;
    return_items:=jsonb_build_array(jsonb_build_object('purchase_item_id',item_id,'quantity',2));
    returned:=public.register_purchase_return('QA-ret-once-'||b,bought_id,'original',return_items,cash_id,br,return_op);
    ASSERT returned->>'status'='committed','return committed';
    ASSERT public.register_purchase_return('QA-ret-once-'||b,bought_id,'original',return_items,cash_id,br,return_op)=returned,'return replay exact';
    BEGIN
      PERFORM public.register_purchase_return('QA-ret-once-'||b,bought_id,'modified',return_items,cash_id,br,return_op);
      RAISE EXCEPTION 'changed return accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    rejected:=public.register_purchase_return('QA-rejected-'||b,bought_id,NULL,jsonb_build_array(jsonb_build_object('purchase_item_id',item_id,'quantity',999)),cash_id,br,rejected_op);
    ASSERT rejected->>'status'='rejected','terminal rejection';
    ASSERT public.register_purchase_return('QA-rejected-'||b,bought_id,NULL,jsonb_build_array(jsonb_build_object('purchase_item_id',item_id,'quantity',999)),cash_id,br,rejected_op)=rejected,'rejected replay stable';
    PERFORM set_config('request.jwt.claim.sub',other_manager::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_manager,'role','authenticated')::text,true);
    BEGIN
      PERFORM public.register_purchase('QA-once-'||b,NULL,'original',purchase_items,cash_id,br,purchase_op);
      RAISE EXCEPTION 'other user replay accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
    BEGIN
      PERFORM public.register_purchase('QA-once-'||b,NULL,'original',purchase_items,cash_id,br,purchase_op);
      RAISE EXCEPTION 'cashier accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM set_config('request.jwt.claim.sub',u::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
    BEGIN
      PERFORM public.register_purchase('QA-once-'||b,NULL,'original',purchase_items,cash_id,other_br,purchase_op);
      RAISE EXCEPTION 'foreign branch accepted' USING ERRCODE='XX000';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    PERFORM public.close_cash_session(cash_id,100);
    ASSERT public.register_purchase('QA-once-'||b,NULL,'original',purchase_items,cash_id,br,purchase_op)=bought,'purchase replay after close';
    ASSERT public.register_purchase_return('QA-ret-once-'||b,bought_id,'original',return_items,cash_id,br,return_op)=returned,'return replay after close';
    RESET ROLE;
    ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=stock_before+2,'exact stock once';
    ASSERT (SELECT count(*) FROM public.purchases WHERE id=bought_id)=1,'one purchase';
    ASSERT (SELECT count(*) FROM public.purchase_returns pr WHERE pr.purchase_id=bought_id)=1,'one supplier return';
    ASSERT (SELECT count(*) FROM public.cash_movements WHERE reference_id=(returned->>'id')::uuid)=1,'one supplier refund';
  END;
  -- A return from an older sale belongs to the refund day, not the original sale day.
  -- Separate fixture branch isolates negative day and discounts from all prior assertions.
  DECLARE
    br2 uuid:=gen_random_uuid(); old_sale uuid:=gen_random_uuid(); old_item uuid:=gen_random_uuid();
    discounted_sale uuid:=gen_random_uuid(); refund_id uuid:=gen_random_uuid(); dash jsonb; global_dash jsonb; report_detail jsonb;
    start_today timestamptz:=((now() AT TIME ZONE 'America/Mexico_City')::date)::timestamp AT TIME ZONE 'America/Mexico_City';
  BEGIN
    INSERT INTO public.branches(id,business_id,name,is_main) VALUES(br2,b,'QA finance branch',false);
    INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES(u,br2,b);
    INSERT INTO public.sales(id,business_id,branch_id,number,total,subtotal,discount,paid_amount,payment_method,user_id,created_at)
      VALUES(old_sale,b,br2,'QA-old-'||b,80,100,20,80,'card',u,start_today-interval '1 second');
    INSERT INTO public.sale_items(id,sale_id,business_id,product_id,name,quantity,unit_price,unit_cost,subtotal)
      VALUES(old_item,old_sale,b,product,'QA prior product',2,40,11,80);
    INSERT INTO public.sale_returns(id,business_id,branch_id,sale_id,refund_method,total,user_id,created_at)
      VALUES(refund_id,b,br2,old_sale,'card',80,u,start_today);
    INSERT INTO public.sale_return_items(return_id,sale_item_id,product_id,product_name,quantity,unit_price,subtotal)
      VALUES(refund_id,old_item,product,'QA prior product',2,40,80);
    SET LOCAL ROLE authenticated;
    dash:=public.get_pos_dashboard(br2,false);
    ASSERT (dash->>'sales_count')::int=0 AND (dash->>'average_ticket')::numeric=0, 'refund-only day no tickets';
    ASSERT (dash->>'gross_sales')::numeric=0 AND (dash->>'refunds')::numeric=80 AND (dash->>'net_sales')::numeric=-80, 'refund-only day negative net';
    ASSERT (dash->>'returned_cost')::numeric=22 AND (dash->>'net_cost')::numeric=-22 AND (dash->>'gross_profit')::numeric=-58, 'refund-only day historical cost reversal';
    RESET ROLE;
    INSERT INTO public.sales(id,business_id,branch_id,number,total,subtotal,discount,paid_amount,payment_method,user_id,created_at)
      VALUES(discounted_sale,b,br2,'QA-discount-'||b,90,100,10,90,'card',u,start_today);
    INSERT INTO public.sale_items(sale_id,business_id,product_id,name,quantity,unit_price,unit_cost,subtotal)
      VALUES(discounted_sale,b,product,'QA discounted product',1,90,40,90);
    SET LOCAL ROLE authenticated;
    dash:=public.get_pos_dashboard(br2,false);
    ASSERT (dash->>'gross_sales')::numeric=100 AND (dash->>'discounts')::numeric=10 AND (dash->>'sales_after_discounts')::numeric=90,'gross minus discount';
    ASSERT (dash->>'net_sales')::numeric=10 AND (dash->>'net_cost')::numeric=18 AND (dash->>'gross_profit')::numeric=-8,'discount and older refund';
    ASSERT (dash->>'sales_reconciliation_difference')::numeric=0,'reconciled headers';
    global_dash:=public.get_pos_dashboard(br,true);
    ASSERT (global_dash->>'net_sales')::numeric=(public.get_pos_dashboard(br,false)->>'net_sales')::numeric+10,'all branches net';
    ASSERT (global_dash->>'gross_profit')::numeric=(public.get_pos_dashboard(br,false)->>'gross_profit')::numeric-8,'all branches profit';
    report_detail:=public.get_pos_reports((start_today AT TIME ZONE 'America/Mexico_City')::date,(start_today AT TIME ZONE 'America/Mexico_City')::date,br2)->'summary';
    ASSERT (report_detail->>'net')::numeric=10,'reports dashboard net agrees';
    ASSERT (report_detail->>'sales_before_discounts')::numeric=100 AND (report_detail->>'gross_sales')::numeric=90 AND (report_detail->>'discounts')::numeric=10,'report original sales subtotal';
    ASSERT (report_detail->>'sales_cost')::numeric=40 AND (report_detail->>'returned_cost')::numeric=22 AND (report_detail->>'cost')::numeric=18,'report historical cost breakdown';
    ASSERT (report_detail->>'sales_reconciliation_difference')::numeric=0,'report header reconciliation';
    RESET ROLE;
  END;
  -- Separate tenant: deliberately insert interleaved sales in non-chronological order.
  DECLARE
    recent_business uuid:=gen_random_uuid();
    recent_user uuid:=gen_random_uuid();
    branch_a uuid:=gen_random_uuid();
    branch_b uuid:=gen_random_uuid();
    branch_inactive uuid:=gen_random_uuid();
    tie1 uuid:=gen_random_uuid(); tie2 uuid:=gen_random_uuid();
    first_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); fifth_id uuid:=gen_random_uuid();
    day_start timestamptz:=((now() AT TIME ZONE 'America/Mexico_City')::date)::timestamp AT TIME ZONE 'America/Mexico_City';
    actual uuid[]; expected uuid[]; recent jsonb;
  BEGIN
    INSERT INTO auth.users(id,email,aud,role,email_confirmed_at) VALUES(recent_user,recent_user::text||'@example.test','authenticated','authenticated',now());
    INSERT INTO public.businesses(id,name,slug,timezone) VALUES(recent_business,'QA recent sales',recent_business::text,'America/Mexico_City');
    INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at) VALUES(recent_business,plan,'active',now()+interval '30 days');
    INSERT INTO public.profiles(id,full_name,role,business_id) VALUES(recent_user,'QA recent admin','admin',recent_business);
    INSERT INTO public.branches(id,business_id,name,is_main,active) VALUES
      (branch_a,recent_business,'QA branch A',true,true),(branch_b,recent_business,'QA branch B',false,true),(branch_inactive,recent_business,'QA branch inactive',false,false);
    INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES
      (recent_user,branch_a,recent_business),(recent_user,branch_b,recent_business),(recent_user,branch_inactive,recent_business);
    INSERT INTO public.sales(id,business_id,branch_id,number,total,subtotal,paid_amount,payment_method,user_id,created_at) VALUES
      (fifth_id,recent_business,branch_a,'QA-recent-fifth',10,10,10,'card',recent_user,day_start+interval '3 hours'),
      (tie1,recent_business,branch_a,'QA-recent-tie-a',10,10,10,'card',recent_user,day_start+interval '4 hours'),
      (second_id,recent_business,branch_a,'QA-recent-second',10,10,10,'card',recent_user,day_start+interval '5 hours'),
      (gen_random_uuid(),recent_business,branch_a,'QA-recent-old-a',10,10,10,'card',recent_user,day_start+interval '2 hours'),
      (gen_random_uuid(),recent_business,branch_a,'QA-recent-old-b',10,10,10,'card',recent_user,day_start+interval '1 hour'),
      (gen_random_uuid(),recent_business,branch_a,'QA-recent-old-c',10,10,10,'card',recent_user,day_start),
      (first_id,recent_business,branch_b,'QA-recent-first',10,10,10,'card',recent_user,day_start+interval '6 hours'),
      (tie2,recent_business,branch_b,'QA-recent-tie-b',10,10,10,'card',recent_user,day_start+interval '4 hours'),
      (gen_random_uuid(),recent_business,branch_b,'QA-recent-yesterday',10,10,10,'card',recent_user,day_start-interval '1 microsecond'),
      (gen_random_uuid(),recent_business,branch_b,'QA-recent-tomorrow',10,10,10,'card',recent_user,day_start+interval '24 hours'),
      (gen_random_uuid(),recent_business,branch_inactive,'QA-recent-inactive',10,10,10,'card',recent_user,day_start+interval '7 hours');
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub',recent_user::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',recent_user,'role','authenticated')::text,true);
    recent:=public.get_pos_dashboard(branch_a,true)->'recent_sales';
    SELECT array_agg((x.value->>'id')::uuid ORDER BY x.ordinality) INTO actual FROM jsonb_array_elements(recent) WITH ORDINALITY x(value,ordinality);
    expected:=ARRAY[first_id,second_id,greatest(tie1,tie2),least(tie1,tie2),fifth_id];
    ASSERT actual=expected,'global newest five across both active branches, timestamp and UUID tie-break';
    ASSERT public.get_pos_dashboard(branch_b,true)->'recent_sales'=recent,'global result independent of selected branch';
    recent:=public.get_pos_dashboard(branch_a,false)->'recent_sales';
    ASSERT jsonb_array_length(recent)=5 AND recent->0->>'id'=second_id::text AND recent->1->>'id'=tie1::text,'single branch newest five';
    ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(recent) x WHERE x->>'branch_id'<>branch_a::text),'single branch isolation';
    recent:=public.get_pos_dashboard(branch_b,false)->'recent_sales';
    ASSERT jsonb_array_length(recent)=2 AND recent->0->>'id'=first_id::text AND recent->1->>'id'=tie2::text,'single branch and day boundaries';
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub',u::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  END;
  RAISE NOTICE 'Operational suite passed: sales, purchases, returns, cash and permissions';
END;
$test$;
ROLLBACK;
SELECT 'PASS: operational regression suite; fixture transaction rolled back' AS result;
