CREATE OR REPLACE FUNCTION public.regularize_closed_web_sale(p_branch uuid, p_operation uuid, p_revision integer, p_reference text, p_reason text, p_evidence text, p_paid_delivered boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 b uuid:=pos_internal.incident_scope(p_branch); u uuid:=auth.uid();
 j pos_internal.web_sale_recovery; s pos_internal.financial_incident_sources;
 i pos_internal.financial_incidents; saved pos_internal.closed_sale_regularizations;
 original public.cash_sessions; response jsonb; request jsonb; sid uuid; posted_at timestamptz;
 method text; amount numeric; tender numeric; assignee uuid; next_rev integer; ref text:=btrim(coalesce(p_reference,''));
BEGIN
 IF p_paid_delivered IS DISTINCT FROM true OR p_revision IS NULL OR length(ref) NOT BETWEEN 4 AND 160
    OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 10 AND 1000 OR length(btrim(coalesce(p_evidence,''))) NOT BETWEEN 10 AND 1000 THEN
   RAISE EXCEPTION 'Confirma pago y entrega, referencia, motivo y evidencia' USING ERRCODE='22023';
 END IF;
 SELECT * INTO j FROM pos_internal.web_sale_recovery WHERE business_id=b AND branch_id=p_branch AND client_operation_id=p_operation FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Operación no disponible' USING ERRCODE='42501'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-sale:'||b::text||':'||p_operation::text,0));
 SELECT * INTO saved FROM pos_internal.closed_sale_regularizations WHERE business_id=b AND operation_id=p_operation;
 IF FOUND THEN
   IF saved.branch_id=p_branch AND saved.supervisor_id=u AND saved.payment_reference=ref AND saved.reason=btrim(p_reason) AND saved.evidence=btrim(p_evidence) THEN
     RETURN jsonb_build_object('status','resolved','sale_id',saved.sale_id,'number',saved.response->>'number','revision',(SELECT revision FROM pos_internal.financial_incidents WHERE business_id=b AND operation_id=p_operation));
   END IF;
   RAISE EXCEPTION 'La operación ya está regularizada' USING ERRCODE='23505';
 END IF;
 SELECT * INTO s FROM pos_internal.financial_incident_sources WHERE business_id=b AND branch_id=p_branch AND operation_id=p_operation;
 SELECT * INTO i FROM pos_internal.financial_incidents WHERE business_id=b AND operation_id=p_operation FOR UPDATE;
 IF i.status='resolved' OR coalesce(i.revision,0)<>p_revision THEN RAISE EXCEPTION 'La incidencia cambió. Actualiza antes de continuar' USING ERRCODE='40001'; END IF;
 IF NOT coalesce(s.eligible,false) OR NOT coalesce(pos_internal.incident_actions(s) ? 'regularized',false)
 OR j.acknowledged_at IS NOT NULL OR j.status NOT IN ('pending','rejected')
 OR coalesce(s.is_point,false) OR (j.args->>'p_point')='true' THEN
   RAISE EXCEPTION 'La operación no admite regularización posterior al cierre' USING ERRCODE='42501';
 END IF;
 SELECT * INTO original FROM public.cash_sessions WHERE id=s.cash_session_id AND business_id=b AND branch_id=p_branch AND status='closed' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'No se identificó un turno cerrado' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.sales WHERE business_id=b AND client_operation_id=p_operation)
 OR EXISTS(SELECT 1 FROM pos_internal.web_sale_operations WHERE business_id=b AND client_operation_id=p_operation) THEN
   RAISE EXCEPTION 'Ya existe una venta para el pago' USING ERRCODE='23505';
 END IF;
 method:=j.args->>'p_payment_method'; amount:=(j.args->>'p_expected_total')::numeric; tender:=(j.args->>'p_paid_amount')::numeric;
 IF method NOT IN ('cash','card','transfer') OR amount IS NULL OR amount<=0 OR amount<>round(amount,2)
 OR tender IS NULL OR tender<>round(tender,2) OR tender<amount OR (method<>'cash' AND tender<>amount) THEN
   RAISE EXCEPTION 'Importes originales incompatibles' USING ERRCODE='22023';
 END IF;
 IF j.args->>'p_manual_kind' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=j.user_id AND business_id=b AND role IN ('admin','manager')) THEN
   RAISE EXCEPTION 'No se verificó la autorización original del descuento' USING ERRCODE='42501';
 END IF;
 IF method IN ('card','transfer') AND EXISTS(SELECT 1 FROM pos_internal.manual_payment_parts m WHERE m.business_id=b AND m.method=regularize_closed_web_sale.method AND lower(btrim(m.reference))=lower(ref)) THEN
   RAISE EXCEPTION 'La referencia ya está vinculada a otra venta' USING ERRCODE='23505';
 END IF;
 assignee:=coalesce(i.responsible_id,u);
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.profile_branches pb ON pb.profile_id=p.id AND pb.branch_id=p_branch AND pb.business_id=b WHERE p.id=assignee AND p.business_id=b AND p.active AND p.role IN ('admin','manager')) THEN
   RAISE EXCEPTION 'Responsable no autorizado' USING ERRCODE='42501';
 END IF;
 -- Current quote must equal the original paid amount; no invented price/stock.
 response:=pos_internal.create_closed_sale_attributed(j.args->'p_items',tender,method,p_branch,amount,j.args->>'p_manual_kind',(j.args->>'p_manual_value')::numeric,j.user_id);
 sid:=(response->>'sale_id')::uuid;
 UPDATE public.sales SET client_operation_id=p_operation WHERE id=sid AND business_id=b AND branch_id=p_branch AND user_id=j.user_id AND cash_session_id IS NULL AND client_operation_id IS NULL RETURNING created_at INTO posted_at;
 IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo vincular la venta'; END IF;
 response:=response||jsonb_build_object('created_at',posted_at,'regularized',true,'original_cash_session_id',original.id,'original_at',j.created_at);
 INSERT INTO pos_internal.closed_sale_regularizations(business_id,operation_id,branch_id,sale_id,original_cash_session_id,original_actor,supervisor_id,original_at,payment_method,amount,payment_reference,reason,evidence,original_args,response)
 VALUES(b,p_operation,p_branch,sid,original.id,j.user_id,u,j.created_at,method,amount,ref,btrim(p_reason),btrim(p_evidence),j.args,response);
 request:=jsonb_build_object('items',j.args->'p_items','paid_amount',tender,'payment_method',method,'branch_id',p_branch,'expected_total',amount,'manual_kind',j.args->>'p_manual_kind','manual_value',(j.args->>'p_manual_value')::numeric,'promotions',true);
 INSERT INTO pos_internal.web_sale_operations(business_id,client_operation_id,user_id,branch_id,request,response)
 VALUES(b,p_operation,j.user_id,p_branch,request,response);
 UPDATE pos_internal.web_sale_recovery SET status='committed',response=regularize_closed_web_sale.response,message=NULL,acknowledged_at=now(),updated_at=now()
 WHERE business_id=b AND client_operation_id=p_operation;
 IF method IN ('card','transfer') THEN
   INSERT INTO pos_internal.manual_payment_settlements(sale_id,method,reference,evidence,updated_by)
   VALUES(sid,method,ref,left(btrim(p_evidence),500),u)
   ON CONFLICT ON CONSTRAINT manual_payment_settlements_pkey DO UPDATE SET reference=excluded.reference,evidence=excluded.evidence,updated_by=u;
 END IF;
 next_rev:=coalesce(i.revision,0)+1;
 INSERT INTO pos_internal.financial_incidents(business_id,operation_id,branch_id,responsible_id,status,resolution,revision,resolved_at,resolved_by)
 VALUES(b,p_operation,p_branch,assignee,'resolved','regularized',next_rev,now(),u)
 ON CONFLICT(business_id,operation_id) DO UPDATE SET responsible_id=excluded.responsible_id,status='resolved',resolution='regularized',revision=excluded.revision,resolved_at=excluded.resolved_at,resolved_by=u,updated_at=now();
 INSERT INTO pos_internal.financial_incident_events(business_id,operation_id,revision,actor,responsible_id,action,reason,evidence,source_snapshot)
 VALUES(b,p_operation,next_rev,u,assignee,'regularized',btrim(p_reason),btrim(p_evidence),(to_jsonb(s)-'business_id')||jsonb_build_object('sale_id',sid,'sale_number',response->>'number','payment_reference',ref,'recognized_at',posted_at));
 RETURN jsonb_build_object('status','resolved','sale_id',sid,'number',response->>'number','revision',next_rev);
END $function$
;
