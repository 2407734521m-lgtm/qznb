import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

// 工单 #55 第 12 批（511~519）成员信用分 / 信任等级后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、posts、reports、comments、greetings、
// love_wall_posts、song_posts、admin_private.member_moderation_actions、
// notifications、admin_audit_logs，以及 is_member、my_role（生产原样）。
// 全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 本批是 discourse/discourse（GPL-2.0）的直接移植，测试断言的值全部取自上游：
//   * 信任等级 0~4：lib/trust_level.rb 的 TrustLevel.levels——
//     Enum.new(:newuser, :basic, :member, :regular, :leader, start: 0)；
//     TrustLevel.calculate 先取 manual_locked_trust_level，再取 max。
//     本批 internal_credit_level 即此 calculate 的移植：manual_level 非空
//     时直接取它；4 级（领袖）只走手动锁定，不自动晋升。
//   * 新人沙盒：上游新用户默认信任等级 0，不能发图/发链接。本批移植：
//     入站未满 7 天为等级 0，触发器拦下带图/带链接的动态；管理员豁免。
//   * 自动禁言：lib/user_silencer.rb 的 UserSilencer.silence——silenced_till
//     默认 1000 年后（无限期，直到手动解除）；unsilence 清掉。本批移植：
//     限制走 interaction_suspend（expires_at NULL），恢复时只解除
//     credit_auto=true 的自动限制。
//   * 自动禁言触发：app/services/spam_rule/auto_silence.rb——只对低于
//     信任等级 1 的用户生效。本批移植：分数跌破限制阈值（<60）自动限制，
//     恢复阈值（>=70）高于限制阈值，防横跳（对应 TL3 的 LOW_WATER_MARK
//     = 0.9 回落容差思想）。
//   * TL3 晋升：app/models/trust_level3_requirements.rb——近 6 个月无
//     处罚（FORGIVENESS_PERIOD = 6 个月）才可到 3 级。本批移植：分数 >=90
//     且近 6 个月无“举报成立/禁言”事件才到 3 级，否则最高 2 级。
//   * 申诉通道：本站现有 member_create_appeal('discipline') +
//     admin_decide_appeal 已支持纪律申诉（通过即撤销全部生效中的非警告
//     处理），本批不另建表；测试只断言自动限制产生后、申诉前置条件
//     （生效中的非警告纪律处理存在）成立。
//
// 关键口径（均已用生产 pg_get_functiondef / pg_policies / information_schema 实查）：
//   * 举报由前端直接 insert reports（走 RLS rp_ins）；处理由管理后台直接
//     update status 为 'done' / 'rejected'（走 RLS rp_upd，仅 admin /
//     super_admin）。本批不改这两处，513 扣分挂 AFTER UPDATE 触发器
//     （pending → done 即“举报成立”）。
//   * 纪律处理走 RPC admin_apply_member_moderation（仅 super_admin，
//     action_type 限 warning / community_mute / chat_mute /
//     interaction_suspend）；513 禁言扣分挂 member_moderation_actions 的
//     AFTER INSERT 触发器，warning 不扣，credit_auto 行不重复扣。
//   * my_role()：admin / super_admin 未完成二级 PIN 验证的会话返回 'member'。
//   * member_moderation_actions.id 默认 gen_random_uuid()，actor_id NOT NULL，
//     revoked_by / revoked_at 可空；admin_audit_logs.actor 可空。
//   * 分数与阈值是本站适配（Discourse 本身没有数字信用分）：初始分 100，
//     举报成立 -10，禁言 -15，每日回分 +2（须连续 7 天无违规），限制 <60，
//     恢复 >=70，新人沙盒 7 天，举报权重按等级 1/2/3/5/8。
const root = new URL('../', import.meta.url);
const db = new PGlite({ extensions: { pgcrypto } });

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '33333333-3333-4333-8333-333333333333';
const aliceId = '44444444-4444-4444-8444-444444444444';
const bobId = '55555555-5555-4555-8555-555555555555';
const carolId = '66666666-6666-4666-8666-666666666666';
const daveId = '77777777-7777-4777-8777-777777777777';
const superSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const adminSession = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const aliceSession = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const bobSession = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const carolSession = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const daveSession = '11111111-2222-4333-8444-555555555555';
// 超管未验 PIN 时用的会话（不在已验证表里）。
const unverifiedSession = '99999999-9999-4999-8999-999999999999';
const ghostId = '00000000-0000-4000-8000-000000000000';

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
    ('${superAdminId}'), ('${adminId}'), ('${aliceId}'),
    ('${bobId}'), ('${carolId}'), ('${daveId}');
  insert into auth.sessions values
    ('${superSession}', '${superAdminId}'),
    ('${adminSession}', '${adminId}'),
    ('${aliceSession}', '${aliceId}'),
    ('${bobSession}', '${bobId}'),
    ('${carolSession}', '${carolId}'),
    ('${daveSession}', '${daveId}'),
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
    ('${bobId}', 'bob-test', 'Bob', 'member', true, '2025-01-01'),
    ('${carolId}', 'carol-test', 'Carol', 'member', true, '2025-01-01'),
    ('${daveId}', 'dave-test', 'Dave', 'member', true, now());

  -- 生产原样（my_role 含二级 PIN 门；is_member 读 profiles.joined）。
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

  create function public.is_member()
  returns boolean language sql stable security definer set search_path to 'public' as $function$
    select coalesce((select joined from profiles where id = auth.uid()), false)
  $function$;

  create table public.posts(
    id bigint generated always as identity primary key,
    author_id uuid not null references public.profiles(id) on delete cascade,
    content text not null,
    image_url text,
    created_at timestamptz not null default now(),
    deleted_at timestamptz,
    section text not null default 'feed',
    moderation_status text not null default 'visible'
  );
  alter table public.posts enable row level security;
  create policy p_ins on public.posts for insert to authenticated
    with check (public.is_member() and author_id = auth.uid());
  create policy p_sel on public.posts for select to authenticated using (true);
  grant select, insert, update, delete on public.posts to authenticated;
  grant select on public.profiles to authenticated;

  create table public.reports(
    id bigint generated always as identity primary key,
    reporter_id uuid not null,
    target_type text not null,
    target_id text not null,
    reason text not null,
    status text not null default 'pending',
    handled_by uuid,
    handle_note text,
    handled_at timestamptz,
    created_at timestamptz not null default now()
  );
  alter table public.reports enable row level security;
  create policy rp_ins on public.reports for insert to authenticated
    with check (auth.uid() = reporter_id);
  create policy rp_sel on public.reports for select to authenticated
    using ((auth.uid() = reporter_id) or (public.my_role() = any (array['admin'::text, 'super_admin'::text])));
  create policy rp_upd on public.reports for update to authenticated
    using (public.my_role() = any (array['admin'::text, 'super_admin'::text]))
    with check (public.my_role() = any (array['admin'::text, 'super_admin'::text]));
  grant select, insert, update on public.reports to authenticated;

  create table public.comments(
    id bigint generated always as identity primary key,
    author_id uuid not null references public.profiles(id) on delete cascade,
    content text not null default ''
  );
  create table public.greetings(
    id bigint generated always as identity primary key,
    author_id uuid not null references public.profiles(id) on delete cascade,
    content text not null default ''
  );
  create table public.love_wall_posts(
    id uuid primary key default gen_random_uuid(),
    author_id uuid not null references public.profiles(id) on delete cascade
  );
  create table public.song_posts(
    id uuid primary key default gen_random_uuid(),
    author_id uuid not null references public.profiles(id) on delete cascade
  );

  create table admin_private.member_moderation_actions(
    id uuid primary key default gen_random_uuid(),
    target_user_id uuid not null,
    actor_id uuid not null,
    action_type text not null,
    reason text not null,
    created_at timestamptz not null default now(),
    expires_at timestamptz,
    revoked_at timestamptz,
    revoked_by uuid,
    revocation_reason text
  );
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
`);

const migration = 'supabase/migrations/20261220170000_wo55_big12_credit.sql';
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

async function creditOf(profileId) {
  return asOwnerOne('select score, level, manual_level, last_violation_at, history from public.member_credit where profile_id = $1', [profileId]);
}

async function eventsOf(profileId) {
  return asOwner('select event_type, points, ref_type, ref_id from public.credit_events where profile_id = $1 order by id', [profileId]);
}

// ---- Fixture 数据 ------------------------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions values
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  insert into public.posts (author_id, content) values
    ('${bobId}', 'bob 的动态'),
    ('${aliceId}', 'alice 的动态');
  set role authenticated;
`);

// ---- 1. 迁移建表 / 配置种子 / 触发器 / 权限 --------------------------------
{
  const tables = await asOwner(
    "select table_name from information_schema.tables where table_schema='public' and table_name in ('member_credit','credit_events','credit_settings') order by 1",
  );
  assert.deepEqual(tables.map((r) => r.table_name), ['credit_events', 'credit_settings', 'member_credit']);
  const settings = await asOwner('select key, value from public.credit_settings order by key');
  const map = Object.fromEntries(settings.map((r) => [r.key, r.value]));
  assert.equal(map.initial_score, 100);
  assert.equal(map.report_upheld_points, -10);
  assert.equal(map.mute_points, -15);
  assert.equal(map.daily_recovery_points, 2);
  assert.equal(map.daily_recovery_clean_days, 7);
  assert.equal(map.restrict_threshold, 60);
  assert.equal(map.restore_threshold, 70);
  assert.equal(map.new_user_days, 7);
  assert.equal(map.report_weight_3, 5);
  const cols = await asOwner(
    "select column_name from information_schema.columns where table_schema='public' and table_name='reports' and column_name='weight'",
  );
  assert.equal(cols.length, 1);
  const autoCol = await asOwner(
    "select column_name from information_schema.columns where table_schema='admin_private' and table_name='member_moderation_actions' and column_name='credit_auto'",
  );
  assert.equal(autoCol.length, 1);
  const trigs = await asOwner(
    "select trigger_name from information_schema.triggers where event_object_table in ('reports','posts') and trigger_name like 'credit_%' order by 1",
  );
  assert.deepEqual(trigs.map((r) => r.trigger_name), ['credit_posts_sandbox', 'credit_reports_upheld', 'credit_reports_weight']);
  const muteTrigs = await asOwner(
    "select trigger_name from information_schema.triggers where event_object_schema='admin_private' and trigger_name='credit_moderation_mute'",
  );
  assert.equal(muteTrigs.length, 1);
  // 内部函数不对 authenticated 开放；每日回分不对 authenticated 开放。
  await claimsFor(aliceId, aliceSession);
  assert.equal(
    (await call("select has_function_privilege('authenticated', 'public.internal_apply_credit_event(uuid, text, integer, text, text, text)', 'execute') as v")).v,
    false,
  );
  assert.equal(
    (await call("select has_function_privilege('authenticated', 'public.credit_daily_recovery()', 'execute') as v")).v,
    false,
  );
  assert.equal(
    (await call("select has_function_privilege('service_role', 'public.credit_daily_recovery()', 'execute') as v")).v,
    true,
  );
  console.log('PASS migration creates tables, settings, triggers, internal functions locked');
}

// ---- 2. 初始分与等级：老成员 100 分 3 级；新成员 100 分但 0 级（新人沙盒） ----
{
  await claimsFor(aliceId, aliceSession);
  const alice = await callJson('select public.get_my_credit()');
  assert.equal(alice.score, 100);
  assert.equal(alice.level, 3);
  assert.equal(alice.level_name, '活跃');
  assert.equal(alice.allows.post_image, true);
  assert.equal(alice.allows.post_link, true);
  assert.equal(alice.report_weight, 5);

  await claimsFor(daveId, daveSession);
  const dave = await callJson('select public.get_my_credit()');
  assert.equal(dave.score, 100);
  assert.equal(dave.level, 0);
  assert.equal(dave.level_name, '新手');
  assert.equal(dave.allows.post_image, false);
  assert.equal(dave.allows.post_link, false);
  assert.equal(dave.report_weight, 1);
  console.log('PASS initial score 100, old member level 3, new member sandboxed level 0');
}

// ---- 3. 新人沙盒：带图/带链接拦下，纯文字放行；老成员与管理员豁免 --------
{
  await claimsFor(daveId, daveSession);
  await expectMessage(
    "insert into public.posts (author_id, content, image_url) values ($1, '带图', 'https://x/y.jpg')",
    [daveId], '42501', '不能发图', 'new member cannot post image',
  );
  await expectMessage(
    "insert into public.posts (author_id, content) values ($1, '看看 https://example.com')",
    [daveId], '42501', '不能发链接', 'new member cannot post link',
  );
  await call("insert into public.posts (author_id, content) values ($1, '纯文字')", [daveId]);

  await claimsFor(aliceId, aliceSession);
  await call("insert into public.posts (author_id, content, image_url) values ($1, '带图', 'https://x/y.jpg')", [aliceId]);

  await claimsFor(superAdminId, superSession);
  await call("insert into public.posts (author_id, content, image_url) values ($1, '超管带图', 'https://x/y.jpg')", [superAdminId]);
  console.log('PASS sandbox blocks image/link for new members, staff exempt');
}

// ---- 4. 举报权重：3 级举报人权重 5，0 级举报人权重 1 -------------------------
let aliceReportId;
let daveReportId;
{
  await claimsFor(aliceId, aliceSession);
  const r1 = await call(
    "insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'post', '1', '违规') returning id",
    [aliceId],
  );
  aliceReportId = r1.id;
  await claimsFor(daveId, daveSession);
  const r2 = await call(
    "insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'post', '1', '违规') returning id",
    [daveId],
  );
  daveReportId = r2.id;
  const weights = await asOwner('select id, weight from public.reports where id in ($1, $2) order by id', [aliceReportId, daveReportId]);
  assert.equal(weights[0].weight, 5);
  assert.equal(weights[1].weight, 1);
  console.log('PASS report weight by reporter level (5 vs 1)');
}

// ---- 5. 举报成立扣分：pending → done 扣 10 分；重复处理不重复扣 ------------
{
  await claimsFor(adminId, adminSession);
  await call("update public.reports set status='done', handled_at=now() where id=$1", [aliceReportId]);
  const bob = await creditOf(bobId);
  assert.equal(bob.score, 90);
  // 90 分但近 6 个月有违规事件 → 最高 2 级（TL3 宽恕期移植）。
  assert.equal(bob.level, 2);
  const evs = await eventsOf(bobId);
  assert.deepEqual(evs.map((e) => [e.event_type, e.points, e.ref_type, e.ref_id]), [['report_upheld', -10, 'report', String(aliceReportId)]]);
  assert.equal(bob.history.length, 1);
  assert.equal(bob.history[0].event_type, 'report_upheld');

  // 同一条举报再 update 一次（done → done）不触发扣分。
  await call("update public.reports set handle_note='复核' where id=$1", [aliceReportId]);
  assert.equal((await creditOf(bobId)).score, 90);
  assert.equal((await eventsOf(bobId)).length, 1);
  console.log('PASS report upheld deducts 10 once, level capped at 2 within 6 months');
}

// ---- 6. 举报驳回不扣分 -------------------------------------------------------
{
  await claimsFor(adminId, adminSession);
  await call("update public.reports set status='rejected', handled_at=now() where id=$1", [daveReportId]);
  assert.equal((await creditOf(bobId)).score, 90);
  assert.equal((await eventsOf(bobId)).length, 1);
  console.log('PASS rejected report deducts nothing');
}

// ---- 7. 举报成员本人：target_type=member 直接扣被举报人 --------------------
{
  await claimsFor(aliceId, aliceSession);
  const r = await call(
    "insert into public.reports (reporter_id, target_type, target_id, reason) values ($1, 'member', $2, '违规') returning id",
    [aliceId, carolId],
  );
  await claimsFor(adminId, adminSession);
  await call("update public.reports set status='done', handled_at=now() where id=$1", [r.id]);
  assert.equal((await creditOf(carolId)).score, 90);
  console.log('PASS member-target report deducts the reported member');
}

// ---- 8. 禁言扣分：community_mute 扣 15；warning 不扣；自动限制行不重复扣 --
{
  await claimsFor(adminId, adminSession);
  // 管理后台调 admin_apply_member_moderation（SECURITY DEFINER）才写此表，
  // 测试里用 owner 身份直接插等价行（authenticated 无权直写 admin_private）。
  await asOwner(`
    insert into admin_private.member_moderation_actions
      (target_user_id, actor_id, action_type, reason)
    values ('${bobId}', '${adminId}', 'community_mute', '社区禁言测试原因');
  `);
  assert.equal((await creditOf(bobId)).score, 75);
  assert.equal((await creditOf(bobId)).level, 1);
  await asOwner(`
    insert into admin_private.member_moderation_actions
      (target_user_id, actor_id, action_type, reason)
    values ('${carolId}', '${adminId}', 'warning', '警告测试原因');
  `);
  assert.equal((await creditOf(carolId)).score, 90);
  await asOwner(`
    insert into admin_private.member_moderation_actions
      (target_user_id, actor_id, action_type, reason, credit_auto)
    values ('${daveId}', '${adminId}', 'interaction_suspend', '自动限制测试原因', true);
  `);
  assert.equal((await creditOf(daveId)).score, 100);
  assert.equal((await eventsOf(daveId)).length, 0);
  console.log('PASS mute deducts 15, warning and auto rows deduct nothing');
}

// ---- 9. 跌破阈值自动限制：interaction_suspend + 审计 + 通知 ----------------
{
  await claimsFor(superAdminId, superSession);
  const res = await callJson(
    "select public.apply_credit_event($1, 'manual_adjust', -50, null, null, '测试扣分到阈值以下')",
    [carolId],
  );
  assert.equal(res.applied, true);
  assert.equal(res.score, 40);
  assert.equal(res.level, 0);
  assert.equal(res.restricted, true);
  const acts = await asOwner(
    "select action_type, credit_auto, revoked_at from admin_private.member_moderation_actions where target_user_id=$1 and action_type='interaction_suspend' order by created_at desc limit 1",
    [carolId],
  );
  assert.equal(acts.length, 1);
  assert.equal(acts[0].credit_auto, true);
  assert.equal(acts[0].revoked_at, null);
  const audits = await asOwner(
    "select action from public.admin_audit_logs where target=$1 and action='credit_auto_restrict'",
    [carolId],
  );
  assert.equal(audits.length, 1);
  const notes = await asOwner(
    "select title from public.notifications where profile_id=$1 and title='全站互动限制已生效'",
    [carolId],
  );
  assert.equal(notes.length, 1);
  // 申诉前置条件：生效中的非警告纪律处理存在（appeal_validate_target 同款判定）。
  const appealable = await asOwnerOne(
    `select exists (
       select 1 from admin_private.member_moderation_actions a
       where a.target_user_id=$1 and a.action_type <> 'warning'
         and a.revoked_at is null
         and (a.expires_at is null or a.expires_at > now())
     ) as v`,
    [carolId],
  );
  assert.equal(appealable.v, true);
  console.log('PASS auto restrict below 60 with audit + notification + appealable state');
}

// ---- 10. 恢复到阈值自动解除 --------------------------------------------------
{
  await claimsFor(superAdminId, superSession);
  const res = await callJson(
    "select public.admin_adjust_credit($1, 30, '测试手动加分恢复到阈值')",
    [carolId],
  );
  assert.equal(res.score, 70);
  const acts = await asOwner(
    "select revoked_at, revocation_reason from admin_private.member_moderation_actions where target_user_id=$1 and credit_auto=true order by created_at desc limit 1",
    [carolId],
  );
  assert.ok(acts[0].revoked_at !== null);
  assert.equal(acts[0].revocation_reason, '信用分已恢复，自动解除限制');
  const notes = await asOwner(
    "select title from public.notifications where profile_id=$1 and title='全站互动限制已解除'",
    [carolId],
  );
  assert.equal(notes.length, 1);
  console.log('PASS auto lift at restore threshold 70');
}

// ---- 11. 手动调分守门：仅超管、原因 8~500 字、分值非 0 ----------------------
{
  await claimsFor(adminId, adminSession);
  await expectCode(
    "select public.admin_adjust_credit($1, 10, '管理员调分测试原因')",
    [bobId], '42501', 'admin cannot adjust credit',
  );
  await claimsFor(superAdminId, superSession);
  await expectCode(
    "select public.admin_adjust_credit($1, 10, '太短')",
    [bobId], '22023', 'reason too short',
  );
  await expectCode(
    "select public.admin_adjust_credit($1, 0, '分值为零测试原因')",
    [bobId], '22023', 'points zero rejected',
  );
  await expectCode(
    "select public.admin_adjust_credit($1, 10, '不存在的成员测试原因')",
    [ghostId], '22023', 'member not found',
  );
  await claimsFor(superAdminId, unverifiedSession);
  await expectCode(
    "select public.admin_adjust_credit($1, 10, '未验 PIN 的超管测试原因')",
    [bobId], '42501', 'unverified super admin blocked by PIN gate',
  );
  console.log('PASS manual adjust gates (super_admin + PIN + reason + points)');
}

// ---- 12. 等级手动锁定：4 级只走锁定，解锁后恢复自动定级 --------------------
{
  await claimsFor(superAdminId, superSession);
  const locked = await callJson("select public.admin_set_credit_level($1, 4)", [aliceId]);
  assert.equal(locked.level, 4);
  assert.equal(locked.level_name, '领袖');
  assert.equal(locked.manual_level, 4);
  assert.equal((await creditOf(aliceId)).level, 4);
  const unlocked = await callJson("select public.admin_set_credit_level($1, null)", [aliceId]);
  assert.equal(unlocked.level, 3);
  assert.equal(unlocked.manual_level, null);
  await claimsFor(adminId, adminSession);
  await expectCode("select public.admin_set_credit_level($1, 4)", [aliceId], '42501', 'admin cannot lock level');
  console.log('PASS manual level lock (leader only via lock)');
}

// ---- 13. 每日回分：须连续 7 天无违规；同一天只回一次；仅 service_role ------
{
  // bob 75 分，上次违规 8 天前 → 可回分（测试准备，owner 身份改时间戳）。
  await asOwner(`update public.member_credit set last_violation_at = now() - interval '8 days' where profile_id = '${bobId}'`);
  await claimsServiceRole();
  await db.query('set role service_role');
  const first = await callJson('select public.credit_daily_recovery()');
  assert.equal(first.recovered, 1);
  assert.equal((await creditOf(bobId)).score, 77);
  // creditOf 走 asOwner，finally 会把角色切回 authenticated；第二天调用前重切 service_role。
  await claimsServiceRole();
  await db.query('set role service_role');
  const second = await callJson('select public.credit_daily_recovery()');
  assert.equal(second.recovered, 0);
  assert.equal((await eventsOf(bobId)).filter((e) => e.event_type === 'daily_recovery').length, 1);
  await db.query('set role authenticated');
  await claimsFor(aliceId, aliceSession);
  await expectCode('select public.credit_daily_recovery()', [], '42501', 'authenticated cannot run daily recovery');
  console.log('PASS daily recovery +2 after 7 clean days, once per day, service_role only');
}

// ---- 14. 读接口守门：本人/管理员可读他人，他人不可读 -----------------------
{
  await claimsFor(bobId, bobSession);
  await expectCode('select public.get_member_credit($1)', [carolId], '42501', 'other member cannot read credit');
  await claimsFor(adminId, adminSession);
  const carol = await callJson('select public.get_member_credit($1)', [carolId]);
  assert.equal(carol.score, 70);
  assert.equal(carol.username, 'carol-test');
  assert.ok(Array.isArray(carol.recent_events));
  await expectCode('select public.get_member_credit($1)', [ghostId], '22023', 'member not found');
  await claimsFor(bobId, bobSession);
  await expectCode('select public.admin_list_credit()', [], '42501', 'member cannot list credit');
  await claimsFor(adminId, adminSession);
  const list = await callJson('select public.admin_list_credit(50, 0)');
  assert.equal(list.total, 4);
  assert.equal(list.rows[0].profile_id, carolId);
  assert.equal(list.rows[0].score, 70);
  assert.equal(list.rows[0].restricted, false);
  assert.equal(list.rows[0].level, 1);
  console.log('PASS read gates + admin list ordered by score asc');
}

// ---- 15. 权限查询与 RLS：表直写一律拒绝 --------------------------------------
{
  await claimsFor(aliceId, aliceSession);
  assert.equal(await callJson("select public.member_credit_allows($1, 'post_image')", [aliceId]), true);
  assert.equal(await callJson("select public.member_credit_allows($1, 'post_link')", [daveId]), false);
  assert.equal(await callJson("select public.member_credit_allows($1, 'bogus')", [aliceId]), false);
  await expectCode(
    "insert into public.member_credit (profile_id, score, level) values ($1, 0, 0)",
    [aliceId], '42501', 'direct insert into member_credit rejected',
  );
  await expectCode(
    "update public.credit_events set points = 0 where profile_id = $1",
    [aliceId], '42501', 'direct update of credit_events rejected',
  );
  await expectCode(
    "delete from public.credit_settings where key = 'initial_score'",
    [], '42501', 'direct delete of credit_settings rejected',
  );
  console.log('PASS member_credit_allows scopes + RLS blocks direct writes');
}

console.log('ALL PASS (15 groups)');
