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
  sale_id uuid;
  device uuid := gen_random_uuid();
  event uuid;
  items jsonb;
  opened timestamptz := now()-interval '10 minutes';
  sold timestamptz := now()-interval '5 minutes';
  closed_id uuid;
  catalog jsonb;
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
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.register_pos_device(other_br,'QA foreign','android');
    RAISE EXCEPTION 'Se permitió registrar en otro negocio' USING ERRCODE='P0004';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'No tienes acceso%' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
  BEGIN
    PERFORM public.register_pos_device(br,'QA unauthorized','android');
    RAISE EXCEPTION 'Se permitió registrar a un cajero' USING ERRCODE='P0004';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Solo un administrador%' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
  device := public.register_pos_device(br,'QA mobile','android');
  RESET ROLE;
  -- Solo la firma del dispositivo se sustituye en esta prueba de las RPC.
  UPDATE public.pos_devices SET public_key='test-only',linked_at=opened WHERE id=device;
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  SET LOCAL ROLE service_role;
  product := public.sync_mobile_product(device,'qa','QA product',null,5,15,100,0,'piece');
  catalog := public.mobile_device_catalog(device,null);
  ASSERT catalog->>'businessId'=b::text AND catalog->>'branchId'=br::text AND jsonb_array_length(catalog->'products')=1;
  session_id := public.sync_mobile_cash_open(device,'qa-session',0,opened);
  ASSERT session_id=public.sync_mobile_cash_open(device,'qa-session',0,opened);
  FOR n IN 1..100 LOOP
    event := gen_random_uuid();
    items := jsonb_build_array(jsonb_build_object('local_product_id','qa','quantity',1,'unit_price',15,'unit_cost',5,'expected_stock_before',101-n));
    sale_id := public.sync_mobile_sale(device,event,'qa-session',items,15,0,15,15,'cash',sold);
    ASSERT sale_id=public.sync_mobile_sale(device,event,'qa-session',items,15,0,15,15,'cash',sold);
  END LOOP;
  ASSERT NOT EXISTS (SELECT 1 FROM public.sales s WHERE s.business_id=other_b);
  ASSERT (SELECT count(*) FROM public.sales s WHERE s.business_id=b)=100;
  ASSERT (SELECT stock FROM public.branch_inventory i WHERE i.business_id=b AND i.branch_id=br AND i.product_id=product)=0;
  closed_id := public.sync_mobile_cash_close(device,'qa-session',1500,now());
  ASSERT closed_id=public.sync_mobile_cash_close(device,'qa-session',1500,now());
  UPDATE public.pos_devices SET status='revoked', revoked_at=now() WHERE id=device;
  BEGIN
    PERFORM public.mobile_device_catalog(device,null);
    RAISE EXCEPTION 'Acceso después de revocación';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
ROLLBACK;
