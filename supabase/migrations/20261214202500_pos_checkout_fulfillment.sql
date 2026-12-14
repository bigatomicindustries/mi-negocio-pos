-- POS-003: explicit resolution of credited Checkout payments without a sale.
-- Never reserve or artificially modify stock and never issue a bank refund here.
alter table public.pos_payment_requests
 add column fulfillment_issue text check(fulfillment_issue in ('stock','cash_session','registration')),
 add column refund_requested_at timestamptz,
 add column refund_requested_by uuid references public.profiles(id) on delete set null,
 add column refund_confirmed_at timestamptz,
 add constraint checkout_refund_hold_no_sale check(refund_requested_at is null or sale_id is null);
grant select(fulfillment_issue,refund_requested_at,refund_confirmed_at) on public.pos_payment_requests to authenticated;
create index checkout_unfulfilled_due on public.pos_payment_requests(reconcile_after)
 where sale_id is null and paid_id is not null and status in ('paid_unrecorded','review','disputed');

-- Preserve the existing atomic registration and idempotency contract.
do $migration$
declare d text;
begin
 d:=pg_get_functiondef('public.record_checkout_payment(uuid,text,text,timestamptz,numeric,text,text,timestamptz)'::regprocedure);
 if strpos(d,'if r.status=''review'' then return; end if;')=0 or
    strpos(d,'exception when others then null; -- Payment stays durable and can be retried.')=0 or
    strpos(d,'set sale_id=sale,status=''approved''')=0
 then raise exception 'Unexpected checkout registration implementation'; end if;
 d:=replace(d,'if r.status=''review'' then return; end if;',$hold$
 if r.refund_requested_at is not null or r.refund_confirmed_at is not null then return; end if;
 if r.status='review' then return; end if;
$hold$);
 d:=replace(d,'set sale_id=sale,status=''approved''','set sale_id=sale,status=''approved'',fulfillment_issue=null');
 d:=replace(d,'exception when others then null; -- Payment stays durable and can be retried.',$issue$
 exception when others then
   update public.pos_payment_requests set fulfillment_issue=case
     when exists (
       select 1 from jsonb_array_elements(r.snapshot->'lines') l
       left join public.branch_inventory i on i.business_id=r.business_id and i.branch_id=r.branch_id
         and i.product_id=(l->>'product_id')::uuid
       where coalesce(i.stock,0)<(l->>'quantity')::numeric
     ) then 'stock'
     when not exists(select 1 from public.cash_sessions c where c.business_id=r.business_id and c.branch_id=r.branch_id and c.status='open')
       then 'cash_session'
     else 'registration' end
   where id=r.id;
$issue$);
 execute d;
end $migration$;

-- Scope operator diagnostics to the same authorized business and branch.
create function public.get_checkout_fulfillment(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.pos_payment_requests; items jsonb;
begin
 if auth.uid() is null or public.is_active_user() is not true or
    public.has_role(array['admin','manager','cashier']) is not true then raise exception 'Sin acceso' using errcode='42501'; end if;
 select * into r from public.pos_payment_requests where id=p_request and business_id=public.current_business_id();
 if not found or public.has_branch_access(r.branch_id) is not true then raise exception 'Solicitud no disponible' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object(
   'name',r.snapshot->'products'->(l->>'product_id')->>'name',
   'unit',r.snapshot->'products'->(l->>'product_id')->>'unit',
   'required',(l->>'quantity')::numeric,'available',coalesce(i.stock,0),
   'shortage',greatest((l->>'quantity')::numeric-coalesce(i.stock,0),0)
 ) order by l->>'product_id'),'[]'::jsonb) into items
 from jsonb_array_elements(r.snapshot->'lines') l
 left join public.branch_inventory i on i.business_id=r.business_id and i.branch_id=r.branch_id and i.product_id=(l->>'product_id')::uuid;
 return jsonb_build_object('status',r.status,'sale_id',r.sale_id,'paid',r.paid_id is not null,
   'issue',r.fulfillment_issue,'refund_requested_at',r.refund_requested_at,'refund_confirmed_at',r.refund_confirmed_at,
   'items',items,'cash_open',exists(select 1 from public.cash_sessions c where c.business_id=r.business_id and c.branch_id=r.branch_id and c.status='open'),
   'can_request_refund',public.has_role(array['admin','manager']) and r.paid_id is not null and r.sale_id is null
     and r.status in ('paid_unrecorded','review') and r.refund_confirmed_at is null and r.refund_requested_at is null);
end $$;
revoke all on function public.get_checkout_fulfillment(uuid) from public,anon,authenticated;
grant execute on function public.get_checkout_fulfillment(uuid) to authenticated;

-- The request is an irreversible local hold, not a money movement. Serialize it
-- against webhooks/retries before the operator performs the external refund.
create function public.hold_checkout_for_refund(p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.pos_payment_requests;
begin
 if auth.uid() is null or public.is_active_user() is not true or
    public.has_role(array['admin','manager']) is not true then raise exception 'Sin permiso para resolver el cobro' using errcode='42501'; end if;
 select * into r from public.pos_payment_requests where id=p_request and business_id=public.current_business_id() for update;
 if not found or public.has_branch_access(r.branch_id) is not true then raise exception 'Solicitud no disponible' using errcode='42501'; end if;
 if r.sale_id is not null or r.paid_id is null or r.refund_confirmed_at is not null or r.status not in ('paid_unrecorded','review')
 then raise exception 'El cobro ya cambió; consulta su estado'; end if;
 if r.refund_requested_at is null then
   update public.pos_payment_requests set refund_requested_at=now(),refund_requested_by=auth.uid(),reconcile_after=now()
   where id=r.id returning * into r;
 end if;
 return jsonb_build_object('refund_requested_at',r.refund_requested_at);
end $$;
revoke all on function public.hold_checkout_for_refund(uuid) from public,anon,authenticated;
grant execute on function public.hold_checkout_for_refund(uuid) to authenticated;

-- Pending payments can be refunded before a sale ever exists. Verify exact
-- payment identity and version before resolving; never create a sale after a hold.
create or replace function public.record_checkout_payment_reconciled(p_request uuid,p_id text,p_state text,
 p_updated timestamptz,p_amount numeric,p_currency text,p_collector text,p_paid timestamptz,
 p_refunded numeric,p_detail text) returns void
language plpgsql set search_path='' as $$
declare r public.pos_payment_requests; a public.pos_payment_attempts; v_adjustment numeric; legacy_state text;
begin
 select * into strict r from public.pos_payment_requests where id=p_request for update;
 if r.collector_id<>p_collector or r.amount<>p_amount or r.currency<>p_currency
   or p_updated is null or p_refunded is null or p_refunded<0 or p_refunded>r.amount
   or p_refunded<>round(p_refunded,2) then raise exception 'Pago no coincide'; end if;
 select * into a from public.pos_payment_attempts where payment_id=p_id;
 if found and (a.request_id<>r.id or a.provider_updated_at>p_updated) then return; end if;
 legacy_state:=case when p_state='approved' and p_refunded>0 then 'partial_refund' else p_state end;
 perform public.record_checkout_payment(p_request,p_id,legacy_state,p_updated,p_amount,p_currency,p_collector,p_paid);
 select * into strict r from public.pos_payment_requests where id=p_request;
 if r.sale_id is null then
   -- A payment with a confirmed refund may have arrived before the approved webhook.
   -- Bind the paid identity only with explicit provider evidence of the prior payment.
   if r.paid_id is null and p_paid is not null and p_state in ('refunded','charged_back','in_mediation','approved')
      and (p_refunded>0 or p_state in ('refunded','charged_back','in_mediation')) then
     update public.pos_payment_requests set paid_id=p_id,paid_at=p_paid where id=r.id returning * into r;
   end if;
   if r.paid_id is distinct from p_id then return; end if;
   if p_state='refunded' and p_refunded=r.amount then
     update public.pos_payment_requests set status='refunded',refund_confirmed_at=coalesce(refund_confirmed_at,now()),
       fulfillment_issue=null where id=r.id;
   elsif p_state in ('charged_back','in_mediation') or p_refunded>0 then
     update public.pos_payment_requests set status=case when p_state in ('charged_back','in_mediation') then 'disputed' else 'review' end
       where id=r.id and refund_confirmed_at is null;
   end if;
   return;
 end if;
 if r.paid_id is distinct from p_id then return; end if;
 -- An open dispute is not evidence of a settled debit. Covered/reimbursed
 -- chargebacks restore the amount retained by the seller, not stock.
 v_adjustment:=case
   when p_state='charged_back' and p_detail='settled' then r.amount
   when p_state='charged_back' and p_detail='reimbursed' then p_refunded
   when p_state='refunded' and coalesce(p_detail,'') not in ('bpp_refunded','bpp_covered') then r.amount
   when p_state='approved' and coalesce(p_detail,'') not in ('partially_bpp_covered') then p_refunded
   when p_state='refunded' and p_detail in ('bpp_refunded','bpp_covered') then 0
   else null end;
 if v_adjustment is not null then
   perform pos_internal.record_mp_financial(r.sale_id,'checkout',p_id,p_state||':'||coalesce(p_detail,''),p_updated,v_adjustment);
   update public.pos_payment_requests set status=case
     when p_state='charged_back' and p_detail='settled' then 'disputed'
     when v_adjustment=r.amount then 'refunded' when v_adjustment>0 then 'review' else 'approved' end
   where id=r.id;
 end if;
end $$;

notify pgrst,'reload schema';
