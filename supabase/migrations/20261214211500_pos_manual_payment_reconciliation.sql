-- POS-008: separate manual tender registration from bank settlement.
-- No financial state is inferred from a sale, including historical sales.
create table pos_internal.manual_payment_settlements (
 sale_id uuid not null references public.sales(id) on delete restrict,
 method text not null check(method in ('card','transfer')),
 reference text check(char_length(reference)<=160),
 evidence text check(char_length(evidence)<=500),
 status text not null default 'pending' check(status in ('pending','review','reconciled')),
 fee numeric(12,2), deposited numeric(12,2), settled_on date,
 note text check(char_length(note)<=500),
 updated_by uuid, updated_at timestamptz not null default now(),
 revision integer not null default 0,
 primary key(sale_id,method),
 check((status='reconciled' and reference is not null and char_length(btrim(reference))>0 and fee>=0 and deposited>=0 and settled_on is not null and updated_by is not null)
   or (status<>'reconciled' and fee is null and deposited is null and settled_on is null))
);
alter table pos_internal.manual_payment_settlements enable row level security;
revoke all on pos_internal.manual_payment_settlements from public,anon,authenticated;
create table pos_internal.manual_payment_settlement_events (
 sale_id uuid not null, method text not null, revision integer not null,
 actor uuid not null, recorded_at timestamptz not null default now(), snapshot jsonb not null,
 primary key(sale_id,method,revision),
 foreign key(sale_id,method) references pos_internal.manual_payment_settlements(sale_id,method) on delete restrict
);
alter table pos_internal.manual_payment_settlement_events enable row level security;
revoke all on pos_internal.manual_payment_settlement_events from public,anon,authenticated;
-- The ledger only exposes manual card/transfer tenders. Point is identified by
-- its durable operation, not by the generic sales.payment_method='card'.
create view pos_internal.manual_payment_parts as
 select s.id sale_id,s.business_id,s.branch_id,s.number,s.created_at,
        m.method,m.amount,coalesce(r.status,'pending') status,r.reference,r.evidence,r.fee,r.deposited,r.settled_on,r.note,r.updated_by,r.updated_at,coalesce(r.revision,0) revision
 from public.sales s
 cross join lateral (values
   ('card',pos_internal.payment_part(s.payment_method,s.total,s.payment_parts,'card')),
   ('transfer',pos_internal.payment_part(s.payment_method,s.total,s.payment_parts,'transfer'))
 ) m(method,amount)
 left join pos_internal.manual_payment_settlements r on r.sale_id=s.id and r.method=m.method
 where s.payment_method in ('card','transfer','mixed') and m.amount>0
 and not exists(select 1 from public.pos_point_orders p where p.business_id=s.business_id and p.operation_id=s.client_operation_id)
 and not exists(select 1 from pos_internal.web_sale_recovery j where j.business_id=s.business_id and j.client_operation_id=s.client_operation_id and j.args->>'p_point'='true');
revoke all on pos_internal.manual_payment_parts from public,anon,authenticated;

create function pos_internal.validate_manual_payment_meta(a jsonb) returns void
language plpgsql set search_path='' as $$
declare m text; v jsonb; k text; w jsonb;
begin
 if not (a ? 'p_manual_payment_meta') then return; end if;
 if jsonb_typeof(a->'p_manual_payment_meta') is distinct from 'object' or a->>'p_point'='true'
 then raise exception 'Datos de pago manual inválidos'; end if;
 for m,v in select key,value from jsonb_each(a->'p_manual_payment_meta') loop
  if m not in ('card','transfer') or not coalesce((a->>'p_payment_method'=m or
    (a->>'p_payment_method'='mixed' and (a->'p_payments'->>m)::numeric>0)),false)
    or jsonb_typeof(v) is distinct from 'object' then raise exception 'Método de pago no válido'; end if;
  for k,w in select key,value from jsonb_each(v) loop
   if k not in ('reference','evidence') or jsonb_typeof(w) is distinct from 'string'
      or char_length(w#>>'{}')>(case when k='reference' then 160 else 500 end)
   then raise exception 'Referencia o evidencia no válida'; end if;
  end loop;
 end loop;
end $$;
revoke all on function pos_internal.validate_manual_payment_meta(jsonb) from public,anon,authenticated;

-- Metadata is committed atomically with the durable sale journal; replays do
-- not duplicate rows or change previously reconciled payments.
create function pos_internal.capture_manual_payment_meta() returns trigger
language plpgsql security definer set search_path='' as $$
declare s uuid; m text; v jsonb;
begin
 if new.status<>'committed' or not (new.args ? 'p_manual_payment_meta') then return new; end if;
 perform pos_internal.validate_manual_payment_meta(new.args);
 s:=(new.response->>'sale_id')::uuid;
 if not exists(select 1 from public.sales where id=s and business_id=new.business_id and branch_id=new.branch_id and client_operation_id=new.client_operation_id)
 then raise exception 'Venta no coincide con la intención de pago'; end if;
 for m,v in select key,value from jsonb_each(new.args->'p_manual_payment_meta') loop
   if not exists(select 1 from pos_internal.manual_payment_parts where sale_id=s and method=m) then raise exception 'Partida de pago no disponible'; end if;
   insert into pos_internal.manual_payment_settlements(sale_id,method,reference,evidence,updated_by)
    values(s,m,nullif(btrim(v->>'reference'),''),nullif(btrim(v->>'evidence'),''),new.user_id)
    on conflict(sale_id,method) do nothing;
 end loop;
 return new;
end $$;
revoke all on function pos_internal.capture_manual_payment_meta() from public,anon,authenticated;
create trigger capture_manual_payment_meta after insert or update of status on pos_internal.web_sale_recovery
 for each row execute function pos_internal.capture_manual_payment_meta();

create function public.list_manual_payments(p_branch uuid,p_status text default 'pending',p_offset integer default 0,p_sale uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); result jsonb;
begin
 if auth.uid() is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager']) is not true
 or public.has_branch_history_access(p_branch) is not true or not exists(select 1 from public.branches where id=p_branch and business_id=b)
 then raise exception 'Sin permiso' using errcode='42501'; end if;
 if p_status is null or p_status not in ('pending','review','reconciled','all') or p_offset is null or p_offset<0 then raise exception 'Filtro no válido'; end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.sale_id,x.method),'[]'::jsonb) into result
 from (select sale_id,number,created_at,method,amount,status,reference,evidence,fee,deposited,settled_on,note,updated_at,revision
 from pos_internal.manual_payment_parts where business_id=b and branch_id=p_branch
 and (p_status='all' or status=p_status) and (p_sale is null or sale_id=p_sale)
 order by created_at desc,sale_id,method limit 51 offset p_offset) x;
 return jsonb_build_object('rows',result,'has_more',jsonb_array_length(result)>50);
end $$;
revoke all on function public.list_manual_payments(uuid,text,integer,uuid) from public,anon,authenticated;
grant execute on function public.list_manual_payments(uuid,text,integer,uuid) to authenticated;

create function public.reconcile_manual_payment(p_sale uuid,p_method text,p_revision integer,p_status text,p_reference text,p_evidence text,p_fee numeric,p_deposited numeric,p_settled_on date,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); u uuid:=auth.uid(); s public.sales; part record; r pos_internal.manual_payment_settlements;
begin
 if u is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager']) is not true
 then raise exception 'Sin permiso' using errcode='42501'; end if;
 select * into s from public.sales where id=p_sale and business_id=b for update;
 if not found or public.has_branch_history_access(s.branch_id) is not true then raise exception 'Venta no autorizada' using errcode='42501'; end if;
 select * into part from pos_internal.manual_payment_parts where sale_id=p_sale and method=p_method and business_id=b;
 if not found then raise exception 'No es una partida de pago manual'; end if;
 if p_revision is null or part.revision<>p_revision then raise exception 'La partida cambió. Actualiza antes de continuar'; end if;
 if part.status='reconciled' then raise exception 'La partida ya está conciliada'; end if;
 if p_status is null or p_status not in ('review','reconciled') or char_length(coalesce(p_reference,''))>160 or char_length(coalesce(p_evidence,''))>500 or char_length(coalesce(p_note,''))>500
 then raise exception 'Datos inválidos'; end if;
 if p_status='reconciled' then
   if nullif(btrim(p_reference),'') is null or p_fee is null or p_deposited is null or p_fee<0 or p_deposited<0
     or p_fee>part.amount or p_deposited>part.amount or p_fee<>round(p_fee,2) or p_deposited<>round(p_deposited,2)
     or p_fee+p_deposited<>part.amount or p_settled_on is null
     or p_settled_on<(s.created_at at time zone 'America/Mexico_City')::date or p_settled_on>(now() at time zone 'America/Mexico_City')::date
   then raise exception 'Verifica referencia, fecha y que abono más comisión sea igual al importe registrado'; end if;
 else
   if nullif(btrim(p_note),'') is null or p_fee is not null or p_deposited is not null or p_settled_on is not null then raise exception 'Indica el motivo de revisión sin registrar un abono'; end if;
 end if;
 insert into pos_internal.manual_payment_settlements(sale_id,method,reference,evidence,status,fee,deposited,settled_on,note,updated_by,revision)
 values(p_sale,p_method,nullif(btrim(p_reference),''),nullif(btrim(p_evidence),''),p_status,p_fee,p_deposited,p_settled_on,nullif(btrim(p_note),''),u,p_revision+1)
 on conflict(sale_id,method) do update set reference=excluded.reference,evidence=excluded.evidence,status=excluded.status,fee=excluded.fee,
 deposited=excluded.deposited,settled_on=excluded.settled_on,note=excluded.note,updated_by=u,updated_at=now(),revision=excluded.revision
 returning * into r;
 insert into pos_internal.manual_payment_settlement_events(sale_id,method,revision,actor,snapshot) values(p_sale,p_method,r.revision,u,to_jsonb(r)||jsonb_build_object('amount',part.amount));
 return to_jsonb(r);
end $$;
revoke all on function public.reconcile_manual_payment(uuid,text,integer,text,text,text,numeric,numeric,date,text) from public,anon,authenticated;
grant execute on function public.reconcile_manual_payment(uuid,text,integer,text,text,text,numeric,numeric,date,text) to authenticated;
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
    'timezone','America/Mexico_City'
  ) INTO v_result FROM totals t CROSS JOIN costs c CROSS JOIN stock_values sv CROSS JOIN loss l CROSS JOIN drawer dr CROSS JOIN discrepancy d;
  RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_recoverable_web_sale(p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 br uuid := (p_args->>'p_branch_id')::uuid;
 op uuid := (p_args->>'p_client_operation_id')::uuid;
 b uuid := pos_internal.recovery_scope(br);
 u uuid := auth.uid();
 r pos_internal.web_sale_recovery%rowtype;
begin
 if op is null or jsonb_typeof(p_args) is distinct from 'object'
 or jsonb_typeof(p_args->'p_items') is distinct from 'array'
 or jsonb_typeof(p_args->'p_expected_total') is distinct from 'number'
 or jsonb_typeof(p_args->'p_paid_amount') is distinct from 'number'
 or (p_args->>'p_payment_method') is null
 or (p_args->>'p_payment_method') not in ('cash','card','transfer','mixed')
 or (p_args->>'p_expected_total')::numeric < 0 or (p_args->>'p_paid_amount')::numeric < 0
 then raise exception 'Solicitud de venta inválida'; end if;
 if p_args->>'p_payment_method'='mixed' then
   if p_args->>'p_point' is not null or (p_args->>'p_paid_amount')::numeric<>(p_args->>'p_expected_total')::numeric
      or not pos_internal.valid_mixed_payments(p_args->'p_payments',(p_args->>'p_expected_total')::numeric,2)
   then raise exception 'Las partidas deben sumar exactamente el total'; end if;
 elsif p_args ? 'p_payments' then raise exception 'Partidas solo permitidas en pagos mixtos'; end if;
 perform pos_internal.validate_manual_payment_meta(p_args);
 if jsonb_array_length(p_args->'p_items')=0 or pg_column_size(p_args)>500000
 or exists(select 1 from jsonb_array_elements(p_args->'p_items') i where
   (i->>'product_id')::uuid is null or jsonb_typeof(i->'quantity') is distinct from 'number' or (i->>'quantity')::numeric<=0)
 then raise exception 'Partidas de venta inválidas'; end if;
 if (p_args->>'p_manual_kind') is not null and (p_args->>'p_manual_kind') not in ('percent','fixed')
 then raise exception 'Descuento inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-sale-recovery:'||b::text||':'||u::text||':'||br::text,0));
 select * into r from pos_internal.web_sale_recovery where business_id=b and client_operation_id=op;
 if found then
   if r.user_id<>u or r.branch_id<>br or r.args<>p_args then raise exception using errcode='23505',message='Operación con otros datos'; end if;
   return jsonb_build_object('args',r.args,'status',r.status);
 end if;
 if exists(select 1 from pos_internal.web_sale_recovery where business_id=b and user_id=u and branch_id=br and acknowledged_at is null)
 then raise exception using errcode='23505',message='Existe una venta por conciliar en esta sucursal'; end if;
 insert into pos_internal.web_sale_recovery(business_id,client_operation_id,user_id,branch_id,args) values(b,op,u,br,p_args);
 return jsonb_build_object('args',p_args,'status','pending');
end $function$;

notify pgrst,'reload schema';
