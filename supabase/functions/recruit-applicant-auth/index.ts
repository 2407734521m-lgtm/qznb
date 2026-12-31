import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 应聘者账号（QQ 邮箱 + 专属代码登录），公开入口。
// 动作（JSON body，update_avatar 走 multipart）：
// - set_pin { qq_email, pin, verify_token }：提交聘请成功后设专属代码，
//   用功能 A 的免码 token 验身份；已设过代码的走 reset_pin，不覆盖。
// - login { qq_email, pin }：校验加盐 SHA-256 哈希，通过发会话 token
//   （随机 32 字节 hex，只存 SHA-256 哈希到 recruit_applicant_sessions，
//   有效期 30 天）。账号不存在与代码错误返回同一句，不透露是哪一个不对。
// - profile { session_token }：返回该邮箱的申请列表（职位、状态）、
//   现任职位（已通过的申请）、头像（avatar_path；有值时服务端签 1 小时
//   有效的签名链接返回 avatar_url，没值时前端用 QQ 头像地址兜底）。
// - update_avatar { session_token, photo }：沿用入职照片口径
//   （JPG/PNG/WebP ≤2MB、验魔数），存 avatars 桶 applicant/<QQ号>/…，
//   更新 accounts.avatar_path。
// - reset_pin { qq_email, code, pin }：忘记代码时走验证码重设，code 是
//   recruit-verify 发的 pin_reset 用途 6 位码（服务端原子消费）；
//   先验代码强度再消费码，弱码不烧码。未设过代码的也能用这条设代码。
// 专属代码规则（前后端同口径）：纯数字 6–12 位；拒绝全相同、连续
// 递增/递减、以及小黑名单常见弱码。会话校验每次服务端做，前端不藏权限。
// 注意：本函数是公开入口，部署时 verify_jwt 必须为 false（申请人没有登录态）。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^\d{6}$/;
const VERIFIED_TOKEN_HEX_RE = /^[0-9a-f]{64}$/;
const SESSION_TOKEN_HEX_RE = /^[0-9a-f]{64}$/;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;

// 入职照片同口径：JPG/PNG/WebP ≤ 2MB，服务端按魔数验类型。
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

// 专属代码小黑名单：常见弱码（前后端同口径）。
const PIN_BLACKLIST = new Set([
  '123456', '111111', '000000', '123123', '666666', '888888',
  '12345678', '87654321', '00000000', '11111111',
  '123456789', '987654321', '112233', '123321', '520520', '1314520',
]);

/**
 * 专属代码强度：纯数字 6–12 位；拒绝全相同、连续递增/递减、黑名单弱码。
 * 通过返回 null，不通过返回中文原因（前端用同一份规则先拦一遍）。
 */
function validatePin(pin: string): string | null {
  if (!/^\d{6,12}$/.test(pin)) return '代码只能是 6 到 12 位纯数字。';
  if (/^(\d)\1+$/.test(pin)) return '代码不能是全相同的数字，例如 111111。';
  if (PIN_BLACKLIST.has(pin)) return '这个代码太常见了，换一个不好猜的。';
  let ascending = true;
  let descending = true;
  for (let i = 1; i < pin.length; i++) {
    const diff = pin.charCodeAt(i) - pin.charCodeAt(i - 1);
    if (diff !== 1) ascending = false;
    if (diff !== -1) descending = false;
  }
  if (ascending || descending) return '代码不能是连续的数字，例如 123456、654321。';
  return null;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteCount: number): string {
  return [...crypto.getRandomValues(new Uint8Array(byteCount))]
    .map((value) => value.toString(16).padStart(2, '0')).join('');
}

/** 功能 A 的免码 token 校验（与 recruit-verify / recruit-apply 同口径）。 */
async function verifyVerifiedToken(
  admin: SupabaseClient,
  pepper: string,
  email: string,
  token: string,
): Promise<boolean> {
  if (!VERIFIED_TOKEN_HEX_RE.test(token)) return false;
  const hash = await sha256Hex(`${pepper}:verified:${email}:${token}`);
  const { data } = await admin
    .from('recruit_verified_emails')
    .select('expires_at')
    .eq('qq_email', email)
    .eq('token_hash', hash)
    .maybeSingle();
  if (!data) return false;
  return Date.parse(data.expires_at) > Date.now();
}

/** 消费一张 pin_reset 验证码（与 recruit-verify 的 consumeCode 同口径）。 */
async function consumePinResetCode(
  admin: SupabaseClient,
  pepper: string,
  email: string,
  code: string,
): Promise<'ok' | 'bad'> {
  const hash = await sha256Hex(`${pepper}:${email}:pin_reset:${code}`);
  const { data } = await admin
    .from('recruit_apply_challenges')
    .select('expires_at, attempt_count')
    .eq('qq_email', email)
    .eq('purpose', 'pin_reset')
    .maybeSingle();
  if (!data) return 'bad';
  if (Date.parse(data.expires_at) <= Date.now()) return 'bad';
  if ((data.attempt_count ?? 0) >= MAX_ATTEMPTS) return 'bad';
  const attempts = (data.attempt_count ?? 0) + 1;
  // CAS 更新：只有哈希对得上才删行；错码只把 attempt_count +1。
  const { error: consumeError, count } = await admin
    .from('recruit_apply_challenges')
    .delete({ count: 'exact' })
    .eq('qq_email', email)
    .eq('purpose', 'pin_reset')
    .eq('code_hash', hash);
  if (consumeError) return 'bad';
  if ((count ?? 0) !== 1) {
    await admin
      .from('recruit_apply_challenges')
      .update({ attempt_count: attempts })
      .eq('qq_email', email)
      .eq('purpose', 'pin_reset');
    return 'bad';
  }
  return 'ok';
}

async function hashPin(pepper: string, salt: string, pin: string): Promise<string> {
  return sha256Hex(`${pepper}:${salt}:${pin}`);
}

/** 校验会话 token，返回对应的 QQ 邮箱；无效/过期返回 null。 */
async function verifySession(
  admin: SupabaseClient,
  pepper: string,
  token: string,
): Promise<string | null> {
  if (!SESSION_TOKEN_HEX_RE.test(token)) return null;
  const hash = await sha256Hex(`${pepper}:session:${token}`);
  const { data } = await admin
    .from('recruit_applicant_sessions')
    .select('qq_email, expires_at')
    .eq('token_hash', hash)
    .maybeSingle();
  if (!data) return null;
  if (Date.parse(data.expires_at) <= Date.now()) {
    await admin.from('recruit_applicant_sessions').delete().eq('token_hash', hash);
    return null;
  }
  return data.qq_email;
}

/** 魔数验图片类型（与 recruit-apply 同款）：只认 JPG / PNG / WebP。 */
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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
  }
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const contentType = req.headers.get('content-type') ?? '';
  const isMultipart = contentType.includes('multipart/form-data');
  let body: Record<string, unknown> = {};
  let photo: { bytes: Uint8Array } | null = null;
  try {
    if (isMultipart) {
      const form = await req.formData();
      for (const [key, value] of form.entries()) {
        if (value instanceof File) {
          if (key === 'photo') {
            photo = { bytes: new Uint8Array(await value.arrayBuffer()) };
          }
        } else {
          body[key] = value;
        }
      }
    } else {
      body = (await req.json()) as Record<string, unknown>;
    }
  } catch {
    return json({ ok: false, reason: '请求内容读不出来，请重试。' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action : '';
  const qqEmail = typeof body.qq_email === 'string' ? body.qq_email.trim().toLowerCase() : '';
  const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
  const sessionToken = typeof body.session_token === 'string' ? body.session_token.trim() : '';

  // ---------- set_pin：提交聘请成功后设专属代码（凭功能 A 的免码 token） ----------
  if (action === 'set_pin') {
    if (!EMAIL_RE.test(qqEmail)) return json({ ok: false, reason: 'bad email' }, 400);
    const pinProblem = validatePin(pin);
    if (pinProblem) return json({ ok: false, reason: `bad pin: ${pinProblem}` }, 400);
    const verifyToken = typeof body.verify_token === 'string' ? body.verify_token.trim() : '';
    const tokenOk = await verifyVerifiedToken(admin, serviceKey, qqEmail, verifyToken);
    if (!tokenOk) return json({ ok: false, reason: 'verify_token_invalid' }, 400);
    const { data: existing } = await admin
      .from('recruit_applicant_accounts')
      .select('qq_email')
      .eq('qq_email', qqEmail)
      .maybeSingle();
    if (existing) return json({ ok: false, reason: 'pin already set' }, 400);
    const salt = randomHex(16);
    const pinHash = await hashPin(serviceKey, salt, pin);
    const { error } = await admin.from('recruit_applicant_accounts').insert({
      qq_email: qqEmail,
      pin_hash: pinHash,
      pin_salt: salt,
    });
    if (error) return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
    return json({ ok: true });
  }

  // ---------- login：QQ 邮箱 + 专属代码登录 ----------
  if (action === 'login') {
    if (!EMAIL_RE.test(qqEmail) || !pin) {
      return json({ ok: false, reason: '邮箱或代码不正确。' }, 401);
    }
    const { data: account } = await admin
      .from('recruit_applicant_accounts')
      .select('pin_hash, pin_salt')
      .eq('qq_email', qqEmail)
      .maybeSingle();
    if (!account) return json({ ok: false, reason: '邮箱或代码不正确。' }, 401);
    const suppliedHash = await hashPin(serviceKey, account.pin_salt, pin);
    if (!constantTimeEqual(account.pin_hash, suppliedHash)) {
      return json({ ok: false, reason: '邮箱或代码不正确。' }, 401);
    }
    const token = randomHex(32);
    const tokenHash = await sha256Hex(`${serviceKey}:session:${token}`);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    const { error } = await admin.from('recruit_applicant_sessions').insert({
      token_hash: tokenHash,
      qq_email: qqEmail,
      expires_at: expiresAt,
    });
    if (error) return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
    return json({ ok: true, session_token: token, expires_at: expiresAt, qq_email: qqEmail });
  }

  // ---------- profile：我的申请列表 + 现任职位 + 头像 ----------
  if (action === 'profile') {
    const email = await verifySession(admin, serviceKey, sessionToken);
    if (!email) return json({ ok: false, reason: '登录已过期，请重新登录。' }, 401);
    const { data: applications } = await admin
      .from('recruit_applications')
      .select('id, position_id, name, status, created_at')
      .eq('qq_email', email)
      .order('created_at', { ascending: false });
    const rows = applications ?? [];
    const name = rows.length > 0 ? (rows[0].name ?? '') : '';
    const positionIds = [...new Set(rows.map((r) => r.position_id))];
    const titles = new Map<number, string>();
    if (positionIds.length > 0) {
      const { data: positions } = await admin
        .from('recruit_positions')
        .select('id, title')
        .in('id', positionIds);
      for (const p of positions ?? []) titles.set(p.id, p.title);
    }
    const list = rows.map((r) => ({
      id: r.id,
      position_id: r.position_id,
      position_title: titles.get(r.position_id) ?? '未知职位',
      status: r.status,
      created_at: r.created_at,
    }));
    const currentPositions = list
      .filter((r) => r.status === 'approved')
      .map((r) => r.position_title);
    const { data: account } = await admin
      .from('recruit_applicant_accounts')
      .select('avatar_path')
      .eq('qq_email', email)
      .maybeSingle();
    const avatarPath = account?.avatar_path ?? null;
    let avatarUrl: string | null = null;
    if (avatarPath) {
      const { data: signed } = await admin.storage.from('avatars').createSignedUrl(avatarPath, 3600);
      avatarUrl = signed?.signedUrl ?? null;
    }
    return json({
      ok: true,
      qq_email: email,
      name,
      avatar_path: avatarPath,
      avatar_url: avatarUrl,
      applications: list,
      current_positions: currentPositions,
    });
  }

  // ---------- update_avatar：换头像（JPG/PNG/WebP ≤2MB、验魔数） ----------
  if (action === 'update_avatar') {
    const email = await verifySession(admin, serviceKey, sessionToken);
    if (!email) return json({ ok: false, reason: '登录已过期，请重新登录。' }, 401);
    if (!photo || photo.bytes.length === 0) {
      return json({ ok: false, reason: '请先选择一张照片。' }, 400);
    }
    if (photo.bytes.length > MAX_PHOTO_BYTES) {
      return json({ ok: false, reason: '照片不能超过 2MB，请换一张小一点的。' }, 400);
    }
    const detected = detectImageType(photo.bytes);
    if (!detected) {
      return json({ ok: false, reason: '仅支持 JPG / PNG / WebP 格式的照片。' }, 400);
    }
    const qqNumber = email.split('@')[0];
    const photoPath = `applicant/${qqNumber}/${crypto.randomUUID()}.${detected.extension}`;
    const { error: uploadError } = await admin.storage.from('avatars').upload(photoPath, photo.bytes, {
      contentType: detected.contentType,
      upsert: false,
    });
    if (uploadError) return json({ ok: false, reason: '照片上传失败，请稍后重试。' }, 500);
    const { error: updateError } = await admin
      .from('recruit_applicant_accounts')
      .update({ avatar_path: photoPath, updated_at: new Date().toISOString() })
      .eq('qq_email', email);
    if (updateError) {
      await admin.storage.from('avatars').remove([photoPath]).catch(() => {});
      return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
    }
    const { data: signed } = await admin.storage.from('avatars').createSignedUrl(photoPath, 3600);
    return json({ ok: true, avatar_path: photoPath, avatar_url: signed?.signedUrl ?? null });
  }

  // ---------- reset_pin：忘记代码时走验证码重设 ----------
  if (action === 'reset_pin') {
    if (!EMAIL_RE.test(qqEmail)) return json({ ok: false, reason: 'bad email' }, 400);
    const pinProblem = validatePin(pin);
    if (pinProblem) return json({ ok: false, reason: `bad pin: ${pinProblem}` }, 400);
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!CODE_RE.test(code)) return json({ ok: false, reason: '验证码错误或已过期。' }, 400);
    const consumed = await consumePinResetCode(admin, serviceKey, qqEmail, code);
    if (consumed !== 'ok') return json({ ok: false, reason: '验证码错误或已过期。' }, 400);
    const salt = randomHex(16);
    const pinHash = await hashPin(serviceKey, salt, pin);
    const { error } = await admin.from('recruit_applicant_accounts').upsert({
      qq_email: qqEmail,
      pin_hash: pinHash,
      pin_salt: salt,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'qq_email' });
    if (error) return json({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
    return json({ ok: true });
  }

  return json({ ok: false, reason: '未知的操作。' }, 400);
});
