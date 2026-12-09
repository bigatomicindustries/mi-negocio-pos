-- Anonymous aggregate history; no business or user identifiers are retained.
create table if not exists platform_admin_private.executive_daily_events (
  day date primary key, registrations bigint not null default 0, cancellations bigint not null default 0
);
create table if not exists platform_admin_private.executive_daily_snapshots (
  day date primary key, observed_at timestamptz not null, businesses bigint not null,
  paying bigint not null, mrr numeric not null
);
create table if not exists platform_admin_private.executive_history_config (
  singleton boolean primary key default true check(singleton), started_at timestamptz not null default now()
);
alter table platform_admin_private.executive_daily_events enable row level security;
alter table platform_admin_private.executive_daily_snapshots enable row level security;
alter table platform_admin_private.executive_history_config enable row level security;
revoke all on platform_admin_private.executive_daily_events, platform_admin_private.executive_daily_snapshots, platform_admin_private.executive_history_config from public, anon, authenticated;
insert into platform_admin_private.executive_history_config(singleton) values(true) on conflict do nothing;
-- Seed only retained registrations; earlier deleted tenants cannot be reconstructed.
insert into platform_admin_private.executive_daily_events(day,registrations)
select (b.created_at at time zone 'America/Mexico_City')::date,count(*) from public.businesses b group by 1
on conflict(day) do nothing;

create or replace function platform_admin_private.track_executive_events()
returns trigger language plpgsql security definer set search_path='' as $event$
declare event_day date := (now() at time zone 'America/Mexico_City')::date;
begin
  if tg_table_name='businesses' and tg_op='INSERT' then
    insert into platform_admin_private.executive_daily_events as d(day,registrations) values(event_day,1)
    on conflict(day) do update set registrations=d.registrations+1;
  elsif tg_table_name='subscriptions' then
    -- Count transitions out of an external paid agreement, including permanent deletion.
    if old.mercadopago_subscription_id is not null and old.status in ('active','past_due') then
      if tg_op='DELETE' or (tg_op='UPDATE' and new.status='cancelled') then
        insert into platform_admin_private.executive_daily_events as d(day,cancellations) values(event_day,1)
        on conflict(day) do update set cancellations=d.cancellations+1;
      end if;
    end if;
  end if;
  return null;
end $event$;
revoke all on function platform_admin_private.track_executive_events() from public,anon,authenticated;
create trigger executive_registration_event after insert on public.businesses for each row execute function platform_admin_private.track_executive_events();
create trigger executive_subscription_cancellation_event after update of status or delete on public.subscriptions for each row execute function platform_admin_private.track_executive_events();

create or replace function platform_admin_private.executive_summary()
returns jsonb language plpgsql security definer set search_path='' as $dashboard$
declare
  today date := (now() at time zone 'America/Mexico_City')::date;
  since30 timestamptz := ((now() at time zone 'America/Mexico_City')::date-29)::timestamp at time zone 'America/Mexico_City';
  tracked_at timestamptz;
  tracked_day date;
  n_business bigint; n_active bigint; n_trials bigint; n_expiring bigint; n_payment_due bigint;
  n_paying bigint; n_legacy bigint; monthly numeric; n_inactive bigint; n_users bigint;
  n_prospects bigint; n_open bigint; n_captured bigint; n_converted bigint; n_sales bigint; volume numeric;
  prior_paying bigint; cancel30 bigint; churn numeric; result jsonb;
begin
  if auth.uid() is null or not public.is_platform_admin() then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  select started_at into tracked_at from platform_admin_private.executive_history_config where singleton;
  tracked_day := (tracked_at at time zone 'America/Mexico_City')::date;
  select count(*),count(*) filter(where b.active),
    count(*) filter(where b.active and pos_private.trial_end(b.id)>now())
  into n_business,n_active,n_trials from public.businesses b;

  -- Count only currently active, authorized and linked v1 agreements, not test/manual/free plans.
  select count(*),coalesce(sum(pr.amount_cents::numeric/100/pr.interval_months),0)
    into n_paying,monthly
  from public.subscriptions s
  join public.billing_contracts c on c.business_id=s.business_id and c.provider_id=s.mercadopago_subscription_id
  join public.billing_prices pr on pr.id=c.price_id and pr.currency='MXN' and pr.interval_months>0 and pr.plan_id=s.plan_id
  where s.status='active' and c.status='authorized'
    and (s.current_period_ends_at is null or s.current_period_ends_at>now());
  select count(*) into n_legacy from public.subscriptions s
  where s.mercadopago_subscription_id is not null and s.status in ('active','past_due')
    and not exists(select 1 from public.billing_contracts c where c.business_id=s.business_id and c.provider_id=s.mercadopago_subscription_id);
  select count(*) into n_expiring from public.subscriptions s
  where s.status='active' and s.mercadopago_subscription_id is not null
    and s.current_period_ends_at between now() and now()+interval '7 days';
  select count(*) into n_payment_due from public.subscriptions s
  where s.status='past_due' or (s.status='active' and s.mercadopago_subscription_id is not null and (
    s.current_period_ends_at<=now() or exists(
      select 1 from public.billing_contracts c
      cross join lateral (select i.payment_status from public.billing_invoices i where i.contract_id=c.id order by i.provider_updated_at desc,i.provider_invoice_id desc limit 1) latest
      where c.business_id=s.business_id and c.provider_id=s.mercadopago_subscription_id and latest.payment_status in ('pending','in_process','rejected')
    )
  ));
  select count(*) into n_users from public.profiles p join public.businesses b on b.id=p.business_id
  join auth.users u on u.id=p.id where p.active and b.active and u.last_sign_in_at>=since30;
  select count(*) into n_inactive from public.businesses b
  where b.active and b.created_at<since30
    and not exists(select 1 from public.sales s where s.business_id=b.id and s.created_at>=since30)
    and not exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.business_id=b.id and p.active and u.last_sign_in_at>=since30);
  select count(*),count(*) filter(where estado in ('nuevo','contactado','demo_agendada','en_negociacion')),
    count(*) filter(where primer_registro>=since30),
    count(*) filter(where primer_registro>=since30 and estado='convertido')
  into n_prospects,n_open,n_captured,n_converted from public.crm_prospectos_unicos;
  select count(*),coalesce(sum(s.total),0) into n_sales,volume from public.sales s where s.created_at>=since30;

  insert into platform_admin_private.executive_daily_snapshots as d(day,observed_at,businesses,paying,mrr)
    values(today,now(),n_business,n_paying,monthly)
    on conflict(day) do update set observed_at=excluded.observed_at,businesses=excluded.businesses,paying=excluded.paying,mrr=excluded.mrr
    where d.observed_at<=excluded.observed_at;
  select paying into prior_paying from platform_admin_private.executive_daily_snapshots where day=today-30;
  select coalesce(sum(cancellations),0) into cancel30 from platform_admin_private.executive_daily_events where day>today-30 and day<=today;
  -- Approximate gross subscription churn (events, not unique cohort), only once baseline exists.
  if tracked_day<today-30 and prior_paying>0 then churn:=round(cancel30*100.0/prior_paying,2); end if;

  select jsonb_build_object(
    'asOf',now(),'trackingSince',tracked_at,'businesses',n_business,'active',n_active,'trials',n_trials,
    'paying',n_paying,'mrr',round(monthly,2),'arr',round(monthly*12,2),'arpu',case when n_paying>0 then round(monthly/n_paying,2) end,
    'legacyUnverified',n_legacy,'paymentDue',n_payment_due,'expiring',n_expiring,'inactive',n_inactive,
    'activeUsers',n_users,'prospects',n_prospects,'openProspects',n_open,'captured30',n_captured,
    'conversion',case when n_captured>0 then round(n_converted*100.0/n_captured,2) end,
    'sales30',n_sales,'salesVolume30',volume,'churn',churn,
    'months',(select coalesce(jsonb_agg(jsonb_build_object(
       'month',m.month_start::date,
       'registrations',coalesce(e.registrations,0),
       'deletions',coalesce(d.deletions,0),
       'cancellations',case when (m.month_start+interval '1 month')::date>tracked_day then coalesce(e.cancellations,0) end,
       'sales',coalesce(s.sales,0),
       'income',coalesce(i.income,0)
     ) order by m.month_start),'[]'::jsonb)
     from generate_series(date_trunc('month',today::timestamp)-interval '5 months',date_trunc('month',today::timestamp),interval '1 month') m(month_start)
     left join (select date_trunc('month',day::timestamp) as month_start,sum(registrations) registrations,sum(cancellations) cancellations from platform_admin_private.executive_daily_events where day>=date_trunc('month',today::timestamp)-interval '5 months' group by 1) e on e.month_start=m.month_start
     left join (select date_trunc('month',deleted_at at time zone 'America/Mexico_City') as month_start,count(*) deletions from platform_admin_private.business_deletions group by 1) d on d.month_start=m.month_start
     left join (select date_trunc('month',created_at at time zone 'America/Mexico_City') as month_start,count(*) sales from public.sales where created_at>=((date_trunc('month',today::timestamp)-interval '5 months') at time zone 'America/Mexico_City') group by 1) s on s.month_start=m.month_start
     left join (select date_trunc('month',provider_updated_at at time zone 'America/Mexico_City') as month_start,sum(amount_cents::numeric/100) income from public.billing_invoices where currency='MXN' and payment_status='approved' and provider_updated_at>=((date_trunc('month',today::timestamp)-interval '5 months') at time zone 'America/Mexico_City') group by 1) i on i.month_start=m.month_start),
    'snapshots',(select coalesce(jsonb_agg(jsonb_build_object('day',day,'businesses',businesses,'mrr',round(mrr,2)) order by day),'[]'::jsonb) from platform_admin_private.executive_daily_snapshots where day>=today-89)
  ) into result;
  return result;
end $dashboard$;
revoke all on function platform_admin_private.executive_summary() from public,anon,authenticated;
grant usage on schema platform_admin_private to authenticated;
grant execute on function platform_admin_private.executive_summary() to authenticated;
create or replace function public.get_platform_executive_summary()
returns jsonb language sql security invoker set search_path='' as $wrapper$
select platform_admin_private.executive_summary();
$wrapper$;
revoke all on function public.get_platform_executive_summary() from public,anon,authenticated;
grant execute on function public.get_platform_executive_summary() to authenticated;
notify pgrst,'reload schema';
