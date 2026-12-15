-- AF-03: recognition of an already paid, delivered web sale outside any till.
-- This is not a charge, deposit, cash movement or reopening of the original shift.
CREATE TABLE pos_internal.closed_sale_regularizations (
 business_id uuid NOT NULL, operation_id uuid NOT NULL, branch_id uuid NOT NULL,
 sale_id uuid NOT NULL UNIQUE REFERENCES public.sales(id) ON DELETE RESTRICT,
 original_cash_session_id uuid NOT NULL REFERENCES public.cash_sessions(id) ON DELETE RESTRICT,
 original_actor uuid NOT NULL, supervisor_id uuid NOT NULL, original_at timestamptz NOT NULL,
 payment_method text NOT NULL CHECK(payment_method IN ('cash','card','transfer')),
 amount numeric NOT NULL CHECK(amount>0 AND amount=round(amount,2)),
 payment_reference text NOT NULL CHECK(length(btrim(payment_reference)) BETWEEN 4 AND 160),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 10 AND 1000),
 evidence text NOT NULL CHECK(length(btrim(evidence)) BETWEEN 10 AND 1000),
 original_args jsonb NOT NULL, response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,operation_id)
);
CREATE UNIQUE INDEX af03_unique_payment_reference ON pos_internal.closed_sale_regularizations
 (business_id,payment_method,lower(btrim(payment_reference)));
ALTER TABLE pos_internal.closed_sale_regularizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pos_internal.closed_sale_regularizations FROM PUBLIC,anon,authenticated,service_role;

-- Reuse the existing atomic price/stock/item/cost/receipt implementation.
-- The private copy differs only in not requiring or attaching a cash session.
DO $migration$
DECLARE d text; start_anchor text:='  select cs.id'; end_anchor text:='  -- Revalidate the quote inside the existing atomic sale transaction.'; a int; z int;
BEGIN
 d:=pg_get_functiondef('pos_internal.create_pos_sale_attributed(jsonb,numeric,text,uuid,numeric,text,numeric,uuid)'::regprocedure);
 d:=replace(d,'FUNCTION pos_internal.create_pos_sale_attributed(','FUNCTION pos_internal.create_closed_sale_attributed(');
 a:=strpos(d,start_anchor); z:=strpos(d,end_anchor);
 IF a=0 OR z<=a THEN RAISE EXCEPTION 'AF03: missing cash session anchors'; END IF;
 d:=left(d,a-1)||'  v_cash_session_id := NULL; -- AF03: outside all shifts.'||chr(10)||substr(d,z);
 EXECUTE d;
END $migration$;
REVOKE ALL ON FUNCTION pos_internal.create_closed_sale_attributed(jsonb,numeric,text,uuid,numeric,text,numeric,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Only the exact private ledger record, written by the scoped RPC below, can
-- exempt an operation from the original shift guard. Normal sale RPCs cannot.
DO $migration$
DECLARE d text; a text:=' actual:=(new.response->>''cash_session_id'')::uuid;';
BEGIN
 d:=pg_get_functiondef('pos_internal.guard_recovery_shift()'::regprocedure);
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF03: shift guard anchor missing'; END IF;
 EXECUTE replace(d,a,a||$patch$
 if actual is null and exists(
  select 1 from pos_internal.closed_sale_regularizations r join public.sales s on s.id=r.sale_id
  where r.business_id=new.business_id and r.operation_id=new.client_operation_id
    and r.branch_id=j.branch_id and r.original_actor=j.user_id
    and r.response=new.response and r.original_args=j.args
    and s.cash_session_id is null and s.client_operation_id=r.operation_id
    and s.business_id=r.business_id and s.branch_id=r.branch_id
 ) then return new; end if;
$patch$);
END $migration$;

ALTER TABLE pos_internal.financial_incidents DROP CONSTRAINT financial_incidents_resolution_check;
ALTER TABLE pos_internal.financial_incidents ADD CONSTRAINT financial_incidents_resolution_check
 CHECK(resolution IN ('unpaid','refunded','recorded','provider_resolved','regularized'));

CREATE OR REPLACE FUNCTION pos_internal.incident_actions(s pos_internal.financial_incident_sources)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
select case
 when s.is_point then case when s.reconciled_at is not null and s.acknowledged_at is not null and s.journal_status<>'pending' then '["provider_resolved"]'::jsonb else '[]'::jsonb end
 when s.sale_id is not null and s.journal_status='committed' then '["recorded"]'::jsonb
 when s.sale_id is null and s.journal_status in ('pending','rejected') and s.cash_status='closed' then
   case when s.acknowledged_at is null and s.amount>0 and s.method in ('cash','card','transfer')
   then '["unpaid","refunded","regularized"]'::jsonb else '["unpaid","refunded"]'::jsonb end
 else '[]'::jsonb end
$$;

CREATE FUNCTION public.regularize_closed_web_sale(p_branch uuid,p_operation uuid,p_revision integer,p_reference text,p_reason text,p_evidence text,p_paid_delivered boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 IF method IN ('card','transfer') AND EXISTS(SELECT 1 FROM pos_internal.manual_payment_parts m WHERE m.business_id=b AND m.method=method AND lower(btrim(m.reference))=lower(ref)) THEN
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
   ON CONFLICT(sale_id,method) DO UPDATE SET reference=excluded.reference,evidence=excluded.evidence,updated_by=u;
 END IF;
 next_rev:=coalesce(i.revision,0)+1;
 INSERT INTO pos_internal.financial_incidents(business_id,operation_id,branch_id,responsible_id,status,resolution,revision,resolved_at,resolved_by)
 VALUES(b,p_operation,p_branch,assignee,'resolved','regularized',next_rev,now(),u)
 ON CONFLICT(business_id,operation_id) DO UPDATE SET responsible_id=excluded.responsible_id,status='resolved',resolution='regularized',revision=excluded.revision,resolved_at=excluded.resolved_at,resolved_by=u,updated_at=now();
 INSERT INTO pos_internal.financial_incident_events(business_id,operation_id,revision,actor,responsible_id,action,reason,evidence,source_snapshot)
 VALUES(b,p_operation,next_rev,u,assignee,'regularized',btrim(p_reason),btrim(p_evidence),(to_jsonb(s)-'business_id')||jsonb_build_object('sale_id',sid,'sale_number',response->>'number','payment_reference',ref,'recognized_at',posted_at));
 RETURN jsonb_build_object('status','resolved','sale_id',sid,'number',response->>'number','revision',next_rev);
END $$;
REVOKE ALL ON FUNCTION public.regularize_closed_web_sale(uuid,uuid,integer,text,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.regularize_closed_web_sale(uuid,uuid,integer,text,text,text,boolean) TO authenticated;

-- Allow bank reconciliation with the actual original payment date, not the
-- later recognition date; preserve the validation of fee + deposit.
DO $migration$
DECLARE d text; a text:='p_settled_on<(s.created_at at time zone ''America/Mexico_City'')::date';
BEGIN
 d:=pg_get_functiondef('public.reconcile_manual_payment(uuid,text,integer,text,text,text,numeric,numeric,date,text)'::regprocedure);
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF03: reconciliation date anchor missing'; END IF;
 EXECUTE replace(d,a,'p_settled_on<(coalesce((select r.original_at from pos_internal.closed_sale_regularizations r where r.sale_id=s.id),s.created_at) at time zone ''America/Mexico_City'')::date');
END $migration$;
NOTIFY pgrst,'reload schema';
