-- Serialize enabling local policies against legacy device activation and offline authorization.
DO $m$
DECLARE d text; sig text; a text;
BEGIN
 d:=pg_get_functiondef('public.set_branch_product_policy(uuid,uuid,numeric,text,numeric,jsonb)'::regprocedure);
 a:='PERFORM 1 FROM public.products WHERE business_id=b AND id=p_product FOR UPDATE;';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF07 scope lock anchor'; END IF;
 d:=replace(d,a,'PERFORM 1 FROM public.branches WHERE id=p_branch AND business_id=b FOR UPDATE;'||chr(10)||a); EXECUTE d;
 d:=pg_get_functiondef('pos_internal.guard_local_price_device()'::regprocedure);
 d:=replace(d,'BEGIN'||chr(10),'BEGIN'||chr(10)||' PERFORM 1 FROM public.branches WHERE id=NEW.branch_id AND business_id=NEW.business_id FOR SHARE;'||chr(10)); EXECUTE d;
 d:=pg_get_functiondef('public.offline_pos_v1(uuid,text,uuid,jsonb)'::regprocedure);
 d:=replace(d,'if p_action=''open'' then','if p_action=''open'' then'||chr(10)||'   perform 1 from public.branches where id=p_branch and business_id=b for share;'); EXECUTE d;
 -- Offline legacy RPCs do not carry a trusted captured total. Reject local policy
 -- sales explicitly rather than silently reprice them at sync time.
 FOREACH sig IN ARRAY ARRAY['public.sync_offline_sale(uuid,jsonb,numeric,timestamp with time zone,text,uuid)','public.sync_offline_sale(uuid,jsonb,numeric,timestamp with time zone,text,uuid,uuid)'] LOOP
  d:=pg_get_functiondef(sig::regprocedure);
  a:='and business_id = v_business_id;'||chr(10)||chr(10)||'        if not found then';
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF07 legacy anchor %',sig; END IF;
  d:=replace(d,a,'and business_id = v_business_id for share;'||chr(10)||chr(10)||'        if not found then');
  a:='v_subtotal :='||chr(10)||'            v_subtotal +';
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF07 legacy subtotal anchor %',sig; END IF;
  d:=replace(d,a,'if exists(select 1 from public.branch_inventory where business_id=v_business_id and branch_id=p_branch_id and product_id=v_product.id and sale_price_override is not null) or exists(select 1 from pos_internal.branch_product_cost_policy where business_id=v_business_id and branch_id=p_branch_id and product_id=v_product.id) then raise exception ''La venta móvil legada requiere conciliación: el producto usa política local''; end if;'||chr(10)||'        '||a);
  EXECUTE d;
 END LOOP;
END $m$;
