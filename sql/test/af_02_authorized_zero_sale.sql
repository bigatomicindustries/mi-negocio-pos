-- AF-02: real checkout and recovery with rollback-only synthetic fixtures.
BEGIN;
SET LOCAL statement_timeout='40s';
SET LOCAL plpgsql.check_asserts=on;
DO $qa$
DECLARE
 b uuid:=gen_random_uuid(); br uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); plan uuid; op uuid:=gen_random_uuid(); sid uuid; cs uuid; items jsonb; args jsonb; q jsonb; result jsonb;
BEGIN
 SELECT id INTO STRICT plan FROM public.plans WHERE active AND max_users>=2 ORDER BY max_users DESC,id LIMIT 1;
 INSERT INTO auth.users(id,email,aud,role,email_confirmed_at) VALUES (u,u::text||'@example.test','authenticated','authenticated',now()),(cashier,cashier::text||'@example.test','authenticated','authenticated',now());
 INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA AF02',b::text);
 INSERT INTO public.subscriptions(business_id,plan_id,status,current_period_ends_at) VALUES(b,plan,'active',now()+interval '30 days');
 INSERT INTO public.profiles(id,full_name,role,business_id) VALUES(u,'QA admin','admin',b),(cashier,'QA cashier','cashier',b);
 INSERT INTO public.branches(id,business_id,name,is_main) VALUES(br,b,'QA branch',true);
 INSERT INTO public.profile_branches(profile_id,branch_id,business_id) VALUES(u,br,b),(cashier,br,b);
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 INSERT INTO public.products(id,business_id,name,cost_price,sale_price,sale_unit) VALUES(p,b,'QA courtesy',60,100,'piece');
 INSERT INTO public.branch_inventory(business_id,branch_id,product_id,stock) VALUES(b,br,p,10) ON CONFLICT(branch_id,product_id) DO UPDATE SET stock=10;
 items:=jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1));
 SET LOCAL ROLE authenticated;
 cs:=(public.open_cash_session(100,br)).id;
 q:=public.quote_pos_sale(items,br,'percent',100);
 ASSERT (q->>'total')::numeric=0 AND (q->>'subtotal')::numeric=100 AND (q->>'discount')::numeric=100,q::text;
 ASSERT q->'promotions'->0->>'authorized_by'=u::text;
 ASSERT (public.quote_pos_sale(items,br,'fixed',100)->>'total')::numeric=0;
 ASSERT (public.quote_pos_sale(items,br,'percent',50)->>'total')::numeric=100,'ordinary cost floor must remain';
 BEGIN
  PERFORM public.create_pos_sale_with_promotions(items,1,'cash',br,0,'percent',100,gen_random_uuid());
  RAISE EXCEPTION 'fictitious cash accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%sin efectivo ni otro pago%'; END;
 BEGIN
  PERFORM public.create_pos_sale_with_promotions(items,0,'card',br,0,'percent',100,gen_random_uuid());
  RAISE EXCEPTION 'card accepted' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%sin efectivo ni otro pago%'; END;
 PERFORM set_config('request.jwt.claim.sub',cashier::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',cashier,'role','authenticated')::text,true);
 BEGIN
  PERFORM public.quote_pos_sale(items,br,'percent',100);
  RAISE EXCEPTION 'cashier authorized' USING ERRCODE='XX000';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM LIKE '%sin permiso%'; END;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 args:=jsonb_build_object('p_client_operation_id',op,'p_items',items,'p_paid_amount',0,'p_payment_method','cash','p_branch_id',br,'p_expected_total',0,'p_manual_kind','percent','p_manual_value',100);
 ASSERT public.prepare_recoverable_web_sale(args)->>'status'='pending';
 result:=public.confirm_recoverable_web_sale(br,op);
 ASSERT result->>'status'='committed',result::text;
 ASSERT public.confirm_recoverable_web_sale(br,op)=result;
 ASSERT public.acknowledge_recoverable_web_sale(br,op);
 RESET ROLE;
 sid:=(result->'response'->>'sale_id')::uuid;
 ASSERT (SELECT count(*) FROM public.sales WHERE business_id=b AND client_operation_id=op)=1;
 ASSERT (SELECT total=0 AND subtotal=100 AND discount=100 AND paid_amount=0 AND change_due=0 AND user_id=u AND promotion_details->0->>'authorized_by'=u::text FROM public.sales WHERE id=sid);
 ASSERT (SELECT stock FROM public.branch_inventory WHERE product_id=p AND branch_id=br)=9;
 ASSERT (SELECT count(*) FROM public.sale_items WHERE sale_id=sid AND subtotal=0 AND unit_price=0 AND unit_cost=60 AND quantity=1)=1;
 ASSERT (SELECT count(*) FROM public.inventory_movements WHERE product_id=p AND movement_type='sale' AND quantity=-1)=1;
 ASSERT NOT EXISTS(SELECT 1 FROM public.cash_movements WHERE cash_session_id=cs);
END;
$qa$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
SELECT 'PASS AF-02: authorization, cost floor, zero tender, inventory, ticket, trace and idempotency' AS result;
