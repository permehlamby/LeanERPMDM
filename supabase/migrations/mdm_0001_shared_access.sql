-- mdm-ui on the SHARED Supabase project (the one finance-ui uses). Users and rights stay in one place; each app gets its own grant.
-- Run AFTER finance-ui's migrations 0001..0008 (it changes app_user_access, which finance-ui created).
-- Backward compatible: existing rows become app_code = 'finance-ui', and a session that is not bound to an app still gets finance-ui,
-- so finance-ui keeps working without any change.
--
-- Why a session binding: the core reads ONE app_code and one permission set from the token. The access token hook does not know
-- which app is signing in, and user_metadata is per user (not per session), so two apps open at once would overwrite each other.
-- Instead the app calls bind_session_to_app('mdm-ui') after login (checks that the user holds a grant for it) and refreshes the token.
-- The hook then finds the binding by session_id. A refresh keeps the session id, so the token stays an mdm-ui token for the whole session.

-- 1. One grant per user AND app.
alter table public.app_user_access add column app_code text not null default 'finance-ui';
alter table public.app_user_access drop constraint app_user_access_pkey;
alter table public.app_user_access add primary key (user_id, app_code);

-- 2. Permissions are bounded per app, in the table, so a typo in the dashboard cannot hand an app more than it is meant to hold.
--    finance-ui: the list of its migration 0008. mdm-ui: read.config, read.pii (names and addresses, logged by the core), write.config, write.master.
alter table public.app_user_access drop constraint permissions_within_app_scope;
alter table public.app_user_access add constraint permissions_within_app_scope check (
  (app_code = 'finance-ui' and permissions <@ array['read.config', 'read.ledger', 'journal.post', 'write.config', 'write.master', 'company.activate', 'period.admin', 'company.copy_setup']::text[])
  or
  (app_code = 'mdm-ui' and permissions <@ array['read.config', 'read.pii', 'write.config', 'write.master']::text[])
);

-- 3. Which app a session belongs to. No policies: only the function below (security definer) writes, only the auth service reads.
create table public.app_session_binding (
  session_id uuid primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  app_code   text not null,
  bound_at   timestamptz not null default now()
);
alter table public.app_session_binding enable row level security;
create policy auth_admin_reads_binding on public.app_session_binding
  as permissive for select to supabase_auth_admin using (true);
revoke all on table public.app_session_binding from anon, authenticated;
grant select on table public.app_session_binding to supabase_auth_admin;

create function public.bind_session_to_app(p_app_code text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  uid uuid := auth.uid();
begin
  if sid is null or uid is null then
    raise exception 'No session' using errcode = '28000';
  end if;
  -- Only an app the user has a grant for can be bound. Binding never grants anything.
  if not exists (select 1 from public.app_user_access where user_id = uid and app_code = p_app_code) then
    raise exception 'No access to app %', p_app_code using errcode = '42501';
  end if;
  delete from public.app_session_binding b where not exists (select 1 from auth.sessions s where s.id = b.session_id);
  insert into public.app_session_binding (session_id, user_id, app_code) values (sid, uid, p_app_code)
    on conflict (session_id) do update set app_code = excluded.app_code, bound_at = now();
end $$;
revoke execute on function public.bind_session_to_app(text) from public, anon;
grant execute on function public.bind_session_to_app(text) to authenticated;

-- 4. The hook: the app of the session (default finance-ui) decides which grant goes into the token.
create or replace function public.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable as $$
declare
  claims jsonb := event -> 'claims';
  uid uuid := (event ->> 'user_id')::uuid;
  sid uuid := nullif(claims ->> 'session_id', '')::uuid;
  wanted text;
  access record;
begin
  select app_code into wanted from public.app_session_binding where session_id = sid and user_id = uid;
  wanted := coalesce(wanted, 'finance-ui');

  select tenant_id, permissions into access
    from public.app_user_access where user_id = uid and app_code = wanted;

  -- No grant for the app: a valid login with no tenant and no permissions, so the core refuses every command.
  if found then
    claims := jsonb_set(claims, '{tenant_id}',   to_jsonb(access.tenant_id::text));
    claims := jsonb_set(claims, '{permissions}', to_jsonb(access.permissions));
    claims := jsonb_set(claims, '{app_code}',    to_jsonb(wanted));
  end if;
  return jsonb_set(event, '{claims}', claims);
end $$;
-- Grants on the hook function are kept by create or replace.
