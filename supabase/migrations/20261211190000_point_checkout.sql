create table public.pos_point_orders (
  operation_id uuid primary key,
  business_id uuid not null,
  branch_id uuid not null,
  cashier_id uuid not null,
  cash_session_id uuid not null,
  merchant_id text not null,
  terminal_id text not null,
  amount numeric not null check(amount > 0 and round(amount,2)=amount),
  order_id text unique,
  payment_id text unique,
  outcome text check(outcome in ('paid','unpaid')),
  created_at timestamptz not null default now()
);
create unique index point_one_pending_per_terminal on public.pos_point_orders(terminal_id) where outcome is null;
alter table public.pos_point_orders enable row level security;
revoke all on public.pos_point_orders from public, anon, authenticated;
grant select,update on public.pos_point_orders to service_role;

-- Freeze the provider, terminal, amount and till in the same transaction as the cart.
create function pos_internal.prepare_point_order() returns trigger
language plpgsql security definer set search_path='' as $$
declare assignment public.mercadopago_point_assignments%rowtype; quote jsonb; till uuid; amount numeric;
begin
  if public.has_operational_subscription() is not true then raise exception 'Suscripción inactiva'; end if;
  select * into strict assignment from public.mercadopago_point_assignments
    where branch_id=new.branch_id and business_id=new.business_id;
  if assignment.terminal_id is distinct from (new.args->>'p_terminal_id') then raise exception 'Actualiza la terminal asignada.'; end if;
  select id into till from public.cash_sessions where branch_id=new.branch_id and business_id=new.business_id and status='open' order by opened_at desc limit 1;
  if till is null then raise exception 'Abre la caja antes de enviar el cobro.'; end if;
  quote:=public.quote_pos_sale(new.args->'p_items',new.branch_id,new.args->>'p_manual_kind',(new.args->>'p_manual_value')::numeric);
  amount:=(quote->>'total')::numeric;
  if amount is distinct from (new.args->>'p_expected_total')::numeric or amount is distinct from (new.args->>'p_paid_amount')::numeric or new.args->>'p_payment_method'<>'card' then
    raise exception 'Actualiza el total antes de enviar el cobro.';
  end if;
  insert into public.pos_point_orders(operation_id,business_id,branch_id,cashier_id,cash_session_id,merchant_id,terminal_id,amount)
    values(new.client_operation_id,new.business_id,new.branch_id,new.user_id,till,assignment.mercadopago_user_id,assignment.terminal_id,amount);
  return new;
end $$;
create trigger prepare_point_order after insert on pos_internal.web_sale_recovery
for each row when (new.args->>'p_point'='true') execute function pos_internal.prepare_point_order();

-- Cover the receipt RPC and supervisor recovery as well as ordinary checkout.
create function pos_internal.guard_point_sale() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.pos_point_orders%rowtype;
begin
  select * into p from public.pos_point_orders where operation_id=new.client_operation_id and business_id=new.business_id;
  if found and (p.outcome is distinct from 'paid' or new.total is distinct from p.amount or new.branch_id is distinct from p.branch_id
    or new.cash_session_id is distinct from p.cash_session_id or new.user_id is distinct from p.cashier_id or new.payment_method is distinct from 'card') then
    raise exception 'Cobro Point pendiente de conciliación';
  end if;
  return new;
end $$;
create trigger guard_point_sale before insert or update of client_operation_id on public.sales
for each row when (new.client_operation_id is not null) execute function pos_internal.guard_point_sale();

create function pos_internal.guard_point_recovery() returns trigger
language plpgsql security definer set search_path='' as $$
declare outcome text;
begin
  select p.outcome into outcome from public.pos_point_orders p where p.operation_id=new.client_operation_id;
  if (new.status='committed' and outcome is distinct from 'paid') or (new.status='rejected' and outcome is distinct from 'unpaid') then
    raise exception 'Revisa el cobro Point pendiente antes de conciliar.';
  end if;
  return new;
end $$;
create trigger guard_point_recovery before update of status on pos_internal.web_sale_recovery
for each row when (new.args->>'p_point'='true') execute function pos_internal.guard_point_recovery();

create function public.finish_point_sale(p_operation uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p public.pos_point_orders%rowtype;
begin
  select * into strict p from public.pos_point_orders where operation_id=p_operation;
  if p.outcome='unpaid' then
    update pos_internal.web_sale_recovery set status='rejected',message='Mercado Pago no acreditó el cobro.',updated_at=now()
      where business_id=p.business_id and client_operation_id=p_operation and status='pending';
    return jsonb_build_object('status','rejected','message','Mercado Pago no acreditó el cobro.');
  end if;
  if p.outcome is distinct from 'paid' then raise exception 'Pago pendiente'; end if;
  perform set_config('request.jwt.claim.sub',p.cashier_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',p.cashier_id,'role','authenticated')::text,true);
  return public.confirm_recoverable_web_sale(p.branch_id,p_operation);
end $$;
revoke all on function public.finish_point_sale(uuid) from public,anon,authenticated;
grant execute on function public.finish_point_sale(uuid) to service_role;
notify pgrst,'reload schema';

create function public.checkout_point_terminal(p_branch_id uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id);
begin
  return (select a.terminal_id from public.mercadopago_point_assignments a
    join public.mercadopago_connections c using(business_id,mercadopago_user_id)
    where a.branch_id=p_branch_id and a.business_id=b and c.live_mode and (c.expires_at is null or c.expires_at>now()));
end $$;
revoke all on function public.checkout_point_terminal(uuid) from public,anon;
grant execute on function public.checkout_point_terminal(uuid) to authenticated;
