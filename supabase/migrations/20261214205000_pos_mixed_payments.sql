-- POS-005: one sale, immutable per-method allocations; legacy single payments stay compatible.
create function pos_internal.valid_mixed_payments(p jsonb,t numeric,minimum_parts integer default 2) returns boolean
language plpgsql immutable set search_path='' as $$
declare k text; a jsonb; n numeric; s numeric:=0; c integer:=0;
begin
 if p is null or jsonb_typeof(p)<>'object' or t is null or t<=0 then return false; end if;
 for k,a in select key,value from jsonb_each(p) loop
   if k not in ('cash','card','transfer') or jsonb_typeof(a)<>'number' then return false; end if;
   n:=(a::text)::numeric;
   if n<=0 or n<>round(n,2) or n>t then return false; end if;
   s:=s+n;c:=c+1;
 end loop;
 return c>=minimum_parts and s=t;
end $$;
create function pos_internal.payment_part(method text,amount numeric,parts jsonb,target text) returns numeric
language sql immutable set search_path='' as $$
 select case when method='mixed' then coalesce((parts->>target)::numeric,0) when method=target then coalesce(amount,0) else 0 end
$$;
-- Private helpers are callable only inside the existing authorized RPCs.
revoke all on function pos_internal.valid_mixed_payments(jsonb,numeric,integer),pos_internal.payment_part(text,numeric,jsonb,text) from public,anon,authenticated;
alter table public.sales add column payment_parts jsonb;
alter table public.sales drop constraint sales_payment_method_check,
 add constraint sales_payment_method_check check(payment_method in ('cash','card','transfer','payment_link','mixed')) not valid,
 add constraint sales_mixed_parts_check check(
 case when payment_method='mixed' then pos_internal.valid_mixed_payments(payment_parts,total,2) and paid_amount=total and change_due=0
 else payment_parts is null end) not valid;
alter table public.sale_returns add column refund_parts jsonb;
alter table public.sale_returns drop constraint sale_returns_refund_method_check,
 add constraint sale_returns_refund_method_check check(refund_method in ('cash','card','transfer','payment_link','mixed')) not valid,
 add constraint returns_mixed_parts_check check(
 case when refund_method='mixed' then (total=0 and refund_parts is null) or pos_internal.valid_mixed_payments(refund_parts,total,1)
 else refund_parts is null end) not valid;
-- A constraint is also evaluated on legacy authenticated writers; allow only the
-- pure validation function (no table reads or privileged behavior).
grant usage on schema pos_internal to authenticated;
grant execute on function pos_internal.valid_mixed_payments(jsonb,numeric,integer) to authenticated;
CREATE OR REPLACE FUNCTION public.sync_offline_cash_session_close(p_cash_session_id uuid, p_closing_amount numeric, p_closed_at timestamp with time zone)
 RETURNS cash_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_session public.cash_sessions%rowtype;
    v_business_id uuid;
    v_branch_id uuid;

    v_cash_sales numeric := 0;
    v_income numeric := 0;
    v_expense numeric := 0;

    v_expected numeric := 0;
    v_difference numeric := 0;
begin

    if auth.uid() is null then
        raise exception 'Usuario no autenticado';
    end if;

    if not public.is_active_user() then
        raise exception 'Usuario inactivo';
    end if;

    v_business_id := public.current_business_id();

    if v_business_id is null then
        raise exception
            'No se pudo determinar el negocio del usuario';
    end if;

    if not public.has_operational_subscription() then
        raise exception
            'La suscripción del negocio no permite realizar operaciones de caja';
    end if;

    if p_cash_session_id is null then
        raise exception
            'El identificador de la sesión de caja es obligatorio';
    end if;

    if p_closing_amount is null
       or p_closing_amount < 0 then
        raise exception
            'El efectivo contado no puede ser negativo';
    end if;

    if p_closed_at is null then
        raise exception
            'La fecha de cierre es obligatoria';
    end if;

    /*
     * Obtener y bloquear la sesión.
     */
    select *
    into v_session
    from public.cash_sessions
    where id = p_cash_session_id
      and business_id = v_business_id
    for update;

    if not found then
        raise exception
            'La sesión de caja no existe o no pertenece a tu negocio';
    end if;

    v_branch_id := v_session.branch_id;

    if v_branch_id is null then
        raise exception
            'La sesión de caja no tiene una sucursal asignada';
    end if;

    if not public.has_branch_access(v_branch_id) then
        raise exception
            'No tienes acceso a la sucursal de esta caja';
    end if;

    /*
     * IDEMPOTENCIA DEL CIERRE.
     *
     * Si ya está cerrada, un reintento con el mismo
     * efectivo contado se considera exitoso.
     *
     * Si intenta cerrarla nuevamente con otra cantidad,
     * rechazamos la operación.
     */
    if v_session.status = 'closed' then

        if v_session.closing_amount = p_closing_amount then
            return v_session;
        end if;

        raise exception
            'La caja ya está cerrada con un efectivo contado diferente';
    end if;

    if v_session.status <> 'open' then
        raise exception
            'El estado de la sesión de caja no permite cerrarla';
    end if;

    /*
     * Ventas en efectivo que realmente llegaron
     * al servidor para esta sesión.
     */
    select coalesce(
        sum(pos_internal.payment_part(payment_method,coalesce(paid_amount,0)-coalesce(change_due,0),payment_parts,'cash')),
        0
    )
    into v_cash_sales
    from public.sales
    where cash_session_id = p_cash_session_id
      and business_id = v_business_id
      and branch_id = v_branch_id
      ;

    /*
     * Entradas de efectivo.
     */
    select coalesce(sum(amount), 0)
    into v_income
    from public.cash_movements
    where cash_session_id = p_cash_session_id
      and business_id = v_business_id
      and branch_id = v_branch_id
      and movement_type = 'income';

    /*
     * Salidas de efectivo.
     *
     * Aquí también quedan reflejadas las devoluciones
     * en efectivo que crean un cash movement de expense.
     */
    select coalesce(sum(amount), 0)
    into v_expense
    from public.cash_movements
    where cash_session_id = p_cash_session_id
      and business_id = v_business_id
      and branch_id = v_branch_id
      and movement_type = 'expense';

    /*
     * Supabase es la autoridad financiera final.
     *
     * No utilizamos expected_amount ni difference
     * calculados por Android.
     */
    v_expected :=
        coalesce(v_session.opening_amount, 0)
        + v_cash_sales
        + v_income
        - v_expense;

    v_difference :=
        p_closing_amount
        - v_expected;

    update public.cash_sessions
    set
        closed_at = p_closed_at,
        closing_amount = p_closing_amount,
        expected_amount = v_expected,
        difference = v_difference,
        status = 'closed',
        closed_by = auth.uid()
    where id = p_cash_session_id
      and business_id = v_business_id
      and branch_id = v_branch_id
      and status = 'open'
    returning *
    into v_session;

    if not found then
        raise exception
            'No se pudo cerrar la sesión de caja';
    end if;

    return v_session;

end;
$function$;

CREATE OR REPLACE FUNCTION public.close_cash_session(p_cash_session_id uuid, p_closing_amount numeric)
 RETURNS cash_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_session public.cash_sessions%rowtype;
  v_business_id uuid;
  v_branch_id uuid;

  v_cash_sales numeric := 0;
  v_income numeric := 0;
  v_expense numeric := 0;

  v_expected numeric := 0;
  v_difference numeric := 0;
begin

  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.is_active_user() then
    raise exception 'Usuario inactivo';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception 'No se pudo determinar el negocio del usuario';
  end if;

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar operaciones de caja';
  end if;

  if p_closing_amount is null or p_closing_amount < 0 then
    raise exception 'El efectivo contado no puede ser negativo';
  end if;

  -- Obtener y bloquear la sesión.
  select *
  into v_session
  from public.cash_sessions
  where id = p_cash_session_id
    and business_id = v_business_id
  for update;

  if not found then
    raise exception
      'La sesión de caja no existe o no pertenece a tu negocio';
  end if;

  if v_session.status <> 'open' then
    raise exception 'La caja ya está cerrada';
  end if;

  v_branch_id := v_session.branch_id;

  if v_branch_id is null then
    raise exception
      'La sesión de caja no tiene una sucursal asignada';
  end if;

  -- El usuario debe tener acceso a la sucursal de esta caja.
  if not public.has_branch_access(v_branch_id) then
    raise exception
      'No tienes acceso a la sucursal de esta caja';
  end if;

  -- Ventas en efectivo de esta caja y sucursal.
  select coalesce(
    sum(pos_internal.payment_part(payment_method,coalesce(paid_amount,0)-coalesce(change_due,0),payment_parts,'cash')),
    0
  )
  into v_cash_sales
  from public.sales
  where cash_session_id = p_cash_session_id
    and business_id = v_business_id
    and branch_id = v_branch_id
    ;

  -- Entradas de esta caja y sucursal.
  select coalesce(sum(amount), 0)
  into v_income
  from public.cash_movements
  where cash_session_id = p_cash_session_id
    and business_id = v_business_id
    and branch_id = v_branch_id
    and movement_type = 'income';

  -- Salidas de esta caja y sucursal.
  select coalesce(sum(amount), 0)
  into v_expense
  from public.cash_movements
  where cash_session_id = p_cash_session_id
    and business_id = v_business_id
    and branch_id = v_branch_id
    and movement_type = 'expense';

  v_expected :=
    coalesce(v_session.opening_amount, 0)
    + v_cash_sales
    + v_income
    - v_expense;

  v_difference :=
    p_closing_amount - v_expected;

  update public.cash_sessions
  set
    closed_at = now(),
    closing_amount = p_closing_amount,
    expected_amount = v_expected,
    difference = v_difference,
    status = 'closed',
    closed_by = auth.uid()
  where id = p_cash_session_id
    and business_id = v_business_id
    and branch_id = v_branch_id
  returning *
  into v_session;

  return v_session;

end;
$function$;

CREATE OR REPLACE FUNCTION public.register_cash_movement(p_cash_session_id uuid, p_movement_type text, p_amount numeric, p_concept text, p_reference_id uuid DEFAULT NULL::uuid)
 RETURNS cash_movements
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_session public.cash_sessions%rowtype;
  v_business_id uuid;
  v_branch_id uuid;

  v_cash_sales numeric := 0;
  v_income numeric := 0;
  v_expense numeric := 0;
  v_available numeric := 0;

  v_movement public.cash_movements%rowtype;
begin

  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  if not public.is_active_user() then
    raise exception 'Usuario inactivo';
  end if;

  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception 'No se pudo determinar el negocio del usuario';
  end if;

  if not public.has_operational_subscription() then
    raise exception
      'La suscripción del negocio no permite realizar operaciones de caja';
  end if;

  if p_movement_type not in ('income', 'expense') then
    raise exception 'Tipo de movimiento no válido';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'El monto debe ser mayor a cero';
  end if;

  if nullif(trim(p_concept), '') is null then
    raise exception 'El concepto es obligatorio';
  end if;

  -- Obtener y bloquear la caja.
  select *
  into v_session
  from public.cash_sessions
  where id = p_cash_session_id
    and business_id = v_business_id
  for update;

  if not found then
    raise exception
      'La sesión de caja no existe o no pertenece a tu negocio';
  end if;

  if v_session.status <> 'open' then
    raise exception 'La caja está cerrada';
  end if;

  v_branch_id := v_session.branch_id;

  if v_branch_id is null then
    raise exception
      'La sesión de caja no tiene una sucursal asignada';
  end if;

  -- El usuario debe tener acceso a la sucursal de la caja.
  if not public.has_branch_access(v_branch_id) then
    raise exception
      'No tienes acceso a la sucursal de esta caja';
  end if;

  -- Ventas en efectivo de esta caja.
  select coalesce(
    sum(pos_internal.payment_part(payment_method,coalesce(paid_amount,0)-coalesce(change_due,0),payment_parts,'cash')),
    0
  )
  into v_cash_sales
  from public.sales
  where cash_session_id = p_cash_session_id
    and business_id = v_business_id
    and branch_id = v_branch_id
    ;

  -- Entradas manuales de esta caja.
  select coalesce(sum(amount), 0)
  into v_income
  from public.cash_movements
  where cash_session_id = p_cash_session_id
    and business_id = v_business_id
    and branch_id = v_branch_id
    and movement_type = 'income';

  -- Salidas manuales de esta caja.
  select coalesce(sum(amount), 0)
  into v_expense
  from public.cash_movements
  where cash_session_id = p_cash_session_id
    and business_id = v_business_id
    and branch_id = v_branch_id
    and movement_type = 'expense';

  v_available :=
    coalesce(v_session.opening_amount, 0)
    + v_cash_sales
    + v_income
    - v_expense;

  if p_movement_type = 'expense'
     and p_amount > v_available then
    raise exception
      'Fondos insuficientes. Disponible en caja: $%',
      round(v_available, 2);
  end if;

  -- El movimiento hereda la sucursal de la caja.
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
    p_cash_session_id,
    p_movement_type,
    p_amount,
    trim(p_concept),
    p_reference_id,
    auth.uid(),
    v_business_id,
    v_branch_id
  )
  returning *
  into v_movement;

  return v_movement;

end;
$function$;

CREATE OR REPLACE FUNCTION public.get_sale_return_details(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_user_id uuid;
  v_business_id uuid;
  v_role text;

  v_sale public.sales%rowtype;
  v_branch_active boolean;

  v_items jsonb;
  v_total_returned numeric(12,2);
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'No autenticado';
  end if;

  select
    p.business_id,
    p.role
  into
    v_business_id,
    v_role
  from public.profiles p
  where p.id = v_user_id
    and p.active = true;

  if v_business_id is null then
    raise exception 'Usuario o negocio no válido';
  end if;

  if v_role <> 'admin' then
    raise exception 'No tienes permisos para consultar devoluciones';
  end if;

  select s.*
  into v_sale
  from public.sales s
  where s.id = p_sale_id
    and s.business_id = v_business_id;

  if not found then
    raise exception 'Venta no encontrada';
  end if;

  if not public.has_branch_history_access(v_sale.branch_id) then
    raise exception 'No tienes acceso al historial de esta sucursal';
  end if;

  select b.active
  into v_branch_active
  from public.branches b
  where b.id = v_sale.branch_id
    and b.business_id = v_business_id;

  if v_branch_active is null then
    raise exception 'Sucursal no encontrada';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'sale_item_id', x.sale_item_id,
        'product_id', x.product_id,
        'product_name', x.product_name,
        'sale_unit', x.sale_unit,
        'sold_quantity', x.sold_quantity,
        'returned_quantity', x.returned_quantity,
        'available_quantity', x.available_quantity,
        'unit_price', x.unit_price,
        'available_amount',
          round(x.unit_price * x.available_quantity, 2),
        'returnable',
          (
            x.product_id is not null
            and x.product_exists = true
            and x.available_quantity > 0
          )
      )
      order by x.product_name, x.sale_item_id
    ),
    '[]'::jsonb
  )
  into v_items
  from (
    select
      si.id as sale_item_id,
      si.product_id,
      si.name as product_name,

      coalesce(pr.sale_unit, 'piece') as sale_unit,

      si.quantity::numeric as sold_quantity,

      coalesce(
        (
          select sum(sri.quantity)
          from public.sale_return_items sri
          join public.sale_returns sr
            on sr.id = sri.return_id
          where sri.sale_item_id = si.id
            and sr.business_id = v_business_id
        ),
        0
      )::numeric as returned_quantity,

      greatest(
        si.quantity -
        coalesce(
          (
            select sum(sri.quantity)
            from public.sale_return_items sri
            join public.sale_returns sr
              on sr.id = sri.return_id
            where sri.sale_item_id = si.id
              and sr.business_id = v_business_id
          ),
          0
        ),
        0
      )::numeric as available_quantity,

      si.unit_price::numeric as unit_price,

      (pr.id is not null) as product_exists

    from public.sale_items si
    left join public.products pr
      on pr.id = si.product_id
     and pr.business_id = v_business_id
    where si.sale_id = v_sale.id
      and si.business_id = v_business_id
  ) x;

  select coalesce(sum(sr.total), 0)
  into v_total_returned
  from public.sale_returns sr
  where sr.sale_id = v_sale.id
    and sr.business_id = v_business_id;

  return jsonb_build_object(
    'sale_id', v_sale.id,
    'sale_number', v_sale.number,
    'branch_id', v_sale.branch_id,
    'branch_active', v_branch_active,
    'payment_method', v_sale.payment_method,
    'sale_total', v_sale.total,
    'payment_parts',v_sale.payment_parts,
    'refunded_parts',case when v_sale.payment_method='mixed' then (select jsonb_build_object('cash',coalesce(sum((refund_parts->>'cash')::numeric),0),'card',coalesce(sum((refund_parts->>'card')::numeric),0),'transfer',coalesce(sum((refund_parts->>'transfer')::numeric),0)) from public.sale_returns where sale_id=v_sale.id) else null end,
    'total_refunded', v_total_returned,
    'remaining_refundable_amount',
      greatest(v_sale.total - v_total_returned, 0),
    'can_create_return',
      (
        v_branch_active = true
        and public.has_branch_access(v_sale.branch_id)
        and exists (
          select 1
          from public.sale_items si
          where si.sale_id = v_sale.id
            and si.business_id = v_business_id
            and si.product_id is not null
            and exists (
              select 1
              from public.products pr
              where pr.id = si.product_id
                and pr.business_id = v_business_id
            )
            and si.quantity >
              coalesce(
                (
                  select sum(sri.quantity)
                  from public.sale_return_items sri
                  join public.sale_returns sr
                    on sr.id = sri.return_id
                  where sri.sale_item_id = si.id
                    and sr.business_id = v_business_id
                ),
                0
              )
        )
      ),
    'items', v_items
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_mobile_cash_close(p_device_id uuid, p_local_session_id text, p_closing_amount numeric, p_closed_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_device public.pos_devices%ROWTYPE;
  v_session public.cash_sessions%ROWTYPE;
  v_expected numeric;
BEGIN
  SELECT * INTO v_device
  FROM public.pos_devices
  WHERE id = p_device_id
    AND status = 'active'
    AND revoked_at IS NULL
    AND linked_at IS NOT NULL
    AND public_key IS NOT NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dispositivo no autorizado';
  END IF;

  IF p_local_session_id IS NULL
    OR length(p_local_session_id) NOT BETWEEN 1 AND 128
    OR p_closing_amount IS NULL OR p_closing_amount < 0
    OR p_closed_at IS NULL
  THEN
    RAISE EXCEPTION 'Cierre de caja inválido';
  END IF;

  SELECT cs.* INTO v_session
  FROM public.cash_sessions cs
  JOIN public.pos_mobile_cash_session_links l
    ON l.cash_session_id = cs.id
  WHERE l.device_id = p_device_id
    AND l.local_session_id = p_local_session_id
    AND l.business_id = v_device.business_id
    AND l.branch_id = v_device.branch_id
    AND cs.business_id = v_device.business_id
    AND cs.branch_id = v_device.branch_id
  FOR UPDATE OF cs;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesión de caja no sincronizada';
  END IF;

  IF v_session.status = 'closed' THEN
    -- Una caja histórica se importa cerrada pero
    -- todavía no tiene importes finales.
    IF v_session.closing_amount IS NULL
       AND v_session.expected_amount IS NULL
       AND v_session.difference IS NULL
    THEN
      IF v_session.closed_at IS DISTINCT FROM p_closed_at THEN
        RAISE EXCEPTION
          'La fecha del cierre histórico no coincide';
      END IF;

      -- Continuar para calcular el corte después
      -- de importar las ventas y movimientos.
    ELSE
      IF v_session.closing_amount IS DISTINCT FROM p_closing_amount
         OR v_session.closed_at IS DISTINCT FROM p_closed_at
      THEN
        RAISE EXCEPTION
          'La caja ya fue cerrada con datos diferentes';
      END IF;

      RETURN v_session.id;
    END IF;
  END IF;

  IF p_closed_at < v_session.opened_at THEN
    RAISE EXCEPTION 'Fecha de cierre inválida';
  END IF;

  -- Calcular efectivo esperado con ventas y movimientos.
  SELECT
    v_session.opening_amount
    + COALESCE((
        SELECT sum(
          CASE
            WHEN cm.movement_type = 'income'
            THEN cm.amount
            ELSE -cm.amount
          END
        )
        FROM public.cash_movements cm
        WHERE cm.cash_session_id = v_session.id
      ), 0)
    + COALESCE((
        SELECT sum(pos_internal.payment_part(s.payment_method,s.total,s.payment_parts,'cash'))
        FROM public.sales s
        WHERE s.cash_session_id = v_session.id

      ), 0)
  INTO v_expected;

  UPDATE public.cash_sessions
  SET status = 'closed',
      closed_at = p_closed_at,
      closing_amount = p_closing_amount,
      expected_amount = v_expected,
      difference = p_closing_amount - v_expected
  WHERE id = v_session.id;

  RETURN v_session.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_pos_cash_summary(p_cash_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.cash_sessions%rowtype;
  v_business uuid;
  v_sales jsonb;
  v_income numeric;
  v_expense numeric;
  v_cost numeric := 0;
  v_expected numeric;
begin
  if auth.uid() is null or not coalesce(public.is_active_user(), false) then
    raise exception 'Usuario no autorizado' using errcode = '42501';
  end if;
  v_business := public.current_business_id();
  select * into v_session from public.cash_sessions
    where id = p_cash_session_id and business_id = v_business;
  if not found or v_session.branch_id is null or not coalesce(public.has_branch_history_access(v_session.branch_id), false) then
    raise exception 'Sesión de caja no autorizada' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'count', count(*), 'income', coalesce(sum(total),0),
    'cash_count', count(*) filter (where pos_internal.payment_part(payment_method,total,payment_parts,'cash')>0 or payment_method='cash'),
    'card_count', count(*) filter (where pos_internal.payment_part(payment_method,total,payment_parts,'card')>0 or payment_method='card'),
    'transfer_count', count(*) filter (where pos_internal.payment_part(payment_method,total,payment_parts,'transfer')>0 or payment_method='transfer'),
    'cash_total', coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'cash')),0),
    'card_total', coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'card')),0),
    'transfer_total', coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'transfer')),0),
    'received', coalesce(sum(pos_internal.payment_part(payment_method,paid_amount,payment_parts,'cash')),0),
    'change', coalesce(sum(change_due) filter (where payment_method='cash'),0),
    'cash_net', coalesce(sum(pos_internal.payment_part(payment_method,coalesce(paid_amount,0)-coalesce(change_due,0),payment_parts,'cash')),0),
    'average_ticket', coalesce(avg(coalesce(total,0)),0)
  ) into v_sales from public.sales
  where cash_session_id=p_cash_session_id and business_id=v_business and branch_id=v_session.branch_id;

  select coalesce(sum(amount) filter (where movement_type='income'),0),
         coalesce(sum(amount) filter (where movement_type='expense'),0)
  into v_income,v_expense from public.cash_movements
  where cash_session_id=p_cash_session_id and business_id=v_business and branch_id=v_session.branch_id;

  if coalesce(public.has_role(array['admin','manager']),false) then
    select coalesce(sum(si.unit_cost*si.quantity),0) into v_cost
    from public.sale_items si join public.sales s on s.id=si.sale_id and s.business_id=si.business_id
    where s.cash_session_id=p_cash_session_id and s.business_id=v_business and s.branch_id=v_session.branch_id;
  end if;
  v_expected := coalesce(v_session.opening_amount,0)+(v_sales->>'cash_net')::numeric+v_income-v_expense;
  return v_sales || jsonb_build_object('entries',v_income,'expenses',v_expense,'expected',v_expected,
    'cost',v_cost,'gross_profit',case when coalesce(public.has_role(array['admin','manager']),false) then (v_sales->>'income')::numeric-v_cost else 0 end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_pos_reports(p_from date, p_to date, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_business uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false)
    OR NOT coalesce(public.has_role(ARRAY['admin','manager']),false) THEN
    RAISE EXCEPTION 'No tienes permiso para consultar reportes' USING ERRCODE='42501';
  END IF;
  v_business := public.current_business_id();
  IF v_business IS NULL THEN RAISE EXCEPTION 'Negocio no autorizado' USING ERRCODE='42501'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to-p_from > 365
    OR p_to > (now() AT TIME ZONE 'America/Mexico_City')::date THEN
    RAISE EXCEPTION 'Selecciona un periodo válido de hasta 366 días, sin fechas futuras' USING ERRCODE='22023';
  END IF;
  IF p_branch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id=p_branch_id AND b.business_id=v_business
      AND public.has_branch_history_access(b.id)
  ) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  v_start := p_from::timestamp AT TIME ZONE 'America/Mexico_City';
  v_end := (p_to+1)::timestamp AT TIME ZONE 'America/Mexico_City';
  WITH scope AS MATERIALIZED (
    SELECT b.id,b.name FROM public.branches b WHERE b.business_id=v_business
      AND public.has_branch_history_access(b.id) AND (p_branch_id IS NULL OR b.id=p_branch_id)
  ), sold AS MATERIALIZED (
    SELECT s.* FROM public.sales s JOIN scope b ON b.id=s.branch_id
    WHERE s.business_id=v_business AND s.created_at>=v_start AND s.created_at<v_end
  ), returned AS MATERIALIZED (
    SELECT r.*, s.user_id AS seller_id
    FROM public.sale_returns r JOIN scope b ON b.id=r.branch_id
    JOIN public.sales s ON s.id=r.sale_id AND s.business_id=v_business AND s.branch_id=r.branch_id
    WHERE r.business_id=v_business AND r.created_at>=v_start AND r.created_at<v_end
  ), financial AS MATERIALIZED (
    SELECT a.* FROM pos_internal.mp_report_adjustments a JOIN scope b ON b.id=a.branch_id
    WHERE a.business_id=v_business AND a.created_at>=v_start AND a.created_at<v_end
  ), events AS MATERIALIZED (
    SELECT created_at,branch_id,user_id,total AS amount,1 AS tickets,0::numeric AS refunded FROM sold
    UNION ALL SELECT created_at,branch_id,seller_id,-total,0,total FROM returned
    UNION ALL SELECT created_at,branch_id,user_id,-amount,0,amount FROM financial
  ), lines AS MATERIALIZED (
    SELECT i.product_id,i.name,coalesce(i.sale_unit,'piece') AS unit,i.quantity AS qty,
      i.subtotal AS revenue,i.quantity*i.unit_cost AS cost,false AS is_return
    FROM public.sale_items i JOIN sold s ON s.id=i.sale_id WHERE i.business_id=v_business
    UNION ALL
    SELECT i.product_id,i.name,coalesce(i.sale_unit,'piece'),-ri.quantity,-ri.subtotal,-ri.quantity*i.unit_cost,true
    FROM public.sale_return_items ri JOIN returned r ON r.id=ri.return_id
    JOIN public.sale_items i ON i.id=ri.sale_item_id AND i.sale_id=r.sale_id AND i.business_id=v_business
  ), products AS (
    SELECT l.product_id,coalesce(max(p.name),max(l.name)) AS name,l.unit,
      sum(qty) AS quantity,sum(revenue) AS net,sum(cost) AS cost,sum(revenue-cost) AS profit
    FROM lines l LEFT JOIN public.products p ON p.id=l.product_id AND p.business_id=v_business
    GROUP BY l.product_id,CASE WHEN l.product_id IS NULL THEN l.name ELSE '' END,l.unit
  ), inventory AS MATERIALIZED (
    SELECT i.branch_id,i.product_id,i.stock,p.cost_price
    FROM public.branch_inventory i JOIN scope b ON b.id=i.branch_id
    JOIN public.products p ON p.id=i.product_id AND p.business_id=v_business
    WHERE i.business_id=v_business
  ), movement_delta AS (
    SELECT m.branch_id,m.product_id,
      sum(m.stock_after-m.stock_before) FILTER (WHERE m.created_at>=v_start) AS since_start,
      sum(m.stock_after-m.stock_before) FILTER (WHERE m.created_at>=v_end) AS since_end
    FROM public.inventory_movements m JOIN scope b ON b.id=m.branch_id
    WHERE m.business_id=v_business AND m.created_at>=v_start GROUP BY m.branch_id,m.product_id
  ), stock_values AS (
    SELECT coalesce(sum(i.stock*i.cost_price),0) AS current_value,
      coalesce(sum(((i.stock-coalesce(m.since_start,0))+(i.stock-coalesce(m.since_end,0)))/2*i.cost_price),0) AS average_value,
      count(*) FILTER (WHERE i.stock-coalesce(m.since_start,0)<0 OR i.stock-coalesce(m.since_end,0)<0) AS invalid_history
    FROM inventory i LEFT JOIN movement_delta m ON m.branch_id=i.branch_id AND m.product_id=i.product_id
  ), loss AS (
    SELECT count(*) AS movements,coalesce(sum((m.stock_before-m.stock_after)*p.cost_price),0) AS amount
    FROM public.inventory_movements m JOIN scope b ON b.id=m.branch_id
    LEFT JOIN public.products p ON p.id=m.product_id AND p.business_id=v_business
    WHERE m.business_id=v_business AND m.created_at>=v_start AND m.created_at<v_end
      AND m.movement_type='adjustment' AND m.stock_after<m.stock_before
  ), drawer AS (
    SELECT coalesce(sum(m.amount) FILTER(WHERE m.movement_type='income'),0) AS entries,
      coalesce(sum(m.amount) FILTER(WHERE m.movement_type='expense'),0) AS exits
    FROM public.cash_movements m JOIN scope b ON b.id=m.branch_id
    WHERE m.business_id=v_business AND m.created_at>=v_start AND m.created_at<v_end
  ), discrepancy AS (
    SELECT coalesce(sum(-c.difference) FILTER(WHERE c.difference<0),0) AS shortages,
      coalesce(sum(c.difference) FILTER(WHERE c.difference>0),0) AS overages
    FROM public.cash_sessions c JOIN scope b ON b.id=c.branch_id
    WHERE c.business_id=v_business AND c.status='closed' AND c.closed_at>=v_start AND c.closed_at<v_end
  ), totals AS (
    SELECT coalesce(sum(amount),0) AS net,coalesce(sum(tickets),0) AS tickets,
      coalesce(sum(refunded),0) AS refunds FROM events
  ), costs AS (SELECT coalesce(sum(cost),0) AS cost,coalesce(sum(revenue),0) AS line_net,
    coalesce(sum(cost) FILTER(WHERE NOT is_return),0) AS sales_cost,
    -coalesce(sum(cost) FILTER(WHERE is_return),0) AS returned_cost FROM lines),
  by_day AS (
    SELECT (created_at AT TIME ZONE 'America/Mexico_City')::date AS day,sum(amount) AS net,sum(tickets) AS tickets
    FROM events GROUP BY 1
  ), by_hour AS (
    SELECT extract(hour FROM created_at AT TIME ZONE 'America/Mexico_City')::int AS hour,
      sum(total) AS sales,count(*) AS tickets FROM sold GROUP BY 1
  ), by_employee AS (
    SELECT e.user_id,coalesce(max(p.full_name),'Sin usuario') AS name,sum(e.amount) AS net,sum(e.tickets) AS tickets,sum(e.refunded) AS refunds
    FROM events e LEFT JOIN public.profiles p ON p.id=e.user_id AND p.business_id=v_business GROUP BY e.user_id
  ), by_branch AS (
    SELECT b.id,b.name,coalesce(sum(e.amount),0) AS net,coalesce(sum(e.tickets),0) AS tickets,coalesce(sum(e.refunded),0) AS refunds
    FROM scope b LEFT JOIN events e ON e.branch_id=b.id GROUP BY b.id,b.name
  ), payments AS (
    SELECT method,coalesce(sum(amount),0) AS net FROM (
      SELECT payment_method AS method,total AS amount FROM sold WHERE payment_method<>'mixed'
      UNION ALL SELECT part.key,(part.value::text)::numeric FROM sold CROSS JOIN LATERAL jsonb_each(payment_parts) part WHERE payment_method='mixed'
      UNION ALL SELECT refund_method,-total FROM returned WHERE refund_method<>'mixed'
      UNION ALL SELECT part.key,-(part.value::text)::numeric FROM returned CROSS JOIN LATERAL jsonb_each(refund_parts) part WHERE refund_method='mixed'
      UNION ALL SELECT payment_method,-amount FROM financial
    ) t GROUP BY method
  )
  SELECT jsonb_build_object(
    'summary',jsonb_build_object('net',t.net,'tickets',t.tickets,'refunds',t.refunds,
      'gross_sales',t.net+t.refunds,'discounts',(SELECT coalesce(sum(discount),0) FROM sold),
      'sales_before_discounts',(SELECT coalesce(sum(subtotal),0) FROM sold),
      'sales_cost',c.sales_cost,'returned_cost',c.returned_cost,
      'sales_reconciliation_difference',(SELECT coalesce(sum(subtotal),0)-coalesce(sum(discount),0)-coalesce(sum(total),0) FROM sold),
      'average_ticket',CASE WHEN t.tickets>0 THEN (t.net+t.refunds)/t.tickets ELSE 0 END,
      'cost',c.cost,'gross_profit',t.net-c.cost,'profit_after_losses',t.net-c.cost-l.amount-d.shortages,
      'inventory_value',sv.current_value,'average_inventory_value',sv.average_value,
      'rotation',CASE WHEN sv.average_value>0 AND sv.invalid_history=0 AND c.cost>=0 THEN c.cost/sv.average_value ELSE NULL END,
      'losses',l.amount,'loss_movements',l.movements,'cash_shortages',d.shortages,'cash_overages',d.overages,
      'return_count',(SELECT count(*) FROM returned),'line_difference',t.net-c.line_net+(SELECT coalesce(sum(amount),0) FROM financial),
      'mp_financial_adjustments',(SELECT coalesce(sum(amount),0) FROM financial)),
    'daily',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',g.day::date,'net',coalesce(b.net,0),'tickets',coalesce(b.tickets,0)) ORDER BY g.day),'[]'::jsonb)
      FROM generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') g(day) LEFT JOIN by_day b ON b.day=g.day::date),
    'hourly',(SELECT jsonb_agg(jsonb_build_object('hour',h,'sales',coalesce(b.sales,0),'tickets',coalesce(b.tickets,0)) ORDER BY h)
      FROM generate_series(0,23) h LEFT JOIN by_hour b ON b.hour=h),
    'products',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.net DESC,p.name),'[]'::jsonb) FROM (SELECT * FROM products ORDER BY net DESC,name LIMIT 100) p),
    'quantity_products',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.unit,p.quantity DESC,p.name),'[]'::jsonb)
      FROM (SELECT q.* FROM (SELECT products.*,row_number() OVER(PARTITION BY unit ORDER BY quantity DESC,name,product_id) AS rank FROM products) q WHERE q.rank<=100) p),
    'profit_products',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.profit DESC,p.name),'[]'::jsonb) FROM (SELECT * FROM products ORDER BY profit DESC,name LIMIT 100) p),
    'employees',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.net DESC,e.name),'[]'::jsonb) FROM by_employee e),
    'branches',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.net DESC,b.name),'[]'::jsonb) FROM by_branch b),
    'cash',jsonb_build_object('sales_cash',(SELECT coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'cash')),0) FROM sold),
      'entries',dr.entries,'exits',dr.exits,
      'net_cash',(SELECT coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'cash')),0) FROM sold)+dr.entries-dr.exits,
      'card_net',coalesce((SELECT net FROM payments WHERE method='card'),0),
      'transfer_net',coalesce((SELECT net FROM payments WHERE method='transfer'),0),
      'payment_link_net',coalesce((SELECT net FROM payments WHERE method='payment_link'),0)),
    'timezone','America/Mexico_City'
  ) INTO v_result FROM totals t CROSS JOIN costs c CROSS JOIN stock_values sv CROSS JOIN loss l CROSS JOIN drawer dr CROSS JOIN discrepancy d;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_pos_dashboard(p_branch_id uuid, p_all boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_business uuid;
  v_admin boolean;
  v_tz text;
  v_day date;
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
  v_business:=public.current_business_id();
  v_admin:=coalesce(public.has_role(ARRAY['admin','manager']),false);
  IF v_business IS NULL OR NOT coalesce(public.has_branch_access(p_branch_id),false)
    OR NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_branch_id AND b.business_id=v_business AND b.active)
    OR (coalesce(p_all,false) AND NOT v_admin) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  SELECT b.timezone INTO v_tz FROM public.businesses b WHERE b.id=v_business;
  IF v_tz IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name=v_tz) THEN v_tz:='America/Mexico_City'; END IF;
  v_day:=(now() AT TIME ZONE v_tz)::date;
  v_start:=v_day::timestamp AT TIME ZONE v_tz;
  v_end:=(v_day+1)::timestamp AT TIME ZONE v_tz;
  WITH scope AS MATERIALIZED (
    SELECT b.id,b.name FROM public.branches b WHERE b.business_id=v_business AND b.active
      AND public.has_branch_access(b.id) AND (coalesce(p_all,false) OR b.id=p_branch_id)
  ), today_sales AS MATERIALIZED (
    SELECT s.id,s.number,s.subtotal,s.discount,s.total,s.paid_amount,s.change_due,s.payment_method,s.payment_parts,s.created_at,s.cash_session_id,s.user_id,s.branch_id
    FROM public.sales s JOIN scope b ON b.id=s.branch_id
    WHERE s.business_id=v_business AND s.created_at>=v_start AND s.created_at<v_end
  ), today_returns AS MATERIALIZED (
    SELECT r.id,r.sale_id,r.total
    FROM public.sale_returns r JOIN scope b ON b.id=r.branch_id
    JOIN public.sales s ON s.id=r.sale_id AND s.business_id=v_business AND s.branch_id=r.branch_id
    WHERE r.business_id=v_business AND r.created_at>=v_start AND r.created_at<v_end
    UNION ALL
    SELECT NULL::uuid,a.sale_id,a.amount FROM pos_internal.mp_report_adjustments a JOIN scope b ON b.id=a.branch_id
    WHERE a.business_id=v_business AND a.created_at>=v_start AND a.created_at<v_end
  ), totals AS (
    SELECT count(*) AS count,coalesce(sum(subtotal),0) AS gross_sales,
      coalesce(sum(discount),0) AS discounts,coalesce(sum(total),0) AS income,
      coalesce(avg(total),0) AS average_ticket FROM today_sales
  ), refund_totals AS (
    SELECT count(id) AS count,coalesce(sum(total),0) AS amount FROM today_returns
  ), returned_costs AS (
    SELECT coalesce(sum(ri.quantity*i.unit_cost),0) AS cost
    FROM today_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id
    JOIN public.sale_items i ON i.id=ri.sale_item_id AND i.sale_id=r.sale_id AND i.business_id=v_business
    WHERE v_admin
  ), costs AS (
    SELECT coalesce(sum(i.unit_cost*i.quantity),0) AS cost FROM public.sale_items i JOIN today_sales s ON s.id=i.sale_id
    WHERE v_admin AND i.business_id=v_business
  ), recent AS (
    SELECT s.*,p.full_name AS user_name,p.role AS user_role FROM
      (SELECT * FROM today_sales ORDER BY created_at DESC,id DESC LIMIT 5) s
      LEFT JOIN public.profiles p ON p.id=s.user_id AND p.business_id=v_business
  ), inventory AS MATERIALIZED (
    SELECT i.product_id AS id,p.name,i.stock,i.minimum_stock,i.branch_id
    FROM public.branch_inventory i JOIN scope b ON b.id=i.branch_id
    JOIN public.products p ON p.id=i.product_id AND p.business_id=v_business
    WHERE i.business_id=v_business AND (to_jsonb(p)->>'archived_at') IS NULL
  ), low AS (
    SELECT * FROM inventory WHERE stock<=minimum_stock ORDER BY stock ASC,branch_id,id LIMIT 5
  ), branch_alerts AS (
    SELECT b.id,b.name,count(i.id) FILTER(WHERE i.stock<=i.minimum_stock) AS cantidad
    FROM scope b LEFT JOIN inventory i ON i.branch_id=b.id GROUP BY b.id,b.name
  ), sessions AS MATERIALIZED (
    SELECT b.id AS branch_id,b.name,c.id,c.opening_amount,c.opened_at,c.status FROM scope b
    LEFT JOIN LATERAL (SELECT c.id,c.opening_amount,c.opened_at,c.status FROM public.cash_sessions c
      WHERE c.business_id=v_business AND c.branch_id=b.id AND c.status='open' ORDER BY c.opened_at DESC,c.id DESC LIMIT 1) c ON true
  ), selected_cash AS (
    SELECT s.id,s.opening_amount,s.opened_at,s.status FROM sessions s WHERE s.branch_id=p_branch_id AND s.id IS NOT NULL
  ), cash_totals AS (
    SELECT count(*) AS count,coalesce(sum(pos_internal.payment_part(s.payment_method,s.paid_amount-s.change_due,s.payment_parts,'cash')),0) AS cash_net
    FROM public.sales s JOIN selected_cash c ON c.id=s.cash_session_id
    WHERE s.business_id=v_business AND s.branch_id=p_branch_id
  ), movements AS (
    SELECT coalesce(sum(m.amount) FILTER(WHERE m.movement_type='income'),0) AS entries,
      coalesce(sum(m.amount) FILTER(WHERE m.movement_type='expense'),0) AS exits
    FROM public.cash_movements m JOIN selected_cash c ON c.id=m.cash_session_id
    WHERE m.business_id=v_business AND m.branch_id=p_branch_id
  )
  SELECT jsonb_build_object('day',v_day,'timezone',v_tz,'sales_count',t.count,'income',t.income,'average_ticket',t.average_ticket,
    'gross_sales',t.gross_sales,'discounts',t.discounts,'sales_after_discounts',t.income,
    'refunds',rt.amount,'return_count',rt.count,'net_sales',t.income-rt.amount,
    'sales_cost',CASE WHEN v_admin THEN co.cost ELSE NULL END,
    'returned_cost',CASE WHEN v_admin THEN rc.cost ELSE NULL END,
    'net_cost',CASE WHEN v_admin THEN co.cost-rc.cost ELSE NULL END,
    'gross_profit',CASE WHEN v_admin THEN t.income-rt.amount-co.cost+rc.cost ELSE NULL END,
    'sales_reconciliation_difference',t.gross_sales-t.discounts-t.income,
    'recent_sales',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC,r.id DESC),'[]'::jsonb) FROM recent r),
    'inventory_count',(SELECT count(*) FROM inventory),'low_stock_count',(SELECT count(*) FROM inventory WHERE stock<=minimum_stock),
    'low_stock',(SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.stock,l.branch_id,l.id),'[]'::jsonb) FROM low l),
    'branch_alerts',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.name,a.id),'[]'::jsonb) FROM branch_alerts a),
    'cash',(SELECT to_jsonb(c) FROM selected_cash c),
    'cash_sales_count',ct.count,'cash_expected',coalesce((SELECT opening_amount FROM selected_cash),0)+ct.cash_net+m.entries-m.exits,
    'branch_cash',(SELECT coalesce(jsonb_agg(jsonb_build_object('branch_id',s.branch_id,'name',s.name,'session',
       CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id',s.id,'opening_amount',s.opening_amount,'opened_at',s.opened_at,'status',s.status) END) ORDER BY s.name,s.branch_id),'[]'::jsonb) FROM sessions s))
  INTO v_result FROM totals t CROSS JOIN refund_totals rt CROSS JOIN returned_costs rc CROSS JOIN costs co CROSS JOIN cash_totals ct CROSS JOIN movements m;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_pos_sales_page(p_branch_id uuid, p_before_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_business uuid; v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
  v_business:=public.current_business_id();
  IF v_business IS NULL OR NOT coalesce(public.has_branch_history_access(p_branch_id),false)
    OR NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_branch_id AND b.business_id=v_business) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  IF p_limit IS NULL OR p_limit<1 OR p_limit>100 OR (p_before_at IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Página inválida' USING ERRCODE='22023'; END IF;
  WITH batch AS MATERIALIZED (
    SELECT s.id,s.number,s.subtotal,s.discount,s.total,s.paid_amount,s.change_due,s.payment_method,s.payment_parts,s.created_at,s.user_id
    FROM public.sales s WHERE s.business_id=v_business AND s.branch_id=p_branch_id
    AND (p_before_at IS NULL OR (s.created_at,s.id)<(p_before_at,p_before_id))
    ORDER BY s.created_at DESC,s.id DESC LIMIT p_limit+1
  ), page AS (
    SELECT s.*,p.full_name AS user_name,p.role AS user_role FROM
      (SELECT * FROM batch ORDER BY created_at DESC,id DESC LIMIT p_limit) s
    LEFT JOIN public.profiles p ON p.id=s.user_id AND p.business_id=v_business
  )
  SELECT jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC,p.id DESC),'[]'::jsonb) FROM page p),
      'has_more',(SELECT count(*)>p_limit FROM batch)) INTO v_result;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_recoverable_web_sale(p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 br uuid := (p_args->>'p_branch_id')::uuid;
 op uuid := (p_args->>'p_client_operation_id')::uuid;
 b uuid := pos_internal.recovery_scope(br);
 u uuid := auth.uid();
 r pos_internal.web_sale_recovery%rowtype;
begin
 if op is null or jsonb_typeof(p_args) is distinct from 'object'
 or jsonb_typeof(p_args->'p_items') is distinct from 'array'
 or jsonb_typeof(p_args->'p_expected_total') is distinct from 'number'
 or jsonb_typeof(p_args->'p_paid_amount') is distinct from 'number'
 or (p_args->>'p_payment_method') is null
 or (p_args->>'p_payment_method') not in ('cash','card','transfer','mixed')
 or (p_args->>'p_expected_total')::numeric < 0 or (p_args->>'p_paid_amount')::numeric < 0
 then raise exception 'Solicitud de venta inválida'; end if;
 if p_args->>'p_payment_method'='mixed' then
   if p_args->>'p_point' is not null or (p_args->>'p_paid_amount')::numeric<>(p_args->>'p_expected_total')::numeric
      or not pos_internal.valid_mixed_payments(p_args->'p_payments',(p_args->>'p_expected_total')::numeric,2)
   then raise exception 'Las partidas deben sumar exactamente el total'; end if;
 elsif p_args ? 'p_payments' then raise exception 'Partidas solo permitidas en pagos mixtos'; end if;
 if jsonb_array_length(p_args->'p_items')=0 or pg_column_size(p_args)>500000
 or exists(select 1 from jsonb_array_elements(p_args->'p_items') i where
   (i->>'product_id')::uuid is null or jsonb_typeof(i->'quantity') is distinct from 'number' or (i->>'quantity')::numeric<=0)
 then raise exception 'Partidas de venta inválidas'; end if;
 if (p_args->>'p_manual_kind') is not null and (p_args->>'p_manual_kind') not in ('percent','fixed')
 then raise exception 'Descuento inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-sale-recovery:'||b::text||':'||u::text||':'||br::text,0));
 select * into r from pos_internal.web_sale_recovery where business_id=b and client_operation_id=op;
 if found then
   if r.user_id<>u or r.branch_id<>br or r.args<>p_args then raise exception using errcode='23505',message='Operación con otros datos'; end if;
   return jsonb_build_object('args',r.args,'status',r.status);
 end if;
 if exists(select 1 from pos_internal.web_sale_recovery where business_id=b and user_id=u and branch_id=br and acknowledged_at is null)
 then raise exception using errcode='23505',message='Existe una venta por conciliar en esta sucursal'; end if;
 insert into pos_internal.web_sale_recovery(business_id,client_operation_id,user_id,branch_id,args) values(b,op,u,br,p_args);
 return jsonb_build_object('args',p_args,'status','pending');
end $function$;

CREATE OR REPLACE FUNCTION pos_internal.create_web_sale_attributed(p_client_operation_id uuid, p_items jsonb, p_paid_amount numeric, p_payment_method text, p_branch_id uuid, p_expected_total numeric, p_manual_kind text, p_manual_value numeric, p_promotions boolean, p_attributed_actor uuid)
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
  v_parts jsonb;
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

  if p_payment_method='mixed' then
    -- Only a durable, scoped recovery journal can authorize a mixed allocation.
    select args->'p_payments' into v_parts from pos_internal.web_sale_recovery
    where business_id=v_business and client_operation_id=p_client_operation_id and user_id=v_user and branch_id=p_branch_id
      and args->>'p_payment_method'='mixed' and args->'p_items'=p_items
      and (args->>'p_expected_total')::numeric=p_expected_total and (args->>'p_paid_amount')::numeric=p_paid_amount
      and (args->>'p_manual_kind') is not distinct from p_manual_kind and (args->>'p_manual_value')::numeric is not distinct from p_manual_value;
    if not p_promotions or p_paid_amount is distinct from p_expected_total or not pos_internal.valid_mixed_payments(v_parts,p_expected_total,2)
    then raise exception 'Partidas de pago no válidas'; end if;
    v_request:=v_request||jsonb_build_object('payment_parts',v_parts);
  end if;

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
        case when p_payment_method='mixed' then 'card' else p_payment_method end, p_branch_id, p_expected_total, p_manual_kind, p_manual_value,v_user);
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
  if p_payment_method='mixed' then
    -- Lock the original open register before posting the allocation. If closing
    -- raced with this sale, roll back rather than post into a closed register.
    perform 1 from public.cash_sessions where id=(v_result->>'cash_session_id')::uuid and status='open' for share;
    if not found then raise exception 'La caja se cerró; conserva el cobro para conciliación'; end if;
    update public.sales set payment_method='mixed',payment_parts=v_parts
    where id=(v_result->>'sale_id')::uuid and business_id=v_business;
    v_result:=v_result||jsonb_build_object('payment_method','mixed','payment_parts',v_parts);
  end if;
  v_result := v_result || jsonb_build_object('created_at', v_created_at);
  insert into pos_internal.web_sale_operations
    (business_id, client_operation_id, user_id, branch_id, request, response)
    values (v_business, p_client_operation_id, v_user, p_branch_id, v_request, v_result);
  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_sale_return(p_sale_id uuid, p_items jsonb, p_request_id uuid, p_reason text DEFAULT NULL::text)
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
    select value->>'sale_item_id'
    from jsonb_array_elements(p_items)
    group by value->>'sale_item_id'
  ) x;

  if v_item_count <> jsonb_array_length(p_items) then
    raise exception
      'No puedes enviar el mismo artículo más de una vez en la devolución';
  end if;


  -- =========================
  -- CREAR CABECERA
  -- =========================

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

  for v_item in
    select value
    from jsonb_array_elements(p_items)
    order by value->>'sale_item_id'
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
    select coalesce(sum(sri.quantity), 0)
    into v_already_returned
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


    -- Importe usando el precio histórico de la venta.
    v_item_subtotal :=
      round(v_sale_item.unit_price * v_quantity, 2);

    v_total :=
      round(v_total + v_item_subtotal, 2);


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

  
 if v_sale.payment_method='payment_link' and
   (select coalesce(sum(total),0) from public.sale_returns where sale_id=v_sale.id)+v_total >
   (select coalesce(sum(delta),0) from pos_internal.mp_financial_events where sale_id=v_sale.id)
 then raise exception 'Confirma primero el reembolso externo de Mercado Pago'; end if;
 if v_total <= 0 then
    raise exception
      'El importe de la devolución debe ser mayor a cero';
  end if;


  -- =========================
  -- REEMBOLSO EN EFECTIVO
  -- =========================

  if v_sale.payment_method='mixed' then
    -- Return against original methods only, cash first, then card, then transfer.
    -- The locked original sale serializes partial returns.
    v_remaining:=v_total;v_refund_parts:='{}'::jsonb;
    foreach v_method in array array['cash','card','transfer'] loop
      select least(v_remaining,greatest(coalesce((v_sale.payment_parts->>v_method)::numeric,0)-
       coalesce(sum((sr.refund_parts->>v_method)::numeric),0),0)) into v_part
       from public.sale_returns sr where sr.sale_id=v_sale.id and sr.id<>v_return_id;
      if v_part>0 then
        v_refund_parts:=v_refund_parts||jsonb_build_object(v_method,v_part);
        v_remaining:=v_remaining-v_part;
      end if;
    end loop;
    if v_remaining<>0 then raise exception 'El reembolso excede las partidas originales'; end if;
    v_cash_refund:=coalesce((v_refund_parts->>'cash')::numeric,0);
  elsif v_sale.payment_method='cash' then v_cash_refund:=v_total;
  end if;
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

notify pgrst,'reload schema';
