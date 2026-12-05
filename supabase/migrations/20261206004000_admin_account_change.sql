-- Admin account self-service (2026-12-06, user request):
--   * admin login account is the username `qianzhi`; username resolution
--     becomes case-insensitive so QIANZHI/qianzhi both sign in.
--   * admins can change their own login username in the admin console,
--     gated by a fresh secondary-PIN verification on the server.
--   * password changes stay in Auth; the admin-account Edge Function
--     verifies current password + authenticator (TOTP) code server-side
--     and then calls admin_revoke_other_admin_sessions() below.
--
-- Rollback: restore the previous resolve_login_email body (exact match)
-- and drop admin_own_account / admin_change_own_username /
-- admin_revoke_other_admin_sessions. No table or column changes, no
-- existing rows are modified by this migration.

-- Case-insensitive username resolution (was case-sensitive: QIANZHI
-- resolved to NULL while qianzhi worked). The count guard is unchanged:
-- a username shared by more than one profile/email still resolves to
-- NULL instead of guessing an account.
create or replace function public.resolve_login_email(ident text)
 returns text
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with matched as (
    select distinct p.id as profile_id, e.email
    from public.profiles p
    join public.profile_emails e on e.profile_id = p.id
    where ident is not null
      and pg_catalog.lower(p.username::text) = pg_catalog.lower(pg_catalog.btrim(ident))
  )
  select case when count(*) = 1 then min(email) else null end
  from matched;
$function$;

-- Own admin account snapshot for the console account-security tab.
-- Returns no row unless the caller is an admin whose current session
-- has passed secondary-PIN verification (my_role gate).
create or replace function public.admin_own_account()
 returns table (username text, display_name text, role text, email text)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select p.username::text, p.display_name, p.role, u.email
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = auth.uid()
    and public.my_role() in ('admin', 'super_admin');
$function$;

revoke all on function public.admin_own_account() from public, anon;
grant execute on function public.admin_own_account() to authenticated;

comment on function public.admin_own_account() is
  'Returns the caller''s own admin account (username, display name, role, login email) only for PIN-verified admin sessions.';

-- Change own login username. Server-side gates, in order:
-- PIN-verified admin session (my_role), format, not-current, not-taken
-- (case-insensitive, profiles has no unique index on username), then a
-- fresh secondary-PIN verification (with its lockout) before updating.
-- Returns a status code for the UI: ok / not_admin / invalid / same /
-- taken / pin_failed.
create or replace function public.admin_change_own_username(p_new_username text, p_current_pin text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_new text := pg_catalog.btrim(coalesce(p_new_username, ''));
  v_current text;
begin
  if v_uid is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
    return 'not_admin';
  end if;

  if pg_catalog.char_length(v_new) < 2
     or pg_catalog.char_length(v_new) > 20
     or v_new ~ '\s'
     or v_new ~ '@'
     or v_new ~ '[[:cntrl:]]' then
    return 'invalid';
  end if;

  select p.username::text into v_current
  from public.profiles p
  where p.id = v_uid;

  if v_current is null then
    return 'not_admin';
  end if;

  if pg_catalog.lower(v_current) = pg_catalog.lower(v_new) then
    return 'same';
  end if;

  if exists (
    select 1 from public.profiles p
    where p.id <> v_uid
      and pg_catalog.lower(p.username::text) = pg_catalog.lower(v_new)
  ) then
    return 'taken';
  end if;

  if not public.admin_verify_secondary_password(p_current_pin) then
    return 'pin_failed';
  end if;

  -- Re-check after PIN verification to narrow the rename race; there is
  -- deliberately no unique index on profiles.username (legacy duplicate
  -- usernames exist), so this check is the uniqueness guard.
  if exists (
    select 1 from public.profiles p
    where p.id <> v_uid
      and pg_catalog.lower(p.username::text) = pg_catalog.lower(v_new)
  ) then
    return 'taken';
  end if;

  update public.profiles
  set username = v_new
  where id = v_uid;

  return 'ok';
end;
$function$;

revoke all on function public.admin_change_own_username(text, text) from public, anon;
grant execute on function public.admin_change_own_username(text, text) to authenticated;

comment on function public.admin_change_own_username(text, text) is
  'Changes the caller''s own admin login username after fresh secondary-PIN verification. Returns ok/not_admin/invalid/same/taken/pin_failed.';

-- After a password change: revoke every other Auth session and every
-- other PIN-verified admin session for the account, keeping only the
-- session that performed the change. Service-role only; called by the
-- admin-account Edge Function after it updates the password.
create or replace function public.admin_revoke_other_admin_sessions(p_user_id uuid, p_keep_session_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if p_user_id is null then
    return;
  end if;

  delete from private.admin_secondary_verified_sessions
  where user_id = p_user_id
    and (p_keep_session_id is null or session_id <> p_keep_session_id);

  delete from auth.sessions
  where user_id = p_user_id
    and (p_keep_session_id is null or id <> p_keep_session_id);
end;
$function$;

revoke all on function public.admin_revoke_other_admin_sessions(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_other_admin_sessions(uuid, uuid) to service_role;

comment on function public.admin_revoke_other_admin_sessions(uuid, uuid) is
  'Service-role only. Revokes other Auth sessions and PIN-verified admin sessions after a password change, keeping p_keep_session_id.';
