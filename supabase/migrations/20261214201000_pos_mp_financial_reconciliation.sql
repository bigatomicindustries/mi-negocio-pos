-- POS-002: provider-confirmed monetary events are separate from physical returns.
create table pos_internal.mp_financial_events (
 id uuid primary key default gen_random_uuid(),
 sale_id uuid not null references public.sales(id) on delete cascade,
 source text not null check(source in ('checkout','point')),
 payment_id text not null,
 provider_state text not null,
 observed_at timestamptz not null,
 cumulative numeric(12,2) not null check(cumulative>=0 and cumulative<>'NaN'::numeric),
 delta numeric(12,2) not null,
 unique(source,payment_id,observed_at)
);
create index mp_financial_sale_time on pos_internal.mp_financial_events(sale_id,observed_at,id);
alter table pos_internal.mp_financial_events enable row level security;
revoke all on pos_internal.mp_financial_events from public,anon,authenticated;
grant select,insert on pos_internal.mp_financial_events to service_role;
grant usage on schema pos_internal to service_role;

-- A sale lock serializes monetary snapshots and merchandise returns. Checkout
-- uses the provider version; Point only accepts increasing confirmed refund amounts.
create function pos_internal.record_mp_financial(p_sale uuid,p_source text,p_payment text,
 p_state text,p_observed timestamptz,p_cumulative numeric) returns void
language plpgsql security definer set search_path='' as $$
declare s public.sales; prev pos_internal.mp_financial_events; old_amount numeric:=0;
begin
 select * into strict s from public.sales where id=p_sale for update;
 if p_observed is null or p_payment is null or p_cumulative is null
   or p_cumulative<0 or p_cumulative>s.total or p_cumulative<>round(p_cumulative,2)
 then raise exception 'Importe de reembolso no verificable'; end if;
 select * into prev from pos_internal.mp_financial_events where source=p_source and payment_id=p_payment
   order by observed_at desc,id desc limit 1;
 if found then
   if prev.sale_id<>p_sale then raise exception 'Referencia de pago ya asociada'; end if;
   if p_observed<prev.observed_at then return; end if;
   if p_observed=prev.observed_at then
     if prev.cumulative<>p_cumulative then raise exception 'Version de pago contradictoria'; end if;
     return;
   end if;
   old_amount:=prev.cumulative;
   if p_source='point' and p_cumulative<old_amount then return; end if;
 end if;
 -- Retain even zero-delta snapshots so stale status updates cannot undo a debit.
 insert into pos_internal.mp_financial_events(sale_id,source,payment_id,provider_state,observed_at,cumulative,delta)
 values(p_sale,p_source,p_payment,p_state,p_observed,p_cumulative,p_cumulative-old_amount);
end $$;
revoke all on function pos_internal.record_mp_financial(uuid,text,text,text,timestamptz,numeric) from public,anon,authenticated;
grant execute on function pos_internal.record_mp_financial(uuid,text,text,text,timestamptz,numeric) to service_role;

create function public.record_checkout_payment_reconciled(p_request uuid,p_id text,p_state text,
 p_updated timestamptz,p_amount numeric,p_currency text,p_collector text,p_paid timestamptz,
 p_refunded numeric,p_detail text) returns void
language plpgsql set search_path='' as $$
declare r public.pos_payment_requests; a public.pos_payment_attempts; v_adjustment numeric; legacy_state text;
begin
 select * into strict r from public.pos_payment_requests where id=p_request for update;
 if r.collector_id<>p_collector or r.amount<>p_amount or r.currency<>p_currency
   or p_updated is null or p_refunded is null or p_refunded<0 or p_refunded>r.amount
   or p_refunded<>round(p_refunded,2) then raise exception 'Pago no coincide'; end if;
 select * into a from public.pos_payment_attempts where payment_id=p_id;
 if found and (a.request_id<>r.id or a.provider_updated_at>p_updated) then return; end if;
 legacy_state:=case when p_state='approved' and p_refunded>0 then 'partial_refund' else p_state end;
 perform public.record_checkout_payment(p_request,p_id,legacy_state,p_updated,p_amount,p_currency,p_collector,p_paid);
 select * into strict r from public.pos_payment_requests where id=p_request;
 if r.sale_id is null or r.paid_id is distinct from p_id then return; end if;
 -- An open dispute is not evidence of a settled debit. Covered/reimbursed
 -- chargebacks restore the amount retained by the seller, not stock.
 v_adjustment:=case
   when p_state='charged_back' and p_detail='settled' then r.amount
   when p_state='charged_back' and p_detail='reimbursed' then p_refunded
   when p_state='refunded' and coalesce(p_detail,'') not in ('bpp_refunded','bpp_covered') then r.amount
   when p_state='approved' and coalesce(p_detail,'') not in ('partially_bpp_covered') then p_refunded
   when p_state='refunded' and p_detail in ('bpp_refunded','bpp_covered') then 0
   else null end;
 if v_adjustment is not null then
   perform pos_internal.record_mp_financial(r.sale_id,'checkout',p_id,p_state||':'||coalesce(p_detail,''),p_updated,v_adjustment);
   update public.pos_payment_requests set status=case
     when p_state='charged_back' and p_detail='settled' then 'disputed'
     when v_adjustment=r.amount then 'refunded' when v_adjustment>0 then 'review' else 'approved' end
   where id=r.id;
 end if;
end $$;
revoke all on function public.record_checkout_payment_reconciled(uuid,text,text,timestamptz,numeric,text,text,timestamptz,numeric,text) from public,anon,authenticated;
grant execute on function public.record_checkout_payment_reconciled(uuid,text,text,timestamptz,numeric,text,text,timestamptz,numeric,text) to service_role;

create function public.record_point_refund(p_operation uuid,p_order text,p_payment text,p_amount numeric) returns void
language plpgsql security definer set search_path='' as $$
declare r public.pos_point_orders; s uuid; prev numeric;
begin
 select * into strict r from public.pos_point_orders where operation_id=p_operation for update;
 if r.order_id is distinct from p_order or r.payment_id is distinct from p_payment
   or p_amount is null or p_amount<=0 or p_amount>r.amount or p_amount<>round(p_amount,2)
 then raise exception 'Reembolso Point no coincide'; end if;
 select id into s from public.sales where business_id=r.business_id and branch_id=r.branch_id and client_operation_id=r.operation_id;
 if s is not null then
   select cumulative into prev from pos_internal.mp_financial_events where source='point' and payment_id=p_payment order by observed_at desc limit 1;
   if prev is null or p_amount>prev then
     perform pos_internal.record_mp_financial(s,'point',p_payment,'refunded',clock_timestamp(),p_amount);
   end if;
 end if;
 update public.pos_point_orders set refund_seen_at=coalesce(refund_seen_at,now()),review_reason='refund',
   reconciled_at=case when s is not null then coalesce(reconciled_at,now()) else reconciled_at end
 where operation_id=p_operation;
end $$;
revoke all on function public.record_point_refund(uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function public.record_point_refund(uuid,text,text,numeric) to service_role;

-- Overlap a bank refund and a commercial return of the same sale, not two
-- independent deductions. Compute changes in max(cumulative bank, commercial)
-- on the respective event dates. Negative adjustment means recovery/overlap.
create view pos_internal.mp_report_adjustments with (security_invoker=true) as
with managed as (select distinct sale_id from pos_internal.mp_financial_events),
 events as (
  select e.sale_id,e.id,e.observed_at as created_at,e.delta as bank,0::numeric as commercial,0 as priority
  from pos_internal.mp_financial_events e
  union all
  select r.sale_id,r.id,r.created_at,0::numeric,r.total,1 from public.sale_returns r join managed m on m.sale_id=r.sale_id
 ), running as (
  select *,sum(bank) over w as bank_total,sum(commercial) over w as commercial_total
  from events window w as(partition by sale_id order by created_at,priority,id rows unbounded preceding)
 ), effective as (
  select *,greatest(bank_total,commercial_total)-commercial_total as extra from running
 ), changes as (
  select *,extra-lag(extra,1,0::numeric) over(partition by sale_id order by created_at,priority,id) as amount from effective
 )
 select c.sale_id,c.created_at,c.amount,s.business_id,s.branch_id,s.user_id,s.payment_method
 from changes c join public.sales s on s.id=c.sale_id where c.amount<>0;
revoke all on pos_internal.mp_report_adjustments from public,anon,authenticated;

-- A link return is explicitly physical, after the external refund is confirmed.
alter table public.sale_returns drop constraint sale_returns_refund_method_check;
alter table public.sale_returns add constraint sale_returns_refund_method_check
 check(refund_method in ('cash','card','transfer','payment_link'));
do $migration$
declare d text;
begin
 d:=pg_get_functiondef('public.create_sale_return(uuid,jsonb,uuid,text)'::regprocedure);
 if strpos(d,$a$if v_sale.payment_method not in ('cash', 'card', 'transfer') then$a$)=0
   or strpos(d,'if v_total <= 0 then')=0 then raise exception 'Unexpected sale return implementation'; end if;
 d:=replace(d,$a$if v_sale.payment_method not in ('cash', 'card', 'transfer') then$a$,$a$if v_sale.payment_method not in ('cash', 'card', 'transfer', 'payment_link') then$a$);
 d:=replace(d,'if v_total <= 0 then',$a$
 if v_sale.payment_method='payment_link' and
   (select coalesce(sum(total),0) from public.sale_returns where sale_id=v_sale.id)+v_total >
   (select coalesce(sum(delta),0) from pos_internal.mp_financial_events where sale_id=v_sale.id)
 then raise exception 'Confirma primero el reembolso externo de Mercado Pago'; end if;
 if v_total <= 0 then$a$);
 execute d;
end $migration$;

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
  ), financial AS MATERIALIZED (
    SELECT a.* FROM pos_internal.mp_report_adjustments a JOIN scope b ON b.id=a.branch_id
    WHERE a.business_id=v_business AND a.created_at>=v_start AND a.created_at<v_end
  ), events AS MATERIALIZED (
    SELECT created_at,branch_id,user_id,total AS amount,1 AS tickets,0::numeric AS refunded FROM sold
    UNION ALL SELECT created_at,branch_id,seller_id,-total,0,total FROM returned
    UNION ALL SELECT created_at,branch_id,user_id,-amount,0,amount FROM financial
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
      UNION ALL SELECT payment_method,-amount FROM financial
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
      'return_count',(SELECT count(*) FROM returned),'line_difference',t.net-c.line_net+(SELECT coalesce(sum(amount),0) FROM financial),
      'mp_financial_adjustments',(SELECT coalesce(sum(amount),0) FROM financial)),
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
      'transfer_net',coalesce((SELECT net FROM payments WHERE method='transfer'),0),
      'payment_link_net',coalesce((SELECT net FROM payments WHERE method='payment_link'),0)),
    'timezone','America/Mexico_City'
  ) INTO v_result FROM totals t CROSS JOIN costs c CROSS JOIN stock_values sv CROSS JOIN loss l CROSS JOIN drawer dr CROSS JOIN discrepancy d;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.get_pos_reports(date,date,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_reports(date,date,uuid) TO authenticated;

NOTIFY pgrst,'reload schema';

-- Keep the dashboard contract and add the financial breakdown from actual sales and returns.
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
  ), today_returns AS MATERIALIZED (
    SELECT r.id,r.sale_id,r.total
    FROM public.sale_returns r JOIN scope b ON b.id=r.branch_id
    JOIN public.sales s ON s.id=r.sale_id AND s.business_id=v_business AND s.branch_id=r.branch_id
    WHERE r.business_id=v_business AND r.created_at>=v_start AND r.created_at<v_end
    UNION ALL
    SELECT NULL::uuid,a.sale_id,a.amount FROM pos_internal.mp_report_adjustments a JOIN scope b ON b.id=a.branch_id
    WHERE a.business_id=v_business AND a.created_at>=v_start AND a.created_at<v_end
  ), totals AS (
    SELECT count(*) AS count,coalesce(sum(subtotal),0) AS gross_sales,
      coalesce(sum(discount),0) AS discounts,coalesce(sum(total),0) AS income,
      coalesce(avg(total),0) AS average_ticket FROM today_sales
  ), refund_totals AS (
    SELECT count(id) AS count,coalesce(sum(total),0) AS amount FROM today_returns
  ), returned_costs AS (
    SELECT coalesce(sum(ri.quantity*i.unit_cost),0) AS cost
    FROM today_returns r JOIN public.sale_return_items ri ON ri.return_id=r.id
    JOIN public.sale_items i ON i.id=ri.sale_item_id AND i.sale_id=r.sale_id AND i.business_id=v_business
    WHERE v_admin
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
    'gross_sales',t.gross_sales,'discounts',t.discounts,'sales_after_discounts',t.income,
    'refunds',rt.amount,'return_count',rt.count,'net_sales',t.income-rt.amount,
    'sales_cost',CASE WHEN v_admin THEN co.cost ELSE NULL END,
    'returned_cost',CASE WHEN v_admin THEN rc.cost ELSE NULL END,
    'net_cost',CASE WHEN v_admin THEN co.cost-rc.cost ELSE NULL END,
    'gross_profit',CASE WHEN v_admin THEN t.income-rt.amount-co.cost+rc.cost ELSE NULL END,
    'sales_reconciliation_difference',t.gross_sales-t.discounts-t.income,
    'recent_sales',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC,r.id DESC),'[]'::jsonb) FROM recent r),
    'inventory_count',(SELECT count(*) FROM inventory),'low_stock_count',(SELECT count(*) FROM inventory WHERE stock<=minimum_stock),
    'low_stock',(SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.stock,l.branch_id,l.id),'[]'::jsonb) FROM low l),
    'branch_alerts',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.name,a.id),'[]'::jsonb) FROM branch_alerts a),
    'cash',(SELECT to_jsonb(c) FROM selected_cash c),
    'cash_sales_count',ct.count,'cash_expected',coalesce((SELECT opening_amount FROM selected_cash),0)+ct.cash_net+m.entries-m.exits,
    'branch_cash',(SELECT coalesce(jsonb_agg(jsonb_build_object('branch_id',s.branch_id,'name',s.name,'session',
       CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id',s.id,'opening_amount',s.opening_amount,'opened_at',s.opened_at,'status',s.status) END) ORDER BY s.name,s.branch_id),'[]'::jsonb) FROM sessions s))
  INTO v_result FROM totals t CROSS JOIN refund_totals rt CROSS JOIN returned_costs rc CROSS JOIN costs co CROSS JOIN cash_totals ct CROSS JOIN movements m;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_pos_dashboard(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_dashboard(uuid,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';

NOTIFY pgrst,'reload schema';
