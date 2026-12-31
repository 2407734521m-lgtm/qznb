import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 招聘：申请新增岗位（薄入口）。游客不用登录，但必须先过邮箱验证码：
// 先在 recruit_apply_challenges 里原子消费 purpose='position_request' 的
// 6 位验证码（SHA-256 哈希、常数时间比对、10 分钟过期、最多试 5 次，
// 与 recruit-verify 同一套做法），验码通过后才调 submit_recruit_position_request
// RPC 写申请行。错码 / 过期 / 已消费直接返回失败，不调 RPC、不写申请行。
// 该 RPC 自 20261231030000 迁移起只授 service_role，直调会被权限拦住，
// 唯一入口就是本函数。前端只做输入与倒计时展示，不参与判断。
// 注意：本函数是公开入口，部署时 verify_jwt 必须为 false（申请人没有登录态）。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const QQ_NUMBER_RE = /^\d{5,12}$/;
const CODE_RE = /^\d{6}$/;
const MAX_ATTEMPTS = 5;
const PURPOSE = 'position_request';
const VERIFY_FAILED = '验证码错误或已过期。';

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function hashCode(email: string, code: string, pepper: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${pepper}:${PURPOSE}:${email}:${code}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i += 1) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

/**
 * 原子消费验证码：过期 / 超试 / 错码 / 已消费都返回 false。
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
    .eq('purpose', PURPOSE)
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
    .eq('purpose', PURPOSE)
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
    .eq('purpose', PURPOSE)
    .eq('code_hash', challenge.code_hash)
    .eq('attempt_count', nextAttempt)
    .select('qq_email')
    .maybeSingle();
  return Boolean(consumed);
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
  const code = typeof payload.code === 'string' ? payload.code.trim() : '';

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
  if (!CODE_RE.test(code)) {
    return response({ ok: false, reason: VERIFY_FAILED }, 400);
  }

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    return response({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 先验码：错码 / 过期 / 已消费直接返回失败，不调 RPC、不写申请行。
  const verified = await consumeCode(admin, qqEmail, code, serviceKey);
  if (!verified) return response({ ok: false, reason: VERIFY_FAILED }, 200);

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
  return response({ ok: true, id: requestId });
});
