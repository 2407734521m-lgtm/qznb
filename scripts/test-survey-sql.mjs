import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';

// 工单 #55 第 9 批（481~490）问卷调查 / 投票系统后端回归测试。
// Disposable local Postgres-compatible fixture; no project credentials or network.
// Fixture 只搭本批迁移真正用到的对象：auth（jwt/uid/sessions）、private 二级
// PIN 已验证会话表、profiles、admin_audit_logs，以及 my_role、
// log_admin_action_id（与生产同签名同语义；my_role 取自生产
// pg_get_functiondef 的二级 PIN 门版本，log_admin_action_id 取自
// 20261205140000 的最小实现）。全部数据都是编造的 UUID/名字，不含任何
// 真实用户数据。
const root = new URL('../', import.meta.url);
const db = new PGlite({ extensions: { pgcrypto } });

const superAdminId = '11111111-1111-4111-8111-111111111111';
const adminId = '33333333-3333-4333-8333-333333333333';
const memberId = '22222222-2222-4222-8222-222222222222';
const aliceId = '44444444-4444-4444-8444-444444444444';
const bobId = '55555555-5555-4555-8555-555555555555';
const carolId = '66666666-6666-4666-8666-666666666666';
const superSession = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const adminSession = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const memberSession = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const aliceSession = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const bobSession = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema private;
  create schema if not exists extensions;

  create table auth.users(id uuid primary key);
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  insert into auth.users values
    ('${superAdminId}'), ('${adminId}'), ('${memberId}'),
    ('${aliceId}'), ('${bobId}'), ('${carolId}');
  insert into auth.sessions values
    ('${superSession}', '${superAdminId}'),
    ('${adminSession}', '${adminId}'),
    ('${memberSession}', '${memberId}'),
    ('${aliceSession}', '${aliceId}'),
    ('${bobSession}', '${bobId}');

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
    id uuid primary key, username text not null, display_name text, role text not null
  );
  insert into public.profiles values
    ('${superAdminId}', 'super-test', 'Super', 'super_admin'),
    ('${adminId}', 'admin-test', 'Admin', 'admin'),
    ('${memberId}', 'member-test', 'Member', 'member'),
    ('${aliceId}', 'alice-test', 'Alice', 'member'),
    ('${bobId}', 'bob-test', 'Bob', 'member'),
    ('${carolId}', 'carol-test', 'Carol', 'member');

  create table public.admin_audit_logs(
    id bigint generated always as identity primary key,
    actor uuid, action text, target uuid,
    detail jsonb, created_at timestamptz not null default now());

  -- my_role：生产二级 PIN 门版本（verbatim，见生产 pg_get_functiondef）。
  create or replace function public.my_role()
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
  revoke all on function public.my_role() from public, anon;
  grant execute on function public.my_role() to authenticated, service_role;

  -- log_admin_action_id：与生产（20261205140000）同签名同语义的最小实现。
  create or replace function public.log_admin_action_id(p_action text, p_detail text default null)
  returns bigint language plpgsql security definer set search_path to '' as $function$
  declare v_id bigint;
  begin
    if auth.uid() is null or coalesce(public.my_role(), '') not in ('admin', 'super_admin') then
      raise exception 'not authorized' using errcode = '42501';
    end if;
    insert into public.admin_audit_logs (actor, action, detail)
    values (auth.uid(), p_action, coalesce(p_detail::jsonb, '{}'::jsonb))
    returning id into v_id;
    return v_id;
  end;
  $function$;
  revoke all on function public.log_admin_action_id(text, text) from public, anon;
  grant execute on function public.log_admin_action_id(text, text) to authenticated, service_role;

  grant usage on schema auth to authenticated, service_role;
  grant usage on schema private to authenticated;
  grant execute on function auth.jwt(), auth.uid() to authenticated, service_role;
  grant select on public.profiles to authenticated, service_role;
  grant select, insert, update, delete on all tables in schema public to authenticated;
  grant select, insert, update, delete on all tables in schema private to authenticated;
`);

const migration = 'supabase/migrations/20261220130000_wo55_big9_surveys.sql';
await db.exec(readFileSync(new URL(migration, root), 'utf8'));
console.log(`PASS ${migration}`);
const adminListMigration = 'supabase/migrations/20261220140000_wo55_big9_admin_list_surveys.sql';
await db.exec(readFileSync(new URL(adminListMigration, root), 'utf8'));
console.log(`PASS ${adminListMigration}`);
const targetMigration = 'supabase/migrations/20270101160000_wo72_survey_target_audience.sql';
await db.exec(readFileSync(new URL(targetMigration, root), 'utf8'));
console.log(`PASS ${targetMigration}`);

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

async function expectCode(sql, params, code, label) {
  try {
    await db.query(sql, params);
  } catch (error) {
    assert.equal(error.code, code, `${label}: expected ${code}, got ${error.code} (${error.message})`);
    return;
  }
  assert.fail(`${label}: expected error ${code}, call succeeded`);
}

async function asOwner(sql, params = []) {
  // 直接读表核对（RLS 无策略，authenticated 直读应被拦）：切回会话属主再读。
  await db.query('reset role');
  try {
    const result = await db.query(sql, params);
    return result.rows[0];
  } finally {
    await db.query('set role authenticated');
  }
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

// ---- Fixture 数据 ------------------------------------------------------------
await db.exec(`
  insert into private.admin_secondary_verified_sessions values
    ('${superAdminId}', '${superSession}', now() + interval '1 hour'),
    ('${adminId}', '${adminSession}', now() + interval '1 hour');
  set role authenticated;
`);

const questions = [
  { id: 'q1', type: 'single', prompt: '最喜欢的颜色？', options: ['红', '蓝', '绿'],
    jumps: [{ answer: '红', target: 'q3' }] },
  { id: 'q2', type: 'multiple', prompt: '喜欢的水果？', options: ['苹果', '香蕉', '橙子'] },
  { id: 'q3', type: 'text', prompt: '说点什么', max_length: 500 },
  { id: 'q4', type: 'rating', prompt: '打个分', max: 5 },
  { id: 'q5', type: 'ranking', prompt: '排个序', options: ['甲', '乙', '丙'] },
];
const voteQuestions = [
  { id: 'v1', type: 'single', prompt: '选一个', options: ['方案A', '方案B'] },
];
const goodAnswers = {
  q1: '蓝', q2: ['苹果', '橙子'], q3: '编造的填空答案', q4: 4, q5: ['乙', '甲', '丙'],
};

// ---- 门禁：匿名 / 成员 / 未完成二级 PIN 的超管建问卷一律 42501 ----------------
await claimsFor(undefined, undefined);
await expectCode(
  'select public.create_survey($1, $2, $3::jsonb)',
  ['匿名建', '', JSON.stringify(questions)], '42501', 'anonymous create');
await claimsFor(memberId, memberSession);
await expectCode(
  'select public.create_survey($1, $2, $3::jsonb)',
  ['成员建', '', JSON.stringify(questions)], '42501', 'member create');
await claimsFor(superAdminId, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
await expectCode(
  'select public.create_survey($1, $2, $3::jsonb)',
  ['未验 PIN 建', '', JSON.stringify(questions)], '42501', 'super_admin without PIN verification');
console.log('PASS non-admin callers and unverified super_admin session are rejected (42501)');

// ---- 问题结构校验 ------------------------------------------------------------
await claimsFor(adminId, adminSession);
await expectMessage(
  'select public.create_survey($1, $2, $3::jsonb)',
  ['坏类型', '', JSON.stringify([{ id: 'x', type: 'nope', prompt: '?' }])],
  '22023', 'invalid question type', 'bad question type');
await expectMessage(
  'select public.create_survey($1, $2, $3::jsonb)',
  ['重复 id', '', JSON.stringify([
    { id: 'x', type: 'text', prompt: 'a' },
    { id: 'x', type: 'text', prompt: 'b' },
  ])],
  '22023', 'duplicate question id', 'duplicate question id');
await expectMessage(
  'select public.create_survey($1, $2, $3::jsonb)',
  ['坏跳转', '', JSON.stringify([
    { id: 'x', type: 'single', prompt: 'a', options: ['A', 'B'],
      jumps: [{ answer: 'A', target: '不存在' }] },
  ])],
  '22023', 'jump target must be a question id or end', 'bad jump target');
await expectMessage(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7)`,
  ['过去截止', '', JSON.stringify(questions), 'survey', false,
   new Date(Date.now() - 3600e3).toISOString(), 'open'],
  '22023', 'ends_at must be in the future', 'past ends_at rejected');
console.log('PASS question validation rejects bad type, duplicate id, bad jump target');

// ---- 建问卷：进行中问卷 / 草稿 / 匿名投票 / 待过期问卷 ------------------------
await claimsFor(adminId, adminSession);
let row = await call(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7) as id`,
  ['测试问卷', '说明', JSON.stringify(questions), 'survey', false,
   new Date(Date.now() + 7 * 86400e3).toISOString(), 'open']);
const surveyId = Number(row.id);
assert.ok(surveyId > 0, 'survey id returned');
row = await call(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7) as id`,
  ['草稿问卷', '', JSON.stringify(voteQuestions), 'vote', false, null, 'draft']);
const draftId = Number(row.id);
row = await call(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7) as id`,
  ['匿名投票', '', JSON.stringify(voteQuestions), 'vote', true, null, 'open']);
const voteId = Number(row.id);
row = await call(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7) as id`,
  ['待过期问卷', '', JSON.stringify(voteQuestions), 'survey', false,
   new Date(Date.now() + 3600e3).toISOString(), 'open']);
const expiringId = Number(row.id);
// 管理员建问卷写了审计日志，且无写污染以外的行。
row = await call(
  `select count(*)::int as n from public.admin_audit_logs where action = 'survey_create'`);
assert.equal(row.n, 4, 'four survey_create audit rows');
console.log('PASS create_survey by verified admin (open, draft, anonymous vote, expiring)');

// ---- 列表与详情：草稿不返 ------------------------------------------------------
await claimsFor(memberId, memberSession);
row = await call('select public.list_surveys() as doc');
const listed = row.doc.surveys.map((s) => s.id);
assert.ok(listed.includes(surveyId), 'open survey listed');
assert.ok(listed.includes(voteId), 'anonymous vote listed');
assert.ok(listed.includes(expiringId), 'expiring survey listed');
assert.ok(!listed.includes(draftId), 'draft survey must not be listed');
assert.equal(row.doc.surveys.find((s) => s.id === surveyId).mine_submitted, false);
await expectMessage('select public.get_survey($1)', [draftId],
  '22023', 'survey not found', 'draft detail hidden');
row = await call('select public.get_survey($1) as doc', [surveyId]);
assert.equal(row.doc.questions.length, 5, 'detail returns all questions');
assert.equal(row.doc.response_count, 0, 'no responses yet');
await claimsFor(undefined, undefined);
await expectCode('select public.list_surveys()', [], '42501', 'anonymous list');
console.log('PASS list/get hide drafts and require login');

// ---- 管理员列表 admin_list_surveys：含草稿、仅管理员、绝无提交人身份 ----
await claimsFor(undefined, undefined);
await expectCode('select public.admin_list_surveys()', [], '42501', 'anonymous admin list');
await claimsFor(memberId, memberSession);
await expectCode('select public.admin_list_surveys()', [], '42501', 'member admin list');
await claimsFor(superAdminId, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
await expectCode('select public.admin_list_surveys()', [], '42501', 'super_admin without PIN verification');
await claimsFor(adminId, adminSession);
row = await call('select public.admin_list_surveys() as doc');
const adminListed = row.doc.surveys;
assert.ok(adminListed.some((x) => x.id === draftId), 'draft survey visible to admin');
assert.ok(adminListed.some((x) => x.id === surveyId), 'open survey visible to admin');
assert.equal(adminListed[0].status, 'draft', 'drafts sort first for admins');
const draftRow = adminListed.find((x) => x.id === draftId);
assert.equal(draftRow.created_by, adminId, 'created_by returned for draft');
assert.equal(draftRow.response_count, 0, 'draft has no responses yet');
assert.ok(!JSON.stringify(row.doc).includes('member_id'), 'admin list never exposes member_id');
assert.ok(!JSON.stringify(row.doc).includes('dedup_key'), 'admin list never exposes dedup_key');
console.log('PASS admin_list_surveys: drafts included, admin-only, no submitter identity');

// ---- 提交：成功、重复拒绝、答案校验 --------------------------------------------
await claimsFor(memberId, memberSession);
row = await call(
  'select public.submit_survey_response($1, $2::jsonb) as id',
  [surveyId, JSON.stringify(goodAnswers)]);
assert.ok(Number(row.id) > 0, 'response id returned');
row = await asOwner(
  'select member_id, dedup_key from public.survey_responses where survey_id = $1',
  [surveyId]);
assert.equal(row.member_id, memberId, 'non-anonymous stores member id');
assert.ok(row.dedup_key && row.dedup_key.length === 64, 'dedup key is sha256 hex');
await expectMessage(
  'select public.submit_survey_response($1, $2::jsonb)',
  [surveyId, JSON.stringify(goodAnswers)],
  '22023', 'already submitted', 'duplicate submit rejected');
await claimsFor(aliceId, aliceSession);
await expectMessage(
  'select public.submit_survey_response($1, $2::jsonb)',
  [surveyId, JSON.stringify({ ...goodAnswers, q4: 9 })],
  '22023', 'invalid rating answer', 'rating above max rejected');
await expectMessage(
  'select public.submit_survey_response($1, $2::jsonb)',
  [surveyId, JSON.stringify({ q1: '蓝' })],
  '22023', 'missing answer', 'missing answers rejected');
await expectMessage(
  'select public.submit_survey_response($1, $2::jsonb)',
  [surveyId, JSON.stringify({ ...goodAnswers, q2: ['苹果', '西瓜'] })],
  '22023', 'invalid multiple choice answer', 'option outside list rejected');
row = await call(
  'select public.submit_survey_response($1, $2::jsonb) as id',
  [surveyId, JSON.stringify({ ...goodAnswers, q1: '红', q4: 5, q5: ['丙', '乙', '甲'] })]);
assert.ok(Number(row.id) > 0, 'second member submits');
console.log('PASS submit: success, duplicate rejected, invalid answers rejected');

// ---- 匿名：不记成员 id，但每人限答一次 ------------------------------------------
await claimsFor(aliceId, aliceSession);
row = await call(
  'select public.submit_survey_response($1, $2::jsonb) as id',
  [voteId, JSON.stringify({ v1: '方案A' })]);
await claimsFor(bobId, bobSession);
row = await call(
  'select public.submit_survey_response($1, $2::jsonb) as id',
  [voteId, JSON.stringify({ v1: '方案B' })]);
row = await asOwner(
  `select count(*)::int as n, count(member_id)::int as with_member,
          count(distinct dedup_key)::int as keys
     from public.survey_responses where survey_id = $1`, [voteId]);
assert.equal(row.n, 2, 'two anonymous responses');
assert.equal(row.with_member, 0, 'anonymous responses store no member id');
assert.equal(row.keys, 2, 'distinct dedup keys per member');
await expectMessage(
  'select public.submit_survey_response($1, $2::jsonb)',
  [voteId, JSON.stringify({ v1: '方案A' })],
  '22023', 'already submitted', 'anonymous duplicate rejected via dedup key');
console.log('PASS anonymous submit stores no member id and still limits one per member');

// ---- 过期拒绝 ------------------------------------------------------------------
await db.query('reset role');
await db.exec(
  `update public.surveys set ends_at = now() - interval '1 hour' where id = ${expiringId}`);
await db.query('set role authenticated');
await claimsFor(memberId, memberSession);
await expectMessage(
  'select public.submit_survey_response($1, $2::jsonb)',
  [expiringId, JSON.stringify({ v1: '方案A' })],
  '22023', 'survey expired', 'expired survey rejects submit');
console.log('PASS expired survey rejects submit');

// ---- 统计：进行中不对成员公示、无成员 id、聚合正确 ------------------------------
await claimsFor(memberId, memberSession);
await expectMessage('select public.survey_results($1)', [surveyId],
  '42501', 'results not published', 'open survey results hidden from members');
await claimsFor(adminId, adminSession);
row = await call('select public.survey_results($1) as doc', [surveyId]);
const doc = row.doc;
assert.equal(doc.total_responses, 2, 'two responses counted');
assert.ok(!JSON.stringify(doc).includes(memberId), 'results contain no member id');
assert.ok(!JSON.stringify(doc).includes(aliceId), 'results contain no second member id');
const q1 = doc.questions.find((q) => q.id === 'q1');
assert.deepEqual(
  q1.distribution.map((d) => [d.option, d.count]),
  [['红', 1], ['蓝', 1], ['绿', 0]], 'single choice distribution');
const q2 = doc.questions.find((q) => q.id === 'q2');
assert.deepEqual(
  q2.distribution.map((d) => [d.option, d.count]),
  [['苹果', 2], ['香蕉', 0], ['橙子', 2]], 'multiple choice distribution');
const q4 = doc.questions.find((q) => q.id === 'q4');
assert.equal(q4.average, 4.5, 'rating average');
assert.deepEqual(
  q4.distribution.map((d) => [d.value, d.count]),
  [[1, 0], [2, 0], [3, 0], [4, 1], [5, 1]], 'rating distribution');
const q5 = doc.questions.find((q) => q.id === 'q5');
const rankB = q5.distribution.find((d) => d.option === '乙');
assert.equal(rankB.average_rank, 1.5, 'ranking average rank');
assert.equal(rankB.first_place_count, 1, 'ranking first place count');
const q3 = doc.questions.find((q) => q.id === 'q3');
assert.equal(q3.answered_count, 2, 'text question returns count only');
assert.ok(!JSON.stringify(doc).includes('编造的填空答案'), 'text answers are never returned');
console.log('PASS survey_results: gated while open, no member ids, aggregates correct');

// ---- 投票统计 ------------------------------------------------------------------
row = await call('select public.survey_results($1) as doc', [voteId]);
assert.equal(row.doc.total_responses, 2, 'vote has two responses');
assert.deepEqual(
  row.doc.questions[0].distribution.map((d) => [d.option, d.count]),
  [['方案A', 1], ['方案B', 1]], 'vote distribution');
console.log('PASS vote results aggregate correctly');

// ---- 改问卷：已截止不可改、有提交后不可改问题、状态流转 --------------------------
await claimsFor(adminId, adminSession);
row = await call(
  'select public.update_survey($1, $2, null, null, null, null, null, false, $3) as ok',
  [surveyId, '改名后的问卷', 'closed']);
assert.equal(row.ok, true, 'open -> closed allowed');
await expectMessage(
  'select public.update_survey($1, $2, null, null, null, null, null, false, null)',
  [surveyId, '再改'], '22023', 'closed survey cannot be changed', 'closed survey immutable');
await expectMessage(
  'select public.update_survey($1, null, null, $2::jsonb, null, null, null, false, null)',
  [voteId, JSON.stringify(voteQuestions)],
  '22023', 'questions cannot be changed after responses', 'questions locked after responses');
await expectMessage(
  'select public.update_survey($1, null, null, null, null, null, null, false, $2)',
  [voteId, 'draft'], '22023', 'invalid status transition', 'open -> draft rejected');
row = await call(
  'select public.update_survey($1, null, null, null, null, null, null, false, $2) as ok',
  [draftId, 'open']);
assert.equal(row.ok, true, 'draft -> open allowed');
await claimsFor(memberId, memberSession);
await expectCode(
  'select public.update_survey($1, $2, null, null, null, null, null, false, null)',
  [voteId, '成员改'], '42501', 'member update rejected');
console.log('PASS update_survey guards: closed immutable, questions locked, transitions');

// ---- 已截止后成员可看统计 --------------------------------------------------------
await claimsFor(memberId, memberSession);
row = await call('select public.survey_results($1) as doc', [surveyId]);
assert.equal(row.doc.status, 'closed', 'closed survey results public to members');
assert.equal(row.doc.total_responses, 2, 'closed results still aggregate only');
console.log('PASS closed survey results are public to members');

// ---- 到期自动截止：只许 service_role ---------------------------------------------
await claimsFor(memberId, memberSession);
await expectCode('select public.close_expired_surveys()', [], '42501', 'member cannot close');
await db.query('set role service_role');
row = await call('select public.close_expired_surveys() as n');
assert.equal(row.n, 1, 'one expired survey closed');
row = await asOwner('select status from public.surveys where id = $1', [expiringId]);
assert.equal(row.status, 'closed', 'expired survey is now closed');
await db.query('set role service_role');
row = await call('select public.close_expired_surveys() as n');
assert.equal(row.n, 0, 'second tick closes nothing');
await db.query('set role authenticated');
console.log('PASS close_expired_surveys: service_role only, idempotent');

// ---- 定向受众（工单 #72）：只发给某一个人或几个人 ------------------------------
await claimsFor(adminId, adminSession);
const ghostId = '77777777-7777-4777-8777-777777777777';
await expectMessage(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7, $8::uuid[])`,
  ['定向不存在的人', '', JSON.stringify(voteQuestions), 'vote', false, null, 'open', [ghostId]],
  '22023', 'target member not found', 'unknown target rejected');
await expectMessage(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7, $8::uuid[])`,
  ['定向空名单', '', JSON.stringify(voteQuestions), 'vote', false, null, 'open', []],
  '22023', 'target list must not be empty', 'empty target list rejected');
const tooMany = Array.from({ length: 101 }, (_, i) =>
  `88888888-8888-4888-8888-${String(i).padStart(12, '0')}`);
await expectMessage(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7, $8::uuid[])`,
  ['定向超限', '', JSON.stringify(voteQuestions), 'vote', false, null, 'open', tooMany],
  '22023', 'target list must contain at most 100 members', 'more than 100 targets rejected');
row = await call(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7, $8::uuid[]) as id`,
  ['只给 Alice 和 Bob 的投票', '', JSON.stringify(voteQuestions), 'vote', false, null, 'open',
   [aliceId, bobId, aliceId]]);
const targetedId = Number(row.id);
assert.ok(targetedId > 0, 'targeted survey id returned');

// 名单外成员：列表看不到、详情报不存在、提交报不存在、结果不公示。
await claimsFor(memberId, memberSession);
row = await call('select public.list_surveys() as doc');
assert.ok(!row.doc.surveys.some((s) => s.id === targetedId), 'targeted survey hidden from non-target member');
await expectMessage('select public.get_survey($1)', [targetedId],
  '22023', 'survey not found', 'targeted detail hidden from non-target member');
await expectMessage(
  'select public.submit_survey_response($1, $2::jsonb)',
  [targetedId, JSON.stringify({ v1: '方案A' })],
  '22023', 'survey not found', 'non-target member cannot submit');
await expectMessage('select public.survey_results($1)', [targetedId],
  '42501', 'results not published', 'non-target member cannot see results');
// 老问卷不受影响：全体成员，target_count 为 0。
assert.equal(
  row.doc.surveys.find((s) => s.id === surveyId).target_count, 0, 'untargeted survey has target_count 0');

// 名单内成员：看得到，只返人数不返名单 id；提交成功。
await claimsFor(aliceId, aliceSession);
row = await call('select public.list_surveys() as doc');
const targetedRow = row.doc.surveys.find((s) => s.id === targetedId);
assert.ok(targetedRow, 'targeted survey listed for target member');
assert.equal(targetedRow.target_count, 2, 'duplicate target ids are deduped to 2');
assert.ok(!JSON.stringify(row.doc).includes(aliceId), 'member list never exposes target ids');
assert.ok(!JSON.stringify(row.doc).includes(bobId), 'member list never exposes target ids');
row = await call('select public.get_survey($1) as doc', [targetedId]);
assert.equal(row.doc.target_count, 2, 'detail returns target_count');
assert.ok(!JSON.stringify(row.doc).includes(aliceId), 'detail never exposes target ids');
row = await call(
  'select public.submit_survey_response($1, $2::jsonb) as id',
  [targetedId, JSON.stringify({ v1: '方案A' })]);
assert.ok(Number(row.id) > 0, 'target member submits');
await claimsFor(bobId, bobSession);
row = await call(
  'select public.submit_survey_response($1, $2::jsonb) as id',
  [targetedId, JSON.stringify({ v1: '方案B' })]);
assert.ok(Number(row.id) > 0, 'second target member submits');

// 管理员列表返名单 id；已有提交后减人被拦，加人放行，无提交的人可减。
await claimsFor(adminId, adminSession);
row = await call('select public.admin_list_surveys() as doc');
const adminTargeted = row.doc.surveys.find((s) => s.id === targetedId);
assert.deepEqual(adminTargeted.target_user_ids.sort(), [aliceId, bobId].sort(), 'admin list returns target ids');
assert.equal(adminTargeted.target_count, 2, 'admin list returns target_count');
await expectMessage(
  'select public.update_survey($1, null, null, null, null, null, null, false, null, $2::uuid[], false)',
  [targetedId, [aliceId]],
  '22023', 'target with responses cannot be removed', 'removing a submitted target is rejected');
row = await call(
  'select public.update_survey($1, null, null, null, null, null, null, false, null, $2::uuid[], false) as ok',
  [targetedId, [aliceId, bobId, carolId]]);
assert.equal(row.ok, true, 'adding a target after responses is allowed');
row = await call(
  'select public.update_survey($1, null, null, null, null, null, null, false, null, $2::uuid[], false) as ok',
  [targetedId, [aliceId, bobId]]);
assert.equal(row.ok, true, 'removing a target without responses is allowed');
row = await call(
  'select public.update_survey($1, null, null, null, null, null, null, false, null, null, true) as ok',
  [targetedId]);
assert.equal(row.ok, true, 'clearing targets back to all members is allowed');
await claimsFor(memberId, memberSession);
row = await call('select public.list_surveys() as doc');
assert.ok(row.doc.surveys.some((s) => s.id === targetedId), 'cleared survey visible to all members again');
console.log('PASS targeted surveys: hidden from non-targets, add-only after responses, admin sees ids');

// ---- 定向问卷截止后：只向名单内成员公示结果 -------------------------------------
await claimsFor(adminId, adminSession);
row = await call(
  `select public.create_survey($1, $2, $3::jsonb, $4, $5, $6, $7, $8::uuid[]) as id`,
  ['只给 Alice 的问卷', '', JSON.stringify(voteQuestions), 'vote', false, null, 'open', [aliceId]]);
const targetedClosedId = Number(row.id);
row = await call(
  'select public.update_survey($1, null, null, null, null, null, null, false, $2) as ok',
  [targetedClosedId, 'closed']);
assert.equal(row.ok, true, 'targeted survey closed');
await claimsFor(memberId, memberSession);
await expectMessage('select public.survey_results($1)', [targetedClosedId],
  '42501', 'results not published', 'closed targeted results hidden from non-target member');
await claimsFor(aliceId, aliceSession);
row = await call('select public.survey_results($1) as doc', [targetedClosedId]);
assert.equal(row.doc.total_responses, 0, 'target member sees closed targeted results');
console.log('PASS closed targeted survey results are public only to targets');

console.log('ALL SURVEY TESTS PASSED');
