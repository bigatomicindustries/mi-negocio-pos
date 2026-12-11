BEGIN;
SET LOCAL statement_timeout='45s';
SET LOCAL plpgsql.check_asserts=on;
DO $qa$
DECLARE cap int; extra uuid; b uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); br2 uuid; p uuid; p2 uuid; plan uuid; t uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); payload jsonb;
BEGIN
 SELECT id,max_branches INTO STRICT plan,cap FROM public.plans WHERE active AND max_users>=2 AND max_branches>=2 ORDER BY max_branches DESC,id LIMIT 1;
 INSERT INTO auth.users(id,email,aud,role,email_confirmed_at) VALUES(u,u::text||'@example.test','authenticated','authenticated',now()),(c,c::text||'@example.test','authenticated','authenticated',now());
 INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA audit regression',b::text);
 INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at) VALUES(b,plan,'active',now()+interval '30 days');
 INSERT INTO public.profiles(id,full_name,role,business_id) VALUES(u,'QA admin','admin',b),(c,'QA cashier','cashier',b);
 INSERT INTO public.branches(id,business_id,name,is_main) VALUES(br,b,'QA source',true);
 INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES(u,br,b),(c,br,b);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 br2:=public.create_branch('QA destination','QA2');
 IF cap>=3 THEN
 BEGIN
 PERFORM public.create_branch('QA duplicate','qa2');
 RAISE EXCEPTION 'duplicate code accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT lower(SQLERRM) LIKE '%código%'; END;
 END IF;
 FOR i IN 3..cap LOOP extra:=public.create_branch('QA extra '||i,'EXTRA'||i); END LOOP;
 BEGIN
 PERFORM public.create_branch('QA over limit','OVER');
 RAISE EXCEPTION 'branch cap exceeded' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT lower(SQLERRM) LIKE '%límite%'; END;
 p:=(public.create_product('QA product 1','QA-A-'||b,5,15,100,5,br,'piece')->>'product_id')::uuid;
 p2:=(public.create_product('QA product 2','QA-B-'||b,5,15,100,5,br,'piece')->>'product_id')::uuid;
 BEGIN
 PERFORM public.create_product('QA invalid',NULL,5,15,0.5,0.25,br,'piece');
 RAISE EXCEPTION 'fraction accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%enteras%'; END;
 BEGIN
 PERFORM public.update_product(p,'QA product 1','QA-A-'||b,5,15,0.5,br,'piece');
 RAISE EXCEPTION 'fraction minimum accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%enteras%'; END;
 PERFORM public.create_product('QA kg',NULL,5,15,0.5,0.25,br,'kg');
 BEGIN
 PERFORM public.set_employee_branches(c,array[]::uuid[]);
 RAISE EXCEPTION 'empty assignments accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT lower(SQLERRM) LIKE '%al menos%'; END;
 BEGIN
 PERFORM public.set_employee_branches(c,array[gen_random_uuid()]);
 RAISE EXCEPTION 'invalid assignment accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT lower(SQLERRM) LIKE '%válidas%'; END;
 PERFORM public.set_employee_branches(c,array[br2,br2]);
 payload:=jsonb_build_array(jsonb_build_object('product_id',p,'quantity',30),jsonb_build_object('product_id',p2,'quantity',20));
 PERFORM public.send_inventory_transfer(t,br,br2,payload,'QA transfer');
 PERFORM public.send_inventory_transfer(t,br,br2,payload,'QA transfer');
 RESET ROLE;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=p)=70;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=p2)=80;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br2 AND product_id=p)=0;
 SET LOCAL ROLE authenticated;
 PERFORM public.receive_inventory_transfer(t);
 PERFORM public.receive_inventory_transfer(t);
 PERFORM public.send_inventory_transfer(t2,br,br2,payload,'QA cancel');
 PERFORM public.cancel_inventory_transfer(t2);
 PERFORM public.cancel_inventory_transfer(t2);
 RESET ROLE;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=p)=70;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br2 AND product_id=p)=30;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br AND product_id=p2)=80;
 ASSERT (SELECT stock FROM public.branch_inventory WHERE branch_id=br2 AND product_id=p2)=20;
 ASSERT (SELECT count(*) FROM public.inventory_movements WHERE reference_id=t)=4;
 ASSERT (SELECT count(*) FROM public.inventory_movements WHERE reference_id=t2)=4;
 ASSERT NOT EXISTS(SELECT 1 FROM public.profile_branches WHERE profile_id=c AND branch_id=br);
 ASSERT EXISTS(SELECT 1 FROM public.profile_branches WHERE profile_id=c AND branch_id=br2);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claim.sub',c::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated')::text,true);
 BEGIN
 PERFORM public.create_branch('Forbidden',NULL);
 RAISE EXCEPTION 'cashier created branch' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%permisos%'; END;
 BEGIN
 PERFORM public.add_inventory_stock(p,1,'Forbidden',br2);
 RAISE EXCEPTION 'cashier added stock' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%permisos%'; END;
 RESET ROLE;
 ASSERT NOT has_function_privilege('anon','public.create_product(text,text,numeric,numeric,numeric,numeric,uuid,text)','EXECUTE');
END $qa$;
ROLLBACK;
SELECT 'PASS transfer lifecycle, replay, stock, branch, employee assignment, role and piece checks' AS result;
