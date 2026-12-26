-- 工单 #55 第 17 批补丁（2026-12-26 端到端实测修 2 处）：
-- ① sla_patrol() 提醒条件缺上限：v_now >= deadline - 25% 在截止过后仍成立，
--    超时单会同时拿到 reminder + escalation 两类事件与两类通知。
--    修法：提醒窗口加 v_now < deadline（提醒只在 [deadline-25%, deadline) 内发）。
-- ② email-dispatch 的 verify_jwt 由 true 改回 false（见部署脚本
--    deploy-email-dispatch-nojwt.py）：函数本体按 apikey == service key 鉴权，
--    注释写明网关 JWT 检查应关闭；v17/v18 部署时误带 verify_jwt=true，
--    网关先拦 apikey-only 的内部调用（401 Missing authorization header），
--    致使升级邮件 4 封全失败、email_delivery_logs 无行。改回 false 后，
--    内部调用恢复，函数内 apikey 校验不变（仍须 service key）。
-- 本文件只 CREATE OR REPLACE sla_patrol()，其余对象一字不动。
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
      and v_now < v_row.first_response_deadline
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
      and v_now < v_row.resolve_deadline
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
