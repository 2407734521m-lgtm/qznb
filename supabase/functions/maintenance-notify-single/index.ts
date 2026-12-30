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
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return response({ error: '请先登录。' }, 401);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return response({ error: 'Supabase 函数环境变量未配置。' }, 500);

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return response({ error: '登录已失效，请重新登录。' }, 401);
  const { data: role, error: roleError } = await caller.rpc('my_role');
  if (roleError || !['admin', 'super_admin'].includes(role || '')) {
    return response({ error: '仅管理员可以发送恢复通知。' }, 403);
  }

  const body = await req.json().catch(() => null);
  const subscriberId = body?.subscriber_id;
  if (typeof subscriberId !== 'number' || !Number.isInteger(subscriberId) || subscriberId <= 0) {
    return response({ error: '请提供有效的订阅编号。' }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: row, error: readError } = await admin
    .from('maintenance_notify_emails')
    .select('id, email, token, unsubscribed_at')
    .eq('id', subscriberId)
    .maybeSingle();
  if (readError) return response({ error: '读取订阅记录失败。' }, 500);
  if (!row) return response({ error: '未找到该订阅。' }, 404);
  if (row.unsubscribed_at) return response({ error: '该订阅已退订。' }, 409);

  // Do not announce recovery while either manual or scheduled maintenance is active.
  const { data: siteRows, error: settingsError } = await admin
    .from('site_settings')
    .select('key, value')
    .in('key', ['maintenance', 'maintenance_schedule']);
  if (settingsError) return response({ error: '读取网站维护状态失败，暂不能发送。' }, 500);
  const siteSettings = new Map<string, string | null>(
    (siteRows ?? []).map((row: { key: string; value: string | null }) => [row.key, row.value] as const)
  );
  let maintenanceActive = siteSettings.get('maintenance') === 'true';
  const rawSchedule = siteSettings.get('maintenance_schedule');
  if (rawSchedule) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawSchedule);
    } catch {
      return response({ error: '维护计划配置无法读取，暂不能发送。' }, 503);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return response({ error: '维护计划配置无效，暂不能发送。' }, 503);
    }
    const schedule = parsed as { enabled?: boolean | string; start_at?: string; end_at?: string };
    const scheduleEnabled = schedule.enabled === true || schedule.enabled === 'true';
    if (scheduleEnabled) {
      const start = Date.parse(schedule.start_at ?? '');
      const end = Date.parse(schedule.end_at ?? '');
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        return response({ error: '维护计划时间无效，暂不能发送。' }, 503);
      }
      const now = Date.now();
      // Match public_guest_landing_data(): an enabled schedule takes priority
      // over the manual switch, including after its end time.
      maintenanceActive = start <= now && now < end;
    }
  }
  if (maintenanceActive) {
    return response({ error: '网站仍处于维护状态，结束维护后才能发送恢复通知。' }, 409);
  }

  const subject = 'Class Memory — 网站已恢复';
  const text = '你好！\n\nClass Memory 的维护已经结束，网站恢复正常，现在可以回来啦。\n\n打开网站：https://qianzhi.pw/\n\n（你曾在维护期间留下这个邮箱接收恢复通知，本邮件只发送这一次。）\n\n不想再收到这类通知？点这里退订：https://qianzhi.pw/maintenance/unsubscribe?token=' + row.token;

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
        to: row.email,
        subject,
        text,
        category: 'maintenance_recovery',
        source: 'maintenance-notify',
        eventKey: `maintenance-recovery-single:${subscriberId}:${crypto.randomUUID()}`,
        referenceId: `maintenance-notify-single:${subscriberId}`,
        actorId: userData.user.id,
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
      subscriber_email: row.email,
      kind: 'individual',
      status: 'failed',
      error_code: errorCode,
      actor_id: userData.user.id,
    });
    if (logError) console.error('maintenance notification log failed');
    return response({ error: '发送恢复通知失败，请稍后再试。', detail: errorCode }, 500);
  }

  const { error: deleteError } = await admin
    .from('maintenance_notify_emails')
    .delete()
    .eq('id', subscriberId);
  if (deleteError) console.error('maintenance notification subscription cleanup failed');

  const { error: logError } = await admin.from('maintenance_notification_logs').insert({
    subscriber_id: row.id,
    subscriber_email: row.email,
    kind: 'individual',
    status: 'sent',
    provider_message_id: providerMessageId,
    actor_id: userData.user.id,
  });
  if (logError) console.error('maintenance notification log failed');

  return response({ ok: true, sent: 1 });
});
