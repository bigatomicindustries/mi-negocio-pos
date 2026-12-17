-- Normalize only the two reviewed versions. Do not change pricing or quoting.
-- No-op for installations with the authorized zero-tender check already present.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  anchor text;
  replacement text;
BEGIN
  target := 'pos_internal.create_pos_sale_attributed(jsonb,numeric,text,uuid,numeric,text,numeric,uuid)'::regprocedure;
  IF (select md5(prosrc) from pg_proc where oid=target)='2c77dadc864a246c28dd1bf30106b89b' THEN RETURN; END IF;
  IF (select md5(prosrc) from pg_proc where oid=target) IS DISTINCT FROM 'ab3c07e9d7a45066c75c6f5b3353b4d1'
    THEN RAISE EXCEPTION 'Unreviewed financial writer'; END IF;
  definition := pg_get_functiondef(target);
  anchor := '  -- GENERAR NÚMERO DE VENTA';
  replacement := $sale$
  -- No external payment rail, cash tender or change for a free delivery.
  if (v_quote->>'total')::numeric=0 then
    if not coalesce(public.has_role(array['admin','manager']),false)
      or not exists(select 1 from public.profiles where id=p_attributed_actor
        and business_id=v_business_id and role in ('admin','manager')) then
      raise exception 'Solo un administrador o gerente puede confirmar una venta sin importe por cobrar';
    end if;
    if p_payment_method is distinct from 'cash' or p_paid_amount is distinct from 0::numeric then
      raise exception 'Una venta sin importe por cobrar debe registrarse sin efectivo ni otro pago';
    end if;
  end if;
  -- GENERAR NÚMERO DE VENTA
$sale$;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'AF02: sale anchor not found'; END IF;
  EXECUTE replace(definition,anchor,replacement);
  IF (select md5(prosrc) from pg_proc where oid=target) IS DISTINCT FROM '2c77dadc864a246c28dd1bf30106b89b'
    THEN RAISE EXCEPTION 'Writer differs from verified baseline'; END IF;
END;
$migration$;
