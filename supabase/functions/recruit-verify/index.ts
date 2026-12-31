import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 招聘邮箱验证码（应聘提交 / 申请新增岗位）：匿名游客在写库之前的邮箱验证。
// 照抄 recruit-progress 那套：SHA-256 存哈希（pepper 为 service key）、常数时间
// 比对、10 分钟过期、60 秒重发冷却、每小时每邮箱最多 5 次、最多试 5 次、
// 验证通过后整行删除一次消费、表只授 service_role、发信走现成的 email-dispatch
// （类别 recruit_notice / 来源 recruit-notify）。
// 与 recruit-progress 的区别：码是 6 位（注册/登录码屏同款）；purpose 区分用途
// （apply 应聘提交 / position_request 新增岗位申请 / quota_increase 扩招申请，
// 扩招由 recruit-quota 调本函数的 verify_code 复用；pin_reset 忘记专属代码重设；
// register 应聘者账号注册），主键 (qq_email, purpose)，各用途互不干扰；
// request_code 不查申请记录是否存在（应聘者此刻还没有申请）；
// verify_code 只返回 { ok: true }，不返回任何业务数据——真正的写库由调用方
// （recruit-apply / recruit-position-request）在验码通过后各自再做；
// 但验码成功时对 apply / position_request 会额外签发一个免码 token
// （verify_token，30 天有效），前端存到本设备，下次换职位不用再收码。
// 另有 check 动作：{ qqEmail, verify_token } → { ok, valid }，供前端在
// 提交前确认本设备存的 token 是否仍有效；quota_increase 不发 token。
// pin_reset：应聘者账号忘记专属代码时发重设验证码（不发 token，重设由
// recruit-applicant-auth 的 reset_pin 动作消费这枚码）。
// register：应聘者账号注册时发 6 位验证码（验码成功签发免码 token，注册完
// 直接去应聘不用再收码）；设码走 recruit-applicant-auth 的 set_pin。
// 注意：本函数是公开入口，部署时 verify_jwt 必须为 false（申请人没有登录态）。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const QQ_NUMBER_RE = /^\d{5,12}$/;
const CODE_RE = /^\d{6}$/;
const CODE_TTL_MS = 10 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;
const SEND_WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;
// 免码 token：验码成功后签发，有效期 30 天、邮箱级（apply 与
// position_request 通用；quota_increase 扩招仍只走验证码，不发 token）。
const VERIFIED_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const VERIFIED_TOKEN_HEX_RE = /^[0-9a-f]{64}$/;

const PURPOSES = {
  apply: { subject: '瑞氏集团招聘应聘验证码', what: '应聘申请' },
  position_request: { subject: '瑞氏集团新增岗位申请验证码', what: '新增岗位申请' },
  // 扩招申请（满员职位加名额）复用同一张表与同一套限流：recruit-quota
  // 调本函数的 verify_code 验码，purpose='quota_increase'。
  quota_increase: { subject: '瑞氏集团扩招申请验证码', what: '扩招申请' },
  // 应聘者账号忘记专属代码：发 6 位重设码（不发 token），由
  // recruit-applicant-auth 的 reset_pin 动作消费。
  pin_reset: { subject: '瑞氏集团应聘账号代码重设验证码', what: '专属代码重设' },
  // 应聘者账号注册：发 6 位注册码，验码成功签发免码 token（30 天），
  // 设码走 recruit-applicant-auth 的 set_pin，注册完直接去应聘不用再收码。
  register: { subject: '瑞氏集团应聘账号注册验证码', what: '应聘账号注册' },
} as const;
type Purpose = keyof typeof PURPOSES;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizedEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function createCode(): string {
  const range = 0x1_0000_0000;
  const limit = Math.floor(range / 1_000_000) * 1_000_000;
  const random = new Uint32Array(1);
  do {
    crypto.getRandomValues(random);
  } while (random[0] >= limit);
  return String(random[0] % 1_000_000).padStart(6, '0');
}

async function hashCode(email: string, purpose: string, code: string, pepper: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${pepper}:${purpose}:${email}:${code}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

// 免码 token：服务端随机 32 字节 hex，只存 SHA-256 哈希（pepper 为 service key），
// 不存明文。验 token 时只比哈希 + 邮箱匹配 + 未过期；前端传来的“已验证”
// 标志一律不信，后端每次都重验。
function createVerifiedToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function hashVerifiedToken(email: string, token: string, pepper: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${pepper}:verified:${email}:${token}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function issueVerifiedToken(
  admin: SupabaseClient<any, 'public', 'public', any, any>,
  email: string,
  pepper: string,
): Promise<{ token: string; expiresAt: string }> {
  const token = createVerifiedToken();
  const tokenHash = await hashVerifiedToken(email, token, pepper);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + VERIFIED_TOKEN_TTL_MS).toISOString();
  await admin.from('recruit_verified_emails').upsert(
    { qq_email: email, token_hash: tokenHash, verified_at: nowIso, expires_at: expiresAt },
    { onConflict: 'qq_email' },
  );
  return { token, expiresAt };
}

async function isVerifiedTokenValid(
  admin: SupabaseClient<any, 'public', 'public', any, any>,
  email: string,
  token: string,
  pepper: string,
): Promise<boolean> {
  if (!VERIFIED_TOKEN_HEX_RE.test(token)) return false;
  const { data: row } = await admin
    .from('recruit_verified_emails')
    .select('token_hash, expires_at')
    .eq('qq_email', email)
    .maybeSingle();
  if (!row || Date.parse(row.expires_at) <= Date.now()) return false;
  const suppliedHash = await hashVerifiedToken(email, token, pepper);
  return constantTimeEqual(row.token_hash, suppliedHash);
}

function genericRequestResponse() {
  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json({ error: '服务暂时不可用。' }, 503);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ error: '请求内容格式不正确。' }, 400);
  }

  const action = payload.action;
  const qqEmail = normalizedEmail(payload.qqEmail);
  const qqNumber = qqEmail.split('@')[0] ?? '';
  if (!EMAIL_RE.test(qqEmail) || qqEmail.length > 254 || !QQ_NUMBER_RE.test(qqNumber)) {
    return json({ error: 'QQ 邮箱格式不正确。' }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 免码 token 校验（check）：入参 { qqEmail, verify_token }，返回 token 是否
  // 仍有效。token 是邮箱级的，不分用途，所以这里不需要 purpose。
  if (action === 'check') {
    const verifyToken = typeof payload.verify_token === 'string' ? payload.verify_token.trim() : '';
    const valid = await isVerifiedTokenValid(admin, qqEmail, verifyToken, serviceKey);
    return json({ ok: true, valid });
  }

  const purpose = typeof payload.purpose === 'string' ? payload.purpose : '';
  if (!(purpose in PURPOSES)) return json({ error: '用途不正确。' }, 400);
  const purposeMeta = PURPOSES[purpose as Purpose];

  if (action === 'request_code') {
    const now = new Date();
    const nowIso = now.toISOString();
    const { data: existing } = await admin
      .from('recruit_apply_challenges')
      .select('qq_email, code_hash, last_sent_at, expires_at, attempt_count, send_count, send_window_started_at')
      .eq('qq_email', qqEmail)
      .eq('purpose', purpose)
      .maybeSingle();

    if (existing && now.getTime() - Date.parse(existing.last_sent_at) < SEND_COOLDOWN_MS) {
      return genericRequestResponse();
    }

    const inSendWindow = Boolean(
      existing && now.getTime() - Date.parse(existing.send_window_started_at) < SEND_WINDOW_MS,
    );
    const previousSendCount = inSendWindow ? existing!.send_count : 0;
    if (previousSendCount >= MAX_SENDS_PER_WINDOW) return genericRequestResponse();

    const code = createCode();
    const codeHash = await hashCode(qqEmail, purpose, code, serviceKey);
    const expiresAt = new Date(now.getTime() + CODE_TTL_MS).toISOString();
    const nextSendCount = previousSendCount + 1;
    let reserved = false;

    if (existing) {
      const { data: updated, error: updateError } = await admin
        .from('recruit_apply_challenges')
        .update({
          code_hash: codeHash,
          last_sent_at: nowIso,
          expires_at: expiresAt,
          attempt_count: 0,
          send_count: nextSendCount,
          send_window_started_at: inSendWindow ? existing!.send_window_started_at : nowIso,
        })
        .eq('qq_email', qqEmail)
        .eq('purpose', purpose)
        .eq('last_sent_at', existing.last_sent_at)
        .select('qq_email')
        .maybeSingle();
      reserved = !updateError && Boolean(updated);
    } else {
      const { data: inserted, error: insertError } = await admin
        .from('recruit_apply_challenges')
        .insert({
          qq_email: qqEmail,
          purpose,
          code_hash: codeHash,
          last_sent_at: nowIso,
          expires_at: expiresAt,
          attempt_count: 0,
          send_count: 1,
          send_window_started_at: nowIso,
        })
        .select('qq_email')
        .maybeSingle();
      reserved = !insertError && Boolean(inserted);
    }

    if (!reserved) return genericRequestResponse();

    try {
      const mailResponse = await fetch(`${url}/functions/v1/email-dispatch`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          to: qqEmail,
          subject: purposeMeta.subject,
          text: `您好：\n\n你的${purposeMeta.what}验证码为：${code}\n\n验证码 10 分钟内有效，最多可尝试 5 次。请勿将验证码告知他人。\n\n瑞氏集团人事部`,
          category: 'recruit_notice',
          source: 'recruit-notify',
          eventKey: `recruit:verify:${purpose}:${crypto.randomUUID()}`,
        }),
      });
      const result = await mailResponse.json().catch(() => ({}));
      if (!mailResponse.ok || result?.ok !== true) {
        // Keep the challenge row so failed mail delivery cannot reset the per-email send counter.
        console.warn('Recruit apply verification email was not accepted by the mail service.');
      }
    } catch {
      // Keep the challenge row so failed mail delivery cannot reset the per-email send counter.
      console.warn('Recruit apply verification email could not reach the mail service.');
    }

    return genericRequestResponse();
  }

  if (action === 'verify_code') {
    const code = typeof payload.code === 'string' ? payload.code.trim() : '';
    if (!CODE_RE.test(code)) return json({ error: '验证码错误或已过期。' }, 400);

    const { data: challenge } = await admin
      .from('recruit_apply_challenges')
      .select('code_hash, expires_at, attempt_count')
      .eq('qq_email', qqEmail)
      .eq('purpose', purpose)
      .maybeSingle();

    if (
      !challenge ||
      Date.parse(challenge.expires_at) <= Date.now() ||
      challenge.attempt_count >= MAX_ATTEMPTS
    ) {
      return json({ error: '验证码错误或已过期。' }, 400);
    }

    const nextAttempt = challenge.attempt_count + 1;
    const { data: bumped } = await admin
      .from('recruit_apply_challenges')
      .update({ attempt_count: nextAttempt })
      .eq('qq_email', qqEmail)
      .eq('purpose', purpose)
      .eq('code_hash', challenge.code_hash)
      .eq('attempt_count', challenge.attempt_count)
      .select('qq_email')
      .maybeSingle();
    if (!bumped) return json({ error: '验证码错误或已过期。' }, 400);

    const suppliedHash = await hashCode(qqEmail, purpose, code, serviceKey);
    if (!constantTimeEqual(challenge.code_hash, suppliedHash)) {
      return json({ error: '验证码错误或已过期。' }, 400);
    }

    const { data: consumed } = await admin
      .from('recruit_apply_challenges')
      .delete()
      .eq('qq_email', qqEmail)
      .eq('purpose', purpose)
      .eq('code_hash', challenge.code_hash)
      .eq('attempt_count', nextAttempt)
      .select('qq_email')
      .maybeSingle();
    if (!consumed) return json({ error: '验证码错误或已过期。' }, 400);

    // 验码成功：apply / position_request / register 签发免码 token（30 天），
    // 前端存到本设备，下次换职位不用再收码；quota_increase 扩招仍只走验证码，
    // 不发 token。
    if (purpose === 'apply' || purpose === 'position_request' || purpose === 'register') {
      const issued = await issueVerifiedToken(admin, qqEmail, serviceKey);
      return json({ ok: true, verify_token: issued.token, expires_at: issued.expiresAt });
    }
    return json({ ok: true });
  }

  return json({ error: 'Unsupported action' }, 400);
});
