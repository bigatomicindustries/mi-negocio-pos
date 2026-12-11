-- Only on the ephemeral pos_test CI database; no shared database writes.
CREATE SCHEMA pos_test;
CREATE TABLE pos_test.fixture(business_id uuid, branch_id uuid, user_id uuid, product_id uuid, cancel_id uuid, session_id uuid, cashier_id uuid, second_branch_id uuid, second_session_id uuid);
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
  second_branch uuid;
  second_session uuid;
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
  SELECT id INTO STRICT plan FROM public.plans WHERE active AND max_users>=2 AND max_branches>=2 ORDER BY max_branches DESC,id LIMIT 1;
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

  INSERT INTO public.products(id,business_id,name,cost_price,sale_price,sale_unit)
    VALUES (product2,b,'QA second product',3,8,'piece');
  INSERT INTO public.branch_inventory(business_id,branch_id,product_id,stock)
    VALUES (b,br,product2,0) ON CONFLICT (branch_id,product_id) DO NOTHING;
  SET LOCAL ROLE authenticated;
  session_id := (public.open_cash_session(1000,br)).id;
  second_branch := public.create_branch('QA second branch','QA2');
  PERFORM public.set_employee_branches(cashier,array[br,second_branch]);
  second_session := (public.open_cash_session(1000,second_branch)).id;
  payload := jsonb_build_array(jsonb_build_object('product_id',product2,'quantity',1,'unit_cost',3));
  cancel_id := public.register_purchase('QA-concurrent-cancel-'||b::text,NULL,NULL,payload,session_id,br);
  RESET ROLE;
  UPDATE public.branch_inventory SET stock=1 WHERE branch_id=br AND product_id=product;
  UPDATE public.branch_inventory SET stock=1 WHERE branch_id=second_branch AND product_id=product;
  INSERT INTO pos_test.fixture VALUES (b,br,u,product,cancel_id,session_id,cashier,second_branch,second_session);
END;
$test$;
