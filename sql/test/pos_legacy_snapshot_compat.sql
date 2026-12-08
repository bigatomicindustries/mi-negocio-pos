-- Test-only compatibility layer for the historical schema_full_dev.sql dump.
-- Definitions copied from verified DEV on 2026-12-08. No live data or credentials.
-- Never apply this fixture to any shared or production database.
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS promotion_details jsonb;
CREATE TABLE public.pos_promotions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), business_id uuid NOT NULL,
 name text NOT NULL, kind text NOT NULL, scope text NOT NULL,
 product_id uuid, min_quantity integer NOT NULL DEFAULT 1, value numeric NOT NULL,
 requirements jsonb NOT NULL DEFAULT '[]', starts_at timestamptz NOT NULL DEFAULT now(),
 ends_at timestamptz, active boolean NOT NULL DEFAULT false, created_by uuid DEFAULT auth.uid(),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.pos_promotion_discount(p_kind text, p_value numeric, p_quantity numeric, p_price numeric, p_min integer)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when p_quantity<p_min then 0::numeric else
   greatest(0,least(round(p_quantity*p_price,2),round(case p_kind
    when 'percent' then p_quantity*p_price*p_value/100
    when 'fixed' then p_quantity*p_value
    when 'group_price' then floor(p_quantity/p_min)*(p_min*p_price-p_value)
    when 'wholesale' then p_quantity*(p_price-p_value)
    when 'buy_pay' then floor(p_quantity/p_min)*(p_min-p_value)*p_price
    else 0 end,2))) end
$function$;

CREATE OR REPLACE FUNCTION public.quote_pos_sale(p_items jsonb, p_branch_id uuid, p_manual_kind text DEFAULT NULL::text, p_manual_value numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  b uuid:=public.current_business_id();
  item jsonb; prod public.products%rowtype; rule public.pos_promotions%rowtype;
  q numeric; gross numeric; disc numeric; best_disc numeric;
  subtotal numeric:=0; discount numeric:=0;
  cart jsonb:='[]'; product_discounts jsonb:='{}'; best_map jsonb:='{}'; candidate_map jsonb;
  product_details jsonb:='[]'; best_details jsonb:='[]'; candidate_details jsonb;
  selected_id uuid; selected_name text;
  c jsonb; req jsonb; req_item jsonb; req_qty numeric; repeats numeric; weights jsonb;
  eligible numeric; eligible_units numeric; candidate_discount numeric; allocated numeric; cumulative numeric; weight numeric; amount numeric; valid boolean;
  key text; unit_cent numeric; rem_units numeric; net_cent numeric; lines jsonb:='[]';
begin
  if auth.uid() is null or b is null or not public.is_active_user() or not public.has_operational_subscription()
    or p_branch_id is null or not public.has_branch_access(p_branch_id) then raise exception 'Sin autorización para cotizar esta venta'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 500 then raise exception 'Carrito inválido'; end if;
  if (select count(distinct x->>'product_id') from jsonb_array_elements(p_items) x)<>jsonb_array_length(p_items) then raise exception 'Productos duplicados en el carrito'; end if;
  if p_manual_kind is not null and (not public.has_role(array['admin','manager']) or p_manual_kind not in ('percent','fixed') or p_manual_value is null or not (p_manual_value>0 and p_manual_value<=99999999) or (p_manual_kind='percent' and p_manual_value>100)) then
    raise exception 'Descuento manual no válido o sin permiso';
  end if;
  for item in select value from jsonb_array_elements(p_items) order by value->>'product_id' loop
    q:=(item->>'quantity')::numeric;
    select * into prod from public.products where id=(item->>'product_id')::uuid and business_id=b;
    if not found or (to_jsonb(prod)->>'archived_at') is not null or q is null or not (q>0 and q<=1000000) or q<>round(q,3) or (prod.sale_unit='piece' and q<>trunc(q)) then raise exception 'Producto o cantidad inválida'; end if;
    if not exists(select 1 from public.branch_inventory bi where bi.business_id=b and bi.branch_id=p_branch_id and bi.product_id=prod.id) then raise exception 'Producto no disponible en la sucursal'; end if;
    gross:=round(prod.sale_price*q,2);
    subtotal:=subtotal+gross;
    cart:=cart||jsonb_build_array(jsonb_build_object('product_id',prod.id,'quantity',q,'price',prod.sale_price,'cost',prod.cost_price,'unit',prod.sale_unit,'gross',gross));
    best_disc:=0; selected_id:=null; selected_name:=null;
    if prod.sale_unit='piece' then
      for rule in select * from public.pos_promotions where business_id=b and active and scope='product' and product_id=prod.id and starts_at<=now() and (ends_at is null or now()<ends_at) order by id loop
        disc:=public.pos_promotion_discount(rule.kind,rule.value,q,prod.sale_price,rule.min_quantity);
        if disc>best_disc and gross-disc>=round(prod.cost_price*q,2) and gross-disc>=0.01 then
          best_disc:=disc; selected_id:=rule.id; selected_name:=rule.name;
        end if;
      end loop;
    end if;
    if best_disc>0 then
      product_discounts:=product_discounts||jsonb_build_object(prod.id::text,best_disc);
      product_details:=product_details||jsonb_build_array(jsonb_build_object('id',selected_id,'name',selected_name,'product_id',prod.id,'discount',best_disc));
      discount:=discount+best_disc;
    end if;
  end loop;
  best_map:=product_discounts; best_details:=product_details;
  -- Consider cart-wide, bundle, and authorized manual offers as alternatives.
  for rule in
    select * from public.pos_promotions where business_id=b and active and scope in ('cart','bundle') and starts_at<=now() and (ends_at is null or now()<ends_at)
    union all
    select null::uuid,b,'Descuento manual',p_manual_kind,'cart',null::uuid,1,p_manual_value,'[]'::jsonb,now(),null::timestamptz,true,auth.uid(),now()
    where p_manual_kind is not null
    order by id nulls last
  loop
    weights:='{}'; eligible:=0; eligible_units:=0; valid:=true;
    if rule.scope='bundle' then
      repeats:=1000000;
      if (select count(distinct x->>'product_id') from jsonb_array_elements(rule.requirements) x)<>jsonb_array_length(rule.requirements) then continue; end if;
      for req in select value from jsonb_array_elements(rule.requirements) loop
        if coalesce(req->>'quantity','') !~ '^[1-9][0-9]{0,5}$' then valid:=false; exit; end if;
        req_qty:=(req->>'quantity')::numeric;
        select value into req_item from jsonb_array_elements(cart) where value->>'product_id'=req->>'product_id';
        if not found or req_item->>'unit'<>'piece' then valid:=false; exit; end if;
        repeats:=least(repeats,floor((req_item->>'quantity')::numeric/req_qty));
      end loop;
      if not valid or repeats<1 then continue; end if;
      for req in select value from jsonb_array_elements(rule.requirements) loop
        select value into req_item from jsonb_array_elements(cart) where value->>'product_id'=req->>'product_id';
        weight:=round((req_item->>'price')::numeric*(req->>'quantity')::numeric*repeats,2);
        weights:=weights||jsonb_build_object(req->>'product_id',weight); eligible:=eligible+weight;
      end loop;
      candidate_discount:=greatest(0,eligible-rule.value*repeats);
    else
      for c in select value from jsonb_array_elements(cart) loop
        -- Cart promotions are explicitly restricted to carts containing only pieces.
        if c->>'unit'<>'piece' then valid:=false; exit; end if;
        weight:=(c->>'gross')::numeric; eligible:=eligible+weight;
        eligible_units:=eligible_units+(c->>'quantity')::numeric;
        weights:=weights||jsonb_build_object(c->>'product_id',weight);
      end loop;
      if not valid or eligible_units<rule.min_quantity then continue; end if;
      candidate_discount:=case rule.kind when 'percent' then round(eligible*rule.value/100,2) else least(eligible,rule.value) end;
    end if;
    if eligible<=0 or candidate_discount<=discount or candidate_discount>=subtotal then continue; end if;
    candidate_map:='{}'; cumulative:=0; allocated:=0;
    for c in select value from jsonb_array_elements(cart) loop
      key:=c->>'product_id'; weight:=coalesce((weights->>key)::numeric,0);
      if weight<=0 then continue; end if;
      cumulative:=cumulative+weight;
      amount:=round(candidate_discount*cumulative/eligible,2)-allocated; allocated:=allocated+amount;
      if (c->>'gross')::numeric-amount<round((c->>'cost')::numeric*(c->>'quantity')::numeric,2) then valid:=false; exit; end if;
      if amount>0 then candidate_map:=candidate_map||jsonb_build_object(key,amount); end if;
    end loop;
    if valid and allocated=candidate_discount then
      discount:=candidate_discount; best_map:=candidate_map;
      best_details:=jsonb_build_array(jsonb_build_object('id',rule.id,'name',rule.name,'discount',discount,'allocations',candidate_map));
    end if;
  end loop;
  -- Split discounted integer quantities across two adjacent cent prices.
  -- Sale item unit_price and subtotal remain the amount actually paid.
  for c in select value from jsonb_array_elements(cart) loop
    key:=c->>'product_id'; q:=(c->>'quantity')::numeric; gross:=(c->>'gross')::numeric;
    disc:=coalesce((best_map->>key)::numeric,0);
    if disc=0 then
      lines:=lines||jsonb_build_array(jsonb_build_object('product_id',key,'quantity',q,'unit_price',(c->>'price')::numeric,'base_price',(c->>'price')::numeric,'subtotal',gross));
    else
      net_cent:=(gross-disc)*100; unit_cent:=floor(net_cent/q); rem_units:=net_cent-unit_cent*q;
      if q-rem_units>0 then lines:=lines||jsonb_build_array(jsonb_build_object('product_id',key,'quantity',q-rem_units,'unit_price',unit_cent/100,'base_price',(c->>'price')::numeric,'subtotal',(q-rem_units)*unit_cent/100)); end if;
      if rem_units>0 then lines:=lines||jsonb_build_array(jsonb_build_object('product_id',key,'quantity',rem_units,'unit_price',(unit_cent+1)/100,'base_price',(c->>'price')::numeric,'subtotal',rem_units*(unit_cent+1)/100)); end if;
    end if;
  end loop;
  return jsonb_build_object('subtotal',subtotal,'discount',discount,'total',subtotal-discount,'promotions',best_details,'lines',lines);
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_sale(p_items jsonb, p_paid_amount numeric, p_payment_method text DEFAULT 'cash'::text, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

declare
  v_sale_id uuid;
  v_cash_session_id uuid;
  v_business_id uuid;

  v_item jsonb;
  v_product products%rowtype;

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
    auth.uid(),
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

    insert into public.sale_items (
      sale_id,
      product_id,
      name,
      unit_price,
      unit_cost,
      quantity,
      subtotal,
      business_id
    )
    values (
      v_sale_id,
      v_product.id,
      v_product.name,
      v_product.sale_price,
      v_product.cost_price,
      v_quantity,
      v_product.sale_price * v_quantity,
      v_business_id
    );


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
      v_sale_id,
      'Venta ' || v_number,
      auth.uid(),
      v_business_id,
      p_branch_id
    );

  end loop;


  -- =========================
  -- TOTAL
  -- =========================

  v_total := v_subtotal;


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
    'total', v_total,
    'paid_amount', v_paid_amount,
    'change_due', v_change_due,
    'payment_method', p_payment_method
  );

end;

$function$;

CREATE OR REPLACE FUNCTION public.create_pos_sale_with_promotions(p_items jsonb, p_paid_amount numeric, p_payment_method text, p_branch_id uuid, p_expected_total numeric, p_manual_kind text DEFAULT NULL::text, p_manual_value numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

declare
  v_quote jsonb;
  v_line jsonb;
  v_sale_item_id uuid;
  v_sale_id uuid;
  v_cash_session_id uuid;
  v_business_id uuid;

  v_item jsonb;
  v_product products%rowtype;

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
    auth.uid(),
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
      auth.uid(),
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

$function$;

-- The historical dump omitted ACLs; mirror the real authenticated grant before revoking PUBLIC.
GRANT EXECUTE ON FUNCTION public.register_purchase(text,uuid,text,jsonb,uuid,uuid) TO authenticated,service_role;
