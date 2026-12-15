set local lock_timeout='4s';
-- One consistent snapshot. Only summary buckets cross the wire on the homepage.
create function public.personal_budget_overview(start_day date,end_day date,reference_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
with dates as (
  select date_trunc('month',reference_day::timestamp)::date as m,
    (now() at time zone 'America/Mexico_City')::date as today
), posted as materialized (
  select day,kind,op,case when op='expense' then category else '' end category,amount,
    card_id,source_id,goal_id,card_delta,source_delta,cash_delta,reserved_delta,
    unreconciled,destination_type,occurred_at,id
  from public.personal_ledger where not pending and voided_at is null
), savings as (
  select goal_id,sum(reserved_delta) saved from posted where kind='Ahorro' group by goal_id
), goals as (
  select g.id,g.name,g.icon_key,g.color_key,g.completed_at,g.target,coalesce(s.saved,0) saved
  from public.personal_goals g left join savings s on s.goal_id=g.id where g.owner_id=(select auth.uid())
), legs as (
  select card_id,day,occurred_at,id,card_delta delta,destination_type='Crédito' credit from posted where card_id is not null
  union all
  select source_id,day,occurred_at,id,source_delta,false from posted where source_id is not null
), credit_days as (
  select card_id,day,sum(-delta) filter (where delta<0) charges,sum(delta) filter (where delta>0) payments
  from legs where credit group by card_id,day
), cycles as (
  select card_id,
    jsonb_agg(jsonb_build_object('date',day,'amount',charges) order by day) filter(where charges>0) charges,
    jsonb_agg(jsonb_build_object('date',day,'amount',payments) order by day) filter(where payments>0) payments
  from credit_days group by card_id
), card_totals as (
  select card_id,sum(delta) change from legs group by card_id
), cards as (
  select c.id,c.name,c.card_type,c.cutoff_day,c.payment_day,c.payment_due_date,c.payment_pending_amount,
    c.opening_available,c.credit_limit,c.archived_at,c.bank_id,c.color_id,
    c.opening_available+coalesce(t.change,0) available,'[]'::jsonb balances,
    coalesce(y.charges,'[]') credit_charges,coalesce(y.payments,'[]') credit_payments
  from public.personal_cards c left join card_totals t on t.card_id=c.id left join cycles y on y.card_id=c.id
  where c.owner_id=(select auth.uid())
), buckets as (
  select day date_only,kind,category,op,sum(amount) amount,
    sum(cash_delta + source_delta + case when destination_type='Débito' then card_delta else 0 end) flow
  from posted,dates
  where day>=start_day and day<end_day or day>=m and day<m+interval '1 month' or day between today-6 and today
  group by day,kind,category,op
), totals as (
  select coalesce(sum(cash_delta),0) cash,coalesce(sum(reserved_delta),0) reserved,
    count(*) filter(where unreconciled) unresolved from posted
)
select jsonb_build_object(
  'cards',coalesce((select jsonb_agg(c order by name,id) from cards c),'[]'),
  'goals',coalesce((select jsonb_agg(g order by name,id) from goals g),'[]'),
  'general',coalesce((select saved from savings where goal_id is null),0),
  'cash_available',cash,'reserved',reserved,'unresolved',unresolved,
  'today',today,'entries',coalesce((select jsonb_agg(b order by date_only) from buckets b),'[]')
) from totals,dates;
$$;
revoke all on function public.personal_budget_overview(date,date,date) from public,anon;
grant execute on function public.personal_budget_overview(date,date,date) to authenticated;

create function budget_private.search_key(term text) returns text
language sql immutable security invoker set search_path='' as $$
select translate(lower(term),'áéíóúüñÁÉÍÓÚÜÑ','aeiouunAEIOUUN')
$$;
revoke all on function budget_private.search_key(text) from public,anon;
grant execute on function budget_private.search_key(text) to authenticated;

create function public.personal_budget_history(start_day date,end_day date,filter_name text,
  search_text text,page_number int,account_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
select coalesce(jsonb_agg(t order by t.day desc,t.occurred_at desc,t.id desc),'[]') from (
  select l.id,l.kind,l.category,l.amount,l.concept,l.method,l.goal_id,l.card_id,l.source_id,
    l.day,l.occurred_at,l.date_only,l.revision,l.voided_at,l.op,l.unreconciled,l.pending,l.scheduled,
    l.source_delta,l.card_delta
  from public.personal_ledger l
  left join public.personal_cards c on c.id=l.card_id and c.owner_id=l.owner_id
  left join public.personal_cards s on s.id=l.source_id and s.owner_id=l.owner_id
  left join public.personal_goals g on g.id=l.goal_id and g.owner_id=l.owner_id
  where (account_id is null or account_id=l.card_id or account_id=l.source_id)
    and l.day>=start_day and l.day<end_day
    and (filter_name='Revertidos')=(l.voided_at is not null)
    and case filter_name when 'Todos' then true when 'Revertidos' then true when 'Programados' then l.pending
      when 'Abono' then l.op in ('payment','legacy_payment') when 'Transferencia' then l.op='transfer'
      when 'Ahorro' then l.op in ('save','withdraw') when 'Ingreso' then l.op='income'
      when 'Gasto' then l.op='expense' when 'Ajuste' then l.op='adjustment' else false end
    and (search_text='' or strpos(budget_private.search_key(concat_ws(' ',l.concept,l.category,l.method,
      c.name,s.name,g.name,case when l.op in ('income','expense','save') then l.kind end)),
      budget_private.search_key(trim(search_text)))>0)
  order by l.day desc,l.occurred_at desc,l.id desc limit 26 offset 25::bigint*greatest(page_number,0)
) t;
$$;
revoke all on function public.personal_budget_history(date,date,text,text,int,uuid) from public,anon;
grant execute on function public.personal_budget_history(date,date,text,text,int,uuid) to authenticated;

-- Compatibility for old readers. Never report internal transfers as income or expense.
create or replace function public.personal_budget_details(period_start timestamptz,period_end timestamptz,start_day date,end_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
select public.personal_budget_overview(start_day,end_day,start_day) || jsonb_build_object('entries',
  coalesce((select jsonb_agg(to_jsonb(e) order by e.occurred_at desc,e.id desc) from (
    select id,category,kind,case when op='withdraw' then -amount else amount end amount,concept,occurred_at,
      date_only,method,goal_id,card_id,op,source_id,unreconciled
    from public.personal_ledger where not pending and voided_at is null
      and op not in ('transfer','adjustment','payment','legacy_payment')
      and ((date_only is null and occurred_at>=period_start and occurred_at<period_end)
        or (date_only>=start_day and date_only<end_day))
  ) e),'[]'));
$$;
create or replace function public.personal_budget_summary(period_start timestamptz,period_end timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
select public.personal_budget_details(period_start,period_end,
  (period_start at time zone 'America/Mexico_City')::date,(period_end at time zone 'America/Mexico_City')::date);
$$;
revoke all on function public.personal_budget_details(timestamptz,timestamptz,date,date),
  public.personal_budget_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.personal_budget_details(timestamptz,timestamptz,date,date),
  public.personal_budget_summary(timestamptz,timestamptz) to authenticated;
