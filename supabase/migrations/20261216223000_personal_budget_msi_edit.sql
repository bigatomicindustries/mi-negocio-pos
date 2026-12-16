-- Edit MSI in place using the existing locked, revisioned and audited posting RPC.
set local lock_timeout='4s';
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
  purchase_date date; months int; first_no int; first_cut date; cut_day int; pay_day int; imported boolean; total_cents bigint; regular bigint; expected_cut date; today date := (now() at time zone 'America/Mexico_City')::date;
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
    if jsonb_typeof(requested)<>'object' or action not in ('create','edit') then raise exception 'Plan MSI inválido'; end if;
    if action='edit' then
      select * into original from public.personal_entries where id=target_id and owner_id=who for update;
      if not found or original.revision is distinct from (payload->>'revision')::integer or original.voided_at is not null then raise exception 'Registro no disponible o modificado'; end if;
      if original.msi is null then raise exception 'Plan MSI inválido'; end if;
      dest:=original.card_id; op:=original.operation;
    elsif op is distinct from 'expense' or dest is null then raise exception 'Plan MSI inválido'; end if;
    select * into card_record from public.personal_cards where owner_id=who and id=dest and card_type='Crédito' and archived_at is null;
    if not found then raise exception 'Cuenta archivada'; end if;
    if action='edit' then
      cut_day:=(original.msi->>'cutoff_day')::int; pay_day:=(original.msi->>'payment_day')::int;
      if coalesce((requested->>'refresh_cycle')::boolean,false) then cut_day:=card_record.cutoff_day; pay_day:=card_record.payment_day; end if;
    else cut_day:=card_record.cutoff_day; pay_day:=card_record.payment_day; end if;
    if cut_day is null or pay_day is null then raise exception 'Configura corte y pago de la tarjeta'; end if;
    months:=(requested->>'months')::int; first_no:=(requested->>'first_number')::int;
    first_cut:=(requested->>'first_cutoff')::date; imported:=(requested->>'imported')::boolean;
    purchase_date:=case when imported then (requested->>'purchase_date')::date else d end;
    if action='edit' and imported is distinct from (original.msi->>'imported')::boolean then raise exception 'Plan MSI inválido'; end if;
    if purchase_date is not null and (not isfinite(purchase_date) or purchase_date not between date '1000-01-01' and today or purchase_date>first_cut) then raise exception 'Fecha inválida'; end if;
    if months is null or months not between 2 and 36 or first_no is null or first_no not between 1 and months
      or imported is null or first_cut is null or not isfinite(first_cut) or first_cut not between date '1000-01-01' and date '9995-12-31'
      or value is null or value*100<months or (not imported and (first_no<>1 or d is null or d>today or tm is not null or first_cut<d))
      or (imported and (d is not null or tm is not null)) then raise exception 'Plan MSI inválido'; end if;
    expected_cut:=date_trunc('month',first_cut::timestamp)::date + (least(cut_day,extract(day from (date_trunc('month',first_cut::timestamp)+interval '1 month - 1 day'))::int)-1);
    if expected_cut<>first_cut or first_cut>today+interval '2 months' then raise exception 'Plan MSI inválido'; end if;
    total_cents:=(value*100)::bigint; regular:=total_cents/months;
    plan:=jsonb_build_object('total_cents',total_cents,'months',months,'first_number',first_no,'first_cutoff',first_cut,'cutoff_day',cut_day,'payment_day',pay_day,'imported',imported,'purchase_date',purchase_date);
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
    if original.msi is not null and action='edit' and plan is null then raise exception 'Plan MSI inválido'; end if;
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
      msi=case when action='edit' and plan is not null then plan else msi end,
      concept=case when action='edit' and plan is not null then trim(coalesce(payload->>'concept',concept)) else concept end,
      category=case when action='edit' and kind='Gasto' and (coalesce(operation,'expense')='expense' or plan is not null)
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
