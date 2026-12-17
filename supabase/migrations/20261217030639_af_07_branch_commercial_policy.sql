-- AF-07: optional local sale price and cost policy; global values remain default.
ALTER TABLE public.branch_inventory ADD COLUMN sale_price_override numeric;
ALTER TABLE public.branch_inventory ADD CONSTRAINT af07_sale_price_valid CHECK(sale_price_override IS NULL OR (sale_price_override BETWEEN 0 AND 9999999999.99 AND sale_price_override=round(sale_price_override,2)));
CREATE TABLE pos_internal.branch_product_cost_policy (
 business_id uuid NOT NULL REFERENCES public.businesses(id), branch_id uuid NOT NULL, product_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('fixed','last_purchase')), cost numeric NOT NULL CHECK(cost BETWEEN 0 AND 9999999999.99 AND cost=round(cost,2)),
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(business_id,branch_id,product_id),
 FOREIGN KEY(branch_id,product_id) REFERENCES public.branch_inventory(branch_id,product_id) ON DELETE CASCADE
);
CREATE TABLE pos_internal.branch_product_policy_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid NOT NULL,branch_id uuid NOT NULL,product_id uuid NOT NULL,actor uuid NOT NULL,
 before_policy jsonb NOT NULL,after_policy jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE pos_internal.branch_product_cost_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_internal.branch_product_policy_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pos_internal.branch_product_cost_policy,pos_internal.branch_product_policy_events FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE pos_internal.purchase_cost_history ADD COLUMN branch_id uuid;
DROP INDEX IF EXISTS pos_internal.purchase_cost_current;
CREATE UNIQUE INDEX purchase_cost_current ON pos_internal.purchase_cost_history(product_id) WHERE is_current AND branch_id IS NULL;
CREATE UNIQUE INDEX af07_purchase_cost_current_branch ON pos_internal.purchase_cost_history(product_id,branch_id) WHERE is_current AND branch_id IS NOT NULL;

CREATE FUNCTION pos_internal.branch_cost(b uuid,br uuid,pid uuid,global_cost numeric) RETURNS numeric
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce((SELECT c.cost FROM pos_internal.branch_product_cost_policy c WHERE c.business_id=b AND c.branch_id=br AND c.product_id=pid),global_cost)
$$;
CREATE FUNCTION pos_internal.branch_price(b uuid,br uuid,pid uuid,global_price numeric) RETURNS numeric
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce((SELECT i.sale_price_override FROM public.branch_inventory i WHERE i.business_id=b AND i.branch_id=br AND i.product_id=pid),global_price)
$$;
CREATE FUNCTION pos_internal.branch_policy_snapshot(b uuid,br uuid,pid uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('global_price',p.sale_price,'global_cost',p.cost_price,'price_override',i.sale_price_override,
 'cost_mode',coalesce(c.mode,'inherit'),'cost_override',c.cost,'effective_price',coalesce(i.sale_price_override,p.sale_price),'effective_cost',coalesce(c.cost,p.cost_price))
 FROM public.products p JOIN public.branch_inventory i ON i.product_id=p.id AND i.business_id=p.business_id AND i.branch_id=br
 LEFT JOIN pos_internal.branch_product_cost_policy c ON c.business_id=b AND c.branch_id=br AND c.product_id=pid
 WHERE p.business_id=b AND p.id=pid AND (to_jsonb(p)->>'archived_at') IS NULL
$$;
CREATE FUNCTION public.get_branch_product_policy(p_branch uuid,p_product uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE b uuid:=public.current_business_id(); r jsonb;
BEGIN
 IF auth.uid() IS NULL OR b IS NULL OR public.is_active_user() IS NOT TRUE OR public.has_role(array['admin','manager']) IS NOT TRUE OR public.has_branch_access(p_branch) IS NOT TRUE THEN RAISE EXCEPTION 'Sin permiso para consultar política de costos' USING ERRCODE='42501'; END IF;
 r:=pos_internal.branch_policy_snapshot(b,p_branch,p_product);
 IF r IS NULL THEN RAISE EXCEPTION 'Producto no disponible en sucursal' USING ERRCODE='22023'; END IF;
 RETURN r;
END $$;
CREATE FUNCTION public.set_branch_product_policy(p_branch uuid,p_product uuid,p_price numeric,p_cost_mode text,p_cost numeric,p_expected jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b uuid:=public.current_business_id(); old_policy jsonb; new_policy jsonb;
BEGIN
 IF auth.uid() IS NULL OR b IS NULL OR public.is_active_user() IS NOT TRUE OR public.has_role(array['admin','manager']) IS NOT TRUE OR public.has_branch_access(p_branch) IS NOT TRUE OR public.has_operational_subscription() IS NOT TRUE
 OR NOT EXISTS(SELECT 1 FROM public.branches WHERE id=p_branch AND business_id=b AND active) THEN RAISE EXCEPTION 'Sin permiso para cambiar política de sucursal' USING ERRCODE='42501'; END IF;
 IF p_cost_mode IS NULL OR p_cost_mode NOT IN ('inherit','fixed','last_purchase') OR (p_cost_mode='inherit' AND p_cost IS NOT NULL)
 OR (p_cost_mode<>'inherit' AND (p_cost IS NULL OR NOT (p_cost BETWEEN 0 AND 9999999999.99 AND p_cost=round(p_cost,2))))
 OR (p_price IS NOT NULL AND NOT (p_price BETWEEN 0 AND 9999999999.99 AND p_price=round(p_price,2))) THEN RAISE EXCEPTION 'Precio o política de costo inválida' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM public.products WHERE business_id=b AND id=p_product FOR UPDATE;
 PERFORM 1 FROM public.branch_inventory WHERE business_id=b AND branch_id=p_branch AND product_id=p_product FOR UPDATE;
 old_policy:=pos_internal.branch_policy_snapshot(b,p_branch,p_product);
 IF old_policy IS NULL OR old_policy IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'La política o el precio global cambió. Vuelve a consultar.' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT 1 FROM pos_internal.offline_sessions WHERE business_id=b AND branch_id=p_branch AND finished IS NULL) THEN RAISE EXCEPTION 'Finaliza la sesión de ventas sin conexión antes de cambiar precios o costos'; END IF;
 -- The legacy mobile sync cannot guarantee the captured price when offline.
 IF (p_price IS NOT NULL OR p_cost_mode<>'inherit') AND EXISTS(SELECT 1 FROM public.pos_devices WHERE business_id=b AND branch_id=p_branch AND status='active' AND revoked_at IS NULL) THEN RAISE EXCEPTION 'La sucursal tiene dispositivos móviles legados activos. Desvincúlalos antes de habilitar valores locales.'; END IF;
 UPDATE public.branch_inventory SET sale_price_override=p_price,updated_at=now() WHERE business_id=b AND branch_id=p_branch AND product_id=p_product AND sale_price_override IS DISTINCT FROM p_price;
 IF old_policy->>'cost_mode' IS DISTINCT FROM p_cost_mode OR (old_policy->>'cost_override')::numeric IS DISTINCT FROM p_cost THEN
  UPDATE pos_internal.purchase_cost_history SET is_current=false WHERE product_id=p_product AND branch_id=p_branch AND is_current;
  IF p_cost_mode='inherit' THEN DELETE FROM pos_internal.branch_product_cost_policy WHERE business_id=b AND branch_id=p_branch AND product_id=p_product;
  ELSE INSERT INTO pos_internal.branch_product_cost_policy(business_id,branch_id,product_id,mode,cost) VALUES(b,p_branch,p_product,p_cost_mode,p_cost)
   ON CONFLICT(business_id,branch_id,product_id) DO UPDATE SET mode=excluded.mode,cost=excluded.cost,updated_at=now(); END IF;
 END IF;
 new_policy:=pos_internal.branch_policy_snapshot(b,p_branch,p_product);
 IF new_policy IS DISTINCT FROM old_policy THEN INSERT INTO pos_internal.branch_product_policy_events(business_id,branch_id,product_id,actor,before_policy,after_policy) VALUES(b,p_branch,p_product,auth.uid(),old_policy,new_policy); END IF;
 RETURN new_policy;
END $$;
-- Prevent a newly linked legacy mobile device from using a branch with local values.
CREATE FUNCTION pos_internal.guard_local_price_device() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.status='active' AND NEW.revoked_at IS NULL AND (EXISTS(SELECT 1 FROM public.branch_inventory WHERE business_id=NEW.business_id AND branch_id=NEW.branch_id AND sale_price_override IS NOT NULL)
 OR EXISTS(SELECT 1 FROM pos_internal.branch_product_cost_policy WHERE business_id=NEW.business_id AND branch_id=NEW.branch_id)) THEN
 RAISE EXCEPTION 'Esta sucursal utiliza precios o costos locales; el dispositivo móvil legado no es compatible.'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER af07_guard_local_price_device BEFORE INSERT OR UPDATE OF status,revoked_at,branch_id,business_id ON public.pos_devices FOR EACH ROW EXECUTE FUNCTION pos_internal.guard_local_price_device();

CREATE FUNCTION public.get_branch_product_costs(p_branch uuid) RETURNS TABLE(id uuid,cost_price numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE b uuid:=public.current_business_id();
BEGIN
 IF auth.uid() IS NULL OR b IS NULL OR public.is_active_user() IS NOT TRUE OR public.has_role(array['admin','manager']) IS NOT TRUE OR public.has_branch_access(p_branch) IS NOT TRUE THEN RAISE EXCEPTION 'Sin permiso para consultar costos' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT p.id,pos_internal.branch_cost(b,p_branch,p.id,p.cost_price) FROM public.products p JOIN public.branch_inventory i ON i.business_id=b AND i.product_id=p.id AND i.branch_id=p_branch WHERE p.business_id=b AND (to_jsonb(p)->>'archived_at') IS NULL;
END $$;
REVOKE ALL ON FUNCTION pos_internal.branch_cost(uuid,uuid,uuid,numeric),pos_internal.branch_price(uuid,uuid,uuid,numeric),pos_internal.branch_policy_snapshot(uuid,uuid,uuid),pos_internal.guard_local_price_device() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_branch_product_policy(uuid,uuid),public.set_branch_product_policy(uuid,uuid,numeric,text,numeric,jsonb),public.get_branch_product_costs(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_branch_product_policy(uuid,uuid),public.set_branch_product_policy(uuid,uuid,numeric,text,numeric,jsonb),public.get_branch_product_costs(uuid) TO authenticated;

-- Keep the actual quote and historic sale item snapshot in agreement.
DO $m$
DECLARE d text; sig text; a text;
BEGIN
 d:=pg_get_functiondef('public.quote_pos_sale(jsonb,uuid,text,numeric)'::regprocedure);
 a:='gross:=round(prod.sale_price*q,2);';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF07 quote anchor'; END IF;
 d:=replace(d,a,'prod.sale_price:=pos_internal.branch_price(b,p_branch_id,prod.id,prod.sale_price); prod.cost_price:=pos_internal.branch_cost(b,p_branch_id,prod.id,prod.cost_price); '||a);
 -- Cost policy is private, so quote uses its existing tenant/role/branch checks as definer.
 EXECUTE d;
 ALTER FUNCTION public.quote_pos_sale(jsonb,uuid,text,numeric) SECURITY DEFINER;
 REVOKE ALL ON FUNCTION public.quote_pos_sale(jsonb,uuid,text,numeric) FROM PUBLIC,anon;
 GRANT EXECUTE ON FUNCTION public.quote_pos_sale(jsonb,uuid,text,numeric) TO authenticated;
 FOREACH sig IN ARRAY ARRAY['pos_internal.create_pos_sale_attributed(jsonb,numeric,text,uuid,numeric,text,numeric,uuid)','public.create_sale(jsonb,numeric,text,uuid)','public.sync_offline_sale(uuid,jsonb,numeric,timestamp with time zone,text,uuid)','public.sync_offline_sale(uuid,jsonb,numeric,timestamp with time zone,text,uuid,uuid)'] LOOP
  d:=pg_get_functiondef(sig::regprocedure);a:='v_product.sale_price * v_quantity';
  IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF07 sale anchor %',sig; END IF;
  d:=replace(d,'v_product.sale_price','pos_internal.branch_price(v_business_id,p_branch_id,v_product.id,v_product.sale_price)');
  d:=replace(d,'v_product.cost_price','pos_internal.branch_cost(v_business_id,p_branch_id,v_product.id,v_product.cost_price)');
  -- Keep product locks before the stock lock, also for legacy entrypoints.
  d:=replace(d,'and business_id = v_business_id;'||chr(10)||chr(10)||'    if not found then','and business_id = v_business_id for share;'||chr(10)||chr(10)||'    if not found then');
  EXECUTE d;
 END LOOP;
 d:=pg_get_functiondef('public.get_pos_inventory_rows(uuid)'::regprocedure);
 d:=replace(d,'p.barcode,p.sale_price,p.sale_unit','p.barcode,coalesce(i.sale_price_override,p.sale_price),p.sale_unit');
 d:=replace(d,'CASE WHEN v_admin THEN p.cost_price','CASE WHEN v_admin THEN pos_internal.branch_cost(v_business,p_branch_id,p.id,p.cost_price)'); EXECUTE d;
 d:=pg_get_functiondef('public.get_pos_inventory_summary(uuid)'::regprocedure);d:=replace(d,'i.stock*p.cost_price','i.stock*pos_internal.branch_cost(v_business,p_branch_id,p.id,p.cost_price)');EXECUTE d;
 d:=pg_get_functiondef('public.get_pos_reports(date,date,uuid)'::regprocedure);d:=replace(d,'i.stock,p.cost_price','i.stock,pos_internal.branch_cost(v_business,i.branch_id,p.id,p.cost_price) AS cost_price');
 d:=replace(d,'(m.stock_before-m.stock_after)*p.cost_price','(m.stock_before-m.stock_after)*pos_internal.branch_cost(v_business,m.branch_id,p.id,p.cost_price)');EXECUTE d;
 d:=pg_get_functiondef('public.prepare_checkout_link(uuid,uuid,jsonb,text,numeric,numeric,text,text)'::regprocedure);
 d:=replace(d,'q:=public.quote_pos_sale','perform 1 from public.products where business_id=b and id in(select (value->>''product_id'')::uuid from jsonb_array_elements(p_items)) order by id for share;'||chr(10)||' q:=public.quote_pos_sale');
 d:=replace(d,'''cost'',p.cost_price','''cost'',pos_internal.branch_cost(b,p_branch,p.id,p.cost_price)'); EXECUTE d;
 d:=pg_get_functiondef('public.offline_pos_v1(uuid,text,uuid,jsonb)'::regprocedure);
 d:=replace(d,'least(cap,i.stock)::integer,t.sale_price','least(cap,i.stock)::integer,coalesce(i.sale_price_override,t.sale_price)');
 d:=replace(d,'t.sale_price>0 and round(t.sale_price,2)=t.sale_price','coalesce(i.sale_price_override,t.sale_price)>0 and round(coalesce(i.sale_price_override,t.sale_price),2)=coalesce(i.sale_price_override,t.sale_price)');
 d:=replace(d,'select t.sale_price into price_now','select pos_internal.branch_price(b,p_branch,t.id,t.sale_price) into price_now'); EXECUTE d;
END $m$;

-- Separate last-purchase cost chains; fixed local costs never change on purchase.
CREATE FUNCTION pos_internal.record_branch_purchase_cost(b uuid,br uuid,pid uuid,item uuid,new_cost numeric) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c pos_internal.branch_product_cost_policy; prior numeric; prev uuid;
BEGIN
 SELECT * INTO c FROM pos_internal.branch_product_cost_policy WHERE business_id=b AND branch_id=br AND product_id=pid;
 IF FOUND THEN
  IF c.mode='fixed' THEN RETURN; END IF;
  SELECT h.item_id INTO prev FROM pos_internal.purchase_cost_history h WHERE h.product_id=pid AND h.branch_id=br AND h.is_current;
  INSERT INTO pos_internal.purchase_cost_history(item_id,product_id,branch_id,prior_cost,prior_item) VALUES(item,pid,br,c.cost,prev);
  UPDATE pos_internal.purchase_cost_history SET is_current=false WHERE product_id=pid AND branch_id=br AND is_current;
  UPDATE pos_internal.branch_product_cost_policy SET cost=new_cost,updated_at=now() WHERE business_id=b AND branch_id=br AND product_id=pid;
 ELSE
  SELECT p.cost_price INTO prior FROM public.products p WHERE p.business_id=b AND p.id=pid;
  SELECT h.item_id INTO prev FROM pos_internal.purchase_cost_history h WHERE h.product_id=pid AND h.branch_id IS NULL AND h.is_current;
  INSERT INTO pos_internal.purchase_cost_history(item_id,product_id,prior_cost,prior_item) VALUES(item,pid,prior,prev);
  UPDATE pos_internal.purchase_cost_history SET is_current=false WHERE product_id=pid AND branch_id IS NULL AND is_current;
  UPDATE public.products SET cost_price=new_cost,updated_at=now() WHERE business_id=b AND id=pid;
 END IF;
 UPDATE pos_internal.purchase_cost_history SET is_current=true WHERE item_id=item;
END $$;
CREATE OR REPLACE FUNCTION pos_internal.reverse_purchase_cost(p_purchase uuid,b uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r record;
BEGIN
 FOR r IN SELECT h.*,pi.unit_cost FROM public.purchase_items pi JOIN pos_internal.purchase_cost_history h ON h.item_id=pi.id WHERE pi.purchase_id=p_purchase AND pi.business_id=b ORDER BY h.product_id LOOP
  PERFORM 1 FROM public.products WHERE business_id=b AND id=r.product_id FOR UPDATE;
  IF r.is_current THEN
   UPDATE pos_internal.purchase_cost_history SET is_current=false WHERE item_id=r.item_id;
   IF r.branch_id IS NULL THEN
    UPDATE public.products SET cost_price=r.prior_cost,updated_at=now() WHERE business_id=b AND id=r.product_id AND cost_price IS NOT DISTINCT FROM r.unit_cost;
   ELSE
    UPDATE pos_internal.branch_product_cost_policy SET cost=r.prior_cost,updated_at=now() WHERE business_id=b AND branch_id=r.branch_id AND product_id=r.product_id AND mode='last_purchase' AND cost IS NOT DISTINCT FROM r.unit_cost;
   END IF;
   IF FOUND THEN UPDATE pos_internal.purchase_cost_history SET is_current=true WHERE item_id=r.prior_item AND product_id=r.product_id AND branch_id IS NOT DISTINCT FROM r.branch_id; END IF;
  END IF;
  UPDATE pos_internal.purchase_cost_history SET prior_cost=r.prior_cost,prior_item=r.prior_item WHERE prior_item=r.item_id;
 END LOOP;
END $$;
DO $m$
DECLARE d text; a integer; z integer;
BEGIN
 d:=pg_get_functiondef('public.register_purchase(text,uuid,text,jsonb,uuid,uuid)'::regprocedure);
 a:=strpos(d,'insert into pos_internal.purchase_cost_history(item_id,product_id,prior_cost,prior_item)');
 z:=strpos(d,'update pos_internal.purchase_cost_history set is_current=true where item_id=v_purchase_item_id;');
 IF a=0 OR z<=a THEN RAISE EXCEPTION 'AF07 purchase anchor missing'; END IF;
 d:=substr(d,1,a-1)||'perform pos_internal.record_branch_purchase_cost(v_business_id,p_branch_id,v_product_id,v_purchase_item_id,v_unit_cost);'||substr(d,z+length('update pos_internal.purchase_cost_history set is_current=true where item_id=v_purchase_item_id;')); EXECUTE d;
 d:=pg_get_functiondef('pos_internal.guard_product_history()'::regprocedure);
 d:=replace(d,'where product_id=old.id and is_current','where product_id=old.id and branch_id IS NULL and is_current');EXECUTE d;
END $m$;
REVOKE ALL ON FUNCTION pos_internal.record_branch_purchase_cost(uuid,uuid,uuid,uuid,numeric) FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst,'reload schema';
