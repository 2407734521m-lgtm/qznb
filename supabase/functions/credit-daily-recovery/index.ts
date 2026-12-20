// 工单 #55 第 12 批（514）：每日回分 Edge Function credit-daily-recovery。
//
// 触发：走第 5 批 report-scheduler 的现成做法——每日 cron 03:05 Asia/Shanghai
// POST 一次本函数（~/workspace/tools/credit-daily-recovery-tick.py），不另起
// 不受管的定时器，不用 pg_cron。调用方身份二选一：
// - 内部定时器：apikey 头 = SUPABASE_SERVICE_ROLE_KEY，或 Bearer
//   <redacted> JWT——网关 verify_jwt 已验签，函数只认
//   payload.role = 'service_role'（与 report-scheduler v2 同款做法；
//   外部拿不到函数进程内的新版 secret key，Management API 返回的旧
//   secret key 网关直接拒，旧版 service_role JWT 又对不上进程内的
//   环境变量值）；
// - 超管手动触发：Bearer 用户 JWT + my_role() = 'super_admin'。
// verify_jwt 保持 true（默认），网关先验 JWT。
//
// 行为（run）：调 SECURITY DEFINER 的 credit_daily_recovery()，给连续 7 天
// 无违规且分数未满的成员 +2 分，同日不重复；分数回到恢复阈值（70）时自动
// 解除信用自动限制。返回 {recovered, lifted, at}；回分事件与自动解除的
// 审计行由 SQL 层写，本函数不直接写业务表、不发邮件。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) {
    return response({ error: 'Supabase 函数环境变量未配置。' }, 500);
  }

  // 身份二选一：内部定时器（service key 或网关已验签的 service_role JWT）
  // 或超管手动触发（用户 JWT）。网关 verify_jwt=true 已验过 Authorization
  // 里 JWT 的签名，函数读 payload.role 是可信的；service_role 只有持有
  // 本项目 service key 的一方才能拿到。
  function jwtRole(authHeader: string): string {
    const token = authHeader.replace(/^Bearer\s+/i, '');
    const parts = token.split('.');
    if (parts.length !== 3) return '';
    try {
      let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const payload = JSON.parse(atob(b64)) as { role?: unknown };
      return typeof payload.role === 'string' ? payload.role : '';
    } catch {
      return '';
    }
  }
  const apikey = req.headers.get('apikey') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  const isInternal = apikey === serviceKey || jwtRole(authHeader) === 'service_role';
  if (!isInternal) {
    if (!authHeader.startsWith('Bearer ')) {
      return response({ error: '请先登录。' }, 401);
    }
    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userError } = await caller.auth.getUser();
    if (userError || !userData.user) {
      return response({ error: '登录已失效，请重新登录。' }, 401);
    }
    const { data: role, error: roleError } = await caller.rpc('my_role');
    if (roleError || role !== 'super_admin') {
      return response({ error: '仅超管可以触发每日回分。' }, 403);
    }
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json().catch(() => ({}));
  } catch {
    body = {};
  }
  const action = typeof body.action === 'string' ? body.action : 'run';
  if (action !== 'run') {
    return response({ error: 'unknown action' }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: result, error: recoveryError } = await admin.rpc('credit_daily_recovery');
  if (recoveryError) {
    return response({ error: 'credit_daily_recovery failed', detail: recoveryError.message }, 500);
  }
  const summary =
    typeof result === 'object' && result !== null
      ? (result as { recovered?: unknown; lifted?: unknown })
      : {};
  return response({
    recovered: typeof summary.recovered === 'number' ? summary.recovered : 0,
    lifted: typeof summary.lifted === 'number' ? summary.lifted : 0,
    at: new Date().toISOString(),
  });
});
