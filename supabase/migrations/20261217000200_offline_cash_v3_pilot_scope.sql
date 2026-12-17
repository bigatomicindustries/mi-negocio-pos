-- Scope the new cash protocols independently of the existing v2 pilot.
create table pos_internal.offline_cash_v3_pilots(
 business_id uuid not null references public.businesses(id),
 branch_id uuid not null references public.branches(id),
 valid_until timestamptz not null,
 primary key(business_id,branch_id)
);
alter table pos_internal.offline_cash_v3_pilots enable row level security;
revoke all on pos_internal.offline_cash_v3_pilots from public,anon,authenticated,service_role;
create function pos_internal.require_offline_cash_v3_pilot() returns trigger
language plpgsql security definer set search_path='' as $scope$
begin
 if not exists(
   select 1 from pos_internal.offline_sessions s
   join pos_internal.offline_cash_v3_pilots p on (p.business_id,p.branch_id)=(s.business_id,s.branch_id)
   where s.id=new.session_id and p.valid_until>clock_timestamp()
 ) then raise exception 'Sucursal no autorizada para caja v3' using errcode='55000'; end if;
 return new;
end $scope$;
revoke all on function pos_internal.require_offline_cash_v3_pilot() from public,anon,authenticated,service_role;
create trigger offline_cash_v3_pilot before insert on pos_internal.offline_cash_delegations
 for each row execute function pos_internal.require_offline_cash_v3_pilot();
