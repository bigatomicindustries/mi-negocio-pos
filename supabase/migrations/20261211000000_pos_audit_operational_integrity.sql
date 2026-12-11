-- Preserve legacy idempotency for non-transfer movements, allow one event per transfer line and phase.
SET LOCAL lock_timeout = '5s';
CREATE UNIQUE INDEX inventory_movements_nontransfer_reference_uidx
 ON public.inventory_movements(reference_id)
 WHERE reference_id IS NOT NULL AND movement_type NOT IN ('transfer_out','transfer_in','transfer_cancel');
CREATE UNIQUE INDEX inventory_movements_transfer_line_uidx
 ON public.inventory_movements(reference_id, product_id, movement_type)
 WHERE reference_id IS NOT NULL AND movement_type IN ('transfer_out','transfer_in','transfer_cancel');
DROP INDEX public.inventory_movements_reference_id_unique;

-- Preserve current function bodies and ACLs; fail closed if expected code has changed.
DO $patch$
DECLARE def text; marker text; guard text;
BEGIN
  def := pg_get_functiondef('public.create_product(text,text,numeric,numeric,numeric,numeric,uuid,text)'::regprocedure);
  marker := '  insert into public.products (';
  guard := $guard$  if p_sale_unit = 'piece' and (p_initial_stock <> trunc(p_initial_stock) or p_minimum_stock <> trunc(p_minimum_stock)) then
    raise exception 'Los productos por pieza deben usar cantidades enteras';
  end if;
$guard$;
  IF strpos(def,marker)=0 THEN RAISE EXCEPTION 'create_product changed; review migration'; END IF;
  EXECUTE replace(def,marker,guard||marker);
  def := pg_get_functiondef('public.update_product(uuid,text,text,numeric,numeric,numeric,uuid,text)'::regprocedure);
  marker := '  -- Datos globales del producto.';
  guard := $guard$  if p_sale_unit = 'piece' then
    if p_minimum_stock <> trunc(p_minimum_stock) then
      raise exception 'Los productos por pieza deben usar cantidades enteras';
    end if;
    if exists (select 1 from public.branch_inventory bi where bi.product_id=p_product_id and bi.business_id=v_business_id
      and (bi.stock<>trunc(bi.stock) or (bi.branch_id<>p_branch_id and bi.minimum_stock<>trunc(bi.minimum_stock)))) then
      raise exception 'No se puede cambiar a pieza mientras existan cantidades fraccionarias';
    end if;
  end if;
$guard$;
  IF strpos(def,marker)=0 THEN RAISE EXCEPTION 'update_product changed; review migration'; END IF;
  EXECUTE replace(def,marker,guard||marker);
END $patch$;

-- Limit direct invocation of operational RPCs to signed-in users; retain existing authenticated/service grants.
DO $acl$
DECLARE f record;
BEGIN
 FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.prosecdef AND p.proname IN
 ('add_inventory_stock','adjust_inventory_stock','create_branch','create_product','create_sale','deactivate_branch',
 'get_business_branches_admin','get_cash_sessions_history','get_employees','get_inventory_movements','get_my_branches',
 'get_my_branches_history','get_my_subscription','get_sale_item_costs','get_sales_history','open_cash_session',
 'reactivate_branch','set_employee_branches','sync_offline_cash_movement','sync_offline_cash_session_close',
 'sync_offline_cash_session_open','sync_offline_product','update_product','send_inventory_transfer',
 'receive_inventory_transfer','cancel_inventory_transfer')
 LOOP
   IF NOT has_function_privilege('authenticated',f.sig,'EXECUTE') THEN CONTINUE; END IF;
   EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role',f.sig);
   EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon',f.sig);
 END LOOP;
END $acl$;
