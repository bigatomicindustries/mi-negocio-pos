-- Resource capacity is based on the subscribed plan's max_users (also max active devices).
-- Downgrades preserve history; administrators first reduce active resource usage.
create or replace function pos_private.assert_plan_fit(tenant uuid, target_plan uuid) returns void
language plpgsql security definer set search_path='' as $$
declare p public.plans%rowtype;
begin
  select * into p from public.plans where id=target_plan and active;
  if not found then raise sqlstate 'PT409' using message='El plan solicitado no está disponible.'; end if;
  if (select count(*) from public.profiles where business_id=tenant and active)>p.max_users then
    raise sqlstate 'PT409' using message='Desactiva los usuarios excedentes antes de cambiar de plan.';
  end if;
  if (select count(*) from public.products where business_id=tenant)>p.max_products then
    raise sqlstate 'PT409' using message='Tu catálogo supera el límite de productos del nuevo plan.';
  end if;
  if (select count(*) from public.branches where business_id=tenant and active)>p.max_branches then
    raise sqlstate 'PT409' using message='Reduce las sucursales activas antes de cambiar de plan.';
  end if;
  if (select count(*) from public.pos_devices where business_id=tenant and status='active')>p.max_users then
    raise sqlstate 'PT409' using message='Desvincula los dispositivos excedentes antes de cambiar de plan.';
  end if;
  if p.slug not in ('business','business-v1') and exists(select 1 from public.inventory_transfers where business_id=tenant and status='in_transit') then
    raise sqlstate 'PT409' using message='Recibe o cancela las transferencias pendientes antes de cambiar de plan.';
  end if;
  if p.slug not in ('business','business-v1') and exists(select 1 from public.branches where business_id=tenant and active and not is_main) then
    raise sqlstate 'PT409' using message='Conserva activa únicamente la sucursal principal antes de cambiar de plan.';
  end if;
  if p.slug not in ('business','business-v1') and exists(
    select 1 from public.pos_devices d join public.branches b on b.id=d.branch_id
    where d.business_id=tenant and d.status='active' and not b.is_main
  ) then
    raise sqlstate 'PT409' using message='Desvincula los dispositivos de las sucursales adicionales antes de cambiar de plan.';
  end if;
end $$;
revoke all on function pos_private.assert_plan_fit(uuid,uuid) from public,anon,authenticated;
-- billing_begin runs as service_role and needs access to this private helper.
grant usage on schema pos_private to service_role;
grant execute on function pos_private.assert_plan_fit(uuid,uuid) to service_role;

create or replace function pos_private.guard_profile_plan_capacity() returns trigger
language plpgsql security definer set search_path='' as $$
declare cap integer;
begin
  if new.business_id is null or not new.active then return new; end if;
  if tg_op='UPDATE' and old.active and old.business_id is not distinct from new.business_id then return new; end if;
  perform 1 from public.businesses where id=new.business_id for no key update;
  select p.max_users into cap from public.subscriptions s join public.plans p on p.id=s.plan_id where s.business_id=new.business_id;
  if cap is null then
    if not exists(select 1 from public.profiles where business_id=new.business_id and active and id<>new.id) then return new; end if;
    raise sqlstate 'PT403' using message='No hay un plan disponible para activar usuarios.';
  end if;
  if (select count(*) from public.profiles where business_id=new.business_id and active and id<>new.id)>=cap then
    raise sqlstate 'PT409' using message='Has alcanzado el límite de usuarios activos de tu plan.';
  end if;
  return new;
end $$;
revoke all on function pos_private.guard_profile_plan_capacity() from public,anon,authenticated;
create trigger pos_profile_plan_capacity before insert or update of active,business_id on public.profiles
for each row execute function pos_private.guard_profile_plan_capacity();

create or replace function pos_private.guard_device_plan_capacity() returns trigger
language plpgsql security definer set search_path='' as $$
declare cap integer; tier text;
begin
  if new.status <> 'active' then return new; end if;
  if tg_op='UPDATE' and old.status='active' and old.business_id=new.business_id and old.branch_id=new.branch_id then return new; end if;
  perform 1 from public.businesses where id=new.business_id for no key update;
  select p.max_users,p.slug into cap,tier from public.subscriptions s join public.plans p on p.id=s.plan_id where s.business_id=new.business_id;
  if cap is null then raise sqlstate 'PT403' using message='No hay un plan disponible para vincular dispositivos.'; end if;
  if tier not in ('business','business-v1') and not exists(select 1 from public.branches where id=new.branch_id and business_id=new.business_id and active and is_main) then
    raise sqlstate 'PT403' using message='Tu plan permite dispositivos únicamente en la sucursal principal.';
  end if;
  if (select count(*) from public.pos_devices where business_id=new.business_id and status='active' and id<>new.id)>=cap then
    raise sqlstate 'PT409' using message='Has alcanzado el límite de dispositivos activos de tu plan.';
  end if;
  return new;
end $$;
revoke all on function pos_private.guard_device_plan_capacity() from public,anon,authenticated;
create trigger pos_device_plan_capacity before insert or update of status,business_id,branch_id on public.pos_devices
for each row execute function pos_private.guard_device_plan_capacity();

create or replace function pos_private.guard_subscription_downgrade() returns trigger
language plpgsql security definer set search_path='' as $$
declare prev public.plans%rowtype; next_plan public.plans%rowtype;
begin
  if old.plan_id is not distinct from new.plan_id then return new; end if;
  select * into prev from public.plans where id=old.plan_id;
  select * into next_plan from public.plans where id=new.plan_id;
  if next_plan.max_users<prev.max_users or next_plan.max_products<prev.max_products or next_plan.max_branches<prev.max_branches then
    perform pos_private.assert_plan_fit(new.business_id,new.plan_id);
  end if;
  return new;
end $$;
revoke all on function pos_private.guard_subscription_downgrade() from public,anon,authenticated;
create trigger pos_subscription_downgrade before update of plan_id on public.subscriptions
for each row execute function pos_private.guard_subscription_downgrade();

create or replace function public.get_my_device_usage() returns bigint
language sql stable security definer set search_path='' as $$
  select count(*) from public.pos_devices
  where business_id=public.current_business_id() and status='active' and public.has_role(array['admin']);
$$;
revoke all on function public.get_my_device_usage() from public,anon;
grant execute on function public.get_my_device_usage() to authenticated;

create or replace function public.revoke_pos_device(p_device_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare tenant uuid;
begin
  tenant:=public.current_business_id();
  if tenant is null or not public.has_role(array['admin']) then
    raise sqlstate 'PT403' using message='Solo un administrador puede desvincular dispositivos.';
  end if;
  perform 1 from public.businesses where id=tenant for no key update;
  update public.pos_devices set status='revoked', revoked_at=now(), offline_authorized_until=null
    where id=p_device_id and business_id=tenant and status='active';
  if not found then raise sqlstate 'PT409' using message='El dispositivo no está activo o no pertenece a tu negocio.'; end if;
end $$;
revoke all on function public.revoke_pos_device(uuid) from public,anon;
grant execute on function public.revoke_pos_device(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.get_my_subscription()
 RETURNS TABLE(plan_name text, plan_slug text, status text, max_users integer, max_products integer, max_branches integer, current_users bigint, current_products bigint, current_branches bigint, starts_at timestamp with time zone, trial_ends_at timestamp with time zone, current_period_ends_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_business_id uuid;
begin
  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception 'No hay un negocio activo disponible';
  end if;

  return query
  select
    p.name,
    p.slug,
    s.status,

    p.max_users,
    p.max_products,
    p.max_branches,

    (
      select count(*)
      from public.profiles pr
      where pr.business_id = v_business_id and pr.active
    ),

    (
      select count(*)
      from public.products prd
      where prd.business_id = v_business_id
    ),

    (
      select count(*)
      from public.branches br
      where br.business_id = v_business_id
        and br.active = true
    ),

    s.starts_at,
    s.trial_ends_at,
    s.current_period_ends_at

  from public.subscriptions s
  join public.plans p
    on p.id = s.plan_id

  where s.business_id = v_business_id

  limit 1;
end;
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_inventory_transfers()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.business_id = public.current_business_id()
      and p.active = true
      and p.role = 'admin'
      and exists (select 1 from public.subscriptions s join public.plans pl on pl.id=s.plan_id where s.business_id=p.business_id and pl.slug in ('business','business-v1'))
  );
$function$;

CREATE OR REPLACE FUNCTION public.change_my_trial_plan(p_tier text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 tenant uuid;
 s public.subscriptions%rowtype;
 p public.plans%rowtype;
begin
 if auth.uid() is null or p_tier is null or p_tier not in ('basic','pro','business') then
   raise sqlstate 'PT403' using message='Selección no autorizada';
 end if;
 select pr.business_id into tenant from public.profiles pr join public.businesses b on b.id=pr.business_id
 where pr.id=auth.uid() and pr.active and pr.role='admin' and b.active;
 if tenant is null then raise sqlstate 'PT403' using message='Administrador de negocio requerido'; end if;
 perform 1 from public.businesses where id=tenant and active for no key update;
 if not found then raise sqlstate 'PT403' using message='Negocio no disponible'; end if;
 select * into s from public.subscriptions where business_id=tenant for update;
 if not found or s.status <> 'trialing' or s.mercadopago_subscription_id is not null
    or coalesce(pos_private.trial_end(tenant)<=clock_timestamp(),true) then
   raise sqlstate 'PT409' using message='La prueba gratuita ya no está disponible';
 end if;
 select * into strict p from public.plans where slug=p_tier||'-v1' and active;
 if s.plan_id=p.id then return; end if;
 perform pos_private.assert_plan_fit(tenant,p.id);
 update public.subscriptions set plan_id=p.id,updated_at=now() where id=s.id;
end $function$;
revoke all on function public.change_my_trial_plan(text) from public,anon;
grant execute on function public.change_my_trial_plan(text) to authenticated;

CREATE OR REPLACE FUNCTION public.billing_begin(p_actor uuid, p_business uuid, p_price uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  s public.subscriptions%rowtype;
  c public.billing_contracts%rowtype;
begin
  if not exists (select from public.profiles p join public.businesses b on b.id=p.business_id
                 where p.id=p_actor and p.business_id=p_business and p.active and p.role='admin' and b.active) then
    raise sqlstate 'PT403' using message='Administrador de negocio requerido';
  end if;
  -- A business may reach checkout before it has any subscription row.
  perform 1 from public.businesses where id=p_business for no key update;
  select * into s from public.subscriptions where business_id=p_business for update;
  if s.status <> 'cancelled' and (s.mercadopago_subscription_id is not null
    or (s.status <> 'trialing' and not exists (select from public.plans where id=s.plan_id and slug='free'))) then
    raise sqlstate 'PT409' using message='Ya tienes un contrato vigente';
  end if;
  if exists (select from public.subscription_checkouts where business_id=p_business
             and mercadopago_status='pending' and expires_at>now()) then
    raise sqlstate 'PT409' using message='Hay una contratación anterior pendiente';
  end if;
  select * into c from public.billing_contracts where business_id=p_business and status not in ('cancelled','failed');
  if found then
    if c.price_id<>p_price or c.requested_by<>p_actor or c.status not in ('creating','pending') then
      raise sqlstate 'PT409' using message='Ya hay otra contratación en curso';
    end if;
    return jsonb_build_object('id',c.id,'provider_id',c.provider_id,'create_remote',false);
  end if;
  perform pos_private.assert_plan_fit(p_business,(select plan_id from public.billing_prices where id=p_price));
  insert into public.billing_contracts (business_id,requested_by,price_id)
    values (p_business,p_actor,p_price) returning * into c;
  return jsonb_build_object('id',c.id,'create_remote',true);
end $function$;

