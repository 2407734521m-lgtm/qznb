import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

// 扫码登录迁移的离线测试：PGlite，不连网、不碰生产库、不含真实凭证。
// 覆盖：表 + RLS + 零客户端授权、RPC 全流程（建请求→查状态→批准→
// 兑换一次即删）、错码/错 challenge 不烧码、过期与限流、过期清理。
const root = new URL('../', import.meta.url);
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;`);

const migration = 'supabase/migrations/20261231023000_qr_login_requests.sql';
await db.exec(readFileSync(new URL(migration, root), 'utf8'));
console.log('PASS ' + migration);

function assert(value, message = 'assertion failed') {
  if (!value) throw new Error(message);
}
function equal(a, b) {
  assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`);
}
async function rpc(name, args) {
  const placeholders = args.map((_, i) => `$${i + 1}`).join(',');
  const { rows } = await db.query(`select ${name}(${placeholders}) as r`, args);
  return rows[0].r;
}

const IP_HASH = 'a'.repeat(64);
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const WRONG_CHALLENGE = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const AUTH_CODE = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const REFRESH_TOKEN = 'test-refresh-token-value';

// 1. 表存在、RLS 开着、anon/authenticated 在表上零授权。
{
  const { rows } = await db.query(
    `select relrowsecurity from pg_class where relname = 'qr_login_requests'`,
  );
  equal(rows[0].relrowsecurity, true);
  const grants = await db.query(
    `select grantee from information_schema.role_table_grants
      where table_name = 'qr_login_requests'
      and grantee in ('anon', 'authenticated')`,
  );
  equal(grants.rows.length, 0);
  const funcs = await db.query(
    `select routine_name from information_schema.routine_privileges
      where routine_schema = 'public'
      and routine_name like 'qr_login_%'
      and grantee in ('anon', 'authenticated')`,
  );
  equal(funcs.rows.length, 0);
  console.log('PASS rls + zero client grants');
}

// RPC 走 service_role 身份调用（函数本身是 SECURITY DEFINER）。
await db.exec('set role service_role');

// 2. 全流程：建请求 → pending → 批准 → 兑换成功 → 再兑就失效。
const created = await rpc('qr_login_create', [IP_HASH, CHALLENGE]);
assert(created.ok === true, 'create should succeed');
assert(typeof created.req_id === 'string' && created.req_id.length === 36, 'req_id should be uuid');
equal(created.expires_in, 120);
const reqId = created.req_id;
{
  const st = await rpc('qr_login_status', [reqId]);
  equal(st.ok, true);
  equal(st.status, 'pending');
  assert(st.expires_in > 0 && st.expires_in <= 120, 'expires_in should count down');
}
{
  const bad = await rpc('qr_login_create', [IP_HASH, 'short']);
  equal(bad, { ok: false, code: 'invalid_request' });
  const unknown = await rpc('qr_login_status', ['33333333-3333-4333-8333-333333333333']);
  equal(unknown, { ok: false, code: 'invalid_request' });
}
equal(await rpc('qr_login_approve', [reqId, USER_ID, AUTH_CODE, REFRESH_TOKEN]), true);
{
  const st = await rpc('qr_login_status', [reqId]);
  equal(st.status, 'approved');
  equal(st.auth_code, AUTH_CODE);
}
// 错 challenge 不烧码：兑换失败后请求还在，正确的能继续兑。
{
  const wrong = await rpc('qr_login_exchange', [reqId, AUTH_CODE, WRONG_CHALLENGE]);
  equal(wrong, { ok: false, code: 'invalid_request' });
  const st = await rpc('qr_login_status', [reqId]);
  equal(st.status, 'approved');
}
{
  const exchanged = await rpc('qr_login_exchange', [reqId, AUTH_CODE, CHALLENGE]);
  equal(exchanged, { ok: true, refresh_token: REFRESH_TOKEN });
}
{
  const again = await rpc('qr_login_exchange', [reqId, AUTH_CODE, CHALLENGE]);
  equal(again, { ok: false, code: 'invalid_request' });
  const st = await rpc('qr_login_status', [reqId]);
  equal(st, { ok: false, code: 'invalid_request' });
}
console.log('PASS full flow: create -> approve -> exchange once');

// 3. 拒绝：pending 能拒，拒完不能再批也不能兑。
{
  const c2 = await rpc('qr_login_create', [IP_HASH, CHALLENGE]);
  const id2 = c2.req_id;
  equal(await rpc('qr_login_deny', [id2, USER_ID]), true);
  const st = await rpc('qr_login_status', [id2]);
  equal(st.status, 'denied');
  equal(await rpc('qr_login_approve', [id2, USER_ID, AUTH_CODE, REFRESH_TOKEN]), false);
  equal(await rpc('qr_login_exchange', [id2, AUTH_CODE, CHALLENGE]), { ok: false, code: 'invalid_request' });
}
console.log('PASS deny flow');

// 4. 过期：直接插一行已过期的 pending，status 标 expired、批准失败。
// 直接写表要走超管身份（service_role 本来就没有表权限，这是设计如此）。
{
  await db.exec('reset role');
  await db.query(
    `insert into public.qr_login_requests (id, code_challenge, ip_hash, expires_at)
     values ('44444444-4444-4444-8444-444444444444', $1, $2, now() - interval '1 minute')`,
    [CHALLENGE, IP_HASH],
  );
  await db.exec('set role service_role');
  const st = await rpc('qr_login_status', ['44444444-4444-4444-8444-444444444444']);
  equal(st.status, 'expired');
  equal(await rpc('qr_login_approve', ['44444444-4444-4444-8444-444444444444', USER_ID, AUTH_CODE, REFRESH_TOKEN]), false);
}
console.log('PASS expiry handling');

// 5. 限流：同一 IP 哈希 1 小时内第 11 个建请求被拦（前面已建 3 个，用新哈希重数）。
{
  const hash2 = 'b'.repeat(64);
  for (let i = 0; i < 10; i++) {
    const c = await rpc('qr_login_create', [hash2, CHALLENGE]);
    assert(c.ok === true, `create ${i + 1} should succeed`);
  }
  const limited = await rpc('qr_login_create', [hash2, CHALLENGE]);
  equal(limited, { ok: false, code: 'rate_limited' });
}
console.log('PASS rate limit 10/hour per ip hash');

// 6. 过期清理：清掉过期行（第 4 步那行 + 别的），返回清掉的行数。
{
  const purged = await rpc('purge_expired_qr_login_requests', []);
  assert(typeof purged === 'number' && purged >= 1, 'purge should delete expired rows');
  await db.exec('reset role');
  const { rows } = await db.query(
    `select count(*)::int as n from public.qr_login_requests where expires_at < now()`,
  );
  equal(rows[0].n, 0);
}
console.log('PASS purge_expired_qr_login_requests');

await db.exec('reset role');
console.log('PostgreSQL: ' + (await db.query('select version()')).rows[0].version);
await db.close();
