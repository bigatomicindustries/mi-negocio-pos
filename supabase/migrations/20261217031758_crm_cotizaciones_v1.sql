-- Cotizaciones comerciales: snapshots inmutables, folios por negocio, IVA incluido.
create table public.crm_cotizaciones (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 oportunidad_id uuid not null references public.crm_negocio_oportunidades(id) on delete cascade,
 folio bigint not null check(folio>0),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 fecha_emision date not null,
 vigencia date not null check(vigencia>=fecha_emision),
 estado text not null default 'borrador' check(estado in ('borrador','enviada','aceptada','rechazada','cancelada')),
 descuento_pct numeric(5,2) not null default 0 check(descuento_pct between 0 and 100),
 condiciones text not null default '' check(char_length(condiciones)<=4000),
 logo text not null default '' check(char_length(logo)<=180000 and (logo='' or logo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')),
 emisor text not null,
 cliente text not null,
 empresa_cliente text not null default '',
 direccion_cliente text not null default '',
 titulo text not null,
 partidas jsonb not null check(jsonb_typeof(partidas)='array' and jsonb_array_length(partidas) between 1 and 100),
 subtotal numeric(16,2) not null check(subtotal>=0),
 descuento numeric(16,2) not null check(descuento>=0),
 iva numeric(16,2) not null check(iva>=0),
 total numeric(16,2) not null check(total>=0 and total=subtotal+iva-descuento),
 estado_at timestamptz not null default now(),
 estado_by uuid not null,
 unique(business_id,folio)
);
create index crm_cotizaciones_oportunidad_idx on public.crm_cotizaciones(business_id,oportunidad_id,folio desc);
alter table public.crm_cotizaciones enable row level security;
revoke all on public.crm_cotizaciones from public,anon,authenticated;
grant select, insert(id,business_id,oportunidad_id,vigencia,descuento_pct,condiciones,logo),update(estado) on public.crm_cotizaciones to authenticated;
grant all on public.crm_cotizaciones to service_role;
create policy crm_cotizaciones_read on public.crm_cotizaciones for select to authenticated using (
 exists(select 1 from public.crm_negocio_oportunidades o where o.id=oportunidad_id and o.business_id=crm_cotizaciones.business_id)
);
create policy crm_cotizaciones_create on public.crm_cotizaciones for insert to authenticated with check (
 created_by=(select auth.uid()) and exists(select 1 from public.crm_negocio_oportunidades o where o.id=oportunidad_id and o.business_id=crm_cotizaciones.business_id and to_jsonb(o)->>'archivado_at' is null)
);
create policy crm_cotizaciones_status on public.crm_cotizaciones for update to authenticated using (
 exists(select 1 from public.crm_negocio_oportunidades o where o.id=oportunidad_id and o.business_id=crm_cotizaciones.business_id and to_jsonb(o)->>'archivado_at' is null)
) with check (
 exists(select 1 from public.crm_negocio_oportunidades o where o.id=oportunidad_id and o.business_id=crm_cotizaciones.business_id and to_jsonb(o)->>'archivado_at' is null)
);
create function pos_private.crm_cotizacion_prepare() returns trigger language plpgsql security invoker set search_path='' as $$
declare
 opp public.crm_negocio_oportunidades%rowtype;
 contact public.crm_contactos%rowtype;
 item jsonb; rate numeric; qty numeric; unit_price numeric; gross numeric; discounted numeric; net numeric; tax numeric; before_net numeric;
 net_sum numeric:=0; tax_sum numeric:=0; discount_sum numeric:=0; result jsonb:='[]'::jsonb;
 business_zone text; today date; trial_end timestamptz;
begin
 if auth.uid() is null then raise exception 'Sesión requerida'; end if;
 select public.my_trial_end() into trial_end;
 if trial_end is not null and trial_end<=now() then raise exception 'La prueba terminó'; end if;
 select * into opp from public.crm_negocio_oportunidades o where o.id=new.oportunidad_id and o.business_id=new.business_id and to_jsonb(o)->>'archivado_at' is null;
 if not found then raise exception 'Oportunidad no disponible'; end if;
 select coalesce(b.timezone,'America/Mexico_City'),b.name into business_zone,new.emisor from public.businesses b where b.id=new.business_id and b.active;
 if not found then raise exception 'Negocio no disponible'; end if;
 today:=(now() at time zone business_zone)::date;
 if TG_OP='UPDATE' then
  if new.estado=old.estado then return old; end if;
  if not ((old.estado='borrador' and new.estado in ('enviada','cancelada')) or (old.estado='enviada' and new.estado in ('aceptada','rechazada','cancelada'))) then raise exception 'Transición de estado no permitida'; end if;
  if new.estado in ('enviada','aceptada') and old.vigencia<today then raise exception 'La cotización está vencida'; end if;
  -- Sólo se concede UPDATE(estado); restaurar los demás campos de la versión original.
  old.estado:=new.estado; old.estado_at:=now(); old.estado_by:=auth.uid(); old.updated_at:=now(); return old;
 end if;
 if new.vigencia is null or new.vigencia<today or new.vigencia>today+730 then raise exception 'Vigencia fuera del rango permitido'; end if;
 if new.descuento_pct is null or new.descuento_pct<0 or new.descuento_pct>100 then raise exception 'Descuento inválido'; end if;
 select * into contact from public.crm_contactos c where c.id=opp.contacto_id and c.business_id=new.business_id and c.ambito='negocio' and c.archivado_at is null;
 if not found then raise exception 'Contacto no disponible'; end if;
 new.cliente:=coalesce(nullif(trim(concat_ws(' ',contact.nombre,contact.apellido)),''),nullif(contact.empresa,''),'Sin nombre');
 new.empresa_cliente:=coalesce(contact.empresa,''); new.direccion_cliente:=coalesce(contact.direccion,''); new.titulo:=opp.titulo;
 if jsonb_typeof(opp.partidas) is distinct from 'array' or jsonb_array_length(opp.partidas) not between 1 and 100 then raise exception 'Guarda entre 1 y 100 partidas en la oportunidad'; end if;
 for item in select value from jsonb_array_elements(opp.partidas) loop
  qty:=(item->>'cantidad')::numeric; unit_price:=(item->>'precio')::numeric;
  if qty is null or qty<=0 or qty>1000000 or qty<>round(qty,3) or unit_price is null or unit_price<0 or unit_price>10000000 or unit_price<>round(unit_price,2) or nullif(trim(item->>'nombre'),'') is null then raise exception 'Partida inválida'; end if;
  -- Precio de oportunidad incluye IVA. Si se eliminó el producto no inferir el impuesto.
  select coalesce((to_jsonb(c)->>'iva_tasa')::numeric,16) into rate from public.crm_catalogo c where c.id=(item->>'id')::uuid and c.business_id=new.business_id and c.eliminado_at is null;
  if not found or rate not in (0,8,16) then raise exception 'Producto sin IVA verificable; actualiza las partidas de la oportunidad'; end if;
  gross:=round(qty*unit_price,2); discounted:=round(gross*(1-new.descuento_pct/100),2);
  net:=round(discounted*100/(100+rate),2); tax:=discounted-net;
  before_net:=round(gross*100/(100+rate),2);
  net_sum:=net_sum+net; tax_sum:=tax_sum+tax; discount_sum:=discount_sum+before_net-net;
  result:=result||jsonb_build_array(jsonb_build_object('nombre',left(item->>'nombre',240),'cantidad',qty,'precio',unit_price,'iva_tasa',rate,'subtotal',net,'iva',tax,'descuento',before_net-net,'total',discounted));
 end loop;
 -- Folio por negocio; el bloqueo se libera al terminar la transacción.
 perform pg_advisory_xact_lock(hashtextextended('crm_cotizaciones:'||new.business_id::text,0));
 select coalesce(max(q.folio),0)+1 into new.folio from public.crm_cotizaciones q where q.business_id=new.business_id;
 new.created_by:=auth.uid(); new.estado_by:=auth.uid(); new.estado:='borrador'; new.created_at:=now(); new.updated_at:=now(); new.estado_at:=now(); new.fecha_emision:=today;
 new.partidas:=result; new.subtotal:=net_sum+discount_sum; new.descuento:=discount_sum; new.iva:=tax_sum; new.total:=net_sum+tax_sum;
 return new;
end $$;
revoke all on function pos_private.crm_cotizacion_prepare() from public,anon,authenticated;
create trigger crm_cotizacion_prepare before insert or update on public.crm_cotizaciones for each row execute function pos_private.crm_cotizacion_prepare();
