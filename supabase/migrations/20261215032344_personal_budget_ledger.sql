-- Run as one transaction. No historical row rewrite, inferred source or balance snapshot.
set local lock_timeout = '4s';
create schema budget_private;
revoke all on schema budget_private from public, anon, authenticated;
grant usage on schema budget_private to authenticated;

alter table public.personal_entries
  add column operation text check (operation in ('income','expense','transfer','payment','save','withdraw','adjustment')),
  add column source_id uuid,
  add column voided_at timestamptz,
  add column scheduled boolean not null default false,
  add column revision integer not null default 0,
  add constraint personal_source_owner foreign key (owner_id,source_id)
    references public.personal_cards(owner_id,id);
create index personal_source_activity on public.personal_entries(owner_id,source_id,occurred_at desc,id desc)
  where source_id is not null;
create index personal_entry_day on public.personal_entries
  (owner_id,(coalesce(date_only,(occurred_at at time zone 'America/Mexico_City')::date)) desc,occurred_at desc,id desc);
create index personal_goal_owner on public.personal_entries(owner_id,goal_id) where goal_id is not null;

create table budget_private.requests (
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null, fingerprint bytea not null, result_id uuid not null,
  created_at timestamptz not null default now(), primary key(owner_id,request_id)
);
create table budget_private.events (
  seq bigint generated always as identity primary key, owner_id uuid not null,
  entity text not null, entity_id uuid not null, action text not null,
  recorded_at timestamptz not null default clock_timestamp(), before_state jsonb, after_state jsonb
);
create index personal_event_owner on budget_private.events(owner_id,entity_id,seq);
alter table budget_private.events enable row level security;
alter table budget_private.requests enable row level security;
revoke all on budget_private.requests,budget_private.events from public,anon,authenticated;
create policy event_reader on budget_private.events for select to authenticated using(owner_id=(select auth.uid()));
grant select on budget_private.events to authenticated;

-- Only financial fields. Exclude names, concepts, labels and bank metadata.
create function budget_private.journal() returns trigger language plpgsql security definer set search_path='' as $$
declare
  a jsonb := to_jsonb(old); b jsonb := to_jsonb(new);
  omit text[] := array['id','owner_id','concept','name','icon_key','color_key','bank_id','color_id','category'];
  label text := 'edit';
begin
  if new.owner_id is distinct from auth.uid() then raise exception 'Propietario inválido'; end if;
  if tg_op='INSERT' then label:='create';
  elsif a->>'voided_at' is distinct from b->>'voided_at' then
    label:=case when b->>'voided_at' is null then 'restore' else 'reverse' end;
  elsif a->>'completed_at' is distinct from b->>'completed_at' then
    label:=case when b->>'completed_at' is null then 'reopen' else 'complete' end;
  elsif a->>'archived_at' is distinct from b->>'archived_at' then label:='archive';
  elsif a->>'opening_available' is distinct from b->>'opening_available' then label:='adjustment';
  elsif a->>'scheduled' is distinct from b->>'scheduled' then label:='confirm';
  end if;
  insert into budget_private.events(owner_id,entity,entity_id,action,before_state,after_state)
    values(new.owner_id,tg_table_name,new.id,label,a-omit,b-omit);
  return new;
end $$;
revoke all on function budget_private.journal() from public,anon,authenticated;
create trigger personal_entry_events after insert or update on public.personal_entries
  for each row execute function budget_private.journal();
create trigger personal_card_events after insert or update on public.personal_cards
  for each row execute function budget_private.journal();
create trigger personal_goal_events after insert or update on public.personal_goals
  for each row execute function budget_private.journal();

-- No direct writes to entries, including privileges previously granted by column.
revoke insert,update,delete on public.personal_entries from public,anon,authenticated;
revoke update(amount,category,date_only,occurred_at) on public.personal_entries from public,anon,authenticated;
revoke insert,update on public.personal_goals from public,anon,authenticated;
revoke insert(icon_key,color_key),update(completed_at) on public.personal_goals from public,anon,authenticated;
grant insert(owner_id,name,target,icon_key,color_key) on public.personal_goals to authenticated;

-- The owner lock coordinates archiving, editing a balance and posting movements.
create function budget_private.lock_card() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.owner_id is distinct from auth.uid() then raise exception 'Propietario inválido'; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.owner_id::text, 8751));
  return new;
end $$;
revoke all on function budget_private.lock_card() from public,anon,authenticated;
create trigger budget_card_lock before update or insert on public.personal_cards
  for each row execute function budget_private.lock_card();

-- Keep the two pre-existing insert triggers and owner checks.
create or replace function public.check_personal_goal_open() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.personal_goals where owner_id=new.owner_id and id=new.goal_id
    and (completed_at is null or new.operation='withdraw') for share;
  if not found then raise exception 'La meta no admite esta operación'; end if;
  return new;
end $$;
create or replace function public.check_personal_card_active() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.personal_cards where owner_id=new.owner_id and id=new.card_id
    and (archived_at is null or (card_type='Crédito' and new.operation='payment'));
  if not found then raise exception 'Tarjeta no disponible'; end if;
  return new;
end $$;
revoke all on function public.check_personal_goal_open(),public.check_personal_card_active() from public,anon,authenticated;

-- One classification and one set of signed postings for all reports. A null source
-- on a new payment denotes explicit cash. A legacy payment has NO source posting.
create view public.personal_ledger with (security_invoker=true) as
with classified as (
  select e.id,e.owner_id,e.kind,e.amount,e.category,e.method,e.concept,e.occurred_at,e.date_only,
    e.card_id,e.source_id,e.goal_id,e.voided_at,e.revision,
    coalesce(e.date_only,(e.occurred_at at time zone 'America/Mexico_City')::date) as day,
    e.scheduled, e.scheduled or case when e.date_only is null then e.occurred_at>now()
      else e.date_only>(now() at time zone 'America/Mexico_City')::date end as pending,
    coalesce(e.operation,case when e.kind='Ingreso' and c.card_type='Crédito' then 'legacy_payment'
      when e.kind='Ingreso' then 'income' when e.kind='Gasto' then 'expense' else 'save' end) as op,
    e.operation is null and ((e.kind='Ingreso' and c.card_type='Crédito') or
      (e.card_id is null and e.method<>'Efectivo')) as unreconciled,
    c.card_type as destination_type
  from public.personal_entries e left join public.personal_cards c on c.owner_id=e.owner_id and c.id=e.card_id
  where e.owner_id=(select auth.uid())
)
select *,
  case when card_id is null then 0 when kind='Gasto' then -amount else amount end as card_delta,
  case when source_id is null then 0 when op='withdraw' then amount else -amount end as source_delta,
  case when op='transfer' and card_id is null then amount
       when op in ('transfer','payment') and source_id is null then -amount
       when method<>'Efectivo' or unreconciled then 0
       when op='withdraw' or kind='Ingreso' then amount else -amount end as cash_delta,
  case when op='save' then amount when op='withdraw' then -amount else 0 end as reserved_delta
from classified;
revoke all on public.personal_ledger from public,anon,authenticated;
grant select on public.personal_ledger to authenticated;

create function budget_private.post(request_id uuid, payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  action text := payload->>'action'; op text := payload->>'operation';
  target_id uuid := (payload->>'id')::uuid;
  dest uuid := (payload->>'card_id')::uuid; src uuid := (payload->>'source_id')::uuid;
  goal uuid := (payload->>'goal_id')::uuid;
  value numeric := (payload->>'amount')::numeric;
  d date := (payload->>'date')::date; tm time := (payload->>'time')::time;
  instant timestamptz; planned boolean; typ text; cat text; mode text;
  fingerprint bytea := sha256(convert_to(payload::text,'UTF8'));
  prior budget_private.requests%rowtype; original public.personal_entries%rowtype;
  saved numeric; minimum_saved numeric; opening numeric; delta numeric;
begin
  if who is null or request_id is null or payload is null or action is null
    or jsonb_typeof(payload)<>'object' or octet_length(payload::text)>4096
    then raise exception 'Solicitud inválida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,8751));
  select * into prior from budget_private.requests r where r.owner_id=who and r.request_id=post.request_id;
  if found then
    if prior.fingerprint<>fingerprint then raise exception 'Clave ya usada para otra solicitud'; end if;
    return prior.result_id;
  end if;
  if d is not null and (not isfinite(d) or d not between date '1000-01-01' and date '9998-12-31')
    or tm is not null and (d is null or tm>=time '24:00') then raise exception 'Fecha inválida'; end if;
  instant:=case when d is null then now() else (d+coalesce(tm,time '12:00')) at time zone 'America/Mexico_City' end;
  planned:=coalesce(case when tm is null then d>(now() at time zone 'America/Mexico_City')::date else instant>now() end,false);
  if tm is not null and (instant at time zone 'America/Mexico_City')<>d+tm then raise exception 'Hora inválida'; end if;
  if action in ('create','edit') and (value is null or not(value between 0.01 and 999999999999.99) or value<>round(value,2))
    then raise exception 'Importe inválido'; end if;
  if action='complete' then
    update public.personal_goals g set completed_at=now() where g.id=target_id and g.owner_id=who
      and g.completed_at is null and g.target <= (select coalesce(sum(reserved_delta),0)
        from public.personal_ledger where goal_id=g.id and not pending and voided_at is null);
    if not found then raise exception 'La meta no está disponible o no alcanzó el objetivo'; end if;
  elsif action='create' then
    if op is null or op not in ('income','expense','transfer','payment','save','withdraw','adjustment')
      or (op not in ('save','withdraw') and goal is not null)
      or (op in ('save','withdraw') and dest is not null)
      or (op in ('income','expense','adjustment') and src is not null)
      or (op='transfer' and dest is not distinct from src)
      or (op='payment' and dest is null)
      or (op in ('payment','transfer','save','withdraw') and src is null and coalesce(payload->>'source','')<>'cash')
      or (op='adjustment' and coalesce(payload->>'direction','') not in ('in','out'))
      then raise exception 'Operación inválida'; end if;
    if src is not null and not exists(select 1 from public.personal_cards where owner_id=who
        and id=src and card_type='Débito' and archived_at is null) then raise exception 'Cuenta no disponible'; end if;
    if dest is not null and not exists(select 1 from public.personal_cards where owner_id=who and id=dest
        and (archived_at is null or op='payment')
        and (op='expense' or (op='payment' and card_type='Crédito') or (op<>'payment' and card_type='Débito')))
      then raise exception 'Destino no disponible'; end if;
    typ:=case when op in ('save','withdraw') then 'Ahorro'
      when op='expense' or (op='adjustment' and payload->>'direction'='out') then 'Gasto' else 'Ingreso' end;
    mode:=case when dest is null and src is null then 'Efectivo' when dest is null and op='transfer' then 'Transferencia' else 'Tarjeta' end;
    cat:=case op when 'payment' then 'Abono' when 'transfer' then 'Transferencia' when 'save' then 'Ahorro'
      when 'withdraw' then 'Retiro' when 'expense' then coalesce(payload->>'category','Otros')
      when 'adjustment' then 'Ajuste' else 'Ingreso' end;
    insert into public.personal_entries(owner_id,kind,operation,amount,category,concept,method,
      card_id,source_id,goal_id,occurred_at,date_only,scheduled)
    values(who,typ,op,value,cat,trim(coalesce(payload->>'concept','')),mode,dest,src,goal,instant,
      case when tm is null then d end,planned) returning id into target_id;
  elsif action in ('edit','reverse','restore','confirm') then
    select * into original from public.personal_entries where id=target_id and owner_id=who for update;
    if not found or original.revision is distinct from (payload->>'revision')::integer
      or (action='restore')<>(original.voided_at is not null)
      then raise exception 'Registro no disponible o modificado'; end if;
    goal:=original.goal_id;
    op:=original.operation;
    if action='confirm' and (not original.scheduled or
      case when original.date_only is null then original.occurred_at>now()
        else original.date_only>(now() at time zone 'America/Mexico_City')::date end)
      then raise exception 'Aún no se puede confirmar'; end if;
    if action in ('confirm','restore') and exists(select 1 from public.personal_cards c where c.owner_id=who
       and c.archived_at is not null and (c.id=original.source_id or (c.id=original.card_id and op is distinct from 'payment')))
      then raise exception 'Cuenta archivada'; end if;
    update public.personal_entries set
      revision=revision+1, voided_at=case when action='reverse' then now() end,
      amount=case when action='edit' then value else amount end,
      category=case when action='edit' and kind='Gasto' and coalesce(operation,'expense')='expense'
        then coalesce(payload->>'category',category) else category end,
      occurred_at=case when action='edit' and d is not null then instant else occurred_at end,
      date_only=case when action='edit' and d is not null then case when tm is null then d end else date_only end,
      scheduled=case when action='confirm' then false when action='edit' and d is not null then planned or scheduled else scheduled end
    where owner_id=who and id=target_id;
  else raise exception 'Acción inválida';
  end if;

  -- Never allow a withdrawal or a retroactive change to overdraw the reserve.
  if action<>'complete' and (op in ('save','withdraw') or original.kind='Ahorro') then
    select coalesce(sum(reserved_delta),0),coalesce(min(balance),0) into saved,minimum_saved
    from (select reserved_delta,sum(reserved_delta) over (order by day) as balance
      from public.personal_ledger where goal_id is not distinct from goal and not pending and voided_at is null) s;
    if minimum_saved<0 then raise exception 'Ahorro insuficiente'; end if;
    update public.personal_goals set completed_at=null where owner_id=who and id=goal
      and completed_at is not null and target>saved;
  end if;
  -- Reject an unfunded internal transfer, card payment or reservation. Plain
  -- expenses can record a real overdraft. They must not be silently discarded.
  if action in ('create','edit','confirm','restore') and op in ('transfer','payment','save') then
    select source_id into src from public.personal_entries where owner_id=who and id=target_id;
    if src is null then
      select sum(cash_delta) into delta from public.personal_ledger where not pending and voided_at is null;
    else
      select opening_available into opening from public.personal_cards where owner_id=who and id=src;
      select opening+coalesce(sum(case when card_id=src then card_delta else source_delta end),0)
        into delta from public.personal_ledger where not pending and voided_at is null and (card_id=src or source_id=src);
    end if;
    if delta<0 then raise exception 'Saldo insuficiente'; end if;
  end if;
  insert into budget_private.requests(owner_id,request_id,fingerprint,result_id)
    values(who,request_id,fingerprint,target_id);
  return target_id;
end $$;
revoke all on function budget_private.post(uuid,jsonb) from public,anon,authenticated;
grant execute on function budget_private.post(uuid,jsonb) to authenticated;
create function public.personal_budget_post(request_id uuid,payload jsonb) returns uuid
language sql security invoker set search_path='' as $$select budget_private.post(request_id,payload)$$;
revoke all on function public.personal_budget_post(uuid,jsonb) from public,anon;
grant execute on function public.personal_budget_post(uuid,jsonb) to authenticated;
