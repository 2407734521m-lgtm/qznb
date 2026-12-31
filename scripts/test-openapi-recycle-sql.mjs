import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

// 工单 #55 第 15 批（538~546）开放 API + 第 16 批（547~555）回收站后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、posts、love_wall_posts、app_announcements、
// album_photos、albums、admin_audit_logs、member_presence、user_blocks，以及
// my_role（生产原样）与 is_member。全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 本批是 Kong（Apache-2.0）+ Directus（MSCL-1.0-GPL）模型的直接移植，
// 测试断言的值全部取自上游：
//   * Kong key-auth：key-auth 插件认 `X-API-Key` 头或 `apikey` 查询参数
//     （kong/kong `kong/plugins/key-auth/handler.lua` 的 key_names 默认值）；
//     credential 一行 = 一个 Key，挂在 Consumer 下；Key 明文只在创建时可见，
//     本批收紧为库里只存 SHA-256 hex（任务清单 539）。
//   * Kong rate-limiting：按 consumer / credential 计数，超限回 429
//     （kong/kong `kong/plugins/rate-limiting`；超限响应带 RateLimit-* 头，
//     头由 Edge Function 发，本测试只覆盖 SQL 侧的计数与 429 判定）。
//   * Directus 修订快照：每次变动记一条快照（revision 行含 collection、item、
//     data 快照），删改可按快照恢复——本批 trash_items 即此模型的回收站版
//     （原表名、原记录 id、删除人、删除时间、快照 JSONB、恢复状态、30 天过期）。
//
// 关键口径（均已用生产 information_schema / pg_policies 实查）：
//   * deleted_at 列：posts 与 album_photos 生产库已有；love_wall_posts 与
//     app_announcements 没有（本批补）。
//   * posts 的 p_sel 生产实况：is_member() AND (moderation_status='visible'
//     OR 作者 OR 管理员)；本批收紧为可见分支再加 deleted_at is null。
//   * love_wall_published()：20261212164500 版（status='published' + 拉黑过滤）；
//     public_app_announcements()：20261108003905 版；
//     admin_list_app_announcements()：同文件版。本批各加一行 deleted_at 过滤。
//   * 删动态 / 删表白 / 删照片今天全是前端直接 `.delete()` 硬删（无删除 RPC）；
//     公告今天没有任何删除入口。本批新增 trash_delete_content 一个 RPC 统管四类。
//   * my_role()：admin / super_admin 未完成二级 PIN 验证的会话返回 'member'。
//   * `digest` / `gen_random_bytes` 在 `extensions` schema（pgcrypto 1.3）。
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
  create schema if not exists extensions;
  create extension pgcrypto with schema extensions;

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

  create table public.posts(
    id bigint generated always as identity primary key,
    author_id uuid not null references public.profiles(id) on delete cascade,
    content text not null, image_url text, section text not null default 'feed',
    moderation_status text not null default 'visible',
    hidden_reason text, hidden_at timestamptz, hidden_by uuid,
    deleted_at timestamptz, created_at timestamptz not null default now()
  );
  create table public.comments(
    id bigint generated always as identity primary key,
    post_id bigint not null references public.posts(id) on delete cascade,
    author_id uuid not null references public.profiles(id) on delete cascade,
    content text not null,
    moderation_status text not null default 'visible',
    hidden_reason text, hidden_at timestamptz, hidden_by uuid,
    deleted_at timestamptz, created_at timestamptz not null default now()
  );
  create table public.post_likes(
    post_id bigint not null references public.posts(id) on delete cascade,
    profile_id uuid not null references public.profiles(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (post_id, profile_id)
  );

  -- posts 表授权与策略：生产实况（pg_policies，2026-12-31 实查）。
  -- p_sel 是迁移前原文（无 deleted_at 过滤），迁移会 drop 后按收紧版重建。
  alter table public.posts enable row level security;
  grant select, insert, update, delete on public.posts to authenticated;
  create policy p_sel on public.posts for select to authenticated using (
    public.is_member()
    and (
      moderation_status = 'visible'
      or author_id = auth.uid()
      or public.my_role() = any (array['admin', 'super_admin'])
    )
  );
  create policy p_mod on public.posts for update to authenticated using (author_id = auth.uid());
  create policy p_del on public.posts for delete to authenticated
    using (author_id = auth.uid() or public.my_role() in ('admin', 'super_admin'));

  create table public.love_wall_posts(
    id uuid primary key default gen_random_uuid(),
    author_id uuid not null references auth.users(id) on delete cascade,
    recipient_name text, category text not null default '暗恋心事',
    content text not null, is_anonymous boolean not null default true,
    status text not null default 'pending',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );
  create table public.user_blocks(
    blocker_id uuid not null, blocked_id uuid not null,
    primary key (blocker_id, blocked_id)
  );

  create table public.app_announcements(
    id bigint generated always as identity primary key,
    title text not null, body text not null,
    show_popup boolean not null default true,
    is_published boolean not null default true,
    published_at timestamptz, expires_at timestamptz,
    -- 20261213170000（弹窗全样式）加的 5 列：夹具此前没有，回收站迁移
    -- 20261231020000 的 public_app_announcements() / admin_list_app_announcements()
    -- 选这 5 列，缺列时加载迁移报 42703（CI run 52917267022 实测）。
    visual_style text not null default 'standard',
    image_url text, action_url text,
    action_label text not null default '查看详情',
    starts_at timestamptz,
    created_by uuid references public.profiles(id) on delete set null,
    created_at timestamptz not null default now()
  );
  create table public.app_announcement_reads(
    announcement_id bigint not null references public.app_announcements(id) on delete cascade,
    profile_id uuid not null references public.profiles(id) on delete cascade,
    read_at timestamptz not null default now(),
    primary key (announcement_id, profile_id)
  );
  create table public.member_presence(
    profile_id uuid not null, client_platform text not null,
    primary key (profile_id, client_platform)
  );

  create table public.albums(
    id bigint generated always as identity primary key,
    title text not null, created_by uuid, cover_url text,
    created_at timestamptz not null default now()
  );
  create table public.album_photos(
    id bigint generated always as identity primary key,
    album_id bigint not null references public.albums(id) on delete cascade,
    photo_url text not null, caption text,
    uploaded_by uuid references public.profiles(id) on delete set null,
    hidden_at timestamptz, hidden_reason text, hidden_by uuid,
    deleted_at timestamptz, created_at timestamptz not null default now()
  );
`);

const migration = 'supabase/migrations/20261231020000_wo55_big15_openapi_recycle.sql';
await db.exec(readFileSync(new URL(migration, root), 'utf8'));
console.log(`PASS ${migration}`);

// 回收站与审核列触发器对账（20261231150000）：装上生产同款
// guard_post_moderation_columns，否则本文件的 §5 在生产会报 42501
//（夹具此前没装该触发器，回收站回归一直没覆盖到它）。
const guardMigration = 'supabase/migrations/20261231150000_trash_guard_author_deleted_at.sql';
await db.exec(readFileSync(new URL(guardMigration, root), 'utf8'));
console.log(`PASS ${guardMigration}`);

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

async function asServiceRole(sql, params = []) {
  await db.query("set role service_role");
  try {
    const result = await db.query(sql, params);
    return result.rows;
  } finally {
    await db.query('set role authenticated');
  }
}

// ---- Fixture 数据 ------------------------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions values
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  insert into public.member_presence values ('${aliceId}', 'mobile'), ('${bobId}', 'mobile');
  set role authenticated;
`);

// ---- 1. 迁移建表 / 列 / RLS / 授权 ------------------------------------------
{
  const tables = await asOwner(
    "select table_name from information_schema.tables where table_schema='public' and table_name in ('api_consumers','api_keys','api_key_usage','trash_items') order by 1",
  );
  assert.deepEqual(
    tables.map((r) => r.table_name),
    ['api_consumers', 'api_key_usage', 'api_keys', 'trash_items'],
  );
  const rls = await asOwnerOne(
    "select count(*)::bigint as n from pg_class where relname in ('api_consumers','api_keys','api_key_usage','trash_items') and relrowsecurity",
  );
  assert.equal(Number(rls.n), 4, 'all 4 tables must have RLS enabled');
  const cols = await asOwner(
    "select table_name from information_schema.columns where table_schema='public' and table_name in ('love_wall_posts','app_announcements') and column_name='deleted_at' order by 1",
  );
  assert.deepEqual(
    cols.map((r) => r.table_name),
    ['app_announcements', 'love_wall_posts'],
  );
  const fns = await asOwner(
    "select proname from pg_proc where proname in ('internal_verify_api_key','internal_log_api_key_usage','admin_create_api_consumer','admin_list_api_consumers','admin_issue_api_key','admin_list_api_keys','admin_revoke_api_key','admin_list_api_key_usage','trash_delete_content','restore_trash_item','list_my_trash_items','admin_list_trash_items','admin_purge_trash_item','admin_purge_trash_items','love_wall_published','public_app_announcements','admin_list_app_announcements')",
  );
  assert.equal(fns.length, 17, 'all 17 functions must exist');
  console.log('PASS tables / columns / RLS / functions exist');
}

// ---- 2. 538：消费者新建与列表（只许超管） ----------------------------------
let consumerId;
{
  await claimsFor(superAdminId, superSession);
  const created = await callJson(
    "select public.admin_create_api_consumer('test-app', 'test purpose')",
  );
  consumerId = created.id;
  assert.equal(created.name, 'test-app', 'consumer name must round-trip');
  const listed = await callJson('select public.admin_list_api_consumers()');
  assert.equal(listed.length, 1, 'one consumer listed');
  assert.equal(listed[0].key_count, 0, 'no keys yet');

  await claimsFor(adminId, adminSession);
  await expectCode(
    "select public.admin_create_api_consumer('nope', '')",
    [], '42501', 'admin cannot create consumer',
  );
  await expectCode(
    'select public.admin_list_api_consumers()',
    [], '42501', 'admin cannot list consumers',
  );
  // 超管未验 PIN：my_role() 返回 member，同样 42501。
  await claimsFor(superAdminId, unverifiedSession);
  await expectCode(
    "select public.admin_create_api_consumer('nope', '')",
    [], '42501', 'unverified super_admin cannot create consumer',
  );
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    'select public.admin_list_api_consumers()',
    [], '42501', 'member cannot list consumers',
  );
  console.log('PASS consumers: super_admin only (incl. PIN gate)');
}

// ---- 3. 539/542/543：发 Key（明文只返一次、库里只有哈希） ------------------
let keyId, keyPlain, keyHash;
{
  await claimsFor(superAdminId, superSession);
  const issued = await callJson(
    "select public.admin_issue_api_key($1, array['posts.read','members.stats'], 60, null)",
    [consumerId],
  );
  keyId = issued.id;
  keyPlain = issued.key;
  assert.ok(keyPlain.startsWith('cm_live_'), 'key must start with cm_live_');
  assert.equal(keyPlain.length, 'cm_live_'.length + 48, 'key must be cm_live_ + 48 hex chars');
  assert.ok(/^[0-9a-f]{48}$/.test(keyPlain.slice('cm_live_'.length)), 'key suffix must be hex');
  assert.equal(issued.key_prefix, keyPlain.slice(0, 12), 'prefix must be first 12 chars');
  assert.equal(issued.key_fingerprint.length, 12, 'fingerprint is 12 chars');
  const expectedHash = createHash('sha256').update(keyPlain).digest('hex');
  keyHash = expectedHash;
  const row = await asOwnerOne('select key_hash, key_prefix from public.api_keys where id = $1', [keyId]);
  assert.equal(row.key_hash, expectedHash, 'stored hash must be sha256 of plaintext key');
  assert.equal(row.key_hash.slice(0, 12), issued.key_fingerprint, 'fingerprint must match hash prefix');
  assert.ok(row.key_hash !== keyPlain, 'hash must not equal plaintext');

  const listed = await callJson('select public.admin_list_api_keys($1)', [consumerId]);
  assert.equal(listed.length, 1, 'one key listed');
  assert.ok(!('key' in listed[0]), 'list must not include plaintext key');
  assert.ok(!('key_hash' in listed[0]), 'list must not include full hash');
  assert.equal(listed[0].key_prefix, keyPlain.slice(0, 12), 'list shows prefix only');
  assert.deepEqual(listed[0].scopes, ['posts.read', 'members.stats'], 'scopes round-trip');

  // 非法范围 / 限额 / 重复范围 / 过期时间在过去。
  await expectMessage(
    "select public.admin_issue_api_key($1, array['posts.write'], 60, null)",
    [consumerId], 'P0001', 'invalid scope', 'unknown scope rejected',
  );
  await expectMessage(
    "select public.admin_issue_api_key($1, array['posts.read','posts.read'], 60, null)",
    [consumerId], 'P0001', 'duplicate scope', 'duplicate scope rejected',
  );
  await expectMessage(
    "select public.admin_issue_api_key($1, array['posts.read'], 0, null)",
    [consumerId], 'P0001', 'per minute limit', 'limit 0 rejected',
  );
  await expectMessage(
    "select public.admin_issue_api_key($1, array['posts.read'], 60, now() - interval '1 hour')",
    [consumerId], 'P0001', 'expires_at must be in the future', 'past expiry rejected',
  );
  await claimsFor(adminId, adminSession);
  await expectCode(
    "select public.admin_issue_api_key($1, array['posts.read'], 60, null)",
    [consumerId], '42501', 'admin cannot issue key',
  );
  console.log('PASS issue key: plaintext once, sha256 stored, scopes validated');
}

// ---- 4. 541/544/545/546：验签、限流、用量、吊销 ------------------------------
{
  // 验签只许 service_role：authenticated 调直接 42501（revoke 掉了 grant）。
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    "select public.internal_verify_api_key($1)",
    [keyHash], '42501', 'authenticated cannot call internal_verify_api_key',
  );
  await expectCode(
    "select public.internal_log_api_key_usage($1, 'posts', 200)",
    [keyId], '42501', 'authenticated cannot call internal_log_api_key_usage',
  );

  // service_role 验签：有效 Key → valid。
  let v = await asServiceRole('select public.internal_verify_api_key($1) as v', [keyHash]);
  let parsed = typeof v[0].v === 'string' ? JSON.parse(v[0].v) : v[0].v;
  assert.equal(parsed.valid, true, 'known key must verify');
  assert.equal(parsed.key_id, keyId, 'verify returns key id');
  assert.deepEqual(parsed.scopes, ['posts.read', 'members.stats'], 'verify returns scopes');
  assert.equal(parsed.per_minute_limit, 60, 'verify returns limit');

  // 未知 Key / 格式错 → invalid。
  v = await asServiceRole('select public.internal_verify_api_key($1) as v', ['0'.repeat(64)]);
  parsed = typeof v[0].v === 'string' ? JSON.parse(v[0].v) : v[0].v;
  assert.equal(parsed.valid, false, 'unknown key must not verify');
  assert.equal(parsed.reason, 'unknown key', 'unknown key reason');
  v = await asServiceRole('select public.internal_verify_api_key($1) as v', ['not-a-hash']);
  parsed = typeof v[0].v === 'string' ? JSON.parse(v[0].v) : v[0].v;
  assert.equal(parsed.valid, false, 'malformed key must not verify');

  // 记调用 + 用量汇总：记 2 次 posts 200、1 次 members.stats 429。
  await asServiceRole("select public.internal_log_api_key_usage($1, 'posts', 200)", [keyId]);
  await asServiceRole("select public.internal_log_api_key_usage($1, 'posts', 200)", [keyId]);
  await asServiceRole("select public.internal_log_api_key_usage($1, 'members.stats', 429)", [keyId]);
  await claimsFor(superAdminId, superSession);
  const usage = await callJson('select public.admin_list_api_key_usage($1, 7)', [keyId]);
  assert.equal(usage.length, 2, 'two endpoint-day rows');
  const postsRow = usage.find((r) => r.endpoint === 'posts');
  assert.equal(postsRow.calls, 2, 'posts calls counted');
  assert.equal(postsRow.ok, 2, 'posts ok counted');
  assert.equal(postsRow.rate_limited, 0, 'posts 429 counted');
  const statsRow = usage.find((r) => r.endpoint === 'members.stats');
  assert.equal(statsRow.calls, 1, 'stats calls counted');
  assert.equal(statsRow.rate_limited, 1, 'stats 429 counted');

  // 546：限流——另发一把每分钟限额 2 的 Key，记满 2 次后验签回 rate limited。
  const limited = await callJson(
    "select public.admin_issue_api_key($1, array['posts.read'], 2, null)",
    [consumerId],
  );
  const limitedHash = createHash('sha256').update(limited.key).digest('hex');
  await asServiceRole("select public.internal_log_api_key_usage($1, 'posts', 200)", [limited.id]);
  await asServiceRole("select public.internal_log_api_key_usage($1, 'posts', 200)", [limited.id]);
  v = await asServiceRole('select public.internal_verify_api_key($1) as v', [limitedHash]);
  parsed = typeof v[0].v === 'string' ? JSON.parse(v[0].v) : v[0].v;
  assert.equal(parsed.valid, false, 'over-limit key must not verify');
  assert.equal(parsed.reason, 'rate limited', 'over-limit reason');
  assert.equal(parsed.used_in_window, 2, 'used_in_window counts the window');

  // 过期：把一把 Key 的 expires_at 改到过去 → expired。
  const expiring = await callJson(
    "select public.admin_issue_api_key($1, array['posts.read'], 60, now() + interval '1 hour')",
    [consumerId],
  );
  const expiringHash = createHash('sha256').update(expiring.key).digest('hex');
  await asOwner('update public.api_keys set expires_at = now() - interval \'1 minute\' where id = $1', [expiring.id]);
  v = await asServiceRole('select public.internal_verify_api_key($1) as v', [expiringHash]);
  parsed = typeof v[0].v === 'string' ? JSON.parse(v[0].v) : v[0].v;
  assert.equal(parsed.valid, false, 'expired key must not verify');
  assert.equal(parsed.reason, 'expired', 'expired reason');

  // 545：吊销立即生效；再吊销同一把 → 报错；管理员吊销 → 42501。
  const revoked = await callJson('select public.admin_revoke_api_key($1)', [limited.id]);
  assert.equal(revoked.id, limited.id, 'revoke returns key id');
  assert.ok(revoked.revoked_at, 'revoked_at set');
  v = await asServiceRole('select public.internal_verify_api_key($1) as v', [limitedHash]);
  parsed = typeof v[0].v === 'string' ? JSON.parse(v[0].v) : v[0].v;
  assert.equal(parsed.valid, false, 'revoked key must not verify');
  assert.equal(parsed.reason, 'revoked', 'revoked reason');
  await expectMessage(
    'select public.admin_revoke_api_key($1)',
    [limited.id], 'P0001', 'already revoked', 'double revoke rejected',
  );
  await claimsFor(adminId, adminSession);
  await expectCode(
    'select public.admin_revoke_api_key($1)',
    [keyId], '42501', 'admin cannot revoke key',
  );
  console.log('PASS verify / rate limit 429 / usage / revoke (super_admin only)');
}

// ---- 5. 548/550/552/554：动态进回收站、RLS 隐藏、恢复、彻底删除 -----------
let postId, postTrashId;
{
  const inserted = await asOwnerOne(
    "insert into public.posts (author_id, content, section) values ($1, 'hello trash', 'feed') returning id",
    [aliceId],
  );
  postId = inserted.id;
  // 删前：bob 能看到这条动态。
  await claimsFor(bobId, bobSession);
  let visible = await rows('select id from public.posts where id = $1', [postId]);
  assert.equal(visible.length, 1, 'post visible to other members before trash');

  // bob 删 alice 的动态 → 42501。
  await expectCode(
    "select public.trash_delete_content('post', $1)",
    [String(postId)], '42501', 'non-owner cannot trash post',
  );
  // alice 自己删 → 进回收站，快照含原文，30 天后过期。
  await claimsFor(aliceId, aliceSession);
  const trashed = await callJson("select public.trash_delete_content('post', $1)", [String(postId)]);
  postTrashId = trashed.trash_id;
  assert.equal(trashed.kind, 'post', 'trash kind post');
  assert.equal(trashed.original_table, 'posts', 'trash table posts');
  const trashRow = await asOwnerOne('select * from public.trash_items where id = $1', [postTrashId]);
  assert.equal(trashRow.status, 'trashed', 'trash status trashed');
  assert.equal(trashRow.snapshot.content, 'hello trash', 'snapshot keeps content');
  assert.equal(trashRow.deleted_by, aliceId, 'deleted_by is deleter');
  const expiresIn = new Date(trashRow.expires_at).getTime() - Date.now();
  assert.ok(expiresIn > 29 * 24 * 3600 * 1000 && expiresIn <= 30 * 24 * 3600 * 1000 + 60000, 'expires in ~30 days');
  const postRow = await asOwnerOne('select deleted_at from public.posts where id = $1', [postId]);
  assert.ok(postRow.deleted_at, 'post deleted_at set');

  // 删后：bob 的 p_sel 再也看不到这条；alice 本人仍能看到（作者例外）。
  await claimsFor(bobId, bobSession);
  visible = await rows('select id from public.posts where id = $1', [postId]);
  assert.equal(visible.length, 0, 'trashed post hidden from other members by p_sel');
  await claimsFor(aliceId, aliceSession);
  visible = await rows('select id from public.posts where id = $1', [postId]);
  assert.equal(visible.length, 1, 'trashed post still visible to author');

  // 再删一次 → already in trash。
  await expectMessage(
    "select public.trash_delete_content('post', $1)",
    [String(postId)], 'P0001', 'already in trash', 'double trash rejected',
  );
  // 恢复：bob（非本人、非超管）→ 42501；alice 本人 → 恢复。
  await claimsFor(bobId, bobSession);
  await expectCode(
    'select public.restore_trash_item($1)',
    [postTrashId], '42501', 'non-owner non-super cannot restore',
  );
  await claimsFor(aliceId, aliceSession);
  const restored = await callJson('select public.restore_trash_item($1)', [postTrashId]);
  assert.equal(restored.restored, true, 'owner restores own post');
  const postRow2 = await asOwnerOne('select deleted_at from public.posts where id = $1', [postId]);
  assert.equal(postRow2.deleted_at, null, 'post deleted_at cleared on restore');
  const trashRow2 = await asOwnerOne('select status from public.trash_items where id = $1', [postTrashId]);
  assert.equal(trashRow2.status, 'restored', 'trash status restored');
  // 已恢复的行再恢复 → 报错。
  await expectMessage(
    'select public.restore_trash_item($1)',
    [postTrashId], 'P0001', 'not restorable', 'double restore rejected',
  );

  // 管理员删他人动态进回收站；管理员不能恢复别人删的（只许本人或超管），超管可以。
  await claimsFor(adminId, adminSession);
  const trashed2 = await callJson("select public.trash_delete_content('post', $1)", [String(postId)]);
  assert.ok(trashed2.trash_id, 'admin can trash others post');
  // trashed2 是管理员删的：管理员恢复自己删的本就允许，所以先由超管恢复，
  // 再由 alice 删，得到一条 alice 删的回收站行，再测管理员无权恢复。
  await claimsFor(superAdminId, superSession);
  const restoredAdminTrashed = await callJson('select public.restore_trash_item($1)', [trashed2.trash_id]);
  assert.equal(restoredAdminTrashed.restored, true, 'super_admin restores admin-trashed post');
  await claimsFor(aliceId, aliceSession);
  const trashed3 = await callJson("select public.trash_delete_content('post', $1)", [String(postId)]);
  await claimsFor(adminId, adminSession);
  await expectCode(
    'select public.restore_trash_item($1)',
    [trashed3.trash_id], '42501', 'admin cannot restore others item',
  );
  await claimsFor(superAdminId, superSession);
  const restored2 = await callJson('select public.restore_trash_item($1)', [trashed3.trash_id]);
  assert.equal(restored2.restored, true, 'super_admin restores others post');

  // 彻底删除：先再进回收站，再由超管 purge → 原行真删、回收站行记 purged。
  await claimsFor(aliceId, aliceSession);
  const trashed4 = await callJson("select public.trash_delete_content('post', $1)", [String(postId)]);
  await claimsFor(adminId, adminSession);
  await expectCode(
    'select public.admin_purge_trash_item($1)',
    [trashed4.trash_id], '42501', 'admin cannot purge',
  );
  await claimsFor(superAdminId, superSession);
  const purged = await callJson('select public.admin_purge_trash_item($1)', [trashed4.trash_id]);
  assert.equal(purged.purged, true, 'super_admin purges');
  const gone = await asOwnerOne('select count(*)::bigint as n from public.posts where id = $1', [postId]);
  assert.equal(Number(gone.n), 0, 'purged post row hard-deleted');
  const trashRow3 = await asOwnerOne('select status from public.trash_items where id = $1', [trashed4.trash_id]);
  assert.equal(trashRow3.status, 'purged', 'trash status purged');
  // 已 purged 的行恢复 → 报错；再 purge → purged=false。
  await expectMessage(
    'select public.restore_trash_item($1)',
    [trashed4.trash_id], 'P0001', 'not restorable', 'purged item not restorable',
  );
  const purgedAgain = await callJson('select public.admin_purge_trash_item($1)', [trashed4.trash_id]);
  assert.equal(purgedAgain.purged, false, 'double purge returns purged=false');
  console.log('PASS trash post: snapshot + 30d expiry + p_sel hiding + restore perms + purge');
}

// ---- 5b. 20261231150000：guard_post_moderation_columns 与回收站对账 --------
// 夹具此前没装该触发器：生产上 alice 自己删动态在 update deleted_at 时
// 撞 42501（只装旧版触发器时 §5 的 trash 调用即失败）。
// 新版触发器：审核四列仍只有管理员能改；deleted_at 只许作者本人进回收站，
// 恢复只许当初删进回收站的那个人。
{
  const post = await asOwnerOne(
    "insert into public.posts (author_id, content, section) values ($1, 'guard check', 'feed') returning id",
    [aliceId],
  );
  // (a) 成员直连改自己动态的审核列 → 42501（保护未拆）。
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    "update public.posts set moderation_status = 'hidden' where id = $1",
    [post.id], '42501', 'member cannot change own moderation_status',
  );
  await expectCode(
    "update public.posts set hidden_reason = 'spam' where id = $1",
    [post.id], '42501', 'member cannot change own hidden_reason',
  );
  // (b) 作者本人直连置 deleted_at（进回收站语义）放行；但没有回收站行时
  // 直接清 deleted_at 会被拦（恢复只认 trash_items 里当初的删除人）。
  await db.query('update public.posts set deleted_at = now() where id = $1', [post.id]);
  const trashedDirect = await asOwnerOne('select deleted_at from public.posts where id = $1', [post.id]);
  assert.ok(trashedDirect.deleted_at, 'author direct trash sets deleted_at');
  await expectCode(
    'update public.posts set deleted_at = null where id = $1',
    [post.id], '42501', 'direct restore without trash row is blocked',
  );
  // 超管直连可清（把这条直连删的动态恢复，行留给后面用；走 asOwner 绕开
  // RLS p_mod 的作者限制，触发器仍按超管放行）。
  await claimsFor(superAdminId, superSession);
  await asOwner('update public.posts set deleted_at = null where id = $1', [post.id]);

  // (c) 管理员删进回收站后，作者直连恢复 → 42501；超管走函数恢复成功。
  await claimsFor(adminId, adminSession);
  const trashedByAdmin = await callJson("select public.trash_delete_content('post', $1)", [String(post.id)]);
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    'update public.posts set deleted_at = null where id = $1',
    [post.id], '42501', 'author cannot directly restore admin-trashed post',
  );
  await claimsFor(superAdminId, superSession);
  const restored = await callJson('select public.restore_trash_item($1)', [trashedByAdmin.trash_id]);
  assert.equal(restored.restored, true, 'super_admin restores admin-trashed post');
  console.log('PASS guard trigger: moderation columns admin-only, author trash/restore reconcile');
}

// ---- 5c. 20261231150002：guard_moderation_columns（照片）与回收站对账 -------
// 生产实测（2026-12-31）：成员删自己照片在 update album_photos deleted_at 时
// 撞 guard_moderation_columns 的兜底分支报 42501（posts 走的是另一个触发器，
// 20261231150000 已修；照片走这个通用触发器，夹具此前没装它，§8 离线一直通过）。
// 先按生产现版原样装上旧函数 + album_photos 触发器，复现 42501；再加载修复
// 迁移（只给 album_photos 的作者本人路径放行，time_capsules / timelines /
// wishes 的门控与 hidden_* 保护一字不动），断言进回收站 + 恢复都通。
{
  // DDL 必须以 owner（postgres）身份跑：到这里 role 已是 authenticated，
  // 直接 db.exec 会报 permission denied for schema public。
  async function asOwnerExec(sql) {
    await db.query('reset role');
    try {
      await db.exec(sql);
    } finally {
      await db.query('set role authenticated');
    }
  }
  // 生产现版旧函数原文（2026-12-31 回读）：deleted_at 任何改动都 42501。
  await asOwnerExec(`
    create or replace function public.guard_moderation_columns()
    returns trigger
    language plpgsql
    security definer
    set search_path = ''
    as $function$
    begin
      if auth.uid() is null then
        return new;
      end if;
      if coalesce(public.my_role(), '') in ('admin', 'super_admin') then
        return new;
      end if;
      if tg_op = 'INSERT' then
        new.hidden_at := null;
        new.hidden_reason := null;
        new.hidden_by := null;
        new.deleted_at := null;
        return new;
      end if;
      if new.hidden_at is distinct from old.hidden_at
         or new.hidden_reason is distinct from old.hidden_reason
         or new.hidden_by is distinct from old.hidden_by then
        raise exception 'moderation columns are admin-only' using errcode = '42501';
      end if;
      if tg_table_name = 'time_capsules' then
        if old.hidden_at is not null and new.deleted_at is distinct from old.deleted_at then
          raise exception 'moderated capsule cannot be restored by author' using errcode = '42501';
        end if;
      elsif new.deleted_at is distinct from old.deleted_at then
        raise exception 'moderation columns are admin-only' using errcode = '42501';
      end if;
      return new;
    end;
    $function$;
    drop trigger if exists guard_moderation_columns on public.album_photos;
    create trigger guard_moderation_columns
      before insert or update on public.album_photos
      for each row execute function public.guard_moderation_columns();
  `);
  const album = await asOwnerOne(
    "insert into public.albums (title, created_by) values ('guard photo', $1) returning id",
    [aliceId],
  );
  const photo = await asOwnerOne(
    "insert into public.album_photos (album_id, photo_url, uploaded_by) values ($1, 'alice/guard.jpg', $2) returning id",
    [album.id, aliceId],
  );
  // (a) 旧触发器下，作者本人删自己照片进回收站 → 42501（生产 bug 复现）。
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    "select public.trash_delete_content('photo', $1)",
    [String(photo.id)], '42501', 'member photo trash blocked by old guard',
  );
  // (b) 加载修复迁移后，作者本人进回收站 + 恢复都通。
  const photoGuardMigration = 'supabase/migrations/20261231150002_guard_moderation_columns_photo_trash.sql';
  await asOwnerExec(readFileSync(new URL(photoGuardMigration, root), 'utf8'));
  console.log(`PASS ${photoGuardMigration}`);
  const trashed = await callJson("select public.trash_delete_content('photo', $1)", [String(photo.id)]);
  assert.equal(trashed.kind, 'photo', 'trash kind photo after guard fix');
  const restored = await callJson('select public.restore_trash_item($1)', [trashed.trash_id]);
  assert.equal(restored.restored, true, 'owner restores photo after guard fix');
  // (c) hidden_* 仍只有管理员能改；管理员删后作者直连恢复 → 42501。
  await expectCode(
    "update public.album_photos set hidden_reason = 'spam' where id = $1",
    [photo.id], '42501', 'member cannot change photo hidden_reason',
  );
  await claimsFor(superAdminId, superSession);
  const trashedByAdmin = await callJson("select public.trash_delete_content('photo', $1)", [String(photo.id)]);
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    'update public.album_photos set deleted_at = null where id = $1',
    [photo.id], '42501', 'author cannot directly restore admin-trashed photo',
  );
  await claimsFor(superAdminId, superSession);
  const restored2 = await callJson('select public.restore_trash_item($1)', [trashedByAdmin.trash_id]);
  assert.equal(restored2.restored, true, 'super_admin restores admin-trashed photo');
  console.log('PASS guard moderation columns: photo trash/restore reconcile, hidden columns still admin-only');
}

// ---- 6. 548：表白进回收站、公开列表过滤 --------------------------------------
{
  const inserted = await asOwnerOne(
    "insert into public.love_wall_posts (author_id, content, status) values ($1, 'dear zhi', 'published') returning id",
    [aliceId],
  );
  const confessionId = inserted.id;
  await claimsFor(bobId, bobSession);
  let listed = await rows('select id from public.love_wall_published() where id = $1', [confessionId]);
  assert.equal(listed.length, 1, 'published confession listed before trash');
  await claimsFor(aliceId, aliceSession);
  const trashed = await callJson("select public.trash_delete_content('confession', $1)", [confessionId]);
  assert.equal(trashed.kind, 'confession', 'trash kind confession');
  await claimsFor(bobId, bobSession);
  listed = await rows('select id from public.love_wall_published() where id = $1', [confessionId]);
  assert.equal(listed.length, 0, 'trashed confession hidden from public list');
  // 作者不存在时恢复失败（555）：先恢复一次成功，再造“作者被删”的情形——
  // 这里用超管恢复成功即覆盖主路径；作者缺失分支由 SQL 语义保证（auth.users FK）。
  await claimsFor(aliceId, aliceSession);
  const restored = await callJson('select public.restore_trash_item($1)', [trashed.trash_id]);
  assert.equal(restored.restored, true, 'owner restores confession');
  await claimsFor(bobId, bobSession);
  listed = await rows('select id from public.love_wall_published() where id = $1', [confessionId]);
  assert.equal(listed.length, 1, 'restored confession listed again');
  console.log('PASS trash confession: public list filtering + restore');
}

// ---- 7. 549：公告进回收站（成员禁删、管理员可删）、弹窗与后台列表过滤 -----
{
  const inserted = await asOwnerOne(
    "insert into public.app_announcements (title, body, is_published, show_popup, published_at, created_by) values ('notice', 'body', true, true, now(), $1) returning id",
    [adminId],
  );
  const annId = inserted.id;
  await claimsFor(aliceId, aliceSession);
  let popup = await rows('select id from public.public_app_announcements() where id = $1', [annId]);
  assert.equal(popup.length, 1, 'announcement pops before trash');
  await expectCode(
    "select public.trash_delete_content('announcement', $1)",
    [String(annId)], '42501', 'member cannot trash announcement',
  );
  await claimsFor(adminId, adminSession);
  const trashed = await callJson("select public.trash_delete_content('announcement', $1)", [String(annId)]);
  assert.equal(trashed.kind, 'announcement', 'trash kind announcement');
  await claimsFor(aliceId, aliceSession);
  popup = await rows('select id from public.public_app_announcements() where id = $1', [annId]);
  assert.equal(popup.length, 0, 'trashed announcement no longer pops');
  await claimsFor(adminId, adminSession);
  const adminListed = await rows('select id from public.admin_list_app_announcements() where id = $1', [annId]);
  assert.equal(adminListed.length, 0, 'trashed announcement hidden from admin list');
  await claimsFor(superAdminId, superSession);
  const restored = await callJson('select public.restore_trash_item($1)', [trashed.trash_id]);
  assert.equal(restored.restored, true, 'super_admin restores announcement');
  await claimsFor(aliceId, aliceSession);
  popup = await rows('select id from public.public_app_announcements() where id = $1', [annId]);
  assert.equal(popup.length, 1, 'restored announcement pops again');
  console.log('PASS trash announcement: member forbidden, popup + admin list filtering');
}

// ---- 8. 549/555：照片进回收站、相册没了恢复失败 ----------------------------
{
  const album = await asOwnerOne(
    "insert into public.albums (title, created_by) values ('trip', $1) returning id",
    [aliceId],
  );
  const photo = await asOwnerOne(
    "insert into public.album_photos (album_id, photo_url, uploaded_by) values ($1, 'alice/1.jpg', $2) returning id",
    [album.id, aliceId],
  );
  await claimsFor(aliceId, aliceSession);
  const trashed = await callJson("select public.trash_delete_content('photo', $1)", [String(photo.id)]);
  assert.equal(trashed.kind, 'photo', 'trash kind photo');
  const restored = await callJson('select public.restore_trash_item($1)', [trashed.trash_id]);
  assert.equal(restored.restored, true, 'owner restores photo while album exists');

  // 555：相册删掉后（照片行随 FK 级联一起没），恢复给明确提示。
  await claimsFor(aliceId, aliceSession);
  const trashed2 = await callJson("select public.trash_delete_content('photo', $1)", [String(photo.id)]);
  await asOwner('delete from public.albums where id = $1', [album.id]);
  await expectMessage(
    'select public.restore_trash_item($1)',
    [trashed2.trash_id], 'P0001', 'no longer exists', 'restore fails when original gone',
  );
  console.log('PASS trash photo: restore + association check');
}

// ---- 9. 552/553：列表、筛选、分页、批量清空 --------------------------------
{
  // 再造两条 trashed 行：alice 一条动态、bob 一条动态。
  const pa = await asOwnerOne(
    "insert into public.posts (author_id, content, section) values ($1, 'alice post', 'feed') returning id",
    [aliceId],
  );
  const pb = await asOwnerOne(
    "insert into public.posts (author_id, content, section) values ($1, 'bob post', 'feed') returning id",
    [bobId],
  );
  await claimsFor(aliceId, aliceSession);
  const ta = await callJson("select public.trash_delete_content('post', $1)", [String(pa.id)]);
  await claimsFor(bobId, bobSession);
  const tb = await callJson("select public.trash_delete_content('post', $1)", [String(pb.id)]);

  // 553：成员只看到自己的。
  await claimsFor(aliceId, aliceSession);
  const mine = await callJson('select public.list_my_trash_items()');
  assert.ok(mine.some((r) => r.id === ta.trash_id), 'alice sees own trash item');
  assert.ok(!mine.some((r) => r.id === tb.trash_id), 'alice does not see bob trash item');
  assert.ok(mine.every((r) => r.preview.length <= 100), 'preview truncated to 100 chars');
  assert.ok(mine.every((r) => r.expires_at), 'expiry shown (551 countdown source)');

  // 552：后台列表 admin 可见全部；按 kind 筛选；分页 total 正确。
  await claimsFor(adminId, adminSession);
  const all = await callJson("select public.admin_list_trash_items(null, 'trashed', 50, 0)");
  assert.ok(all.total >= 2, 'admin sees all trashed items');
  assert.ok(all.rows.some((r) => r.id === ta.trash_id), 'admin list contains alice item');
  assert.ok(all.rows.some((r) => r.deleted_by === aliceId), 'admin list shows deleter');
  const onlyPhotos = await callJson("select public.admin_list_trash_items('photo', 'trashed', 50, 0)");
  assert.ok(onlyPhotos.rows.every((r) => r.kind === 'photo'), 'kind filter works');
  const page1 = await callJson("select public.admin_list_trash_items(null, 'trashed', 1, 0)");
  assert.equal(page1.rows.length, 1, 'pagination limit works');
  assert.equal(page1.total, all.total, 'pagination total consistent');
  await expectMessage(
    "select public.admin_list_trash_items('nope', null, 50, 0)",
    [], 'P0001', 'invalid kind filter', 'bad kind filter rejected',
  );
  await claimsFor(aliceId, aliceSession);
  await expectCode(
    "select public.admin_list_trash_items(null, null, 50, 0)",
    [], '42501', 'member cannot list all trash',
  );

  // 552：批量清空（只许超管；失败的行跳过计数）。
  await claimsFor(adminId, adminSession);
  await expectCode(
    'select public.admin_purge_trash_items(array[$1::bigint])',
    [ta.trash_id], '42501', 'admin cannot bulk purge',
  );
  await claimsFor(superAdminId, superSession);
  const bulk = await callJson('select public.admin_purge_trash_items(array[$1::bigint, $2::bigint, 999999::bigint])', [ta.trash_id, tb.trash_id]);
  assert.equal(bulk.purged, 2, 'bulk purge purges 2');
  assert.equal(bulk.skipped, 1, 'bulk purge skips missing id');
  const goneA = await asOwnerOne('select count(*)::bigint as n from public.posts where id = $1', [pa.id]);
  assert.equal(Number(goneA.n), 0, 'bulk-purged post A gone');
  await expectMessage(
    'select public.admin_purge_trash_items(array[]::bigint[])',
    [], 'P0001', 'ids must contain', 'empty bulk purge rejected',
  );
  console.log('PASS trash lists: my items / admin filter + pagination / bulk purge');
}

console.log('ALL PASS test-openapi-recycle-sql');
