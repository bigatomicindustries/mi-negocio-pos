BEGIN;
SET LOCAL statement_timeout='45s';
SET LOCAL plpgsql.check_asserts=on;
DO $qa$
DECLARE b uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); br2 uuid; p uuid; plan uuid; cash uuid; inv_op uuid:=gen_random_uuid(); cash_op uuid:=gen_random_uuid(); r jsonb; r2 jsonb;
BEGIN
 SELECT id INTO STRICT plan FROM public.plans WHERE active AND max_users>=2 AND max_branches>=2 ORDER BY max_branches DESC,id LIMIT 1;
 INSERT INTO auth.users(id,email,aud,role,email_confirmed_at) VALUES(u,u::text||'@example.test','authenticated','authenticated',now()),(c,c::text||'@example.test','authenticated','authenticated',now());
 INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA manual movement retry',b::text);
 INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at) VALUES(b,plan,'active',now()+interval '30 days');
 INSERT INTO public.profiles(id,full_name,role,business_id) VALUES(u,'QA admin','admin',b),(c,'QA cashier','cashier',b);
 INSERT INTO public.branches(id,business_id,name,is_main) VALUES(br,b,'QA source',true);
 INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES(u,br,b),(c,br,b);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 br2:=public.create_branch('QA destination','QA2');
 p:=(public.create_product('QA retry product',NULL,5,15,10,1,br,'piece')->>'product_id')::uuid;
 cash:=(public.open_cash_session(1000,br)).id;
 r:=public.register_web_inventory_movement(p,-3,'QA exit',br,inv_op);
 r2:=public.register_web_inventory_movement(p,-3,'QA exit',br,inv_op);
 ASSERT r=r2;
 BEGIN
 PERFORM public.register_web_inventory_movement(p,-2,'QA exit',br,inv_op);
 RAISE EXCEPTION 'modified retry accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 PERFORM public.register_web_inventory_movement(p,0.5,'QA fraction',br,gen_random_uuid());
 RAISE EXCEPTION 'fraction accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 r:=public.register_web_cash_movement(cash,'expense',100,'QA cash exit',cash_op);
 r2:=public.register_web_cash_movement(cash,'expense',100,'QA cash exit',cash_op);
 ASSERT r=r2;
 BEGIN
 PERFORM public.register_web_cash_movement(cash,'expense',101,'QA cash exit',cash_op);
 RAISE EXCEPTION 'modified cash retry accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 PERFORM public.close_cash_session(cash,900);
 ASSERT public.register_web_cash_movement(cash,'expense',100,'QA cash exit',cash_op)=r;
 BEGIN
 PERFORM public.register_web_cash_movement(cash,'expense',100,'QA cash exit',gen_random_uuid());
 RAISE EXCEPTION 'closed cash movement accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%cerrada%'; END;
 PERFORM public.set_employee_branches(c,array[br2]);
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 BEGIN
 PERFORM public.register_web_cash_movement(cash,'expense',100,'QA cash exit',cash_op);
 RAISE EXCEPTION 'foreign branch replay accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM public.register_web_inventory_movement(p,-3,'QA exit',br,inv_op);
 RAISE EXCEPTION 'cashier replay accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=p)=7;
 ASSERT (SELECT count(*) FROM public.inventory_movements WHERE reference_id=inv_op)=1;
 ASSERT (SELECT count(*) FROM public.cash_movements WHERE reference_id=cash_op)=1;
 ASSERT (SELECT expected_amount FROM public.cash_sessions WHERE id=cash)=900;
 ASSERT NOT has_function_privilege('anon','public.register_web_inventory_movement(uuid,numeric,text,uuid,uuid)','EXECUTE');
 ASSERT NOT has_function_privilege('anon','public.register_web_cash_movement(uuid,text,numeric,text,uuid)','EXECUTE');
END $qa$;
ROLLBACK;
SELECT 'PASS manual inventory and cash retries, changed payload, closed session, permissions and balances' AS result;
