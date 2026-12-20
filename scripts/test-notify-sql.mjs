import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

// 工单 #55 第 13 批（520~528）多渠道通知路由后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、notifications、admin_audit_logs、
// profile_notification_preferences，以及 my_role（生产原样）。
// 全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 本批是 novuhq/novu（MIT 核心）的直接移植，测试断言的值全部取自上游：
//   * 模板 = 步骤列表：packages/stateless/src/lib/template/template.interface.ts
//     的 ITemplate {id, messages: IMessage[]}——本批 notification_routes 即
//     messages 的移植：一行 = 一个模板里的一个步骤（channel + priority）。
//   * 步骤 active：同上文件 IMessage.active 与 template.store.ts
//     getActiveMessages——active 未定义即参与；本批 active 的移植：渠道已启用
//     且成员未关掉该渠道才参与分发。
//   * 渠道枚举：同上文件 ChannelTypeEnum EMAIL / SMS / CHAT / PUSH——本站渠道
//     in_app / email / wechat / qq（SMS、PUSH 不做，无通道）。
//   * 触发引擎：packages/stateless/src/lib/trigger/trigger.engine.ts 的
//     TriggerEngine.trigger——取模板 → 取 active 步骤 → 按序处理，先成功即停
//     （任务书定的 fallback 语义）；每步尝试都写发送记录（pre:send / post:send）。
//     引擎本身在 Edge Function 里，SQL 回归只覆盖路由/渠道/偏好/记录四张表
//     与 RPC；引擎行为由部署后的 ping tick + 契约核对覆盖（不发真通知）。
//   * Provider 注册表：packages/stateless/src/lib/provider/provider.store.ts
//     的 ProviderStore——一行 = 一个已注册 Provider；未注册（无行或
//     enabled=false）时上游抛错，本站改为跳过并记 skipped（微信/QQ 依赖外部
//     机器人在线，离线应降级而不是让整次分发失败）。
//   * Provider 接口：packages/stateless/src/lib/provider/provider.interface.ts
//     的 IChatOptions（含 webhookUrl / content）与 ISendMessageSuccessResponse
//     {id?, ids?, date?}——本批 deliveries 的 provider_message_id 即此 id 的
//     移植；IEventBody {status, date, externalId?, attempts?, response?}——
//     本批 status / attempt_count / error_code / provider_message_id 即此结构。
//
// 关键口径（均已用生产 pg_get_functiondef / pg_policies / information_schema 实查）：
//   * 站内信插行：notifications（type 默认 'comment'）；
//     admin_send_notification_campaign 直接 insert (profile_id, type='notice',
//     title, body, link)，标题 1~120 字、正文 1~2000 字、link 以 '/' 开头。
//   * 邮件收件人：profile_emails（profile_id 主键，email text），一人一行。
//   * 偏好落点：profile_notification_preferences（profile_id 主键，preferences
//     jsonb，列默认值含 motion 与 notifications{like, notice, comment, feedback,
//     greeting, love_wall, admin_message, friend_request 全 true}；RLS 只许本人
//     insert/select/update）。528 在 preferences.notifications 下加 channels 键。
//   * my_role()：admin / super_admin 未完成二级 PIN 验证的会话返回 'member'。
//   * 微信/QQ 在仓库与生产库里没有任何现成调用路径：两 Provider 按
//     notification_channels.config 里的 webhook_url 通用 POST，不在代码里写死
//     任何外部地址；未配 webhook 时该渠道跳过（skipped / not_configured）。
const root = new URL('../', import.meta.url);
const db = new PGlite({ extensions: { pgcrypto } });

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '33333333-3333-4333-8333-333333333333';
const aliceId = '44444444-4444-4444-8444-444444444444';
const bobId = '55555555-5555-4555-8555-555555555555';
const superSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const adminSession = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const aliceSession = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const bobSession = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
// 超管未验 PIN 时用的会话（不在已验证表里）。
const unverifiedSession = '99999999-9999-4999-8999-999999999999';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema private;
  create schema admin_private;
  create schema if not exists extensions;

  grant usage on schema auth to anon, authenticated;

  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  insert into auth.users values
    ('${superAdminId}'), ('${adminId}'), ('${aliceId}'), ('${bobId}');
  insert into auth.sessions values
    ('${superSession}', '${superAdminId}'),
    ('${adminSession}', '${adminId}'),
    ('${aliceSession}', '${aliceId}'),
    ('${bobSession}', '${bobId}'),
    ('${unverifiedSession}', '${superAdminId}');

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
    avatar_path text, role text not null, joined boolean not null default true,
    created_at timestamptz not null default now()
  );
  insert into public.profiles (id, username, display_name, role, joined, created_at) values
    ('${superAdminId}', 'super-test', 'Super', 'super_admin', true, '2025-01-01'),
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

  create table public.notifications(
    id bigint generated always as identity primary key,
    profile_id uuid not null, type text not null, title text not null,
    body text not null, link text, is_read boolean not null default false,
    created_at timestamptz not null default now()
  );
  create table public.admin_audit_logs(
    id bigint generated always as identity primary key,
    actor uuid, action text not null, target uuid, detail jsonb,
    created_at timestamptz not null default now()
  );
  create table public.profile_notification_preferences(
    profile_id uuid primary key,
    preferences jsonb not null default '{"motion": "system", "notifications": {"like": true, "notice": true, "comment": true, "feedback": true, "greeting": true, "love_wall": true, "admin_message": true, "friend_request": true}}'::jsonb,
    updated_at timestamptz not null default now()
  );
`);

const migration = 'supabase/migrations/20261220180000_wo55_big13_notify.sql';
await db.exec(readFileSync(new URL(migration, root), 'utf8'));
console.log(`PASS ${migration}`);

async function claimsFor(sub, sessionId) {
  const claims = sub
    ? { sub, role: 'authenticated', session_id: sessionId, aal: 'aal1' }
    : { role: 'anon' };
  await db.query('select set_config($1, $2, false)', [
    'request.jwt.claims',
    JSON.stringify(claims),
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
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  set role authenticated;
`);

// ---- 1. 迁移建表 / 种子行 / RLS / 授权 ---------------------------------------
{
  const tables = await asOwner(
    "select table_name from information_schema.tables where table_schema='public' and table_name in ('notification_channels','notification_routes','notification_deliveries') order by 1",
  );
  assert.deepEqual(
    tables.map((r) => r.table_name),
    ['notification_channels', 'notification_deliveries', 'notification_routes'],
  );
  const channels = await asOwner('select channel, enabled from public.notification_channels order by channel');
  assert.deepEqual(
    channels.map((r) => [r.channel, r.enabled]),
    [['email', true], ['in_app', true], ['qq', false], ['wechat', false]],
  );
  const routes = await asOwner(
    "select channel, priority from public.notification_routes where notification_type='default' order by priority",
  );
  assert.deepEqual(
    routes.map((r) => [r.channel, r.priority]),
    [['wechat', 1], ['qq', 2], ['email', 3], ['in_app', 4]],
  );
  const rls = await asOwner(
    "select tablename from pg_tables where schemaname='public' and tablename in ('notification_channels','notification_routes','notification_deliveries') and rowsecurity order by 1",
  );
  assert.equal(rls.length, 3);
  // 三个 RPC 都只授 authenticated；无内部函数需要锁死。
  for (const fn of [
    'public.admin_list_notification_channels()',
    'public.admin_upsert_notification_channel(text, boolean, jsonb)',
    'public.admin_list_notification_routes()',
    'public.admin_set_notification_route(text, text[])',
    'public.admin_list_notification_deliveries(integer, integer, text, text)',
    'public.get_my_notification_preferences()',
    'public.update_my_notification_preferences(jsonb)',
  ]) {
    assert.equal(
      (await call(`select has_function_privilege('authenticated', '${fn}', 'execute') as v`)).v,
      true,
      `${fn} should be executable by authenticated`,
    );
  }
  console.log('PASS migration creates tables, seeds, RLS, grants');
}

// ---- 2. 渠道列表：成员与未验 PIN 的超管都被拦；管理员能读 --------------------
{
  await claimsFor(aliceId, aliceSession);
  await expectCode('select public.admin_list_notification_channels()', [], '42501', 'member list channels');
  await claimsFor(superAdminId, unverifiedSession);
  await expectCode('select public.admin_list_notification_channels()', [], '42501', 'unverified super_admin list channels');
  await claimsFor(adminId, adminSession);
  const list = await callJson('select public.admin_list_notification_channels()');
  assert.equal(list.length, 4);
  assert.deepEqual(list.map((r) => r.channel), ['email', 'in_app', 'qq', 'wechat']);
  console.log('PASS channel list gated by my_role (PIN door included)');
}

// ---- 3. 渠道改动：开关 / 敏感渠道配置 / 校验 / 审计 --------------------------
{
  // 管理员只改开关（不改配置）可以。
  await claimsFor(adminId, adminSession);
  const toggled = await callJson(
    "select public.admin_upsert_notification_channel('wechat', true, null)",
  );
  assert.equal(toggled.enabled, true);
  assert.deepEqual(toggled.config, {});
  // 管理员改微信配置被拦（敏感渠道只许超管）。
  await expectMessage(
    "select public.admin_upsert_notification_channel('wechat', true, '{\"webhook_url\": \"https://example.invalid/hook\"}'::jsonb)",
    [], '42501', 'sensitive channel config', 'admin sets wechat config',
  );
  // 成员改渠道被拦。
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    "select public.admin_upsert_notification_channel('email', false, null)",
    [], '42501', 'member upserts channel',
  );
  // 超管配 QQ webhook：合法 https 通过；http 被拦；未知键被拦。
  await claimsFor(superAdminId, superSession);
  const qq = await callJson(
    "select public.admin_upsert_notification_channel('qq', true, '{\"webhook_url\": \"https://example.invalid/qq-hook\"}'::jsonb)",
  );
  assert.equal(qq.enabled, true);
  assert.equal(qq.config.webhook_url, 'https://example.invalid/qq-hook');
  await expectMessage(
    "select public.admin_upsert_notification_channel('qq', true, '{\"webhook_url\": \"http://example.invalid/hook\"}'::jsonb)",
    [], 'P0001', 'https', 'http webhook rejected',
  );
  await expectMessage(
    "select public.admin_upsert_notification_channel('qq', true, '{\"token\": \"secret\"}'::jsonb)",
    [], 'P0001', 'unsupported channel config key', 'secret key in config rejected',
  );
  const audit = await asOwner(
    "select action, detail->>'channel' as ch from public.admin_audit_logs where action='notification_channel_updated' order by id",
  );
  assert.deepEqual(audit.map((r) => [r.action, r.ch]), [
    ['notification_channel_updated', 'wechat'],
    ['notification_channel_updated', 'qq'],
  ]);
  console.log('PASS channel upsert: toggle, sensitive gate, validation, audit');
}

// ---- 4. 路由改动：替换 / 校验 / 审计 ------------------------------------------
{
  await claimsFor(adminId, adminSession);
  const routes = await callJson(
    "select public.admin_set_notification_route('report_result', array['email','in_app'])",
  );
  const mine = routes.filter((r) => r.notification_type === 'report_result');
  assert.deepEqual(mine.map((r) => [r.channel, r.priority]), [['email', 1], ['in_app', 2]]);
  // 缺保底渠道、重复渠道、非法渠道、非法类型名都被拦。
  await expectMessage(
    "select public.admin_set_notification_route('x_type', array['email'])",
    [], 'P0001', 'in_app', 'route without in_app rejected',
  );
  await expectMessage(
    "select public.admin_set_notification_route('x_type', array['email','email','in_app'])",
    [], 'P0001', 'duplicate', 'duplicate channel rejected',
  );
  await expectMessage(
    "select public.admin_set_notification_route('x_type', array['sms','in_app'])",
    [], 'P0001', 'invalid channel', 'unknown channel rejected',
  );
  await expectMessage(
    "select public.admin_set_notification_route('Bad Type', array['in_app'])",
    [], 'P0001', 'invalid notification type', 'bad type rejected',
  );
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    "select public.admin_set_notification_route('x_type', array['in_app'])",
    [], '42501', 'member sets route',
  );
  const audit = await asOwner(
    "select action from public.admin_audit_logs where action='notification_route_updated'",
  );
  assert.equal(audit.length, 1);
  console.log('PASS route set: replace, validation, audit');
}

// ---- 5. 发送记录：空态 / 写入 / 列表 / 筛选 / 成员被拦 ------------------------
{
  await claimsFor(adminId, adminSession);
  const empty = await callJson('select public.admin_list_notification_deliveries()');
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.rows, []);
  const inserted = await asOwnerOne(
    `insert into public.notification_deliveries
       (dispatch_id, notification_type, profile_id, channel, status, attempt_count, error_code, title, body, link)
     values
       ('11111111-1111-4111-8111-111111111111', 'default', $1, 'email', 'failed', 1, 'no_email', '测试标题', '测试正文', '/me')
     returning id`,
    [aliceId],
  );
  assert.ok(inserted.id);
  const listed = await callJson('select public.admin_list_notification_deliveries()');
  assert.equal(listed.total, 1);
  assert.equal(listed.rows[0].channel, 'email');
  assert.equal(listed.rows[0].status, 'failed');
  assert.equal(listed.rows[0].error_code, 'no_email');
  assert.equal(listed.rows[0].username, 'alice-test');
  const filtered = await callJson(
    "select public.admin_list_notification_deliveries(50, 0, 'in_app', null)",
  );
  assert.equal(filtered.total, 0);
  await expectMessage(
    "select public.admin_list_notification_deliveries(50, 0, 'sms', null)",
    [], 'P0001', 'invalid channel filter', 'bad channel filter rejected',
  );
  await expectMessage(
    "select public.admin_list_notification_deliveries(0, 0, null, null)",
    [], 'P0001', 'invalid limit', 'limit 0 rejected',
  );
  await claimsFor(aliceId, aliceSession);
  await expectCode('select public.admin_list_notification_deliveries()', [], '42501', 'member lists deliveries');
  console.log('PASS delivery list: empty, insert, filters, gate');
}

// ---- 6. 偏好：默认全关外部渠道 / 合并更新 / 他人互不影响 / 校验 --------------
{
  await claimsFor(aliceId, aliceSession);
  const defaults = await callJson('select public.get_my_notification_preferences()');
  assert.deepEqual(defaults, { email: false, wechat: false, qq: false, in_app: true });
  const updated = await callJson(
    "select public.update_my_notification_preferences('{\"email\": true}'::jsonb)",
  );
  assert.deepEqual(updated, { email: true, wechat: false, qq: false, in_app: true });
  // 其它偏好键原样保留；bob 的行不受影响。
  const row = await asOwnerOne(
    'select preferences from public.profile_notification_preferences where profile_id = $1',
    [aliceId],
  );
  assert.equal(row.preferences.notifications.like, true);
  assert.equal(row.preferences.notifications.channels.email, true);
  assert.equal(row.preferences.motion, 'system');
  await claimsFor(bobId, bobSession);
  const bobDefaults = await callJson('select public.get_my_notification_preferences()');
  assert.deepEqual(bobDefaults, { email: false, wechat: false, qq: false, in_app: true });
  const bobRow = await asOwner(
    'select profile_id from public.profile_notification_preferences where profile_id = $1',
    [bobId],
  );
  assert.equal(bobRow.length, 0);
  // 校验：未知键、非布尔值、in_app 开关都被拦。
  await claimsFor(aliceId, aliceSession);
  await expectMessage(
    "select public.update_my_notification_preferences('{\"sms\": true}'::jsonb)",
    [], 'P0001', 'unsupported channel preference', 'unknown preference key rejected',
  );
  await expectMessage(
    "select public.update_my_notification_preferences('{\"email\": \"yes\"}'::jsonb)",
    [], 'P0001', 'must be boolean', 'non-boolean preference rejected',
  );
  await expectMessage(
    "select public.update_my_notification_preferences('{\"in_app\": false}'::jsonb)",
    [], 'P0001', 'unsupported channel preference', 'in_app preference rejected',
  );
  console.log('PASS preferences: defaults, merge, isolation, validation');
}

// ---- 7. RLS：成员只能读自己的发送记录 ----------------------------------------
{
  await asOwner(
    `insert into public.notification_deliveries
       (dispatch_id, notification_type, profile_id, channel, status, title, body)
     values
       ('22222222-2222-4222-8222-222222222222', 'default', $1, 'in_app', 'sent', '给 bob', '正文')`,
    [bobId],
  );
  await claimsFor(aliceId, aliceSession);
  const aliceRows = await rows('select channel, status from public.notification_deliveries order by id');
  assert.deepEqual(aliceRows.map((r) => [r.channel, r.status]), [['email', 'failed']]);
  await claimsFor(bobId, bobSession);
  const bobRows = await rows('select channel, status from public.notification_deliveries order by id');
  assert.deepEqual(bobRows.map((r) => [r.channel, r.status]), [['in_app', 'sent']]);
  await claimsFor(adminId, adminSession);
  const adminRows = await rows('select channel from public.notification_deliveries order by id');
  assert.equal(adminRows.length, 2);
  console.log('PASS RLS: member reads own deliveries only, admin reads all');
}

console.log('PASS all 7 notify groups');
