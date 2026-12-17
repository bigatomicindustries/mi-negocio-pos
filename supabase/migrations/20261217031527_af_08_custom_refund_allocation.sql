-- AF-08: custom allocations are server quoted, journaled and revalidated under the original sale lock.
ALTER TABLE public.sale_returns ADD COLUMN refund_allocation_mode text NOT NULL DEFAULT 'automatic' CHECK(refund_allocation_mode IN ('automatic','custom'));
CREATE FUNCTION public.quote_sale_return_allocated(p_sale_id uuid,p_items jsonb,p_refund_parts jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q jsonb; s public.sales; b uuid:=public.current_business_id(); m text; val numeric; cap numeric; total numeric:=0; normalized jsonb:='{}';
BEGIN
 -- Existing quote performs all authorization, tenant/branch checks, item validation and locking.
 q:=public.quote_sale_return(p_sale_id,p_items);
 IF p_refund_parts IS NULL THEN RETURN q; END IF;
 IF q->>'payment_method'<>'mixed' OR (q->>'total')::numeric<=0 THEN RAISE EXCEPTION 'La distribución personalizada solo aplica a devoluciones mixtas con importe positivo' USING ERRCODE='22023'; END IF;
 SELECT * INTO STRICT s FROM public.sales WHERE id=p_sale_id AND business_id=b;
 -- Provider-managed payments must keep their dedicated verified refund flow.
 IF EXISTS(SELECT 1 FROM public.pos_point_orders o WHERE o.business_id=b AND o.operation_id=s.client_operation_id)
 OR EXISTS(SELECT 1 FROM public.pos_payment_requests r WHERE r.business_id=b AND (r.sale_id=s.id OR r.operation_id=s.client_operation_id))
 OR EXISTS(SELECT 1 FROM pos_internal.mp_financial_events e WHERE e.sale_id=s.id) THEN
 RAISE EXCEPTION 'La devolución está vinculada a un proveedor de pagos. Usa el flujo de reembolso verificado.' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_refund_parts) IS DISTINCT FROM 'object' OR pg_column_size(p_refund_parts)>1000 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_refund_parts) k WHERE k NOT IN ('cash','card','transfer')) THEN
 RAISE EXCEPTION 'Distribución de reembolso inválida' USING ERRCODE='22023'; END IF;
 FOREACH m IN ARRAY ARRAY['cash','card','transfer'] LOOP
  IF NOT (p_refund_parts?m) THEN CONTINUE; END IF;
  IF jsonb_typeof(p_refund_parts->m) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Los importes deben ser numéricos' USING ERRCODE='22023'; END IF;
  val:=(p_refund_parts->>m)::numeric;
  IF NOT (val BETWEEN 0 AND 9999999999.99 AND val=round(val,2)) THEN RAISE EXCEPTION 'Importe de reembolso inválido' USING ERRCODE='22023'; END IF;
  SELECT greatest(coalesce((s.payment_parts->>m)::numeric,0)-coalesce(sum((sr.refund_parts->>m)::numeric),0),0) INTO cap FROM public.sale_returns sr WHERE sr.sale_id=s.id AND sr.business_id=b;
  IF val>cap THEN RAISE EXCEPTION 'El importe de % supera el saldo del pago original (%).',m,cap USING ERRCODE='22023'; END IF;
  IF val>0 THEN normalized:=normalized||jsonb_build_object(m,val);total:=total+val; END IF;
 END LOOP;
 IF total IS DISTINCT FROM (q->>'total')::numeric THEN RAISE EXCEPTION 'La distribución debe sumar exactamente el total de la devolución' USING ERRCODE='22023'; END IF;
 RETURN q||jsonb_build_object('refund_parts',normalized,'allocation_mode','custom');
END $$;
REVOKE ALL ON FUNCTION public.quote_sale_return_allocated(uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.quote_sale_return_allocated(uuid,jsonb,jsonb) TO authenticated;

DO $m$
DECLARE d text; a text;
BEGIN
 d:=pg_get_functiondef('pos_internal.create_quoted_sale_return(uuid,jsonb,uuid,text,jsonb)'::regprocedure);
 a:='v_quote:=public.quote_sale_return(p_sale_id,p_items);';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF08 quote anchor missing'; END IF;
 d:=replace(d,a,$patch$if p_expected_quote->>'allocation_mode'='custom' then
    v_quote:=public.quote_sale_return_allocated(p_sale_id,p_items,p_expected_quote->'refund_parts');
  else
    v_quote:=public.quote_sale_return(p_sale_id,p_items);
  end if;$patch$);
 a:='refund_parts = v_refund_parts,';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF08 persistence anchor missing'; END IF;
 d:=replace(d,a,a||chr(10)||'    refund_allocation_mode = coalesce(v_quote->>''allocation_mode'',''automatic''),');
 EXECUTE d;
END $m$;
NOTIFY pgrst,'reload schema';
