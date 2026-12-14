-- Supersedes the function-only migration 20261211214913 on production where the mobile product stock-in guard already exists.
-- Preserve the product creation, mobile sync and verified Checkout Pro paths together.
CREATE OR REPLACE FUNCTION public.set_inventory_movement_business_id()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product_business_id uuid;
  v_user_business_id uuid;
BEGIN

  SELECT p.business_id
    INTO v_product_business_id
  FROM public.products p
  WHERE p.id = NEW.product_id;

  IF v_product_business_id IS NULL THEN
    RAISE EXCEPTION 'Producto no encontrado';
  END IF;

  v_user_business_id := public.current_business_id();

  IF v_user_business_id IS NOT NULL THEN
    IF v_user_business_id <> v_product_business_id THEN
      RAISE EXCEPTION 'El producto no pertenece a tu negocio';
    END IF;

    NEW.business_id := v_product_business_id;
    RETURN NEW;
  END IF;

  IF pg_catalog.current_setting('role', true)
       IS DISTINCT FROM 'service_role'
  THEN
    RAISE EXCEPTION 'Movimiento sin autorización';
  END IF;

  -- Server-side Checkout Pro settlement: only a verified, matching payment can
  -- generate the inventory movement for the sale currently being finalized.
  IF NEW.movement_type = 'sale'
     AND NEW.business_id = v_product_business_id
     AND EXISTS (
       SELECT 1
       FROM public.sale_items si
       JOIN public.sales s ON s.id = si.sale_id AND s.business_id = si.business_id
       JOIN public.pos_payment_requests r ON r.id = s.client_operation_id
       JOIN public.pos_payment_attempts a ON a.payment_id = r.paid_id AND a.request_id = r.id
       JOIN public.branches b ON b.id = r.branch_id AND b.business_id = r.business_id
       JOIN public.branch_inventory bi ON bi.business_id = r.business_id
         AND bi.branch_id = r.branch_id AND bi.product_id = si.product_id
       WHERE si.id = NEW.reference_id AND si.product_id = NEW.product_id
         AND si.business_id = v_product_business_id
         AND s.origin = 'web' AND s.payment_method = 'payment_link'
         AND r.status = 'paid_unrecorded' AND r.sale_id IS NULL AND r.paid_at IS NOT NULL
         AND a.status = 'approved' AND a.amount = r.amount
         AND a.currency = r.currency AND a.collector_id = r.collector_id
         AND r.business_id = s.business_id AND r.branch_id = s.branch_id
         AND r.branch_id = NEW.branch_id AND r.seller_id = s.user_id
         AND NEW.user_id = r.seller_id
         AND s.total = r.amount AND s.paid_amount = r.amount
         AND NEW.quantity = -si.quantity AND si.quantity > 0
         AND NEW.stock_after = NEW.stock_before + NEW.quantity
         AND NEW.stock_after >= 0 AND bi.stock = NEW.stock_after
         AND EXISTS (
           SELECT 1 FROM pg_catalog.jsonb_array_elements(r.snapshot->'lines') line
           WHERE line->>'product_id' = si.product_id::text
             AND (line->>'quantity')::numeric = si.quantity
             AND (line->>'unit_price')::numeric = si.unit_price
             AND (line->>'subtotal')::numeric = si.subtotal
         )
         AND NOT EXISTS (
           SELECT 1 FROM public.inventory_movements im
           WHERE im.reference_id = si.id AND im.movement_type = 'sale'
             AND im.business_id = si.business_id
         )
     )
  THEN
    NEW.business_id := v_product_business_id;
    RETURN NEW;
  END IF;

  IF NEW.business_id IS DISTINCT FROM v_product_business_id
     OR NEW.branch_id IS NULL
     OR NEW.reference_id IS NULL
     OR NEW.user_id IS NOT NULL
  THEN
    RAISE EXCEPTION 'Identidad del movimiento inconsistente';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.branches b
    WHERE b.id = NEW.branch_id
      AND b.business_id = v_product_business_id
  ) THEN
    RAISE EXCEPTION 'Sucursal incorrecta';
  END IF;

  IF NEW.movement_type = 'sale'
     AND EXISTS (
       SELECT 1
       FROM public.sale_items si
       JOIN public.sales s
         ON s.id = si.sale_id
       JOIN public.pos_mobile_cash_session_links l
         ON l.cash_session_id = s.cash_session_id
        AND l.business_id = s.business_id
        AND l.branch_id = s.branch_id
       JOIN public.pos_devices d
         ON d.id = l.device_id
        AND d.business_id = l.business_id
        AND d.branch_id = l.branch_id
       WHERE si.id = NEW.reference_id
         AND si.product_id = NEW.product_id
         AND si.business_id = v_product_business_id
         AND NEW.quantity = -si.quantity
         AND NEW.stock_after = NEW.stock_before + NEW.quantity
         AND s.business_id = v_product_business_id
         AND s.branch_id = NEW.branch_id
         AND s.origin = 'offline_sync'
         AND s.client_operation_id IS NOT NULL
         AND d.status = 'active'
         AND d.revoked_at IS NULL
         AND d.linked_at IS NOT NULL
         AND d.public_key IS NOT NULL
     )
  THEN
    NEW.business_id := v_product_business_id;
    RETURN NEW;
  END IF;

  IF NEW.movement_type = 'stock_in'
     AND EXISTS (
       SELECT 1
       FROM public.pos_mobile_sync_operations o
       JOIN public.pos_devices d
         ON d.id = o.device_id
       JOIN public.pos_mobile_product_links l
         ON l.device_id = o.device_id
        AND l.product_id = NEW.product_id
        AND l.business_id = o.business_id
       WHERE o.id = NEW.reference_id
         AND o.operation_type = 'product'
         AND o.status = 'processing'
         AND o.business_id = v_product_business_id
         AND o.branch_id = NEW.branch_id
         AND d.business_id = o.business_id
         AND d.branch_id = o.branch_id
         AND d.status = 'active'
         AND d.revoked_at IS NULL
         AND d.linked_at IS NOT NULL
         AND d.public_key IS NOT NULL
         AND NEW.stock_before = 0
         AND NEW.stock_after = NEW.quantity
         AND NEW.quantity > 0
     )
  THEN
    NEW.business_id := v_product_business_id;
    RETURN NEW;
  END IF;

  IF NEW.movement_type IN ('stock_in', 'adjustment')
     AND EXISTS (
       SELECT 1
       FROM public.pos_mobile_sync_operations o
       JOIN public.pos_devices d
         ON d.id = o.device_id
       JOIN public.pos_mobile_product_links l
         ON l.device_id = d.id
        AND l.business_id = o.business_id
        AND l.product_id = NEW.product_id
        AND l.local_product_id =
            o.request_payload->>'local_product_id'
       WHERE o.id = NEW.reference_id
         AND o.operation_type = 'inventory'
         AND o.status = 'processing'
         AND pg_catalog.jsonb_typeof(o.request_payload) = 'object'
         AND o.request_payload->>'movement_type' IN ('entry', 'exit')
         AND NEW.movement_type = CASE
           WHEN o.request_payload->>'movement_type' = 'entry'
             THEN 'stock_in'
           ELSE 'adjustment'
         END
         AND pg_catalog.jsonb_typeof(
           o.request_payload->'previous_stock'
         ) = 'number'
         AND pg_catalog.jsonb_typeof(
           o.request_payload->'new_stock'
         ) = 'number'
         AND pg_catalog.jsonb_typeof(
           o.request_payload->'quantity'
         ) = 'number'
         AND NEW.stock_before =
           (o.request_payload->>'previous_stock')::numeric
         AND NEW.stock_after =
           (o.request_payload->>'new_stock')::numeric
         AND NEW.quantity =
           (o.request_payload->>'new_stock')::numeric
           - (o.request_payload->>'previous_stock')::numeric
         AND abs(NEW.quantity) =
           (o.request_payload->>'quantity')::numeric
         AND o.business_id = v_product_business_id
         AND o.branch_id = NEW.branch_id
         AND d.business_id = v_product_business_id
         AND d.branch_id = NEW.branch_id
         AND d.status = 'active'
         AND d.revoked_at IS NULL
         AND d.linked_at IS NOT NULL
         AND d.public_key IS NOT NULL
     )
  THEN
    NEW.business_id := v_product_business_id;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Movimiento móvil no autorizado';

END;
$function$;
