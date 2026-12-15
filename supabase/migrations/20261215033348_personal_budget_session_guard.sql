-- Make the private request journal explicitly deny all client access.
create policy no_client_access on budget_private.requests as restrictive for all
  to anon,authenticated using(false) with check(false);

-- Prevent a tab opened before an account switch from posting to the new owner.
-- This compares the UI context with the JWT. Only auth.uid() determines ownership.
create or replace function public.personal_budget_post(request_id uuid,payload jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is null or (payload ? 'owner' and (payload->>'owner')::uuid is distinct from auth.uid())
    then raise exception 'La sesión cambió'; end if;
  return budget_private.post(request_id,payload);
end $$;
revoke all on function public.personal_budget_post(uuid,jsonb) from public,anon;
grant execute on function public.personal_budget_post(uuid,jsonb) to authenticated;

-- Server-side request receipts also cover opening balances and new goals.
create function budget_private.open_account(request_id uuid,payload jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  fingerprint bytea:=sha256(convert_to(payload::text,'UTF8'));
  prior budget_private.requests%rowtype;
  result uuid;
begin
  if who is null or (payload->>'owner')::uuid is distinct from who or request_id is null
     or octet_length(payload::text)>4096 then raise exception 'Solicitud inválida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,8751));
  select * into prior from budget_private.requests r where r.owner_id=who and r.request_id=open_account.request_id;
  if found then
    if prior.fingerprint<>fingerprint then raise exception 'Clave ya usada para otra solicitud'; end if;
    return prior.result_id;
  end if;
  if payload->>'action'='goal' then
    if (payload->>'target')::numeric<>round((payload->>'target')::numeric,2) then raise exception 'Importe inválido'; end if;
    insert into public.personal_goals(owner_id,name,target,icon_key,color_key)
      values(who,trim(payload->>'name'),(payload->>'target')::numeric,payload->>'icon_key',payload->>'color_key')
      returning id into result;
  elsif payload->>'action'='card' then
    if (payload->>'opening_available')::numeric<>round((payload->>'opening_available')::numeric,2)
      or (payload->>'credit_limit')::numeric<>round((payload->>'credit_limit')::numeric,2)
      or (payload->>'card_type'='Crédito' and payload->>'credit_limit' is null) then raise exception 'Importe inválido'; end if;
    insert into public.personal_cards(owner_id,name,card_type,bank_id,color_id,opening_available,credit_limit,cutoff_day,payment_day)
      values(who,trim(payload->>'name'),payload->>'card_type',payload->>'bank_id',payload->>'color_id',
        (payload->>'opening_available')::numeric,(payload->>'credit_limit')::numeric,
        (payload->>'cutoff_day')::smallint,(payload->>'payment_day')::smallint) returning id into result;
  else raise exception 'Acción inválida';
  end if;
  insert into budget_private.requests(owner_id,request_id,fingerprint,result_id) values(who,request_id,fingerprint,result);
  return result;
end $$;
revoke all on function budget_private.open_account(uuid,jsonb) from public,anon;
grant execute on function budget_private.open_account(uuid,jsonb) to authenticated;
create function public.personal_budget_open(request_id uuid,payload jsonb) returns uuid
language sql security invoker set search_path='' as $$select budget_private.open_account(request_id,payload)$$;
revoke all on function public.personal_budget_open(uuid,jsonb) from public,anon;
grant execute on function public.personal_budget_open(uuid,jsonb) to authenticated;

revoke insert on public.personal_cards,public.personal_goals from public,anon,authenticated;
revoke insert(bank_id,color_id) on public.personal_cards from public,anon,authenticated;
revoke insert(owner_id,name,target,icon_key,color_key) on public.personal_goals from public,anon,authenticated;
