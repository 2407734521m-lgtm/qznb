import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import worker from '../worker/index.mjs';

const origin = 'https://radio.qianzhi.pw';
const REDIRECT_URI = 'pw.qianzhi.musicdl://auth/callback';
// RFC 7636 附录 B 测试向量
const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

const SITE_USER_ID = '11111111-1111-4111-8111-111111111111';
const SITE_EMAIL = 'member@example.test';
const SITE_TOKEN = 'site-access-token';
const REFRESH_TOKEN = 'test-refresh-token-abc';

const TEST_ENV = {
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
  NETEASE_SYNC_KEY: Buffer.alloc(32, 7).toString('base64'),
};

function pkceChallenge(verifier) {
  return createHash('sha256').update(verifier, 'utf8').digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

async function request(path, init, env = TEST_ENV) {
  return worker.fetch(new Request(new URL(path, origin), init), env);
}

async function jsonResponse(response) {
  assert.match(response.headers.get('content-type') || '', /application\/json/i);
  return response.json();
}

function postJson(path, body, extraHeaders = {}) {
  return request(path, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + SITE_TOKEN,
      'content-type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

function validAuthorizeBody(overrides = {}) {
  return {
    client_id: 'musicdl',
    redirect_uri: REDIRECT_URI,
    code_challenge: RFC_CHALLENGE,
    code_challenge_method: 'S256',
    state: 'test-state-1',
    scope: 'musicdl:read',
    refresh_token: REFRESH_TOKEN,
    ...overrides,
  };
}

// 上游 Supabase 替身：按迁移 SQL 的语义模拟 app_auth_issue / app_auth_exchange
//（行级锁取行、未用、未过期、redirect/client 一致、S256 challenge 在库内校验，
// 任一失败返回空行集；成功则置 used_at 并把密文置 NULL 后返回旧密文）。
function installStub() {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const codes = new Map();
  const issueBodies = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    calls.push({ url, init });
    if (url.pathname === '/auth/v1/user') {
      if (init.headers && init.headers.Authorization === 'Bearer ' + SITE_TOKEN) {
        return new Response(JSON.stringify({ id: SITE_USER_ID, email: SITE_EMAIL }), {
          status: 200, headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'invalid_token' }), {
        status: 401, headers: { 'content-type': 'application/json' },
      });
    }
    if (url.pathname === '/rest/v1/rpc/app_auth_issue') {
      const body = JSON.parse(init.body);
      issueBodies.push(body);
      codes.set(body.p_code_hash, {
        user_id: body.p_user_id,
        code_challenge: body.p_code_challenge,
        redirect_uri: body.p_redirect_uri,
        client_id: body.p_client_id,
        state: body.p_state,
        scope: body.p_scope,
        enc_refresh_token: body.p_enc_refresh_token,
        enc_refresh_iv: body.p_enc_refresh_iv,
        expires_at: body.p_expires_at,
        used_at: null,
      });
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/rest/v1/rpc/app_auth_exchange') {
      const body = JSON.parse(init.body);
      const row = codes.get(body.p_code_hash);
      const ok = row
        && !row.used_at
        && new Date(row.expires_at) > new Date()
        && row.redirect_uri === body.p_redirect_uri
        && row.client_id === body.p_client_id
        && row.code_challenge === pkceChallenge(body.p_code_verifier);
      if (!ok) {
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const out = {
        user_id: row.user_id,
        enc_refresh_token: row.enc_refresh_token,
        enc_refresh_iv: row.enc_refresh_iv,
      };
      row.used_at = new Date().toISOString();
      row.enc_refresh_token = null;
      row.enc_refresh_iv = null;
      return new Response(JSON.stringify([out]), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const body = JSON.parse(init.body);
      if (body.refresh_token === REFRESH_TOKEN) {
        return new Response(JSON.stringify({
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
          expires_in: 3600,
          token_type: 'bearer',
          user: { id: SITE_USER_ID, email: SITE_EMAIL },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({ error: 'invalid_grant' }), {
        status: 400, headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error('Unexpected upstream request: ' + url.pathname);
  };
  return { calls, codes, issueBodies, restore() { globalThis.fetch = originalFetch; } };
}

// 先走完 authorize 拿到 code，返回 { code, stub }（调用方负责 restore）。
async function authorizeCode(stub, bodyOverrides = {}) {
  const response = await postJson('/api/dl/authorize', validAuthorizeBody(bodyOverrides));
  if (response.status !== 200) {
    assert.fail('authorize failed: ' + response.status + ' ' + await response.text());
  }
  const data = await jsonResponse(response);
  assert.match(data.code, /^[A-Za-z0-9_-]{43}$/);
  return data.code;
}

test('PKCE RFC 7636 附录 B 测试向量：verifier 推出指定 challenge', () => {
  assert.equal(pkceChallenge(RFC_VERIFIER), RFC_CHALLENGE);
  // 43 位、无垫的 base64url（SHA-256 摘要的编码形态）。
  assert.equal(RFC_CHALLENGE.length, 43);
  assert.match(RFC_CHALLENGE, /^[A-Za-z0-9_-]{43}$/);
});

test('迁移 SQL 在库内做 S256 challenge 校验、只存哈希、无客户端 policy', () => {
  const migrationPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../supabase/migrations/20261212210000_app_auth_codes.sql',
  );
  const sql = readFileSync(migrationPath, 'utf8');
  assert.match(sql, /create table[^;]*public\.app_auth_codes/s);
  assert.match(sql, /code_hash text not null unique/);
  assert.match(sql, /alter table public\.app_auth_codes enable row level security/);
  assert.match(sql, /create index[^;]*app_auth_codes \(expires_at\)/s);
  assert.doesNotMatch(sql, /create policy/i);
  // challenge：SHA-256 → base64 → +/ 换 -_、去 = 垫，与 RFC 7636 附录 B 同式。
  assert.match(sql, /extensions\.digest\(.*'sha256'\)/s);
  assert.match(sql, /translate\(/);
  assert.match(sql, /for update/);
  assert.match(sql, /used_at = pg_catalog\.now\(\)/);
  assert.match(sql, /enc_refresh_token = null/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = ''/);
  assert.match(sql, /grant execute on function public\.app_auth_exchange/);
  assert.match(sql, /revoke all on function public\.app_auth_issue/);
});

test('authorize 成功：回 43 位 code，不过 refresh_token 明文与 code 哈希', async () => {
  const stub = installStub();
  try {
    const response = await postJson('/api/dl/authorize', validAuthorizeBody());
    assert.equal(response.status, 200);
    const data = await jsonResponse(response);
    assert.match(data.code, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(data.expires_in, 600);
    assert.equal(data.token_type, 'authorization_code');
    // 响应体里没有 refresh_token 明文。
    assert.equal(JSON.stringify(data).includes(REFRESH_TOKEN), false);

    assert.equal(stub.issueBodies.length, 1);
    const issued = stub.issueBodies[0];
    assert.equal(issued.p_user_id, SITE_USER_ID);
    assert.equal(issued.p_code_challenge, RFC_CHALLENGE);
    assert.equal(issued.p_redirect_uri, REDIRECT_URI);
    assert.equal(issued.p_client_id, 'musicdl');
    assert.equal(issued.p_state, 'test-state-1');
    assert.equal(issued.p_scope, 'musicdl:read');
    // 只存 SHA-256 hex，不存 code 明文；密文不是明文。
    assert.equal(issued.p_code_hash, sha256Hex(data.code));
    assert.match(issued.p_code_hash, /^[0-9a-f]{64}$/);
    assert.notEqual(issued.p_enc_refresh_token, REFRESH_TOKEN);
    assert.ok(issued.p_enc_refresh_iv);
    const expiresInMs = new Date(issued.p_expires_at) - Date.now();
    assert.ok(expiresInMs > 590_000 && expiresInMs <= 600_000, 'expires_at 不在 600 秒内：' + issued.p_expires_at);
  } finally {
    stub.restore();
  }
});

test('authorize 未登录：无 Bearer 回 401，不走到发码', async () => {
  const stub = installStub();
  try {
    const response = await request('/api/dl/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(validAuthorizeBody()),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await jsonResponse(response), { error: 'SITE_LOGIN_REQUIRED', siteLoggedIn: false });
    assert.equal(stub.issueBodies.length, 0);
  } finally {
    stub.restore();
  }
});

test('authorize 校验：client_id / challenge_method / challenge 长度 / refresh_token 缺失都回 invalid_request', async () => {
  const stub = installStub();
  try {
    const cases = [
      validAuthorizeBody({ client_id: 'other' }),
      validAuthorizeBody({ code_challenge_method: 'plain' }),
      validAuthorizeBody({ code_challenge_method: undefined }),
      validAuthorizeBody({ code_challenge: 'short' }),
      validAuthorizeBody({ code_challenge: 'A'.repeat(44) }),
      validAuthorizeBody({ refresh_token: '' }),
      validAuthorizeBody({ refresh_token: undefined }),
    ];
    for (const body of cases) {
      const response = await postJson('/api/dl/authorize', body);
      assert.equal(response.status, 400, 'body 应被拒：' + JSON.stringify(body));
      assert.deepEqual(await jsonResponse(response), { error: 'invalid_request' });
    }
    assert.equal(stub.issueBodies.length, 0);
  } finally {
    stub.restore();
  }
});

test('authorize state 缺失/空/超长被拒；通过的 state 原样存入', async () => {
  const stub = installStub();
  try {
    for (const bad of [undefined, '', 'x'.repeat(129)]) {
      const body = validAuthorizeBody();
      if (bad === undefined) delete body.state; else body.state = bad;
      const response = await postJson('/api/dl/authorize', body);
      assert.equal(response.status, 400, 'state 应被拒：' + String(bad).slice(0, 20));
      assert.deepEqual(await jsonResponse(response), { error: 'invalid_request' });
    }
    const response = await postJson('/api/dl/authorize', validAuthorizeBody({ state: 'csrf-state-xyz' }));
    assert.equal(response.status, 200);
    assert.equal(stub.issueBodies[0].p_state, 'csrf-state-xyz');
  } finally {
    stub.restore();
  }
});

test('authorize redirect_uri 非白名单回 invalid_redirect_uri', async () => {
  const stub = installStub();
  try {
    for (const uri of ['https://evil.example/callback', 'pw.qianzhi.musicdl://auth/callback/', 'pw.qianzhi.musicdl://auth/callback?x=1']) {
      const response = await postJson('/api/dl/authorize', validAuthorizeBody({ redirect_uri: uri }));
      assert.equal(response.status, 400, 'redirect 应被拒：' + uri);
      assert.deepEqual(await jsonResponse(response), { error: 'invalid_redirect_uri' });
    }
    assert.equal(stub.issueBodies.length, 0);
  } finally {
    stub.restore();
  }
});

test('OPTIONS 预检：authorize 与 exchange 都回 204 且带 CORS 头', async () => {
  for (const pathName of ['/api/dl/authorize', '/api/dl/authorize/exchange']) {
    const response = await request(pathName, {
      method: 'OPTIONS',
      headers: { origin: 'https://qianzhi.pw' },
    });
    assert.equal(response.status, 204, pathName);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://qianzhi.pw');
  }
  // 非白名单 Origin 不带 CORS 头。
  const response = await request('/api/dl/authorize', {
    method: 'OPTIONS',
    headers: { origin: 'https://evil.example' },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
});

test('NETEASE_SYNC_KEY 缺失时 authorize 回 503 server_misconfigured，不吐细节', async () => {
  const stub = installStub();
  try {
    const noKeyEnv = { SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key' };
    const bad = await request('/api/dl/authorize', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + SITE_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify(validAuthorizeBody()),
    }, noKeyEnv);
    assert.equal(bad.status, 503);
    assert.deepEqual(await jsonResponse(bad), { error: 'server_misconfigured' });
  } finally {
    stub.restore();
  }
});

test('exchange 成功：RFC 向量全程走通，回新会话，密文一次即焚', async () => {
  const stub = installStub();
  try {
    const code = await authorizeCode(stub);
    const response = await postJson('/api/dl/authorize/exchange', {
      code,
      code_verifier: RFC_VERIFIER,
      redirect_uri: REDIRECT_URI,
      client_id: 'musicdl',
    });
    assert.equal(response.status, 200);
    const data = await jsonResponse(response);
    assert.equal(data.access_token, 'new-access-token');
    assert.equal(data.refresh_token, 'new-refresh-token');
    assert.equal(data.expires_in, 3600);
    assert.deepEqual(data.user, { id: SITE_USER_ID, email: SITE_EMAIL });
    // 密文已在换码时置 NULL。
    const row = stub.codes.get(sha256Hex(code));
    assert.ok(row.used_at);
    assert.equal(row.enc_refresh_token, null);
    assert.equal(row.enc_refresh_iv, null);
  } finally {
    stub.restore();
  }
});

test('码复用：第二次 exchange 失败 invalid_grant', async () => {
  const stub = installStub();
  try {
    const code = await authorizeCode(stub);
    const body = {
      code, code_verifier: RFC_VERIFIER, redirect_uri: REDIRECT_URI, client_id: 'musicdl',
    };
    const first = await postJson('/api/dl/authorize/exchange', body);
    assert.equal(first.status, 200);
    const second = await postJson('/api/dl/authorize/exchange', body);
    assert.equal(second.status, 400);
    assert.deepEqual(await jsonResponse(second), { error: 'invalid_grant' });
  } finally {
    stub.restore();
  }
});

test('过期码：exchange 失败 invalid_grant', async () => {
  const stub = installStub();
  try {
    const code = await authorizeCode(stub);
    stub.codes.get(sha256Hex(code)).expires_at = new Date(Date.now() - 1000).toISOString();
    const response = await postJson('/api/dl/authorize/exchange', {
      code, code_verifier: RFC_VERIFIER, redirect_uri: REDIRECT_URI, client_id: 'musicdl',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await jsonResponse(response), { error: 'invalid_grant' });
  } finally {
    stub.restore();
  }
});

test('错误映射：未知码 invalid_grant / verifier 格式错 invalid_verifier / challenge 对不上 invalid_grant / redirect 非白名单 invalid_redirect_uri', async () => {
  const stub = installStub();
  try {
    // 未知码（Worker 收到空结果 → invalid_grant）。
    const unknown = await postJson('/api/dl/authorize/exchange', {
      code: 'A'.repeat(43),
      code_verifier: RFC_VERIFIER,
      redirect_uri: REDIRECT_URI,
      client_id: 'musicdl',
    });
    assert.equal(unknown.status, 400);
    assert.deepEqual(await jsonResponse(unknown), { error: 'invalid_grant' });

    // verifier 格式错（太短 / 含非法字符）→ invalid_verifier。
    for (const badVerifier of ['short', 'A'.repeat(42), 'A'.repeat(129), 'not*base64url!']) {
      const response = await postJson('/api/dl/authorize/exchange', {
        code: 'A'.repeat(43),
        code_verifier: badVerifier,
        redirect_uri: REDIRECT_URI,
        client_id: 'musicdl',
      });
      assert.equal(response.status, 400, 'verifier 应被拒：' + badVerifier.slice(0, 20));
      assert.deepEqual(await jsonResponse(response), { error: 'invalid_verifier' });
    }

    // challenge 对不上：格式合法的另一条 verifier，库内校验失败 → invalid_grant
    //（pgcrypto 在函数里验 challenge，Worker 只见空结果，统一回 invalid_grant）。
    const code = await authorizeCode(stub);
    const wrongVerifier = 'x'.repeat(43);
    assert.notEqual(pkceChallenge(wrongVerifier), RFC_CHALLENGE);
    const mismatch = await postJson('/api/dl/authorize/exchange', {
      code, code_verifier: wrongVerifier, redirect_uri: REDIRECT_URI, client_id: 'musicdl',
    });
    assert.equal(mismatch.status, 400);
    assert.deepEqual(await jsonResponse(mismatch), { error: 'invalid_grant' });

    // redirect_uri 非白名单 → invalid_redirect_uri。
    const badRedirect = await postJson('/api/dl/authorize/exchange', {
      code, code_verifier: RFC_VERIFIER, redirect_uri: 'https://evil.example/callback', client_id: 'musicdl',
    });
    assert.equal(badRedirect.status, 400);
    assert.deepEqual(await jsonResponse(badRedirect), { error: 'invalid_redirect_uri' });
  } finally {
    stub.restore();
  }
});

test('exchange 上游 refresh 失败回 invalid_grant', async () => {
  const stub = installStub();
  try {
    // 用一个上游不认的 refresh_token 发码：RPC 与解密都通过，换会话时上游 400。
    const code = await authorizeCode(stub, { refresh_token: 'other-refresh-token' });
    const response = await postJson('/api/dl/authorize/exchange', {
      code, code_verifier: RFC_VERIFIER, redirect_uri: REDIRECT_URI, client_id: 'musicdl',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await jsonResponse(response), { error: 'invalid_grant' });
  } finally {
    stub.restore();
  }
});
