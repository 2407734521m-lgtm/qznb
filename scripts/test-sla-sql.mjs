import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

// 工单 #55 第 17 批（574~581）工单 SLA 与自动升级后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、admin_audit_logs、notifications、profile_emails、
// zhi_work_orders，以及 my_role（生产原样）。
// 全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 本批是 FreeScout（freescout-help-desk/freescout，AGPL-3.0）的 SLA 模型移植，
// 测试断言的值全部取自该模型：
//   * 规则 =（类型，优先级）→ 首次响应时限 + 解决时限；默认普通 24 小时、
//     紧急 4 小时。
//   * 快超时提醒：剩余在 (0, 时限 25%] 时发提醒，每单每种时限只提醒一次；
//     截止一过只走升级，不再补提醒（2026-12-26 端到端实测修：旧条件缺上限，
//     超时单会同时拿 reminder + escalation）。
//   * 超时升级：截止一过且事项仍未完成时升级，每单每种时限只升级一次；
//     升级只改工单 priority（normal → urgent），不改内容、不改状态、不结单。
//   * SLA 达成率进统计：已解决 = status='done'；处理时长 =
//     handled_at - created_at；达成 = 在解决时限内解决。
//
// 关键口径（均已用生产 information_schema / pg_proc 实查）：
//   * zhi_work_orders 无 type / priority 列（本批加 priority 列）；首次响应 =
//     confirmed_at 非空或 admin_reply 非空；解决 = status='done'。
//   * my_role()：admin / super_admin 未完成二级 PIN 验证的会话返回 'member'。
//   * 通知插 public.notifications（profile_id / type / title / body / link），
//     与 admin_send_notification_campaign 同款；id 为 identity 列，不用传。
const root = new URL('../', import.meta.url);
const db = new PGlite();

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '33333333-3333-4333-8333-333333333333';
const aliceId = '44444444-4444-4444-8444-444444444444';
const bobId = '55555555-5555-4555-8555-555555555555';
const superSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const adminSession = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const aliceSession = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
// 超管未验 PIN 时用的会话（不在已验证表里）。
const unverifiedSession = '99999999-9999-4999-8999-999999999999';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema private;

  grant usage on schema auth to anon, authenticated;

  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  insert into auth.users values
    ('11111111-1111-4111-8111-111111111111'), ('${adminId}'), ('${aliceId}'), ('${bobId}');
  insert into auth.sessions values
    ('${superSession}', '11111111-1111-4111-8111-111111111111'),
    ('${adminSession}', '${adminId}'),
    ('${aliceSession}', '${aliceId}'),
    ('${unverifiedSession}', '11111111-1111-4111-8111-111111111111');

  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;

  create table private.admin_secondary_verified_sessions(
    user_id uuid not null, session_id uuid not null, expires_at timestamptz not null
  );

  create table public.profiles(
    id uuid primary key, username text not null, display_name text,
    role text not null default 'member', joined boolean not null default true,
    created_at timestamptz not null default now()
  );
  insert into public.profiles (id, username, display_name, role, joined, created_at) values
    ('11111111-1111-4111-8111-111111111111', 'super-test', 'Super', 'super_admin', true, '2025-01-01'),
    ('${adminId}', 'admin-test', 'Admin', 'admin', true, '2025-01-01'),
    ('${aliceId}', 'alice-test', 'Alice', 'member', true, '2025-01-01'),
    ('${bobId}', 'bob-test', 'Bob', 'member', true, '2025-01-01');

  -- 生产原样（my_role 含二级 PIN 门）。
  create function public.my_role()
  returns text language sql stable security definer set search_path to '' as $function$
    select case
      when p.role in ('admin', 'super_admin')
        and not exists (
          select 1
          from private.admin_secondary_verified_sessions v
          join auth.sessions live
            on live.id = v.session_id
           and live.user_id = v.user_id
          where v.user_id = auth.uid()
            and v.session_id::text = coalesce(auth.jwt() ->> 'session_id', '')
            and v.expires_at > now()
        )
        then 'member'
      else p.role
    end
    from public.profiles p
    where p.id = auth.uid();
  $function$;

  create table public.admin_audit_logs(
    id bigint generated always as identity primary key,
    actor uuid, action text not null, target uuid, detail jsonb,
    created_at timestamptz not null default now()
  );

  create table public.notifications(
    id bigint generated always as identity primary key,
    profile_id uuid not null references public.profiles(id) on delete cascade,
    type text not null default 'comment',
    title text not null, body text, link text,
    is_read boolean not null default false,
    created_at timestamptz not null default now()
  );

  create table public.profile_emails(
    profile_id uuid primary key references public.profiles(id) on delete cascade,
    email text not null
  );

  -- 生产原样：email_delivery_logs 的 category / source CHECK 还是旧白名单
  --（无 multi_channel / sla_notice / dispatch-notification / sla-patrol），
  -- 补丁迁移 fix2 负责补齐；第 9 组回归覆盖。
  create table public.email_delivery_logs(
    id bigint generated always as identity primary key,
    event_key text not null,
    category text not null,
    source text not null,
    actor_id uuid,
    recipient_user_id uuid,
    reference_id text,
    provider text not null default 'resend',
    provider_message_id text,
    status text not null default 'pending',
    attempt_count integer not null default 1,
    error_code text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    claim_token text,
    constraint email_delivery_logs_category_check check (category = any (array['admin_broadcast','maintenance_recovery','maintenance_confirm','support_feedback','security_notice','friend_notification','product_update','system_notice','recruit_notice','report_digest'])),
    constraint email_delivery_logs_source_check check (source = any (array['admin-bulk-email','maintenance-notify','dev-feedback','friend-request-email','recruit-notify','admin-account','maintenance-subscribe','login-alert','report-scheduler']))
  );

  -- 生产原样（无 priority 列；迁移负责加）。
  create table public.zhi_work_orders(
    id bigint primary key,
    created_by uuid, title text not null, content text not null,
    source text not null default 'admin', code_verified boolean not null default false,
    status text not null default 'awaiting_confirm', admin_reply text,
    created_at timestamptz not null default now(),
    confirmed_at timestamptz, confirmed_by uuid, handled_at timestamptz,
    updated_at timestamptz not null default now()
  );
`);

const migration = 'supabase/migrations/20261226100000_wo55_big17_sla.sql';
await db.exec(readFileSync(new URL(migration, root), 'utf8'));
console.log(`PASS ${migration}`);
// 补丁：提醒窗口加 v_now < deadline（超时单不再同时拿 reminder）。
const fixMigration = 'supabase/migrations/20261226110000_wo55_big17_sla_fix1.sql';
await db.exec(readFileSync(new URL(fixMigration, root), 'utf8'));
console.log(`PASS ${fixMigration}`);

async function claimsFor(sub, sessionId) {
  const claims = sub
    ? { sub, role: 'authenticated', session_id: sessionId, aal: 'aal1' }
    : { role: 'anon' };
  await db.query('select set_config($1, $2, false)', [
    'request.jwt.claims',
    JSON.stringify(claims),
  ]);
}

async function claimsServiceRole() {
  await db.query('select set_config($1, $2, false)', [
    'request.jwt.claims',
    JSON.stringify({ role: 'service_role' }),
  ]);
}

async function call(sql, params = []) {
  const result = await db.query(sql, params);
  return result.rows[0];
}

async function rows(sql, params = []) {
  const result = await db.query(sql, params);
  return result.rows;
}

async function callJson(sql, params = []) {
  const row = await call(sql, params);
  const value = row[Object.keys(row)[0]];
  return typeof value === 'string' ? JSON.parse(value) : value;
}

async function expectCode(sql, params, code, label) {
  try {
    await db.query(sql, params);
  } catch (error) {
    assert.equal(error.code, code, `${label}: expected ${code}, got ${error.code} (${error.message})`);
    return;
  }
  assert.fail(`${label}: expected error ${code}, call succeeded`);
}

async function expectMessage(sql, params, code, snippet, label) {
  try {
    await db.query(sql, params);
  } catch (error) {
    assert.equal(error.code, code, `${label}: expected ${code}, got ${error.code}`);
    assert.ok(
      String(error.message).includes(snippet),
      `${label}: expected message containing '${snippet}', got '${error.message}'`,
    );
    return;
  }
  assert.fail(`${label}: expected error ${code}, call succeeded`);
}

async function asOwner(sql, params = []) {
  await db.query('reset role');
  try {
    const result = await db.query(sql, params);
    return result.rows;
  } finally {
    await db.query('set role authenticated');
  }
}

async function asOwnerOne(sql, params = []) {
  const rs = await asOwner(sql, params);
  return rs[0];
}

// ---- Fixture 数据 ------------------------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions values
    ('11111111-1111-4111-8111-111111111111', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  -- A：25 小时前创建、未响应、普通 → 首次响应与解决双双超时。
  -- B：1 小时前创建、已确认（已响应）→ 首次响应剩余为 null，不超时。
  -- C：已解决（创建后 2 小时处理完，在 24 小时内）→ 不超时，计入统计。
  -- D：5 小时前创建、未响应、紧急 → 4 小时规则下双双超时。
  -- E：1 小时前创建、未响应、紧急 → 首次响应剩约 3 小时，不超时。
  -- F：20 小时前创建、未响应、普通 → 在提醒窗口内（18~24 小时），只提醒不升级。
  insert into public.zhi_work_orders
    (id, created_by, title, content, status, created_at, confirmed_at, handled_at, priority) values
    (1, '${aliceId}', 'order-a', 'a', 'awaiting_confirm', now() - interval '25 hours', null, null, 'normal'),
    (2, '${aliceId}', 'order-b', 'b', 'confirmed', now() - interval '1 hour', now() - interval '30 minutes', null, 'normal'),
    (3, '${aliceId}', 'order-c', 'c', 'done', now() - interval '26 hours', now() - interval '25 hours', now() - interval '24 hours', 'normal'),
    (4, '${aliceId}', 'order-d', 'd', 'awaiting_confirm', now() - interval '5 hours', null, null, 'urgent'),
    (5, '${aliceId}', 'order-e', 'e', 'awaiting_confirm', now() - interval '1 hour', null, null, 'urgent'),
    (6, '${aliceId}', 'order-f', 'f', 'awaiting_confirm', now() - interval '20 hours', null, null, 'normal');
  set role authenticated;
`);

// ---- 1. 迁移建表 / RLS / 授权 / 种子行 ---------------------------------------
{
  const tables = await asOwner(
    "select table_name from information_schema.tables where table_schema='public' and table_name in ('work_order_slas','work_order_sla_events') order by 1",
  );
  assert.deepEqual(
    tables.map((r) => r.table_name),
    ['work_order_sla_events', 'work_order_slas'],
  );
  const rls = await asOwnerOne(
    "select count(*)::bigint as n from pg_class where relname in ('work_order_slas','work_order_sla_events') and relrowsecurity",
  );
  assert.equal(Number(rls.n), 2, 'both tables must have RLS enabled');
  const fns = await asOwner(
    "select proname from pg_proc where proname in ('internal_work_order_sla_status','sla_patrol','admin_list_work_order_slas','admin_upsert_work_order_sla','admin_delete_work_order_sla','admin_list_work_order_sla_status','admin_list_work_order_sla_overdue','admin_list_work_order_sla_events','admin_list_work_order_sla_stats')",
  );
  assert.equal(fns.length, 9, 'all 9 functions must exist');
  const priorityCol = await asOwnerOne(
    "select column_default from information_schema.columns where table_schema='public' and table_name='zhi_work_orders' and column_name='priority'",
  );
  assert.equal(priorityCol.column_default, "'normal'::text", 'priority column must default to normal');
  const seeds = await asOwner(
    'select priority, first_response_minutes, resolve_minutes from public.work_order_slas order by priority',
  );
  assert.deepEqual(seeds, [
    { priority: 'normal', first_response_minutes: 1440, resolve_minutes: 1440 },
    { priority: 'urgent', first_response_minutes: 240, resolve_minutes: 240 },
  ]);
  console.log('PASS tables / RLS / functions / priority column / seed rules');
}

// ---- 2. 配置读写门控与校验 ---------------------------------------------------
{
  await claimsFor(adminId, adminSession);
  await expectCode(
    "select public.admin_upsert_work_order_sla(null, 'zhi_work_order', 'normal', 60, 60)",
    [], '42501', 'admin cannot upsert sla rule',
  );
  await expectCode(
    'select public.admin_delete_work_order_sla(1)',
    [], '42501', 'admin cannot delete sla rule',
  );
  const listAsAdmin = await callJson('select public.admin_list_work_order_slas()');
  assert.equal(listAsAdmin.length, 2, 'admin can list rules');
  await claimsFor(aliceId, aliceSession);
  await expectCode('select public.admin_list_work_order_slas()', [], '42501', 'member cannot list rules');
  await claimsFor(superAdminId, unverifiedSession);
  await expectCode(
    "select public.admin_upsert_work_order_sla(null, 'zhi_work_order', 'normal', 60, 60)",
    [], '42501', 'unverified super_admin (PIN door) cannot upsert rule',
  );

  await claimsFor(superAdminId, superSession);
  await expectMessage(
    "select public.admin_upsert_work_order_sla(null, 'zhi_work_order', 'vip', 60, 60)",
    [], 'P0001', 'invalid priority', 'bad priority rejected',
  );
  await expectMessage(
    "select public.admin_upsert_work_order_sla(null, 'zhi_work_order', 'normal', 0, 60)",
    [], 'P0001', 'invalid first response minutes', 'zero minutes rejected',
  );
  await expectMessage(
    "select public.admin_upsert_work_order_sla(null, 'zhi_work_order', 'normal', 60, 43201)",
    [], 'P0001', 'invalid resolve minutes', 'minutes over cap rejected',
  );
  // 同键 upsert 改行（不新增行）。
  const updated = await callJson(
    "select public.admin_upsert_work_order_sla(null, 'zhi_work_order', 'normal', 120, 180)",
  );
  assert.equal(updated.first_response_minutes, 120, 'same-key upsert must update the row');
  const afterUpdate = await callJson('select public.admin_list_work_order_slas()');
  assert.equal(afterUpdate.length, 2, 'same-key upsert must not add a row');
  // 改回来，免得影响后面的状态断言。
  await callJson(
    "select public.admin_upsert_work_order_sla(null, 'zhi_work_order', 'normal', 1440, 1440)",
  );
  // 新类型新建一行，再删掉。
  const created = await callJson(
    "select public.admin_upsert_work_order_sla(null, 'other_type', 'normal', 60, 60)",
  );
  assert.equal(created.order_type, 'other_type', 'new order type must insert');
  const deleted = await callJson(
    'select public.admin_delete_work_order_sla($1)',
    [created.id],
  );
  assert.equal(deleted.deleted, true, 'delete must return deleted true');
  await expectMessage(
    'select public.admin_delete_work_order_sla(999999)',
    [], 'P0001', 'sla rule not found', 'delete missing rule rejected',
  );
  const audit = await asOwnerOne(
    "select count(*)::bigint as n from public.admin_audit_logs where action in ('work_order_sla_upserted','work_order_sla_deleted')",
  );
  assert.ok(Number(audit.n) >= 3, 'config writes must be audited');
  console.log('PASS config gates + validation + same-key upsert + delete + audit');
}

// ---- 3. 状态：超时 / 已响应 / 已解决 / 紧急规则 / 空数组 --------------------
{
  await claimsFor(adminId, adminSession);
  const statuses = await callJson(
    'select public.admin_list_work_order_sla_status(array[1,2,3,4,5])',
  );
  assert.equal(statuses.length, 5, 'status must return one row per order id');
  const byId = Object.fromEntries(statuses.map((s) => [s.order_id, s]));
  // A：普通 24h、25 小时未响应 → 首次响应超时（剩约 -3600 秒）。
  assert.equal(byId[1].is_overdue, true, 'order A must be overdue');
  assert.equal(byId[1].overdue_kind, 'first_response', 'order A overdue kind must be first_response');
  assert.ok(byId[1].remaining_first_response_seconds < 0, 'order A first response remaining must be negative');
  assert.ok(byId[1].remaining_first_response_seconds > -7200, 'order A must be ~1h overdue, not more');
  assert.equal(byId[1].escalations_count, 0, 'order A has no escalations yet');
  // B：已确认 → 首次响应剩余为 null，不超时。
  assert.equal(byId[2].remaining_first_response_seconds, null, 'responded order must have null first response remaining');
  assert.equal(byId[2].is_overdue, false, 'order B must not be overdue');
  // C：已解决 → 两剩余均为 null，不超时。
  assert.equal(byId[3].remaining_first_response_seconds, null, 'resolved order must have null first response remaining');
  assert.equal(byId[3].remaining_resolve_seconds, null, 'resolved order must have null resolve remaining');
  assert.equal(byId[3].is_overdue, false, 'order C must not be overdue');
  assert.ok(byId[3].resolved_at !== null, 'resolved order must have resolved_at');
  // D：紧急 4h、5 小时未响应 → 首次响应超时。
  assert.equal(byId[4].is_overdue, true, 'order D must be overdue');
  assert.equal(byId[4].overdue_kind, 'first_response', 'order D overdue kind must be first_response');
  // E：紧急 4h、1 小时未响应 → 剩约 3 小时，不超时。
  assert.equal(byId[5].is_overdue, false, 'order E must not be overdue');
  assert.ok(byId[5].remaining_first_response_seconds > 9000, 'order E must have ~3h first response remaining');
  assert.ok(byId[5].remaining_first_response_seconds < 12600, 'order E must have ~3h first response remaining');

  const empty = await callJson('select public.admin_list_work_order_sla_status(array[]::bigint[])');
  assert.deepEqual(empty, [], 'empty order ids must return empty array');
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    'select public.admin_list_work_order_sla_status(array[1])',
    [], '42501', 'member cannot read sla status',
  );
  console.log('PASS sla status: overdue / responded / resolved / urgent rule / empty');
}

// ---- 4. 巡查：提醒只发一次、升级只升一次、priority 翻转、通知只给超管 ------
{
  await claimsServiceRole();
  await db.query('set role service_role');
  const first = await callJson('select public.sla_patrol()');
  // F 在提醒窗口内：2 提醒（首次响应 + 解决），不升级；A、D 已超时：各 2 升级、0 提醒；
  // E 未到阈值、B 已响应、C 已解决。
  assert.equal(first.reminders, 2, 'first patrol must write 2 reminders (order F only)');
  assert.equal(first.escalations, 4, 'first patrol must write 4 escalations');
  assert.equal(first.reminded.length, 1, 'first patrol must remind 1 order');
  assert.equal(first.escalated.length, 2, 'first patrol must escalate 2 orders');
  assert.equal(first.notified, 3, 'first patrol must notify super_admin 3 times (1 reminded + 2 escalated)');

  const eventsA = await asOwner(
    "select event_type, deadline_kind from public.work_order_sla_events where order_id = 1 order by event_type, deadline_kind",
  );
  assert.deepEqual(eventsA, [
    { event_type: 'escalation', deadline_kind: 'first_response' },
    { event_type: 'escalation', deadline_kind: 'resolve' },
  ], 'overdue order A must get escalations only, no reminders');
  const eventsF = await asOwner(
    "select event_type, deadline_kind from public.work_order_sla_events where order_id = 6 order by event_type, deadline_kind",
  );
  assert.deepEqual(eventsF, [
    { event_type: 'reminder', deadline_kind: 'first_response' },
    { event_type: 'reminder', deadline_kind: 'resolve' },
  ], 'order F in the reminder window must get reminders only, no escalations');
  const prioA = await asOwnerOne('select priority from public.zhi_work_orders where id = 1');
  assert.equal(prioA.priority, 'urgent', 'escalated order must flip priority to urgent');
  const prioF = await asOwnerOne('select priority from public.zhi_work_orders where id = 6');
  assert.equal(prioF.priority, 'normal', 'reminded-only order must stay normal');
  const prioE = await asOwnerOne('select priority from public.zhi_work_orders where id = 5');
  assert.equal(prioE.priority, 'urgent', 'order E was already urgent');
  const prioB = await asOwnerOne('select priority from public.zhi_work_orders where id = 2');
  assert.equal(prioB.priority, 'normal', 'non-escalated order must stay normal');

  const notes = await asOwner(
    "select type, count(*)::bigint as n from public.notifications group by type order by type",
  );
  assert.deepEqual(notes, [
    { type: 'sla_escalation', n: 2 },
    { type: 'sla_reminder', n: 1 },
  ]);
  const noteTargets = await asOwner(
    "select distinct profile_id from public.notifications",
  );
  assert.deepEqual(noteTargets.map((r) => r.profile_id), [superAdminId], 'notifications must only go to super_admin');
  const noteLink = await asOwnerOne(
    "select link from public.notifications limit 1",
  );
  assert.equal(noteLink.link, '/admin/zhiOrders', 'notification link must point to the work order page');

  // 重跑：零新增（幂等）。
  await claimsServiceRole();
  await db.query('set role service_role');
  const second = await callJson('select public.sla_patrol()');
  assert.equal(second.reminders, 0, 'second patrol must write 0 reminders');
  assert.equal(second.escalations, 0, 'second patrol must write 0 escalations');
  assert.equal(second.notified, 0, 'second patrol must notify nobody');
  const eventCount = await asOwnerOne('select count(*)::bigint as n from public.work_order_sla_events');
  assert.equal(Number(eventCount.n), 6, 'event count must stay 6 after rerun');

  await db.query('set role authenticated');
  await claimsFor(aliceId, aliceSession);
  await expectCode('select public.sla_patrol()', [], '42501', 'authenticated cannot run patrol');
  console.log('PASS patrol: reminders once, escalations once, priority flip, super_admin-only notices, idempotent');
}

// ---- 5. 超时列表：排序与上限 --------------------------------------------------
{
  await claimsFor(adminId, adminSession);
  const overdue = await callJson('select public.admin_list_work_order_sla_overdue(50)');
  assert.equal(overdue.total, 2, 'overdue total must be 2 (A and D)');
  assert.deepEqual(
    overdue.rows.map((r) => r.order_id).sort(),
    [1, 4],
    'overdue rows must be orders A and D',
  );
  assert.ok(overdue.rows.every((r) => r.is_overdue), 'overdue rows must all be overdue');
  await expectMessage(
    'select public.admin_list_work_order_sla_overdue(0)',
    [], 'P0001', 'invalid limit', 'limit 0 rejected',
  );
  await expectMessage(
    'select public.admin_list_work_order_sla_overdue(101)',
    [], 'P0001', 'invalid limit', 'limit 101 rejected',
  );
  console.log('PASS overdue list: total 2, limit validation');
}

// ---- 6. 事件分页 --------------------------------------------------------------
{
  await claimsFor(adminId, adminSession);
  const page1 = await callJson('select public.admin_list_work_order_sla_events(1, 1, 0)');
  assert.equal(page1.total, 2, 'order A must have 2 events (escalations only)');
  assert.equal(page1.rows.length, 1, 'page 1 must have 1 row');
  const page2 = await callJson('select public.admin_list_work_order_sla_events(1, 1, 1)');
  assert.equal(page2.rows.length, 1, 'page 2 must have 1 row');
  assert.notDeepEqual(
    page1.rows.map((r) => r.id).sort(),
    page2.rows.map((r) => r.id).sort(),
    'pages must not overlap',
  );
  await expectMessage(
    'select public.admin_list_work_order_sla_events(1, 0, 0)',
    [], 'P0001', 'invalid limit', 'events limit 0 rejected',
  );
  await expectMessage(
    'select public.admin_list_work_order_sla_events(1, 20, -1)',
    [], 'P0001', 'invalid offset', 'events negative offset rejected',
  );
  console.log('PASS sla events pagination');
}

// ---- 7. 统计：平均处理时长与达成率 --------------------------------------------
{
  await claimsFor(adminId, adminSession);
  const stats = await callJson('select public.admin_list_work_order_sla_stats()');
  assert.equal(stats.total_orders, 6, 'stats total must be 6');
  assert.equal(stats.resolved_orders, 1, 'stats resolved must be 1 (order C)');
  assert.ok(Math.abs(Number(stats.avg_resolve_seconds) - 7200) < 5, 'avg resolve must be ~7200s (order C handled 2h after creation)');
  assert.equal(Number(stats.achievement_rate), 1, 'achievement must be 1 (order C resolved within 24h)');
  assert.equal(stats.by_type.length, 1, 'by_type must have one row');
  assert.equal(stats.by_type[0].order_type, 'zhi_work_order', 'by_type key must be zhi_work_order');
  assert.equal(stats.by_type[0].total_orders, 6, 'by_type total must be 6');
  await claimsFor(aliceId, aliceSession);
  await expectCode('select public.admin_list_work_order_sla_stats()', [], '42501', 'member cannot read sla stats');
  console.log('PASS sla stats: avg resolve ~7200s, achievement 1');
}

// ---- 8. 无规则单：两时限为 null ------------------------------------------------
{
  await asOwner("delete from public.work_order_slas where priority = 'urgent'");
  await claimsFor(adminId, adminSession);
  const statuses = await callJson('select public.admin_list_work_order_sla_status(array[5])');
  assert.equal(statuses[0].remaining_first_response_seconds, null, 'order without rule must have null first response remaining');
  assert.equal(statuses[0].remaining_resolve_seconds, null, 'order without rule must have null resolve remaining');
  assert.equal(statuses[0].is_overdue, false, 'order without rule must not be overdue');
  console.log('PASS no-rule order has null deadlines and is never overdue');
}

// ---- 9. 邮件日志 CHECK：补丁 fix2 前后 -----------------------------------------
// 补丁 fix2 之前：sla_notice / sla-patrol 与 multi_channel /
// dispatch-notification 都不在表 CHECK 白名单里，claim insert 报 23514，
// email-dispatch 回 503 email_log_unavailable（第三轮端到端实测根因）。
// 注意：裸 INSERT 须以 owner 身份跑（authenticated 在 fixture 表上无 grant），
{
  async function expectOwnerCode(sql, code, label) {
    try {
      await asOwner(sql);
    } catch (error) {
      assert.equal(error.code, code, `${label}: expected ${code}, got ${error.code} (${error.message})`);
      return;
    }
    assert.fail(`${label}: expected error ${code}, insert succeeded`);
  }
  // fix2 未应用：新类别/来源插不进。
  await expectOwnerCode(
    "insert into public.email_delivery_logs (event_key, category, source, recipient_user_id, reference_id) values ('sla-escalation:66:first_response:11111111-1111-4111-8111-111111111111', 'sla_notice', 'sla-patrol', '11111111-1111-4111-8111-111111111111', '66')",
    '23514', 'sla_notice/sla-patrol must fail the old CHECK',
  );
  await expectOwnerCode(
    "insert into public.email_delivery_logs (event_key, category, source, recipient_user_id, reference_id) values ('notify:1:email', 'multi_channel', 'dispatch-notification', '11111111-1111-4111-8111-111111111111', '1')",
    '23514', 'multi_channel/dispatch-notification must fail the old CHECK',
  );
  // 应用 fix2（ALTER TABLE 须以表 owner 身份跑，先 reset role）。
  await db.query('reset role');
  const fix2 = 'supabase/migrations/20261226120000_wo55_big17_sla_fix2.sql';
  await db.exec(readFileSync(new URL(fix2, root), 'utf8'));
  await db.query('set role authenticated');
  console.log(`PASS ${fix2}`);
  // fix2 之后：新类别/来源能插；旧值仍能插；非法值仍被拦。
  await asOwner(
    "insert into public.email_delivery_logs (event_key, category, source, recipient_user_id, reference_id) values ('sla-escalation:66:first_response:11111111-1111-4111-8111-111111111111', 'sla_notice', 'sla-patrol', '11111111-1111-4111-8111-111111111111', '66')",
  );
  await asOwner(
    "insert into public.email_delivery_logs (event_key, category, source, recipient_user_id, reference_id) values ('notify:1:email', 'multi_channel', 'dispatch-notification', '11111111-1111-4111-8111-111111111111', '1')",
  );
  await asOwner(
    "insert into public.email_delivery_logs (event_key, category, source, recipient_user_id, reference_id) values ('rep:1', 'report_digest', 'report-scheduler', '11111111-1111-4111-8111-111111111111', '1')",
  );
  const rows = await asOwner(
    "select event_key from public.email_delivery_logs order by id",
  );
  assert.deepEqual(rows.map((r) => r.event_key), [
    'sla-escalation:66:first_response:11111111-1111-4111-8111-111111111111',
    'notify:1:email',
    'rep:1',
  ]);
  await expectOwnerCode(
    "insert into public.email_delivery_logs (event_key, category, source) values ('bad:1', 'nope', 'sla-patrol')",
    '23514', 'unknown category must still fail the CHECK',
  );
  console.log('PASS email log CHECKs: fix2 admits sla/multi_channel, still rejects unknown values');
}

console.log('ALL SLA TESTS PASSED');
