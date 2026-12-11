-- Durable recovery for non-sale web operations. No historical rows are changed.
create table pos_internal.web_operation_recovery (
 business_id uuid not null, operation_id uuid not null, user_id uuid not null,
 branch_id uuid not null, kind text not null check(kind in ('transfer','sale_return','purchase','supplier_return')),
 scope text not null, args jsonb not null, status text not null default 'pending' check(status in ('pending','committed','rejected')),
 response jsonb, message text, created_at timestamptz not null default now(), acknowledged_at timestamptz,
 primary key(business_id,operation_id), check(acknowledged_at is null or status<>'pending')
);
alter table pos_internal.web_operation_recovery enable row level security;
revoke all on pos_internal.web_operation_recovery from public,anon,authenticated;
create unique index web_operation_recovery_one_open on pos_internal.web_operation_recovery(business_id,user_id,scope) where acknowledged_at is null;

create function pos_internal.web_operation_scope(p_kind text,p_branch_id uuid,p_subject uuid) returns text
language plpgsql stable set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); role_name text;
begin
 select role into role_name from public.profiles where id=auth.uid() and business_id=b;
 if role_name not in ('admin','manager') or (p_kind='transfer' and role_name<>'admin') then
  raise exception using errcode='42501',message='No tienes permisos para esta operación';
 end if;
 case p_kind
 when 'transfer' then return 'transfer:'||p_branch_id::text;
 when 'sale_return' then
  if not exists(select 1 from public.sales where id=p_subject and business_id=b and branch_id=p_branch_id) then
   raise exception using errcode='42501',message='Venta no disponible';
  end if;
  return 'sale_return:'||p_subject::text;
 when 'purchase' then return 'purchase';
 when 'supplier_return' then return 'purchase';
 else raise exception using errcode='22023',message='Tipo de operación inválido';
 end case;
end $$;
revoke all on function pos_internal.web_operation_scope(text,uuid,uuid) from public,anon,authenticated;

create function public.get_pending_pos_operation(p_kind text,p_branch_id uuid,p_subject uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); s text:=pos_internal.web_operation_scope(p_kind,p_branch_id,p_subject); r pos_internal.web_operation_recovery%rowtype;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and user_id=auth.uid() and scope=s and acknowledged_at is null;
 if not found then return null; end if;
 perform pos_internal.recovery_scope(r.branch_id);
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $$;

create function public.prepare_pos_operation(p_kind text,p_branch_id uuid,p_subject uuid,p_operation_id uuid,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); s text:=pos_internal.web_operation_scope(p_kind,p_branch_id,p_subject); u uuid:=auth.uid(); r pos_internal.web_operation_recovery%rowtype;
begin
 if p_operation_id is null or jsonb_typeof(p_args) is distinct from 'object' or pg_column_size(p_args)>500000 or jsonb_typeof(p_args->'p_items') is distinct from 'array' then
  raise exception using errcode='22023',message='Solicitud inválida';
 end if;
 if jsonb_array_length(p_args->'p_items')=0 then raise exception using errcode='22023',message='No hay partidas'; end if;
 if (p_kind='transfer' and ((p_args->>'p_transfer_id')::uuid is distinct from p_operation_id or (p_args->>'p_source_branch_id')::uuid is distinct from p_branch_id))
 or (p_kind='sale_return' and ((p_args->>'p_request_id')::uuid is distinct from p_operation_id or (p_args->>'p_sale_id')::uuid is distinct from p_subject))
 or (p_kind in ('purchase','supplier_return') and ((p_args->>'p_client_operation_id')::uuid is distinct from p_operation_id or (p_args->>'p_branch_id')::uuid is distinct from p_branch_id))
 then raise exception using errcode='22023',message='Identificador o sucursal inválidos'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pos-operation:'||b::text||':'||u::text||':'||s,0));
 select * into r from pos_internal.web_operation_recovery where business_id=b and operation_id=p_operation_id;
 if found then
  if r.user_id<>u or r.branch_id<>p_branch_id or r.kind<>p_kind or r.scope<>s or r.args<>p_args then raise exception using errcode='23505',message='Operación con otros datos'; end if;
  return to_jsonb(r)-'business_id'-'user_id'-'scope';
 end if;
 if exists(select 1 from pos_internal.web_operation_recovery where business_id=b and user_id=u and scope=s and acknowledged_at is null) then
  raise exception using errcode='23505',message='Existe una operación por conciliar';
 end if;
 insert into pos_internal.web_operation_recovery(business_id,operation_id,user_id,branch_id,kind,scope,args) values(b,p_operation_id,u,p_branch_id,p_kind,s,p_args) returning * into r;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $$;

create function public.confirm_pos_operation(p_branch_id uuid,p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); r pos_internal.web_operation_recovery%rowtype; a jsonb; result jsonb; msg text;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and branch_id=p_branch_id and operation_id=p_operation_id and user_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='Operación no disponible'; end if;
 a:=r.args;
 perform pos_internal.web_operation_scope(r.kind,r.branch_id,case when r.kind='sale_return' then (a->>'p_sale_id')::uuid else null end);
 if r.status='pending' then
  begin
   case r.kind
   when 'transfer' then result:=jsonb_build_object('id',public.send_inventory_transfer(p_operation_id,p_branch_id,(a->>'p_destination_branch_id')::uuid,a->'p_items',a->>'p_note'));
   when 'sale_return' then result:=public.create_sale_return((a->>'p_sale_id')::uuid,a->'p_items',p_operation_id,a->>'p_reason');
   when 'purchase' then result:=public.register_purchase(a->>'p_number',(a->>'p_supplier_id')::uuid,a->>'p_notes',a->'p_items',(a->>'p_cash_session_id')::uuid,p_branch_id,p_operation_id);
   when 'supplier_return' then result:=public.register_purchase_return(a->>'p_number',(a->>'p_purchase_id')::uuid,a->>'p_notes',a->'p_items',(a->>'p_cash_session_id')::uuid,p_branch_id,p_operation_id);
   end case;
   if result is null then raise exception 'Respuesta vacía de operación'; end if;
   if r.kind in ('purchase','supplier_return') and result->>'status'='rejected' then
    update pos_internal.web_operation_recovery set status='rejected',response=result,message=result->>'message' where business_id=b and operation_id=p_operation_id returning * into r;
   else
    update pos_internal.web_operation_recovery set status='committed',response=result where business_id=b and operation_id=p_operation_id returning * into r;
   end if;
  exception when raise_exception or invalid_parameter_value or check_violation or invalid_text_representation or numeric_value_out_of_range then
   get stacked diagnostics msg=MESSAGE_TEXT;
   update pos_internal.web_operation_recovery set status='rejected',message=msg where business_id=b and operation_id=p_operation_id returning * into r;
  end;
 end if;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $$;

create function public.ack_pos_operation(p_branch_id uuid,p_operation_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); r pos_internal.web_operation_recovery%rowtype;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and branch_id=p_branch_id and operation_id=p_operation_id and user_id=auth.uid() for update;
 if not found or r.status='pending' then raise exception using errcode='42501',message='Operación no conciliable'; end if;
 perform pos_internal.web_operation_scope(r.kind,r.branch_id,case when r.kind='sale_return' then (r.args->>'p_sale_id')::uuid else null end);
 update pos_internal.web_operation_recovery set acknowledged_at=coalesce(acknowledged_at,now()) where business_id=b and operation_id=p_operation_id;
 return true;
end $$;
revoke all on function public.get_pending_pos_operation(text,uuid,uuid),public.prepare_pos_operation(text,uuid,uuid,uuid,jsonb),public.confirm_pos_operation(uuid,uuid),public.ack_pos_operation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_pending_pos_operation(text,uuid,uuid),public.prepare_pos_operation(text,uuid,uuid,uuid,jsonb),public.confirm_pos_operation(uuid,uuid),public.ack_pos_operation(uuid,uuid) to authenticated;

-- Keep the legacy list for checkout's own-operation lookup; a separate page API
-- exposes only metadata and does not alter its contract.
create function public.list_recoverable_web_sales_page(p_branch_id uuid,p_offset integer default 0,p_limit integer default 25,p_search text default null,p_status text default null,p_from timestamptz default null,p_to timestamptz default null,p_cashier text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); u uuid:=auth.uid(); supervisor boolean; rows jsonb; total bigint; pending_total bigint;
begin
 select role in ('admin','manager') into supervisor from public.profiles where id=u and business_id=b;
 if p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 or (p_status is not null and p_status not in ('pending','committed','rejected')) then raise exception using errcode='22023',message='Filtros inválidos'; end if;
 select count(*) into pending_total from pos_internal.web_sale_recovery r where r.business_id=b and r.branch_id=p_branch_id and r.acknowledged_at is null and (r.user_id=u or supervisor);
 with filtered as (
  select r.*,p.full_name from pos_internal.web_sale_recovery r left join public.profiles p on p.id=r.user_id and p.business_id=b
  where r.business_id=b and r.branch_id=p_branch_id and r.acknowledged_at is null and (r.user_id=u or supervisor)
  and (p_status is null or r.status=p_status)
  and (p_from is null or r.created_at>=p_from) and (p_to is null or r.created_at<p_to)
  and (coalesce(p_search,'')='' or strpos(lower(coalesce(r.response->>'number','')),lower(p_search))>0 or strpos(r.client_operation_id::text,lower(p_search))>0)
  and (coalesce(p_cashier,'')='' or strpos(lower(coalesce(p.full_name,'')),lower(p_cashier))>0 or strpos(r.user_id::text,lower(p_cashier))>0)
 ), page as (select * from filtered order by created_at desc,client_operation_id desc offset p_offset limit p_limit)
 select (select count(*) from filtered),coalesce((select jsonb_agg(jsonb_build_object('operation_id',client_operation_id,'user_id',user_id,'cashier',full_name,'status',status,'created_at',created_at,'total',args->'p_expected_total','payment_method',args->>'p_payment_method','sale_number',response->>'number','message',message,'own',user_id=u,'args',null) order by created_at desc,client_operation_id desc) from page),'[]'::jsonb) into total,rows;
 return jsonb_build_object('rows',rows,'total',total,'pending_total',pending_total);
end $$;
revoke all on function public.list_recoverable_web_sales_page(uuid,integer,integer,text,text,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.list_recoverable_web_sales_page(uuid,integer,integer,text,text,timestamptz,timestamptz,text) to authenticated;

-- Common sale implementation; only private, supervisor-checked calls may attribute another actor.
CREATE FUNCTION pos_internal.create_pos_sale_attributed(p_items jsonb, p_paid_amount numeric, p_payment_method text, p_branch_id uuid, p_expected_total numeric, p_manual_kind text, p_manual_value numeric, p_attributed_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$

declare
  v_quote jsonb;
  v_line jsonb;
  v_sale_item_id uuid;
  v_sale_id uuid;
  v_cash_session_id uuid;
  v_business_id uuid;

  v_item jsonb;
  v_product public.products%rowtype;

  v_quantity numeric;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_change_due numeric := 0;
  v_paid_amount numeric := 0;
  v_number text;

  v_stock_before numeric;
  v_stock_after numeric;

begin

  -- =========================
  -- SEGURIDAD
  -- =========================

  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.is_active_user() then
    raise exception 'Usuario inactivo o sin autorización';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception
      'No se pudo determinar el negocio del usuario';
  end if;


  if not exists(select 1 from public.profiles where id=p_attributed_actor and business_id=v_business_id and role in ('admin','manager','cashier')) then raise exception 'Cajero original no disponible'; end if;

  -- =========================
  -- SUSCRIPCIÓN
  -- =========================

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar ventas';
  end if;


  -- =========================
  -- VALIDAR SUCURSAL
  -- =========================

  if p_branch_id is null then
    raise exception 'La sucursal es obligatoria';
  end if;

  if not public.has_branch_access(p_branch_id) then
    raise exception
      'No tienes acceso a esta sucursal';
  end if;

  if not exists (
    select 1
    from public.branches br
    where br.id = p_branch_id
      and br.business_id = v_business_id
      and br.active = true
  ) then
    raise exception
      'La sucursal no existe, está inactiva o no pertenece a tu negocio';
  end if;


  -- =========================
  -- VALIDAR CARRITO
  -- =========================

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'El carrito está vacío';
  end if;


  -- =========================
  -- VALIDAR MÉTODO DE PAGO
  -- =========================

  if p_payment_method not in ('cash', 'card', 'transfer') then
    raise exception 'Método de pago no válido';
  end if;


  -- =========================
  -- BUSCAR CAJA DE SUCURSAL
  -- =========================

  select cs.id
  into v_cash_session_id
  from public.cash_sessions cs
  where cs.status = 'open'
    and cs.business_id = v_business_id
    and cs.branch_id = p_branch_id
  order by cs.opened_at desc
  limit 1;

  if v_cash_session_id is null then
    raise exception
      'No hay una caja abierta para esta sucursal. Abre caja antes de registrar una venta.';
  end if;


  -- =========================
  -- Revalidate the quote inside the existing atomic sale transaction.
  -- Lock the product prices before quoting.
  perform 1 from public.products where business_id=v_business_id and id in (select (value->>'product_id')::uuid from jsonb_array_elements(p_items)) order by id for share;
  v_quote := public.quote_pos_sale(p_items,p_branch_id,p_manual_kind,p_manual_value);
  if p_expected_total is null or p_expected_total<>(v_quote->>'total')::numeric then
    raise exception 'El precio o la promoción cambió. Revisa el carrito antes de cobrar.';
  end if;
  -- GENERAR NÚMERO DE VENTA
  -- =========================

  v_number :=
    'V-' ||
    to_char(now(), 'YYYYMMDD-HH24MISS') ||
    '-' ||
    lpad(floor(random() * 1000)::text, 3, '0');


  -- =========================
  -- CREAR VENTA
  -- =========================

  insert into public.sales (
    number,
    subtotal,
    discount,
    total,
    paid_amount,
    change_due,
    cash_session_id,
    payment_method,
    user_id,
    business_id,
    branch_id
  )
  values (
    v_number,
    0,
    0,
    0,
    0,
    0,
    v_cash_session_id,
    p_payment_method,
    p_attributed_actor,
    v_business_id,
    p_branch_id
  )
  returning id into v_sale_id;


  -- =========================
  -- PROCESAR PRODUCTOS
  -- =========================

  for v_item in
    select value
    from jsonb_array_elements(p_items)
  loop

    -- Ahora aceptamos cantidades decimales
    v_quantity := (v_item->>'quantity')::numeric;

    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Cantidad inválida';
    end if;

    -- Máximo 3 decimales
    if v_quantity <> round(v_quantity, 3) then
      raise exception
        'La cantidad no puede tener más de 3 decimales';
    end if;


    -- =========================
    -- BUSCAR PRODUCTO
    -- =========================

    select *
    into v_product
    from public.products
    where id = (v_item->>'product_id')::uuid
      and business_id = v_business_id;

    if not found then
      raise exception
        'Producto no encontrado o no pertenece a tu negocio';
    end if;


    -- =========================
    -- VALIDAR UNIDAD DE VENTA
    -- =========================

    if v_product.sale_unit = 'piece'
       and v_quantity <> trunc(v_quantity) then
      raise exception
        'El producto "%" se vende por pieza y requiere una cantidad entera',
        v_product.name;
    end if;


    -- =========================
    -- BLOQUEAR INVENTARIO
    -- =========================

    select bi.stock
    into v_stock_before
    from public.branch_inventory bi
    where bi.business_id = v_business_id
      and bi.branch_id = p_branch_id
      and bi.product_id = v_product.id
    for update;

    if not found then
      raise exception
        'El producto % no tiene inventario asignado en esta sucursal',
        v_product.name;
    end if;


    -- =========================
    -- VALIDAR STOCK
    -- =========================

    if v_stock_before < v_quantity then
      raise exception
        'Stock insuficiente para % en esta sucursal. Disponible: %, solicitado: %',
        v_product.name,
        v_stock_before,
        v_quantity;
    end if;


    -- =========================
    -- CALCULAR NUEVO STOCK
    -- =========================

    v_stock_after :=
      v_stock_before - v_quantity;


    -- =========================
    -- CALCULAR SUBTOTAL
    -- =========================

    v_subtotal :=
      v_subtotal +
      (v_product.sale_price * v_quantity);


    -- =========================
    -- DETALLE DE VENTA
    -- =========================

    for v_line in select value from jsonb_array_elements(v_quote->'lines') where value->>'product_id'=v_product.id::text loop
      insert into public.sale_items (sale_id,product_id,name,unit_price,unit_cost,quantity,subtotal,business_id)
      values (v_sale_id,v_product.id,v_product.name,(v_line->>'unit_price')::numeric,v_product.cost_price,(v_line->>'quantity')::numeric,(v_line->>'subtotal')::numeric,v_business_id) returning id into v_sale_item_id;
    end loop;


    -- =========================
    -- DESCONTAR STOCK
    -- =========================

    update public.branch_inventory
    set
      stock = v_stock_after,
      updated_at = now()
    where business_id = v_business_id
      and branch_id = p_branch_id
      and product_id = v_product.id;


    -- =========================
    -- MOVIMIENTO INVENTARIO
    -- =========================

    insert into public.inventory_movements (
      product_id,
      movement_type,
      quantity,
      stock_before,
      stock_after,
      reference_id,
      note,
      user_id,
      business_id,
      branch_id
    )
    values (
      v_product.id,
      'sale',
      -v_quantity,
      v_stock_before,
      v_stock_after,
      v_sale_item_id, -- Unique per product, consistent with the mobile sale RPC.
      'Venta ' || v_number,
      p_attributed_actor,
      v_business_id,
      p_branch_id
    );

  end loop;


  -- =========================
  -- TOTAL
  -- =========================

  v_subtotal := (v_quote->>'subtotal')::numeric;
  v_total := (v_quote->>'total')::numeric;


  -- =========================
  -- PROCESAR PAGO
  -- =========================

  if p_payment_method = 'cash' then

    if p_paid_amount is null
       or p_paid_amount < v_total then
      raise exception
        'Efectivo insuficiente. Total: %, recibido: %',
        v_total,
        coalesce(p_paid_amount, 0);
    end if;

    v_paid_amount := p_paid_amount;
    v_change_due := p_paid_amount - v_total;

  elsif p_payment_method in ('card', 'transfer') then

    v_paid_amount := v_total;
    v_change_due := 0;

  end if;


  -- =========================
  -- FINALIZAR VENTA
  -- =========================

  update public.sales
  set
    subtotal = v_subtotal,
    discount = (v_quote->>'discount')::numeric,
    promotion_details = v_quote->'promotions',
    total = v_total,
    paid_amount = v_paid_amount,
    change_due = v_change_due,
    payment_method = p_payment_method,
    updated_at = now()
  where id = v_sale_id
    and business_id = v_business_id
    and branch_id = p_branch_id;


  -- =========================
  -- RESPUESTA
  -- =========================

  return jsonb_build_object(
    'sale_id', v_sale_id,
    'number', v_number,
    'cash_session_id', v_cash_session_id,
    'branch_id', p_branch_id,
    'subtotal', v_subtotal,
    'discount', (v_quote->>'discount')::numeric,
    'promotions', v_quote->'promotions',
    'lines', v_quote->'lines',
    'total', v_total,
    'paid_amount', v_paid_amount,
    'change_due', v_change_due,
    'payment_method', p_payment_method
  );

end;

$function$
;
create or replace function public.create_pos_sale_with_promotions(p_items jsonb,p_paid_amount numeric,p_payment_method text,p_branch_id uuid,p_expected_total numeric,p_manual_kind text default null,p_manual_value numeric default null) returns jsonb
language sql security definer set search_path='' as $$
 select pos_internal.create_pos_sale_attributed(p_items,p_paid_amount,p_payment_method,p_branch_id,p_expected_total,p_manual_kind,p_manual_value,auth.uid());
$$;
revoke all on function pos_internal.create_pos_sale_attributed(jsonb,numeric,text,uuid,numeric,text,numeric,uuid) from public,anon,authenticated;

CREATE FUNCTION pos_internal.create_web_sale_attributed(p_client_operation_id uuid, p_items jsonb, p_paid_amount numeric, p_payment_method text, p_branch_id uuid, p_expected_total numeric, p_manual_kind text, p_manual_value numeric, p_promotions boolean, p_attributed_actor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_business uuid;
  v_user uuid := p_attributed_actor;
  v_request jsonb;
  v_result jsonb;
  v_saved pos_internal.web_sale_operations%rowtype;
  v_created_at timestamptz;
begin
  if auth.uid() is null or v_user is null or public.is_active_user() is not true then
    raise exception 'Usuario no autenticado o sin autorización';
  end if;
  v_business := public.current_business_id();
  if v_business is null or p_branch_id is null
     or public.has_branch_access(p_branch_id) is not true
     or not exists (select 1 from public.branches
       where id = p_branch_id and business_id = v_business) then
    raise exception 'No tienes acceso a esta sucursal';
  end if;
  if v_user<>auth.uid() and (not p_promotions or not exists(select 1 from public.profiles where id=auth.uid() and business_id=v_business and role in ('admin','manager')) or not exists(select 1 from public.profiles where id=v_user and business_id=v_business and role in ('admin','manager','cashier'))) then
    raise exception using errcode='42501',message='Atribución de venta no autorizada';
  end if;
  if p_client_operation_id is null then
    raise exception 'El identificador de operación es obligatorio';
  end if;

  v_request := jsonb_build_object('items', p_items, 'paid_amount', p_paid_amount,
    'payment_method', p_payment_method, 'branch_id', p_branch_id,
    'expected_total', p_expected_total, 'manual_kind', p_manual_kind,
    'manual_value', p_manual_value, 'promotions', p_promotions);

  -- Same business/operation serializes across both web RPCs; lock is transactional.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'web-sale:' || v_business::text || ':' || p_client_operation_id::text, 0));
  if exists(select 1 from pos_internal.web_sale_recovery where business_id=v_business and client_operation_id=p_client_operation_id and status='rejected') then
    raise exception using errcode='23505',message='La operación ya fue rechazada';
  end if;
  select * into v_saved from pos_internal.web_sale_operations
    where business_id = v_business and client_operation_id = p_client_operation_id;
  if found then
    if v_saved.user_id is distinct from v_user
       or v_saved.branch_id is distinct from p_branch_id
       or v_saved.request is distinct from v_request then
      raise exception using errcode = '23505', message = 'La operación ya existe con otros datos';
    end if;
    return v_saved.response;
  end if;

  -- An operation from mobile/offline or another writer must never be reused.
  if exists (select 1 from public.sales
      where business_id = v_business and client_operation_id = p_client_operation_id) then
    raise exception using errcode = '23505', message = 'El identificador ya pertenece a otra venta';
  end if;

  -- The original functions validate subscription, open cash register, stock,
  -- prices and discounts. Only a known rolled-back new sale is safe to edit.
  begin
    if p_promotions then
      v_result := pos_internal.create_pos_sale_attributed(p_items, p_paid_amount,
        p_payment_method, p_branch_id, p_expected_total, p_manual_kind, p_manual_value,v_user);
    else
      v_result := public.create_sale(p_items, p_paid_amount, p_payment_method, p_branch_id);
    end if;
  exception when raise_exception then
    raise exception using errcode = 'P0001', message = SQLERRM,
      detail = 'POS_WEB_SALE_REJECTED';
  end;

  update public.sales set client_operation_id = p_client_operation_id
    where id = (v_result->>'sale_id')::uuid and business_id = v_business
      and branch_id = p_branch_id and user_id = v_user and origin = 'web'
      and client_operation_id is null
    returning created_at into v_created_at;
  if not found then
    raise exception 'No se pudo asociar la venta a la operación';
  end if;
  v_result := v_result || jsonb_build_object('created_at', v_created_at);
  insert into pos_internal.web_sale_operations
    (business_id, client_operation_id, user_id, branch_id, request, response)
    values (v_business, p_client_operation_id, v_user, p_branch_id, v_request, v_result);
  return v_result;
end;
$function$
;
create or replace function pos_internal.create_web_sale(p_client_operation_id uuid,p_items jsonb,p_paid_amount numeric,p_payment_method text,p_branch_id uuid,p_expected_total numeric,p_manual_kind text,p_manual_value numeric,p_promotions boolean) returns jsonb
language sql set search_path='' as $$
 select pos_internal.create_web_sale_attributed(p_client_operation_id,p_items,p_paid_amount,p_payment_method,p_branch_id,p_expected_total,p_manual_kind,p_manual_value,p_promotions,auth.uid());
$$;
revoke all on function pos_internal.create_web_sale_attributed(uuid,jsonb,numeric,text,uuid,numeric,text,numeric,boolean,uuid) from public,anon,authenticated;

-- Supervisors can acknowledge terminal outcomes and reject a demonstrably unpaid
-- pending intent, or confirm a verified paid intent against the original open shift.
-- Never impersonate another cashier or create a new bank payment.
create table pos_internal.web_sale_supervisor_audit (
 business_id uuid not null, operation_id uuid not null, branch_id uuid not null,
 cashier_id uuid not null, supervisor_id uuid not null, action text not null,
 prior_status text not null, reason text not null, payment_evidence text not null,
 created_at timestamptz not null default now(), primary key(business_id,operation_id)
);
alter table pos_internal.web_sale_supervisor_audit enable row level security;
revoke all on pos_internal.web_sale_supervisor_audit from public,anon,authenticated;

create function public.resolve_web_sale_as_supervisor(p_branch_id uuid,p_operation_id uuid,p_action text,p_reason text,p_payment_evidence text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); u uuid:=auth.uid(); r pos_internal.web_sale_recovery%rowtype; old_status text; receipt jsonb; original_session uuid;
begin
 if not exists(select 1 from public.profiles where id=u and business_id=b and role in ('admin','manager')) then raise exception using errcode='42501',message='Permiso de supervisor requerido'; end if;
 if p_action not in ('acknowledge','reject_unpaid','confirm_paid') or p_action is null or length(trim(coalesce(p_reason,''))) not between 10 and 1000 or length(trim(coalesce(p_payment_evidence,''))) not between 10 and 1000 then raise exception using errcode='22023',message='Motivo y comprobación del pago obligatorios'; end if;
 select * into r from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch_id and client_operation_id=p_operation_id for update;
 if not found or r.user_id=u then raise exception using errcode='42501',message='Operación no disponible para conciliación de supervisor'; end if;
 if r.acknowledged_at is not null then
  if exists(select 1 from pos_internal.web_sale_supervisor_audit where business_id=b and operation_id=p_operation_id and supervisor_id=u and action=p_action and reason=trim(p_reason) and payment_evidence=trim(p_payment_evidence)) then return jsonb_build_object('status',r.status,'acknowledged',true); end if;
  raise exception using errcode='23505',message='Operación ya conciliada';
 end if;
 old_status:=r.status;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-sale:'||b::text||':'||p_operation_id::text,0));
 if p_action='confirm_paid' then
  if r.status<>'pending' then raise exception 'Solo se confirma una venta pendiente'; end if;
  if not exists(select 1 from pos_internal.web_sale_operations where business_id=b and client_operation_id=p_operation_id) then
   -- Never post an old payment into a newer shift. An inactive cashier may still
   -- be attributed if the original profile is retained in the same business.
   select id into original_session from public.cash_sessions where business_id=b and branch_id=p_branch_id and status='open' and opened_at<=r.created_at order by opened_at desc limit 1 for update;
   if original_session is null then raise exception 'El turno original está cerrado. No se puede contabilizar el pago en otra caja; requiere conciliación financiera manual'; end if;
   if r.args->>'p_manual_kind' is not null and not exists(select 1 from public.profiles where id=r.user_id and business_id=b and role in ('admin','manager')) then raise exception 'No se pudo verificar la autorización original del descuento'; end if;
  end if;
  receipt:=pos_internal.create_web_sale_attributed(p_operation_id,r.args->'p_items',(r.args->>'p_paid_amount')::numeric,r.args->>'p_payment_method',p_branch_id,(r.args->>'p_expected_total')::numeric,r.args->>'p_manual_kind',(r.args->>'p_manual_value')::numeric,true,r.user_id);
  if original_session is not null and (receipt->>'cash_session_id')::uuid is distinct from original_session then raise exception 'La sesión de caja cambió; conserva la operación para revisión'; end if;
  update pos_internal.web_sale_recovery set status='committed',response=receipt,updated_at=now() where business_id=b and client_operation_id=p_operation_id;
  r.status:='committed';
 elsif p_action='reject_unpaid' then
  if r.status<>'pending' or exists(select 1 from pos_internal.web_sale_operations where business_id=b and client_operation_id=p_operation_id) or exists(select 1 from public.sales where business_id=b and client_operation_id=p_operation_id) then raise exception 'No se puede rechazar una venta registrada'; end if;
  update pos_internal.web_sale_recovery set status='rejected',message='Supervisor verificó que no se recibió pago',updated_at=now() where business_id=b and client_operation_id=p_operation_id;
  r.status:='rejected';
 elsif r.status='pending' then raise exception 'No se puede reconocer una venta sin resultado; verifica el pago y selecciona confirmar o rechazar';
 end if;
 insert into pos_internal.web_sale_supervisor_audit(business_id,operation_id,branch_id,cashier_id,supervisor_id,action,prior_status,reason,payment_evidence) values(b,p_operation_id,p_branch_id,r.user_id,u,p_action,old_status,trim(p_reason),trim(p_payment_evidence));
 update pos_internal.web_sale_recovery set acknowledged_at=now(),updated_at=now() where business_id=b and client_operation_id=p_operation_id;
 return jsonb_build_object('status',r.status,'acknowledged',true);
end $$;
revoke all on function public.resolve_web_sale_as_supervisor(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.resolve_web_sale_as_supervisor(uuid,uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
