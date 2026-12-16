-- Personal account management. No broad profile update permission.
revoke update on public.profiles from authenticated, anon, public;
revoke update (id,role,active,business_id,created_at,updated_at) on public.profiles from authenticated, anon, public;
revoke update (full_name) on public.profiles from anon, public;
grant update (full_name) on public.profiles to authenticated;
create policy "Usuarios pueden editar su propio nombre" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and active)
  with check (id = (select auth.uid()) and active
    and full_name = btrim(full_name)
    and char_length(full_name) between 1 and 100
    and full_name !~ '[[:cntrl:]]');

-- The auth schema is not exposed through PostgREST. Expose only a narrow,
-- caller-owned session summary through an invoker wrapper.
create schema if not exists pos_account_private;
revoke all on schema pos_account_private from public, anon;
grant usage on schema pos_account_private to authenticated;
create or replace function pos_account_private.session_summary()
returns table (id uuid, started_at timestamptz, last_activity timestamptz, browser text, current_session boolean)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at),
    left(coalesce(s.user_agent, 'Navegador desconocido'), 300),
    s.id::text = coalesce(auth.jwt()->>'session_id','')
  from auth.sessions s
  where auth.uid() is not null and s.user_id = auth.uid()
    and (s.not_after is null or s.not_after > now())
    and exists (select 1 from auth.sessions own where own.user_id = auth.uid()
      and own.id::text = auth.jwt()->>'session_id' and (own.not_after is null or own.not_after > now()))
  order by (s.id::text = coalesce(auth.jwt()->>'session_id','')) desc, s.created_at desc
  limit 100;
$$;
revoke all on function pos_account_private.session_summary() from public, anon;
grant execute on function pos_account_private.session_summary() to authenticated;
create or replace function public.get_my_account_sessions()
returns table (id uuid, started_at timestamptz, last_activity timestamptz, browser text, current_session boolean)
language sql stable security invoker set search_path = ''
as $$ select * from pos_account_private.session_summary(); $$;
revoke all on function public.get_my_account_sessions() from public, anon;
grant execute on function public.get_my_account_sessions() to authenticated;
