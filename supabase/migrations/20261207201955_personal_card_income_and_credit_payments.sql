alter table public.personal_entries drop constraint personal_entries_check1,
 add constraint personal_entries_check1 check (card_id is null or (method = 'Tarjeta' and kind in ('Gasto','Ingreso')));
CREATE OR REPLACE FUNCTION public.check_personal_card_active()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare selected_type text;
begin
  select card_type into selected_type from public.personal_cards where owner_id = new.owner_id and id = new.card_id
    and archived_at is null for share;
  if not found then raise exception 'Esta tarjeta ya no está disponible'; end if;
  if new.kind = 'Ingreso' then
    new.category := case when selected_type = 'Crédito' then 'Abono' else 'Ingreso' end;
  end if;
  return new;
end;
$function$;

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
    select card_id, sum(case when kind = 'Ingreso' then -amount else amount end) over (partition by card_id order by occurred_at,id) as spent,
      row_number() over (partition by card_id order by occurred_at desc,id desc) as recent
    from public.personal_entries where owner_id = (select auth.uid()) and card_id is not null
  ), cards as (
    select c.id, c.name, c.card_type, c.cutoff_day, c.archived_at, c.credit_limit, c.opening_available, c.bank_id, c.color_id, c.payment_due_date, c.payment_pending_amount, c.payment_day,
      c.opening_available - coalesce(max(ch.spent) filter (where ch.recent = 1),0) as available,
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
    'cards', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('credit_charges',
      case when c.card_type = 'Crédito' and c.archived_at is null then coalesce((
        select jsonb_agg(jsonb_build_object('date', d.day, 'amount', d.amount) order by d.day)
        from (
          select coalesce(e.date_only, (e.occurred_at at time zone 'America/Mexico_City')::date) as day, sum(e.amount) as amount
          from public.personal_entries e
          where e.owner_id = (select auth.uid()) and e.card_id = c.id and e.kind = 'Gasto' and e.method = 'Tarjeta'
          group by 1
        ) d
      ), '[]'::jsonb) else '[]'::jsonb end,
      'credit_payments', case when c.card_type = 'Crédito' and c.archived_at is null then coalesce((
        select jsonb_agg(jsonb_build_object('date', d.day, 'amount', d.amount) order by d.day)
        from (
          select coalesce(e.date_only, (e.occurred_at at time zone 'America/Mexico_City')::date) as day, sum(e.amount) as amount
          from public.personal_entries e
          where e.owner_id = (select auth.uid()) and e.card_id = c.id and e.kind = 'Ingreso' and e.method = 'Tarjeta'
          group by 1
        ) d
      ), '[]'::jsonb) else '[]'::jsonb end) order by c.name,c.id) from cards c), '[]'),
    'goals', coalesce((select jsonb_agg(g order by name,id) from goals g), '[]'),
    'general', coalesce((select saved from savings where goal_id is null), 0),
    'entries', coalesce((select jsonb_agg(e order by occurred_at desc,id) from period_entries e), '[]')
  );
$function$;

CREATE OR REPLACE FUNCTION public.personal_budget_summary(period_start timestamp with time zone, period_end timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with savings as (
    select goal_id, sum(amount) saved from public.personal_entries
    where owner_id = (select auth.uid()) and kind = 'Ahorro' group by goal_id
  ), goals as (
    select g.id, g.name, g.target, coalesce(s.saved, 0) saved
    from public.personal_goals g left join savings s on g.id = s.goal_id
    where g.owner_id = (select auth.uid())
  ), charges as (
    select card_id, sum(case when kind = 'Ingreso' then -amount else amount end) over (partition by card_id order by occurred_at,id) as spent,
      row_number() over (partition by card_id order by occurred_at desc,id desc) as recent
    from public.personal_entries where owner_id = (select auth.uid()) and card_id is not null
  ), cards as (
    select c.id, c.name, c.card_type, c.cutoff_day, c.opening_available,
      c.opening_available - coalesce(max(ch.spent) filter (where ch.recent = 1),0) as available,
      coalesce(jsonb_agg(c.opening_available - ch.spent order by ch.recent desc)
        filter (where ch.recent is not null), '[]') as balances
    from public.personal_cards c left join charges ch on ch.card_id = c.id and ch.recent <= 15
    where c.owner_id = (select auth.uid()) group by c.id
  ), period_entries as (
    select id, category, kind, amount, concept, occurred_at, method, goal_id, card_id
    from public.personal_entries where owner_id = (select auth.uid())
    and occurred_at >= period_start and occurred_at < period_end
  )
  select jsonb_build_object(
    'cards', coalesce((select jsonb_agg(c order by name,id) from cards c), '[]'),
    'goals', coalesce((select jsonb_agg(g order by name,id) from goals g), '[]'),
    'general', coalesce((select saved from savings where goal_id is null), 0),
    'entries', coalesce((select jsonb_agg(e order by occurred_at desc,id) from period_entries e), '[]')
  );
$function$;
revoke all on function public.personal_budget_details(timestamptz,timestamptz,date,date) from public,anon;
grant execute on function public.personal_budget_details(timestamptz,timestamptz,date,date) to authenticated;