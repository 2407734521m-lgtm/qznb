-- 20261231021500_perf_monitor.sql
-- 前端监控落库：真实用户性能（perf_events）+ 前端报错（client_errors）。
-- 只接本站前端 perfMonitor.ts 的上报，不接第三方服务。
-- 回滚：drop table if exists public.client_errors; drop table if exists public.perf_events;
-- 数据影响：只新增两张空表，不改现有表/数据。
-- 权限：insert-only 给 anon/authenticated（任何人都能上报自己的指标，
-- 但看不到别人的）；select 只给 service_role，管理员查看走后台
-- service_role 通道（qznb-admin 另立项接），不在前端开读口。

create table if not exists public.perf_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('lcp', 'inp', 'cls', 'fcp', 'ttfb', 'fps')),
  route text not null check (char_length(route) <= 120),
  value numeric not null check (value >= 0 and value <= 600000),
  rating text not null check (rating in ('good', 'needs-improvement', 'poor')),
  effective_type text check (effective_type in ('slow-2g', '2g', '3g', '4g')),
  extra jsonb not null default '{}'::jsonb
);

create table if not exists public.client_errors (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  message text not null check (char_length(message) >= 1 and char_length(message) <= 500),
  source text check (source is null or char_length(source) <= 200),
  line integer check (line is null or line >= 0),
  col integer check (col is null or col >= 0),
  stack text check (stack is null or char_length(stack) <= 500),
  route text not null check (char_length(route) <= 120),
  occurrences integer not null default 1 check (occurrences >= 1 and occurrences <= 3)
);

create index if not exists perf_events_created_kind_idx
  on public.perf_events (created_at desc, kind);
create index if not exists perf_events_kind_value_idx
  on public.perf_events (kind, value);
create index if not exists client_errors_created_idx
  on public.client_errors (created_at desc);
create index if not exists client_errors_message_idx
  on public.client_errors (message);

alter table public.perf_events enable row level security;
alter table public.client_errors enable row level security;

revoke all on table public.perf_events from public, anon, authenticated;
revoke all on table public.client_errors from public, anon, authenticated;
grant insert on table public.perf_events to anon, authenticated;
grant insert on table public.client_errors to anon, authenticated;
grant select on table public.perf_events to service_role;
grant select on table public.client_errors to service_role;

-- p75 查询（管理员用 service_role 跑；示例见 docs/perf-monitor.md）：
-- select kind, percentile_cont(0.75) within group (order by value) as p75,
--   count(*) from public.perf_events
--   where created_at > now() - interval '7 days' group by kind;
