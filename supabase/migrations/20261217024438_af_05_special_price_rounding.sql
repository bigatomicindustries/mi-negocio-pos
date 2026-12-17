-- AF-05: advertised special prices are rounded on the payable amount,
-- not on the difference, so half-cent ties cannot understate a quoted price.
CREATE OR REPLACE FUNCTION public.pos_weight_promotion_discount(p_kind text,p_value numeric,p_quantity numeric,p_price numeric,p_min numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN p_min<=0 OR p_quantity<p_min THEN 0::numeric ELSE
 greatest(0,least(round(p_quantity*p_price,2),
 CASE p_kind
 WHEN 'wholesale' THEN round(p_quantity*p_price,2)-round(p_quantity*p_value,2)
 WHEN 'group_price' THEN round(p_quantity*p_price,2)-round(floor(p_quantity/p_min)*p_value+(p_quantity-floor(p_quantity/p_min)*p_min)*p_price,2)
 ELSE round(CASE p_kind
 WHEN 'percent' THEN p_quantity*p_price*p_value/100
 WHEN 'fixed' THEN p_quantity*p_value
 WHEN 'buy_pay' THEN floor(p_quantity/p_min)*(p_min-p_value)*p_price
 ELSE 0 END,2) END)) END
$$;
