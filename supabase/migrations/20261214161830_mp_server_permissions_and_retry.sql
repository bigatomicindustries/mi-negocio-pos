-- Merchant credentials are accessed only by server-side tasks or scoped definer RPCs.
revoke all on table public.mercadopago_connections from public, anon, authenticated;
grant select,insert,update,delete on public.mercadopago_connections to service_role;
alter table public.pos_payment_requests
 add column reconcile_failures integer not null default 0,
 add column reconcile_after timestamptz not null default now();
create index checkout_reconcile_due on public.pos_payment_requests(reconcile_after)
 where status in ('pending','processing','rejected','paid_unrecorded');
