-- A dispatch claim is durable before contacting Point. A timed-out POST must never
-- be resent by a browser poll, webhook, supervisor or scheduled reconciliation.
alter table public.pos_point_orders
 add column dispatch_at timestamptz,
 add column reconciled_at timestamptz,
 add column review_reason text,
 add column check_count integer not null default 0,
 add column next_check_at timestamptz not null default now(),
 add column refund_seen_at timestamptz;
update public.pos_point_orders p set dispatch_at=p.created_at,
 reconciled_at=case when p.outcome='unpaid' or exists(
   select 1 from public.sales s where s.business_id=p.business_id and s.client_operation_id=p.operation_id
 ) then now() end,
 review_reason=case when order_id is null and outcome is null then 'unknown_dispatch' end;
create index point_reconcile_due on public.pos_point_orders(next_check_at)
 where reconciled_at is null and review_reason is null and dispatch_at is not null;

create function public.claim_point_dispatch(p_operation uuid, p_business uuid, p_branch uuid,
 p_cashier uuid, p_merchant text, p_terminal text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.pos_point_orders%rowtype;
begin
 select * into r from public.pos_point_orders where operation_id=p_operation and business_id=p_business
   and branch_id=p_branch and cashier_id=p_cashier and merchant_id=p_merchant and terminal_id=p_terminal
   and terminal_id !~* '__SBX' and dispatch_at is null and order_id is null and outcome is null
   and created_at>now()-interval '2 minutes' for update;
 if not found then return null; end if;
 if not exists(select from public.cash_sessions c where c.id=r.cash_session_id and c.status='open'
   and c.branch_id=r.branch_id and c.business_id=r.business_id for share)
 or not exists(select from public.mercadopago_point_assignments a join public.mercadopago_connections c
   using(business_id,mercadopago_user_id) where a.business_id=p_business and a.branch_id=p_branch
   and a.terminal_id=p_terminal and a.mercadopago_user_id=p_merchant and c.live_mode for share)
 then raise exception 'Point context changed'; end if;
 update public.pos_point_orders set dispatch_at=now(),next_check_at=now()+interval '1 minute'
   where operation_id=p_operation returning * into r;
 return to_jsonb(r);
end $$;
revoke all on function public.claim_point_dispatch(uuid,uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.claim_point_dispatch(uuid,uuid,uuid,uuid,text,text) to service_role;

create function pos_internal.protect_point_identity() returns trigger language plpgsql set search_path='' as $$
begin
 if (old.order_id is not null and new.order_id is distinct from old.order_id)
 or (old.payment_id is not null and new.payment_id is distinct from old.payment_id)
 or (old.dispatch_at is not null and new.dispatch_at is distinct from old.dispatch_at)
 or (old.outcome is not null and new.outcome is distinct from old.outcome)
 or (old.refund_seen_at is not null and new.refund_seen_at is distinct from old.refund_seen_at)
 or row(old.operation_id,old.business_id,old.branch_id,old.cashier_id,old.cash_session_id,old.merchant_id,old.terminal_id,old.amount)
 is distinct from row(new.operation_id,new.business_id,new.branch_id,new.cashier_id,new.cash_session_id,new.merchant_id,new.terminal_id,new.amount)
 then raise exception 'Point reference cannot change'; end if;
 return new;
end $$;
create trigger protect_point_identity before update on public.pos_point_orders
 for each row execute function pos_internal.protect_point_identity();

-- An order on a lost connection must be resolved before changing seller.
create function pos_internal.preserve_payment_owner() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.mercadopago_user_id=old.mercadopago_user_id then return new; end if;
 if exists(select from public.pos_point_orders p where p.business_id=old.business_id and p.reconciled_at is null)
 or exists(select from public.pos_payment_requests r where r.business_id=old.business_id
   and r.status in ('creating','pending','processing','paid_unrecorded','review'))
 then raise exception 'Hay cobros pendientes de conciliación'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger preserve_payment_owner before update of mercadopago_user_id or delete on public.mercadopago_connections
 for each row execute function pos_internal.preserve_payment_owner();

-- A verified refund blocks late completion of the original sale. Stock requires
-- an explicit return of merchandise and is never changed by the financial event.
create function pos_internal.point_refund_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.pos_point_orders p where p.operation_id=new.client_operation_id
   and p.business_id=new.business_id and p.refund_seen_at is not null for update)
 then raise exception 'Reembolso Point en revisión'; end if;
 return new;
end $$;
create trigger point_refund_guard before insert on public.sales for each row
 when (new.client_operation_id is not null) execute function pos_internal.point_refund_guard();
