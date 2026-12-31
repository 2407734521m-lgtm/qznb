import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 招聘：申请新增岗位（薄入口）。游客不用登录，但必须先过 QQ 头像检查：
// 拉 https://q1.qlogo.cn/g?b=qq&nk={QQ号}&s=100 的头像算哈希，和腾讯默认头像比；
// 一样就是没换过头像，大概率是假号，直接拒绝，不调 RPC、不写申请行。
// 校验只在服务端做，前端不参与判断，防止绕过。
// 邮箱验证码已取消（2026-12-31）：不再收码、不用免码 token，与应聘提交
// （recruit-apply，2026-12-31 改头像确认）同一口径。前端是
// “查看头像 → 这是你吗？”确认；服务端以 QQ 头像检查为关口。
// 腾讯那边拉不到头像时放行（与 recruit-apply 同款）。
// 注意：本函数是公开入口，部署时 verify_jwt 必须为 false（申请人没有登录态）。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const QQ_NUMBER_RE = /^\d{5,12}$/;

// 腾讯默认头像（未设置头像的 QQ 返回的同一张图），SHA-256，2026-11-28 实测。
// 对应 md5 4700116072a9eba9330a81fbbe49b7d5，PNG 100x100，5894 字节。
// Deno 的 Web Crypto 不支持 MD5，所以用 SHA-256 比对。
// 与 recruit-apply 同一个常量，改一处时两处一起改。
const DEFAULT_AVATAR_SHA256 =
  '2d2cf213888d3bd322be7e5a819e248eebab9c48d482b9dcf1ea1d5db85ac4a3';
const AVATAR_TIMEOUT_MS = 8000;
const AVATAR_URL = (qq: string) => `https://q1.qlogo.cn/g?b=qq&nk=${qq}&s=100`;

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return response({ ok: false, reason: '请求内容格式不正确。' }, 400);
  }

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  const department = typeof payload.department === 'string' ? payload.department.trim() : '';
  const salaryMin =
    typeof payload.salaryMin === 'number' && Number.isInteger(payload.salaryMin) ? payload.salaryMin : null;
  const salaryMax =
    typeof payload.salaryMax === 'number' && Number.isInteger(payload.salaryMax) ? payload.salaryMax : null;
  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  const qqEmail = typeof payload.qqEmail === 'string' ? payload.qqEmail.trim().toLowerCase() : '';

  if (!title || title.length > 30) {
    return response({ ok: false, reason: 'bad title' }, 400);
  }
  if (department.length > 20) {
    return response({ ok: false, reason: 'bad department' }, 400);
  }
  if (!EMAIL_RE.test(qqEmail) || qqEmail.length > 254) {
    return response({ ok: false, reason: 'bad email' }, 400);
  }
  if (!QQ_NUMBER_RE.test(qqEmail.split('@')[0])) {
    return response({ ok: false, reason: '请填写 QQ 邮箱（QQ 号@qq.com），例如：123456@qq.com。' }, 400);
  }
  if (salaryMin !== null && salaryMin < 0) {
    return response({ ok: false, reason: 'bad salary' }, 400);
  }
  if (salaryMax !== null && salaryMax < 0) {
    return response({ ok: false, reason: 'bad salary' }, 400);
  }
  if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
    return response({ ok: false, reason: 'bad salary' }, 400);
  }
  if (description.length > 2000) {
    return response({ ok: false, reason: 'bad text' }, 400);
  }

  // QQ 头像检查：没换过头像直接拒绝，不调 RPC、不写申请行；
  // 腾讯那边拉不到时放行（与 recruit-apply 同款）。
  const avatar = await checkAvatar(qqEmail.split('@')[0]);
  if (avatar === 'no') {
    return response({
      ok: false,
      avatarCheck: 'missing',
      reason: '该 QQ 邮箱未设置头像，无法验证为真实 QQ 邮箱，请更换已设置头像的 QQ 邮箱后重新申请。',
    });
  }

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    return response({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: requestId, error: rpcError } = await admin.rpc('submit_recruit_position_request', {
    p_title: title,
    p_department: department === '' ? '综合' : department,
    p_salary_min: salaryMin,
    p_salary_max: salaryMax,
    p_description: description,
    p_qq_email: qqEmail,
  });
  if (rpcError) {
    return response({ ok: false, reason: rpcError.message || '提交失败，请稍后重试。' }, 200);
  }
  return response({
    ok: true,
    id: requestId,
    avatarCheck: avatar,
  });
});
