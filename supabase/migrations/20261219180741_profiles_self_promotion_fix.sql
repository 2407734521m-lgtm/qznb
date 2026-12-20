-- C-01 fix: close self-promotion to super_admin (audit 2026-12-20, applied via
-- apply_migration as 20261220_profiles_self_promotion_fix on class-youth-archive2).
-- Record copy: the live migration is on the project; this file is the repo record
-- (repo supabase/migrations/ has no Dec 2026 files - see audit C-10 drift).
-- 1. Revoke the over-broad table-level UPDATE, re-grant only the 9 self-service
--    columns the frontend actually updates directly (MyProfile.tsx, Member.tsx,
--    Chat.tsx, Login.tsx). profile_title / intro_video_* go through RPCs.
revoke update on public.profiles from authenticated;
grant update (display_name, age, personality, signature, bio, hobbies, avatar_path, theme, phone) on public.profiles to authenticated;
-- 2. Defense in depth: block direct role changes unless running as postgres /
--    service_role (i.e. inside a SECURITY DEFINER RPC such as set_role, or a
--    service_role job). Direct PostgREST writes run as `authenticated`.
--    NOTE: trigger function must stay SECURITY INVOKER (default) so that
--    current_user reflects the caller; SECURITY DEFINER would defeat the check.
create or replace function public.guard_profile_role_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role is distinct from new.role and current_user not in ('postgres', 'service_role') then
    raise exception 'profiles.role cannot be changed directly';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_profile_role_change on public.profiles;
create trigger guard_profile_role_change
before update of role on public.profiles
for each row execute function public.guard_profile_role_change();
-- Verification (read back, 2026-12-20 ~02:10): column_privileges shows exactly the
-- 9 columns above; trigger guard_profile_role_change exists; roles still 8 member
-- + 2 super_admin (qianzhi, 千 - the known two, no unknown super_admin).
-- set_role / admin_execute_sensitive_action / admin_update_profile are all
-- SECURITY DEFINER owned by postgres, so admin role changes via RPC still pass.
