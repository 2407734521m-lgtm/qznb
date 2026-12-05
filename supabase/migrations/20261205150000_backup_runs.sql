-- Automated database backups (batch 2-C): backup run log + admin status RPC.
--
-- Necessity: the project is on the Supabase Free plan, which has no daily
-- automatic backups. The backup center until now only recorded manual
-- attestations. A nightly GitHub Actions job now runs pg_dump, restores the
-- dump into a scratch PostgreSQL to reconcile row counts, stores the dump
-- in a private Storage bucket (db-backups), and records each run here so
-- the admin backup center can show the last verified backup and warn when
-- it goes stale.
--
-- Impact: one new empty table (backup_runs) and one new read-only RPC
-- (admin_backup_latest). No existing table, row, policy or function is
-- changed. The backup job writes backup_runs over a direct PostgreSQL
-- connection (postgres role, bypasses RLS); authenticated users get SELECT
-- only, gated by RLS to admin / super_admin via my_role(). The RPC
-- re-checks the role internally and never returns file contents or
-- credentials, only run metadata.
--
-- Rollback:
--   drop function if exists public.admin_backup_latest();
--   drop table if exists public.backup_runs;

create table public.backup_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'success', 'failed')),
  file_path text,
  file_size bigint check (file_size is null or file_size >= 0),
  sha256 text,
  table_count integer check (table_count is null or table_count >= 0),
  total_rows bigint check (total_rows is null or total_rows >= 0),
  reconcile_ok boolean,
  detail text not null default ''
);

create index backup_runs_started_at_idx on public.backup_runs (started_at desc);

comment on table public.backup_runs is
  'One row per automated database backup run (written by the nightly GitHub Actions backup job over a direct PG connection). Read by admin_backup_latest() for the admin backup center. Dump files live in the private db-backups Storage bucket; this table only holds run metadata.';

alter table public.backup_runs enable row level security;

create policy backup_runs_admin_select
  on public.backup_runs
  for select
  to authenticated
  using (public.my_role() in ('admin', 'super_admin'));

revoke all on public.backup_runs from public, anon, authenticated;
grant select on public.backup_runs to authenticated;

create or replace function public.admin_backup_latest()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_last_success timestamptz;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if coalesce((select public.my_role()), '') not in ('admin', 'super_admin') then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  select max(finished_at) into v_last_success
    from public.backup_runs
    where status = 'success';
  select pg_catalog.jsonb_build_object(
    'latest', (
      select pg_catalog.jsonb_build_object(
        'id', id,
        'started_at', started_at,
        'finished_at', finished_at,
        'status', status,
        'file_path', file_path,
        'file_size', file_size,
        'sha256', sha256,
        'table_count', table_count,
        'total_rows', total_rows,
        'reconcile_ok', reconcile_ok,
        'detail', detail
      )
      from public.backup_runs
      order by started_at desc, id desc
      limit 1
    ),
    'last_success_at', v_last_success,
    'stale', (v_last_success is null or v_last_success < now() - interval '48 hours'),
    'recent', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', id,
        'started_at', started_at,
        'finished_at', finished_at,
        'status', status,
        'file_size', file_size,
        'total_rows', total_rows,
        'reconcile_ok', reconcile_ok
      ) order by started_at desc, id desc)
      from (
        select * from public.backup_runs
        order by started_at desc, id desc
        limit 7
      ) recent_runs
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke execute on function public.admin_backup_latest() from public, anon;
grant execute on function public.admin_backup_latest() to authenticated;
