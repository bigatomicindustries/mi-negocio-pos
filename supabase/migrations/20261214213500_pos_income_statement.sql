-- POS-009: management income statement. No automatic cash or inventory posting.
create table pos_internal.result_entries (
 id uuid primary key,
 business_id uuid not null references public.businesses(id),
 branch_id uuid not null references public.branches(id),
 entry_date date not null,
 category text not null check(category in ('rent','payroll','services','marketing','depreciation','operating_tax','other_operating','external_fee','financial_expense','other_income','income_tax','sales_tax','excluded')),
 amount numeric(12,2) not null check(amount>0),
 concept text not null check(char_length(btrim(concept)) between 1 and 200),
 reference text check(char_length(reference)<=160),
 cash_movement_id uuid references public.cash_movements(id) on delete restrict,
 created_by uuid not null,created_at timestamptz not null default now(),
 voided_by uuid,voided_at timestamptz,void_reason text,
 check((voided_at is null and voided_by is null and void_reason is null) or (voided_at is not null and voided_by is not null and char_length(btrim(void_reason)) between 1 and 200)),
 check(category<>'excluded' or cash_movement_id is not null)
);
create index result_entries_scope on pos_internal.result_entries(business_id,branch_id,entry_date);
create unique index result_entries_cash_once on pos_internal.result_entries(cash_movement_id) where cash_movement_id is not null and voided_at is null;
alter table pos_internal.result_entries enable row level security;
revoke all on pos_internal.result_entries from public,anon,authenticated;
create function pos_internal.result_scope(p_branch uuid) returns uuid
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=public.current_business_id();
begin
 if auth.uid() is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager']) is not true
 or p_branch is null or public.has_branch_history_access(p_branch) is not true
 or not exists(select 1 from public.branches where id=p_branch and business_id=b)
 then raise exception 'Sucursal no autorizada' using errcode='42501'; end if;
 return b;
end $$;
revoke all on function pos_internal.result_scope(uuid) from public,anon,authenticated;

-- Only unlinked manual drawer movements are classifiable. Purchase/return
-- movements carry a source reference; they are already represented elsewhere.
create function public.list_result_entries(p_branch uuid,p_from date,p_to date,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.result_scope(p_branch); rows jsonb; cash jsonb;
begin
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>365 or p_to>(now() at time zone 'America/Mexico_City')::date or p_offset is null or p_offset<0 then raise exception 'Periodo no válido'; end if;
 select coalesce(jsonb_agg(to_jsonb(e) order by e.entry_date desc,e.id),'[]') into rows
 from (select id,entry_date,category,amount,concept,reference,cash_movement_id,created_by,created_at,voided_at,voided_by,void_reason from pos_internal.result_entries
 where business_id=b and branch_id=p_branch and entry_date between p_from and p_to order by entry_date desc,id limit 51 offset p_offset) e;
 select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc,m.id),'[]') into cash
 from (select id,amount,concept,movement_type,created_at,(created_at at time zone 'America/Mexico_City')::date entry_date from public.cash_movements c
 where c.business_id=b and c.branch_id=p_branch and c.created_at>=p_from::timestamp at time zone 'America/Mexico_City'
 and c.created_at<(p_to+1)::timestamp at time zone 'America/Mexico_City' and c.reference_id is null and c.movement_type in ('income','expense')
 and not exists(select 1 from pos_internal.result_entries e where e.cash_movement_id=c.id and e.voided_at is null)
 order by created_at desc,id limit 51) m;
 return jsonb_build_object('rows',rows,'has_more',jsonb_array_length(rows)>50,'cash',cash,'cash_more',jsonb_array_length(cash)>50);
end $$;
revoke all on function public.list_result_entries(uuid,date,date,integer) from public,anon,authenticated;
grant execute on function public.list_result_entries(uuid,date,date,integer) to authenticated;

create function public.register_result_entry(p_id uuid,p_branch uuid,p_date date,p_category text,p_amount numeric,p_concept text,p_reference text,p_cash uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.result_scope(p_branch); r pos_internal.result_entries; m public.cash_movements;
begin
 if p_id is null or p_date is null or p_date>(now() at time zone 'America/Mexico_City')::date or p_amount is null or p_amount<=0 or p_amount>9999999999.99 or p_amount<>round(p_amount,2)
 or p_category is null or p_category not in ('rent','payroll','services','marketing','depreciation','operating_tax','other_operating','external_fee','financial_expense','other_income','income_tax','sales_tax','excluded')
 or char_length(coalesce(btrim(p_concept),'')) not between 1 and 200 or char_length(coalesce(p_reference,''))>160
 or (p_category='excluded' and p_cash is null)
 then raise exception 'Datos de registro financiero no válidos'; end if;
 perform pg_advisory_xact_lock(hashtextextended('result-entry:'||p_id::text,0));
 select * into r from pos_internal.result_entries where id=p_id;
 if found then
  if r.business_id<>b or r.branch_id<>p_branch or r.entry_date<>p_date or r.category<>p_category or r.amount<>p_amount or r.concept<>btrim(p_concept)
  or r.reference is distinct from nullif(btrim(p_reference),'') or r.cash_movement_id is distinct from p_cash then raise exception 'Referencia de operación ya utilizada'; end if;
  return to_jsonb(r);
 end if;
 if p_cash is not null then
  select * into m from public.cash_movements where id=p_cash and business_id=b and branch_id=p_branch for update;
  if not found or m.reference_id is not null or m.amount<>p_amount or (m.created_at at time zone 'America/Mexico_City')::date<>p_date
  or (p_category<>'excluded' and ((m.movement_type='income' and p_category<>'other_income') or (m.movement_type='expense' and p_category in ('other_income','sales_tax','depreciation'))))
  or m.movement_type not in ('income','expense')
  then raise exception 'Movimiento de caja no clasificable con estos datos'; end if;
  if exists(select 1 from pos_internal.result_entries where cash_movement_id=p_cash and voided_at is null) then raise exception 'El movimiento de caja ya está clasificado'; end if;
 end if;
 insert into pos_internal.result_entries(id,business_id,branch_id,entry_date,category,amount,concept,reference,cash_movement_id,created_by)
 values(p_id,b,p_branch,p_date,p_category,p_amount,btrim(p_concept),nullif(btrim(p_reference),''),p_cash,auth.uid()) returning * into r;
 return to_jsonb(r);
end $$;
revoke all on function public.register_result_entry(uuid,uuid,date,text,numeric,text,text,uuid) from public,anon,authenticated;
grant execute on function public.register_result_entry(uuid,uuid,date,text,numeric,text,text,uuid) to authenticated;

create function public.void_result_entry(p_id uuid,p_branch uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.result_scope(p_branch); r pos_internal.result_entries;
begin
 if char_length(coalesce(btrim(p_reason),'')) not between 1 and 200 then raise exception 'Indica un motivo de anulación'; end if;
 select * into r from pos_internal.result_entries where id=p_id and business_id=b and branch_id=p_branch for update;
 if not found then raise exception 'Registro no autorizado' using errcode='42501'; end if;
 if r.voided_at is not null then return; end if;
 update pos_internal.result_entries set voided_at=now(),voided_by=auth.uid(),void_reason=btrim(p_reason) where id=r.id;
end $$;
revoke all on function public.void_result_entry(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.void_result_entry(uuid,uuid,text) to authenticated;
CREATE OR REPLACE FUNCTION public.get_pos_reports(p_from date, p_to date, p_branch_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      SELECT payment_method AS method,total AS amount FROM sold WHERE payment_method<>'mixed'
      UNION ALL SELECT part.key,(part.value::text)::numeric FROM sold CROSS JOIN LATERAL jsonb_each(payment_parts) part WHERE payment_method='mixed'
      UNION ALL SELECT refund_method,-total FROM returned WHERE refund_method<>'mixed'
      UNION ALL SELECT part.key,-(part.value::text)::numeric FROM returned CROSS JOIN LATERAL jsonb_each(refund_parts) part WHERE refund_method='mixed'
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
    'cash',jsonb_build_object('sales_cash',(SELECT coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'cash')),0) FROM sold),
      'entries',dr.entries,'exits',dr.exits,
      'net_cash',(SELECT coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'cash')),0) FROM sold)+dr.entries-dr.exits,
      'card_net',coalesce((SELECT net FROM payments WHERE method='card'),0),
      'transfer_net',coalesce((SELECT net FROM payments WHERE method='transfer'),0),
      'payment_link_net',coalesce((SELECT net FROM payments WHERE method='payment_link'),0)),
    'manual_payments',(select coalesce(jsonb_agg(to_jsonb(m) order by m.method),'[]'::jsonb) from (
      select method,
        coalesce(sum(amount) filter(where created_at>=v_start and created_at<v_end),0) registered,
        coalesce(sum(amount) filter(where created_at>=v_start and created_at<v_end and status='pending'),0) pending,
        coalesce(sum(amount) filter(where created_at>=v_start and created_at<v_end and status='review'),0) review,
        coalesce(sum(amount) filter(where created_at>=v_start and created_at<v_end and status='reconciled'),0) reconciled,
        coalesce(sum(deposited) filter(where status='reconciled' and settled_on between p_from and p_to),0) deposited,
        coalesce(sum(fee) filter(where status='reconciled' and settled_on between p_from and p_to),0) fees
      from pos_internal.manual_payment_parts p join scope b on b.id=p.branch_id
      where p.business_id=v_business and ((p.created_at>=v_start and p.created_at<v_end) or p.settled_on between p_from and p_to)
      group by method) m),
    'income_statement',(select jsonb_build_object(
      'sales_pos',t.net,'sales_tax',x.sales_tax,'revenue',t.net-x.sales_tax,'cost',c.cost,
      'gross',t.net-x.sales_tax-c.cost,
      'operating_expenses',x.operating_expenses,'manual_bank_fees',f.fees,'external_fees',x.external_fees,
      'inventory_losses',l.amount,'cash_shortages',d.shortages,'cash_overages',d.overages,
      'operating',t.net-x.sales_tax-c.cost-x.operating_expenses-f.fees-x.external_fees-l.amount-d.shortages+d.overages,
      'financial_expenses',x.financial_expenses,'other_income',x.other_income,
      'before_tax',t.net-x.sales_tax-c.cost-x.operating_expenses-f.fees-x.external_fees-l.amount-d.shortages+d.overages-x.financial_expenses+x.other_income,
      'income_tax',x.income_tax,
      'net',t.net-x.sales_tax-c.cost-x.operating_expenses-f.fees-x.external_fees-l.amount-d.shortages+d.overages-x.financial_expenses+x.other_income-x.income_tax,
      'categories',x.categories,'unclassified_cash',u.n,'unclassified_cash_amount',u.amount,'pending_manual_payments',f.pending,
      'estimated',true)
      from (select
        coalesce(sum(amount) filter(where category in ('rent','payroll','services','marketing','depreciation','operating_tax','other_operating')),0) operating_expenses,
        coalesce(sum(amount) filter(where category='external_fee'),0) external_fees,
        coalesce(sum(amount) filter(where category='financial_expense'),0) financial_expenses,
        coalesce(sum(amount) filter(where category='other_income'),0) other_income,
        coalesce(sum(amount) filter(where category='income_tax'),0) income_tax,
        coalesce(sum(amount) filter(where category='sales_tax'),0) sales_tax,
        coalesce(jsonb_object_agg(category,category_total) filter(where category<>'excluded'),'{}') categories
        from (select category,sum(amount) amount,sum(amount) category_total from pos_internal.result_entries e join scope b on b.id=e.branch_id
          where e.business_id=v_business and e.entry_date between p_from and p_to and e.voided_at is null group by category) g) x
      cross join (select coalesce(sum(fee) filter(where status='reconciled' and settled_on between p_from and p_to),0) fees,
        coalesce(sum(amount) filter(where created_at>=v_start and created_at<v_end and status<>'reconciled'),0) pending
        from pos_internal.manual_payment_parts p join scope b on b.id=p.branch_id
        where p.business_id=v_business and ((p.created_at>=v_start and p.created_at<v_end) or p.settled_on between p_from and p_to)) f
      cross join (select count(*) n,coalesce(sum(m.amount),0) amount from public.cash_movements m join scope b on b.id=m.branch_id
        where m.business_id=v_business and m.created_at>=v_start and m.created_at<v_end and m.reference_id is null
        and m.movement_type in ('income','expense') and not exists(select 1 from pos_internal.result_entries e where e.cash_movement_id=m.id and e.voided_at is null)) u),
    'timezone','America/Mexico_City'
  ) INTO v_result FROM totals t CROSS JOIN costs c CROSS JOIN stock_values sv CROSS JOIN loss l CROSS JOIN drawer dr CROSS JOIN discrepancy d;
  RETURN v_result;
END;
$function$;
notify pgrst,'reload schema';
