-- Purchase cancellation and multi-line regression; all fixtures rolled back.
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
  sale_result:=public.create_product('QA second product',NULL,3,8,0,0,br,'kg');
  product2:=(sale_result->>'product_id')::uuid;
  ASSERT sale_result->>'sale_unit'='kg';
  BEGIN
    PERFORM public.create_product('QA invalid unit',NULL,3,8,0,0,br,'liter');
    RAISE EXCEPTION 'Invalid unit accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN NULL; END;
  RESET ROLE;
  ASSERT (SELECT sale_unit FROM public.products WHERE id=product)='piece';
  ASSERT (SELECT sale_unit FROM public.products WHERE id=product2)='kg';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=0;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product2)=0;
  ASSERT NOT EXISTS (SELECT 1 FROM public.inventory_movements WHERE product_id IN (product,product2));
  SET LOCAL ROLE authenticated;
  session_id := (public.open_cash_session(1000,br)).id;
  payload := jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',2.750,'unit_cost',8),jsonb_build_object('product_id',product,'quantity',1,'unit_cost',5));
  sale_result := public.register_purchase('QA-kg-'||b::text,NULL,NULL,payload,session_id,br,operation_id);
  ASSERT sale_result->>'status'='committed', sale_result::text;
  purchase_id := (sale_result->>'id')::uuid;
  replay := public.register_purchase('QA-kg-'||b::text,NULL,NULL,payload,session_id,br,operation_id);
  ASSERT replay=sale_result, 'idempotent purchase';
  RESET ROLE;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product2)=2.750;
  ASSERT (SELECT total FROM public.purchases WHERE id=purchase_id)=27;
  SELECT id INTO STRICT item2 FROM public.purchase_items WHERE purchase_items.purchase_id=operational.purchase_id AND product_id=product2;
  SELECT id INTO STRICT purchase_item_id FROM public.purchase_items WHERE purchase_items.purchase_id=operational.purchase_id AND product_id=product;
  SET LOCAL ROLE authenticated;
  return_payload:=jsonb_build_array(jsonb_build_object('purchase_item_id',item2,'quantity',0.500));
  return_result:=public.register_purchase_return('QA-kg-ret-'||b::text,purchase_id,NULL,return_payload,session_id,br,request_id);
  ASSERT return_result->>'status'='committed',return_result::text;
  ASSERT public.register_purchase_return('QA-kg-ret-'||b::text,purchase_id,NULL,return_payload,session_id,br,request_id)=return_result;
  RESET ROLE;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product2)=2.250;
  ASSERT (SELECT total FROM public.purchase_returns WHERE id=(return_result->>'id')::uuid)=4;
  SET LOCAL ROLE authenticated;
  FOREACH payload IN ARRAY ARRAY[
    jsonb_build_array(jsonb_build_object('product_id',product,'quantity',0.5,'unit_cost',5)),
    jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',0.0001,'unit_cost',8))
  ] LOOP
    sale_result:=public.register_purchase('QA-invalid-'||gen_random_uuid()::text,NULL,NULL,payload,NULL,br,gen_random_uuid());
    ASSERT sale_result->>'status'='rejected',sale_result::text;
  END LOOP;
  FOREACH return_payload IN ARRAY ARRAY[
    jsonb_build_array(jsonb_build_object('purchase_item_id',item2,'quantity',2.251)),
    jsonb_build_array(jsonb_build_object('purchase_item_id',item2,'quantity',0.0001)),
    jsonb_build_array(jsonb_build_object('purchase_item_id',purchase_item_id,'quantity',0.5))
  ] LOOP
    return_result:=public.register_purchase_return('QA-invalid-'||gen_random_uuid()::text,purchase_id,NULL,return_payload,NULL,br,gen_random_uuid());
    ASSERT return_result->>'status'='rejected',return_result::text;
  END LOOP;
  RESET ROLE;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product2)=2.250;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=1;
  SET LOCAL ROLE authenticated;
  sale_result:=public.create_product('QA rounding kg',NULL,10.02,15,0,0,br,'kg');
  product3:=(sale_result->>'product_id')::uuid;
  payload:=jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',0.250,'unit_cost',10.02,'expected_subtotal',2.51),jsonb_build_object('product_id',product3,'quantity',0.250,'unit_cost',10.02,'expected_subtotal',2.51));
  quote:=public.quote_purchase_operation(br,NULL,payload);
  ASSERT (quote->>'total')::numeric=5.02,quote::text;
  ASSERT NOT EXISTS(SELECT 1 FROM jsonb_array_elements(quote->'lines') l WHERE (l->>'subtotal')::numeric<>2.51);
  sale_result:=public.register_purchase('QA-af001-invalid-'||b,NULL,NULL,jsonb_set(payload,'{0,expected_subtotal}','2.50'),session_id,br,gen_random_uuid());
  ASSERT sale_result->>'status'='rejected',sale_result::text;
  sale_result:=public.register_purchase('QA-af001-'||b,NULL,NULL,payload,session_id,br,gen_random_uuid());
  ASSERT sale_result->>'status'='committed',sale_result::text;
  rounding_purchase:=(sale_result->>'id')::uuid;
  RESET ROLE;
  ASSERT (SELECT total FROM public.purchases WHERE id=rounding_purchase)=5.02;
  ASSERT (SELECT sum(subtotal) FROM public.purchase_items WHERE purchase_items.purchase_id=rounding_purchase)=5.02;
  ASSERT (SELECT sum(amount) FROM public.cash_movements WHERE reference_id=rounding_purchase AND movement_type='expense')=5.02;
  SELECT jsonb_agg(jsonb_build_object('purchase_item_id',id,'quantity',0.250,'expected_subtotal',2.51)) INTO return_payload FROM public.purchase_items WHERE purchase_items.purchase_id=rounding_purchase;
  SET LOCAL ROLE authenticated;
  quote:=public.quote_purchase_operation(br,rounding_purchase,return_payload);
  ASSERT (quote->>'total')::numeric=5.02,quote::text;
  return_result:=public.register_purchase_return('QA-af001-ret-invalid-'||b,rounding_purchase,NULL,jsonb_set(return_payload,'{0,expected_subtotal}','2.50'),session_id,br,gen_random_uuid());
  ASSERT return_result->>'status'='rejected',return_result::text;
  return_result:=public.register_purchase_return('QA-af001-ret-'||b,rounding_purchase,NULL,return_payload,session_id,br,gen_random_uuid());
  ASSERT return_result->>'status'='committed',return_result::text;
  rounding_return:=(return_result->>'id')::uuid;
  RESET ROLE;
  ASSERT (SELECT total FROM public.purchase_returns WHERE id=rounding_return)=5.02;
  ASSERT (SELECT sum(subtotal) FROM public.purchase_return_items WHERE purchase_return_items.purchase_return_id=rounding_return)=5.02;
  ASSERT (SELECT sum(amount) FROM public.cash_movements WHERE reference_id=rounding_return AND movement_type='income')=5.02;
END;
$test$;
ROLLBACK;
SELECT 'PASS: POS-001 and AF-001 kg purchase and return, rounding, inventory, cash, rejection and replay' AS result;
