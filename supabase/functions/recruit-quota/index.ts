import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// 瑞氏集团招聘：满员职位「申请增加名额（扩招）」提交入口（公开，申请人不用登录）。
// 流程：先调 recruit-verify 验邮箱验证码（与应聘提交共用同一套验证码，
// 不另造第二套），验过才用 service_role 调 submit_recruit_quota_request 落库。
// recruit-verify 没部署、验码失败、验证码不对，都直接拒绝、不落库。
// 注意：本函数是公开入口，部署时 verify_jwt 必须为 false（申请人没有登录态）。
//
// 验证码对接约定（与邮箱验证码线一致，待该线落地后即通）：
//   POST {SUPABASE_URL}/functions/v1/recruit-verify
//   请求验证码：{ action: 'request_code', qqEmail, purpose: 'quota_increase' }
//   校验验证码：{ action: 'verify_code', qqEmail, code, purpose: 'quota_increase' }
//   验码成功返回 { ok: true }（验证码一次性消费）；失败返回 { ok: false, error }。
// 扩招请求不走 QQ 头像校验：头像校验是应聘提交那条线的（没头像直接拒绝，
// recruit-apply 里做，一字未动）；扩招只申请加名额、不占名额，防代填靠邮箱验证码。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const QQ_NUMBER_RE = /^\d{5,12}$/;

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * 调 recruit-verify 验码。返回 'ok' / 'bad-code' / 'unavailable' 三种结果：
 * recruit-verify 没部署（404/5xx/网络失败）算 unavailable，直接拒绝、不落库；
 * 验码接口明确说不通过算 bad-code：2xx 但 ok 不为 true，或 400（错码/过期/超次，
 * recruit-verify 对错码明确回 400，且错码已在该接口内计 attempt_count）；
 * 只有 { ok: true } 才算通过。
 */
async function verifyCode(
  url: string,
  serviceKey: string,
  qqEmail: string,
  code: string,
): Promise<'ok' | 'bad-code' | 'unavailable'> {
  let res: Response;
  try {
    res = await fetch(`${url}/functions/v1/recruit-verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'verify_code',
        qqEmail,
        code,
        purpose: 'quota_increase',
      }),
    });
  } catch {
    return 'unavailable';
  }
  let data: Record<string, unknown>;
  try {
    data = await res.json();
  } catch {
    return 'unavailable';
  }
  if (data && data.ok === true) return 'ok';
  // 400（错码/过期/超次）与 2xx 但 ok 不为 true 都是验码不通过；
  // 404/5xx 才是服务不可用。旧写法把任何非 2xx 都当 unavailable，
  // 错码也被报成 503“服务尚未上线”，bad-code 分支不可达。
  if (res.ok || res.status === 400) return 'bad-code';
  return 'unavailable';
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

  const positionId =
    typeof payload.positionId === 'number' && Number.isInteger(payload.positionId)
      ? payload.positionId
      : null;
  const requestedAdditional =
    typeof payload.requestedAdditional === 'number' && Number.isInteger(payload.requestedAdditional)
      ? payload.requestedAdditional
      : null;
  const reason = typeof payload.reason === 'string' ? payload.reason.trim() : '';
  const qqEmail = typeof payload.qqEmail === 'string' ? payload.qqEmail.trim().toLowerCase() : '';
  const code = typeof payload.code === 'string' ? payload.code.trim() : '';

  if (!positionId || positionId <= 0) {
    return response({ ok: false, reason: '职位不正确。' }, 400);
  }
  if (requestedAdditional === null || requestedAdditional < 1 || requestedAdditional > 10) {
    return response({ ok: false, reason: 'bad count' }, 400);
  }
  if (!EMAIL_RE.test(qqEmail) || qqEmail.length > 254) {
    return response({ ok: false, reason: 'bad email' }, 400);
  }
  const qqNumber = qqEmail.split('@')[0];
  if (!QQ_NUMBER_RE.test(qqNumber)) {
    return response({ ok: false, reason: '请填写 QQ 邮箱（QQ 号@qq.com），例如：123456@qq.com。' }, 400);
  }
  if (reason.length > 500) {
    return response({ ok: false, reason: 'bad text' }, 400);
  }
  if (!code) {
    return response({ ok: false, reason: '请先输入邮箱验证码。' }, 400);
  }

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    return response({ ok: false, reason: '服务暂时不可用，请稍后重试。' }, 500);
  }
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 先看职位还在不在招。
  const { data: position } = await admin
    .from('recruit_positions')
    .select('id, title, is_open')
    .eq('id', positionId)
    .maybeSingle();
  if (!position || !position.is_open) {
    return response({ ok: false, reason: 'position closed' }, 400);
  }

  // 招聘关闭时间：到了时间整个板块关闭，不再接受新请求（与 recruit-apply 同口径）。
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

  // 邮箱验证码：没验过、验码服务没上线，都直接拒绝、不落库。
  const verified = await verifyCode(url, serviceKey, qqEmail, code);
  if (verified === 'unavailable') {
    return response({ ok: false, reason: '邮箱验证服务尚未上线，请稍后再试。' }, 503);
  }
  if (verified === 'bad-code') {
    return response({ ok: false, reason: '验证码错误或已过期，请重新申请验证码。' }, 400);
  }

  const { data: requestId, error: rpcError } = await admin.rpc('submit_recruit_quota_request', {
    p_position_id: positionId,
    p_requested_additional: requestedAdditional,
    p_reason: reason,
    p_qq_email: qqEmail,
  });
  if (rpcError) {
    return response({ ok: false, reason: rpcError.message || '提交失败，请稍后重试。' }, 200);
  }
  return response({ ok: true, id: requestId });
});
