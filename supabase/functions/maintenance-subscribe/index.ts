import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  if (!url || !anonKey || !serviceKey) return response({ error: 'Supabase 函数环境变量未配置。' }, 500);

  const body = await req.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email)) return response({ error: '邮箱格式不正确' }, 400);

  // 访客 IP 转发：限流触发器 maintenance_private.enforce_notify_subscription_rate_limit()
  // 按 PostgREST request.headers 里的 cf-connecting-ip 计桶（每 IP 15 分钟 20 次）。
  // 本函数经 supabase-js 调 RPC 时若不带该头，网关会填 Supabase 侧出口 IP，
  // 全部订阅共用一个桶（线上实查 attempts 表只有 1 行、即共享出口 IP）。
  // 此处把入站请求的 cf-connecting-ip 原样转发过去，触发器即按真实访客 IP 计桶。
  // 校验只放行 IPv4 / IPv6 字面量；缺失或非法时不带头（行为与修复前一致，
  // 触发器仍会按旧逻辑 42501，订阅失败提示不变）。
  const visitorIp = (req.headers.get('cf-connecting-ip') ?? '').trim();
  const isIp = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(visitorIp)
    || (visitorIp.includes(':') && /^[0-9a-fA-F:]+$/.test(visitorIp));
  // Public submit path: anon client, no user login header.
  const caller = createClient(url, anonKey, {
    global: { headers: isIp ? { 'cf-connecting-ip': visitorIp } : {} },
    auth: { persistSession: false },
  });
  const { data: submitResult, error: submitError } = await caller.rpc(
    'submit_maintenance_subscription',
    { p_email: email },
  );
  if (submitError) return response({ error: '提交订阅失败，请稍后再试。' }, 500);
  if (!submitResult || submitResult.ok !== true) {
    const message = typeof submitResult?.error === 'string' ? submitResult.error : '提交订阅失败，请稍后再试。';
    const status = message.includes('频繁') ? 429 : 400;
    return response({ error: message }, status);
  }
  // Already subscribed (and not unsubscribed): do not resend the confirm mail.
  if (submitResult.already === true) return response({ ok: true, already: true });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: row, error: readError } = await admin
    .from('maintenance_notify_emails')
    .select('id, token')
    .eq('email', email)
    .maybeSingle();
  if (readError || !row?.token) return response({ error: '订阅记录读取失败，请稍后再试。' }, 500);

  const subject = 'Class Memory — 请确认你的邮箱';
  const text = '你好！\n\n你在 Class Memory 维护期间留下了这个邮箱，希望收到网站恢复的通知。请先点下面的链接确认这是你的邮箱：\n\n确认订阅：https://qianzhi.pw/maintenance/confirm?token=' + row.token + '\n\n确认后，网站恢复时我们会给你发一封通知邮件。\n\n如果你没有留下这个邮箱，请忽略这封邮件，或点下面的链接退订：\n退订：https://qianzhi.pw/maintenance/unsubscribe?token=' + row.token;

  let errorCode = '';
  let providerMessageId: string | null = null;
  try {
    const dispatchResponse = await fetch(`${url}/functions/v1/email-dispatch`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to: email,
        subject,
        text,
        category: 'maintenance_confirm',
        source: 'maintenance-subscribe',
        eventKey: `maintenance-confirm:${row.id}:${crypto.randomUUID()}`,
        referenceId: `maintenance-subscribe:${row.id}`,
        actorId: null,
      }),
    });
    const dispatchResult = await dispatchResponse.json().catch(() => ({}));
    if (dispatchResponse.ok && dispatchResult?.ok === true) {
      providerMessageId = typeof dispatchResult?.providerMessageId === 'string' ? dispatchResult.providerMessageId : null;
    } else {
      errorCode = typeof dispatchResult?.errorCode === 'string'
        ? dispatchResult.errorCode
        : `email_dispatch_http_${dispatchResponse.status}`;
    }
  } catch {
    errorCode = 'email_dispatch_network_error';
  }

  if (errorCode) {
    const { error: logError } = await admin.from('maintenance_notification_logs').insert({
      subscriber_id: row.id,
      subscriber_email: email,
      kind: 'confirm',
      status: 'failed',
      error_code: errorCode,
    });
    if (logError) console.error('maintenance confirm log failed');
    return response({ error: '确认邮件发送失败，请稍后再试。', detail: errorCode }, 500);
  }

  const { error: logError } = await admin.from('maintenance_notification_logs').insert({
    subscriber_id: row.id,
    subscriber_email: email,
    kind: 'confirm',
    status: 'sent',
    provider_message_id: providerMessageId,
  });
  if (logError) console.error('maintenance confirm log failed');

  return response({ ok: true, reactivated: submitResult.reactivated === true });
});
