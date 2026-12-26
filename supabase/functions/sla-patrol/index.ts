// 工单 #55 第 17 批（576 / 581）：工单 SLA 巡查 Edge Function sla-patrol。
//
// 触发：sla-patrol-tick.py 每 5 分钟调一次 {"action":"run"}（与巡查同频，
// 独立 cron，不改巡查任务体），不另起不受管的定时器，不用 pg_cron。
// 调用方身份二选一（与 credit-daily-recovery 同款）：
// - 内部定时器：apikey 头 = SUPABASE_SERVICE_ROLE_KEY，或 Bearer
//   <redacted> JWT——网关 verify_jwt 已验签，函数只认
//   payload.role = 'service_role'；
// - 超管手动触发：Bearer 用户 JWT + my_role() = 'super_admin'。
// verify_jwt 保持 true（默认），网关先验 JWT。
//
// 行为（run）：调 SECURITY DEFINER 的 sla_patrol()（提醒 / 升级 / 站内信
// 通知全在 SQL 层做，幂等），再给本轮新升级的每单每种超时、每位超管发
// 一封邮件（email-dispatch：category='sla_notice'、source='sla-patrol'，
// eventKey='sla-escalation:<order_id>:<kind>:<admin_id>'，重发返回
// duplicate，不重复发信）。提醒只写站内信，不发邮件。返回
// {reminders, escalations, notified, emails_sent, emails_failed,
// emails_skipped, at}。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_DISPATCH_CATEGORY = 'sla_notice';
const EMAIL_DISPATCH_SOURCE = 'sla-patrol';

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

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
      return response({ error: '仅超管可以触发工单 SLA 巡查。' }, 403);
    }
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json().catch(() => ({}));
  } catch {
    body = {};
  }
  const action = typeof body.action === 'string' ? body.action : 'run';

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  if (action === 'ping') {
    const { count: rules } = await admin
      .from('work_order_slas')
      .select('id', { count: 'exact', head: true });
    const { count: openOrders } = await admin
      .from('zhi_work_orders')
      .select('id', { count: 'exact', head: true })
      .in('status', ['awaiting_confirm', 'confirmed', 'in_progress']);
    return response({
      ok: true,
      rules: rules ?? 0,
      open_orders: openOrders ?? 0,
      at: new Date().toISOString(),
    });
  }

  if (action !== 'run') {
    return response({ error: 'unknown action' }, 400);
  }

  const { data: result, error: patrolError } = await admin.rpc('sla_patrol');
  if (patrolError) {
    return response({ error: 'sla_patrol failed', detail: patrolError.message }, 500);
  }
  const summary =
    typeof result === 'object' && result !== null
      ? (result as {
          reminders?: unknown;
          escalations?: unknown;
          notified?: unknown;
          escalated?: unknown;
        })
      : {};
  const escalated = Array.isArray(summary.escalated) ? summary.escalated : [];

  // 邮件腿（581 的邮件部分）：本轮新升级的每单每种超时，给每位超管发一封。
  let emailsSent = 0;
  let emailsFailed = 0;
  let emailsSkipped = 0;
  const emailErrors: Array<Record<string, unknown>> = [];
  if (escalated.length > 0) {
    const { data: superAdmins } = await admin
      .from('profiles')
      .select('id')
      .eq('role', 'super_admin');
    const adminIds = (superAdmins ?? []).map((p) => p.id as string);
    const emailByProfile = new Map<string, string>();
    if (adminIds.length > 0) {
      const { data: emails } = await admin
        .from('profile_emails')
        .select('profile_id, email')
        .in('profile_id', adminIds);
      for (const row of emails ?? []) {
        if (typeof row.email === 'string' && row.email) {
          emailByProfile.set(row.profile_id as string, row.email);
        }
      }
    }
    for (const item of escalated) {
      const order = item as { order_id?: unknown; title?: unknown; kinds?: unknown };
      const orderId = typeof order.order_id === 'number' ? order.order_id : 0;
      const title = typeof order.title === 'string' ? order.title : '';
      const kinds = Array.isArray(order.kinds) ? order.kinds : [];
      for (const kind of kinds) {
        const kindText = kind === 'first_response' ? '首次响应' : kind === 'resolve' ? '解决' : String(kind);
        for (const adminId of adminIds) {
          const to = emailByProfile.get(adminId);
          if (!to) {
            emailsSkipped += 1;
            continue;
          }
          try {
            const res = await fetch(`${url}/functions/v1/email-dispatch`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                apikey: serviceKey,
                Authorization: `Bearer ${serviceKey}`,
              },
              body: JSON.stringify({
                to,
                subject: `工单 SLA 超时升级：#${orderId}`,
                text: `工单 #${orderId}「${title}」${kindText}已超时，优先级已升为紧急。请到管理后台「给栀的工单」处理。`,
                category: EMAIL_DISPATCH_CATEGORY,
                source: EMAIL_DISPATCH_SOURCE,
                eventKey: `sla-escalation:${orderId}:${kind}:${adminId}`,
                recipientUserId: adminId,
                referenceId: String(orderId),
              }),
            });
            const payload = await res.json().catch(() => ({}));
            if (res.ok && (payload.ok || payload.duplicate)) {
              emailsSent += 1;
            } else {
              emailsFailed += 1;
              if (emailErrors.length < 8) {
                emailErrors.push({
                  order_id: orderId,
                  kind,
                  status: res.status,
                  error: typeof payload.error === 'string' ? payload.error : null,
                  errorCode: typeof payload.errorCode === 'string' ? payload.errorCode : null,
                });
              }
            }
          } catch {
            emailsFailed += 1;
            if (emailErrors.length < 8) {
              emailErrors.push({ order_id: orderId, kind, status: 0, error: 'fetch_failed', errorCode: null });
            }
          }
        }
      }
    }
  }

  return response({
    reminders: typeof summary.reminders === 'number' ? summary.reminders : 0,
    escalations: typeof summary.escalations === 'number' ? summary.escalations : 0,
    notified: typeof summary.notified === 'number' ? summary.notified : 0,
    emails_sent: emailsSent,
    emails_failed: emailsFailed,
    emails_skipped: emailsSkipped,
    email_errors: emailErrors,
    at: new Date().toISOString(),
  });
});
