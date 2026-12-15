-- Disposable CI only. Reproduce the writer guard already present in DEV
-- (20261215224404). The historical path requires the exact reviewed writer.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  anchor text;
  replacement text;
BEGIN
  target := 'pos_internal.create_pos_sale_attributed(jsonb,numeric,text,uuid,numeric,text,numeric,uuid)'::regprocedure;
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
END;
$migration$;
