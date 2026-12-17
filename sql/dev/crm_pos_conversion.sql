-- CRM -> POS: a conversion is a durable reference to the existing POS draft/checkout UUID.
create table pos_internal.crm_pos_conversions (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete restrict,
 opportunity_id uuid not null references public.crm_negocio_oportunidades(id) on delete restrict,
 contact_id uuid not null references public.crm_contactos(id) on delete restrict,
 branch_id uuid not null references public.branches(id) on delete restrict,
 cashier_id uuid not null references public.profiles(id) on delete restrict,
 operation_id uuid not null unique,
 title text not null,
 items jsonb not null,
 crm_total numeric not null,
 created_at timestamptz not null default now(),
 superseded_at timestamptz
);
alter table pos_internal.crm_pos_conversions enable row level security;
revoke all on pos_internal.crm_pos_conversions from public,anon,authenticated,service_role;
create unique index crm_pos_one_current on pos_internal.crm_pos_conversions(opportunity_id) where superseded_at is null;
create index crm_pos_contact on pos_internal.crm_pos_conversions(business_id,contact_id,created_at desc);
create function pos_internal.crm_pos_access() returns uuid language plpgsql stable security invoker set search_path='' as $$
declare b uuid:=public.current_business_id();
begin
 if auth.uid() is null or b is null or not exists(select 1 from public.profiles p join public.businesses n on n.id=p.business_id join public.crm_acceso_negocios a on a.business_id=p.business_id where p.id=auth.uid() and p.business_id=b and p.active and n.active and a.habilitado) then
  raise exception 'Sin acceso al CRM' using errcode='42501';
 end if;
 return b;
end $$;
create function pos_internal.crm_pos_summary(x pos_internal.crm_pos_conversions) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',x.id,'opportunity_id',x.opportunity_id,'title',x.title,'operation_id',x.operation_id,'branch_id',x.branch_id,'branch_name',b.name,'own',x.cashier_id=auth.uid(),'created_at',x.created_at,'crm_total',x.crm_total,
 'status',case when s.id is not null then 'sold' when x.superseded_at is not null then 'discarded' when pr.id is not null then 'payment_pending' when j.client_operation_id is not null then 'processing' when d.state='discarded' then 'discarded' when d.state='draft' then 'draft' else 'review' end,
 'payment_status',pr.status,'sale_id',s.id,'sale_number',s.number,'sale_total',s.total,'payment_method',s.payment_method,'sale_date',s.created_at)
 from public.branches b
 left join pos_internal.sale_draft_ids d on d.business_id=x.business_id and d.id=x.operation_id
 left join pos_internal.web_sale_recovery j on j.business_id=x.business_id and j.client_operation_id=x.operation_id
 left join public.pos_payment_requests pr on pr.business_id=x.business_id and pr.operation_id=x.operation_id
 left join lateral (select s.* from public.sales s where s.business_id=x.business_id and (s.client_operation_id=x.operation_id or s.id=pr.sale_id) order by s.created_at desc limit 1) s on true
 where b.id=x.branch_id
$$;
create function public.crm_pos_history(p_opportunity uuid default null,p_contact uuid default null,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.crm_pos_access(); r jsonb;
begin
 if (p_opportunity is null)=(p_contact is null) or p_offset<0 then raise exception 'Filtro inválido'; end if;
 select coalesce(jsonb_agg(x.summary order by x.created_at desc,x.id desc),'[]'::jsonb) into r
 from (select pos_internal.crm_pos_summary(c) as summary,c.created_at,c.id from pos_internal.crm_pos_conversions c where c.business_id=b and (c.opportunity_id=p_opportunity or c.contact_id=p_contact) order by c.created_at desc,c.id desc offset p_offset limit 21) x;
 return r;
end $$;
create function public.crm_pos_prepare(p_opportunity uuid,p_branch uuid,p_mapping jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.crm_pos_access(); u uuid:=auth.uid(); o public.crm_negocio_oportunidades%rowtype;
 prior pos_internal.crm_pos_conversions; saved pos_internal.crm_pos_conversions; l jsonb; prod record; mapped uuid; qty numeric;
 cart jsonb:='[]'::jsonb; expected jsonb:='[]'::jsonb; draft jsonb; book jsonb; remote jsonb; op uuid:=gen_random_uuid(); scope text;
begin
 if pos_internal.draft_scope(p_branch) is distinct from b or (public.my_trial_end() is not null and public.my_trial_end()<=now()) then raise exception 'No puedes operar en esta sucursal'; end if;
 perform pg_advisory_xact_lock(hashtextextended('crm-pos:'||p_opportunity::text,0));
 select * into o from public.crm_negocio_oportunidades where id=p_opportunity and business_id=b for update;
 if not found or o.etapa<>'ganado' or to_jsonb(o)->>'archivado_at' is not null then raise exception 'Guarda primero una oportunidad ganada y activa'; end if;
 select * into prior from pos_internal.crm_pos_conversions where opportunity_id=o.id and superseded_at is null;
 if found then
  -- Only an explicitly discarded draft without any durable checkout may be replaced.
  perform pos_internal.draft_book_lock(b,prior.cashier_id,prior.branch_id);
  if not exists(select 1 from pos_internal.sale_draft_ids where business_id=b and id=prior.operation_id and state='discarded')
   or exists(select 1 from pos_internal.web_sale_recovery where business_id=b and client_operation_id=prior.operation_id)
   or exists(select 1 from pos_internal.web_sale_operations where business_id=b and client_operation_id=prior.operation_id)
   or exists(select 1 from public.pos_payment_requests where business_id=b and operation_id=prior.operation_id)
   or exists(select 1 from public.pos_point_orders where business_id=b and operation_id=prior.operation_id)
   or exists(select 1 from public.sales where business_id=b and client_operation_id=prior.operation_id)
  then return pos_internal.crm_pos_summary(prior); end if;
  update pos_internal.crm_pos_conversions set superseded_at=now() where id=prior.id;
 end if;
 if jsonb_typeof(o.partidas) is distinct from 'array' or jsonb_array_length(o.partidas) not between 1 and 100 or jsonb_typeof(p_mapping) is distinct from 'object' then raise exception 'Partidas o equivalencias inválidas'; end if;
 for l in select value from jsonb_array_elements(o.partidas) loop
  mapped:=(p_mapping->>(l->>'id'))::uuid; qty:=(l->>'cantidad')::numeric;
  if mapped is null or qty is null or qty<=0 or qty>1000000 or qty<>round(qty,3) then raise exception 'Selecciona un producto POS válido para cada partida'; end if;
  select p.id,p.name,p.barcode,p.sale_unit,coalesce(i.sale_price_override,p.sale_price) as sale_price,i.stock,i.minimum_stock into prod
  from public.products p join public.branch_inventory i on i.product_id=p.id and i.business_id=p.business_id
  where p.id=mapped and p.business_id=b and i.branch_id=p_branch and to_jsonb(p)->>'archived_at' is null;
  if not found then raise exception 'Producto POS no disponible en la sucursal'; end if;
  if prod.sale_unit='piece' and qty<>trunc(qty) then raise exception 'Un producto por pieza requiere cantidad entera'; end if;
  if prod.stock<qty then raise exception 'Existencia insuficiente: %',prod.name; end if;
  if exists(select 1 from jsonb_array_elements(cart) i where i->>'id'=mapped::text) then raise exception 'Cada partida debe vincularse a un producto POS distinto'; end if;
  cart:=cart||jsonb_build_array(jsonb_build_object('id',prod.id,'name',prod.name,'barcode',prod.barcode,'sale_unit',prod.sale_unit,'sale_price',prod.sale_price,'stock',prod.stock,'minimum_stock',prod.minimum_stock,'quantity',qty));
  expected:=expected||jsonb_build_array(jsonb_build_object('crm_id',l->>'id','crm_name',l->>'nombre','product_id',mapped,'quantity',qty));
 end loop;
 perform pos_internal.draft_book_lock(b,u,p_branch);
 scope:=b::text||':'||u::text||':'||p_branch::text;
 remote:=public.get_sale_draft_book(p_branch,scope);book:=remote->'book';
 draft:=jsonb_build_object('id',op,'updatedAt',floor(extract(epoch from clock_timestamp())*1000),'cart',cart,'manualKind','percent','manualValue','');
 -- Preserve an existing active cart; never replace it.
 if book->'active'='null'::jsonb then book:=jsonb_set(book,'{active}',draft);
 else book:=jsonb_set(book,'{waiting}',(book->'waiting')||jsonb_build_array(draft)); end if;
 perform public.save_sale_draft_book(p_branch,(remote->>'revision')::bigint,book,false,scope);
 insert into pos_internal.crm_pos_conversions(business_id,opportunity_id,contact_id,branch_id,cashier_id,operation_id,title,items,crm_total)
 values(b,o.id,o.contacto_id,p_branch,u,op,o.titulo,expected,o.valor_estimado) returning * into saved;
 return pos_internal.crm_pos_summary(saved);
end $$;
-- Check the original mapped quantities at durable checkout handoff, before any charge.
create function pos_internal.crm_pos_guard_items() returns trigger language plpgsql security definer set search_path='' as $$
declare x pos_internal.crm_pos_conversions; op uuid; items jsonb; seller uuid;
begin
 if tg_table_name='web_sale_recovery' then op:=new.client_operation_id;items:=new.args->'p_items';seller:=new.user_id;
 else op:=new.operation_id;items:=new.input->'items';seller:=new.seller_id; end if;
 select * into x from pos_internal.crm_pos_conversions where operation_id=op;
 if not found then return new; end if;
 if x.superseded_at is not null or x.business_id<>new.business_id or x.branch_id<>new.branch_id or x.cashier_id<>seller
  or not exists(select 1 from public.crm_negocio_oportunidades o where o.id=x.opportunity_id and o.business_id=x.business_id and o.etapa='ganado' and to_jsonb(o)->>'archivado_at' is null)
  or (select jsonb_object_agg(i->>'product_id',(i->>'quantity')::numeric) from jsonb_array_elements(x.items) i)
    is distinct from (select jsonb_object_agg(i->>'product_id',(i->>'quantity')::numeric) from jsonb_array_elements(items) i)
  or jsonb_array_length(items) is distinct from jsonb_array_length(x.items)
 then raise exception 'La conversión CRM cambió: conserva los productos y cantidades originales, o descarta el borrador antes del cobro'; end if;
 return new;
end $$;
create trigger crm_pos_guard_sale before insert on pos_internal.web_sale_recovery for each row execute function pos_internal.crm_pos_guard_items();
create trigger crm_pos_guard_link before insert on public.pos_payment_requests for each row execute function pos_internal.crm_pos_guard_items();
-- A final sale with the linked UUID must have the original quantities and tenant/branch.
-- Deferred because the POS writes the sale header before the lines and operation UUID.
create function pos_internal.crm_pos_guard_final() returns trigger language plpgsql security definer set search_path='' as $$
declare s public.sales; x pos_internal.crm_pos_conversions; actual jsonb;
begin
 select * into s from public.sales where id=new.id;
 if not found or s.client_operation_id is null then return new; end if;
 select * into x from pos_internal.crm_pos_conversions where operation_id=s.client_operation_id;
 if not found then return new; end if;
 select jsonb_object_agg(product_id::text,quantity) into actual from (select product_id,sum(quantity) quantity from public.sale_items where sale_id=s.id group by product_id) i;
 if x.superseded_at is not null or x.business_id<>s.business_id or x.branch_id<>s.branch_id
  or actual is distinct from (select jsonb_object_agg(i->>'product_id',(i->>'quantity')::numeric) from jsonb_array_elements(x.items) i)
 then raise exception 'Venta incompatible con la conversión CRM'; end if;
 return new;
end $$;
create constraint trigger crm_pos_guard_final after insert on public.sales deferrable initially deferred for each row execute function pos_internal.crm_pos_guard_final();
revoke all on function pos_internal.crm_pos_access(),pos_internal.crm_pos_summary(pos_internal.crm_pos_conversions),pos_internal.crm_pos_guard_items(),pos_internal.crm_pos_guard_final() from public,anon,authenticated,service_role;
revoke all on function public.crm_pos_history(uuid,uuid,integer),public.crm_pos_prepare(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.crm_pos_history(uuid,uuid,integer),public.crm_pos_prepare(uuid,uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
