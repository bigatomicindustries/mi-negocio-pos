-- AF-01 regression: synthetic fixtures, always rolled back.
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '5s';
SET LOCAL plpgsql.check_asserts = on;
DO $test$
DECLARE
  b uuid := gen_random_uuid();
  br uuid := gen_random_uuid();
  br2 uuid := gen_random_uuid();
  u uuid := gen_random_uuid();
  plan uuid;
  p uuid;
  other_product uuid;
  empty_product uuid;
  result jsonb;
BEGIN
  SELECT id INTO STRICT plan FROM public.plans WHERE active AND max_branches >= 2 ORDER BY max_branches DESC, id LIMIT 1;
  INSERT INTO auth.users(id,email,aud,role,email_confirmed_at)
    VALUES (u,u::text||'@example.test','authenticated','authenticated',now());
  INSERT INTO public.businesses(id,name,slug) VALUES (b,'QA AF01',b::text);
  INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at)
    VALUES (b,plan,'active',now()+interval '30 days');
  INSERT INTO public.profiles(id,full_name,role,business_id) VALUES (u,'QA admin','admin',b);
  INSERT INTO public.branches(id,business_id,name,is_main) VALUES (br,b,'QA branch',true),(br2,b,'QA branch 2',false);
  INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES (u,br,b);
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  result:=public.create_product('QA pieces',NULL,5,15,10,0,br,'piece');
  p:=(result->>'product_id')::uuid;
  result:=public.create_product('QA kilograms',NULL,5,15,0,0,br,'kg');
  other_product:=(result->>'product_id')::uuid;
  result:=public.create_product('QA empty',NULL,5,15,0,0,br,'piece');
  empty_product:=(result->>'product_id')::uuid;
  RESET ROLE;
  -- Another branch, not assigned to the editing user.
  UPDATE public.branch_inventory SET stock=10 WHERE product_id=other_product AND branch_id=br2;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.update_product(p,'QA changed',NULL,5,15,0,br,'kg');
    RAISE EXCEPTION 'AF01 accepted 10 pieces as kg';
  EXCEPTION WHEN check_violation THEN
    ASSERT SQLERRM LIKE 'No se puede cambiar la unidad de venta mientras existan existencias%';
  END;
  BEGIN
    PERFORM public.update_product(other_product,'QA changed',NULL,5,15,0,br,'piece');
    RAISE EXCEPTION 'AF01 accepted kg in another branch';
  EXCEPTION WHEN check_violation THEN
    ASSERT SQLERRM LIKE 'No se puede cambiar la unidad de venta mientras existan existencias%';
  END;
  PERFORM public.update_product(p,'QA renamed',NULL,5,15,0,br,'piece');
  PERFORM public.update_product(empty_product,'QA empty',NULL,5,15,0,br,'kg');
  RESET ROLE;
  ASSERT (SELECT sale_unit FROM public.products WHERE id=p)='piece';
  ASSERT (SELECT name FROM public.products WHERE id=p)='QA renamed';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE product_id=p AND branch_id=br)=10;
  ASSERT (SELECT sale_unit FROM public.products WHERE id=other_product)='kg';
  ASSERT (SELECT stock FROM public.branch_inventory WHERE product_id=other_product AND branch_id=br)=0;
  ASSERT (SELECT stock FROM public.branch_inventory WHERE product_id=other_product AND branch_id=br2)=10;
  ASSERT (SELECT sale_unit FROM public.products WHERE id=empty_product)='kg';
  ASSERT NOT EXISTS (SELECT 1 FROM public.branch_inventory WHERE product_id=empty_product AND stock<>0);
  BEGIN
    UPDATE public.products SET sale_unit='kg' WHERE id=p;
    RAISE EXCEPTION 'AF01 accepted direct update';
  EXCEPTION WHEN check_violation THEN
    ASSERT SQLERRM LIKE 'No se puede cambiar la unidad de venta mientras existan existencias%';
  END;
END;
$test$;
ROLLBACK;
SELECT 'PASS: AF-01 stock unit guard (local, remote, reverse, direct, same unit and zero stock)' AS result;
