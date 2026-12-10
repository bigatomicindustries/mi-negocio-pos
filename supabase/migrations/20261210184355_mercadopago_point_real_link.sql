alter table public.mercadopago_connections add column if not exists live_mode boolean;
alter table public.mercadopago_connections add constraint mp_connection_business_merchant_unique unique (business_id, mercadopago_user_id);
create table public.mercadopago_point_assignments (
  branch_id uuid primary key,
  business_id uuid not null,
  mercadopago_user_id text not null,
  terminal_id text not null unique check (length(terminal_id) between 5 and 160 and terminal_id !~* '__SBX'),
  store_id text,
  pos_id text,
  updated_at timestamptz not null default now(),
  foreign key (branch_id, business_id) references public.branches(id,business_id) on delete cascade,
  foreign key (business_id, mercadopago_user_id) references public.mercadopago_connections(business_id,mercadopago_user_id) on delete cascade
);
alter table public.mercadopago_point_assignments enable row level security;
revoke all on table public.mercadopago_point_assignments from public, anon, authenticated;
grant select,insert,update,delete on table public.mercadopago_point_assignments to service_role;
create or replace function public.clear_point_assignments_on_account_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.mercadopago_user_id is distinct from old.mercadopago_user_id then
    delete from public.mercadopago_point_assignments where business_id=old.business_id;
  end if;
  return new;
end; $$;
revoke all on function public.clear_point_assignments_on_account_change() from public,anon,authenticated;
create trigger clear_point_assignments_on_account_change before update of mercadopago_user_id
on public.mercadopago_connections for each row execute function public.clear_point_assignments_on_account_change();
notify pgrst, 'reload schema';