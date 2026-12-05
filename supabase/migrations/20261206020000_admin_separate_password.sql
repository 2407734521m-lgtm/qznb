-- Admin separate login password (2026-12-06, user request):
-- the admin console gets its own password, independent from the main
-- site (Supabase Auth) password. Per-admin opt-in: admins without a
-- record here keep signing in with the main-site password exactly as
-- before, so existing admins are unaffected until they set one.
--
-- The separate password only replaces the first factor of admin
-- login; the six-digit secondary PIN gate (my_role) is unchanged.
-- The admin-account Edge Function verifies the separate password
-- through admin_verify_login_password() and, on success, mints a
-- normal Auth session server-side (magic-link token exchange), so
-- sessions, RLS and the PIN gate keep working as they do today.
--
-- Rollback: drop the three RPCs and the table. Admin login then
-- falls back to the main-site password path for everyone, because
-- the Edge Function treats "no record" as the legacy path. No
-- existing rows are modified by this migration.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.admin_login_passwords (
  user_id uuid primary key references auth.users(id) on delete cascade,
  password_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 5),
  window_started_at timestamptz,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz
);

alter table private.admin_login_passwords enable row level security;
revoke all on table private.admin_login_passwords from public, anon, authenticated;
grant select, insert, update, delete on table private.admin_login_passwords to service_role;

-- Whether the caller (a signed-in admin) has a separate admin
-- password. Mirrors admin_secondary_password_status: role check plus
-- record existence, never returns the hash.
create or replace function public.admin_login_password_status()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce((
    select p.role in ('admin', 'super_admin')
      and exists (
        select 1
        from private.admin_login_passwords s
        where s.user_id = p.id
      )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$function$;

revoke all on function public.admin_login_password_status() from public, anon;
grant execute on function public.admin_login_password_status() to authenticated;

comment on function public.admin_login_password_status() is
  'Returns true when the signed-in admin has set a separate admin login password.';

-- Resolve an admin-login identifier (username or email) to the
-- account id and login email, server-side only. Mirrors
-- resolve_login_email: case-insensitive, and an identifier matching
-- more than one profile/email resolves to no row instead of
-- guessing an account.
create or replace function public.admin_resolve_login_identity(p_ident text)
returns table (user_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $function$
  with ident as (
    select pg_catalog.btrim(coalesce(p_ident, '')) as value
  ),
  matched as (
    select distinct p.id as profile_id, e.email
    from public.profiles p
    join public.profile_emails e on e.profile_id = p.id
    cross join ident i
    where i.value <> ''
      and (
        (i.value like '%@%' and pg_catalog.lower(e.email) = pg_catalog.lower(i.value))
        or (i.value not like '%@%' and pg_catalog.lower(p.username::text) = pg_catalog.lower(i.value))
      )
  )
  select profile_id, email
  from matched
  where (select count(*) from matched) = 1;
$function$;

revoke all on function public.admin_resolve_login_identity(text) from public, anon, authenticated;
grant execute on function public.admin_resolve_login_identity(text) to service_role;

comment on function public.admin_resolve_login_identity(text) is
  'Service-role only. Resolves an admin login username or email to (user_id, email); ambiguous identifiers resolve to no row.';

-- Verify a separate admin password. Service-role only; called by
-- the admin-account Edge Function during admin login, password
-- setup and recovery. Returns ok / invalid / locked / not_set.
-- Failure counting and lockout mirror the secondary-PIN gate
-- (20261115030500): a 15-minute window, five failures lock
-- verification for 15 minutes. Accounts without a record still pay
-- one bcrypt comparison so timing does not reveal who has set a
-- separate password.
create or replace function public.admin_verify_login_password(p_user_id uuid, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_hash text;
  v_attempts integer;
  v_window_started_at timestamptz;
  v_locked_until timestamptz;
  v_dummy text;
begin
  if p_user_id is null or p_password is null or p_password = ''
     or pg_catalog.octet_length(p_password) > 72 then
    return 'invalid';
  end if;

  select s.password_hash, s.failed_attempts, s.window_started_at, s.locked_until
    into v_hash, v_attempts, v_window_started_at, v_locked_until
  from private.admin_login_passwords s
  where s.user_id = p_user_id
  for update;

  if not found then
    v_dummy := extensions.crypt(p_password, extensions.gen_salt('bf', 12));
    return 'not_set';
  end if;

  if v_locked_until is not null and v_locked_until > now() then
    v_dummy := extensions.crypt(p_password, v_hash);
    return 'locked';
  end if;

  if v_window_started_at is null
    or v_window_started_at <= now() - interval '15 minutes' then
    v_attempts := 0;
    v_window_started_at := now();
  end if;

  if extensions.crypt(p_password, v_hash) = v_hash then
    update private.admin_login_passwords
    set failed_attempts = 0,
        window_started_at = null,
        locked_until = null,
        last_success_at = now(),
        updated_at = now()
    where user_id = p_user_id;
    return 'ok';
  end if;

  v_attempts := v_attempts + 1;
  update private.admin_login_passwords
  set failed_attempts = v_attempts,
      window_started_at = v_window_started_at,
      locked_until = case
        when v_attempts >= 5 then now() + interval '15 minutes'
        else null
      end,
      updated_at = now()
  where user_id = p_user_id;

  if v_attempts >= 5 then
    return 'locked';
  end if;
  return 'invalid';
end;
$function$;

revoke all on function public.admin_verify_login_password(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_verify_login_password(uuid, text) to service_role;

comment on function public.admin_verify_login_password(uuid, text) is
  'Service-role only. Verifies a separate admin password with PIN-style lockout; returns ok/invalid/locked/not_set.';

-- Store or replace a separate admin password. Service-role only;
-- the Edge Function performs the credential, PIN and TOTP checks
-- before calling this. The target must currently be an admin.
create or replace function public.admin_upsert_login_password(p_user_id uuid, p_password text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_user_id is null or p_password is null
     or pg_catalog.char_length(p_password) < 8
     or pg_catalog.octet_length(p_password) > 72 then
    return false;
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_user_id
      and p.role in ('admin', 'super_admin')
  ) then
    return false;
  end if;

  insert into private.admin_login_passwords (user_id, password_hash)
  values (p_user_id, extensions.crypt(p_password, extensions.gen_salt('bf', 12)))
  on conflict (user_id) do update
    set password_hash = excluded.password_hash,
        failed_attempts = 0,
        window_started_at = null,
        locked_until = null,
        updated_at = now();

  return true;
end;
$function$;

revoke all on function public.admin_upsert_login_password(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_upsert_login_password(uuid, text) to service_role;

comment on function public.admin_upsert_login_password(uuid, text) is
  'Service-role only. Stores a bcrypt hash of the separate admin password for an admin account and clears its lockout state.';
