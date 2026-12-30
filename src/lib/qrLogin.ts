// 扫码登录（网站支持扫码，2026-12-31）：扫码端与确认端共用的纯逻辑 +
// Edge Function qr-login 的调用封装。
//
// 流程（Route A，二选一里只做这一条；App 扫码那条不做）：
// 1. 扫码端（未登录的浏览器，如学校电脑）点「扫码登录」→ 生成 PKCE
//    verifier/challenge → 调 qr-login create 建一次性请求 → 把确认页地址
//    编成真二维码展示，开始轮询 status。
// 2. 确认端（已登录的手机浏览器）扫码 → 打开 /auth/qr-approve?req=<id> →
//    用户本人点「允许」→ 服务端生成一次性授权码（120 秒有效、一次兑换即删）。
// 3. 扫码端轮询到 approved 后拿到授权码 → 调 exchange，凭授权码 + PKCE
//    verifier 换回确认端账号的 refresh_token → refreshSession 完成登录。
// 安全要点：授权码与 PKCE 缺一不可；授权码只存服务端、一次兑换即删；
// refresh_token 只在服务端表里短暂存放（service_role 专属表，见迁移），
// URL 里不带任何 token；密码逻辑一行不动。

import { supabase } from './supabase';

export const QR_LOGIN_TTL_SECONDS = 120;
export const QR_LOGIN_POLL_MS = 2000;
export const QR_LOGIN_APPROVE_PATH = '/auth/qr-approve';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// base64url 编码的 32 字节随机值（PKCE verifier / 一次性授权码都是这个长度）。
const B64URL_43_RE = /^[A-Za-z0-9_-]{43}$/;

export function isValidQrRequestId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function isValidQrAuthCode(value: unknown): value is string {
  return typeof value === 'string' && B64URL_43_RE.test(value);
}

export function isValidCodeChallenge(value: unknown): value is string {
  return typeof value === 'string' && B64URL_43_RE.test(value);
}

export function isValidCodeVerifier(value: unknown): value is string {
  return typeof value === 'string' && B64URL_43_RE.test(value);
}

/** 扫码内容：确认页地址（HashRouter，query 在 # 后面）。 */
export function buildQrApproveUrl(origin: string, reqId: string): string {
  return `${origin.replace(/\/$/, '')}/#${QR_LOGIN_APPROVE_PATH}?req=${encodeURIComponent(reqId)}`;
}

/** 从确认页地址的 query 里取 req id，不合法返回 null（不抛错、不跳转）。 */
export function parseQrApproveReqId(search: string): string | null {
  const params = new URLSearchParams(search.startsWith('?') ? search : `?${search}`);
  const req = params.get('req');
  return req && isValidQrRequestId(req) ? req : null;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Base64Url(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return base64UrlEncode(new Uint8Array(digest));
}

/** PKCE S256 密钥对：verifier 只留在扫码端内存里，绝不进二维码、URL 或请求日志。 */
export async function generatePkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await sha256Base64Url(verifier);
  return { verifier, challenge };
}

export type QrLoginStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'invalid';

type QrLoginResponse = {
  ok?: unknown;
  code?: unknown;
  status?: unknown;
  expires_in?: unknown;
  req_id?: unknown;
  auth_code?: unknown;
  refresh_token?: unknown;
};

async function invokeQrLogin(body: Record<string, unknown>): Promise<QrLoginResponse> {
  const { data, error } = await supabase.functions.invoke('qr-login', { body });
  if (error) throw error;
  return (data ?? {}) as QrLoginResponse;
}

function readExpiresIn(payload: QrLoginResponse): number {
  const n = typeof payload.expires_in === 'number' ? payload.expires_in : 0;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 建一次性扫码请求。返回请求 id 与剩余有效秒数。 */
export async function createQrLoginRequest(challenge: string): Promise<{ reqId: string; expiresIn: number }> {
  if (!isValidCodeChallenge(challenge)) throw new Error('invalid_challenge');
  const payload = await invokeQrLogin({ action: 'create', code_challenge: challenge });
  if (payload.ok !== true || typeof payload.req_id !== 'string' || !isValidQrRequestId(payload.req_id)) {
    throw new Error(typeof payload.code === 'string' && payload.code ? payload.code : 'create_failed');
  }
  return { reqId: payload.req_id, expiresIn: readExpiresIn(payload) || QR_LOGIN_TTL_SECONDS };
}

/** 轮询请求状态；approved 时带回一次性授权码（换会话用）。 */
export async function fetchQrLoginStatus(reqId: string): Promise<{ status: QrLoginStatus; expiresIn: number; authCode: string | null }> {
  if (!isValidQrRequestId(reqId)) return { status: 'invalid', expiresIn: 0, authCode: null };
  const payload = await invokeQrLogin({ action: 'status', req_id: reqId });
  const status = typeof payload.status === 'string' ? payload.status : 'invalid';
  const known: QrLoginStatus[] = ['pending', 'approved', 'denied', 'expired', 'invalid'];
  return {
    status: (known as string[]).includes(status) ? status as QrLoginStatus : 'invalid',
    expiresIn: readExpiresIn(payload),
    authCode: status === 'approved' && isValidQrAuthCode(payload.auth_code) ? payload.auth_code as string : null,
  };
}

/** 凭一次性授权码 + PKCE verifier 换 refresh_token（一次兑换即删）。 */
export async function exchangeQrLoginCode(reqId: string, authCode: string, verifier: string): Promise<string> {
  if (!isValidQrRequestId(reqId) || !isValidQrAuthCode(authCode) || !isValidCodeVerifier(verifier)) {
    throw new Error('invalid_request');
  }
  const challenge = await sha256Base64Url(verifier);
  const payload = await invokeQrLogin({ action: 'exchange', req_id: reqId, auth_code: authCode, code_challenge: challenge });
  if (payload.ok !== true || typeof payload.refresh_token !== 'string' || !payload.refresh_token) {
    throw new Error(typeof payload.code === 'string' && payload.code ? payload.code : 'exchange_failed');
  }
  return payload.refresh_token as string;
}

/** 用换回来的 refresh_token 完成本站登录（refreshSession 会直接建会话）。 */
export async function finishQrLoginWithRefreshToken(refreshToken: string): Promise<void> {
  const { error } = await supabase.auth.refreshSession({ refresh_token: refreshToken });
  if (error) throw error;
}

/** 确认端：用户本人点「允许」，服务端生成一次性授权码。 */
export async function approveQrLoginRequest(reqId: string): Promise<void> {
  if (!isValidQrRequestId(reqId)) throw new Error('invalid_request');
  const { data } = await supabase.auth.getSession();
  const refreshToken = data?.session?.refresh_token;
  if (!refreshToken) throw new Error('session_expired');
  const payload = await invokeQrLogin({ action: 'approve', req_id: reqId, refresh_token: refreshToken });
  if (payload.ok !== true) {
    throw new Error(typeof payload.code === 'string' && payload.code ? payload.code : 'approve_failed');
  }
}

/** 确认端：用户本人点「拒绝」，扫码端轮询到 denied 后停止。 */
export async function denyQrLoginRequest(reqId: string): Promise<void> {
  if (!isValidQrRequestId(reqId)) throw new Error('invalid_request');
  const payload = await invokeQrLogin({ action: 'deny', req_id: reqId });
  if (payload.ok !== true) {
    throw new Error(typeof payload.code === 'string' && payload.code ? payload.code : 'deny_failed');
  }
}
