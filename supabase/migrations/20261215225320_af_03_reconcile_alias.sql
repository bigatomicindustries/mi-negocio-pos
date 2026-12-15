CREATE OR REPLACE FUNCTION public.reconcile_manual_payment(p_sale uuid, p_method text, p_revision integer, p_status text, p_reference text, p_evidence text, p_fee numeric, p_deposited numeric, p_settled_on date, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b uuid:=public.current_business_id(); u uuid:=auth.uid(); s public.sales; part record; r pos_internal.manual_payment_settlements;
begin
 if u is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager']) is not true
 then raise exception 'Sin permiso' using errcode='42501'; end if;
 select * into s from public.sales where id=p_sale and business_id=b for update;
 if not found or public.has_branch_history_access(s.branch_id) is not true then raise exception 'Venta no autorizada' using errcode='42501'; end if;
 select * into part from pos_internal.manual_payment_parts where sale_id=p_sale and method=p_method and business_id=b;
 if not found then raise exception 'No es una partida de pago manual'; end if;
 if p_revision is null or part.revision<>p_revision then raise exception 'La partida cambió. Actualiza antes de continuar'; end if;
 if part.status='reconciled' then raise exception 'La partida ya está conciliada'; end if;
 if p_status is null or p_status not in ('review','reconciled') or char_length(coalesce(p_reference,''))>160 or char_length(coalesce(p_evidence,''))>500 or char_length(coalesce(p_note,''))>500
 then raise exception 'Datos inválidos'; end if;
 if p_status='reconciled' then
   if nullif(btrim(p_reference),'') is null or p_fee is null or p_deposited is null or p_fee<0 or p_deposited<0
     or p_fee>part.amount or p_deposited>part.amount or p_fee<>round(p_fee,2) or p_deposited<>round(p_deposited,2)
     or p_fee+p_deposited<>part.amount or p_settled_on is null
     or p_settled_on<(coalesce((select af03_reg.original_at from pos_internal.closed_sale_regularizations af03_reg where af03_reg.sale_id=s.id),s.created_at) at time zone 'America/Mexico_City')::date or p_settled_on>(now() at time zone 'America/Mexico_City')::date
   then raise exception 'Verifica referencia, fecha y que abono más comisión sea igual al importe registrado'; end if;
 else
   if nullif(btrim(p_note),'') is null or p_fee is not null or p_deposited is not null or p_settled_on is not null then raise exception 'Indica el motivo de revisión sin registrar un abono'; end if;
 end if;
 insert into pos_internal.manual_payment_settlements(sale_id,method,reference,evidence,status,fee,deposited,settled_on,note,updated_by,revision)
 values(p_sale,p_method,nullif(btrim(p_reference),''),nullif(btrim(p_evidence),''),p_status,p_fee,p_deposited,p_settled_on,nullif(btrim(p_note),''),u,p_revision+1)
 on conflict(sale_id,method) do update set reference=excluded.reference,evidence=excluded.evidence,status=excluded.status,fee=excluded.fee,
 deposited=excluded.deposited,settled_on=excluded.settled_on,note=excluded.note,updated_by=u,updated_at=now(),revision=excluded.revision
 returning * into r;
 insert into pos_internal.manual_payment_settlement_events(sale_id,method,revision,actor,snapshot) values(p_sale,p_method,r.revision,u,to_jsonb(r)||jsonb_build_object('amount',part.amount));
 return to_jsonb(r);
end $function$
;
