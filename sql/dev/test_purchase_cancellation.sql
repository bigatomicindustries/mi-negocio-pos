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
  SELECT id INTO STRICT plan FROM public.plans WHERE active ORDER BY (slug IN ('business','business-v1')) DESC, id LIMIT 1;
  INSERT INTO auth.users(id,email,aud,role,email_confirmed_at)
    VALUES (u,u::text||'@example.test','authenticated','authenticated',now()),
           (cashier,cashier::text||'@example.test','authenticated','authenticated',now());
  INSERT INTO public.businesses(id,name,slug) VALUES
    (b,'QA operational fixture',b::text),(other_b,'QA isolated fixture',other_b::text);
  INSERT INTO public.profiles(id,full_name,role,business_id) VALUES
    (u,'QA admin','admin',b),(cashier,'QA cashier','cashier',b);
  INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at)
    VALUES (b,plan,'active',now()+interval '30 days');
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

  INSERT INTO public.products(id,business_id,name,cost_price,sale_price,sale_unit)
    VALUES (product2,b,'QA second product',3,8,'piece');
  INSERT INTO public.branch_inventory(business_id,branch_id,product_id,stock)
    VALUES (b,br,product2,0) ON CONFLICT (branch_id,product_id) DO NOTHING;
  SET LOCAL ROLE authenticated;
  session_id := (public.open_cash_session(1000,br)).id;
  payload := jsonb_build_array(jsonb_build_object('product_id',product,'quantity',4,'unit_cost',5),jsonb_build_object('product_id',product2,'quantity',3,'unit_cost',3));
  cancel_id := public.register_purchase('QA-cancel-'||b::text,NULL,NULL,payload,session_id,br);
  RESET ROLE;
  SELECT id INTO STRICT original_expense FROM public.cash_movements WHERE reference_id=cancel_id AND movement_type='expense';
  ASSERT (SELECT count(*) FROM public.inventory_movements WHERE business_id=b AND movement_type='purchase')=2, 'two unique purchase movements';
  SET LOCAL ROLE authenticated;
  PERFORM public.cancel_purchase(cancel_id);
  BEGIN
    PERFORM public.cancel_purchase(cancel_id);
    RAISE EXCEPTION 'QA: repeated cancellation accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%cancelada%', SQLERRM;
  END;
  RESET ROLE;
  ASSERT (SELECT status FROM public.purchases WHERE id=cancel_id)='cancelled', 'purchase cancelled';
  ASSERT (SELECT sum(stock) FROM public.branch_inventory WHERE branch_id=br)=0, 'both products restored';
  ASSERT (SELECT count(*) FROM public.inventory_movements WHERE business_id=b AND movement_type='purchase_cancel')=2, 'one reversal per product';
  ASSERT (SELECT count(*) FROM public.cash_movements WHERE reference_id=original_expense AND movement_type='income' AND amount=29)=1, 'exact cash reversal';
  SET LOCAL ROLE authenticated;
  purchase_id := public.register_purchase('QA-return-'||b::text,NULL,NULL,payload,session_id,br);
  RESET ROLE;
  SELECT id INTO STRICT purchase_item_id FROM public.purchase_items WHERE purchase_items.purchase_id=operational.purchase_id AND product_id=product;
  SELECT id INTO STRICT item2 FROM public.purchase_items WHERE purchase_items.purchase_id=operational.purchase_id AND product_id=product2;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.register_purchase_return('QA-dup-'||b::text,purchase_id,NULL,jsonb_build_array(jsonb_build_object('purchase_item_id',purchase_item_id,'quantity',3),jsonb_build_object('purchase_item_id',purchase_item_id,'quantity',3)),session_id);
    RAISE EXCEPTION 'QA: duplicate return item accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%más de una vez%', SQLERRM;
  END;
  purchase_return_id := public.register_purchase_return('QA-ret-'||b::text,purchase_id,NULL,
    jsonb_build_array(jsonb_build_object('purchase_item_id',purchase_item_id,'quantity',1),jsonb_build_object('purchase_item_id',item2,'quantity',2)),session_id);
  RESET ROLE;
  ASSERT (SELECT count(*) FROM public.purchase_return_items WHERE purchase_return_items.purchase_return_id=operational.purchase_return_id)=2, 'two return lines';
  ASSERT (SELECT total FROM public.purchase_returns WHERE id=purchase_return_id)=11, 'supplier refund total';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=3, 'first stock';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product2)=1, 'second stock';
  SET LOCAL ROLE authenticated;
  cancel_id := public.register_purchase('QA-closed-'||b::text,NULL,NULL,payload,session_id,br);
  closed := public.close_cash_session(session_id,953);
  ASSERT closed.expected_amount=953 AND closed.difference=0, 'cash total including reversal';
  BEGIN
    PERFORM public.cancel_purchase(cancel_id);
    RAISE EXCEPTION 'QA: cancellation of paid purchase with closed cash accepted' USING ERRCODE='XX000';
  EXCEPTION WHEN raise_exception THEN
    ASSERT lower(SQLERRM) LIKE '%caja cerrada%', SQLERRM;
  END;
  RESET ROLE;
  ASSERT (SELECT status FROM public.purchases WHERE id=cancel_id)='completed', 'closed purchase preserved';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=7, 'closed cancellation rollback';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product2)=4, 'closed cancellation rollback second product';
END;
$test$;
ROLLBACK;
SELECT 'PASS: purchase cancellation, multiple lines, cash reversal and rollback' AS result;
