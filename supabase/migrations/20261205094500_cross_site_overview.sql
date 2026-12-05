-- Cross-site overview (batch 3-A): patrol run log + admin status RPCs.
--
-- Necessity: the admin Overview gains a cross-site status area. It needs
-- (1) a durable log of review-patrol runs so the latest run and 24h totals
-- can be shown without reading chat reports, and (2) the Netease binding
-- state (bound / nickname / updated time) without ever exposing the
-- encrypted credential columns of netease_account_links to the browser.
--
-- Impact: one new empty table (patrol_runs) and two new read-only RPCs.
-- No existing table, row, policy or function is changed. The patrol job
-- writes patrol_runs through the management execute_sql channel
-- (postgres role, bypasses RLS); authenticated users get SELECT only,
-- gated by RLS to admin / super_admin via my_role().
--
-- Rollback:
--   drop function if exists public.admin_netease_status();
--   drop function if exists public.admin_patrol_latest();
--   drop table if exists public.patrol_runs;

create table public.patrol_runs (
  id bigint generated always as identity primary key,
  ran_at timestamptz not null default now(),
  new_posts integer not null default 0 check (new_posts >= 0),
  auto_handled integer not null default 0 check (auto_handled >= 0),
  pending_manual integer not null default 0 check (pending_manual >= 0),
  summary text not null default ''
);

create index patrol_runs_ran_at_idx on public.patrol_runs (ran_at desc);

comment on table public.patrol_runs is
  'One row per admin review-patrol run (written by the patrol job via management SQL). Read by admin_patrol_latest() for the Overview cross-site card.';

alter table public.patrol_runs enable row level security;

create policy patrol_runs_admin_select
  on public.patrol_runs
  for select
  to authenticated
  using (public.my_role() in ('admin', 'super_admin'));

revoke all on public.patrol_runs from public, anon, authenticated;
grant select on public.patrol_runs to authenticated;

create or replace function public.admin_patrol_latest()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if coalesce((select public.my_role()), '') not in ('admin', 'super_admin') then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  select pg_catalog.jsonb_build_object(
    'latest', (
      select pg_catalog.jsonb_build_object(
        'id', id,
        'ran_at', ran_at,
        'new_posts', new_posts,
        'auto_handled', auto_handled,
        'pending_manual', pending_manual,
        'summary', summary
      )
      from public.patrol_runs
      order by ran_at desc, id desc
      limit 1
    ),
    'last_24h', pg_catalog.jsonb_build_object(
      'runs', (select count(*) from public.patrol_runs where ran_at > now() - interval '24 hours'),
      'new_posts', (select coalesce(sum(new_posts), 0) from public.patrol_runs where ran_at > now() - interval '24 hours'),
      'auto_handled', (select coalesce(sum(auto_handled), 0) from public.patrol_runs where ran_at > now() - interval '24 hours'),
      'pending_manual', (select coalesce(sum(pending_manual), 0) from public.patrol_runs where ran_at > now() - interval '24 hours')
    )
  ) into v_result;
  return v_result;
end;
$$;

revoke execute on function public.admin_patrol_latest() from public, anon;
grant execute on function public.admin_patrol_latest() to authenticated;

create or replace function public.admin_netease_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nickname text;
  v_updated_at timestamptz;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  if coalesce((select public.my_role()), '') not in ('admin', 'super_admin') then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  -- Only the display-safe columns leave this function. Credential columns
  -- (cookie_ciphertext / cookie_iv / netease_user_id) are never selected.
  select nickname, updated_at
    into v_nickname, v_updated_at
    from public.netease_account_links
    order by updated_at desc
    limit 1;
  if not found then
    return pg_catalog.jsonb_build_object('bound', false, 'nickname', null, 'updated_at', null);
  end if;
  return pg_catalog.jsonb_build_object('bound', true, 'nickname', v_nickname, 'updated_at', v_updated_at);
end;
$$;

revoke execute on function public.admin_netease_status() from public, anon;
grant execute on function public.admin_netease_status() to authenticated;
