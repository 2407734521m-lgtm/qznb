import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

// 工单 #55 第 14 批（529~537）事件 Webhook 对外推送后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、admin_audit_logs、events、event_regs、reports、
// admin_broadcasts、is_member（生产语义的最小实现：本人已入班）、
// stub vault schema（create_secret/update_secret + decrypted_secrets 视图，
// 行为与生产一致的最小实现），以及 my_role（生产原样）。
// 全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 本批是 svix/svix-webhooks（MIT）的直接移植，测试断言的值全部取自上游：
//   * 订阅 = 事件类型 + 目标 URL + 密钥：svix 的 endpoint 模型——本批
//     webhook_subscriptions 即此模型（event_types 多选、target_url、
//     secret_hash + secret_vault_id、is_enabled）。
//   * 签名：standard-webhooks（Svix JS SDK 直接委托它）：密钥去空白、去
//     `whsec_` 前缀、base64 解码得 key；待签串 = `{msgId}.{unix秒}.{payload}`；
//     签名 = `v1,{base64(HMAC-SHA256(key, 待签串))}`；头为 svix-id /
//     svix-timestamp / svix-signature；验签容差 5 分钟。签名本身在 Edge
//     Function 里，SQL 回归只覆盖密钥生成格式（`whsec_` + 32 字节 base64）
//     与“库里只存哈希、明文只返回一次”；签名行为由部署后的端到端测试覆盖。
//   * 重试：server/svix-server/config.default.toml 的 retry_schedule
//     `[5, 300, 1800, 7200, 18000, 36000, 36000]` 秒；本批最多 3 次重试，
//     取前 3 段（5 秒、300 秒、1800 秒）。重试调度在 Edge Function 里，SQL
//     回归只覆盖 retry_count 上限（0~3）与重推重置。
//   * 投递记录：Svix 的 MessageAttempt（status / response status code /
//     response body 摘要 / next retry）——本批 webhook_deliveries 即此结构
//     的移植；SQL 回归覆盖入队（触发器/RPC）、筛选、重推、级联删除。
//
// 关键口径（均已用生产 pg_extension / information_schema / pg_proc 实查）：
//   * 扩展 `supabase_vault` 已装；`vault.create_secret(new_secret,
//     new_name, new_description)` 返回 uuid；`decrypted_secrets` 的明文列
//     是 `decrypted_secret`（`secret` 列是加密体）；`delete_secret` 不存在
//     （删密钥直接删 `vault.secrets` 行）；`digest` / `gen_random_bytes`
//     在 `extensions` schema（pgcrypto 1.3）。
//   * my_role()：admin / super_admin 未完成二级 PIN 验证的会话返回 'member'。
//   * 事件源：入班唯一 choke point 在注册触发器（INSERT profiles joined=true）；
//     举报成立是 reports.status pending→done（第 12 批 credit_reports_upheld()
//     同款条件）；活动满员只在 member_event_signup 内、成功 INSERT 后
//     signup_count == capacity 的那一次调用里可观测；广播发布是管理后台直接
//     INSERT admin_broadcasts（INSERT 即发布）。
//   * 投递 payload 脱敏：data 只含事件本身的 id 与公开事实，不含任何成员
//     隐私字段（无用户名、邮箱、电话、头像）。
const root = new URL('../', import.meta.url);
const db = new PGlite({ extensions: { pgcrypto } });

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '33333333-3333-4333-8333-333333333333';
const aliceId = '44444444-4444-4444-8444-444444444444';
const bobId = '55555555-5555-4555-8555-555555555555';
const carolId = '66666666-6666-4666-8666-666666666666';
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
  create extension pgcrypto with schema extensions;

  grant usage on schema auth to anon, authenticated;

  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  insert into auth.users values
    ('${superAdminId}'), ('${adminId}'), ('${aliceId}'), ('${bobId}'), ('${carolId}');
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

  -- 生产语义的最小实现：本人已入班即成员。
  create function public.is_member()
  returns boolean language sql stable security definer set search_path to '' as $function$
    select exists (select 1 from public.profiles p where p.id = auth.uid() and p.joined);
  $function$;

  create table public.admin_audit_logs(
    id bigint generated always as identity primary key,
    actor uuid, action text not null, target uuid, detail jsonb,
    created_at timestamptz not null default now()
  );

  create table public.events(
    id bigint primary key,
    title text not null, event_at timestamptz, capacity integer,
    created_by uuid, created_at timestamptz not null default now()
  );
  create table public.event_regs(
    event_id bigint not null, profile_id uuid not null, status text not null,
    checked_in_at timestamptz, created_at timestamptz not null default now(),
    primary key (event_id, profile_id)
  );
  create table public.reports(
    id bigint primary key,
    status text not null, target_type text, target_id text,
    created_at timestamptz not null default now()
  );
  create table public.admin_broadcasts(
    id bigint not null primary key, kind text not null, title text not null,
    body text not null default '', created_by uuid,
    created_at timestamptz not null default now()
  );

  -- stub vault schema：行为与生产一致的最小实现（明文即 secret 列本身）。
  create schema vault;
  create table vault.secrets(
    id uuid primary key, name text, description text, secret text,
    key_id uuid, nonce bytea,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create function vault.create_secret(new_secret text, new_name text default null, new_description text default null)
  returns uuid language plpgsql as $$
  declare v_id uuid := gen_random_uuid();
  begin
    insert into vault.secrets (id, name, description, secret) values (v_id, new_name, new_description, new_secret);
    return v_id;
  end;
  $$;
  create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null)
  returns void language plpgsql as $$
  begin
    update vault.secrets set
      secret = coalesce(new_secret, secret),
      name = coalesce(new_name, name),
      description = coalesce(new_description, description)
    where id = secret_id;
  end;
  $$;
  create view vault.decrypted_secrets as
    select id, name, description, secret, secret as decrypted_secret,
      key_id, nonce, created_at, updated_at from vault.secrets;
`);

const migration = 'supabase/migrations/20261226080000_wo55_big14_webhook.sql';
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

async function deliveryCount(subscriptionId, eventType) {
  const r = await asOwnerOne(
    'select count(*)::bigint as n from public.webhook_deliveries where subscription_id = $1 and event_type = $2',
    [subscriptionId, eventType],
  );
  return Number(r.n);
}

// ---- Fixture 数据 ------------------------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions values
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  insert into public.events (id, title, event_at, capacity) values
    (1, 'capacity-one', '2030-01-01 10:00:00+00', 1),
    (2, 'capacity-two', '2030-01-01 10:00:00+00', 2);
  insert into public.reports (id, status, target_type, target_id) values
    (1, 'pending', 'post', '1');
  set role authenticated;
`);

// ---- 1. 迁移建表 / RLS / 授权 -----------------------------------------------
{
  const tables = await asOwner(
    "select table_name from information_schema.tables where table_schema='public' and table_name in ('webhook_subscriptions','webhook_deliveries') order by 1",
  );
  assert.deepEqual(
    tables.map((r) => r.table_name),
    ['webhook_deliveries', 'webhook_subscriptions'],
  );
  const rls = await asOwnerOne(
    "select count(*)::bigint as n from pg_class where relname in ('webhook_subscriptions','webhook_deliveries') and relrowsecurity",
  );
  assert.equal(Number(rls.n), 2, 'both tables must have RLS enabled');
  const fns = await asOwner(
    "select proname from pg_proc where proname in ('admin_create_webhook_subscription','admin_list_webhook_subscriptions','admin_update_webhook_subscription','admin_delete_webhook_subscription','admin_test_webhook_subscription','admin_list_webhook_deliveries','admin_retry_webhook_delivery','internal_record_webhook_event','get_webhook_secret')",
  );
  assert.equal(fns.length, 9, 'all 9 functions must exist');
  const triggers = await asOwner(
    "select distinct trigger_name from information_schema.triggers where trigger_name in ('webhook_member_joined','webhook_report_upheld','webhook_broadcast_published') order by 1",
  );
  assert.deepEqual(
    triggers.map((r) => r.trigger_name),
    ['webhook_broadcast_published', 'webhook_member_joined', 'webhook_report_upheld'],
  );
  console.log('PASS tables / RLS / functions / triggers exist');
}

// ---- 2. 创建订阅：密钥只返一次、库里只有哈希、vault 行存在 -----------------
let subA, subB, subC, secretA;
{
  await claimsFor(superAdminId, superSession);
  const created = await callJson(
    "select public.admin_create_webhook_subscription(array['member_joined','report_upheld','event_full','broadcast_published'], 'https://example.com/hook', true)",
  );
  subA = created.id;
  secretA = created.secret;
  assert.ok(secretA.startsWith('whsec_'), 'secret must start with whsec_');
  // 32 字节 base64：去掉前缀后解码得 32 字节。
  const raw = Buffer.from(secretA.slice('whsec_'.length), 'base64');
  assert.equal(raw.length, 32, 'secret must decode to 32 bytes');
  assert.equal(created.secret_fingerprint.length, 12, 'fingerprint is 12 chars');
  const row = await asOwnerOne('select secret_hash, secret_vault_id, is_enabled from public.webhook_subscriptions where id = $1', [subA]);
  assert.ok(/^[0-9a-f]{64}$/.test(row.secret_hash), 'secret_hash must be 64 hex chars');
  assert.equal(row.secret_hash.slice(0, 12), created.secret_fingerprint, 'fingerprint must match hash prefix');
  assert.ok(row.secret_hash !== secretA, 'hash must not equal plaintext');
  const vaultRow = await asOwnerOne('select count(*)::bigint as n from vault.secrets where id = $1', [row.secret_vault_id]);
  assert.equal(Number(vaultRow.n), 1, 'vault row must exist');
  const listed = await callJson('select public.admin_list_webhook_subscriptions()');
  assert.equal(listed.length, 1, 'list must return the subscription');
  assert.ok(!('secret' in listed[0]), 'list must not contain plaintext secret');
  assert.ok(!('secret_hash' in listed[0]), 'list must not contain full hash');
  assert.ok(!('secret_vault_id' in listed[0]), 'list must not contain vault id');
  assert.equal(listed[0].secret_fingerprint, created.secret_fingerprint, 'list fingerprint must match');

  const createdB = await callJson(
    "select public.admin_create_webhook_subscription(array['report_upheld'], 'https://example.com/reports', true)",
  );
  subB = createdB.id;
  const createdC = await callJson(
    "select public.admin_create_webhook_subscription(array['member_joined','report_upheld','event_full','broadcast_published'], 'https://example.com/disabled', false)",
  );
  subC = createdC.id;
  console.log('PASS create subscription: secret once, hash only, vault row exists, list desensitized');
}

// ---- 3. 门控：admin / 成员 / 未验 PIN 的超管都不能读写订阅 ------------------
{
  await claimsFor(adminId, adminSession);
  await expectCode(
    "select public.admin_create_webhook_subscription(array['member_joined'], 'https://example.com/x', true)",
    [], '42501', 'admin cannot create subscription',
  );
  await expectCode('select public.admin_list_webhook_subscriptions()', [], '42501', 'admin cannot list subscriptions');
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    "select public.admin_create_webhook_subscription(array['member_joined'], 'https://example.com/x', true)",
    [], '42501', 'member cannot create subscription',
  );
  await claimsFor(superAdminId, unverifiedSession);
  await expectCode(
    "select public.admin_create_webhook_subscription(array['member_joined'], 'https://example.com/x', true)",
    [], '42501', 'unverified super_admin (PIN door) cannot create subscription',
  );
  console.log('PASS subscription RPCs gated by super_admin + PIN door');
}

// ---- 4. 创建校验：坏 URL / 坏事件类型 / 重复类型 -----------------------------
{
  await claimsFor(superAdminId, superSession);
  await expectMessage(
    "select public.admin_create_webhook_subscription(array['member_joined'], 'http://example.com/x', true)",
    [], 'P0001', 'target_url must be an https url', 'http url rejected',
  );
  await expectMessage(
    "select public.admin_create_webhook_subscription(array['nope'], 'https://example.com/x', true)",
    [], 'P0001', 'invalid event type', 'bad event type rejected',
  );
  await expectMessage(
    "select public.admin_create_webhook_subscription(array['member_joined','member_joined'], 'https://example.com/x', true)",
    [], 'P0001', 'duplicate event type', 'duplicate event type rejected',
  );
  await expectMessage(
    "select public.admin_create_webhook_subscription(array[]::text[], 'https://example.com/x', true)",
    [], 'P0001', 'event types must contain 1 to 4 types', 'empty event types rejected',
  );
  console.log('PASS create validation: url / event type / duplicates');
}

// ---- 5. 更新订阅 -------------------------------------------------------------
{
  await claimsFor(superAdminId, superSession);
  const updated = await callJson(
    "select public.admin_update_webhook_subscription($1, null, 'https://example.com/hook2', null)",
    [subA],
  );
  assert.equal(updated.target_url, 'https://example.com/hook2', 'target_url must update');
  assert.ok(!('secret' in updated), 'update must not return secret');
  await expectMessage(
    "select public.admin_update_webhook_subscription($1, null, 'http://bad', null)",
    [subA], 'P0001', 'target_url must be an https url', 'update with http url rejected',
  );
  await expectMessage(
    'select public.admin_update_webhook_subscription(999999, null, null, null)',
    [], 'P0001', 'subscription not found', 'update missing subscription rejected',
  );
  console.log('PASS update subscription: partial update + validation');
}

// ---- 6. member_joined 触发器 -------------------------------------------------
{
  const beforeA = await deliveryCount(subA, 'member_joined');
  const beforeB = await deliveryCount(subB, 'member_joined');
  const beforeC = await deliveryCount(subC, 'member_joined');
  // 新成员入班（joined=true）：只写给启用且订阅了该类型的订阅。
  await asOwner(
    "insert into public.profiles (id, username, display_name, role, joined) values ($1, 'carol-test', 'Carol', 'member', true)",
    [carolId],
  );
  assert.equal(await deliveryCount(subA, 'member_joined'), beforeA + 1, 'enabled sub A must get member_joined delivery');
  assert.equal(await deliveryCount(subB, 'member_joined'), beforeB, 'sub B (report_upheld only) must not get member_joined');
  assert.equal(await deliveryCount(subC, 'member_joined'), beforeC, 'disabled sub C must not get deliveries');
  // joined=false 的插入不触发。
  await asOwner(
    "insert into public.profiles (id, username, display_name, role, joined) values ('77777777-7777-4777-8777-777777777777', 'dave-test', 'Dave', 'member', false)",
  );
  assert.equal(await deliveryCount(subA, 'member_joined'), beforeA + 1, 'joined=false insert must not trigger');
  // joined false→true 的 UPDATE 触发；true→true 不触发。
  await asOwner(
    "update public.profiles set joined = true where id = '77777777-7777-4777-8777-777777777777'",
  );
  assert.equal(await deliveryCount(subA, 'member_joined'), beforeA + 2, 'joined false->true must trigger');
  await asOwner(
    "update public.profiles set display_name = 'Dave2' where id = '77777777-7777-4777-8777-777777777777'",
  );
  assert.equal(await deliveryCount(subA, 'member_joined'), beforeA + 2, 'joined true->true must not trigger');
  console.log('PASS member_joined trigger: insert / update transitions, enabled + type filter');
}

// ---- 7. report_upheld 触发器 -------------------------------------------------
{
  const beforeA = await deliveryCount(subA, 'report_upheld');
  const beforeB = await deliveryCount(subB, 'report_upheld');
  await asOwner("update public.reports set status = 'done' where id = 1");
  assert.equal(await deliveryCount(subA, 'report_upheld'), beforeA + 1, 'pending->done must trigger for sub A');
  assert.equal(await deliveryCount(subB, 'report_upheld'), beforeB + 1, 'pending->done must trigger for sub B');
  // done→done 不触发；再建一条 pending 报告，pending→pending 不触发。
  await asOwner("update public.reports set status = 'done' where id = 1");
  assert.equal(await deliveryCount(subA, 'report_upheld'), beforeA + 1, 'done->done must not trigger');
  await asOwner("insert into public.reports (id, status, target_type, target_id) values (2, 'pending', 'post', '2')");
  await asOwner("update public.reports set target_type = 'comment' where id = 2");
  assert.equal(await deliveryCount(subA, 'report_upheld'), beforeA + 1, 'pending->pending must not trigger');
  console.log('PASS report_upheld trigger: only pending->done triggers');
}

// ---- 8. event_full：报名 RPC 内刚满员的那一次 --------------------------------
{
  await claimsFor(aliceId, aliceSession);
  const r1 = await callJson('select public.member_event_signup(1)');
  assert.equal(r1.signup_count, 1, 'first signup must succeed');
  assert.equal(await deliveryCount(subA, 'event_full'), 1, 'capacity-1 first signup must trigger event_full');
  await claimsFor(bobId, bobSession);
  await expectMessage('select public.member_event_signup(1)', [], 'P0001', 'event full', 'over-capacity signup rejected');
  assert.equal(await deliveryCount(subA, 'event_full'), 1, 'rejected signup must not trigger again');

  await claimsFor(aliceId, aliceSession);
  const r2 = await callJson('select public.member_event_signup(2)');
  assert.equal(r2.signup_count, 1, 'capacity-2 first signup must succeed');
  assert.equal(await deliveryCount(subA, 'event_full'), 1, 'capacity-2 first signup must not trigger');
  await claimsFor(bobId, bobSession);
  const r3 = await callJson('select public.member_event_signup(2)');
  assert.equal(r3.signup_count, 2, 'capacity-2 second signup must succeed');
  assert.equal(await deliveryCount(subA, 'event_full'), 2, 'capacity-2 second signup must trigger event_full once');
  console.log('PASS event_full: only the signup that fills the last seat triggers');
}

// ---- 9. broadcast_published 触发器 -------------------------------------------
{
  const beforeA = await deliveryCount(subA, 'broadcast_published');
  await asOwner(
    "insert into public.admin_broadcasts (id, kind, title, body) values (9001, 'popup', 'Hello', 'World')",
  );
  assert.equal(await deliveryCount(subA, 'broadcast_published'), beforeA + 1, 'broadcast insert must trigger');
  console.log('PASS broadcast_published trigger: insert triggers');
}

// ---- 10. 脱敏：payload 只含事件 id 与公开事实 --------------------------------
{
  const row = await asOwnerOne(
    "select payload, payload_text from public.webhook_deliveries where subscription_id = $1 and event_type = 'member_joined' order by id desc limit 1",
    [subA],
  );
  const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
  assert.deepEqual(Object.keys(payload.data).sort(), ['total_members'], 'member_joined data must only contain total_members');
  assert.ok(!row.payload_text.includes('@'), 'payload_text must not contain emails');
  assert.ok(!/name|phone/i.test(JSON.stringify(payload.data)), 'payload data must not contain name/phone fields');
  const reportRow = await asOwnerOne(
    "select payload from public.webhook_deliveries where subscription_id = $1 and event_type = 'report_upheld' order by id desc limit 1",
    [subA],
  );
  const reportPayload = typeof reportRow.payload === 'string' ? JSON.parse(reportRow.payload) : reportRow.payload;
  assert.deepEqual(Object.keys(reportPayload.data).sort(), ['report_id'], 'report_upheld data must only contain report_id');
  console.log('PASS payload desensitization: only event id + public facts');
}

// ---- 11. 测试推送 -------------------------------------------------------------
{
  await claimsFor(superAdminId, superSession);
  const tested = await callJson('select public.admin_test_webhook_subscription($1)', [subA]);
  assert.equal(tested.status, 'pending', 'test delivery must start pending');
  assert.equal(tested.event_type, 'member_joined', 'test uses first event type of the subscription');
  const row = await asOwnerOne('select event_id, payload from public.webhook_deliveries where id = $1', [tested.delivery_id]);
  assert.ok(row.event_id.startsWith('test-'), 'test event_id must start with test-');
  const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
  assert.equal(payload.data.test, true, 'test payload must carry test flag');
  await expectMessage(
    'select public.admin_test_webhook_subscription($1)',
    [subC], 'P0001', 'subscription disabled', 'test on disabled subscription rejected',
  );
  console.log('PASS test push: pending test delivery with test flag');
}

// ---- 12. 投递列表筛选与分页 ---------------------------------------------------
{
  await claimsFor(superAdminId, superSession);
  const all = await callJson('select public.admin_list_webhook_deliveries(null, null, 100, 0)');
  assert.ok(all.total >= 8, `expected at least 8 deliveries, got ${all.total}`);
  const pending = await callJson("select public.admin_list_webhook_deliveries(null, 'pending', 100, 0)");
  assert.ok(pending.total >= 8, 'all test deliveries must be pending');
  assert.ok(pending.rows.every((r) => r.status === 'pending'), 'status filter must hold');
  const forA = await callJson('select public.admin_list_webhook_deliveries($1, null, 100, 0)', [subA]);
  assert.ok(forA.total >= 7, 'sub A must have its own deliveries');
  assert.ok(forA.rows.every((r) => r.subscription_id === subA), 'subscription filter must hold');
  const page = await callJson('select public.admin_list_webhook_deliveries(null, null, 2, 0)');
  assert.equal(page.rows.length, 2, 'limit must apply before aggregation');
  assert.equal(page.total, all.total, 'total must ignore pagination');
  await claimsFor(adminId, adminSession);
  const adminView = await callJson('select public.admin_list_webhook_deliveries(null, null, 5, 0)');
  assert.ok(adminView.total >= 8, 'admin can read deliveries');
  await expectMessage(
    "select public.admin_list_webhook_deliveries(null, 'nope', 50, 0)",
    [], 'P0001', 'invalid status filter', 'bad status filter rejected',
  );
  console.log('PASS delivery list: filters + pagination + admin read');
}

// ---- 13. 手动重推 --------------------------------------------------------------
{
  await claimsFor(superAdminId, superSession);
  const target = await asOwnerOne(
    'select id from public.webhook_deliveries order by id asc limit 1',
  );
  await asOwner("update public.webhook_deliveries set status = 'failed', retry_count = 3 where id = $1", [target.id]);
  const retried = await callJson('select public.admin_retry_webhook_delivery($1)', [target.id]);
  assert.equal(retried.retried, true, 'failed delivery must be retried');
  const row = await asOwnerOne('select status, retry_count, http_status from public.webhook_deliveries where id = $1', [target.id]);
  assert.equal(row.status, 'pending', 'retried delivery must be pending');
  assert.equal(row.retry_count, 0, 'retry_count must reset to 0');
  assert.equal(row.http_status, null, 'http_status must reset');
  const again = await callJson('select public.admin_retry_webhook_delivery($1)', [target.id]);
  assert.equal(again.retried, false, 'non-failed delivery must not retry');
  console.log('PASS manual retry: failed -> pending reset, non-failed rejected');
}

// ---- 14. get_webhook_secret：仅 service_role -----------------------------------
{
  await db.query('set role service_role');
  const got = await call('select public.get_webhook_secret($1)', [subA]);
  assert.equal(got.get_webhook_secret, secretA, 'service_role must read the plaintext secret from Vault');
  await db.query('set role authenticated');
  await claimsFor(superAdminId, superSession);
  await expectCode('select public.get_webhook_secret($1)', [subA], '42501', 'authenticated cannot call get_webhook_secret');
  console.log('PASS get_webhook_secret: service_role only');
}

// ---- 15. 删除订阅：投递级联删 + vault 行清理 ------------------------------------
{
  await claimsFor(superAdminId, superSession);
  const created = await callJson(
    "select public.admin_create_webhook_subscription(array['member_joined'], 'https://example.com/todelete', true)",
  );
  const subD = created.id;
  const tested = await callJson('select public.admin_test_webhook_subscription($1)', [subD]);
  const vaultId = (await asOwnerOne('select secret_vault_id from public.webhook_subscriptions where id = $1', [subD])).secret_vault_id;
  const deleted = await callJson('select public.admin_delete_webhook_subscription($1)', [subD]);
  assert.equal(deleted.deleted, true, 'delete must succeed');
  assert.equal(deleted.vault_cleanup, true, 'vault row must be cleaned');
  const gone = await asOwnerOne('select count(*)::bigint as n from public.webhook_subscriptions where id = $1', [subD]);
  assert.equal(Number(gone.n), 0, 'subscription row must be gone');
  const vaultGone = await asOwnerOne('select count(*)::bigint as n from vault.secrets where id = $1', [vaultId]);
  assert.equal(Number(vaultGone.n), 0, 'vault row must be gone');
  const deliveriesGone = await asOwnerOne('select count(*)::bigint as n from public.webhook_deliveries where subscription_id = $1', [subD]);
  assert.equal(Number(deliveriesGone.n), 0, 'deliveries must cascade delete');
  assert.equal(tested.delivery_id > 0, true, 'test delivery must have existed before delete');
  await expectMessage(
    'select public.admin_delete_webhook_subscription($1)',
    [subD], 'P0001', 'subscription not found', 'delete missing subscription rejected',
  );
  console.log('PASS delete subscription: row + vault + deliveries cleaned');
}

console.log('ALL PASS (15 groups)');
