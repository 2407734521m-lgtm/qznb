import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 瑞氏集团招聘：应聘提交入口（公开，申请人不用登录）。
// 先做 QQ 头像校验：QQ 邮箱必须是真实的——拉 https://q1.qlogo.cn/g?b=qq&nk={QQ号}&s=100
// 的头像算哈希，和腾讯默认头像比；一样就是没换过头像，大概率是假号，直接拒绝申请并附原因。
// 校验只在服务端做，前端不参与判断，防止绕过。
// 入职照片（可选）：申请人可在申请表上自愿传一张照片，随申请以 multipart 发来；
// 服务端验魔数与大小后存入 avatars 桶 recruit/<uuid>/…，审核通过时由
// sync_recruit_photo_avatar 按 QQ 邮箱找站内账号、没头像时设为头像。
// 照片只是补充，不能代替 QQ 头像校验：没 QQ 头像仍按原规则自动拒绝，不存照片。
// 免码 token：已验证过的邮箱 30 天内不用再收码——前端传 verify_token
// 替代 code，服务端验 token 哈希 + 邮箱匹配 + 未过期，全部通过才放行；
// token 无效/过期返回 400，让前端回落到收码流程。验码（code）成功时
// 签发一个新 token 随成功结果返回，前端存到本设备。
// 为别人聘请（代填）：is_proxy 时不用验证码、不用 token，直接提交；
// 候选人 QQ 邮箱选填（没有邮箱也可以提交），推荐人邮箱与名字仍必填
// （用于 24 小时 3 次限流与联系）。candidate_email_verified 对代填恒为
// false；候选人没留邮箱时跳过 QQ 头像校验与确认信/通知邮件。
// 代填提交成功后，有候选人邮箱时给候选人发一封通知邮件（仅 is_proxy 时
// 发），发前先查 recruit_email_unsubscribes，已退订的跳过不发；退订链接由
// recruit-unsubscribe 函数校验（token 7 天有效）。
// 注意：本函数是公开入口，部署时 verify_jwt 必须为 false（申请人没有登录态）。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const COMPANY = '瑞氏集团有限公司';

// 腾讯默认头像（未设置头像的 QQ 返回的同一张图），SHA-256，2026-11-28 实测。
// 对应 md5 4700116072a9eba9330a81fbbe49b7d5，PNG 100x100，5894 字节。
// Deno 的 Web Crypto 不支持 MD5，所以用 SHA-256 比对。
const DEFAULT_AVATAR_SHA256 =
  '2d2cf213888d3bd322be7e5a819e248eebab9c48d482b9dcf1ea1d5db85ac4a3';
const AVATAR_TIMEOUT_MS = 8000;
const AVATAR_URL = (qq: string) => `https://q1.qlogo.cn/g?b=qq&nk=${qq}&s=100`;

const AUTO_REJECT_NOTE = '系统自动拒绝：该 QQ 邮箱未设置头像，无法验证为真实 QQ 邮箱';
const AVATAR_UNAVAILABLE_NOTE = '头像验证未完成（服务暂不可达），请人工核对';
// 代填且候选人没留邮箱：没有 QQ 号可验头像，留备注请管理员人工核对身份。
const NO_EMAIL_NOTE = '候选人没有留 QQ 邮箱，无法做 QQ 头像验证，请人工核对身份';

// 入职照片：与站内头像同一口径（MyProfile  pickAvatar：JPG/PNG/WebP ≤ 2MB）。
// 服务端按魔数验类型，不信任前端传的 MIME 与扩展名。
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
// 原图 2MB + 小图 2MB + 字段：请求体 5MB 封顶，超了直接拒。
const MAX_FORM_BYTES = 5 * 1024 * 1024;

/** 魔数验图片类型（与 qq-avatar-import 同款）：只认 JPG / PNG / WebP。 */
function detectImageType(bytes: Uint8Array): { extension: string; contentType: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { extension: 'jpg', contentType: 'image/jpeg' };
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return { extension: 'png', contentType: 'image/png' };
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return { extension: 'webp', contentType: 'image/webp' };
  return null;
}

/** 验一张照片：大小 ≤2MB 且魔数是 JPG/PNG/WebP。成功返回字节与真实类型，失败返回原因。 */
async function readPhotoFile(
  file: File,
): Promise<{ bytes: Uint8Array; extension: string; contentType: string } | { error: string }> {
  if (file.size === 0) return { error: '照片是空的，请重新选择。' };
  if (file.size > MAX_PHOTO_BYTES) return { error: '照片不能超过 2MB，请换一张小一点的。' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectImageType(bytes);
  if (!type) return { error: '照片格式不对，仅支持 JPG / PNG / WebP。' };
  return { bytes, ...type };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const QQ_NUMBER_RE = /^\d{5,12}$/;
const CODE_RE = /^\d{6}$/;
const MAX_ATTEMPTS = 5;
const APPLY_PURPOSE = 'apply';
const VERIFY_FAILED = '验证码错误或已过期。';
const VERIFY_TOKEN_INVALID = 'verify_token_invalid';
// 免码 token：验码成功后签发，有效期 30 天、邮箱级。
const VERIFIED_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const VERIFIED_TOKEN_HEX_RE = /^[0-9a-f]{64}$/;
// 代填限流：同一推荐人 24 小时内最多代填 3 次。
const PROXY_RATE_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;
const PROXY_RATE_LIMIT_MAX = 3;
// 代填通知退订 token：有效期 7 天。
const UNSUBSCRIBE_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashCode(email: string, code: string, pepper: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${pepper}:${APPLY_PURPOSE}:${email}:${code}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

// 免码 token（与 recruit-verify 同一套做法）：服务端随机 32 字节 hex，
// 只存 SHA-256 哈希，不存明文；验 token 时只比哈希 + 邮箱匹配 + 未过期。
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

/**
 * 原子消费应聘验证码：过期 / 超试 / 错码 / 已消费都返回 false。
 * 与 recruit-verify 的 verify_code 同一套 CAS 做法（先按 code_hash + attempt_count
 * 占位递增尝试次数，比对通过后再按 code_hash + 递增后的次数删行），同一码只能用一次。
 */
async function consumeCode(
  admin: SupabaseClient<any, 'public', 'public', any, any>,
  qqEmail: string,
  code: string,
  serviceKey: string,
): Promise<boolean> {
  const { data: challenge } = await admin
    .from('recruit_apply_challenges')
    .select('code_hash, expires_at, attempt_count')
    .eq('qq_email', qqEmail)
    .eq('purpose', APPLY_PURPOSE)
    .maybeSingle();
  if (
    !challenge ||
    Date.parse(challenge.expires_at) <= Date.now() ||
    challenge.attempt_count >= MAX_ATTEMPTS
  ) {
    return false;
  }
  const nextAttempt = challenge.attempt_count + 1;
  const { data: bumped } = await admin
    .from('recruit_apply_challenges')
    .update({ attempt_count: nextAttempt })
    .eq('qq_email', qqEmail)
    .eq('purpose', APPLY_PURPOSE)
    .eq('code_hash', challenge.code_hash)
    .eq('attempt_count', challenge.attempt_count)
    .select('qq_email')
    .maybeSingle();
  if (!bumped) return false;
  const suppliedHash = await hashCode(qqEmail, code, serviceKey);
  if (!constantTimeEqual(challenge.code_hash, suppliedHash)) return false;
  const { data: consumed } = await admin
    .from('recruit_apply_challenges')
    .delete()
    .eq('qq_email', qqEmail)
    .eq('purpose', APPLY_PURPOSE)
    .eq('code_hash', challenge.code_hash)
    .eq('attempt_count', nextAttempt)
    .select('qq_email')
    .maybeSingle();
  return Boolean(consumed);
}

/** 查 QQ 有没有换过头像：yes 有头像 / no 还是默认头像 / unknown 腾讯那边拉不到。 */
async function checkAvatar(qq: string): Promise<'yes' | 'no' | 'unknown'> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AVATAR_TIMEOUT_MS);
  try {
    const res = await fetch(AVATAR_URL(qq), { signal: controller.signal });
    if (!res.ok) return 'unknown';
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return 'unknown';
    const hash = await sha256Hex(buf);
    return hash === DEFAULT_AVATAR_SHA256 ? 'no' : 'yes';
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

/** 北京时间（函数跑在 UTC 服务器上，直接取本地小时会差 8 小时）。 */
function formatBeijingTime(d: Date): string {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}年${get('month')}月${get('day')}日 ${get('hour')}:${get('minute')}`;
}

async function hashUnsubscribeToken(email: string, token: string, pepper: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${pepper}:unsubscribe:${email}:${token}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

/**
 * 代填通知（仅 is_proxy 时调）：给候选人发一封“有人帮你应聘”的邮件，
 * 写清是谁（推荐人名字+邮箱）、哪个职位、提交时间，正在等管理员审核。
 * 发前先查 recruit_email_unsubscribes，已退订的跳过不发。
 * 退订 token 只存 SHA-256 哈希，有效期 7 天；链接由 recruit-unsubscribe
 * 函数校验后置 unsubscribed_at。退订只停这类通知，录用/驳回的结果
 * 通知照常发。发信走现成的 email-dispatch（recruit_notice / recruit-notify）。
 */
async function sendProxyNotice(
  admin: SupabaseClient<any, 'public', 'public', any, any>,
  url: string,
  serviceKey: string,
  input: {
    applicationId: number;
    qqEmail: string;
    name: string;
    positionTitle: string;
    recommenderEmail: string;
    recommenderName: string;
  },
): Promise<void> {
  const { data: unsub } = await admin
    .from('recruit_email_unsubscribes')
    .select('unsubscribed_at')
    .eq('qq_email', input.qqEmail)
    .maybeSingle();
  if (unsub?.unsubscribed_at) return;

  const token = crypto.randomUUID();
  const tokenHash = await hashUnsubscribeToken(input.qqEmail, token, serviceKey);
  const tokenExpiresAt = new Date(Date.now() + UNSUBSCRIBE_TOKEN_TTL_MS).toISOString();
  await admin.from('recruit_email_unsubscribes').upsert(
    {
      qq_email: input.qqEmail,
      token_hash: tokenHash,
      token_expires_at: tokenExpiresAt,
      unsubscribed_at: null,
    },
    { onConflict: 'qq_email' },
  );
  const unsubscribeUrl =
    `${url}/functions/v1/recruit-unsubscribe?email=${encodeURIComponent(input.qqEmail)}&token=${encodeURIComponent(token)}`;
  const submittedAt = formatBeijingTime(new Date());
  await fetch(`${url}/functions/v1/email-dispatch`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      to: input.qqEmail,
      subject: `有人帮你应聘了「${input.positionTitle}」`,
      text:
        `${input.name} 您好：\n\n${input.recommenderName}（${input.recommenderEmail}）在 ${submittedAt}（北京时间）帮你应聘了${COMPANY}「${input.positionTitle}」一职，正在等待管理员审核。\n\n` +
        `如果你不认识这个人、或者不是你让他帮你报名的，请联系管理员核实；审核通过前，管理员会跟你本人确认。\n\n` +
        `审核结果会发到这个 QQ 邮箱。\n\n` +
        `不想再收到“有人帮你应聘”这类通知？点这里退订：${unsubscribeUrl}\n` +
        `退订后只停这类通知，录用、驳回的结果通知还会照常发到这个邮箱。\n\n${COMPANY} 人事部`,
      category: 'recruit_notice',
      source: 'recruit-notify',
      eventKey: `recruit:proxy-notify:${input.applicationId}`,
    }),
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  // 入参两种形态：无照片走 JSON（老客户端），有照片走 multipart/form-data。
  const contentType = req.headers.get('content-type') ?? '';
  const isMultipart = contentType.includes('multipart/form-data');
  let payload: Record<string, unknown> = {};
  let photoFile: File | null = null;
  let photoThumbFile: File | null = null;
  if (isMultipart) {
    const declaredLength = Number(req.headers.get('content-length') ?? 0);
    if (declaredLength > MAX_FORM_BYTES) {
      return response({ ok: false, reason: '照片太大了，请换一张 2MB 以内的。' }, 413);
    }
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return response({ ok: false, reason: '请求内容格式不正确。' }, 400);
    }
    const str = (key: string): string => {
      const value = form.get(key);
      return typeof value === 'string' ? value : '';
    };
    payload = {
      positionId: Number(str('positionId')),
      name: str('name'),
      qqEmail: str('qqEmail'),
      phone: str('phone'),
      intro: str('intro'),
      experience: str('experience'),
      code: str('code'),
      verifyToken: str('verifyToken'),
      isProxy: str('isProxy') === 'true',
      recommenderEmail: str('recommenderEmail'),
      recommenderName: str('recommenderName'),
    };
    const photo = form.get('photo');
    if (photo instanceof File) photoFile = photo;
    const thumb = form.get('photoThumb');
    if (thumb instanceof File) photoThumbFile = thumb;
  } else {
    try {
      payload = await req.json();
    } catch {
      return response({ ok: false, reason: '请求内容格式不正确。' }, 400);
    }
  }

  const positionId =
    typeof payload.positionId === 'number' && Number.isInteger(payload.positionId)
      ? payload.positionId
      : null;
  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const qqEmail = typeof payload.qqEmail === 'string' ? payload.qqEmail.trim().toLowerCase() : '';
  const phone = typeof payload.phone === 'string' ? payload.phone.trim() : '';
  const intro = typeof payload.intro === 'string' ? payload.intro.trim() : '';
  const experience = typeof payload.experience === 'string' ? payload.experience.trim() : '';
  const code = typeof payload.code === 'string' ? payload.code.trim() : '';
  const verifyToken = typeof payload.verifyToken === 'string' ? payload.verifyToken.trim() : '';
  const isProxy = payload.isProxy === true || payload.isProxy === 'true';
  const recommenderEmail =
    typeof payload.recommenderEmail === 'string' ? payload.recommenderEmail.trim().toLowerCase() : '';
  const recommenderName = typeof payload.recommenderName === 'string' ? payload.recommenderName.trim() : '';

  if (!positionId || positionId <= 0) {
    return response({ ok: false, reason: '职位不正确。' }, 400);
  }
  if (!name || name.length > 20) {
    return response({ ok: false, reason: 'bad name' }, 400);
  }
  // 候选人邮箱：自己应聘必填；代填时选填（没邮箱也能提交），填了才验格式。
  if (!isProxy || qqEmail !== '') {
    if (!EMAIL_RE.test(qqEmail) || qqEmail.length > 254) {
      return response({ ok: false, reason: 'bad email' }, 400);
    }
    if (!QQ_NUMBER_RE.test(qqEmail.split('@')[0])) {
      return response({ ok: false, reason: '请填写 QQ 邮箱（QQ 号@qq.com），例如：123456@qq.com。' }, 400);
    }
  }
  const qqNumber = qqEmail === '' ? '' : qqEmail.split('@')[0];
  if (phone.length > 20 || intro.length > 2000 || experience.length > 2000) {
    return response({ ok: false, reason: '填写的内容太长了，请精简一下。' }, 400);
  }
  // 代填：推荐人邮箱与名字必填；有候选人邮箱时推荐人不能是候选人本人。
  // 代填不用验证码、不用 token，直接提交。
  if (isProxy) {
    if (
      !EMAIL_RE.test(recommenderEmail) ||
      recommenderEmail.length > 254 ||
      !QQ_NUMBER_RE.test(recommenderEmail.split('@')[0])
    ) {
      return response({ ok: false, reason: '推荐人 QQ 邮箱格式不对，请检查一下。' }, 400);
    }
    if (!recommenderName || recommenderName.length > 20) {
      return response({ ok: false, reason: '请填写推荐人姓名（20 字以内）。' }, 400);
    }
    if (qqEmail !== '' && recommenderEmail === qqEmail) {
      return response({ ok: false, reason: 'proxy same email' }, 400);
    }
  }
  // 自己应聘才验码：免码 token，或 6 位验证码；两个都没有直接拒绝。
  if (!isProxy && !verifyToken && !CODE_RE.test(code)) {
    return response({ ok: false, reason: VERIFY_FAILED }, 400);
  }

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    return response({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 先看职位还在不在招。没头像的直接拒绝不走 RPC，所以这里自己查一次。
  const { data: position } = await admin
    .from('recruit_positions')
    .select('id, title, is_open')
    .eq('id', positionId)
    .maybeSingle();
  if (!position || !position.is_open) {
    return response({ ok: false, reason: 'position closed' }, 400);
  }

  // 招聘关闭时间：到了时间整个板块关闭，不再接受新申请。
  // 服务端强制执行，前端只做展示，绕过前端也提交不进来。
  const { data: closeRow } = await admin
    .from('site_settings')
    .select('value')
    .eq('key', 'recruit_close_at')
    .maybeSingle();
  const closeAt = closeRow?.value ? new Date(closeRow.value as string) : null;
  if (closeAt && !Number.isNaN(closeAt.getTime()) && Date.now() >= closeAt.getTime()) {
    return response({ ok: false, reason: 'recruit closed' }, 400);
  }

  // 代填限流：同一推荐人 24 小时内最多代填 3 次。放验码前面，别白白烧掉一封码。
  if (isProxy) {
    const windowStart = new Date(Date.now() - PROXY_RATE_LIMIT_WINDOW_MS).toISOString();
    const { data: recentProxy } = await admin
      .from('recruit_applications')
      .select('id')
      .eq('is_proxy', true)
      .eq('recommender_email', recommenderEmail)
      .gte('created_at', windowStart)
      .limit(PROXY_RATE_LIMIT_MAX);
    if ((recentProxy?.length ?? 0) >= PROXY_RATE_LIMIT_MAX) {
      return response({ ok: false, reason: 'proxy limit' }, 200);
    }
  }

  // 自己应聘才验证邮箱，再做头像校验：免码 token（验哈希 + 邮箱匹配 + 未过期）
  // 或 6 位验证码（原子消费，同一码只能用一次）。失败直接返回，
  // 不调 RPC、不写申请行；token 无效/过期返回 400，让前端回落收码流程。
  // candidate_email_verified：自己应聘恒为 true（验的就是候选人邮箱）；
  // 代填恒为 false（代填不用验证码）。
  const candidateEmailVerified = !isProxy;
  let issuedToken: { token: string; expiresAt: string } | null = null;
  if (!isProxy) {
    if (verifyToken) {
      const tokenOk = await isVerifiedTokenValid(admin, qqEmail, verifyToken, serviceKey);
      if (!tokenOk) {
        return response({ ok: false, reason: VERIFY_TOKEN_INVALID }, 400);
      }
    } else {
      const verified = await consumeCode(admin, qqEmail, code, serviceKey);
      if (!verified) {
        return response({ ok: false, reason: VERIFY_FAILED }, 200);
      }
      issuedToken = await issueVerifiedToken(admin, qqEmail, serviceKey);
    }
  }

  // QQ 头像校验：候选人没留邮箱时没有 QQ 号可验，跳过（留备注请人工核对）。
  const avatar = qqEmail === '' ? 'unknown' : await checkAvatar(qqNumber);

  if (avatar === 'no') {
    // 没换过头像：大概率是假号。直接拒绝并写清原因，不重复写同一条。
    const { data: existing } = await admin
      .from('recruit_applications')
      .select('id, status')
      .eq('position_id', positionId)
      .eq('qq_email', qqEmail)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existing && (existing.status === 'pending' || existing.status === 'approved')) {
      return response({ ok: false, reason: 'already applied' }, 200);
    }
    if (!existing) {
      const { error: insertError } = await admin.from('recruit_applications').insert({
        position_id: positionId,
        name,
        qq_email: qqEmail,
        phone,
        intro,
        experience,
        status: 'rejected',
        admin_note: AUTO_REJECT_NOTE,
        is_proxy: isProxy,
        recommender_email: isProxy ? recommenderEmail : null,
        recommender_name: isProxy ? recommenderName : null,
        candidate_email_verified: candidateEmailVerified,
      });
      if (insertError) {
        return response({ ok: false, reason: '提交失败，请稍后重试。' }, 500);
      }
    }
    return response({
      ok: false,
      avatarCheck: 'missing',
      reason: '该 QQ 邮箱未设置头像，无法验证为真实 QQ 邮箱，请更换已设置头像的 QQ 邮箱后重新申请。',
    });
  }

  // 有头像，或腾讯那边拉不到（放行，但留备注给后台人工核对）。
  // 入职照片（可选）：QQ 头像校验通过后才处理——没 QQ 头像被拒的申请不存照片。
  // 服务端再验一次类型（魔数）与大小，不信任前端；原图与小图都存 avatars 桶
  // recruit/<uuid>/…，与现有头像同一桶、同目录派生小图约定（…_128.jpg）。
  let photoPath = '';
  const uploadedPhotoPaths: string[] = [];
  if (photoFile) {
    const folder = crypto.randomUUID();
    const fileId = crypto.randomUUID();
    const checked = await readPhotoFile(photoFile);
    if ('error' in checked) {
      return response({ ok: false, reason: checked.error }, 400);
    }
    photoPath = `recruit/${folder}/${fileId}.${checked.extension}`;
    const { error: uploadError } = await admin.storage.from('avatars').upload(photoPath, checked.bytes, {
      contentType: checked.contentType,
      cacheControl: '31536000',
      upsert: false,
    });
    if (uploadError) {
      return response({ ok: false, reason: '照片上传失败，请稍后重试。' }, 500);
    }
    uploadedPhotoPaths.push(photoPath);
    // 小图尽力而为：无效或上传失败只丢小图，不拦提交（列表回落原图，与站内约定一致）。
    if (photoThumbFile) {
      const thumbChecked = await readPhotoFile(photoThumbFile);
      if (!('error' in thumbChecked)) {
        const thumbPath = `recruit/${folder}/${fileId}_128.jpg`;
        const { error: thumbError } = await admin.storage.from('avatars').upload(thumbPath, thumbChecked.bytes, {
          contentType: thumbChecked.contentType,
          cacheControl: '31536000',
          upsert: false,
        });
        if (!thumbError) uploadedPhotoPaths.push(thumbPath);
      }
    }
  }

  const { data: applicationId, error: rpcError } = await admin.rpc('submit_recruit_application', {
    p_position_id: positionId,
    p_name: name,
    p_qq_email: qqEmail,
    p_phone: phone,
    p_intro: intro,
    p_experience: experience,
    p_photo_path: photoPath,
  });
  if (rpcError) {
    // 提交失败：刚传的照片成孤儿文件，尽力删掉，不阻塞错误返回。
    if (uploadedPhotoPaths.length) {
      await admin.storage.from('avatars').remove(uploadedPhotoPaths).catch(() => {});
    }
    return response({ ok: false, reason: rpcError.message || '提交失败，请稍后重试。' }, 200);
  }
  // 没留邮箱的代填：备注请人工核对身份；头像拉不到时备注请人工核对。
  const avatarNote = qqEmail === '' ? NO_EMAIL_NOTE : avatar === 'unknown' ? AVATAR_UNAVAILABLE_NOTE : null;
  if (avatarNote) {
    await admin
      .from('recruit_applications')
      .update({ admin_note: avatarNote })
      .eq('id', applicationId);
  }

  // 代填字段落库：submit_recruit_application RPC 不收这几个字段，
  // 由本函数在 RPC 成功后直接补写（与上头像校验备注同一写法）。
  // candidate_email_verified：自己应聘恒为 true（验的就是候选人邮箱）；
  // 代填恒为 false（代填不用验证码）。
  await admin
    .from('recruit_applications')
    .update({
      ...(isProxy
        ? {
            is_proxy: true,
            recommender_email: recommenderEmail,
            recommender_name: recommenderName,
          }
        : {}),
      candidate_email_verified: candidateEmailVerified,
    })
    .eq('id', applicationId);

  // 提交成功：给应聘者发一封“已收到申请”的确认信（走已有的 email-dispatch，
  // 类别 recruit_notice / 来源 recruit-notify 已在白名单里，不用另加类别）。
  // 事件 key 带申请 id，重复调用不会重复发信。发信失败也不影响提交结果。
  // 候选人没留邮箱时没有收件人，不发确认信。
  let confirmationEmailSent = false;
  if (qqEmail) try {
    const r = await fetch(`${url}/functions/v1/email-dispatch`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: qqEmail,
        subject: `已收到您的应聘申请——${position.title}`,
        text:
          `${name} 您好：\n\n我们已收到您应聘${COMPANY}「${position.title}」一职的申请，正在审核中。\n\n` +
          `审核结果会发到这个 QQ 邮箱，请留意查收；也可以随时在招聘页“查询申请进度”里凭这个邮箱查看进度。\n\n${COMPANY} 人事部`,
        category: 'recruit_notice',
        source: 'recruit-notify',
        eventKey: `recruit:received:${applicationId}`,
        referenceId: String(applicationId),
      }),
    });
    const dispatchResult = await r.json().catch(() => ({}));
    confirmationEmailSent = r.ok && dispatchResult?.ok === true;
  } catch {
    confirmationEmailSent = false;
  }

  // 代填通知（仅 is_proxy 且有候选人邮箱时发）：给候选人发一封“有人帮你应聘”的邮件。
  // 发信失败不影响提交结果（申请已经收到，管理员审核是兜底）。
  if (isProxy && qqEmail) {
    try {
      await sendProxyNotice(admin, url, serviceKey, {
        applicationId,
        qqEmail,
        name,
        positionTitle: position.title,
        recommenderEmail,
        recommenderName,
      });
    } catch {
      // 通知发不出去也不影响提交结果。
    }
  }

  return response({
    ok: true,
    id: applicationId,
    avatarCheck: avatar,
    confirmationEmailSent,
    photoPath,
    ...(issuedToken ? { verify_token: issuedToken.token, verify_expires_at: issuedToken.expiresAt } : {}),
  });
});
