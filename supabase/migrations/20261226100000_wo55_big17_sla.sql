-- 工单 #55 第 17 批（574~581）工单 SLA 与自动升级后端。
--
-- 直接抄 FreeScout 的 SLA 模型（https://github.com/freescout-help-desk/freescout，
-- AGPL-3.0，2026-12-26 GitHub API 实查 spdx_id AGPL-3.0，4744 星；见
-- THIRD_PARTY_NOTICES.md）：工单按类型 / 优先级配时限（首次响应、解决），
-- 快超时先提醒、超时后升级（升优先级），SLA 达成率进统计。FreeScout 是
-- PHP 栈，没法原样跑在本站 Supabase 架构上，按原样逐行移植成 SQL +
-- Edge Function，只改必须适配本站的地方（表名、列名、RPC 名、uuid 主键、
-- 事件集合、定时巡查代替 FreeScout 的应用层 SLA 检查），不重新设计模型。
--
-- 先实查生产库再定方案（2026-12-26，全部以 pg_catalog / information_schema /
-- pg_proc 实查为准，不凭空猜）：
--   * zhi_work_orders 列：id / created_by / title / content / source /
--     code_verified / status / admin_reply / created_at / confirmed_at /
--     confirmed_by / handled_at / updated_at；无 type / priority 列。
--     本批只加 priority 列（normal / urgent，默认 normal）；order_type
--     只在规则表里存（恒 'zhi_work_order'）。
--   * 工单状态：awaiting_confirm / confirmed / in_progress / done /
--     cancelled；生产 55 行：54 done、1 cancelled，当前 0 行未处理。
--     首次响应 = 首次管理员动作（confirmed_at 非空或 admin_reply 非空）；
--     解决 = status='done'（handled_at 为解决时间）。
--   * 两张新表、7 个新 RPC 名、`sla_patrol` 均无冲突；生产最新登记迁移
--     20261226080000_wo55_big14_webhook；生产是 PostgreSQL 17.11。
--   * 角色口径：my_role()（SECURITY DEFINER + search_path ''）；admin /
--     super_admin 未完成二级 PIN 验证的会话返回 'member'，管理员 RPC 走
--     my_role() 即含 PIN 门，本批不绕。
--   * 审计写 public.admin_audit_logs（actor 可空）直接插行（与
--     admin_apply_member_moderation 同款写法；log_admin_action_id 要求
--     auth.uid() 非空且 my_role() 为 admin / super_admin，service_role
--     调不动）。
--   * 通知插 public.notifications（与第 13 批同款：profile_id /
--     type / title 1~120 字 / body 1~2000 字 / link 以 '/' 开头）。
--
-- 时限语义（见契约 docs/wo55-big17-sla-contract.md §2，定死）：
--   * 适用规则 = (order_type='zhi_work_order', priority=<工单当前 priority>)；
--     无对应规则时两时限均为 null（无 SLA）。
--   * 首次响应截止 = created_at + first_response_minutes；解决截止 =
--     created_at + resolve_minutes。
--   * 提醒阈值：剩余时间 ≤ 时限的 25%（已走完 75%）时发提醒，每单每种
--     时限只提醒一次；升级：截止一过且事项仍未完成时升级，每单每种时限
--     只升级一次；升级只改工单 priority（normal → urgent），不改内容、
--     不改状态、不自动结单。
--   * 巡查每轮内，一单的两个时限按轮次开始时的快照算；priority 一轮内
--     最多翻转一次；巡查只看未处理工单。
--
-- 回滚：drop function sla_patrol + 7 个 RPC + 内部函数；
--   alter table zhi_work_orders drop column priority；
--   drop table work_order_sla_events / work_order_slas。

-- §1.1 规则表：FreeScout SLA policy 的移植（一行 = 一个（类型，优先级）的时限）。
create table if not exists public.work_order_slas (
  id bigint generated always as identity primary key,
  order_type text not null default 'zhi_work_order' check (pg_catalog.char_length(order_type) between 1 and 64),
  priority text not null check (priority in ('normal', 'urgent')),
  first_response_minutes integer not null check (first_response_minutes between 1 and 43200),
  resolve_minutes integer not null check (resolve_minutes between 1 and 43200),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint work_order_slas_key_unique unique (order_type, priority)
);
alter table public.work_order_slas enable row level security;
revoke all on table public.work_order_slas from public, anon;
grant select on table public.work_order_slas to authenticated;
drop policy if exists wsla_sel on public.work_order_slas;
create policy wsla_sel on public.work_order_slas
  for select to authenticated
  using (coalesce(public.my_role(), '') in ('admin', 'super_admin'));

insert into public.work_order_slas (order_type, priority, first_response_minutes, resolve_minutes)
values
  ('zhi_work_order', 'normal', 1440, 1440),
  ('zhi_work_order', 'urgent', 240, 240)
on conflict (order_type, priority) do nothing;

-- §1.2 事件表：FreeScout SLA breach log 的移植（一行 = 一次提醒 / 升级）。
create table if not exists public.work_order_sla_events (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.zhi_work_orders(id) on delete cascade,
  event_type text not null check (event_type in ('reminder', 'escalation')),
  deadline_kind text not null check (deadline_kind in ('first_response', 'resolve')),
  detail text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint work_order_sla_events_once unique (order_id, deadline_kind, event_type)
);
create index if not exists wsle_order_idx on public.work_order_sla_events (order_id, created_at desc);
alter table public.work_order_sla_events enable row level security;
revoke all on table public.work_order_sla_events from public, anon;
grant select on table public.work_order_sla_events to authenticated;
drop policy if exists wsle_sel on public.work_order_sla_events;
create policy wsle_sel on public.work_order_sla_events
  for select to authenticated
  using (coalesce(public.my_role(), '') in ('admin', 'super_admin'));

-- §1.3 工单加 priority 列（升级只改这一列；既有行回填 'normal'）。
alter table public.zhi_work_orders
  add column if not exists priority text not null default 'normal'
  check (priority in ('normal', 'urgent'));

-- §3.0 内部函数：全量工单的 SLA 状态快照（同一 now() 下算出；不对外 grant）。
create or replace function public.internal_work_order_sla_status()
returns table (
  order_id bigint,
  status text,
  priority text,
  first_response_minutes integer,
  resolve_minutes integer,
  first_response_deadline timestamptz,
  resolve_deadline timestamptz,
  responded boolean,
  resolved_at timestamptz,
  remaining_first_response_seconds bigint,
  remaining_resolve_seconds bigint,
  is_overdue boolean,
  overdue_kind text,
  escalations_count bigint,
  last_escalation_at timestamptz
)
language sql
stable
security definer
set search_path to ''
as $function$
  select
    o.id,
    o.status,
    o.priority,
    r.first_response_minutes,
    r.resolve_minutes,
    case when r.id is null then null
      else o.created_at + pg_catalog.make_interval(mins => r.first_response_minutes) end,
    case when r.id is null then null
      else o.created_at + pg_catalog.make_interval(mins => r.resolve_minutes) end,
    (o.confirmed_at is not null or o.admin_reply is not null),
    case when o.status = 'done' then coalesce(o.handled_at, o.updated_at) end,
    case
      when r.id is null or o.confirmed_at is not null or o.admin_reply is not null then null
      else extract(epoch from (o.created_at + pg_catalog.make_interval(mins => r.first_response_minutes) - pg_catalog.now()))::bigint
    end,
    case
      when r.id is null or o.status = 'done' then null
      else extract(epoch from (o.created_at + pg_catalog.make_interval(mins => r.resolve_minutes) - pg_catalog.now()))::bigint
    end,
    (
      (o.confirmed_at is null and o.admin_reply is null and r.id is not null
        and pg_catalog.now() > o.created_at + pg_catalog.make_interval(mins => r.first_response_minutes))
      or (o.status <> 'done' and r.id is not null
        and pg_catalog.now() > o.created_at + pg_catalog.make_interval(mins => r.resolve_minutes))
    ),
    case
      when o.confirmed_at is null and o.admin_reply is null and r.id is not null
        and pg_catalog.now() > o.created_at + pg_catalog.make_interval(mins => r.first_response_minutes)
        then 'first_response'
      when o.status <> 'done' and r.id is not null
        and pg_catalog.now() > o.created_at + pg_catalog.make_interval(mins => r.resolve_minutes)
        then 'resolve'
      else null
    end,
    coalesce(e.cnt, 0),
    e.last_at
  from public.zhi_work_orders o
  left join public.work_order_slas r
    on r.order_type = 'zhi_work_order' and r.priority = o.priority
  left join (
    select ev.order_id,
      pg_catalog.count(*) filter (where ev.event_type = 'escalation') as cnt,
      pg_catalog.max(ev.created_at) filter (where ev.event_type = 'escalation') as last_at
    from public.work_order_sla_events ev
    group by ev.order_id
  ) e on e.order_id = o.id;
$function$;
revoke all on function public.internal_work_order_sla_status() from public, anon, authenticated;

-- §3.1 巡查本体（576）：每 5 分钟由 sla-patrol Edge Function 调；仅 service_role。
create or replace function public.sla_patrol()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_row record;
  v_reminders integer := 0;
  v_escalations integer := 0;
  v_notified integer := 0;
  v_reminded jsonb := '[]'::jsonb;
  v_escalated jsonb := '[]'::jsonb;
  v_kinds text[];
  v_bumped boolean;
  v_inserted boolean;
  v_now timestamptz := pg_catalog.now();
  v_admin uuid;
begin
  if coalesce((auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  for v_row in select * from public.internal_work_order_sla_status()
    where status in ('awaiting_confirm', 'confirmed', 'in_progress')
  loop
    v_kinds := '{}';
    v_bumped := false;

    -- 提醒：首次响应（剩余 ≤ 时限 25%）。
    if not v_row.responded and v_row.first_response_deadline is not null
      and v_now >= v_row.first_response_deadline
        - pg_catalog.make_interval(mins => v_row.first_response_minutes) * 0.25
    then
      insert into public.work_order_sla_events (order_id, event_type, deadline_kind, detail)
      values (v_row.order_id, 'reminder', 'first_response', '首次响应剩余不足此时限的 25%')
      on conflict (order_id, deadline_kind, event_type) do nothing
      returning true into v_inserted;
      if coalesce(v_inserted, false) then
        v_reminders := v_reminders + 1;
        v_kinds := pg_catalog.array_append(v_kinds, 'first_response');
      end if;
      v_inserted := false;
    end if;

    -- 提醒：解决（剩余 ≤ 时限 25%）。
    if v_row.resolved_at is null and v_row.resolve_deadline is not null
      and v_now >= v_row.resolve_deadline
        - pg_catalog.make_interval(mins => v_row.resolve_minutes) * 0.25
    then
      insert into public.work_order_sla_events (order_id, event_type, deadline_kind, detail)
      values (v_row.order_id, 'reminder', 'resolve', '解决剩余不足此时限的 25%')
      on conflict (order_id, deadline_kind, event_type) do nothing
      returning true into v_inserted;
      if coalesce(v_inserted, false) then
        v_reminders := v_reminders + 1;
        v_kinds := pg_catalog.array_append(v_kinds, 'resolve');
      end if;
      v_inserted := false;
    end if;

    if pg_catalog.cardinality(v_kinds) > 0 then
      v_reminded := v_reminded || pg_catalog.jsonb_build_object(
        'order_id', v_row.order_id,
        'title', (select o.title from public.zhi_work_orders o where o.id = v_row.order_id),
        'kinds', v_kinds
      );
    end if;

    -- 升级：首次响应超时。
    v_kinds := '{}';
    if not v_row.responded and v_row.first_response_deadline is not null
      and v_now > v_row.first_response_deadline
    then
      insert into public.work_order_sla_events (order_id, event_type, deadline_kind, detail)
      values (v_row.order_id, 'escalation', 'first_response', '首次响应超时，已升级为紧急')
      on conflict (order_id, deadline_kind, event_type) do nothing
      returning true into v_inserted;
      if coalesce(v_inserted, false) then
        v_escalations := v_escalations + 1;
        v_kinds := pg_catalog.array_append(v_kinds, 'first_response');
        v_bumped := true;
      end if;
      v_inserted := false;
    end if;

    -- 升级：解决超时。
    if v_row.resolved_at is null and v_row.resolve_deadline is not null
      and v_now > v_row.resolve_deadline
    then
      insert into public.work_order_sla_events (order_id, event_type, deadline_kind, detail)
      values (v_row.order_id, 'escalation', 'resolve', '解决超时，已升级为紧急')
      on conflict (order_id, deadline_kind, event_type) do nothing
      returning true into v_inserted;
      if coalesce(v_inserted, false) then
        v_escalations := v_escalations + 1;
        v_kinds := pg_catalog.array_append(v_kinds, 'resolve');
        v_bumped := true;
      end if;
      v_inserted := false;
    end if;

    if v_bumped then
      update public.zhi_work_orders set priority = 'urgent' where id = v_row.order_id;
    end if;
    if pg_catalog.cardinality(v_kinds) > 0 then
      v_escalated := v_escalated || pg_catalog.jsonb_build_object(
        'order_id', v_row.order_id,
        'title', (select o.title from public.zhi_work_orders o where o.id = v_row.order_id),
        'kinds', v_kinds
      );
    end if;
  end loop;

  -- 提醒通知：本轮新提醒的单，给全部 super_admin 各插一行。
  for v_row in select (elem ->> 'order_id')::bigint as oid, elem ->> 'title' as title
    from pg_catalog.jsonb_array_elements(v_reminded) as elem
  loop
    for v_admin in select p.id from public.profiles p where p.role = 'super_admin'
    loop
      insert into public.notifications (profile_id, type, title, body, link)
      values (
        v_admin, 'sla_reminder',
        '工单 SLA 快超时提醒',
        '工单 #' || v_row.oid || '「' || pg_catalog.left(coalesce(v_row.title, ''), 60) || '」快超时，请尽快处理。',
        '/admin/zhiOrders'
      );
      v_notified := v_notified + 1;
    end loop;
  end loop;

  -- 升级通知：本轮新升级的单，给全部 super_admin 各插一行。
  for v_row in select (elem ->> 'order_id')::bigint as oid, elem ->> 'title' as title
    from pg_catalog.jsonb_array_elements(v_escalated) as elem
  loop
    for v_admin in select p.id from public.profiles p where p.role = 'super_admin'
    loop
      insert into public.notifications (profile_id, type, title, body, link)
      values (
        v_admin, 'sla_escalation',
        '工单 SLA 超时升级',
        '工单 #' || v_row.oid || '「' || pg_catalog.left(coalesce(v_row.title, ''), 60) || '」已超时，优先级已升为紧急，请尽快处理。',
        '/admin/zhiOrders'
      );
      v_notified := v_notified + 1;
    end loop;
  end loop;

  return pg_catalog.jsonb_build_object(
    'reminders', v_reminders,
    'escalations', v_escalations,
    'reminded', v_reminded,
    'escalated', v_escalated,
    'notified', v_notified,
    'at', v_now
  );
end;
$function$;
revoke all on function public.sla_patrol() from public, anon, authenticated;
grant execute on function public.sla_patrol() to service_role;

-- §3.2 规则列表（574 / 578）。
create or replace function public.admin_list_work_order_slas()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', s.id,
          'order_type', s.order_type,
          'priority', s.priority,
          'first_response_minutes', s.first_response_minutes,
          'resolve_minutes', s.resolve_minutes,
          'created_at', s.created_at,
          'updated_at', s.updated_at
        ) order by s.order_type, s.priority
      ),
      '[]'::jsonb
    )
    from public.work_order_slas s
  );
end;
$function$;
revoke all on function public.admin_list_work_order_slas() from public, anon;
grant execute on function public.admin_list_work_order_slas() to authenticated;

-- §3.2 新建 / 改规则（578；仅超管）。
create or replace function public.admin_upsert_work_order_sla(
  p_id bigint default null, p_order_type text default 'zhi_work_order',
  p_priority text default 'normal',
  p_first_response_minutes integer default null,
  p_resolve_minutes integer default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
  v_row public.work_order_slas%rowtype;
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  if p_order_type is null or pg_catalog.char_length(p_order_type) < 1
    or pg_catalog.char_length(p_order_type) > 64 then
    raise exception 'invalid order type';
  end if;
  if p_priority is null or p_priority not in ('normal', 'urgent') then
    raise exception 'invalid priority';
  end if;
  if p_first_response_minutes is null or p_first_response_minutes < 1
    or p_first_response_minutes > 43200 then
    raise exception 'invalid first response minutes';
  end if;
  if p_resolve_minutes is null or p_resolve_minutes < 1
    or p_resolve_minutes > 43200 then
    raise exception 'invalid resolve minutes';
  end if;

  if p_id is not null then
    update public.work_order_slas s set
      order_type = p_order_type,
      priority = p_priority,
      first_response_minutes = p_first_response_minutes,
      resolve_minutes = p_resolve_minutes,
      updated_at = pg_catalog.now()
    where s.id = p_id
    returning * into v_row;
    if not found then
      raise exception 'sla rule not found';
    end if;
  else
    insert into public.work_order_slas (order_type, priority, first_response_minutes, resolve_minutes)
    values (p_order_type, p_priority, p_first_response_minutes, p_resolve_minutes)
    on conflict (order_type, priority) do update set
      first_response_minutes = excluded.first_response_minutes,
      resolve_minutes = excluded.resolve_minutes,
      updated_at = pg_catalog.now()
    returning * into v_row;
  end if;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'work_order_sla_upserted',
    pg_catalog.jsonb_build_object(
      'rule_id', v_row.id, 'order_type', v_row.order_type, 'priority', v_row.priority,
      'first_response_minutes', v_row.first_response_minutes, 'resolve_minutes', v_row.resolve_minutes));

  return pg_catalog.jsonb_build_object(
    'id', v_row.id,
    'order_type', v_row.order_type,
    'priority', v_row.priority,
    'first_response_minutes', v_row.first_response_minutes,
    'resolve_minutes', v_row.resolve_minutes,
    'created_at', v_row.created_at,
    'updated_at', v_row.updated_at
  );
end;
$function$;
revoke all on function public.admin_upsert_work_order_sla(bigint, text, text, integer, integer) from public, anon;
grant execute on function public.admin_upsert_work_order_sla(bigint, text, text, integer, integer) to authenticated;

-- §3.2 删规则（578；仅超管）。
create or replace function public.admin_delete_work_order_sla(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_actor uuid := auth.uid();
begin
  if v_role <> 'super_admin' then
    raise exception 'super administrator required' using errcode = '42501';
  end if;
  delete from public.work_order_slas where id = p_id;
  if not found then
    raise exception 'sla rule not found';
  end if;

  insert into public.admin_audit_logs (actor, action, detail)
  values (v_actor, 'work_order_sla_deleted',
    pg_catalog.jsonb_build_object('rule_id', p_id));

  return pg_catalog.jsonb_build_object('deleted', true);
end;
$function$;
revoke all on function public.admin_delete_work_order_sla(bigint) from public, anon;
grant execute on function public.admin_delete_work_order_sla(bigint) to authenticated;

-- §3.3 状态批量读（577）。
create or replace function public.admin_list_work_order_sla_status(p_order_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_order_ids is null or pg_catalog.cardinality(p_order_ids) = 0 then
    return '[]'::jsonb;
  end if;
  return (
    select coalesce(
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'order_id', s.order_id,
          'status', s.status,
          'priority', s.priority,
          'responded', s.responded,
          'resolved_at', s.resolved_at,
          'is_overdue', s.is_overdue,
          'overdue_kind', s.overdue_kind,
          'remaining_first_response_seconds', s.remaining_first_response_seconds,
          'remaining_resolve_seconds', s.remaining_resolve_seconds,
          'first_response_deadline', s.first_response_deadline,
          'resolve_deadline', s.resolve_deadline,
          'first_response_minutes', s.first_response_minutes,
          'resolve_minutes', s.resolve_minutes,
          'escalations_count', s.escalations_count,
          'last_escalation_at', s.last_escalation_at
        ) order by s.order_id
      ),
      '[]'::jsonb
    )
    from public.internal_work_order_sla_status() s
    where s.order_id = any (p_order_ids)
  );
end;
$function$;
revoke all on function public.admin_list_work_order_sla_status(bigint[]) from public, anon;
grant execute on function public.admin_list_work_order_sla_status(bigint[]) to authenticated;

-- §3.3 超时列表（579；供待办中心置顶）。
create or replace function public.admin_list_work_order_sla_overdue(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_total bigint;
  v_rows jsonb;
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid limit';
  end if;

  select pg_catalog.count(*) into v_total
  from public.internal_work_order_sla_status() s
  where s.is_overdue and s.status in ('awaiting_confirm', 'confirmed', 'in_progress');

  -- 分页必须在聚合前对源行生效：内层先 limit，jsonb_agg 只聚合已是标量的
  -- jsonb 列（直接对复合行聚合会包一层列名，见第 13 批回归第 2 组）。
  select coalesce(pg_catalog.jsonb_agg(t.v), '[]'::jsonb) into v_rows
  from (
    select pg_catalog.jsonb_build_object(
      'order_id', s.order_id,
      'status', s.status,
      'priority', s.priority,
      'responded', s.responded,
      'resolved_at', s.resolved_at,
      'is_overdue', s.is_overdue,
      'overdue_kind', s.overdue_kind,
      'remaining_first_response_seconds', s.remaining_first_response_seconds,
      'remaining_resolve_seconds', s.remaining_resolve_seconds,
      'first_response_deadline', s.first_response_deadline,
      'resolve_deadline', s.resolve_deadline,
      'first_response_minutes', s.first_response_minutes,
      'resolve_minutes', s.resolve_minutes,
      'escalations_count', s.escalations_count,
      'last_escalation_at', s.last_escalation_at
    ) as v
    from public.internal_work_order_sla_status() s
    where s.is_overdue and s.status in ('awaiting_confirm', 'confirmed', 'in_progress')
    order by least(
      coalesce(s.remaining_first_response_seconds, 9223372036854775807),
      coalesce(s.remaining_resolve_seconds, 9223372036854775807)
    ), s.order_id
    limit p_limit
  ) t;

  return pg_catalog.jsonb_build_object('total', v_total, 'rows', v_rows);
end;
$function$;
revoke all on function public.admin_list_work_order_sla_overdue(integer) from public, anon;
grant execute on function public.admin_list_work_order_sla_overdue(integer) to authenticated;

-- §3.3 某工单的升级记录（577）。
create or replace function public.admin_list_work_order_sla_events(
  p_order_id bigint, p_limit integer default 20, p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_total bigint;
  v_rows jsonb;
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid limit';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'invalid offset';
  end if;

  select pg_catalog.count(*) into v_total
  from public.work_order_sla_events e
  where e.order_id = p_order_id;

  select coalesce(pg_catalog.jsonb_agg(t.v), '[]'::jsonb) into v_rows
  from (
    select pg_catalog.jsonb_build_object(
      'id', e.id,
      'order_id', e.order_id,
      'event_type', e.event_type,
      'deadline_kind', e.deadline_kind,
      'detail', e.detail,
      'created_at', e.created_at
    ) as v
    from public.work_order_sla_events e
    where e.order_id = p_order_id
    order by e.created_at desc, e.id desc
    limit p_limit offset p_offset
  ) t;

  return pg_catalog.jsonb_build_object(
    'total', v_total,
    'rows', v_rows,
    'limit', p_limit,
    'offset', p_offset
  );
end;
$function$;
revoke all on function public.admin_list_work_order_sla_events(bigint, integer, integer) from public, anon;
grant execute on function public.admin_list_work_order_sla_events(bigint, integer, integer) to authenticated;

-- §3.3 达成统计（580；admin_analytics_overview 口径：已解决 = status='done'，
-- 处理时长 = handled_at - created_at；达成 = 在解决时限内解决；窗口为全部历史）。
create or replace function public.admin_list_work_order_sla_stats()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.my_role(), '');
  v_total bigint;
  v_resolved bigint;
  v_avg numeric;
  v_rate numeric;
  v_by_type jsonb;
begin
  if v_role not in ('admin', 'super_admin') then
    raise exception 'administrator required' using errcode = '42501';
  end if;

  select
    pg_catalog.count(*),
    pg_catalog.count(*) filter (where o.status = 'done'),
    pg_catalog.avg(extract(epoch from (coalesce(o.handled_at, o.updated_at) - o.created_at)))
      filter (where o.status = 'done'),
    case
      when pg_catalog.count(*) filter (where o.status = 'done') = 0 then null
      else pg_catalog.count(*) filter (
        where o.status = 'done'
          and s.resolve_deadline is not null
          and coalesce(o.handled_at, o.updated_at) <= s.resolve_deadline
      )::numeric
      / pg_catalog.count(*) filter (where o.status = 'done')
    end
  into v_total, v_resolved, v_avg, v_rate
  from public.zhi_work_orders o
  left join public.internal_work_order_sla_status() s on s.order_id = o.id;

  -- 分组统计必须在聚合前对源行生效：内层先按类型聚合，jsonb_agg 只聚合
  -- 已是标量的 jsonb 列（直接对复合行聚合会包一层列名，见第 13 批回归第 2 组）。
  select coalesce(pg_catalog.jsonb_agg(t.v), '[]'::jsonb) into v_by_type
  from (
    select pg_catalog.jsonb_build_object(
      'order_type', 'zhi_work_order',
      'total_orders', pg_catalog.count(*),
      'resolved_orders', pg_catalog.count(*) filter (where o.status = 'done'),
      'avg_resolve_seconds',
        pg_catalog.avg(extract(epoch from (coalesce(o.handled_at, o.updated_at) - o.created_at)))
          filter (where o.status = 'done'),
      'achievement_rate',
        case
          when pg_catalog.count(*) filter (where o.status = 'done') = 0 then null
          else pg_catalog.count(*) filter (
            where o.status = 'done'
              and s.resolve_deadline is not null
              and coalesce(o.handled_at, o.updated_at) <= s.resolve_deadline
          )::numeric
          / pg_catalog.count(*) filter (where o.status = 'done')
        end
    ) as v
    from public.zhi_work_orders o
    left join public.internal_work_order_sla_status() s on s.order_id = o.id
  ) t;

  return pg_catalog.jsonb_build_object(
    'by_type', v_by_type,
    'total_orders', v_total,
    'resolved_orders', v_resolved,
    'avg_resolve_seconds', v_avg,
    'achievement_rate', v_rate
  );
end;
$function$;
revoke all on function public.admin_list_work_order_sla_stats() from public, anon;
grant execute on function public.admin_list_work_order_sla_stats() to authenticated;
