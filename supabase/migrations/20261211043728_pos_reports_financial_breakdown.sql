-- Extend report summary with exact financial breakdown, preserving existing keys and permissions.
CREATE OR REPLACE FUNCTION public.get_pos_reports(p_from date, p_to date, p_branch_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_business uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false)
    OR NOT coalesce(public.has_role(ARRAY['admin','manager']),false) THEN
    RAISE EXCEPTION 'No tienes permiso para consultar reportes' USING ERRCODE='42501';
  END IF;
  v_business := public.current_business_id();
  IF v_business IS NULL THEN RAISE EXCEPTION 'Negocio no autorizado' USING ERRCODE='42501'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to-p_from > 365
    OR p_to > (now() AT TIME ZONE 'America/Mexico_City')::date THEN
    RAISE EXCEPTION 'Selecciona un periodo válido de hasta 366 días, sin fechas futuras' USING ERRCODE='22023';
  END IF;
  IF p_branch_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id=p_branch_id AND b.business_id=v_business
      AND public.has_branch_history_access(b.id)
  ) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  v_start := p_from::timestamp AT TIME ZONE 'America/Mexico_City';
  v_end := (p_to+1)::timestamp AT TIME ZONE 'America/Mexico_City';
  WITH scope AS MATERIALIZED (
    SELECT b.id,b.name FROM public.branches b WHERE b.business_id=v_business
      AND public.has_branch_history_access(b.id) AND (p_branch_id IS NULL OR b.id=p_branch_id)
  ), sold AS MATERIALIZED (
    SELECT s.* FROM public.sales s JOIN scope b ON b.id=s.branch_id
    WHERE s.business_id=v_business AND s.created_at>=v_start AND s.created_at<v_end
  ), returned AS MATERIALIZED (
    SELECT r.*, s.user_id AS seller_id
    FROM public.sale_returns r JOIN scope b ON b.id=r.branch_id
    JOIN public.sales s ON s.id=r.sale_id AND s.business_id=v_business AND s.branch_id=r.branch_id
    WHERE r.business_id=v_business AND r.created_at>=v_start AND r.created_at<v_end
  ), events AS MATERIALIZED (
    SELECT created_at,branch_id,user_id,total AS amount,1 AS tickets,0::numeric AS refunded FROM sold
    UNION ALL SELECT created_at,branch_id,seller_id,-total,0,total FROM returned
  ), lines AS MATERIALIZED (
    SELECT i.product_id,i.name,coalesce(i.sale_unit,'piece') AS unit,i.quantity AS qty,
      i.subtotal AS revenue,i.quantity*i.unit_cost AS cost,false AS is_return
    FROM public.sale_items i JOIN sold s ON s.id=i.sale_id WHERE i.business_id=v_business
    UNION ALL
    SELECT i.product_id,i.name,coalesce(i.sale_unit,'piece'),-ri.quantity,-ri.subtotal,-ri.quantity*i.unit_cost,true
    FROM public.sale_return_items ri JOIN returned r ON r.id=ri.return_id
    JOIN public.sale_items i ON i.id=ri.sale_item_id AND i.sale_id=r.sale_id AND i.business_id=v_business
  ), products AS (
    SELECT l.product_id,coalesce(max(p.name),max(l.name)) AS name,l.unit,
      sum(qty) AS quantity,sum(revenue) AS net,sum(cost) AS cost,sum(revenue-cost) AS profit
    FROM lines l LEFT JOIN public.products p ON p.id=l.product_id AND p.business_id=v_business
    GROUP BY l.product_id,CASE WHEN l.product_id IS NULL THEN l.name ELSE '' END,l.unit
  ), inventory AS MATERIALIZED (
    SELECT i.branch_id,i.product_id,i.stock,p.cost_price
    FROM public.branch_inventory i JOIN scope b ON b.id=i.branch_id
    JOIN public.products p ON p.id=i.product_id AND p.business_id=v_business
    WHERE i.business_id=v_business
  ), movement_delta AS (
    SELECT m.branch_id,m.product_id,
      sum(m.stock_after-m.stock_before) FILTER (WHERE m.created_at>=v_start) AS since_start,
      sum(m.stock_after-m.stock_before) FILTER (WHERE m.created_at>=v_end) AS since_end
    FROM public.inventory_movements m JOIN scope b ON b.id=m.branch_id
    WHERE m.business_id=v_business AND m.created_at>=v_start GROUP BY m.branch_id,m.product_id
  ), stock_values AS (
    SELECT coalesce(sum(i.stock*i.cost_price),0) AS current_value,
      coalesce(sum(((i.stock-coalesce(m.since_start,0))+(i.stock-coalesce(m.since_end,0)))/2*i.cost_price),0) AS average_value,
      count(*) FILTER (WHERE i.stock-coalesce(m.since_start,0)<0 OR i.stock-coalesce(m.since_end,0)<0) AS invalid_history
    FROM inventory i LEFT JOIN movement_delta m ON m.branch_id=i.branch_id AND m.product_id=i.product_id
  ), loss AS (
    SELECT count(*) AS movements,coalesce(sum((m.stock_before-m.stock_after)*p.cost_price),0) AS amount
    FROM public.inventory_movements m JOIN scope b ON b.id=m.branch_id
    LEFT JOIN public.products p ON p.id=m.product_id AND p.business_id=v_business
    WHERE m.business_id=v_business AND m.created_at>=v_start AND m.created_at<v_end
      AND m.movement_type='adjustment' AND m.stock_after<m.stock_before
  ), drawer AS (
    SELECT coalesce(sum(m.amount) FILTER(WHERE m.movement_type='income'),0) AS entries,
      coalesce(sum(m.amount) FILTER(WHERE m.movement_type='expense'),0) AS exits
    FROM public.cash_movements m JOIN scope b ON b.id=m.branch_id
    WHERE m.business_id=v_business AND m.created_at>=v_start AND m.created_at<v_end
  ), discrepancy AS (
    SELECT coalesce(sum(-c.difference) FILTER(WHERE c.difference<0),0) AS shortages,
      coalesce(sum(c.difference) FILTER(WHERE c.difference>0),0) AS overages
    FROM public.cash_sessions c JOIN scope b ON b.id=c.branch_id
    WHERE c.business_id=v_business AND c.status='closed' AND c.closed_at>=v_start AND c.closed_at<v_end
  ), totals AS (
    SELECT coalesce(sum(amount),0) AS net,coalesce(sum(tickets),0) AS tickets,
      coalesce(sum(refunded),0) AS refunds FROM events
  ), costs AS (SELECT coalesce(sum(cost),0) AS cost,coalesce(sum(revenue),0) AS line_net,
    coalesce(sum(cost) FILTER(WHERE NOT is_return),0) AS sales_cost,
    -coalesce(sum(cost) FILTER(WHERE is_return),0) AS returned_cost FROM lines),
  by_day AS (
    SELECT (created_at AT TIME ZONE 'America/Mexico_City')::date AS day,sum(amount) AS net,sum(tickets) AS tickets
    FROM events GROUP BY 1
  ), by_hour AS (
    SELECT extract(hour FROM created_at AT TIME ZONE 'America/Mexico_City')::int AS hour,
      sum(total) AS sales,count(*) AS tickets FROM sold GROUP BY 1
  ), by_employee AS (
    SELECT e.user_id,coalesce(max(p.full_name),'Sin usuario') AS name,sum(e.amount) AS net,sum(e.tickets) AS tickets,sum(e.refunded) AS refunds
    FROM events e LEFT JOIN public.profiles p ON p.id=e.user_id AND p.business_id=v_business GROUP BY e.user_id
  ), by_branch AS (
    SELECT b.id,b.name,coalesce(sum(e.amount),0) AS net,coalesce(sum(e.tickets),0) AS tickets,coalesce(sum(e.refunded),0) AS refunds
    FROM scope b LEFT JOIN events e ON e.branch_id=b.id GROUP BY b.id,b.name
  ), payments AS (
    SELECT method,coalesce(sum(amount),0) AS net FROM (
      SELECT payment_method AS method,total AS amount FROM sold
      UNION ALL SELECT refund_method,-total FROM returned
    ) t GROUP BY method
  )
  SELECT jsonb_build_object(
    'summary',jsonb_build_object('net',t.net,'tickets',t.tickets,'refunds',t.refunds,
      'gross_sales',t.net+t.refunds,'discounts',(SELECT coalesce(sum(discount),0) FROM sold),
      'sales_before_discounts',(SELECT coalesce(sum(subtotal),0) FROM sold),
      'sales_cost',c.sales_cost,'returned_cost',c.returned_cost,
      'sales_reconciliation_difference',(SELECT coalesce(sum(subtotal),0)-coalesce(sum(discount),0)-coalesce(sum(total),0) FROM sold),
      'average_ticket',CASE WHEN t.tickets>0 THEN (t.net+t.refunds)/t.tickets ELSE 0 END,
      'cost',c.cost,'gross_profit',t.net-c.cost,'profit_after_losses',t.net-c.cost-l.amount-d.shortages,
      'inventory_value',sv.current_value,'average_inventory_value',sv.average_value,
      'rotation',CASE WHEN sv.average_value>0 AND sv.invalid_history=0 AND c.cost>=0 THEN c.cost/sv.average_value ELSE NULL END,
      'losses',l.amount,'loss_movements',l.movements,'cash_shortages',d.shortages,'cash_overages',d.overages,
      'return_count',(SELECT count(*) FROM returned),'line_difference',t.net-c.line_net),
    'daily',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',g.day::date,'net',coalesce(b.net,0),'tickets',coalesce(b.tickets,0)) ORDER BY g.day),'[]'::jsonb)
      FROM generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') g(day) LEFT JOIN by_day b ON b.day=g.day::date),
    'hourly',(SELECT jsonb_agg(jsonb_build_object('hour',h,'sales',coalesce(b.sales,0),'tickets',coalesce(b.tickets,0)) ORDER BY h)
      FROM generate_series(0,23) h LEFT JOIN by_hour b ON b.hour=h),
    'products',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.net DESC,p.name),'[]'::jsonb) FROM (SELECT * FROM products ORDER BY net DESC,name LIMIT 100) p),
    'quantity_products',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.unit,p.quantity DESC,p.name),'[]'::jsonb)
      FROM (SELECT q.* FROM (SELECT products.*,row_number() OVER(PARTITION BY unit ORDER BY quantity DESC,name,product_id) AS rank FROM products) q WHERE q.rank<=100) p),
    'profit_products',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.profit DESC,p.name),'[]'::jsonb) FROM (SELECT * FROM products ORDER BY profit DESC,name LIMIT 100) p),
    'employees',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.net DESC,e.name),'[]'::jsonb) FROM by_employee e),
    'branches',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY b.net DESC,b.name),'[]'::jsonb) FROM by_branch b),
    'cash',jsonb_build_object('sales_cash',(SELECT coalesce(sum(total),0) FROM sold WHERE payment_method='cash'),
      'entries',dr.entries,'exits',dr.exits,
      'net_cash',(SELECT coalesce(sum(total),0) FROM sold WHERE payment_method='cash')+dr.entries-dr.exits,
      'card_net',coalesce((SELECT net FROM payments WHERE method='card'),0),
      'transfer_net',coalesce((SELECT net FROM payments WHERE method='transfer'),0)),
    'timezone','America/Mexico_City'
  ) INTO v_result FROM totals t CROSS JOIN costs c CROSS JOIN stock_values sv CROSS JOIN loss l CROSS JOIN drawer dr CROSS JOIN discrepancy d;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_pos_reports(date,date,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_reports(date,date,uuid) TO authenticated;

NOTIFY pgrst,'reload schema';
