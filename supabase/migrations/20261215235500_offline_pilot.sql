-- No implicit enrollment. Revoking eligibility never strands an existing lease.
create table pos_internal.offline_pilots(
 business_id uuid not null references public.businesses(id),
 branch_id uuid not null references public.branches(id),
 valid_until timestamptz not null,
 primary key(business_id,branch_id)
);
alter table pos_internal.offline_pilots enable row level security;
revoke all on pos_internal.offline_pilots from public,anon,authenticated;

create function public.offline_pilot_enabled(p_branch uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
   select 1 from pos_internal.offline_pilots a
   join public.branches b on (b.business_id,b.id)=(a.business_id,a.branch_id)
   join public.profiles p on p.business_id=a.business_id
   cross join pos_internal.offline_policy g
   where a.branch_id=p_branch and a.valid_until>now() and g.allow_open and g.allow_v2
     and b.active and p.active and p.id=auth.uid() and p.role='admin'
     and public.has_branch_access(p_branch) is true
     and public.has_operational_subscription() is true
 );
$$;
revoke all on function public.offline_pilot_enabled(uuid) from public,anon;
grant execute on function public.offline_pilot_enabled(uuid) to authenticated;

create function pos_internal.require_offline_pilot() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.opening_request is not null and
    (new.actor is distinct from auth.uid() or public.offline_pilot_enabled(new.branch_id) is not true)
 then raise exception 'Sucursal no autorizada para el piloto offline'; end if;
 return new;
end $$;
revoke all on function pos_internal.require_offline_pilot() from public,anon,authenticated;
-- v2 sets opening_request within the same transaction as the initial reservation.
create trigger offline_pilot before insert or update of opening_request on pos_internal.offline_sessions
 for each row execute function pos_internal.require_offline_pilot();
