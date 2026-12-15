-- Regression for tills, rounding, units, and purchase cost provenance. Disposable CI only.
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
  product2 uuid := gen_random_uuid();
  product3 uuid;
  quote jsonb;
  rounding_purchase uuid;
  rounding_return uuid;
  item2 uuid;
  cancel_id uuid;
  original_expense uuid;
  payload jsonb;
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
  SELECT id INTO STRICT plan FROM public.plans WHERE active AND max_users>=2 ORDER BY max_users DESC, id LIMIT 1;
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
  -- POS-006: use the real quick-creation RPC with explicit units and zero stock.
  SET LOCAL ROLE authenticated;
  sale_result:=public.create_product('QA product',NULL,5,15,0,0,br,'piece');
  product:=(sale_result->>'product_id')::uuid;
  ASSERT sale_result->>'sale_unit'='piece';
  sale_result:=public.create_product('QA second product',NULL,3,16,0,0,br,'kg');
  product2:=(sale_result->>'product_id')::uuid;
  ASSERT sale_result->>'sale_unit'='kg';
  session_id := (public.open_cash_session(100,br)).id;
  payload:=jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',1,'unit_cost',10.02,'expected_subtotal',10.02));
  sale_result:=public.register_purchase('AUDIT-P',NULL,NULL,payload,session_id,br,gen_random_uuid());
  ASSERT sale_result->>'status'='committed',sale_result::text;
  purchase_id:=(sale_result->>'id')::uuid;
  RESET ROLE;
  SELECT id INTO STRICT item2 FROM public.purchase_items WHERE purchase_items.purchase_id=operational.purchase_id;
  SET LOCAL ROLE authenticated;
  FOR i IN 1..4 LOOP
    return_payload:=jsonb_build_array(jsonb_build_object('purchase_item_id',item2,'quantity',0.250));
    quote:=public.quote_purchase_operation(br,purchase_id,return_payload);
    return_payload:=jsonb_set(return_payload,'{0,expected_subtotal}',quote->'lines'->0->'subtotal');
    return_result:=public.register_purchase_return('AUDIT-RET-'||i,purchase_id,NULL,return_payload,session_id,br,gen_random_uuid());
    ASSERT return_result->>'status'='committed',return_result::text;
    ASSERT (quote->>'total')::numeric=case when i%2=1 then 2.51 else 2.50 end;
  END LOOP;
  closed:=public.close_cash_session(session_id,100);
  RESET ROLE;

  ASSERT closed.difference=0;
  ASSERT (SELECT sum(total) FROM public.purchase_returns WHERE purchase_returns.purchase_id=operational.purchase_id)=10.02;
  SET LOCAL ROLE authenticated;
  session_id:=(public.open_cash_session(500,br)).id;
  purchase_id:=public.register_purchase('AUDIT-TIENDA',NULL,NULL,jsonb_build_array(jsonb_build_object('product_id',product,'quantity',10,'unit_cost',5),jsonb_build_object('product_id',product2,'quantity',2,'unit_cost',10)),session_id,br);
  PERFORM public.register_web_cash_movement(session_id,'income',50,'Fondo adicional',gen_random_uuid());
  PERFORM public.register_web_cash_movement(session_id,'expense',20,'Entrega local',gen_random_uuid());
  sale_payload:=jsonb_build_array(jsonb_build_object('product_id',product,'quantity',3));
  sale_result:=public.create_pos_sale_with_promotions(sale_payload,50,'cash',br,40,'fixed',5,operation_id);
  ASSERT (sale_result->>'change_due')::numeric=10;
  sale_payload:=jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',0.625));
  sale_result:=public.create_pos_sale_with_promotions(sale_payload,10,'card',br,10,NULL,NULL,gen_random_uuid());
  payload:=jsonb_build_object('p_client_operation_id',request_id,'p_items',jsonb_build_array(jsonb_build_object('product_id',product,'quantity',2)),'p_paid_amount',30,'p_payment_method','mixed','p_payments',jsonb_build_object('cash',12,'card',18),'p_branch_id',br,'p_expected_total',30,'p_manual_kind',null,'p_manual_value',null);
  PERFORM public.prepare_recoverable_web_sale(payload);
  sale_result:=public.confirm_recoverable_web_sale(br,request_id);
  ASSERT sale_result->>'status'='committed',sale_result::text;
  ASSERT public.confirm_recoverable_web_sale(br,request_id)=sale_result;
  PERFORM public.acknowledge_recoverable_web_sale(br,request_id);
  RESET ROLE;
  SELECT id INTO STRICT sale_item_id FROM public.sale_items WHERE sale_items.sale_id=(sale_result->'response'->>'sale_id')::uuid;
  SET LOCAL ROLE authenticated;
  return_result:=public.create_sale_return((sale_result->'response'->>'sale_id')::uuid,jsonb_build_array(jsonb_build_object('sale_item_id',sale_item_id,'quantity',1)),gen_random_uuid(),'Cambio cliente');

  closed:=public.close_cash_session(session_id,500);
  ASSERT closed.difference=0;
  quote:=public.get_pos_till_history(br,session_id,0);
  ASSERT jsonb_array_length(quote->'rows')=3;
  ASSERT (select count(*) from jsonb_array_elements(quote->'rows') x where x->>'cash_session_id'=session_id::text)=3;
  ASSERT exists(select from jsonb_array_elements(quote->'rows') x where x->'payment_parts' @> '{"cash":12,"card":18}');
  ASSERT quote->'summary' @> '{"count":3,"income":80,"refunds":15,"net_income":65,"cost":31.25,"returned_cost":5,"net_cost":26.25,"gross_profit":38.75,"cash_total":52,"card_total":28,"expected":500}';
  ASSERT exists(select from jsonb_array_elements(public.get_pos_till_history(br)->'rows') r where r->>'id'=session_id::text and r @> '{"tickets":3,"income":80}');
  ASSERT public.get_pos_till_history(br,session_id,20)->'rows'='[]';
  BEGIN
    PERFORM public.get_pos_till_history(other_br,session_id);
    RAISE EXCEPTION 'cross-business history accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  session_id:=(public.open_cash_session(100,br)).id;
  -- One cancellation restores the real cost, even on the next ticket.
  cancel_id:=public.register_purchase('AUDIT-2',NULL,NULL,jsonb_build_array(jsonb_build_object('product_id',product,'quantity',2,'unit_cost',12)),session_id,br);
  PERFORM public.cancel_purchase(cancel_id);

  sale_result:=public.create_pos_sale_with_promotions(jsonb_build_array(jsonb_build_object('product_id',product,'quantity',1)),20,'cash',br,15,null,null,gen_random_uuid());
  sale_id:=(sale_result->>'sale_id')::uuid;
  RESET ROLE;
  ASSERT (select cost_price from public.products where id=product)=5;
  ASSERT (select unit_cost from public.sale_items si where si.sale_id=operational.sale_id)=5;
  SET LOCAL ROLE authenticated;
  cancel_id:=public.register_purchase('AUDIT-3',NULL,NULL,jsonb_build_array(jsonb_build_object('product_id',product,'quantity',2,'unit_cost',12)),NULL,br);
  purchase_id:=public.register_purchase('AUDIT-4',NULL,NULL,jsonb_build_array(jsonb_build_object('product_id',product,'quantity',2,'unit_cost',14)),NULL,br);
  PERFORM public.cancel_purchase(cancel_id);
  RESET ROLE;
  ASSERT (select cost_price from public.products where id=product)=14;
  SET LOCAL ROLE authenticated;
  PERFORM public.cancel_purchase(purchase_id);
  RESET ROLE;
  ASSERT (select cost_price from public.products where id=product)=5;
  SET LOCAL ROLE authenticated;
  cancel_id:=public.register_purchase('AUDIT-5',NULL,NULL,jsonb_build_array(jsonb_build_object('product_id',product,'quantity',2,'unit_cost',12)),NULL,br);
  PERFORM public.update_product(product,'QA product',NULL,7,15,0,br,'piece');
  PERFORM public.cancel_purchase(cancel_id);
  RESET ROLE;
  ASSERT (select cost_price from public.products where id=product)=7;

  SET LOCAL ROLE authenticated;
  product2:=(public.create_product('QA weight',NULL,5,16,0,0,br,'kg')->>'product_id')::uuid;
  purchase_id:=public.register_purchase('AUDIT-1',NULL,NULL,jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',1,'unit_cost',5)),session_id,br);
  sale_payload:=jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',0.5));
  sale_result:=public.create_pos_sale_with_promotions(sale_payload,8,'cash',br,8,NULL,NULL,gen_random_uuid());
  sale_id:=(sale_result->>'sale_id')::uuid;
  PERFORM public.create_pos_sale_with_promotions(sale_payload,8,'cash',br,8,NULL,NULL,gen_random_uuid());
  RESET ROLE;
  SELECT id INTO STRICT sale_item_id FROM public.sale_items WHERE sale_items.sale_id=operational.sale_id;
  SET LOCAL ROLE authenticated;
  return_payload:=jsonb_build_array(jsonb_build_object('sale_item_id',sale_item_id,'quantity',0.5));

  BEGIN
    PERFORM public.update_product(product2,'QA weight',NULL,5,16,0,br,'piece');
    RAISE EXCEPTION 'incompatible unit accepted';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%unidad anterior%' THEN RAISE; END IF;
  END;
  ASSERT public.get_sale_return_details(sale_id)->'items'->0->>'sale_unit'='kg';
  ASSERT (public.quote_sale_return(sale_id,return_payload)->>'total')::numeric=8;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  ASSERT public.get_pos_till_history(br,session_id)->'summary' @> '{"cost":0,"net_cost":0,"returned_cost":0,"gross_profit":0,"profit_before_returns":0}';
  RESET ROLE;
  RAISE NOTICE 'PASS: shift tickets, cash, profit, cost provenance, rounding, permissions and units';
END;
$test$;
ROLLBACK;
