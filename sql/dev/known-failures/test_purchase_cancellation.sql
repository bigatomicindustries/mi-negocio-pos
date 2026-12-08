-- Known failing regression: cancel_purchase must reverse inventory without a duplicate reference.
-- Expected failure in DEV at discovery: SQLSTATE 23505, inventory_movements_reference_id_unique.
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

  SET LOCAL ROLE authenticated;
  purchase_id := public.register_purchase('QA-cancel-'||b::text,NULL,NULL,
    jsonb_build_array(jsonb_build_object('product_id',product,'quantity',4,'unit_cost',5)),NULL,br);
  PERFORM public.cancel_purchase(purchase_id);
  RESET ROLE;
  ASSERT (SELECT status FROM public.purchases WHERE id=purchase_id)='cancelled', 'purchase cancelled';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=product)=0, 'inventory restored';
END;
$test$;
ROLLBACK;
