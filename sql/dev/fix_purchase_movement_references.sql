-- Keep the mobile/offline reference uniqueness constraints. Each purchase/return line has its own reference.
-- Cancellation is serialized by the locked purchase row; its cash reversal references the original expense.
-- A closed cash session is never retroactively edited or silently ignored.
CREATE OR REPLACE FUNCTION public.register_purchase(p_number text, p_supplier_id uuid, p_notes text, p_items jsonb, p_cash_session_id uuid DEFAULT NULL::uuid, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_purchase_id uuid;
  v_purchase_item_id uuid;
  v_business_id uuid;

  v_item jsonb;
  v_product_id uuid;
  v_quantity integer;
  v_unit_cost numeric(12,2);

  v_product_name text;
  v_stock_before numeric;
  v_stock_after numeric;

  v_subtotal numeric(12,2) := 0;

  v_cash_status text;
  v_cash_branch_id uuid;

begin

  -- ==========================================
  -- SEGURIDAD
  -- ==========================================

  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.has_role(array['admin', 'manager']) then
    raise exception 'No tienes permisos para registrar compras';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception 'No se pudo determinar el negocio del usuario';
  end if;

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar operaciones de compras';
  end if;


  -- ==========================================
  -- VALIDAR SUCURSAL
  -- ==========================================

  if p_branch_id is null then
    raise exception 'La sucursal es obligatoria';
  end if;

  if not public.has_branch_access(p_branch_id) then
    raise exception 'No tienes acceso a esta sucursal';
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


  -- ==========================================
  -- VALIDACIONES BÁSICAS
  -- ==========================================

  if p_number is null or trim(p_number) = '' then
    raise exception 'El número de compra es obligatorio';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'La compra debe contener al menos un producto';
  end if;


  if exists (select 1 from jsonb_array_elements(p_items) x group by (x->>'product_id')::uuid having count(*) > 1) then
    raise exception 'No puedes registrar el mismo producto más de una vez en la compra';
  end if;

  -- ==========================================
  -- VALIDAR PROVEEDOR
  -- ==========================================

  if p_supplier_id is not null then

    perform 1
    from public.suppliers
    where id = p_supplier_id
      and business_id = v_business_id;

    if not found then
      raise exception
        'El proveedor no existe o no pertenece a tu negocio';
    end if;

  end if;


  -- ==========================================
  -- CALCULAR TOTAL
  -- ==========================================

  for v_item in
    select value
    from jsonb_array_elements(p_items)
    order by value->>'product_id'
  loop

    v_quantity :=
      (v_item->>'quantity')::integer;

    v_unit_cost :=
      (v_item->>'unit_cost')::numeric;

    if v_quantity is null or v_quantity <= 0 then
      raise exception 'La cantidad debe ser mayor que cero';
    end if;

    if v_unit_cost is null or v_unit_cost < 0 then
      raise exception 'El costo no puede ser negativo';
    end if;

    v_subtotal :=
      v_subtotal +
      (v_quantity * v_unit_cost);

  end loop;


  -- ==========================================
  -- VALIDAR CAJA DE LA MISMA SUCURSAL
  -- ==========================================

  if p_cash_session_id is not null then

    select
      status,
      branch_id
    into
      v_cash_status,
      v_cash_branch_id
    from public.cash_sessions
    where id = p_cash_session_id
      and business_id = v_business_id;

    if not found then
      raise exception
        'La sesión de caja no existe o no pertenece a tu negocio';
    end if;

    if v_cash_status <> 'open' then
      raise exception 'La sesión de caja ya está cerrada';
    end if;

    if v_cash_branch_id is distinct from p_branch_id then
      raise exception
        'La sesión de caja no pertenece a la sucursal seleccionada';
    end if;

  end if;


  -- ==========================================
  -- CREAR COMPRA
  -- ==========================================

  insert into public.purchases (
    number,
    supplier_id,
    subtotal,
    total,
    status,
    notes,
    user_id,
    business_id,
    branch_id
  )
  values (
    p_number,
    p_supplier_id,
    v_subtotal,
    v_subtotal,
    'completed',
    nullif(trim(p_notes), ''),
    auth.uid(),
    v_business_id,
    p_branch_id
  )
  returning id into v_purchase_id;


  -- ==========================================
  -- PROCESAR PRODUCTOS
  -- ==========================================

  for v_item in
    select value
    from jsonb_array_elements(p_items)
    order by value->>'product_id'
  loop

    v_product_id :=
      (v_item->>'product_id')::uuid;

    v_quantity :=
      (v_item->>'quantity')::integer;

    v_unit_cost :=
      (v_item->>'unit_cost')::numeric;


    if v_product_id is null then
      raise exception 'Falta product_id';
    end if;


    -- El producto es global al negocio.
    select name
    into v_product_name
    from public.products
    where id = v_product_id
      and business_id = v_business_id;

    if not found then
      raise exception
        'El producto % no existe o no pertenece a tu negocio',
        v_product_id;
    end if;


    -- El inventario pertenece a la sucursal.
    select stock
    into v_stock_before
    from public.branch_inventory
    where business_id = v_business_id
      and branch_id = p_branch_id
      and product_id = v_product_id
    for update;

    if not found then
      raise exception
        'No existe inventario del producto "%" en la sucursal seleccionada',
        v_product_name;
    end if;


    v_stock_after :=
      v_stock_before + v_quantity;


    -- Guardamos la fotografía histórica de la compra.
    insert into public.purchase_items (
      purchase_id,
      product_id,
      name,
      quantity,
      unit_cost,
      subtotal,
      business_id
    )
    values (
      v_purchase_id,
      v_product_id,
      v_product_name,
      v_quantity,
      v_unit_cost,
      v_quantity * v_unit_cost,
      v_business_id
    ) returning id into v_purchase_item_id;


    -- Actualizamos SOLO el inventario de esta sucursal.
    update public.branch_inventory
    set
      stock = v_stock_after,
      updated_at = now()
    where business_id = v_business_id
      and branch_id = p_branch_id
      and product_id = v_product_id;


    -- El costo continúa siendo global para el negocio.
    update public.products
    set
      cost_price = v_unit_cost,
      updated_at = now()
    where id = v_product_id
      and business_id = v_business_id;


    -- Movimiento de inventario de la sucursal.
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
      v_product_id,
      'purchase',
      v_quantity,
      v_stock_before,
      v_stock_after,
      v_purchase_item_id,
      'Compra ' || p_number || ' [' || v_purchase_id::text || ']',
      auth.uid(),
      v_business_id,
      p_branch_id
    );

  end loop;


  -- ==========================================
  -- SALIDA DE EFECTIVO
  -- ==========================================

  if p_cash_session_id is not null and v_subtotal > 0 then

    perform public.register_cash_movement(
      p_cash_session_id,
      'expense',
      v_subtotal,
      'Compra ' || p_number,
      v_purchase_id
    );

  end if;


  return v_purchase_id;

end;
$function$;

CREATE OR REPLACE FUNCTION public.register_purchase_return(p_number text, p_purchase_id uuid, p_notes text, p_items jsonb, p_cash_session_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_business_id uuid;
  v_branch_id uuid;

  v_return_id uuid;
  v_return_item_id uuid;
  v_purchase_number text;
  v_purchase_status text;

  v_item jsonb;

  v_purchase_item_id uuid;
  v_product_id uuid;
  v_product_name text;

  v_quantity integer;
  v_unit_cost numeric(12,2);
  v_subtotal numeric(12,2);

  v_original_quantity integer;
  v_already_returned integer;

  v_stock_before numeric;
  v_stock_after numeric;

  v_total numeric(12,2) := 0;

  v_cash_status text;
  v_cash_branch_id uuid;

begin

  -- ==========================================
  -- SEGURIDAD
  -- ==========================================

  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.has_role(array['admin', 'manager']) then
    raise exception
      'No tienes permisos para registrar devoluciones de compras';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception
      'No se pudo determinar el negocio del usuario';
  end if;

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar operaciones de compras';
  end if;


  -- ==========================================
  -- 1. VALIDACIONES GENERALES
  -- ==========================================

  if p_number is null or trim(p_number) = '' then
    raise exception
      'El folio de devolución es obligatorio';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception
      'La devolución debe contener al menos un producto';
  end if;


  if exists (select 1 from jsonb_array_elements(p_items) x group by (x->>'purchase_item_id')::uuid having count(*) > 1) then
    raise exception 'No puedes devolver el mismo artículo más de una vez en una solicitud';
  end if;

  -- ==========================================
  -- 2. OBTENER COMPRA Y SU SUCURSAL
  -- ==========================================

  select
    number,
    status,
    branch_id
  into
    v_purchase_number,
    v_purchase_status,
    v_branch_id
  from public.purchases
  where id = p_purchase_id
    and business_id = v_business_id
  for update;

  if not found then
    raise exception
      'La compra no existe o no pertenece a tu negocio';
  end if;

  if v_purchase_status <> 'completed' then
    raise exception
      'No se pueden devolver productos de una compra cancelada';
  end if;

  if v_branch_id is null then
    raise exception
      'La compra no tiene una sucursal asociada';
  end if;

  if not public.has_branch_access(v_branch_id) then
    raise exception
      'No tienes acceso a la sucursal de esta compra';
  end if;

  if not exists (
    select 1
    from public.branches br
    where br.id = v_branch_id
      and br.business_id = v_business_id
      and br.active = true
  ) then
    raise exception
      'La sucursal de esta compra no existe o está inactiva';
  end if;


  -- ==========================================
  -- 3. VALIDAR CAJA
  -- ==========================================

  if p_cash_session_id is not null then

    select
      status,
      branch_id
    into
      v_cash_status,
      v_cash_branch_id
    from public.cash_sessions
    where id = p_cash_session_id
      and business_id = v_business_id;

    if not found then
      raise exception
        'La sesión de caja no existe o no pertenece a tu negocio';
    end if;

    if v_cash_status <> 'open' then
      raise exception
        'La sesión de caja no está abierta';
    end if;

    if v_cash_branch_id is distinct from v_branch_id then
      raise exception
        'La caja seleccionada no pertenece a la sucursal de esta compra';
    end if;

  end if;


  -- ==========================================
  -- 4. VALIDAR TODOS LOS ITEMS
  -- ==========================================

  for v_item in
    select value
    from jsonb_array_elements(p_items)
    order by value->>'purchase_item_id'
  loop

    v_purchase_item_id :=
      (v_item->>'purchase_item_id')::uuid;

    v_quantity :=
      (v_item->>'quantity')::integer;

    if v_purchase_item_id is null then
      raise exception
        'Falta purchase_item_id';
    end if;

    if v_quantity is null or v_quantity <= 0 then
      raise exception
        'La cantidad a devolver debe ser mayor que cero';
    end if;


    select
      pi.product_id,
      pi.name,
      pi.quantity,
      pi.unit_cost
    into
      v_product_id,
      v_product_name,
      v_original_quantity,
      v_unit_cost
    from public.purchase_items pi
    where pi.id = v_purchase_item_id
      and pi.purchase_id = p_purchase_id
      and pi.business_id = v_business_id;

    if not found then
      raise exception
        'El producto seleccionado no pertenece a esta compra o negocio';
    end if;

    if v_product_id is null then
      raise exception
        'El producto "%" ya no existe',
        v_product_name;
    end if;


    select
      coalesce(sum(pri.quantity), 0)
    into v_already_returned
    from public.purchase_return_items pri
    join public.purchase_returns pr
      on pr.id = pri.purchase_return_id
     and pr.business_id = v_business_id
    where pri.purchase_item_id = v_purchase_item_id
      and pri.business_id = v_business_id
      and pr.purchase_id = p_purchase_id;


    if v_already_returned + v_quantity >
       v_original_quantity then

      raise exception
        'No puedes devolver % unidades de "%". Compradas: %, ya devueltas: %, disponibles para devolver: %',
        v_quantity,
        v_product_name,
        v_original_quantity,
        v_already_returned,
        v_original_quantity - v_already_returned;

    end if;


    -- Stock REAL de la sucursal de la compra

    select bi.stock
    into v_stock_before
    from public.branch_inventory bi
    where bi.business_id = v_business_id
      and bi.branch_id = v_branch_id
      and bi.product_id = v_product_id
    for update;

    if not found then
      raise exception
        'No existe inventario de "%" en la sucursal de esta compra',
        v_product_name;
    end if;

    if v_stock_before < v_quantity then
      raise exception
        'No hay stock suficiente de "%" en esta sucursal. Stock actual: %, quieres devolver: %',
        v_product_name,
        v_stock_before,
        v_quantity;
    end if;


    v_subtotal :=
      v_quantity * v_unit_cost;

    v_total :=
      v_total + v_subtotal;

  end loop;


  -- ==========================================
  -- 5. CREAR DEVOLUCIÓN
  -- ==========================================

  insert into public.purchase_returns (
    number,
    purchase_id,
    total,
    notes,
    user_id,
    business_id,
    branch_id
  )
  values (
    p_number,
    p_purchase_id,
    v_total,
    nullif(trim(p_notes), ''),
    auth.uid(),
    v_business_id,
    v_branch_id
  )
  returning id into v_return_id;


  -- ==========================================
  -- 6. PROCESAR ITEMS
  -- ==========================================

  for v_item in
    select value
    from jsonb_array_elements(p_items)
    order by value->>'purchase_item_id'
  loop

    v_purchase_item_id :=
      (v_item->>'purchase_item_id')::uuid;

    v_quantity :=
      (v_item->>'quantity')::integer;


    select
      pi.product_id,
      pi.name,
      pi.unit_cost
    into
      v_product_id,
      v_product_name,
      v_unit_cost
    from public.purchase_items pi
    where pi.id = v_purchase_item_id
      and pi.purchase_id = p_purchase_id
      and pi.business_id = v_business_id;


    v_subtotal :=
      v_quantity * v_unit_cost;


    -- Bloquear inventario de ESTA sucursal

    select bi.stock
    into v_stock_before
    from public.branch_inventory bi
    where bi.business_id = v_business_id
      and bi.branch_id = v_branch_id
      and bi.product_id = v_product_id
    for update;


    v_stock_after :=
      v_stock_before - v_quantity;


    -- Restar únicamente en ESTA sucursal

    update public.branch_inventory
    set
      stock = v_stock_after,
      updated_at = now()
    where business_id = v_business_id
      and branch_id = v_branch_id
      and product_id = v_product_id;


    -- Guardar item devuelto

    insert into public.purchase_return_items (
      purchase_return_id,
      purchase_item_id,
      product_id,
      name,
      quantity,
      unit_cost,
      subtotal,
      business_id
    )
    values (
      v_return_id,
      v_purchase_item_id,
      v_product_id,
      v_product_name,
      v_quantity,
      v_unit_cost,
      v_subtotal,
      v_business_id
    ) returning id into v_return_item_id;


    -- Movimiento de inventario de ESTA sucursal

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
      v_product_id,
      'return',
      -v_quantity,
      v_stock_before,
      v_stock_after,
      v_return_item_id,
      'Devolución ' || p_number || ' [' || v_return_id::text || ']' ||
      ' de compra ' || v_purchase_number,
      auth.uid(),
      v_business_id,
      v_branch_id
    );

  end loop;


  -- ==========================================
  -- 7. REEMBOLSO EN CAJA
  -- ==========================================

  if p_cash_session_id is not null and v_total > 0 then

    perform public.register_cash_movement(
      p_cash_session_id,
      'income',
      v_total,
      'Devolución ' || p_number ||
      ' · Compra ' || v_purchase_number,
      v_return_id
    );

  end if;


  return v_return_id;

end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_purchase(p_purchase_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_business_id uuid;
  v_branch_id uuid;

  v_purchase_number text;
  v_purchase_status text;

  v_item record;
  v_stock_before numeric;
  v_stock_after numeric;

  v_cash_movement record;
  v_cash_status text;
  v_cash_branch_id uuid;

begin

  -- ==========================================
  -- SEGURIDAD
  -- ==========================================

  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.has_role(array['admin', 'manager']) then
    raise exception
      'No tienes permisos para cancelar compras';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception
      'No se pudo determinar el negocio del usuario';
  end if;

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar operaciones de compras';
  end if;


  -- ==========================================
  -- 1. BLOQUEAR Y OBTENER COMPRA
  -- ==========================================

  select
    number,
    status,
    branch_id
  into
    v_purchase_number,
    v_purchase_status,
    v_branch_id
  from public.purchases
  where id = p_purchase_id
    and business_id = v_business_id
  for update;

  if not found then
    raise exception
      'La compra no existe o no pertenece a tu negocio';
  end if;

  if v_purchase_status = 'cancelled' then
    raise exception
      'La compra ya está cancelada';
  end if;

  if v_branch_id is null then
    raise exception
      'La compra no tiene una sucursal asociada';
  end if;

  if not public.has_branch_access(v_branch_id) then
    raise exception
      'No tienes acceso a la sucursal de esta compra';
  end if;

  if not exists (
    select 1
    from public.branches br
    where br.id = v_branch_id
      and br.business_id = v_business_id
      and br.active = true
  ) then
    raise exception
      'La sucursal de esta compra no existe o está inactiva';
  end if;


  -- ==========================================
  -- 2. BLOQUEAR SI YA TIENE DEVOLUCIONES
  -- ==========================================

  if exists (
    select 1
    from public.purchase_returns pr
    where pr.purchase_id = p_purchase_id
      and pr.business_id = v_business_id
  ) then
    raise exception
      'No puedes cancelar una compra que ya tiene devoluciones registradas';
  end if;


  -- ==========================================
  -- 3. VALIDAR TODO EL INVENTARIO PRIMERO
  -- ==========================================

  for v_item in
    select
      product_id,
      min(name) as name,
      sum(quantity) as quantity
    from public.purchase_items
    where purchase_id = p_purchase_id
      and business_id = v_business_id
    group by product_id
    order by product_id
  loop

    if v_item.product_id is null then
      raise exception
        'No se puede cancelar porque el producto "%" ya no existe',
        v_item.name;
    end if;

    select bi.stock
    into v_stock_before
    from public.branch_inventory bi
    where bi.business_id = v_business_id
      and bi.branch_id = v_branch_id
      and bi.product_id = v_item.product_id
    for update;

    if not found then
      raise exception
        'No existe inventario de "%" en la sucursal de esta compra',
        v_item.name;
    end if;

    if v_stock_before < v_item.quantity then
      raise exception
        'No hay stock suficiente de "%" en esta sucursal. Stock actual: %, se necesitan: %',
        v_item.name,
        v_stock_before,
        v_item.quantity;
    end if;

  end loop;


  -- ==========================================
  -- 4. REVERTIR INVENTARIO DE ESTA SUCURSAL
  -- ==========================================

  for v_item in
    select
      product_id,
      min(name) as name,
      sum(quantity) as quantity
    from public.purchase_items
    where purchase_id = p_purchase_id
      and business_id = v_business_id
    group by product_id
    order by product_id
  loop

    select bi.stock
    into v_stock_before
    from public.branch_inventory bi
    where bi.business_id = v_business_id
      and bi.branch_id = v_branch_id
      and bi.product_id = v_item.product_id
    for update;

    v_stock_after :=
      v_stock_before - v_item.quantity;

    update public.branch_inventory
    set
      stock = v_stock_after,
      updated_at = now()
    where business_id = v_business_id
      and branch_id = v_branch_id
      and product_id = v_item.product_id;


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
      v_item.product_id,
      'purchase_cancel',
      -v_item.quantity,
      v_stock_before,
      v_stock_after,
      gen_random_uuid(),
      'Cancelación de compra ' || v_purchase_number || ' [' || p_purchase_id::text || ']',
      auth.uid(),
      v_business_id,
      v_branch_id
    );

  end loop;


  -- ==========================================
  -- 5. BUSCAR SALIDA DE CAJA DE ESTA COMPRA
  -- ==========================================

  select
    cm.id,
    cm.cash_session_id,
    cm.amount,
    cm.branch_id
  into v_cash_movement
  from public.cash_movements cm
  where cm.reference_id = p_purchase_id
    and cm.movement_type = 'expense'
    and cm.business_id = v_business_id
    and cm.branch_id = v_branch_id
  order by cm.created_at desc
  limit 1;


  -- ==========================================
  -- 6. DEVOLVER DINERO A CAJA
  -- ==========================================

  if found then

    select
      status,
      branch_id
    into
      v_cash_status,
      v_cash_branch_id
    from public.cash_sessions
    where id = v_cash_movement.cash_session_id
      and business_id = v_business_id
    for update;

    if not found or v_cash_status <> 'open' or v_cash_branch_id is distinct from v_branch_id then
      raise exception 'No se puede cancelar una compra pagada desde una caja cerrada; requiere conciliación de caja';
    end if;

    if v_cash_status = 'open' then

      perform public.register_cash_movement(
        v_cash_movement.cash_session_id,
        'income',
        v_cash_movement.amount,
        'Cancelación de compra ' || v_purchase_number,
        v_cash_movement.id
      );

    end if;

  end if;


  -- ==========================================
  -- 7. MARCAR COMPRA COMO CANCELADA
  -- ==========================================

  update public.purchases
  set
    status = 'cancelled',
    cancelled_by = auth.uid(),
    cancelled_at = now(),
    updated_at = now()
  where id = p_purchase_id
    and business_id = v_business_id
    and branch_id = v_branch_id;

end;
$function$;
