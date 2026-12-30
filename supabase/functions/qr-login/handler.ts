import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 扫码登录（网站支持扫码，2026-12-31）的服务端：
// create 建一次性请求 → approve 由确认端本人生成一次性授权码 →
// status 轮询（approved 时带回授权码）→ exchange 凭授权码 + PKCE
// challenge 一次兑换 refresh_token（行即删，不可二次兑换）。
// 数据库逻辑全在迁移 20261231023000 的 SECURITY DEFINER RPC 里，
// 本文件只做输入校验、身份核验与错误映射；anon / authenticated 对
// 表和 RPC 都没有授权，只有 service_role 能调。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function hashIdentifier(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function clientIp(req: Request): string | null {
  const value = req.headers.get('cf-connecting-ip')?.trim()
    || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (!value || value.length > 64 || !/^[0-9a-fA-F:.]+$/.test(value)) return null;
  if (value.includes(':')) {
    try { return new URL(`http://[${value}]/`).hostname.toLowerCase(); } catch { return null; }
  }
  const octets = value.split('.');
  if (octets.length !== 4 || octets.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return octets.map(Number).join('.');
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64URL_43_RE = /^[A-Za-z0-9_-]{43}$/;

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}
function isCode43(value: unknown): value is string {
  return typeof value === 'string' && B64URL_43_RE.test(value);
}

export async function handleRequest(req: Request, fetcher: typeof fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ ok: false, code: 'invalid_request' }, 405);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
    if (!payload || typeof payload !== 'object') throw new Error('invalid payload');
  } catch { return response({ ok: false, code: 'invalid_request' }, 400); }

  const action = payload.action;
  if (!['create', 'status', 'approve', 'deny', 'exchange'].includes(String(action))) {
    return response({ ok: false, code: 'invalid_request' }, 400);
  }

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return response({ ok: false, code: 'unavailable' }, 503);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetcher },
  });

  // 建请求要记 IP 哈希做限流（和 username-login 同款做法：没有可信 IP
  // 就直接失败，不把所有人都算进同一个桶，也不放过限流）。
  if (action === 'create') {
    const ip = clientIp(req);
    if (!ip) return response({ ok: false, code: 'unavailable' }, 503);
    if (!isCode43(payload.code_challenge)) return response({ ok: false, code: 'invalid_request' }, 400);
    const { data, error } = await admin.rpc('qr_login_create', {
      p_ip_hash: await hashIdentifier(`ip:${ip}`),
      p_code_challenge: payload.code_challenge,
    });
    if (error) return response({ ok: false, code: 'unavailable' }, 503);
    return response(data ?? { ok: false, code: 'unavailable' });
  }

  if (action === 'status') {
    if (!isUuid(payload.req_id)) return response({ ok: false, code: 'invalid_request' }, 400);
    const { data, error } = await admin.rpc('qr_login_status', { p_req_id: payload.req_id });
    if (error) return response({ ok: false, code: 'unavailable' }, 503);
    return response(data ?? { ok: false, code: 'unavailable' });
  }

  if (action === 'exchange') {
    if (!isUuid(payload.req_id) || !isCode43(payload.auth_code) || !isCode43(payload.code_challenge)) {
      return response({ ok: false, code: 'invalid_request' }, 400);
    }
    const { data, error } = await admin.rpc('qr_login_exchange', {
      p_req_id: payload.req_id,
      p_auth_code: payload.auth_code,
      p_code_challenge: payload.code_challenge,
    });
    if (error) return response({ ok: false, code: 'unavailable' }, 503);
    return response(data ?? { ok: false, code: 'unavailable' });
  }

  // approve / deny：只认已登录的 bearer 身份，不认 body 里的 user_id。
  const bearer = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
  if (!bearer) return response({ ok: false, code: 'invalid_credentials' });
  const { data: userData, error: userError } = await admin.auth.getUser(bearer);
  if (userError || !userData.user) return response({ ok: false, code: 'invalid_credentials' });
  if (!isUuid(payload.req_id)) return response({ ok: false, code: 'invalid_request' }, 400);

  if (action === 'deny') {
    // 拒绝永远回通用成功：请求过期、已被用掉、不存在一律不区分，避免探活。
    const { error } = await admin.rpc('qr_login_deny', {
      p_req_id: payload.req_id,
      p_user_id: userData.user.id,
    });
    if (error) return response({ ok: false, code: 'unavailable' }, 503);
    return response({ ok: true });
  }

  // approve
  const refreshToken = payload.refresh_token;
  if (typeof refreshToken !== 'string' || refreshToken.length < 10 || refreshToken.length > 512) {
    return response({ ok: false, code: 'invalid_request' }, 400);
  }
  const authCode = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const { data, error } = await admin.rpc('qr_login_approve', {
    p_req_id: payload.req_id,
    p_user_id: userData.user.id,
    p_auth_code: authCode,
    p_refresh_token: refreshToken,
  });
  if (error) return response({ ok: false, code: 'unavailable' }, 503);
  if (data !== true) return response({ ok: false, code: 'invalid_request' });
  return response({ ok: true });
}
