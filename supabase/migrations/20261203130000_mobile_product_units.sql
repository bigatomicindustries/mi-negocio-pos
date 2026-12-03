-- Actualiza únicamente la lista de unidades en las RPC instaladas.
-- Si cambió la validación original, detener la migración para revisar la diferencia.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  previous_guard constant text := 'p_sale_unit NOT IN (''piece'', ''kg'')';
  updated_guard constant text := 'p_sale_unit NOT IN (''piece'', ''kg'', ''g'', ''liter'', ''meter'')';
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'public.sync_mobile_product(uuid,text,text,text,numeric,numeric,numeric,numeric,text)'::regprocedure,
    'public.sync_mobile_product_change(uuid,text,text,numeric,jsonb,numeric,text,text,numeric,numeric,numeric,text)'::regprocedure
  ] LOOP
    definition := pg_get_functiondef(target);
    IF strpos(definition, previous_guard) > 0 THEN
      EXECUTE replace(definition, previous_guard, updated_guard);
    ELSIF strpos(definition, updated_guard) = 0 THEN
      RAISE EXCEPTION 'Validación de unidades desconocida en %', target;
    END IF;
  END LOOP;
END;
$migration$;
