-- Durable manual operation identities for web clients; legacy/mobile contracts remain unchanged.
-- Lock each operation ID and replay only an exact request from the original actor and branch.
CREATE OR REPLACE FUNCTION public.register_web_inventory_movement(
 p_product_id uuid,p_quantity numeric,p_note text,p_branch_id uuid,p_operation_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE b uuid:=public.current_business_id(); u uuid:=auth.uid(); existing public.inventory_movements%rowtype;
 prod public.products%rowtype; before_stock numeric; after_stock numeric; kind text; note text:=nullif(btrim(p_note),''); movement_id uuid;
BEGIN
 IF u IS NULL OR b IS NULL OR NOT coalesce(public.is_active_user(),false) OR NOT coalesce(public.has_role(array['admin','manager']),false)
    OR NOT coalesce(public.has_branch_access(p_branch_id),false) THEN RAISE EXCEPTION 'No tienes permisos para gestionar inventario' USING ERRCODE='42501'; END IF;
 IF p_operation_id IS NULL OR p_product_id IS NULL OR p_quantity IS NULL OR NOT (abs(p_quantity)>0 AND abs(p_quantity)<1000000000)
    OR p_quantity<>round(p_quantity,3) OR note IS NULL OR length(note)>500 THEN RAISE EXCEPTION 'Movimiento de inventario inválido' USING ERRCODE='22023'; END IF;
 kind:=CASE WHEN p_quantity>0 THEN 'stock_in' ELSE 'adjustment' END;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pos-web-inventory:'||p_operation_id::text,0));
 SELECT * INTO existing FROM public.inventory_movements WHERE reference_id=p_operation_id AND movement_type NOT IN ('transfer_out','transfer_in','transfer_cancel');
 IF FOUND THEN
   IF existing.business_id IS DISTINCT FROM b OR existing.user_id IS DISTINCT FROM u OR existing.branch_id IS DISTINCT FROM p_branch_id
      OR existing.product_id IS DISTINCT FROM p_product_id OR existing.movement_type IS DISTINCT FROM kind
      OR existing.quantity IS DISTINCT FROM p_quantity OR existing.note IS DISTINCT FROM note THEN
      RAISE EXCEPTION 'Identificador de movimiento en conflicto' USING ERRCODE='23505'; END IF;
   RETURN jsonb_build_object('movement_id',existing.id,'stock_before',existing.stock_before,'stock_after',existing.stock_after,'operation_id',p_operation_id);
 END IF;
 IF NOT coalesce(public.has_operational_subscription(),false) THEN RAISE EXCEPTION 'La suscripción no permite operar inventario' USING ERRCODE='42501'; END IF;
 SELECT * INTO prod FROM public.products WHERE id=p_product_id AND business_id=b AND (to_jsonb(products)->>'archived_at') IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Producto no disponible' USING ERRCODE='22023'; END IF;
 IF prod.sale_unit='piece' AND p_quantity<>trunc(p_quantity) THEN RAISE EXCEPTION 'Los productos por pieza solo permiten cantidades enteras' USING ERRCODE='22023'; END IF;
 SELECT stock INTO before_stock FROM public.branch_inventory WHERE business_id=b AND branch_id=p_branch_id AND product_id=p_product_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'El producto no tiene inventario asignado' USING ERRCODE='22023'; END IF;
 after_stock:=before_stock+p_quantity;
 IF NOT (after_stock>=0 AND after_stock<1000000000) THEN RAISE EXCEPTION 'El movimiento dejaría inventario fuera del rango permitido' USING ERRCODE='22023'; END IF;
 UPDATE public.branch_inventory SET stock=after_stock,updated_at=now() WHERE business_id=b AND branch_id=p_branch_id AND product_id=p_product_id;
 INSERT INTO public.inventory_movements(product_id,movement_type,quantity,stock_before,stock_after,reference_id,note,user_id,business_id,branch_id)
 VALUES(p_product_id,kind,p_quantity,before_stock,after_stock,p_operation_id,note,u,b,p_branch_id) RETURNING id INTO movement_id;
 RETURN jsonb_build_object('movement_id',movement_id,'stock_before',before_stock,'stock_after',after_stock,'operation_id',p_operation_id);
END $fn$;
REVOKE ALL ON FUNCTION public.register_web_inventory_movement(uuid,numeric,text,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.register_web_inventory_movement(uuid,numeric,text,uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.register_web_cash_movement(
 p_cash_session_id uuid,p_movement_type text,p_amount numeric,p_concept text,p_operation_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE b uuid:=public.current_business_id(); u uuid:=auth.uid(); br uuid; existing public.cash_movements%rowtype;
 result public.cash_movements%rowtype; concept text:=nullif(btrim(p_concept),'');
BEGIN
 IF u IS NULL OR b IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
 SELECT branch_id INTO br FROM public.cash_sessions WHERE id=p_cash_session_id AND business_id=b;
 IF br IS NULL OR NOT coalesce(public.has_branch_access(br),false) THEN RAISE EXCEPTION 'Caja no autorizada' USING ERRCODE='42501'; END IF;
 IF p_operation_id IS NULL OR p_movement_type IS NULL OR p_movement_type NOT IN ('income','expense') OR p_amount IS NULL
   OR NOT (p_amount>0 AND p_amount<1000000000) OR p_amount<>round(p_amount,2) OR concept IS NULL OR length(concept)>500
 THEN RAISE EXCEPTION 'Movimiento de caja inválido' USING ERRCODE='22023'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pos-web-cash:'||b::text||':'||p_operation_id::text,0));
 SELECT * INTO existing FROM public.cash_movements WHERE business_id=b AND reference_id=p_operation_id;
 IF FOUND THEN
   IF existing.user_id IS DISTINCT FROM u OR existing.branch_id IS DISTINCT FROM br OR existing.cash_session_id IS DISTINCT FROM p_cash_session_id
      OR existing.movement_type IS DISTINCT FROM p_movement_type OR existing.amount IS DISTINCT FROM p_amount
      OR existing.concept IS DISTINCT FROM concept THEN RAISE EXCEPTION 'Identificador de movimiento en conflicto' USING ERRCODE='23505'; END IF;
   RETURN to_jsonb(existing);
 END IF;
 result:=public.register_cash_movement(p_cash_session_id,p_movement_type,p_amount,concept,p_operation_id);
 RETURN to_jsonb(result);
END $fn$;
REVOKE ALL ON FUNCTION public.register_web_cash_movement(uuid,text,numeric,text,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.register_web_cash_movement(uuid,text,numeric,text,uuid) TO authenticated;
