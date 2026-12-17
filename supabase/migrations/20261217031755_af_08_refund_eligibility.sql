-- Expose only eligibility, never provider credentials, to the authorized return form.
DO $m$
DECLARE d text; a text;
BEGIN
 d:=pg_get_functiondef('public.get_sale_return_details(uuid)'::regprocedure);
 a:='''payment_parts'',v_sale.payment_parts,';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF08 detail anchor missing'; END IF;
 d:=replace(d,a,a||chr(10)||$patch$    'custom_refund_allowed',v_sale.payment_method='mixed' AND NOT EXISTS(SELECT 1 FROM public.pos_point_orders o WHERE o.business_id=v_business_id AND o.operation_id=v_sale.client_operation_id)
      AND NOT EXISTS(SELECT 1 FROM public.pos_payment_requests r WHERE r.business_id=v_business_id AND (r.sale_id=v_sale.id OR r.operation_id=v_sale.client_operation_id))
      AND NOT EXISTS(SELECT 1 FROM pos_internal.mp_financial_events e WHERE e.sale_id=v_sale.id),$patch$);
 EXECUTE d;
END $m$;
NOTIFY pgrst,'reload schema';
