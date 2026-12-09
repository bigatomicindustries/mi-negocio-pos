-- Deletion is explicit, scoped, atomic and available only to platform administrators.
create schema if not exists platform_admin_private;
revoke all on schema platform_admin_private from public, anon, authenticated;
grant usage on schema platform_admin_private to authenticated;
create table if not exists platform_admin_private.business_deletions (
  business_id uuid primary key,
  actor_id uuid not null,
  deleted_at timestamptz not null default now()
);
alter table platform_admin_private.business_deletions enable row level security;
revoke all on platform_admin_private.business_deletions from public, anon, authenticated;

create or replace function platform_admin_private.delete_business(target_business_id uuid, confirmation_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  business_name text;
  fk record;
  remaining record;
  has_rows boolean;
begin
  if actor is null or not public.is_platform_admin() then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  perform pg_catalog.set_config('lock_timeout','5s',true);
  select b.name into business_name from public.businesses b where b.id=target_business_id for update;
  if not found then raise exception 'Negocio no encontrado'; end if;
  if confirmation_name is distinct from business_name then raise exception 'El nombre de confirmación no coincide'; end if;
  if exists(select 1 from public.profiles p join public.platform_admins a on a.user_id=p.id where p.business_id=target_business_id) then
    raise exception 'No puedes eliminar un negocio asociado a un administrador de plataforma';
  end if;
  -- Billing and external payment obligations must be resolved separately.
  if exists(select 1 from public.billing_contracts b where b.business_id=target_business_id)
    or exists(select 1 from public.subscriptions s where s.business_id=target_business_id and s.mercadopago_subscription_id is not null)
    or exists(select 1 from public.subscription_checkouts s where s.business_id=target_business_id and (s.mercadopago_subscription_id is not null or s.expires_at > now())) then
    raise exception 'El negocio tiene registros de facturación o suscripción externa. Resuélvelos antes de eliminarlo.';
  end if;
  -- Storage files cannot be safely removed by deleting their SQL metadata.
  lock table storage.objects in share mode;
  if exists(select 1 from storage.objects o where split_part(o.name,'/',1)=target_business_id::text) then
    raise exception 'El negocio tiene archivos almacenados. Elimínalos desde Storage antes de continuar.';
  end if;
  -- Refuse inconsistent cross-tenant foreign keys rather than cascade into another business.
  for fk in
    select nc.nspname as cs, cc.relname as ct, np.nspname as ps, cp.relname as pt,
           string_agg(format('c.%I=p.%I',ac.attname,ap.attname),' and ' order by k.ord) as condition
    from pg_catalog.pg_constraint f
    join pg_catalog.pg_class cc on cc.oid=f.conrelid
    join pg_catalog.pg_namespace nc on nc.oid=cc.relnamespace
    join pg_catalog.pg_class cp on cp.oid=f.confrelid
    join pg_catalog.pg_namespace np on np.oid=cp.relnamespace
    cross join lateral unnest(f.conkey,f.confkey) with ordinality k(ca,pa,ord)
    join pg_catalog.pg_attribute ac on ac.attrelid=cc.oid and ac.attnum=k.ca
    join pg_catalog.pg_attribute ap on ap.attrelid=cp.oid and ap.attnum=k.pa
    where f.contype='f' and nc.nspname='public' and np.nspname='public'
      and exists(select 1 from pg_catalog.pg_attribute where attrelid=cc.oid and attname='business_id' and not attisdropped)
      and exists(select 1 from pg_catalog.pg_attribute where attrelid=cp.oid and attname='business_id' and not attisdropped)
    group by nc.nspname,cc.relname,np.nspname,cp.relname,f.oid
  loop
    execute format('select exists(select 1 from %I.%I c join %I.%I p on %s where (c.business_id=$1 or p.business_id=$1) and c.business_id is distinct from p.business_id)',fk.cs,fk.ct,fk.ps,fk.pt,fk.condition) into has_rows using target_business_id;
    if has_rows then raise exception 'Se detectaron referencias entre negocios; no se eliminó ningún dato'; end if;
  end loop;
  if exists(select 1 from public.sale_return_items i join public.sale_returns r on r.id=i.return_id join public.sale_items s on s.id=i.sale_item_id where (r.business_id=target_business_id or s.business_id=target_business_id) and r.business_id<>s.business_id)
     or exists(select 1 from public.inventory_transfer_items i join public.inventory_transfers t on t.id=i.transfer_id join public.products p on p.id=i.product_id where (t.business_id=target_business_id or p.business_id=target_business_id) and t.business_id<>p.business_id)
     or exists(select 1 from public.pos_device_pairing_resolutions r join public.pos_device_pairing_challenges c on c.id=r.pairing_challenge_id join public.pos_device_pairing_tokens t on t.id=c.pairing_token_id join public.pos_devices d on d.id=r.device_id where (t.business_id=target_business_id or d.business_id=target_business_id) and t.business_id<>d.business_id) then
    raise exception 'Se detectaron referencias entre negocios; no se eliminó ningún dato';
  end if;
  -- Removing this tenant's trial entry first allows deletion even after trial expiry.
  delete from pos_private.business_trials where business_id=target_business_id;
  delete from pos_internal.web_sale_operations where business_id=target_business_id;
  delete from public.pos_mobile_inventory_reconciliations where business_id=target_business_id;
  delete from public.pos_mobile_cash_session_links where business_id=target_business_id;
  delete from public.pos_mobile_product_links where business_id=target_business_id;
  delete from public.device_catalog_prices where business_id=target_business_id;
  delete from public.device_catalog_syncs where business_id=target_business_id;
  delete from public.offline_sale_conflicts where business_id=target_business_id;
  delete from public.cash_movements where business_id=target_business_id;
  delete from public.purchase_return_items where business_id=target_business_id;
  delete from public.purchase_returns where business_id=target_business_id;
  delete from public.purchase_items where business_id=target_business_id;
  delete from public.purchases where business_id=target_business_id;
  delete from public.sale_return_items i using public.sale_returns r where i.return_id=r.id and r.business_id=target_business_id;
  delete from public.sale_returns where business_id=target_business_id;
  delete from public.sale_items where business_id=target_business_id;
  delete from public.sales where business_id=target_business_id;
  delete from public.cash_sessions where business_id=target_business_id;
  delete from public.inventory_movements where business_id=target_business_id;
  delete from public.inventory_transfer_items i using public.inventory_transfers t where i.transfer_id=t.id and t.business_id=target_business_id;
  delete from public.inventory_transfers where business_id=target_business_id;
  delete from public.branch_inventory where business_id=target_business_id;
  delete from public.pos_promotions where business_id=target_business_id;
  delete from public.product_price_versions where business_id=target_business_id;
  delete from public.products where business_id=target_business_id;
  delete from public.pos_mobile_sync_operations where business_id=target_business_id;
  delete from public.pos_device_pairing_resolutions r using public.pos_device_pairing_challenges c,public.pos_device_pairing_tokens t where r.pairing_challenge_id=c.id and c.pairing_token_id=t.id and t.business_id=target_business_id;
  delete from public.pos_device_pairing_challenges c using public.pos_device_pairing_tokens t where c.pairing_token_id=t.id and t.business_id=target_business_id;
  delete from public.pos_device_pairing_tokens where business_id=target_business_id;
  delete from public.pos_devices where business_id=target_business_id;
  delete from public.crm_negocio_actividades where business_id=target_business_id;
  delete from public.crm_negocio_tareas t using public.crm_negocio_oportunidades o where t.oportunidad_id=o.id and o.business_id=target_business_id;
  delete from public.crm_negocio_oportunidades where business_id=target_business_id;
  delete from public.crm_contactos where business_id=target_business_id;
  delete from public.crm_catalogo where business_id=target_business_id;
  delete from public.crm_acceso_negocios where business_id=target_business_id;
  delete from public.suppliers where business_id=target_business_id;
  delete from public.business_payment_settings where business_id=target_business_id;
  delete from public.mercadopago_connections where business_id=target_business_id;
  delete from public.subscription_checkouts where business_id=target_business_id;
  delete from public.subscriptions where business_id=target_business_id;
  delete from public.profile_branches where business_id=target_business_id;
  delete from public.branches where business_id=target_business_id;
  delete from public.profiles where business_id=target_business_id;
  -- Auth identities and personal budgets are deliberately not deleted.
  -- Detect schema additions with tenant rows instead of silently leaving them behind.
  for remaining in select n.nspname as schema_name,c.relname as table_name from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attname='business_id' and not a.attisdropped
    where n.nspname in ('public','pos_internal','pos_private') and c.relkind in ('r','p') and a.atttypid='uuid'::regtype
  loop
    execute format('select exists(select 1 from %I.%I where business_id=$1)',remaining.schema_name,remaining.table_name) into has_rows using target_business_id;
    if has_rows then raise exception 'Quedan datos relacionados; se canceló la eliminación'; end if;
  end loop;
  delete from public.businesses where id=target_business_id;
  insert into platform_admin_private.business_deletions(business_id,actor_id) values(target_business_id,actor);
  return target_business_id;
end $$;
revoke all on function platform_admin_private.delete_business(uuid,text) from public, anon, authenticated;
grant execute on function platform_admin_private.delete_business(uuid,text) to authenticated;
create or replace function public.delete_platform_business(target_business_id uuid, confirmation_name text)
returns uuid language sql security invoker set search_path = '' as $$
  select platform_admin_private.delete_business(target_business_id,confirmation_name);
$$;
revoke all on function public.delete_platform_business(uuid,text) from public, anon, authenticated;
grant execute on function public.delete_platform_business(uuid,text) to authenticated;
notify pgrst,'reload schema';
