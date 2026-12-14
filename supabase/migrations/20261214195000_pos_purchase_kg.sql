-- POS-001: retain existing permissions, idempotency, cash and locking logic.
-- Fail closed if the installed legacy RPCs differ from the expected definitions.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  anchor text;
  quantity_guard constant text := $guard$
    if v_quantity is null or v_quantity <= 0
       or v_quantity > 999999999.999
       or v_quantity <> trunc(v_quantity, 3) then
$guard$;
  unit_guard constant text := $guard$
    -- POS-001: only kilogram products accept fractional quantities.
    if v_quantity <> trunc(v_quantity) and not exists (
      select 1 from public.products p
      where p.id = v_product_id and p.business_id = v_business_id
        and p.sale_unit = 'kg'
    ) then
      raise exception 'Los productos que no se venden por kilogramo requieren cantidades enteras';
    end if;
$guard$;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.register_purchase(text,uuid,text,jsonb,uuid,uuid)'::regprocedure,
    'public.register_purchase_return(text,uuid,text,jsonb,uuid)'::regprocedure
  ] LOOP
    definition := pg_get_functiondef(target);
    IF strpos(definition, '-- POS-001:') > 0 THEN CONTINUE; END IF;
    IF strpos(definition, 'v_quantity integer;') = 0
       OR strpos(definition, '(v_item->>''quantity'')::integer') = 0
       OR strpos(definition, 'if v_quantity is null or v_quantity <= 0 then') = 0 THEN
      RAISE EXCEPTION 'Validación de cantidad desconocida en %', target;
    END IF;
    definition := replace(definition, 'v_quantity integer;', 'v_quantity numeric;');
    definition := replace(definition, '(v_item->>''quantity'')::integer', '(v_item->>''quantity'')::numeric');
    definition := replace(definition, 'if v_quantity is null or v_quantity <= 0 then', quantity_guard);
    IF target = 'public.register_purchase(text,uuid,text,jsonb,uuid,uuid)'::regprocedure THEN
      anchor := '-- El inventario pertenece a la sucursal.';
    ELSE
      anchor := 'select'||chr(10)||'      coalesce(sum(pri.quantity), 0)';
      IF strpos(definition, 'v_original_quantity integer;') = 0 OR strpos(definition, 'v_already_returned integer;') = 0 THEN
        RAISE EXCEPTION 'Validación de devoluciones desconocida en %', target;
      END IF;
      definition := replace(definition, 'v_original_quantity integer;', 'v_original_quantity numeric;');
      definition := replace(definition, 'v_already_returned integer;', 'v_already_returned numeric;');
    END IF;
    IF strpos(definition, anchor) = 0 THEN RAISE EXCEPTION 'Punto de validación desconocido en %', target; END IF;
    definition := replace(definition, anchor, unit_guard || chr(10) || '    ' || anchor);
    EXECUTE definition;
  END LOOP;
END;
$migration$;
