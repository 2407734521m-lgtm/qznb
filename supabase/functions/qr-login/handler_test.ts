import { clientIp, handleRequest } from './handler.ts';

function assert(value: unknown, message = 'assertion failed'): asserts value {
  if (!value) throw new Error(message);
}
function equal(a: unknown, b: unknown) {
  assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} != ${JSON.stringify(b)}`);
}

Deno.env.set('SUPABASE_URL', 'https://login-test.example');
Deno.env.set('SUPABASE_ANON_KEY', 'test-anon');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test-service');

const REQ_ID = '11111111-1111-4111-8111-111111111111';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const AUTH_CODE = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

function request(action: string, body: Record<string, unknown> = {}, opts: { ip?: string | null; bearer?: string } = {}) {
  return new Request('https://edge.example/qr-login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.ip === undefined ? { 'cf-connecting-ip': '203.0.113.1' } : opts.ip ? { 'cf-connecting-ip': opts.ip } : {}),
      ...(opts.bearer ? { Authorization: `Bearer ${opts.bearer}` } : {}),
    },
    body: JSON.stringify({ action, ...body }),
  });
}

function mock(options: {
  create?: unknown;
  status?: unknown;
  approve?: boolean;
  exchange?: unknown;
  rpcError?: boolean;
  authDenied?: boolean;
} = {}) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ path, body });
    let data: unknown;
    let status = 200;
    if (options.rpcError && path.includes('/rpc/')) {
      status = 500;
      data = { message: 'db unavailable' };
    } else if (path.endsWith('/rpc/qr_login_create')) {
      data = options.create ?? { ok: true, req_id: REQ_ID, expires_in: 120 };
    } else if (path.endsWith('/rpc/qr_login_status')) {
      data = options.status ?? { ok: true, status: 'pending', expires_in: 110 };
    } else if (path.endsWith('/rpc/qr_login_approve')) {
      data = options.approve ?? true;
    } else if (path.endsWith('/rpc/qr_login_deny')) {
      data = true;
    } else if (path.endsWith('/rpc/qr_login_exchange')) {
      data = options.exchange ?? { ok: true, refresh_token: 'test-refresh-token' };
    } else if (path.endsWith('/auth/v1/user')) {
      status = options.authDenied ? 401 : 200;
      data = options.authDenied ? { message: 'invalid JWT' } : { id: '22222222-2222-4222-8222-222222222222' };
    } else throw new Error(`Unexpected request: ${path}`);
    return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, fetcher };
}

Deno.test('create 成功返回请求 id；challenge 格式不对直接 400，不碰数据库', async () => {
  const { calls, fetcher } = mock();
  const res = await handleRequest(request('create', { code_challenge: CHALLENGE }), fetcher);
  equal(await res.json(), { ok: true, req_id: REQ_ID, expires_in: 120 });
  equal(calls.length, 1);
  assert(calls[0].path.endsWith('/rpc/qr_login_create'));
  assert(/^[0-9a-f]{64}$/.test(String(calls[0].body.p_ip_hash)));
  equal(calls[0].body.p_code_challenge, CHALLENGE);

  const bad = mock();
  const badRes = await handleRequest(request('create', { code_challenge: 'short' }), bad.fetcher);
  equal(badRes.status, 400);
  equal(bad.calls.length, 0);
});

Deno.test('create 没有可信 IP 时失败关闭，不建请求', async () => {
  const { calls, fetcher } = mock();
  const res = await handleRequest(request('create', { code_challenge: CHALLENGE }, { ip: null }), fetcher);
  equal(res.status, 503);
  equal(calls.length, 0);
});

Deno.test('create 限流原样透传，不编新错误码', async () => {
  const { fetcher } = mock({ create: { ok: false, code: 'rate_limited' } });
  equal(await (await handleRequest(request('create', { code_challenge: CHALLENGE }), fetcher)).json(), { ok: false, code: 'rate_limited' });
});

Deno.test('status 只认 uuid；approved 原样带回授权码', async () => {
  const { fetcher } = mock({ status: { ok: true, status: 'approved', auth_code: AUTH_CODE, expires_in: 90 } });
  equal(
    await (await handleRequest(request('status', { req_id: REQ_ID }), fetcher)).json(),
    { ok: true, status: 'approved', auth_code: AUTH_CODE, expires_in: 90 },
  );
  const bad = mock();
  equal((await handleRequest(request('status', { req_id: 'bogus' }), bad.fetcher)).status, 400);
  equal(bad.calls.length, 0);
});

Deno.test('approve 认 bearer 身份、不认 body 里的 user_id；授权码是 43 位随机值', async () => {
  const { calls, fetcher } = mock();
  const res = await handleRequest(
    request('approve', { req_id: REQ_ID, refresh_token: 'test-refresh-token', user_id: 'attacker-chosen' }, { bearer: 'test-user-jwt' }),
    fetcher,
  );
  const body = await res.json();
  equal(body, { ok: true });
  const approve = calls.find((c) => c.path.endsWith('/rpc/qr_login_approve'))!;
  equal(approve.body.p_user_id, '22222222-2222-4222-8222-222222222222');
  assert(!('user_id' in approve.body) || approve.body.p_user_id !== 'attacker-chosen');
  assert(/^[A-Za-z0-9_-]{43}$/.test(String(approve.body.p_auth_code)));
  assert(!JSON.stringify(body).includes(String(approve.body.p_auth_code)));
});

Deno.test('approve 未登录或已过期的请求都拒绝，且不泄露请求是否存在', async () => {
  const noBearer = mock();
  equal((await (await handleRequest(request('approve', { req_id: REQ_ID, refresh_token: 'test-refresh-token' }), noBearer.fetcher)).json()).code, 'invalid_credentials');
  assert(!noBearer.calls.some((c) => c.path.includes('/rpc/')));
  const denied = mock({ authDenied: true });
  equal((await (await handleRequest(request('approve', { req_id: REQ_ID, refresh_token: 'test-refresh-token' }, { bearer: 'bogus' }), denied.fetcher)).json()).code, 'invalid_credentials');
  const stale = mock({ approve: false });
  equal((await (await handleRequest(request('approve', { req_id: REQ_ID, refresh_token: 'test-refresh-token' }, { bearer: 'test-user-jwt' }), stale.fetcher)).json()).code, 'invalid_request');
});

Deno.test('deny 永远回通用成功，不区分请求状态', async () => {
  const { fetcher } = mock();
  equal(
    await (await handleRequest(request('deny', { req_id: REQ_ID }, { bearer: 'test-user-jwt' }), fetcher)).json(),
    { ok: true },
  );
});

Deno.test('exchange 校验三项齐全才调 RPC；成功回 refresh_token', async () => {
  const { calls, fetcher } = mock();
  const res = await handleRequest(request('exchange', { req_id: REQ_ID, auth_code: AUTH_CODE, code_challenge: CHALLENGE }), fetcher);
  equal(await res.json(), { ok: true, refresh_token: 'test-refresh-token' });
  equal(calls.length, 1);
  equal(calls[0].body, { p_req_id: REQ_ID, p_auth_code: AUTH_CODE, p_code_challenge: CHALLENGE });
  const bad = mock();
  equal((await handleRequest(request('exchange', { req_id: REQ_ID, auth_code: 'short', code_challenge: CHALLENGE }), bad.fetcher)).status, 400);
  equal(bad.calls.length, 0);
});

Deno.test('exchange 失败原样透传；数据库报错统一 503', async () => {
  const failed = mock({ exchange: { ok: false, code: 'invalid_request' } });
  equal(await (await handleRequest(request('exchange', { req_id: REQ_ID, auth_code: AUTH_CODE, code_challenge: CHALLENGE }), failed.fetcher)).json(), { ok: false, code: 'invalid_request' });
  const broken = mock({ rpcError: true });
  const res = await handleRequest(request('status', { req_id: REQ_ID }), broken.fetcher);
  equal(res.status, 503);
  equal(await res.json(), { ok: false, code: 'unavailable' });
});

Deno.test('IP 提取与 username-login 一致：优先 CF，拒绝畸形值', () => {
  equal(clientIp(new Request('https://test', { headers: { 'cf-connecting-ip': '203.0.113.1', 'x-forwarded-for': '198.51.100.1' } })), '203.0.113.1');
  equal(clientIp(new Request('https://test', { headers: { 'x-forwarded-for': '198.51.100.1, 192.0.2.1' } })), '198.51.100.1');
  equal(clientIp(new Request('https://test', { headers: { 'cf-connecting-ip': '999.1.1.1' } })), null);
});
