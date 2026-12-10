-- Read-only dashboard, cursor history and exact item costs. No transaction changes.
CREATE INDEX IF NOT EXISTS sales_pos_branch_cursor_idx ON public.sales(business_id,branch_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS sales_pos_cash_session_idx ON public.sales(cash_session_id) WHERE cash_session_id IS NOT NULL;
CREATE OR REPLACE FUNCTION public.get_pos_dashboard(p_branch_id uuid, p_all boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_business uuid;
  v_admin boolean;
  v_tz text;
  v_day date;
  v_start timestamptz;
  v_end timestamptz;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
  v_business:=public.current_business_id();
  v_admin:=coalesce(public.has_role(ARRAY['admin','manager']),false);
  IF v_business IS NULL OR NOT coalesce(public.has_branch_access(p_branch_id),false)
    OR NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_branch_id AND b.business_id=v_business AND b.active)
    OR (coalesce(p_all,false) AND NOT v_admin) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  SELECT b.timezone INTO v_tz FROM public.businesses b WHERE b.id=v_business;
  IF v_tz IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name=v_tz) THEN v_tz:='America/Mexico_City'; END IF;
  v_day:=(now() AT TIME ZONE v_tz)::date;
  v_start:=v_day::timestamp AT TIME ZONE v_tz;
  v_end:=(v_day+1)::timestamp AT TIME ZONE v_tz;
  WITH scope AS MATERIALIZED (
    SELECT b.id,b.name FROM public.branches b WHERE b.business_id=v_business AND b.active
      AND public.has_branch_access(b.id) AND (coalesce(p_all,false) OR b.id=p_branch_id)
  ), today_sales AS MATERIALIZED (
    SELECT s.id,s.number,s.subtotal,s.discount,s.total,s.paid_amount,s.change_due,s.payment_method,s.created_at,s.cash_session_id,s.user_id,s.branch_id
    FROM public.sales s JOIN scope b ON b.id=s.branch_id
    WHERE s.business_id=v_business AND s.created_at>=v_start AND s.created_at<v_end
  ), totals AS (
    SELECT count(*) AS count,coalesce(sum(total),0) AS income,coalesce(avg(total),0) AS average_ticket FROM today_sales
  ), costs AS (
    SELECT coalesce(sum(i.unit_cost*i.quantity),0) AS cost FROM public.sale_items i JOIN today_sales s ON s.id=i.sale_id
    WHERE v_admin AND i.business_id=v_business
  ), recent AS (
    SELECT s.*,p.full_name AS user_name,p.role AS user_role FROM
      (SELECT * FROM today_sales ORDER BY created_at DESC,id DESC LIMIT 5) s
      LEFT JOIN public.profiles p ON p.id=s.user_id AND p.business_id=v_business
  ), inventory AS MATERIALIZED (
    SELECT i.product_id AS id,p.name,i.stock,i.minimum_stock,i.branch_id
    FROM public.branch_inventory i JOIN scope b ON b.id=i.branch_id
    JOIN public.products p ON p.id=i.product_id AND p.business_id=v_business
    WHERE i.business_id=v_business AND (to_jsonb(p)->>'archived_at') IS NULL
  ), low AS (
    SELECT * FROM inventory WHERE stock<=minimum_stock ORDER BY stock ASC,branch_id,id LIMIT 5
  ), branch_alerts AS (
    SELECT b.id,b.name,count(i.id) FILTER(WHERE i.stock<=i.minimum_stock) AS cantidad
    FROM scope b LEFT JOIN inventory i ON i.branch_id=b.id GROUP BY b.id,b.name
  ), sessions AS MATERIALIZED (
    SELECT b.id AS branch_id,b.name,c.id,c.opening_amount,c.opened_at,c.status FROM scope b
    LEFT JOIN LATERAL (SELECT c.id,c.opening_amount,c.opened_at,c.status FROM public.cash_sessions c
      WHERE c.business_id=v_business AND c.branch_id=b.id AND c.status='open' ORDER BY c.opened_at DESC,c.id DESC LIMIT 1) c ON true
  ), selected_cash AS (
    SELECT s.id,s.opening_amount,s.opened_at,s.status FROM sessions s WHERE s.branch_id=p_branch_id AND s.id IS NOT NULL
  ), cash_totals AS (
    SELECT count(*) AS count,coalesce(sum(s.paid_amount-s.change_due) FILTER(WHERE s.payment_method='cash'),0) AS cash_net
    FROM public.sales s JOIN selected_cash c ON c.id=s.cash_session_id
    WHERE s.business_id=v_business AND s.branch_id=p_branch_id
  ), movements AS (
    SELECT coalesce(sum(m.amount) FILTER(WHERE m.movement_type='income'),0) AS entries,
      coalesce(sum(m.amount) FILTER(WHERE m.movement_type='expense'),0) AS exits
    FROM public.cash_movements m JOIN selected_cash c ON c.id=m.cash_session_id
    WHERE m.business_id=v_business AND m.branch_id=p_branch_id
  )
  SELECT jsonb_build_object('day',v_day,'timezone',v_tz,'sales_count',t.count,'income',t.income,'average_ticket',t.average_ticket,
    'gross_profit',CASE WHEN v_admin THEN t.income-co.cost ELSE NULL END,
    'recent_sales',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC,r.id DESC),'[]'::jsonb) FROM recent r),
    'inventory_count',(SELECT count(*) FROM inventory),'low_stock_count',(SELECT count(*) FROM inventory WHERE stock<=minimum_stock),
    'low_stock',(SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.stock,l.branch_id,l.id),'[]'::jsonb) FROM low l),
    'branch_alerts',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.name,a.id),'[]'::jsonb) FROM branch_alerts a),
    'cash',(SELECT to_jsonb(c) FROM selected_cash c),
    'cash_sales_count',ct.count,'cash_expected',coalesce((SELECT opening_amount FROM selected_cash),0)+ct.cash_net+m.entries-m.exits,
    'branch_cash',(SELECT coalesce(jsonb_agg(jsonb_build_object('branch_id',s.branch_id,'name',s.name,'session',
       CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id',s.id,'opening_amount',s.opening_amount,'opened_at',s.opened_at,'status',s.status) END) ORDER BY s.name,s.branch_id),'[]'::jsonb) FROM sessions s))
  INTO v_result FROM totals t CROSS JOIN costs co CROSS JOIN cash_totals ct CROSS JOIN movements m;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_pos_sales_page(p_branch_id uuid,p_before_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_business uuid; v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
  v_business:=public.current_business_id();
  IF v_business IS NULL OR NOT coalesce(public.has_branch_history_access(p_branch_id),false)
    OR NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=p_branch_id AND b.business_id=v_business) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  IF p_limit IS NULL OR p_limit<1 OR p_limit>100 OR (p_before_at IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Página inválida' USING ERRCODE='22023'; END IF;
  WITH batch AS MATERIALIZED (
    SELECT s.id,s.number,s.subtotal,s.discount,s.total,s.paid_amount,s.change_due,s.payment_method,s.created_at,s.user_id
    FROM public.sales s WHERE s.business_id=v_business AND s.branch_id=p_branch_id
    AND (p_before_at IS NULL OR (s.created_at,s.id)<(p_before_at,p_before_id))
    ORDER BY s.created_at DESC,s.id DESC LIMIT p_limit+1
  ), page AS (
    SELECT s.*,p.full_name AS user_name,p.role AS user_role FROM
      (SELECT * FROM batch ORDER BY created_at DESC,id DESC LIMIT p_limit) s
    LEFT JOIN public.profiles p ON p.id=s.user_id AND p.business_id=v_business
  )
  SELECT jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC,p.id DESC),'[]'::jsonb) FROM page p),
      'has_more',(SELECT count(*)>p_limit FROM batch)) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_pos_sale_items(p_sale_id uuid)
RETURNS TABLE(id uuid,sale_id uuid,product_id uuid,name text,quantity numeric,unit_price numeric,unit_cost numeric,subtotal numeric,sale_unit text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_business uuid; v_admin boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
  v_business:=public.current_business_id();
  v_admin:=coalesce(public.has_role(ARRAY['admin','manager']),false);
  IF v_business IS NULL OR NOT EXISTS(SELECT 1 FROM public.sales s WHERE s.id=p_sale_id AND s.business_id=v_business AND public.has_branch_history_access(s.branch_id)) THEN RAISE EXCEPTION 'Venta no autorizada' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT i.id,i.sale_id,i.product_id,i.name,i.quantity,i.unit_price,
    CASE WHEN v_admin THEN i.unit_cost ELSE 0::numeric END,i.subtotal,i.sale_unit
    FROM public.sale_items i WHERE i.sale_id=p_sale_id AND i.business_id=v_business ORDER BY i.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_pos_inventory_rows(p_branch_id uuid)
RETURNS TABLE(id uuid,name text,barcode text,sale_price numeric,sale_unit text,stock numeric,minimum_stock numeric,created_at timestamptz,updated_at timestamptz,cost_price numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_business uuid; v_admin boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
  v_business:=public.current_business_id();
  v_admin:=coalesce(public.has_role(ARRAY['admin','manager']),false);
  IF v_business IS NULL OR NOT coalesce(public.has_branch_access(p_branch_id),false) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT p.id,p.name,p.barcode,p.sale_price,p.sale_unit,i.stock,i.minimum_stock,p.created_at,p.updated_at,
      CASE WHEN v_admin THEN p.cost_price ELSE 0::numeric END
    FROM public.branch_inventory i JOIN public.products p ON p.id=i.product_id AND p.business_id=v_business
    WHERE i.business_id=v_business AND i.branch_id=p_branch_id AND (to_jsonb(p)->>'archived_at') IS NULL ORDER BY p.id;
END;
$$;

-- Match inventory detail and summary: include only active products and enforce role-based cost.
CREATE OR REPLACE FUNCTION public.get_pos_inventory_summary(p_branch_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_business uuid; v_admin boolean; v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(public.is_active_user(),false) THEN RAISE EXCEPTION 'Usuario no autorizado' USING ERRCODE='42501'; END IF;
  v_business:=public.current_business_id();
  v_admin:=coalesce(public.has_role(ARRAY['admin','manager']),false);
  IF v_business IS NULL OR NOT coalesce(public.has_branch_access(p_branch_id),false) THEN RAISE EXCEPTION 'Sucursal no autorizada' USING ERRCODE='42501'; END IF;
  SELECT jsonb_build_object('count',count(*),'pieces',coalesce(sum(i.stock) FILTER(WHERE coalesce(p.sale_unit,'piece')<>'kg'),0),
    'kg',coalesce(sum(i.stock) FILTER(WHERE p.sale_unit='kg'),0),'low_stock',count(*) FILTER(WHERE i.stock<=i.minimum_stock),
    'value',CASE WHEN v_admin THEN coalesce(sum(i.stock*p.cost_price),0) ELSE 0 END) INTO v_result
  FROM public.branch_inventory i JOIN public.products p ON p.id=i.product_id AND p.business_id=v_business
  WHERE i.business_id=v_business AND i.branch_id=p_branch_id AND (to_jsonb(p)->>'archived_at') IS NULL;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_pos_dashboard(uuid,boolean),public.get_pos_sales_page(uuid,timestamptz,uuid,integer),public.get_pos_sale_items(uuid),public.get_pos_inventory_rows(uuid),public.get_pos_inventory_summary(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_dashboard(uuid,boolean),public.get_pos_sales_page(uuid,timestamptz,uuid,integer),public.get_pos_sale_items(uuid),public.get_pos_inventory_rows(uuid),public.get_pos_inventory_summary(uuid) TO authenticated;
