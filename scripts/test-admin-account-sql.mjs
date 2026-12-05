import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

// Disposable local Postgres-compatible fixture; no project credentials or network.
// Covers 20261206004000_admin_account_change.sql: case-insensitive username
// resolution, own-account snapshot gating, username change gates, and the
// service-role session revocation used after password changes.
const root = new URL('../', import.meta.url);
const db = new PGlite();
const adminId = '11111111-1111-4111-8111-111111111111';
const adminSessionA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const adminSessionB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const secondAdminId = '33333333-3333-4333-8333-333333333333';
const secondAdminSession = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const memberId = '22222222-2222-4222-8222-222222222222';
const memberSession = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const dupId = '44444444-4444-4444-8444-444444444444';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema extensions;
  create function extensions.gen_salt(text, integer) returns text
    language sql immutable as $$ select 'test-salt'::text $$;
  create function extensions.crypt(text, text) returns text
    language sql immutable as $$ select split_part($2, ':', 1) || ':' || $1 $$;

  create table auth.users(id uuid primary key, email text);
  create table auth.sessions(
    id uuid primary key,
    user_id uuid not null references auth.users(id) on delete cascade
  );
  insert into auth.users values
    ('${adminId}', 'admin@qq.com'),
    ('${secondAdminId}', 'second@qq.com'),
    ('${memberId}', 'member@qq.com'),
    ('${dupId}', 'dup@qq.com');
  insert into auth.sessions values
    ('${adminSessionA}', '${adminId}'),
    ('${adminSessionB}', '${adminId}'),
    ('${secondAdminSession}', '${secondAdminId}'),
    ('${memberSession}', '${memberId}');

  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid
  $$;
  create table public.profiles(id uuid primary key, username text not null, role text not null, display_name text);
  insert into public.profiles values
    ('${adminId}', 'qianzhi', 'super_admin', '千栀'),
    ('${secondAdminId}', '千', 'super_admin', '千'),
    ('${memberId}', 'member1', 'member', '同学'),
    ('${dupId}', '千', 'member', '重名');
  create table public.profile_emails(profile_id uuid not null, email text not null);
  insert into public.profile_emails values
    ('${adminId}', 'admin@qq.com'),
    ('${secondAdminId}', 'second@qq.com'),
    ('${memberId}', 'member@qq.com'),
    ('${dupId}', 'dup@qq.com');
  grant usage on schema auth to authenticated, service_role;
  grant execute on function auth.jwt(), auth.uid() to authenticated, service_role;
  grant select on public.profiles to authenticated, service_role;
`);

for (const file of [
  'supabase/migrations/20261114150000_admin_totp_mfa_gate.sql',
  'supabase/migrations/20261115030000_admin_password_only_login.sql',
  'supabase/migrations/20261115030500_admin_secondary_pin_gate.sql',
  'supabase/migrations/20261206004000_admin_account_change.sql',
]) {
  await db.exec(readFileSync(new URL(file, root), 'utf8'));
  console.log(`PASS ${file}`);
}

async function claimsFor(sub, sessionId) {
  const claims = { sub, role: 'authenticated', session_id: sessionId, aal: 'aal1' };
  await db.query('select set_config($1, $2, false)', [
    'request.jwt.claims',
    JSON.stringify(claims),
  ]);
}

await db.exec('set role authenticated;');
await claimsFor(adminId, adminSessionA);

let result = await db.query("select public.resolve_login_email('qianzhi') as email");
assert.equal(result.rows[0].email, 'admin@qq.com', 'qianzhi resolves to the admin login email');
result = await db.query("select public.resolve_login_email('QIANZHI') as email");
assert.equal(result.rows[0].email, 'admin@qq.com', 'username resolution is case-insensitive');
result = await db.query("select public.resolve_login_email('  qianzhi  ') as email");
assert.equal(result.rows[0].email, 'admin@qq.com', 'username resolution trims whitespace');
result = await db.query("select public.resolve_login_email('千') as email");
assert.equal(result.rows[0].email, null, 'a username shared by two profiles still resolves to NULL');
result = await db.query("select public.resolve_login_email('nobody') as email");
assert.equal(result.rows[0].email, null, 'unknown usernames resolve to NULL');
console.log('PASS username resolution is case-insensitive and duplicate-safe');

result = await db.query('select * from public.admin_own_account()');
assert.equal(result.rows.length, 0, 'own account stays hidden before PIN verification');
result = await db.query("select public.admin_change_own_username('qianzhi2', '482916') as status");
assert.equal(result.rows[0].status, 'not_admin', 'username change requires a PIN-verified admin session');

result = await db.query("select public.admin_set_secondary_password('482916') as created");
assert.equal(result.rows[0].created, true);
result = await db.query("select public.admin_verify_secondary_password('482916') as verified");
assert.equal(result.rows[0].verified, true);

result = await db.query('select * from public.admin_own_account()');
assert.equal(result.rows.length, 1, 'PIN-verified admin can read the own account snapshot');
assert.equal(result.rows[0].username, 'qianzhi');
assert.equal(result.rows[0].email, 'admin@qq.com');
assert.equal(result.rows[0].role, 'super_admin');
console.log('PASS own account snapshot is gated by PIN verification');

for (const [name, why] of [
  ['a', 'one-character usernames are invalid'],
  ['has space', 'usernames with whitespace are invalid'],
  ['x@y', 'usernames with @ are invalid'],
  ['abcdefghijklmnopqrstu', 'usernames over 20 characters are invalid'],
]) {
  result = await db.query('select public.admin_change_own_username($1, $2) as status', [name, '482916']);
  assert.equal(result.rows[0].status, 'invalid', why);
}
result = await db.query("select public.admin_change_own_username('QIANZHI', '482916') as status");
assert.equal(result.rows[0].status, 'same', 'renaming to the current username (any case) is a no-op status');
result = await db.query("select public.admin_change_own_username('Member1', '482916') as status");
assert.equal(result.rows[0].status, 'taken', 'case-insensitive duplicate usernames are rejected');
result = await db.query("select public.admin_change_own_username('千', '482916') as status");
assert.equal(result.rows[0].status, 'invalid', 'one-character names hit the format gate before the taken check');
result = await db.query("select public.admin_change_own_username('member1', '482916') as status");
assert.equal(result.rows[0].status, 'taken', 'existing usernames are rejected');
result = await db.query("select public.admin_change_own_username('qianzhi2', '000000') as status");
assert.equal(result.rows[0].status, 'pin_failed', 'username change requires a fresh correct PIN');
result = await db.query('select * from public.admin_own_account()');
assert.equal(result.rows[0].username, 'qianzhi', 'failed attempts must not change the username');
console.log('PASS username change gates reject invalid, same, taken and wrong-PIN attempts');

result = await db.query("select public.admin_change_own_username('qianzhi2', '482916') as status");
assert.equal(result.rows[0].status, 'ok', 'valid rename with fresh PIN succeeds');
result = await db.query('select * from public.admin_own_account()');
assert.equal(result.rows[0].username, 'qianzhi2', 'own account reflects the new username');
result = await db.query("select public.resolve_login_email('qianzhi') as email");
assert.equal(result.rows[0].email, null, 'the old username stops resolving after rename');
result = await db.query("select public.resolve_login_email('Qianzhi2') as email");
assert.equal(result.rows[0].email, 'admin@qq.com', 'the new username resolves case-insensitively');
result = await db.query("select public.admin_change_own_username('qianzhi', '482916') as status");
assert.equal(result.rows[0].status, 'ok', 'renaming back succeeds');
console.log('PASS username rename takes effect for login resolution immediately');

await claimsFor(memberId, memberSession);
result = await db.query('select * from public.admin_own_account()');
assert.equal(result.rows.length, 0, 'members cannot read the admin account snapshot');
result = await db.query("select public.admin_change_own_username('member2', '482916') as status");
assert.equal(result.rows[0].status, 'not_admin', 'members cannot use the admin username change');
console.log('PASS ordinary members are denied');

await assert.rejects(
  db.query('select public.admin_revoke_other_admin_sessions($1, $2)', [adminId, adminSessionA]),
  /permission denied/i,
  'authenticated callers cannot revoke admin sessions directly'
);
console.log('PASS session revocation is service-role only');

await claimsFor(adminId, adminSessionB);
result = await db.query("select public.admin_verify_secondary_password('482916') as verified");
assert.equal(result.rows[0].verified, true, 'second device verifies its own session');

await db.exec('set role service_role;');
await db.query('select public.admin_revoke_other_admin_sessions($1, $2)', [adminId, adminSessionA]);

await db.exec('reset role;');
result = await db.query('select id from auth.sessions where user_id = $1 order by id', [adminId]);
assert.deepEqual(
  result.rows.map((row) => row.id),
  [adminSessionA],
  'password-change revocation keeps only the current Auth session'
);
result = await db.query(
  'select session_id from private.admin_secondary_verified_sessions where user_id = $1',
  [adminId]
);
assert.deepEqual(
  result.rows.map((row) => row.session_id),
  [adminSessionA],
  'password-change revocation keeps only the current PIN-verified session'
);
console.log('PASS session revocation keeps the current device and drops the others');

await db.exec('set role anon;');
await assert.rejects(
  db.query('select * from public.admin_own_account()'),
  /permission denied/i,
  'anonymous callers cannot execute the own-account RPC'
);
await assert.rejects(
  db.query("select public.admin_change_own_username('qianzhi2', '482916')"),
  /permission denied/i,
  'anonymous callers cannot execute the username-change RPC'
);
console.log('PASS anonymous callers are denied at the grant level');

await db.close();
