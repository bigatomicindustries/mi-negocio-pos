-- History records only verified session metadata; no tokens, IPs or passwords.
create table pos_account_private.access_history (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  browser text not null check (char_length(browser) <= 300)
);
alter table pos_account_private.access_history enable row level security;
revoke all on pos_account_private.access_history from public, anon, authenticated;
create index access_history_owner_time_idx on pos_account_private.access_history(user_id,started_at desc);

create function pos_account_private.record_access()
returns void language plpgsql security definer set search_path = '' as $$
declare who uuid := auth.uid();
begin
  if who is null or not exists(select 1 from auth.sessions s
    where s.user_id=who and s.id::text=auth.jwt()->>'session_id'
      and (s.not_after is null or s.not_after>now())) then
    return;
  end if;
  -- Keep a snapshot of real sessions known at the time the web app validates the account.
  insert into pos_account_private.access_history(session_id,user_id,started_at,browser)
    select s.id,s.user_id,s.created_at,left(coalesce(s.user_agent,'Navegador desconocido'),300)
    from auth.sessions s where s.user_id=who and s.created_at>=now()-interval '90 days'
    on conflict (session_id) do nothing;
  delete from pos_account_private.access_history h where h.user_id=who and h.started_at<now()-interval '90 days';
end $$;
revoke all on function pos_account_private.record_access() from public,anon;
grant execute on function pos_account_private.record_access() to authenticated;
create function public.record_my_account_access()
returns void language sql security invoker set search_path='' as $$ select pos_account_private.record_access(); $$;
revoke all on function public.record_my_account_access() from public,anon;
grant execute on function public.record_my_account_access() to authenticated;

create function pos_account_private.read_access()
returns table (id uuid, started_at timestamptz, browser text)
language sql stable security definer set search_path='' as $$
  select h.session_id,h.started_at,h.browser from pos_account_private.access_history h
  where h.user_id=auth.uid() and h.started_at>=now()-interval '90 days'
    and exists(select 1 from auth.sessions s where s.user_id=auth.uid()
      and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>now()))
  order by h.started_at desc limit 50;
$$;
revoke all on function pos_account_private.read_access() from public,anon;
grant execute on function pos_account_private.read_access() to authenticated;
create function public.get_my_account_access_history()
returns table (id uuid, started_at timestamptz, browser text)
language sql stable security invoker set search_path='' as $$ select * from pos_account_private.read_access(); $$;
revoke all on function public.get_my_account_access_history() from public,anon;
grant execute on function public.get_my_account_access_history() to authenticated;
