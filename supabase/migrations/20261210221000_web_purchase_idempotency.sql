-- Reuse the existing transactional purchase functions; preserve old signatures for rollout.
CREATE SCHEMA IF NOT EXISTS pos_internal;
REVOKE ALL ON SCHEMA pos_internal FROM PUBLIC,anon,authenticated;
CREATE TABLE pos_internal.web_purchase_operations (
  business_id uuid NOT NULL,
  client_operation_id uuid NOT NULL,
  user_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  operation_kind text NOT NULL CHECK (operation_kind IN ('purchase','return')),
  request jsonb NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(business_id,client_operation_id)
);
ALTER TABLE pos_internal.web_purchase_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE pos_internal.web_purchase_operations FROM PUBLIC,anon,authenticated;

CREATE FUNCTION pos_internal.register_purchase_once(
  p_client_operation_id uuid,p_kind text,p_number text,p_supplier_id uuid,p_purchase_id uuid,
  p_notes text,p_items jsonb,p_cash_session_id uuid,p_branch_id uuid
) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  v_business uuid;
  v_user uuid:=auth.uid();
  v_request jsonb;
  v_response jsonb;
  v_saved pos_internal.web_purchase_operations%rowtype;
  v_result uuid;
BEGIN
  IF v_user IS NULL OR public.is_active_user() IS NOT TRUE OR public.has_role(ARRAY['admin','manager']) IS NOT TRUE THEN
    RAISE EXCEPTION 'No tienes permisos para registrar compras o devoluciones' USING ERRCODE='42501';
  END IF;
  v_business:=public.current_business_id();
  IF v_business IS NULL OR p_client_operation_id IS NULL OR p_branch_id IS NULL OR p_kind NOT IN ('purchase','return')
    OR public.has_branch_history_access(p_branch_id) IS NOT TRUE
    OR NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_branch_id AND b.business_id=v_business) THEN
    RAISE EXCEPTION 'Operación o sucursal no autorizada' USING ERRCODE='42501';
  END IF;
  v_request:=jsonb_build_object('number',p_number,'supplier_id',p_supplier_id,'purchase_id',p_purchase_id,
    'notes',p_notes,'items',p_items,'cash_session_id',p_cash_session_id,'branch_id',p_branch_id);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-purchase:'||v_business::text||':'||p_client_operation_id::text,0));
  SELECT * INTO v_saved FROM pos_internal.web_purchase_operations WHERE business_id=v_business AND client_operation_id=p_client_operation_id;
  IF FOUND THEN
    IF v_saved.user_id IS DISTINCT FROM v_user OR v_saved.branch_id IS DISTINCT FROM p_branch_id
      OR v_saved.operation_kind IS DISTINCT FROM p_kind OR v_saved.request IS DISTINCT FROM v_request THEN
      RAISE EXCEPTION 'La operación ya existe con otros datos' USING ERRCODE='23505';
    END IF;
    RETURN v_saved.response;
  END IF;
  -- A rejected operation also has a durable receipt. A simultaneous retry cannot turn
  -- a confirmed rejection into a successful transaction after conditions change.
  BEGIN
    IF public.has_branch_access(p_branch_id) IS NOT TRUE THEN RAISE EXCEPTION 'La sucursal no está activa'; END IF;
    IF p_kind='purchase' THEN
      v_result:=public.register_purchase(p_number,p_supplier_id,p_notes,p_items,p_cash_session_id,p_branch_id);
      IF NOT EXISTS(SELECT 1 FROM public.purchases p WHERE p.id=v_result AND p.business_id=v_business AND p.branch_id=p_branch_id AND p.user_id=v_user) THEN
        RAISE EXCEPTION 'No se pudo asociar la compra a la operación';
      END IF;
    ELSE
      IF NOT EXISTS(SELECT 1 FROM public.purchases p WHERE p.id=p_purchase_id AND p.business_id=v_business AND p.branch_id=p_branch_id) THEN
        RAISE EXCEPTION 'La compra no pertenece a la sucursal indicada';
      END IF;
      v_result:=public.register_purchase_return(p_number,p_purchase_id,p_notes,p_items,p_cash_session_id);
      IF NOT EXISTS(SELECT 1 FROM public.purchase_returns p WHERE p.id=v_result AND p.business_id=v_business AND p.branch_id=p_branch_id AND p.user_id=v_user AND p.purchase_id=p_purchase_id) THEN
        RAISE EXCEPTION 'No se pudo asociar la devolución a la operación';
      END IF;
    END IF;
    v_response:=jsonb_build_object('status','committed','id',v_result,'number',p_number,'client_operation_id',p_client_operation_id);
  EXCEPTION WHEN raise_exception OR data_exception OR check_violation OR not_null_violation OR foreign_key_violation THEN
    -- The subtransaction rolls back all changes made by the original RPC.
    v_response:=jsonb_build_object('status','rejected','message',SQLERRM,'number',p_number,'client_operation_id',p_client_operation_id);
  END;
  INSERT INTO pos_internal.web_purchase_operations(business_id,client_operation_id,user_id,branch_id,operation_kind,request,response)
    VALUES(v_business,p_client_operation_id,v_user,p_branch_id,p_kind,v_request,v_response);
  RETURN v_response;
END;
$$;
REVOKE ALL ON FUNCTION pos_internal.register_purchase_once(uuid,text,text,uuid,uuid,text,jsonb,uuid,uuid) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.register_purchase(p_number text,p_supplier_id uuid,p_notes text,p_items jsonb,p_cash_session_id uuid,p_branch_id uuid,p_client_operation_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  SELECT pos_internal.register_purchase_once(p_client_operation_id,'purchase',p_number,p_supplier_id,NULL,p_notes,p_items,p_cash_session_id,p_branch_id)
$$;
CREATE FUNCTION public.register_purchase_return(p_number text,p_purchase_id uuid,p_notes text,p_items jsonb,p_cash_session_id uuid,p_branch_id uuid,p_client_operation_id uuid)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  SELECT pos_internal.register_purchase_once(p_client_operation_id,'return',p_number,NULL,p_purchase_id,p_notes,p_items,p_cash_session_id,p_branch_id)
$$;
REVOKE ALL ON FUNCTION public.register_purchase(text,uuid,text,jsonb,uuid,uuid,uuid),public.register_purchase_return(text,uuid,text,jsonb,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_purchase(text,uuid,text,jsonb,uuid,uuid,uuid),public.register_purchase_return(text,uuid,text,jsonb,uuid,uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
