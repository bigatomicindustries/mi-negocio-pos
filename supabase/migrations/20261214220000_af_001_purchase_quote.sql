-- AF-001: quote exactly the rounded monetary lines used by registration.
CREATE OR REPLACE FUNCTION public.quote_purchase_operation(p_branch_id uuid,p_purchase_id uuid,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 b uuid; item jsonb; item_id uuid; v_product_id uuid; qty numeric; cost numeric(12,2);
 unit text; available numeric; subtotal numeric(12,2); total numeric(12,2):=0;
 lines jsonb:='[]'::jsonb; seen uuid[]:='{}';
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.has_role(array['admin','manager']),false)
    OR NOT coalesce(public.has_operational_subscription(),false) THEN
   RAISE EXCEPTION 'Sin permisos para cotizar compras';
 END IF;
 b:=public.current_business_id();
 IF b IS NULL OR NOT coalesce(public.has_branch_access(p_branch_id),false)
   OR NOT EXISTS(SELECT 1 FROM public.branches br WHERE br.id=p_branch_id AND br.business_id=b AND br.active) THEN
   RAISE EXCEPTION 'Sucursal no disponible';
 END IF;
 IF p_items IS NULL OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 500 THEN
   RAISE EXCEPTION 'Selecciona entre 1 y 500 partidas';
 END IF;
 IF p_purchase_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.purchases p WHERE p.id=p_purchase_id AND p.business_id=b AND p.branch_id=p_branch_id AND p.status='completed') THEN
   RAISE EXCEPTION 'Compra no disponible';
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
   qty:=(item->>'quantity')::numeric;
   IF qty IS NULL OR qty<=0 OR qty>999999999.999 OR qty<>trunc(qty,3) THEN RAISE EXCEPTION 'Cantidad inválida'; END IF;
   IF p_purchase_id IS NULL THEN
     item_id:=(item->>'product_id')::uuid;
     v_product_id:=item_id;
     cost:=(item->>'unit_cost')::numeric;
     IF cost IS NULL OR cost<0 OR cost='NaN'::numeric THEN RAISE EXCEPTION 'Costo inválido'; END IF;
   ELSE
     item_id:=(item->>'purchase_item_id')::uuid;
     SELECT pi.product_id,pi.unit_cost,pi.quantity-coalesce((SELECT sum(pri.quantity) FROM public.purchase_return_items pri JOIN public.purchase_returns pr ON pr.id=pri.purchase_return_id WHERE pri.purchase_item_id=pi.id AND pri.business_id=b AND pr.business_id=b AND pr.purchase_id=p_purchase_id),0)
     INTO v_product_id,cost,available FROM public.purchase_items pi
     WHERE pi.id=item_id AND pi.purchase_id=p_purchase_id AND pi.business_id=b;
     IF NOT FOUND OR qty>available THEN RAISE EXCEPTION 'Cantidad no disponible para devolución'; END IF;
   END IF;
   IF item_id IS NULL OR item_id=ANY(seen) THEN RAISE EXCEPTION 'Partida duplicada o inválida'; END IF;
   seen:=array_append(seen,item_id);
   SELECT p.sale_unit INTO unit FROM public.products p JOIN public.branch_inventory bi ON bi.product_id=p.id AND bi.business_id=b AND bi.branch_id=p_branch_id
   WHERE p.id=v_product_id AND p.business_id=b AND (p_purchase_id IS NULL OR bi.stock>=qty);
   IF NOT FOUND OR (unit IS DISTINCT FROM 'kg' AND qty<>trunc(qty)) THEN RAISE EXCEPTION 'Producto o cantidad no disponible'; END IF;
   subtotal:=round(qty*cost,2);
   total:=total+subtotal;
   lines:=lines||jsonb_build_array(jsonb_build_object('id',item_id,'subtotal',subtotal));
 END LOOP;
 RETURN jsonb_build_object('lines',lines,'total',total);
END;
$$;
REVOKE ALL ON FUNCTION public.quote_purchase_operation(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.quote_purchase_operation(uuid,uuid,jsonb) TO authenticated;

DO $migration$
DECLARE target regprocedure; definition text; anchor text; replacement text;
BEGIN
 FOREACH target IN ARRAY ARRAY['public.register_purchase(text,uuid,text,jsonb,uuid,uuid)'::regprocedure,'public.register_purchase_return(text,uuid,text,jsonb,uuid)'::regprocedure] LOOP
  definition:=pg_get_functiondef(target);
  IF strpos(definition,'-- AF-001:')>0 THEN CONTINUE; END IF;
  IF target='public.register_purchase(text,uuid,text,jsonb,uuid,uuid)'::regprocedure THEN
   anchor:='v_subtotal :=
      v_subtotal +
      (v_quantity * v_unit_cost);';
   replacement:='v_subtotal := v_subtotal + round(v_quantity * v_unit_cost, 2);';
  ELSE
   anchor:='v_subtotal :=
      v_quantity * v_unit_cost;';
   replacement:='v_subtotal := round(v_quantity * v_unit_cost, 2);';
  END IF;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'AF-001: cálculo desconocido en %',target; END IF;
  definition:=replace(definition,anchor,replacement||$guard$
    -- AF-001: reject a stale or altered authorized amount before committing.
    if v_item ? 'expected_subtotal' and
       (v_item->>'expected_subtotal')::numeric is distinct from round(v_quantity * v_unit_cost,2) then
      raise exception 'La cotización cambió; vuelve a cotizar la operación';
    end if;
$guard$);
  IF target='public.register_purchase(text,uuid,text,jsonb,uuid,uuid)'::regprocedure THEN
   anchor:='v_quantity * v_unit_cost,';
   IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'AF-001: partida desconocida'; END IF;
   definition:=replace(definition,anchor,'round(v_quantity * v_unit_cost,2),');
  END IF;
  EXECUTE definition;
 END LOOP;
END;
$migration$;
