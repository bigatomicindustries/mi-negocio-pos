-- UD-003: authoritative read-only monetary quote; bind web authorization to exact lines, total and payment parts.
CREATE OR REPLACE FUNCTION public.quote_sale_return(p_sale_id uuid, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_business_id uuid; v_sale public.sales%rowtype; v_item jsonb; v_sale_item public.sale_items%rowtype;
  v_quantity numeric; v_already_returned numeric; v_already_refunded numeric; v_sale_refundable numeric; v_available_to_return numeric;
  v_item_subtotal numeric(12,2); v_total numeric(12,2):=0;
  v_product_sale_unit text; v_product_name text; v_item_count integer;
  v_refund_parts jsonb; v_cash_refund numeric:=0; v_remaining numeric; v_part numeric; v_method text;
  v_lines jsonb:='[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.is_active_user() then
    raise exception 'Usuario inactivo o sin autorización';
  end if;

  if not public.has_role(array['admin']) then
    raise exception
      'No tienes permisos para registrar devoluciones';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception
      'No se pudo determinar el negocio del usuario';
  end if;

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar devoluciones';
  end if;

  if p_sale_id is null then
    raise exception 'La venta es obligatoria';
  end if;

  if p_items is null
     or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception
      'Debes seleccionar al menos un producto para devolver';
  end if;

  if jsonb_array_length(p_items) > 500 then
    raise exception
      'La devolución contiene demasiados productos';
  end if;


  -- =========================
  -- BLOQUEAR VENTA
  -- =========================

  select *
  into v_sale
  from public.sales
  where id = p_sale_id
    and business_id = v_business_id
  for update;

  if not found then
    raise exception
      'La venta no existe o no pertenece a tu negocio';
  end if;

  if not public.has_branch_access(v_sale.branch_id) then
    raise exception
      'No tienes acceso a la sucursal donde se realizó esta venta';
  end if;

  if not exists (
    select 1
    from public.branches br
    where br.id = v_sale.branch_id
      and br.business_id = v_business_id
      and br.active = true
  ) then
    raise exception
      'La sucursal de la venta está inactiva';
  end if;


  -- =========================
  -- MÉTODO DE REEMBOLSO
  -- =========================

  if v_sale.payment_method not in ('cash', 'card', 'transfer', 'payment_link', 'mixed') then
    raise exception
      'El método de pago de la venta no admite devolución';
  end if;


  -- =========================
  -- VALIDAR DUPLICADOS
  -- =========================

  select count(*)
  into v_item_count
  from (
    select (value->>'sale_item_id')::uuid
    from jsonb_array_elements(p_items)
    group by (value->>'sale_item_id')::uuid
  ) x;

  if v_item_count <> jsonb_array_length(p_items) then
    raise exception
      'No puedes enviar el mismo artículo más de una vez en la devolución';
  end if;


  -- The original sale is locked above; read the monetary balance under that lock.
  select greatest(v_sale.total - coalesce(sum(sr.total), 0), 0)
    into v_sale_refundable
  from public.sale_returns sr
  where sr.sale_id = v_sale.id and sr.business_id = v_business_id;

  for v_item in
    select value
    from jsonb_array_elements(p_items)
    order by (value->>'sale_item_id')::uuid
  loop

    if nullif(v_item->>'sale_item_id', '') is null then
      raise exception
        'Cada artículo debe incluir sale_item_id';
    end if;

    if nullif(v_item->>'quantity', '') is null then
      raise exception
        'Cada artículo debe incluir quantity';
    end if;

    begin
      v_quantity := (v_item->>'quantity')::numeric;
    exception
      when others then
        raise exception 'Cantidad inválida';
    end;

    if v_quantity is null
       or v_quantity <= 0
       or v_quantity = 'NaN'::numeric
       or v_quantity = 'Infinity'::numeric
       or v_quantity = '-Infinity'::numeric then
      raise exception 'Cantidad inválida';
    end if;

    if v_quantity <> round(v_quantity, 3) then
      raise exception
        'La cantidad no puede tener más de 3 decimales';
    end if;


    -- Artículo original de la venta.
    begin
      select *
      into strict v_sale_item
      from public.sale_items
      where id = (v_item->>'sale_item_id')::uuid
        and sale_id = v_sale.id
        and business_id = v_business_id
      for update;
    exception
      when invalid_text_representation then
        raise exception 'Identificador de artículo inválido';
      when no_data_found then
        raise exception
          'El artículo no pertenece a esta venta';
    end;


    if v_sale_item.product_id is null then
      raise exception
        'El producto "%" ya no está disponible para devolver inventario',
        v_sale_item.name;
    end if;


    -- Producto actual y unidad de venta.
    select
      p.sale_unit,
      p.name
    into
      v_product_sale_unit,
      v_product_name
    from public.products p
    where p.id = v_sale_item.product_id
      and p.business_id = v_business_id;

    if not found then
      raise exception
        'El producto "%" ya no pertenece al negocio',
        v_sale_item.name;
    end if;

    if v_product_sale_unit = 'piece'
       and v_quantity <> trunc(v_quantity) then
      raise exception
        'El producto "%" se vende por pieza y requiere una cantidad entera',
        v_sale_item.name;
    end if;


    -- Cuánto se ha devuelto previamente de este sale_item.
    select coalesce(sum(sri.quantity), 0), coalesce(sum(sri.subtotal), 0)
    into v_already_returned, v_already_refunded
    from public.sale_return_items sri
    join public.sale_returns sr
      on sr.id = sri.return_id
    where sri.sale_item_id = v_sale_item.id
      and sr.business_id = v_business_id
      and sr.sale_id = v_sale.id;

    v_available_to_return :=
      v_sale_item.quantity - v_already_returned;

    if v_quantity > v_available_to_return then
      raise exception
        'No puedes devolver % unidades de "%". Disponible para devolución: %',
        v_quantity,
        v_sale_item.name,
        v_available_to_return;
    end if;


    -- AUD-002: cumulative entitlement from the actual stored line subtotal.
    -- Subtract actual historical refunds, not independently rounded quantities.
    -- The final quantity receives the exact remaining cents. Also cap by sale
    -- balance (legacy discrepancies or prior excess never cause a new overpayment).
    v_item_subtotal := least(
      greatest(round(v_sale_item.subtotal * (v_already_returned + v_quantity)
        / v_sale_item.quantity, 2) - v_already_refunded, 0),
      greatest(v_sale_item.subtotal - v_already_refunded, 0),
      greatest(v_sale_refundable - v_total, 0)
    );

    v_total :=
      round(v_total + v_item_subtotal, 2);



    v_lines:=v_lines||jsonb_build_array(jsonb_build_object('sale_item_id',v_sale_item.id,'quantity',v_quantity,'subtotal',v_item_subtotal));
  end loop;
  if v_sale.payment_method='mixed' and v_total > 0 then
    -- Return against original methods only, cash first, then card, then transfer.
    -- The locked original sale serializes partial returns.
    v_remaining:=v_total;v_refund_parts:='{}'::jsonb;
    foreach v_method in array array['cash','card','transfer'] loop
      select least(v_remaining,greatest(coalesce((v_sale.payment_parts->>v_method)::numeric,0)-
       coalesce(sum((sr.refund_parts->>v_method)::numeric),0),0)) into v_part
       from public.sale_returns sr where sr.sale_id=v_sale.id and sr.business_id=v_business_id;
      if v_part>0 then
        v_refund_parts:=v_refund_parts||jsonb_build_object(v_method,v_part);
        v_remaining:=v_remaining-v_part;
      end if;
    end loop;
    if v_remaining<>0 then raise exception 'El reembolso excede las partidas originales'; end if;
    v_cash_refund:=coalesce((v_refund_parts->>'cash')::numeric,0);
  elsif v_sale.payment_method='cash' then v_cash_refund:=v_total;
  end if;

  return jsonb_build_object('sale_id',v_sale.id,'payment_method',v_sale.payment_method,'lines',v_lines,'total',v_total,'refund_parts',v_refund_parts);
end;
$function$;
revoke all on function public.quote_sale_return(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.quote_sale_return(uuid,jsonb) to authenticated,service_role;

CREATE OR REPLACE FUNCTION pos_internal.create_quoted_sale_return(p_sale_id uuid, p_items jsonb, p_request_id uuid, p_reason text, p_expected_quote jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_business_id uuid;
  v_sale public.sales%rowtype;
  v_return_id uuid := gen_random_uuid();

  v_item jsonb;
  v_sale_item public.sale_items%rowtype;

  v_quantity numeric;
  v_already_returned numeric;
  v_already_refunded numeric;
  v_sale_refundable numeric;
  v_available_to_return numeric;

  v_item_subtotal numeric(12,2);
  v_total numeric(12,2) := 0;

  v_stock_before numeric(12,3);
  v_stock_after numeric(12,3);

  v_cash_session_id uuid;
  v_cash_sales numeric(12,2) := 0;
  v_income numeric(12,2) := 0;
  v_expense numeric(12,2) := 0;
  v_available_cash numeric(12,2) := 0;

  v_product_sale_unit text;
  v_product_name text;

  v_item_count integer;
  v_existing_response jsonb;
  v_quote jsonb;
  v_refund_parts jsonb;
  v_cash_refund numeric:=0;
  v_remaining numeric;
  v_part numeric;
  v_method text;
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

  if not public.has_role(array['admin']) then
    raise exception
      'No tienes permisos para registrar devoluciones';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception
      'No se pudo determinar el negocio del usuario';
  end if;

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar devoluciones';
  end if;

  if p_request_id is null then
    raise exception 'request_id es obligatorio';
  end if;

  -- Serializa reintentos concurrentes de la misma solicitud.
  perform pg_advisory_xact_lock(
    hashtextextended(v_business_id::text || ':' || p_request_id::text, 0)
  );

  -- Si esta misma solicitud ya terminó, devolver el resultado existente
  -- sin volver a tocar inventario ni caja.
  select jsonb_build_object(
    'return_id', sr.id,
    'sale_id', sr.sale_id,
    'sale_number', s.number,
    'branch_id', sr.branch_id,
    'refund_method', sr.refund_method,
    'cash_session_id', sr.cash_session_id,
    'total', sr.total,
    'refund_parts', sr.refund_parts
  )
  into v_existing_response
  from public.sale_returns sr
  join public.sales s
    on s.id = sr.sale_id
   and s.business_id = sr.business_id
  where sr.business_id = v_business_id
    and sr.request_id = p_request_id;

  if v_existing_response is not null then
    if (v_existing_response->>'sale_id')::uuid <> p_sale_id then
      raise exception 'El request_id ya fue utilizado para otra venta';
    end if;

    return v_existing_response;
  end if;


  -- =========================
  -- VALIDAR SOLICITUD
  -- =========================

  -- Single authoritative calculation and lock; quote and commit share the same path.
  v_quote:=public.quote_sale_return(p_sale_id,p_items);
  if p_expected_quote is not null and p_expected_quote is distinct from v_quote then
    raise exception 'La cotización de devolución cambió. Consulta los saldos y autoriza una nueva cotización.';
  end if;
  select * into strict v_sale from public.sales where id=p_sale_id and business_id=v_business_id;
  v_total:=(v_quote->>'total')::numeric;
  v_refund_parts:=nullif(v_quote->'refund_parts','null'::jsonb);
  if v_sale.payment_method='mixed' then v_cash_refund:=coalesce((v_refund_parts->>'cash')::numeric,0);
  elsif v_sale.payment_method='cash' then v_cash_refund:=v_total; end if;

  insert into public.sale_returns (
    id,
    business_id,
    branch_id,
    sale_id,
    request_id,
    cash_session_id,
    refund_method,
    total,
    reason,
    user_id
  )
  values (
    v_return_id,
    v_business_id,
    v_sale.branch_id,
    v_sale.id,
    p_request_id,
    null,
    v_sale.payment_method,
    0,
    nullif(trim(p_reason), ''),
    auth.uid()
  );


  -- =========================
  -- PROCESAR ARTÍCULOS
  -- =========================

  for v_item in select value from jsonb_array_elements(v_quote->'lines') loop
    select * into strict v_sale_item from public.sale_items where id=(v_item->>'sale_item_id')::uuid and sale_id=v_sale.id and business_id=v_business_id;
    v_quantity:=(v_item->>'quantity')::numeric;
    v_item_subtotal:=(v_item->>'subtotal')::numeric;

    -- =========================
    -- BLOQUEAR INVENTARIO
    -- =========================

    insert into public.branch_inventory (
      business_id,
      branch_id,
      product_id,
      stock,
      minimum_stock
    )
    values (
      v_business_id,
      v_sale.branch_id,
      v_sale_item.product_id,
      0,
      0
    )
    on conflict (branch_id, product_id)
    do nothing;

    select bi.stock
    into v_stock_before
    from public.branch_inventory bi
    where bi.business_id = v_business_id
      and bi.branch_id = v_sale.branch_id
      and bi.product_id = v_sale_item.product_id
    for update;

    if not found then
      raise exception
        'No se pudo obtener el inventario del producto "%" en la sucursal',
        v_sale_item.name;
    end if;

    v_stock_after :=
      v_stock_before + v_quantity;


    -- =========================
    -- DETALLE DEVOLUCIÓN
    -- =========================

    insert into public.sale_return_items (
      return_id,
      sale_item_id,
      product_id,
      product_name,
      quantity,
      unit_price,
      subtotal
    )
    values (
      v_return_id,
      v_sale_item.id,
      v_sale_item.product_id,
      v_sale_item.name,
      v_quantity,
      v_sale_item.unit_price,
      v_item_subtotal
    );


    -- =========================
    -- DEVOLVER INVENTARIO
    -- =========================

    update public.branch_inventory
    set
      stock = v_stock_after,
      updated_at = now()
    where business_id = v_business_id
      and branch_id = v_sale.branch_id
      and product_id = v_sale_item.product_id;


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
      v_sale_item.product_id,
      'return',
      v_quantity,
      v_stock_before,
      v_stock_after,
      null,
      'Devolución de venta ' || coalesce(v_sale.number, v_sale.id::text),
      auth.uid(),
      v_business_id,
      v_sale.branch_id
    );

  end loop;


  -- =========================
  -- VALIDAR TOTAL
  -- =========================

  
 if v_total > 0 and v_sale.payment_method='payment_link' and
   (select coalesce(sum(total),0) from public.sale_returns where sale_id=v_sale.id)+v_total >
   (select coalesce(sum(delta),0) from pos_internal.mp_financial_events where sale_id=v_sale.id)
 then raise exception 'Confirma primero el reembolso externo de Mercado Pago'; end if;
 -- A sub-cent fraction or exhausted historical monetary balance may legitimately
  -- return inventory with zero refund; no cash or external payment is moved.


  -- =========================
  -- REEMBOLSO EN EFECTIVO
  -- =========================

  if v_cash_refund>0 then

    -- Buscar y bloquear la caja abierta actual
    -- de la misma sucursal.
    select cs.id
    into v_cash_session_id
    from public.cash_sessions cs
    where cs.business_id = v_business_id
      and cs.branch_id = v_sale.branch_id
      and cs.status = 'open'
    order by cs.opened_at desc
    limit 1
    for update;

    if v_cash_session_id is null then
      raise exception
        'No hay una caja abierta en esta sucursal para realizar el reembolso en efectivo';
    end if;


    -- Ventas en efectivo de la caja actual.
    select coalesce(
      sum(pos_internal.payment_part(s.payment_method,coalesce(s.paid_amount,0)-coalesce(s.change_due,0),s.payment_parts,'cash')),
      0
    )
    into v_cash_sales
    from public.sales s
    where s.cash_session_id = v_cash_session_id
      and s.business_id = v_business_id
      and s.branch_id = v_sale.branch_id
;


    -- Entradas manuales.
    select coalesce(sum(cm.amount), 0)
    into v_income
    from public.cash_movements cm
    where cm.cash_session_id = v_cash_session_id
      and cm.business_id = v_business_id
      and cm.branch_id = v_sale.branch_id
      and cm.movement_type = 'income';


    -- Salidas, incluyendo devoluciones anteriores.
    select coalesce(sum(cm.amount), 0)
    into v_expense
    from public.cash_movements cm
    where cm.cash_session_id = v_cash_session_id
      and cm.business_id = v_business_id
      and cm.branch_id = v_sale.branch_id
      and cm.movement_type = 'expense';


    select
      coalesce(cs.opening_amount, 0)
      + v_cash_sales
      + v_income
      - v_expense
    into v_available_cash
    from public.cash_sessions cs
    where cs.id = v_cash_session_id
      and cs.business_id = v_business_id
      and cs.branch_id = v_sale.branch_id;


    if v_cash_refund > v_available_cash then
      raise exception
        'Fondos insuficientes para realizar la devolución. Disponible en caja: $%',
        round(v_available_cash, 2);
    end if;


    insert into public.cash_movements (
      cash_session_id,
      movement_type,
      amount,
      concept,
      reference_id,
      user_id,
      business_id,
      branch_id
    )
    values (
      v_cash_session_id,
      'expense',
      v_cash_refund,
      'Devolución de venta ' || coalesce(v_sale.number, v_sale.id::text),
      v_return_id,
      auth.uid(),
      v_business_id,
      v_sale.branch_id
    );

  end if;


  -- =========================
  -- FINALIZAR DEVOLUCIÓN
  -- =========================

  update public.sale_returns
  set
    total = v_total,
    refund_parts = v_refund_parts,
    cash_session_id = v_cash_session_id
  where id = v_return_id
    and business_id = v_business_id;


  -- =========================
  -- RESPUESTA
  -- =========================

  return jsonb_build_object(
    'return_id', v_return_id,
    'sale_id', v_sale.id,
    'sale_number', v_sale.number,
    'branch_id', v_sale.branch_id,
    'refund_method', v_sale.payment_method,
    'cash_session_id', v_cash_session_id,
    'total', v_total,
    'refund_parts', v_refund_parts
  );

end;
$function$;
CREATE OR REPLACE FUNCTION public.create_sale_return(p_sale_id uuid,p_items jsonb,p_request_id uuid,p_reason text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $function$ BEGIN
  -- Compatibility for existing API callers; new web journal operations require a quote.
  return pos_internal.create_quoted_sale_return(p_sale_id,p_items,p_request_id,p_reason,null);
END; $function$;
revoke all on function pos_internal.create_quoted_sale_return(uuid,jsonb,uuid,text,jsonb) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.confirm_pos_operation(p_branch_id uuid, p_operation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   when 'sale_return' then result:=pos_internal.create_quoted_sale_return((a->>'p_sale_id')::uuid,a->'p_items',p_operation_id,a->>'p_reason',a->'p_expected_quote');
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
end $function$;
CREATE OR REPLACE FUNCTION public.prepare_pos_operation(p_kind text, p_branch_id uuid, p_subject uuid, p_operation_id uuid, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 if p_kind='sale_return' and jsonb_typeof(p_args->'p_expected_quote') is distinct from 'object' then
  raise exception using errcode='22023',message='Se requiere una cotización de devolución. Actualiza la aplicación y vuelve a intentarlo.';
 end if;
 insert into pos_internal.web_operation_recovery(business_id,operation_id,user_id,branch_id,kind,scope,args) values(b,p_operation_id,u,p_branch_id,p_kind,s,p_args) returning * into r;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $function$;
