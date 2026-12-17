-- AF-05: weight-based product promotions and mixed packages, exact cent subtotals.
ALTER TABLE public.pos_promotions ALTER COLUMN min_quantity TYPE numeric;
ALTER TABLE public.pos_promotions DROP CONSTRAINT IF EXISTS pos_promotions_min_quantity_check;
ALTER TABLE public.pos_promotions ADD CONSTRAINT pos_promotions_min_quantity_check
 CHECK(min_quantity BETWEEN 0.001 AND 100000 AND min_quantity=round(min_quantity,3));
-- Existing integer helper remains compatible with previous clients.
CREATE OR REPLACE FUNCTION public.pos_weight_promotion_discount(p_kind text,p_value numeric,p_quantity numeric,p_price numeric,p_min numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN p_min<=0 OR p_quantity<p_min THEN 0::numeric ELSE
 greatest(0,least(round(p_quantity*p_price,2),round(CASE p_kind
 WHEN 'percent' THEN p_quantity*p_price*p_value/100
 WHEN 'fixed' THEN p_quantity*p_value
 WHEN 'group_price' THEN floor(p_quantity/p_min)*(p_min*p_price-p_value)
 WHEN 'wholesale' THEN p_quantity*(p_price-p_value)
 WHEN 'buy_pay' THEN floor(p_quantity/p_min)*(p_min-p_value)*p_price
 ELSE 0 END,2))) END
$$;
REVOKE ALL ON FUNCTION public.pos_weight_promotion_discount(text,numeric,numeric,numeric,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pos_weight_promotion_discount(text,numeric,numeric,numeric,numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.validate_pos_promotion_units()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE u text; req jsonb; qty numeric; pid uuid;
BEGIN
 -- A legacy rule can always be paused, even if its old configuration is invalid.
 IF TG_OP='UPDATE' AND NOT NEW.active AND (to_jsonb(NEW)-'active')=(to_jsonb(OLD)-'active') THEN RETURN NEW; END IF;
 IF NEW.scope='product' THEN
   SELECT sale_unit INTO u FROM public.products WHERE id=NEW.product_id AND business_id=NEW.business_id;
   IF u IS NULL OR u NOT IN ('kg','piece') OR (u='piece' AND NEW.min_quantity<>trunc(NEW.min_quantity))
   OR (u='kg' AND NEW.kind='buy_pay') THEN
     RAISE EXCEPTION 'Cantidad o tipo de promoción incompatible con la unidad de venta' USING ERRCODE='22023';
   END IF;
 ELSIF NEW.scope='cart' THEN
   IF NEW.min_quantity<1 OR NEW.min_quantity<>trunc(NEW.min_quantity) THEN RAISE EXCEPTION 'El mínimo de venta requiere piezas enteras' USING ERRCODE='22023'; END IF;
 ELSIF NEW.scope='bundle' THEN
   IF NEW.min_quantity<>1 OR (SELECT count(DISTINCT x->>'product_id') FROM jsonb_array_elements(NEW.requirements) x)<>jsonb_array_length(NEW.requirements) THEN RAISE EXCEPTION 'Paquete inválido o con productos repetidos' USING ERRCODE='22023'; END IF;
   FOR req IN SELECT value FROM jsonb_array_elements(NEW.requirements) LOOP
     IF jsonb_typeof(req->'quantity') IS DISTINCT FROM 'number' OR coalesce(req->>'quantity','') !~ '^[0-9]+([.][0-9]{1,3})?$' THEN RAISE EXCEPTION 'Cantidad de paquete inválida' USING ERRCODE='22023'; END IF;
     qty:=(req->>'quantity')::numeric; pid:=(req->>'product_id')::uuid;
     SELECT sale_unit INTO u FROM public.products WHERE id=pid AND business_id=NEW.business_id;
     IF u IS NULL OR u NOT IN ('kg','piece') OR qty<0.001 OR qty>999999 OR (u='piece' AND qty<>trunc(qty)) THEN RAISE EXCEPTION 'Cantidad de paquete incompatible con la unidad de venta' USING ERRCODE='22023'; END IF;
   END LOOP;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_pos_promotion_units() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS af05_validate_promotion_units ON public.pos_promotions;
CREATE TRIGGER af05_validate_promotion_units BEFORE INSERT OR UPDATE ON public.pos_promotions
 FOR EACH ROW EXECUTE FUNCTION public.validate_pos_promotion_units();

-- Patch the live quote, preserving independent AF-02 courtesy logic where present.
DO $migration$
DECLARE d text; a text; replacement text;
BEGIN
 d:=pg_get_functiondef('public.quote_pos_sale(jsonb,uuid,text,numeric)'::regprocedure);
 a:='if prod.sale_unit=''piece'' then';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF05 product quote anchor missing'; END IF;
 d:=replace(d,a,'if prod.sale_unit in (''piece'',''kg'') then');
 a:='disc:=public.pos_promotion_discount(rule.kind,rule.value,q,prod.sale_price,rule.min_quantity);';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF05 discount anchor missing'; END IF;
 d:=replace(d,a,$patch$
        if (prod.sale_unit='piece' and rule.min_quantity<>trunc(rule.min_quantity))
          or (prod.sale_unit='kg' and rule.kind='buy_pay') then continue; end if;
        disc:=public.pos_weight_promotion_discount(rule.kind,rule.value,q,prod.sale_price,rule.min_quantity);
$patch$);
 a:='if coalesce(req->>''quantity'','''') !~ ''^[1-9][0-9]{0,5}$'' then valid:=false; exit; end if;';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF05 requirement anchor missing'; END IF;
 d:=replace(d,a,'if coalesce(req->>''quantity'','''') !~ ''^[0-9]+([.][0-9]{1,3})?$'' then valid:=false; exit; end if;');
 a:='if not found or req_item->>''unit''<>''piece'' then valid:=false; exit; end if;';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF05 bundle unit anchor missing'; END IF;
 d:=replace(d,a,$patch$if not found or req_item->>'unit' not in ('piece','kg') or req_qty<0.001 or req_qty>999999
          or (req_item->>'unit'='piece' and req_qty<>trunc(req_qty)) then valid:=false; exit; end if;$patch$);
 a:='net_cent:=(gross-disc)*100; unit_cent:=floor(net_cent/q); rem_units:=net_cent-unit_cent*q;';
 IF strpos(d,a)=0 THEN RAISE EXCEPTION 'AF05 allocation anchor missing'; END IF;
 -- For weight, the stored line subtotal is authoritative. The displayed
 -- average price/kg is rounded to cents; refunds use cumulative line subtotal.
 d:=replace(d,'    else'||chr(10)||'      '||a,$patch$    elsif c->>'unit'='kg' then
      lines:=lines||jsonb_build_array(jsonb_build_object('product_id',key,'quantity',q,
        'unit_price',round((gross-disc)/q,2),'base_price',(c->>'price')::numeric,'subtotal',gross-disc));
    else
      $patch$||a);
 IF strpos(d,'elsif c->>''unit''=''kg'' then')=0 THEN RAISE EXCEPTION 'AF05 weighted line anchor missing'; END IF;
 EXECUTE d;
END $migration$;
NOTIFY pgrst,'reload schema';
