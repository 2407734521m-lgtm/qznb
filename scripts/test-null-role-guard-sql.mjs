import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

// 后台权限 / Edge / 监控三条线（2026-12-31 用户点头“都要”）后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、my_role（生产原样，含 PIN 门），以及 6 个被修函数
// 与 admin_server_metrics 读到的表。
// 全部数据都是编造的 UUID/名字，不含任何真实用户数据。
//
// 覆盖的迁移：supabase/migrations/20261231030000_null_role_guard_search_path_server_metrics.sql
//   A. 空角色守卫（6 个函数）：已登录但无 profiles 行的账号 my_role() 返回 NULL，
//      旧写法 `my_role() NOT IN (...)` / `my_role() <> 'super_admin'` 不触发，
//      守卫被绕过；修法与已上线函数一致：coalesce(my_role(), '')。
//   B. search_path 固定（21 个函数）：ALTER FUNCTION 只改 SET 的 16 个在夹具里
//      先以旧 search_path 建桩，迁移后断言 proconfig 全为 search_path=""；
//      另 5 个随 CREATE OR REPLACE 一起改，断言同款。
//   C. 新 RPC admin_server_metrics()：仅超管可调的只读聚合。
//
// 口径（均已用生产 information_schema / pg_proc / pg_get_functiondef 实查）：
//   * 生产 auth.users 10 人、profiles 10 行、无资料行账号 0 人——漏洞当前不可利用，
//     属纵深防御；本测试用夹具造一个无资料行账号，验证守卫本身。
//   * admin_server_metrics 与 admin_resource_usage 同口径：仅 super_admin 可调。
const root = new URL('../', import.meta.url);
const db = new PGlite();

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '33333333-3333-4333-8333-333333333333';
const aliceId = '44444444-4444-4444-8444-444444444444';
// 有登录账号、无资料行：my_role() 返回 NULL 的调用者。
const ghostId = '66666666-6666-4666-8666-666666666666';
const superSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const adminSession = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const aliceSession = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ghostSession = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
// 超管未验 PIN 时用的会话（不在已验证表里）。
const unverifiedSession = '99999999-9999-4999-8999-999999999999';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema private;
  create schema admin_private;
  create schema feedback_private;

  grant usage on schema auth to anon, authenticated;

  create table auth.users(id uuid primary key, last_sign_in_at timestamptz, email_confirmed_at timestamptz, created_at timestamptz not null default now());
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  insert into auth.users values
    ('${superAdminId}'), ('${adminId}'), ('${aliceId}'), ('${ghostId}');
  insert into auth.sessions values
    ('${superSession}', '${superAdminId}'),
    ('${adminSession}', '${adminId}'),
    ('${aliceSession}', '${aliceId}'),
    ('${ghostSession}', '${ghostId}'),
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
  insert into private.admin_secondary_verified_sessions values
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour'),
    ('${aliceId}', '${aliceSession}', now() + interval '1 hour'),
    ('${ghostId}', '${ghostSession}', now() + interval '1 hour');

  create table public.profiles(
    id uuid primary key, username text not null, display_name text,
    personality text, signature text, avatar_path text,
    role text not null default 'member', joined boolean not null default true,
    created_at timestamptz not null default now()
  );
  insert into public.profiles (id, username, display_name, role, joined, created_at) values
    ('${superAdminId}', 'super-test', 'Super', 'super_admin', true, '2025-01-01'),
    ('${adminId}', 'admin-test', 'Admin', 'admin', true, '2025-01-01'),
    ('${aliceId}', 'alice-test', 'Alice', 'member', true, '2025-01-01');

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

  -- log_admin_action 桩：admin_event_checkin 调它写审计，返回值不重要。
  create function public.log_admin_action(p_action text, p_detail text)
  returns void language plpgsql security definer set search_path to '' as $function$
  begin
    insert into public.admin_audit_logs(actor, action, detail)
    values (auth.uid(), p_action, p_detail::jsonb);
  end $function$;

  -- 6 个被修函数读到的表（最小列集）。
  create table public.posts(id bigint generated always as identity primary key, author_id uuid, deleted_at timestamptz, moderation_status text not null default 'visible');
  create table public.comments(id bigint generated always as identity primary key, author_id uuid);
  create table public.love_wall_posts(id uuid primary key default gen_random_uuid(), author_id uuid, status text);
  create table public.song_posts(id uuid primary key default gen_random_uuid(), author_id uuid, status text);
  create table public.moderation_hits(id bigint generated always as identity primary key, author_id uuid, resolved_at timestamptz);
  create table public.reports(id bigint generated always as identity primary key, target_type text, target_id text, reporter_id uuid, status text);
  create table public.appeals(id bigint generated always as identity primary key, profile_id uuid, status text);
  create table public.member_presence(profile_id uuid primary key, updated_at timestamptz);
  create table public.feedbacks(id bigint generated always as identity primary key, status text);
  create table public.events(id bigint primary key);
  create table public.event_regs(event_id bigint, profile_id uuid, status text, checked_in_at timestamptz, created_at timestamptz not null default now(), primary key (event_id, profile_id));
  create table public.login_device_events(id bigint primary key, status text, handled_by uuid, handled_at timestamptz);
  create table public.record_versions(id bigint primary key, target_table text, target_id text, operation text, before_data jsonb, diff jsonb);
  create table admin_private.sensitive_action_requests(id bigint primary key, status text);
  create table public.authorized_request_queue(id uuid primary key, request_date date, status text);
  create table public.game_profiles(id bigint primary key, status text);
  create table public.maintenance_notify_emails(id bigint generated always as identity primary key, email text, token text, confirmed_at timestamptz, unsubscribed_at timestamptz);
  create table public.profile_privacy(profile_id uuid primary key, show_name boolean default true, show_personality boolean default true, show_signature boolean default true, show_avatar boolean default true);
  create table public.profile_emails(profile_id uuid primary key, email text);
  create table feedback_private.dev_feedback_attempts(profile_id uuid, attempted_at timestamptz not null default now());

  insert into public.posts (author_id) values ('${aliceId}');
  insert into public.comments (author_id) values ('${aliceId}');
  insert into public.reports (target_type, target_id, reporter_id, status) values ('post', '1', '${aliceId}', 'pending');
  insert into public.events values (7);
  insert into public.event_regs (event_id, profile_id, status) values (7, '${aliceId}', 'registered');
  insert into public.login_device_events values (9, 'pending', null, null);
  insert into public.maintenance_notify_emails (email, token, confirmed_at) values ('a@example.com', 't1', now());
`);

// B 部分 16 个 ALTER 目标：先以旧 search_path 建桩（签名与生产一致），
// 迁移后断言全部翻成 search_path=""。桩体不执行业务，只占位。
await db.exec(`
  create function public.admin_confirm_authorized_request(p_request_id uuid, p_confirm boolean, p_note text default null)
  returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$ begin return '{}'::jsonb; end $function$;
  create function public.admin_resolve_authorized_request(p_request_id uuid, p_found boolean, p_note text default null)
  returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$ begin return '{}'::jsonb; end $function$;
  create function public.my_authorized_request_queue()
  returns table(id uuid, request_date date, request_type text, status text, created_at timestamptz, resolution_note text)
  language sql stable security definer set search_path to 'public', 'pg_temp' as $function$ select null::uuid, null::date, null::text, null::text, null::timestamptz, null::text where false $function$;
  create function public.submit_authorized_request(p_request_type text, p_description text, p_contact text default null, p_confirmed boolean default false)
  returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$ begin return '{}'::jsonb; end $function$;
  create function public.consume_dev_feedback_attempt(p_profile_id uuid)
  returns boolean language plpgsql security definer set search_path to 'pg_catalog', 'feedback_private' as $function$ begin return true; end $function$;
  create function public.admin_export_time_capsules()
  returns jsonb language plpgsql security definer set search_path to 'public' as $function$ begin return '{}'::jsonb; end $function$;
  create function public.bump_hot_snippet_view(p_id bigint)
  returns void language plpgsql security definer set search_path to 'public' as $function$ begin return; end $function$;
  create function public.clear_game_profile()
  returns void language plpgsql security definer set search_path to 'public' as $function$ begin return; end $function$;
  create function public.handle_new_user()
  returns trigger language plpgsql security definer set search_path to 'public' as $function$ begin return new; end $function$;
  create function public.invite_nickname()
  returns text language sql stable security definer set search_path to 'public' as $function$ select 'test' $function$;
  create function public.list_time_capsules(p_trash boolean)
  returns jsonb language plpgsql security definer set search_path to 'public' as $function$ begin return '{}'::jsonb; end $function$;
  create function public.love_wall_post_published(p_post_id uuid)
  returns boolean language sql stable security definer set search_path to 'public' as $function$ select true $function$;
  create function public.member_detail(uid uuid, p_as_visitor boolean)
  returns jsonb language plpgsql security definer set search_path to 'public' as $function$ begin return '{}'::jsonb; end $function$;
  create function public.read_time_capsule(p_id bigint)
  returns jsonb language plpgsql security definer set search_path to 'public' as $function$ begin return '{}'::jsonb; end $function$;
  create function public.set_my_profile_title(p_title text)
  returns void language plpgsql security definer set search_path to 'public' as $function$ begin return; end $function$;
  create function public.submit_game_profile(gname text, guid text, rnk text)
  returns void language plpgsql security definer set search_path to 'public' as $function$ begin return; end $function$;
`);

const migration = 'supabase/migrations/20261231030000_null_role_guard_search_path_server_metrics.sql';
const migrationText = readFileSync(new URL(migration, root), 'utf8');
await db.exec(migrationText);
console.log(`PASS ${migration}`);

// 静态断言：迁移正文（去注释行）里 21 个函数全是 SET search_path TO ''，
// 不再残留旧 search_path。
const codeLines = migrationText.split('\n').filter((line) => !line.trimStart().startsWith('--'));
const codeText = codeLines.join('\n');
const searchPathTargets = [
  'admin_confirm_authorized_request', 'admin_resolve_authorized_request',
  'my_authorized_request_queue', 'submit_authorized_request',
  'consume_dev_feedback_attempt', 'admin_export_time_capsules',
  'bump_hot_snippet_view', 'clear_game_profile', 'handle_new_user',
  'invite_nickname', 'list_time_capsules', 'love_wall_post_published',
  'member_detail', 'read_time_capsule', 'set_my_profile_title',
  'submit_game_profile', 'bootstrap_super_admin', 'is_member',
  'member_directory', 'username_available', 'resolve_login_email',
];
assert.equal(codeText.includes("search_path TO 'public'"), false, 'migration must not keep search_path public');
assert.equal(codeText.includes('pg_temp'), false, 'migration must not keep pg_temp');
assert.equal(codeText.includes('feedback_private'), false, 'migration must not keep feedback_private search_path');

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

async function callJson(sql, params = []) {
  const row = await call(sql, params);
  const value = row[Object.keys(row)[0]];
  return typeof value === 'string' ? JSON.parse(value) : value;
}

async function expectForbidden(sql, params, label) {
  try {
    await db.query(sql, params);
  } catch (error) {
    // restore_record_version 的守卫报错是 'super administrator required'，其余为 'forbidden'。
    assert.ok(error.message === 'forbidden' || error.message === 'super administrator required',
      `${label}: expected 'forbidden', got '${error.message}'`);
    return;
  }
  assert.fail(`${label}: expected 'forbidden', call succeeded`);
}

async function expectError(sql, params, message, label) {
  try {
    await db.query(sql, params);
  } catch (error) {
    assert.equal(error.message, message, `${label}: expected '${message}', got '${error.message}'`);
    return;
  }
  assert.fail(`${label}: expected error '${message}', call succeeded`);
}

// ---- B. 21 个函数 search_path 全为 ""（含 5 个 CREATE OR REPLACE 改体的） ----
const proconfigRows = (await db.query(`
  select p.proname as fn, coalesce(array_to_string(p.proconfig, '|'), '(none)') as cfg
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and p.proname = any ($1)
  order by p.proname
`, [searchPathTargets])).rows;
assert.equal(proconfigRows.length, searchPathTargets.length,
  `expected ${searchPathTargets.length} functions, got ${proconfigRows.length}`);
for (const row of proconfigRows) {
  assert.equal(row.cfg, 'search_path=""', `${row.fn}: expected search_path="", got ${row.cfg}`);
}
console.log('PASS search_path fixed for 21 functions');

// ---- A. 空角色守卫：无资料行账号（my_role() NULL）全部被拦 ----
// 先确认夹具里 ghost 的 my_role() 确实是 NULL。
await claimsFor(ghostId, ghostSession);
assert.equal(await callJson(`select public.my_role()`), null, 'ghost my_role() must be NULL');
await expectForbidden(`select public.admin_member_stats($1)`, [aliceId], 'ghost admin_member_stats');
await expectForbidden(`select public.admin_todo_counts()`, [], 'ghost admin_todo_counts');
await expectForbidden(`select public.admin_event_checkin(7, $1, true)`, [aliceId], 'ghost admin_event_checkin');
await expectForbidden(`select public.admin_event_signups(7)`, [], 'ghost admin_event_signups');
await expectForbidden(`select public.admin_handle_login_anomaly(9, 'handled')`, [], 'ghost admin_handle_login_anomaly');
await expectForbidden(`select public.restore_record_version(1)`, [], 'ghost restore_record_version');
await expectForbidden(`select public.admin_server_metrics()`, [], 'ghost admin_server_metrics');
console.log('PASS NULL-role caller is forbidden for all 6 guard functions + metrics');

// ---- A. 普通成员仍被拦；超管（已验 PIN）能过守卫 ----
// 成员调只读函数仍报 forbidden。
await claimsFor(aliceId, aliceSession);
await expectForbidden(`select public.admin_member_stats($1)`, [aliceId], 'member admin_member_stats');
await expectForbidden(`select public.admin_todo_counts()`, [], 'member admin_todo_counts');
await expectForbidden(`select public.admin_server_metrics()`, [], 'member admin_server_metrics');

// 超管过守卫：读函数返回数据；写函数走到业务报错而非 forbidden。
await claimsFor(superAdminId, superSession);
const stats = await callJson(`select public.admin_member_stats($1)`, [aliceId]);
assert.equal(stats.posts_count, 1, 'super admin_member_stats posts_count');
assert.equal(stats.comments_count, 1, 'super admin_member_stats comments_count');
assert.equal(stats.reports_filed, 1, 'super admin_member_stats reports_filed');
const todos = await callJson(`select public.admin_todo_counts()`);
assert.equal(todos.reports, 1, 'super admin_todo_counts reports');
const signups = await callJson(`select public.admin_event_signups(7)`);
assert.equal(signups.event_id, 7, 'super admin_event_signups event_id');
await expectError(`select public.admin_event_checkin(7, $1, true)`, [superAdminId], 'signup not found',
  'super admin_event_checkin passes guard, no matching signup in fixture');
await expectError(`select public.restore_record_version(1)`, [], 'version not found',
  'super restore_record_version passes guard, no such version in fixture');
const anomaly = await callJson(`select public.admin_handle_login_anomaly(9, 'handled')`);
assert.equal(anomaly.ok, true, 'super admin_handle_login_anomaly ok');
// 管理员（非超管）能调成员统计，调 server_metrics 仍被拦（与 admin_resource_usage 同口径）。
await claimsFor(adminId, adminSession);
const adminStats = await callJson(`select public.admin_member_stats($1)`, [aliceId]);
assert.equal(adminStats.posts_count, 1, 'admin admin_member_stats posts_count');
await expectForbidden(`select public.admin_server_metrics()`, [], 'admin admin_server_metrics');
// 超管未验 PIN 时 my_role() 降级为 member，同样被拦。
await claimsFor(superAdminId, unverifiedSession);
await expectForbidden(`select public.admin_member_stats($1)`, [aliceId], 'unverified super admin_member_stats');
await expectForbidden(`select public.admin_server_metrics()`, [], 'unverified super admin_server_metrics');
console.log('PASS guard behavior for member / admin / super_admin / unverified');

// ---- C. admin_server_metrics 只返聚合数字 ----
await claimsFor(superAdminId, superSession);
const metrics = await callJson(`select public.admin_server_metrics()`);
assert.ok(typeof metrics.database_size_bytes === 'number' && metrics.database_size_bytes > 0, 'metrics database_size_bytes');
assert.ok(typeof metrics.uptime_seconds === 'number' && metrics.uptime_seconds >= 0, 'metrics uptime_seconds');
assert.ok(typeof metrics.active_connections === 'number' && metrics.active_connections >= 1, 'metrics active_connections');
assert.ok(typeof metrics.max_connections === 'number' && metrics.max_connections > 0, 'metrics max_connections');
assert.ok(Array.isArray(metrics.top_tables), 'metrics top_tables is array');
assert.equal(metrics.counts.profiles, 3, 'metrics counts.profiles');
assert.equal(metrics.counts.reports_pending, 1, 'metrics counts.reports_pending');
assert.equal(metrics.counts.feedbacks_open, 0, 'metrics counts.feedbacks_open');
assert.equal(metrics.counts.maintenance_subscribers_confirmed, 1, 'metrics counts.maintenance_subscribers_confirmed');
console.log('PASS admin_server_metrics returns aggregate numbers only');

console.log('ALL PASS test-null-role-guard-sql');
