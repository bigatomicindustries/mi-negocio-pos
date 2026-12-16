-- MSI: a single ledger debit; statement allocations are metadata, not duplicate postings.
set local lock_timeout='4s';
alter table public.personal_entries add column msi jsonb;
alter table public.personal_entries add constraint personal_msi_shape check (msi is null or (jsonb_typeof(msi)='object' and kind='Gasto' and card_id is not null and operation in ('expense','adjustment')));
create or replace function budget_private.post(request_id uuid, payload jsonb) returns uuid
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
  plan jsonb; requested jsonb := payload->'msi'; card_record public.personal_cards%rowtype;
  months int; first_no int; first_cut date; cut_day int; pay_day int; imported boolean; total_cents bigint; regular bigint; expected_cut date; today date := (now() at time zone 'America/Mexico_City')::date;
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
  if requested is not null and requested <> 'null'::jsonb then
    if action<>'create' or op<>'expense' or dest is null or jsonb_typeof(requested)<>'object' then raise exception 'Plan MSI inválido'; end if;
    select * into card_record from public.personal_cards where owner_id=who and id=dest and card_type='Crédito' and archived_at is null;
    if not found or card_record.cutoff_day is null or card_record.payment_day is null then raise exception 'Configura corte y pago de la tarjeta'; end if;
    cut_day:=card_record.cutoff_day; pay_day:=card_record.payment_day;
    months:=(requested->>'months')::int; first_no:=(requested->>'first_number')::int;
    first_cut:=(requested->>'first_cutoff')::date; imported:=(requested->>'imported')::boolean;
    if months is null or months not between 2 and 36 or first_no is null or first_no not between 1 and months
      or imported is null or first_cut is null or not isfinite(first_cut) or first_cut not between date '1000-01-01' and date '9995-12-31'
      or value is null or value*100<months or (not imported and (first_no<>1 or d is null or d>today or tm is not null or first_cut<d))
      or (imported and (d is not null or tm is not null)) then raise exception 'Plan MSI inválido'; end if;
    expected_cut:=date_trunc('month',first_cut::timestamp)::date + (least(cut_day,extract(day from (date_trunc('month',first_cut::timestamp)+interval '1 month - 1 day'))::int)-1);
    if expected_cut<>first_cut or first_cut>today+interval '2 months' then raise exception 'Plan MSI inválido'; end if;
    total_cents:=(value*100)::bigint; regular:=total_cents/months;
    plan:=jsonb_build_object('total_cents',total_cents,'months',months,'first_number',first_no,'first_cutoff',first_cut,'cutoff_day',cut_day,'payment_day',pay_day,'imported',imported);
    if imported then value:=(total_cents-regular*(first_no-1))::numeric/100; end if;
  end if;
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
      card_id,source_id,goal_id,occurred_at,date_only,scheduled,msi)
    values(who,typ,case when imported then 'adjustment' else op end,value,cat,trim(coalesce(payload->>'concept','')),mode,dest,src,goal,instant,
      case when tm is null then d end,planned,plan) returning id into target_id;
  elsif action in ('edit','reverse','restore','confirm') then
    select * into original from public.personal_entries where id=target_id and owner_id=who for update;
    if not found or original.revision is distinct from (payload->>'revision')::integer
      or (action='restore')<>(original.voided_at is not null)
      then raise exception 'Registro no disponible o modificado'; end if;
    if original.msi is not null and action='edit' then raise exception 'El plan MSI no admite edición directa'; end if;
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

create or replace function public.personal_budget_overview(start_day date,end_day date,reference_day date)
returns jsonb language sql stable security invoker set search_path='' as $$
with dates as (
  select date_trunc('month',reference_day::timestamp)::date as m,
    (now() at time zone 'America/Mexico_City')::date as today
), posted as materialized (
  select l.day,l.kind,l.op,case when l.op='expense' then l.category else '' end category,l.amount,
    l.card_id,l.source_id,l.goal_id,l.card_delta,l.source_delta,l.cash_delta,l.reserved_delta,
    l.unreconciled,l.destination_type,l.occurred_at,l.id,e.msi,e.concept
  from public.personal_ledger l join public.personal_entries e on e.id=l.id and e.owner_id=l.owner_id where not l.pending and l.voided_at is null
), savings as (
  select goal_id,sum(reserved_delta) saved from posted where kind='Ahorro' group by goal_id
), goals as (
  select g.id,g.name,g.icon_key,g.color_key,g.completed_at,g.target,coalesce(s.saved,0) saved
  from public.personal_goals g left join savings s on s.goal_id=g.id where g.owner_id=(select auth.uid())
), legs as (
  select card_id,day,occurred_at,id,card_delta delta,destination_type='Crédito' credit,msi from posted where card_id is not null
  union all
  select source_id,day,occurred_at,id,source_delta,false,null::jsonb from posted where source_id is not null
), credit_days as (
  select card_id,day,sum(-delta) filter (where delta<0) charges,sum(delta) filter (where delta>0) payments
  from legs where credit and msi is null group by card_id,day
), cycles as (
  select card_id,
    jsonb_agg(jsonb_build_object('date',day,'amount',charges) order by day) filter(where charges>0) charges,
    jsonb_agg(jsonb_build_object('date',day,'amount',payments) order by day) filter(where payments>0) payments
  from credit_days group by card_id
), plans as (
  select card_id,jsonb_agg(msi || jsonb_build_object('id',id,'date',day,'concept',concept) order by day,id) installments
  from posted where msi is not null group by card_id
), card_totals as (
  select card_id,sum(delta) change from legs group by card_id
), cards as (
  select c.id,c.name,c.card_type,c.cutoff_day,c.payment_day,c.payment_due_date,c.payment_pending_amount,
    c.opening_available,c.credit_limit,c.archived_at,c.bank_id,c.color_id,
    c.opening_available+coalesce(t.change,0) available,'[]'::jsonb balances,
    coalesce(y.charges,'[]') credit_charges,coalesce(y.payments,'[]') credit_payments,coalesce(p.installments,'[]') installments
  from public.personal_cards c left join card_totals t on t.card_id=c.id left join cycles y on y.card_id=c.id left join plans p on p.card_id=c.id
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

create or replace function public.personal_budget_history(start_day date,end_day date,filter_name text,
  search_text text,page_number int,account_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
select coalesce(jsonb_agg(t order by t.day desc,t.occurred_at desc,t.id desc),'[]') from (
  select l.id,l.kind,l.category,l.amount,l.concept,l.method,l.goal_id,l.card_id,l.source_id,
    l.day,l.occurred_at,l.date_only,l.revision,l.voided_at,l.op,l.unreconciled,l.pending,l.scheduled,
    l.source_delta,l.card_delta,e.msi
  from public.personal_ledger l join public.personal_entries e on e.id=l.id and e.owner_id=l.owner_id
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

