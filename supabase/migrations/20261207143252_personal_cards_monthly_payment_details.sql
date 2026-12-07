alter table public.personal_cards
  add column payment_due_date date,
  add column payment_pending_amount numeric(14,2),
  add constraint personal_cards_payment_details_check check (
    (payment_due_date is null and payment_pending_amount is null)
    or (card_type = 'Crédito' and payment_due_date is not null and payment_pending_amount is not null
      and payment_pending_amount >= 0 and payment_pending_amount <> 'NaN'::numeric)
  );
grant update (payment_due_date,payment_pending_amount) on public.personal_cards to authenticated;
CREATE OR REPLACE FUNCTION public.personal_budget_details(period_start timestamp with time zone, period_end timestamp with time zone, start_day date, end_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with savings as (
    select goal_id, sum(amount) saved from public.personal_entries
    where owner_id = (select auth.uid()) and kind = 'Ahorro' group by goal_id
  ), goals as (
    select g.id, g.name, g.target, g.completed_at, g.icon_key, g.color_key, coalesce(s.saved, 0) saved
    from public.personal_goals g left join savings s on g.id = s.goal_id
    where g.owner_id = (select auth.uid())
  ), charges as (
    select card_id, sum(amount) over (partition by card_id order by occurred_at,id) as spent,
      row_number() over (partition by card_id order by occurred_at desc,id desc) as recent
    from public.personal_entries where owner_id = (select auth.uid()) and card_id is not null
  ), cards as (
    select c.id, c.name, c.card_type, c.cutoff_day, c.archived_at, c.credit_limit, c.opening_available, c.bank_id, c.color_id, c.payment_due_date, c.payment_pending_amount,
      c.opening_available - coalesce(max(ch.spent),0) as available,
      coalesce(jsonb_agg(c.opening_available - ch.spent order by ch.recent desc)
        filter (where ch.recent is not null), '[]') as balances
    from public.personal_cards c left join charges ch on ch.card_id = c.id and ch.recent <= 15
    where c.owner_id = (select auth.uid()) group by c.id
  ), period_entries as (
    select id, category, kind, amount, concept, occurred_at, date_only, method, goal_id, card_id
    from public.personal_entries where owner_id = (select auth.uid())
    and ((date_only is null and occurred_at >= period_start and occurred_at < period_end)
      or (date_only >= start_day and date_only < end_day))
  )
  select jsonb_build_object(
    'cash_available', (
      select coalesce(sum(case when kind = 'Ingreso' then amount else -amount end), 0)
      from public.personal_entries
      where owner_id = (select auth.uid()) and method = 'Efectivo'
    ),
    'cards', coalesce((select jsonb_agg(c order by name,id) from cards c), '[]'),
    'goals', coalesce((select jsonb_agg(g order by name,id) from goals g), '[]'),
    'general', coalesce((select saved from savings where goal_id is null), 0),
    'entries', coalesce((select jsonb_agg(e order by occurred_at desc,id) from period_entries e), '[]')
  );
$function$;
revoke all on function public.personal_budget_details(timestamptz,timestamptz,date,date) from public,anon;
grant execute on function public.personal_budget_details(timestamptz,timestamptz,date,date) to authenticated;