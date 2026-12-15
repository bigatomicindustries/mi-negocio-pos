-- AF-02: explicit authorized courtesy, without a fictitious tender.
-- Retain the existing cash ledger representation (zero paid/change) for compatibility.
DO $migration$
DECLARE
  target regprocedure;
  definition text;
  anchor text;
  replacement text;
BEGIN
  target := 'public.quote_pos_sale(jsonb,uuid,text,numeric)'::regprocedure;
  definition := pg_get_functiondef(target);
  anchor := '  best_map:=product_discounts; best_details:=product_details;';
  replacement := $quote$
  -- A full, explicitly requested manual discount is a courtesy, not a normal
  -- below-cost promotion. The existing role check above authorizes the actor.
  if subtotal>0 and (p_manual_kind='percent' and p_manual_value=100
      or p_manual_kind='fixed' and p_manual_value=subtotal)
      and not exists(select 1 from jsonb_array_elements(cart) c0 where c0->>'unit'<>'piece') then
    select jsonb_agg(jsonb_build_object('product_id',c0->>'product_id',
      'quantity',(c0->>'quantity')::numeric,'unit_price',0,'base_price',(c0->>'price')::numeric,'subtotal',0)
      order by c0->>'product_id'),
      jsonb_object_agg(c0->>'product_id',(c0->>'gross')::numeric)
      into lines,best_map from jsonb_array_elements(cart) c0;
    return jsonb_build_object('subtotal',subtotal,'discount',subtotal,'total',0,
      'promotions',jsonb_build_array(jsonb_build_object('id',null,'name','Cortesía autorizada (100%)',
        'discount',subtotal,'allocations',best_map,'authorized_by',auth.uid(),
        'manual_kind',p_manual_kind,'manual_value',p_manual_value)), 'lines',lines);
  end if;
  best_map:=product_discounts; best_details:=product_details;
$quote$;
  IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'AF02: quote anchor not found'; END IF;
  EXECUTE replace(definition,anchor,replacement);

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
