-- Preserve fractional quantities in the inventory history RPC.
DROP FUNCTION public.get_inventory_movements(uuid);

CREATE OR REPLACE FUNCTION public.get_inventory_movements(p_branch_id uuid)
 RETURNS TABLE(id uuid, product_id uuid, product_name text, product_barcode text, movement_type text, quantity numeric, stock_before numeric, stock_after numeric, reference_id uuid, note text, created_at timestamp with time zone, user_id uuid, user_name text, user_role text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_business_id uuid;
begin

  -- Debe existir una sesión autenticada
  if auth.uid() is null then
    raise exception 'Usuario no autenticado';
  end if;

  -- El usuario debe estar activo
  if not public.is_active_user() then
    raise exception 'Usuario inactivo o sin autorización';
  end if;

  -- Obtener el negocio del usuario autenticado
  v_business_id := public.current_business_id();

  if v_business_id is null then
    raise exception 'No se pudo determinar el negocio del usuario';
  end if;

  -- La sucursal es obligatoria
  if p_branch_id is null then
    raise exception 'La sucursal es obligatoria';
  end if;

  -- Para consultar movimientos históricos no importa
  -- si la sucursal está actualmente activa.
  if not public.has_branch_history_access(p_branch_id) then
    raise exception
      'No tienes acceso al historial de esta sucursal';
  end if;

  -- La sucursal debe pertenecer al negocio.
  -- No exigimos active = true.
  if not exists (
    select 1
    from public.branches b
    where b.id = p_branch_id
      and b.business_id = v_business_id
  ) then
    raise exception 'Sucursal inválida';
  end if;

  return query
  select
    im.id,
    im.product_id,
    p.name as product_name,
    p.barcode as product_barcode,
    im.movement_type,
    im.quantity,
    im.stock_before,
    im.stock_after,
    im.reference_id,
    im.note,
    im.created_at,
    im.user_id,
    pr.full_name as user_name,
    pr.role as user_role
  from public.inventory_movements im

  left join public.products p
    on p.id = im.product_id
    and p.business_id = v_business_id

  left join public.profiles pr
    on pr.id = im.user_id
    and pr.business_id = v_business_id

  where im.business_id = v_business_id
    and im.branch_id = p_branch_id

  order by im.created_at desc;

end;
$function$;

ALTER FUNCTION public.get_inventory_movements(uuid) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.get_inventory_movements(uuid) TO PUBLIC, anon, authenticated, service_role;
NOTIFY pgrst, 'reload schema';
