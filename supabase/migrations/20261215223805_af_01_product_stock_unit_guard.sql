-- AF-01: an ordinary product edit must never relabel physical stock.
CREATE OR REPLACE FUNCTION pos_internal.guard_product_stock_unit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $guard$
DECLARE
  v_stock numeric;
BEGIN
  IF NEW.sale_unit IS NOT DISTINCT FROM OLD.sale_unit THEN
    RETURN NEW;
  END IF;

  -- Serialize with inventory updates and new branch rows (FK to product).
  PERFORM 1 FROM public.products p
    WHERE p.id = OLD.id AND p.business_id = OLD.business_id
    FOR UPDATE;

  -- Lock even zero rows, including inventory in inactive branches.
  FOR v_stock IN
    SELECT bi.stock FROM public.branch_inventory bi
    WHERE bi.product_id = OLD.id AND bi.business_id = OLD.business_id
    ORDER BY bi.branch_id
    FOR UPDATE
  LOOP
    IF v_stock <> 0 THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'No se puede cambiar la unidad de venta mientras existan existencias en alguna sucursal. Se requiere una conversión explícita de inventario.';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION pos_internal.guard_product_stock_unit() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER guard_af01_product_stock_unit
BEFORE UPDATE OF sale_unit ON public.products
FOR EACH ROW
WHEN (OLD.sale_unit IS DISTINCT FROM NEW.sale_unit)
EXECUTE FUNCTION pos_internal.guard_product_stock_unit();
;
