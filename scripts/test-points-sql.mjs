import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

// 工单 #55 第 11 批（501~510）积分 / 徽章 / 等级成长体系后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、posts、post_likes、events、event_regs，以及
// is_member、site_feature_enabled（桩，恒 true）、my_role（生产原样）。
// 全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 本批是 qcod/laravel-gamify（MIT）的直接移植，测试断言的值全部取自上游：
//   * 发动态 +20：README 正式示例 PostCreated 的 `public $points = 20`。
//   * 被点赞 / 活动签到 +10：上游无此二 PointType，取仓库夹具里最小的已有
//     分值 10（FakeCreatePostPoint / FakePayeeFieldPoint 的 $points = 10）。
//   * 种子徽章：上游 tests 夹具 FirstContribution（posts count == 1）与
//     FirstThousandPoints（points >= 1000），名 / 描述 / 图标 / level 原样。
//   * 徽章同步：上游 SyncBadges + syncBadges()——通过即解锁，不通过即收回
//     （BadgeTest 实证：addPoint(1001) 得徽章，reducePoint(10) 后徽章数为 0）。
//   * 等级：上游 config badge_levels（beginner=1, intermediate=2, advanced=3，
//     默认 1）；成员等级 = 已解锁徽章的最高 level，未解锁时为 1。
//   * 去重：夹具 FakeCreatePostPoint 的 `public $allowDuplicates = false`，
//     同一 subject 只记一次。
//
// 关键口径（均已用生产 pg_get_functiondef / pg_policies / information_schema 实查）：
//   * 发动态没有发布 RPC：前端直接 insert posts，走 RLS p_ins。
//   * 点赞没有 RPC：前端直接 insert post_likes，走 RLS l_ins。
//   * 活动签到走 RPC admin_event_checkin：仅 status='registered' 的行可签到，
//     p_checked=true 时 checked_in_at=now()；本批不动该 RPC，只在 event_regs
//     上挂 AFTER UPDATE 触发器；测试里用属主直接 UPDATE 模拟签到动作。
//   * my_role()：admin / super_admin 未完成二级 PIN 验证的会话返回 'member'。
//   * post_likes 主键 (post_id, profile_id)；posts 生产 56 行全是 section='feed'。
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
  create schema if not exists extensions;

  -- 生产 Supabase 里 authenticated / anon 对 auth schema 有 USAGE（RLS 策略
  -- 直接调 auth.uid()）；fixture 里显式授上，否则策略求值报 42501。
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
    avatar_path text, role text not null, joined boolean not null default true
  );
  insert into public.profiles (id, username, display_name, role, joined) values
    ('${superAdminId}', 'super-test', 'Super', 'super_admin', true),
    ('${adminId}', 'admin-test', 'Admin', 'admin', true),
    ('${aliceId}', 'alice-test', 'Alice', 'member', true),
    ('${bobId}', 'bob-test', 'Bob', 'member', true),
    ('${carolId}', 'carol-test', 'Carol', 'member', true),
    ('${daveId}', 'dave-test', 'Dave', 'member', true);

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

  create function public.site_feature_enabled(p_feature text)
  returns boolean language sql stable as $$ select true $$;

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

  create table public.post_likes(
    post_id bigint not null references public.posts(id) on delete cascade,
    profile_id uuid not null references public.profiles(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (post_id, profile_id)
  );

  create table public.events(
    id bigint generated always as identity primary key,
    title text not null,
    created_at timestamptz not null default now()
  );

  create table public.event_regs(
    event_id bigint not null references public.events(id) on delete cascade,
    profile_id uuid not null references public.profiles(id) on delete cascade,
    status text not null default 'registered',
    checked_in_at timestamptz,
    created_at timestamptz not null default now(),
    primary key (event_id, profile_id)
  );

  -- 生产 p_ins / l_ins 的核心门（site_feature_enabled 在 fixture 里恒 true）。
  alter table public.posts enable row level security;
  alter table public.post_likes enable row level security;
  alter table public.event_regs enable row level security;
  create policy p_ins on public.posts for insert to authenticated
    with check (public.is_member() and author_id = auth.uid() and public.site_feature_enabled('posts'));
  create policy p_sel on public.posts for select to authenticated using (true);
  create policy l_ins on public.post_likes for insert to authenticated
    with check (public.is_member() and profile_id = auth.uid());
  create policy l_del on public.post_likes for delete to authenticated
    using (profile_id = auth.uid());
  create policy l_sel on public.post_likes for select to authenticated using (true);
  grant select, insert, update, delete on public.posts to authenticated;
  grant select, insert, update, delete on public.post_likes to authenticated;
  grant select, insert, update, delete on public.event_regs to authenticated;
  grant select on public.profiles to authenticated;
`);

const migration = 'supabase/migrations/20261220160000_wo55_big11_points.sql';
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

// RPC 返回 jsonb：取第一列，字符串时解析。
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

async function expectCodeAsOwner(sql, params, code, label) {
  // 约束类断言要绕开 RLS（否则先报 42501，看不到约束本身的错误码）。
  await db.query('reset role');
  try {
    await expectCode(sql, params, code, label);
  } finally {
    await db.query('set role authenticated');
  }
}

async function asOwner(sql, params = []) {
  // 直接读表核对（绕过 RLS）：切回会话属主再读。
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

async function ledgerTotal(profileId) {
  const r = await asOwnerOne(
    'select coalesce(sum(points), 0)::bigint as total from public.point_ledger where profile_id = $1',
    [profileId],
  );
  return Number(r.total);
}

async function ledgerRows(profileId) {
  return asOwner(
    'select id, points, reason, ref_type, ref_id, actor_id from public.point_ledger where profile_id = $1 order by id',
    [profileId],
  );
}

async function unlockedBadges(profileId) {
  const rs = await asOwner(
    'select b.name from public.member_badges mb join public.badges b on b.id = mb.badge_id where mb.profile_id = $1 order by b.name',
    [profileId],
  );
  return rs.map((r) => r.name);
}

// ---- Fixture 数据 ------------------------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions values
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  insert into public.events (title) values ('活动一'), ('活动二'), ('活动三');
  insert into public.event_regs (event_id, profile_id, status) values
    (1, '${bobId}', 'registered'),
    (2, '${bobId}', 'registered'),
    (3, '${bobId}', 'registered'),
    (1, '${carolId}', 'cancelled');
  set role authenticated;
`);

// ---- 迁移产物：表、列、RLS、视图、触发器、种子徽章 --------------------------
// 种子徽章原样取自上游 tests 夹具（名 / 描述 / 图标 / level 均按上游默认规则）。
const migTables = await asOwner(`
  select table_name from information_schema.tables
  where table_schema = 'public'
    and table_name in ('point_ledger', 'badges', 'member_badges')
  order by table_name
`);
assert.deepEqual(migTables.map((r) => r.table_name), [
  'badges', 'member_badges', 'point_ledger',
]);
const migCols = await asOwner(`
  select table_name, column_name from information_schema.columns
  where table_schema = 'public' and (
    (table_name = 'point_ledger' and column_name in ('profile_id', 'points', 'reason', 'ref_type', 'ref_id', 'actor_id', 'created_at'))
    or (table_name = 'badges' and column_name in ('name', 'icon', 'description', 'level', 'rule'))
    or (table_name = 'member_badges' and column_name in ('profile_id', 'badge_id', 'unlocked_at'))
  )
  order by table_name, column_name
`);
assert.equal(migCols.length, 7 + 5 + 3);
const migRls = await asOwner(`
  select relname from pg_class
  where relnamespace = 'public'::regnamespace
    and relname in ('point_ledger', 'badges', 'member_badges')
    and relrowsecurity
  order by relname
`);
assert.deepEqual(migRls.map((r) => r.relname), [
  'badges', 'member_badges', 'point_ledger',
]);
const migView = await asOwnerOne(`
  select count(*)::int as n from information_schema.views
  where table_schema = 'public' and table_name = 'member_level'
`);
assert.equal(migView.n, 1);
const migTriggers = await asOwner(`
  select trigger_name from information_schema.triggers
  where event_object_schema = 'public'
    and trigger_name in ('points_post_published', 'points_event_checkin', 'points_post_liked')
  order by trigger_name
`);
assert.deepEqual(migTriggers.map((r) => r.trigger_name), [
  'points_event_checkin', 'points_post_liked', 'points_post_published',
]);
const seedBadges = await asOwner('select name, icon, description, level, rule from public.badges order by name');
assert.deepEqual(seedBadges, [
  {
    name: 'First Contribution',
    icon: 'images/badges/first-contribution.svg',
    description: 'Great! This is the begining of great things.',
    level: 1,
    rule: { kind: 'post_count', op: '=', min: 1 },
  },
  {
    name: 'First Thousand Points',
    icon: 'images/badges/first-thousand-points.svg',
    description: 'Congrats! you have reached 1000 points.',
    level: 1,
    rule: { kind: 'total_points', op: '>=', min: 1000 },
  },
]);
// 内部函数不对 authenticated 开放执行权限。
const privs = await asOwner(`
  select has_function_privilege('authenticated', 'public.internal_award_points(uuid, integer, text, text, bigint, uuid, text)', 'execute') as award,
    has_function_privilege('authenticated', 'public.internal_check_badges(uuid)', 'execute') as checkb,
    has_function_privilege('authenticated', 'public.points_on_post_insert()', 'execute') as trg
`);
assert.equal(privs[0].award, false);
assert.equal(privs[0].checkb, false);
assert.equal(privs[0].trg, false);
console.log('PASS migration creates tables, columns, RLS, view, triggers, seed badges, internal functions locked');

// ---- 504：award_points 权限与参数 -------------------------------------------
await claimsFor(null, null);
await expectMessage('select public.award_points($1, $2)', [carolId, 10], 'P0001', 'not authenticated', 'award_points anon');
await claimsFor(aliceId, aliceSession);
await expectMessage('select public.award_points($1, $2)', [carolId, 10], 'P0001', 'forbidden', 'award_points member forbidden');
await claimsFor(adminId, adminSession);
await expectMessage('select public.award_points($1, $2)', [carolId, 10], 'P0001', 'forbidden', 'award_points admin (not super) forbidden');
await claimsFor(superAdminId, unverifiedSession);
await expectMessage('select public.award_points($1, $2)', [carolId, 10], 'P0001', 'forbidden', 'award_points super_admin without PIN forbidden');
await claimsFor(superAdminId, superSession);
await expectMessage('select public.award_points($1, $2)', [carolId, 0], 'P0001', 'invalid points', 'award_points zero rejected');
await expectMessage('select public.award_points($1, $2)', [carolId, 20000], 'P0001', 'invalid points', 'award_points over cap rejected');
await expectMessage('select public.award_points($1, $2)', [ghostId, 10], 'P0001', 'member not found', 'award_points ghost rejected');
await expectMessage("select public.award_points($1, $2, 'nope')", [carolId, 10], 'P0001', 'invalid ref_type', 'award_points bad ref_type rejected');

let r = await callJson('select public.award_points($1, $2)', [carolId, 100]);
assert.equal(r.awarded, true);
assert.equal(r.points, 100);
assert.equal(r.total_points, 100);
assert.deepEqual(r.newly_unlocked, []);
assert.deepEqual(r.newly_removed, []);
assert.equal(await ledgerTotal(carolId), 100);
// 同 ref 手动发分去重：第二次返回 awarded=false，不重复记。
r = await callJson('select public.award_points($1, $2, $3, $4)', [carolId, 20, 'event', 1]);
assert.equal(r.awarded, true);
assert.equal(await ledgerTotal(carolId), 120);
r = await callJson('select public.award_points($1, $2, $3, $4)', [carolId, 20, 'event', 1]);
assert.equal(r.awarded, false);
assert.equal(r.reason, 'duplicate');
assert.equal(await ledgerTotal(carolId), 120);
// 不带 ref 的手动发分不去重；扣分（负数）生效。
r = await callJson('select public.award_points($1, $2)', [carolId, -30]);
assert.equal(r.awarded, true);
assert.equal(await ledgerTotal(carolId), 90);
assert.deepEqual(await unlockedBadges(carolId), []);
console.log('PASS 504 award_points: auth, PIN gate, bounds, dedupe, deduction');

// ---- 506：发动态记账 +20（上游 PostCreated = 20）-----------------------------
// 上游 FirstContribution qualifier 是 posts count == 1：第一条动态解锁，
// 第二条动态时 sync 收回（上游 BadgeTest 的 sync 语义）。
await claimsFor(aliceId, aliceSession);
const post1 = await call(
  "insert into public.posts (author_id, content, section) values ($1, '第一条动态', 'feed') returning id",
  [aliceId],
);
assert.equal(await ledgerTotal(aliceId), 20);
let aliceRows = await ledgerRows(aliceId);
assert.deepEqual(
  aliceRows.map(({ points, reason, ref_type, ref_id, actor_id }) => ({ points, reason, ref_type, ref_id, actor_id })),
  [{ points: 20, reason: 'post_published', ref_type: 'post', ref_id: Number(post1.id), actor_id: aliceId }],
);
assert.deepEqual(await unlockedBadges(aliceId), ['First Contribution']);

// 破坏账本写入：point_ledger 上临时挂一个恒抛错的触发器，模拟记账失败。
// 发动态必须照常成功、且不产生账本行。
await asOwner(`
  create function public._sabotage_ledger() returns trigger language plpgsql as $$
  begin raise exception 'sabotage ledger insert'; end; $$;
`);
await asOwner(`
  create trigger _sabotage_ledger before insert on public.point_ledger
    for each row execute function public._sabotage_ledger();
`);
await claimsFor(carolId, carolSession);
const sabotagePost = await call(
  "insert into public.posts (author_id, content, section) values ($1, '记账失败也不该拦住我', 'feed') returning id",
  [carolId],
);
assert.ok(sabotagePost.id, 'post insert survives ledger failure');
assert.equal(await ledgerTotal(carolId), 90);
assert.deepEqual(await unlockedBadges(carolId), []);
await asOwner('drop trigger _sabotage_ledger on public.point_ledger');
await asOwner('drop function public._sabotage_ledger()');
// sabotage 解除后恢复记账。carol 此时已有 2 条动态（破坏测试那条也算），
// FirstContribution 的 qualifier（count == 1）不通过，不解锁。
await claimsFor(carolId, carolSession);
await call(
  "insert into public.posts (author_id, content, section) values ($1, '第二条动态', 'feed') returning id",
  [carolId],
);
assert.equal(await ledgerTotal(carolId), 110);
assert.deepEqual(await unlockedBadges(carolId), []);
console.log('PASS 506 post publish awards +20, ledger failure does not break publish');

// alice 再发 9 条：到 10 条动态，总分 200；第二条动态起 First Contribution 被收回。
await claimsFor(aliceId, aliceSession);
const alicePostIds = [Number(post1.id)];
for (let i = 2; i <= 10; i += 1) {
  const p = await call(
    'insert into public.posts (author_id, content, section) values ($1, $2, \'feed\') returning id',
    [aliceId, `动态 ${i}`],
  );
  alicePostIds.push(Number(p.id));
}
assert.equal(await ledgerTotal(aliceId), 200);
assert.deepEqual(await unlockedBadges(aliceId), []);
console.log('PASS 506 ten posts reach 200 points, First Contribution synced away after 2nd post');

// bob 发 2 条动态：第一条解锁 First Contribution，第二条被收回。
await claimsFor(bobId, bobSession);
await call(
  "insert into public.posts (author_id, content, section) values ($1, 'bob 动态 1', 'feed') returning id",
  [bobId],
);
assert.deepEqual(await unlockedBadges(bobId), ['First Contribution']);
await call(
  "insert into public.posts (author_id, content, section) values ($1, 'bob 动态 2', 'feed') returning id",
  [bobId],
);
assert.deepEqual(await unlockedBadges(bobId), []);
assert.equal(await ledgerTotal(bobId), 40);
console.log('PASS 508 sync: First Contribution unlocked at 1 post, removed at 2 posts');

// ---- 507：被点赞记账 +10（记给作者，自赞不记，取消重赞不重复记）------------
await claimsFor(bobId, bobSession);
await call('insert into public.post_likes (post_id, profile_id) values ($1, $2)', [alicePostIds[0], bobId]);
await claimsFor(carolId, carolSession);
await call('insert into public.post_likes (post_id, profile_id) values ($1, $2)', [alicePostIds[0], carolId]);
await claimsFor(bobId, bobSession);
for (let i = 1; i <= 5; i += 1) {
  await call('insert into public.post_likes (post_id, profile_id) values ($1, $2)', [alicePostIds[i], bobId]);
}
await claimsFor(carolId, carolSession);
for (let i = 1; i <= 3; i += 1) {
  await call('insert into public.post_likes (post_id, profile_id) values ($1, $2)', [alicePostIds[i], carolId]);
}
assert.equal(await ledgerTotal(aliceId), 300);
assert.equal(await ledgerTotal(bobId), 40, 'liker earns nothing');
// 取消再点：不重复记。
await claimsFor(bobId, bobSession);
await call('delete from public.post_likes where post_id = $1 and profile_id = $2', [alicePostIds[0], bobId]);
await call('insert into public.post_likes (post_id, profile_id) values ($1, $2)', [alicePostIds[0], bobId]);
assert.equal(await ledgerTotal(aliceId), 300);
// 自赞不记账（qualifier 门控）。
await claimsFor(aliceId, aliceSession);
await call('insert into public.post_likes (post_id, profile_id) values ($1, $2)', [alicePostIds[0], aliceId]);
assert.equal(await ledgerTotal(aliceId), 300);
console.log('PASS 507 liked awards +10 to author, self-like ignored, unlike/relike deduped');

// ---- 507：活动签到记账 +10（只记 status=registered 的 NULL→已签到跃迁）-----
await claimsFor(adminId, adminSession);
for (const eventId of [1, 2, 3]) {
  await asOwner(
    'update public.event_regs set checked_in_at = now() where event_id = $1 and profile_id = $2',
    [eventId, bobId],
  );
}
assert.equal(await ledgerTotal(bobId), 70);
let bobRows = await ledgerRows(bobId);
assert.deepEqual(
  bobRows.filter((row) => row.reason === 'event_checkin')
    .map(({ points, reason, ref_type, ref_id }) => ({ points, reason, ref_type, ref_id })),
  [
    { points: 10, reason: 'event_checkin', ref_type: 'event', ref_id: 1 },
    { points: 10, reason: 'event_checkin', ref_type: 'event', ref_id: 2 },
    { points: 10, reason: 'event_checkin', ref_type: 'event', ref_id: 3 },
  ],
);
// 取消签到再签：不重复记（actor 换超管也不记）。
await asOwner('update public.event_regs set checked_in_at = null where event_id = 1 and profile_id = $1', [bobId]);
await claimsFor(superAdminId, superSession);
await asOwner(
  'update public.event_regs set checked_in_at = now() where event_id = 1 and profile_id = $1',
  [bobId],
);
assert.equal(await ledgerTotal(bobId), 70);
// 已取消报名（status=cancelled）的签到不记账。
await asOwner(
  "update public.event_regs set checked_in_at = now() where event_id = 1 and profile_id = $1",
  [carolId],
);
assert.equal(await ledgerTotal(carolId), 110);
console.log('PASS 507 event checkin awards +10, uncheck/recheck deduped, cancelled ignored');

// ---- 505：等级视图（上游 badge_levels：成员等级 = 已解锁徽章的最高 level）---
await claimsFor(superAdminId, superSession);
for (const [points, total] of [[49, 49], [1, 50], [150, 200], [300, 500], [500, 1000]]) {
  await callJson('select public.award_points($1, $2)', [daveId, points]);
  const lv = await asOwnerOne(
    'select level, level_name, total_points from public.member_level where profile_id = $1',
    [daveId],
  );
  assert.equal(Number(lv.total_points), total);
  // 种子徽章全是 level 1：dave 到 1000 分才解锁 First Thousand Points，等级仍为 1。
  assert.equal(Number(lv.level), 1);
  assert.equal(lv.level_name, 'beginner');
}
assert.deepEqual(await unlockedBadges(daveId), ['First Thousand Points']);
const aliceLevel = await asOwnerOne(
  'select level, level_name, total_points from public.member_level where profile_id = $1',
  [aliceId],
);
assert.deepEqual(
  { level: Number(aliceLevel.level), name: aliceLevel.level_name, total: Number(aliceLevel.total_points) },
  { level: 1, name: 'beginner', total: 300 },
);
// 视图对普通成员也返回他人的真实总分（security_invoker=false 的验证）。
await claimsFor(aliceId, aliceSession);
const daveLevelAsAlice = await call(
  'select total_points from public.member_level where profile_id = $1',
  [daveId],
);
assert.equal(Number(daveLevelAsAlice.total_points), 1000);
// 等级映射本身：临时挂一个 level 3 的徽章给 bob，等级变为 3 / advanced，
// 再拆掉恢复（只验视图逻辑，不动生产种子）。
await asOwner(`
  insert into public.badges (id, name, icon, description, level, rule)
  values ('20000000-0000-4000-8000-000000000001', 'Fixture Advanced', '', '', 3, '{"kind": "total_points", "op": ">=", "min": 1}'::jsonb)
`);
await asOwner(
  "insert into public.member_badges (profile_id, badge_id) values ($1, '20000000-0000-4000-8000-000000000001')",
  [bobId],
);
const bobLevel = await asOwnerOne(
  'select level, level_name from public.member_level where profile_id = $1',
  [bobId],
);
assert.equal(Number(bobLevel.level), 3);
assert.equal(bobLevel.level_name, 'advanced');
await asOwner("delete from public.badges where id = '20000000-0000-4000-8000-000000000001'");
const bobLevelAfter = await asOwnerOne(
  'select level, level_name from public.member_level where profile_id = $1',
  [bobId],
);
assert.equal(Number(bobLevelAfter.level), 1);
assert.equal(bobLevelAfter.level_name, 'beginner');
console.log('PASS 505 member_level: max unlocked badge level (default 1 beginner), true totals for others');

// ---- 508：sync 收回 + recheck_my_badges 补算 ----------------------------------
// dave 扣到 950：First Thousand Points 被收回；再补回 1000：重新解锁。
await claimsFor(superAdminId, superSession);
r = await callJson('select public.award_points($1, $2)', [daveId, -50]);
assert.equal(r.total_points, 950);
assert.deepEqual(r.newly_removed.map((b) => b.name), ['First Thousand Points']);
assert.deepEqual(await unlockedBadges(daveId), []);
r = await callJson('select public.award_points($1, $2)', [daveId, 50]);
assert.equal(r.total_points, 1000);
assert.deepEqual(r.newly_unlocked.map((b) => b.name), ['First Thousand Points']);
assert.deepEqual(await unlockedBadges(daveId), ['First Thousand Points']);
// 造一个“有历史、无徽章”的成员：属主直接写账本（绕触发器），再补算。
await asOwner(
  "insert into public.profiles (id, username, display_name, role, joined) values ('99999999-9999-4999-8999-999999999999', 'late-test', 'Late', 'member', true)",
);
await asOwner(
  "insert into public.point_ledger (profile_id, points, reason) values ('99999999-9999-4999-8999-999999999999', 1000, 'manual')",
);
await claimsFor('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-1111-4111-8111-111111111111');
r = await callJson('select public.recheck_my_badges()');
assert.deepEqual(r.newly_unlocked.map((b) => b.name), ['First Thousand Points']);
assert.deepEqual(r.newly_removed, []);
// 再补算一次：无变化。
r = await callJson('select public.recheck_my_badges()');
assert.deepEqual(r.newly_unlocked, []);
assert.deepEqual(r.newly_removed, []);
await claimsFor(null, null);
await expectMessage('select public.recheck_my_badges()', [], 'P0001', 'not authenticated', 'recheck anon');
console.log('PASS 508 sync removes badge below threshold, recheck backfills badges for existing history');

// ---- 509 / 510：读接口 ---------------------------------------------------------
await claimsFor(aliceId, aliceSession);
r = await callJson('select public.get_my_ledger()');
assert.equal(r.total_points, 300);
assert.equal(r.rows.length, 20, 'alice has 10 post rows + 10 like rows');
assert.equal(r.rows[0].points, 10, 'newest first');
r = await callJson('select public.get_my_ledger(5, 5)');
assert.equal(r.rows.length, 5);
assert.equal(r.total_points, 300);
await expectMessage('select public.get_my_ledger(0)', [], 'P0001', 'invalid limit', 'ledger limit 0');
await expectMessage('select public.get_my_ledger(101)', [], 'P0001', 'invalid limit', 'ledger limit 101');
await expectMessage('select public.get_my_ledger(20, -1)', [], 'P0001', 'invalid limit', 'ledger negative offset');

r = await callJson('select public.list_badges()');
assert.equal(r.badges.length, 2);
const aliceBadgeMap = Object.fromEntries(r.badges.map((b) => [b.name, b.unlocked]));
assert.deepEqual(aliceBadgeMap, {
  'First Contribution': false, 'First Thousand Points': false,
});
assert.deepEqual(r.badges.map((b) => b.level), [1, 1]);

r = await callJson('select public.get_member_badges($1)', [daveId]);
assert.deepEqual(r.badges.map((b) => b.name), ['First Thousand Points']);
r = await callJson('select public.get_member_badges($1)', [bobId]);
assert.deepEqual(r.badges, []);
await expectMessage('select public.get_member_badges($1)', [ghostId], 'P0001', 'member not found', 'member badges ghost');

r = await callJson('select public.get_points_leaderboard()');
assert.deepEqual(
  r.leaderboard.map((e) => [Number(e.rank), e.display_name, Number(e.total_points), Number(e.level), e.level_name]),
  [
    [1, 'Dave', 1000, 1, 'beginner'],
    [2, 'Late', 1000, 1, 'beginner'],
    [3, 'Alice', 300, 1, 'beginner'],
    [4, 'Carol', 110, 1, 'beginner'],
    [5, 'Bob', 70, 1, 'beginner'],
  ],
);
r = await callJson('select public.get_points_leaderboard(2)');
assert.equal(r.leaderboard.length, 2);
await expectMessage('select public.get_points_leaderboard(0)', [], 'P0001', 'invalid limit', 'leaderboard limit 0');
await claimsFor(null, null);
await expectMessage('select public.get_my_ledger()', [], 'P0001', 'not authenticated', 'ledger anon after null claims');
console.log('PASS 509/510 read RPCs: ledger, badges, member badges, leaderboard');

// ---- RLS：账本只读自己，直接写表全部拒绝 --------------------------------------
await claimsFor(aliceId, aliceSession);
const visibleLedger = await rows('select profile_id from public.point_ledger');
assert.ok(visibleLedger.length > 0);
assert.ok(visibleLedger.every((row) => row.profile_id === aliceId), 'alice sees only her own ledger rows');
await expectCode(
  "insert into public.point_ledger (profile_id, points, reason) values ($1, 1, 'manual')",
  [aliceId],
  '42501',
  'direct ledger insert denied',
);
await expectCode(
  "insert into public.badges (name, rule) values ('hack', '{\"kind\":\"post_count\",\"min\":1}'::jsonb)",
  [],
  '42501',
  'direct badges insert denied',
);
await expectCode(
  "insert into public.member_badges (profile_id, badge_id) values ($1, '10000000-0000-4000-8000-000000000001')",
  [aliceId],
  '42501',
  'direct member_badges insert denied',
);
// 徽章规则 CHECK：非法 kind / 非正整数 min / 非法 op / 超出 1..3 的 level 拒绝入库。
await expectCodeAsOwner(
  "insert into public.badges (name, rule) values ('bad-kind', '{\"kind\":\"nope\",\"min\":1}'::jsonb)",
  [],
  '23514',
  'badge rule bad kind rejected',
);
await expectCodeAsOwner(
  "insert into public.badges (name, rule) values ('bad-min', '{\"kind\":\"post_count\",\"min\":0}'::jsonb)",
  [],
  '23514',
  'badge rule min 0 rejected',
);
await expectCodeAsOwner(
  "insert into public.badges (name, rule) values ('bad-op', '{\"kind\":\"post_count\",\"op\":\">\",\"min\":1}'::jsonb)",
  [],
  '23514',
  'badge rule bad op rejected',
);
await expectCodeAsOwner(
  "insert into public.badges (name, level, rule) values ('bad-level', 4, '{\"kind\":\"post_count\",\"min\":1}'::jsonb)",
  [],
  '23514',
  'badge level 4 rejected',
);
console.log('PASS RLS: ledger self-only, direct writes denied, badge rule/level CHECK enforced');

console.log('ALL PASS test-points-sql');
