// 工单 #55 第 13 批（520~528）：多渠道通知路由 Edge Function dispatch_notification。
//
// 直接抄 novuhq/novu（MIT 核心，见 THIRD_PARTY_NOTICES.md）stateless 库的
// 触发引擎，按原样逐行移植成 Deno Edge Function，只改必须适配本站的地方：
//
//   * TriggerEngine.trigger(eventId, data)
//     （packages/stateless/src/lib/trigger/trigger.engine.ts）：取模板 →
//     取 active 步骤 → 按序处理每条步骤，先成功即停（任务书定的 fallback
//     语义：先推 A，失败再推 B）。本函数 dispatch 动作即此 trigger：
//     notification_type = eventId（模板 id）；notification_routes = 模板的
//     messages（按 priority 排序）；active 步骤 = 渠道已启用且成员未关掉
//     该渠道（getActiveMessages：active 未定义即参与）；每步尝试都写
//     notification_deliveries 行（对应 pre:send / post:send 的事件记录）。
//   * ProviderStore.getProviderByChannel
//     （packages/stateless/src/lib/provider/provider.store.ts）：按渠道取
//     Provider——本函数按 channel 查 notification_channels 行；未注册
//     （无行或 enabled=false）时上游抛错，本站改为跳过并记 skipped
//     （微信/QQ 依赖外部机器人在线，离线应降级而不是让整次分发失败）。
//   * Provider 接口（packages/stateless/src/lib/provider/provider.interface.ts）：
//     IEmailProvider.sendMessage(IEmailOptions) → ISendMessageSuccessResponse；
//     IChatProvider.sendMessage(IChatOptions)（IChatOptions 含 webhookUrl /
//     content）。本函数三个 Provider 即此接口的移植：email 调现有
//     email-dispatch（Resend，复用其 event_key 幂等与 claim 机制）；
//     wechat / qq 按 config.webhook_url POST 通用 JSON；in_app 直插
//     notifications 表（与 admin_send_notification_campaign 同款插行口径）。
//   * 变量保护（variableProtection）→ 输入校验：标题 1~120 字、正文 1~2000 字、
//     link 须站内相对路径，与 admin_send_notification_campaign 同款口径。
//
// 触发身份（二选一，与 credit-daily-recovery 同款）：
// - 内部调用：apikey 头 = SUPABASE_SERVICE_ROLE_KEY，或 Bearer service_role JWT；
// - 管理员手动触发：Bearer 用户 JWT + my_role() = 'admin' / 'super_admin'。
// verify_jwt 保持 true（默认），网关先验 JWT。
//
// 动作：
// - dispatch：{notification_type, profile_id, title, body, link?}，
//   按路由逐渠道尝试，先成功即停，返回 {dispatch_id, delivered_channel, attempts}。
// - retry：{delivery_id}，重发一条 status='failed' 的发送记录（同一入口，
//   见任务书；email 用同一 event_key，email-dispatch 对 failed 行会复位重发）。
// - ping：只验身份 + 读渠道/路由计数，不发任何通知（部署 tick 用）。
//
// 注意：本函数不直接写业务表之外的表；发送记录、偏好、路由、渠道配置
// 全部由迁移 20261220180000_wo55_big13_notify.sql 的表与 RPC 管。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CHANNELS = ['in_app', 'email', 'wechat', 'qq'] as const;
type Channel = (typeof CHANNELS)[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPE_RE = /^[a-z0-9_]{1,64}$/;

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

type Db = ReturnType<typeof createClient>;

async function markDelivery(
  admin: Db,
  id: number,
  patch: Record<string, unknown>,
) {
  const { error } = await admin
    .from('notification_deliveries')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) console.error('delivery update failed', id, error.message);
}

// ---- Provider：IEmailProvider.sendMessage 的移植 ---------------------------
// 调现有 email-dispatch（Resend）：event_key 稳定取
// `notify:<dispatch_id>:email`，email-dispatch 对 failed 行会复位重发，
// 对 accepted/delivered 行直接返回 duplicate——重试不会重复发信。
async function sendEmail(
  admin: Db,
  opts: {
    url: string;
    serviceKey: string;
    dispatchId: string;
    profileId: string;
    actorId: string | null;
    title: string;
    body: string;
  },
): Promise<{ providerMessageId: string | null }> {
  const { data: emailRow, error: emailError } = await admin
    .from('profile_emails')
    .select('email')
    .eq('profile_id', opts.profileId)
    .maybeSingle();
  if (emailError) throw { code: 'email_lookup_failed' };
  const to = (emailRow as { email?: string } | null)?.email?.trim() ?? '';
  if (!to) throw { code: 'no_email' };

  const res = await fetch(`${opts.url}/functions/v1/email-dispatch`, {
    method: 'POST',
    headers: {
      apikey: opts.serviceKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      to,
      subject: opts.title,
      text: opts.body,
      category: 'multi_channel',
      source: 'dispatch-notification',
      eventKey: `notify:${opts.dispatchId}:email`,
      actorId: opts.actorId,
      recipientUserId: opts.profileId,
      referenceId: opts.dispatchId,
    }),
    signal: AbortSignal.timeout(30000),
  });
  const payload = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    duplicate?: boolean;
    providerMessageId?: string | null;
    errorCode?: string;
  };
  if (!res.ok || (!payload.ok && !payload.duplicate)) {
    throw { code: payload.errorCode ?? 'email_dispatch_failed' };
  }
  return { providerMessageId: payload.providerMessageId ?? null };
}

// ---- Provider：IChatProvider.sendMessage 的移植 ----------------------------
// wechat / qq 共用：按渠道配置里的 webhook_url 通用 POST（IChatOptions 的
// webhookUrl + content）。未配 webhook_url 时跳过（not_configured），不记失败；
// webhook_url 是管理员在渠道配置里填的外部地址，代码里不写死任何外部地址。
async function sendChat(
  webhookUrl: string | undefined,
  opts: { title: string; body: string; link: string; profileId: string; channel: Channel; dispatchId: string },
): Promise<{ providerMessageId: null }> {
  if (!webhookUrl) throw { code: 'not_configured', skip: true };
  let res: Response;
  try {
    res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: opts.title,
        body: opts.body,
        link: opts.link,
        recipient: opts.profileId,
        channel: opts.channel,
        dispatch_id: opts.dispatchId,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw { code: 'webhook_network_error' };
  }
  if (!res.ok) throw { code: `webhook_http_${res.status}` };
  return { providerMessageId: null };
}

// ---- Provider：in_app（站内信）--------------------------------------------
// 直插 notifications 表，与 admin_send_notification_campaign 同款插行口径。
async function sendInApp(
  admin: Db,
  opts: { profileId: string; title: string; body: string; link: string },
): Promise<{ providerMessageId: null }> {
  const { data, error } = await admin
    .from('notifications')
    .insert({
      profile_id: opts.profileId,
      type: 'notice',
      title: opts.title,
      body: opts.body,
      link: opts.link,
    })
    .select('id')
    .single();
  if (error) throw { code: 'in_app_insert_failed' };
  return { providerMessageId: null, ...(data ? { _row: (data as { id: number }).id } : {}) };
}

async function attemptChannel(
  admin: Db,
  opts: {
    url: string;
    serviceKey: string;
    actorId: string | null;
    channel: Channel;
    channelConfig: Record<string, unknown>;
    dispatchId: string;
    profileId: string;
    title: string;
    body: string;
    link: string;
  },
): Promise<{ providerMessageId: string | null }> {
  if (opts.channel === 'in_app') {
    return sendInApp(admin, opts);
  }
  if (opts.channel === 'email') {
    return sendEmail(admin, opts);
  }
  const webhookUrl = opts.channelConfig.webhook_url;
  return sendChat(typeof webhookUrl === 'string' ? webhookUrl : undefined, opts);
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

  const apikey = req.headers.get('apikey') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  const isInternal = apikey === serviceKey || jwtRole(authHeader) === 'service_role';
  let actorId: string | null = null;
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
    if (roleError || !['admin', 'super_admin'].includes(role as string)) {
      return response({ error: '仅管理员可以分发通知。' }, 403);
    }
    actorId = userData.user.id;
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json().catch(() => ({}));
  } catch {
    body = {};
  }
  const action = typeof body.action === 'string' ? body.action : 'dispatch';
  if (!['dispatch', 'retry', 'ping'].includes(action)) {
    return response({ error: 'unknown action' }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // ping：只验身份 + 读渠道/路由计数，不发任何通知（部署 tick 用）。
  if (action === 'ping') {
    const { count: channelCount } = await admin
      .from('notification_channels')
      .select('channel', { count: 'exact', head: true });
    const { count: routeCount } = await admin
      .from('notification_routes')
      .select('id', { count: 'exact', head: true });
    return response({
      ok: true,
      channels: channelCount ?? 0,
      routes: routeCount ?? 0,
      at: new Date().toISOString(),
    });
  }

  // retry：重发一条 status='failed' 的发送记录（同一入口）。
  if (action === 'retry') {
    const deliveryId = body.delivery_id;
    if (typeof deliveryId !== 'number' || !Number.isInteger(deliveryId)) {
      return response({ error: 'invalid delivery_id' }, 400);
    }
    const { data: row, error: rowError } = await admin
      .from('notification_deliveries')
      .select('*')
      .eq('id', deliveryId)
      .maybeSingle();
    if (rowError || !row) return response({ error: 'delivery not found' }, 404);
    const delivery = row as {
      id: number;
      dispatch_id: string;
      profile_id: string;
      channel: Channel;
      status: string;
      attempt_count: number;
      title: string;
      body: string;
      link: string | null;
    };
    if (delivery.status !== 'failed') {
      return response({ retried: false, reason: `delivery status is ${delivery.status}` });
    }
    const { data: channelRow } = await admin
      .from('notification_channels')
      .select('config')
      .eq('channel', delivery.channel)
      .maybeSingle();
    const link = delivery.link ?? '/me/notifications';
    try {
      const result = await attemptChannel(admin, {
        url,
        serviceKey,
        actorId,
        channel: delivery.channel,
        channelConfig: ((channelRow as { config?: Record<string, unknown> } | null)?.config ?? {}) as Record<string, unknown>,
        dispatchId: delivery.dispatch_id,
        profileId: delivery.profile_id,
        title: delivery.title,
        body: delivery.body,
        link,
      });
      await markDelivery(admin, delivery.id, {
        status: 'sent',
        attempt_count: delivery.attempt_count + 1,
        error_code: null,
        provider_message_id: result.providerMessageId,
      });
      return response({ retried: true, delivery_id: delivery.id, channel: delivery.channel, status: 'sent' });
    } catch (e) {
      const err = e as { code?: string; skip?: boolean };
      if (err.skip) {
        await markDelivery(admin, delivery.id, {
          status: 'skipped',
          attempt_count: delivery.attempt_count + 1,
          error_code: err.code ?? 'not_configured',
        });
        return response({ retried: true, delivery_id: delivery.id, channel: delivery.channel, status: 'skipped', error_code: err.code ?? 'not_configured' });
      }
      await markDelivery(admin, delivery.id, {
        status: 'failed',
        attempt_count: delivery.attempt_count + 1,
        error_code: err.code ?? 'retry_failed',
      });
      return response({ retried: true, delivery_id: delivery.id, channel: delivery.channel, status: 'failed', error_code: err.code ?? 'retry_failed' });
    }
  }

  // dispatch：TriggerEngine.trigger 的移植。
  const notificationType = body.notification_type;
  const profileId = body.profile_id;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const messageBody = typeof body.body === 'string' ? body.body.trim() : '';
  const linkRaw = typeof body.link === 'string' ? body.link.trim() : '';
  if (typeof notificationType !== 'string' || !TYPE_RE.test(notificationType)) {
    return response({ error: 'invalid notification_type' }, 400);
  }
  if (typeof profileId !== 'string' || !UUID_RE.test(profileId)) {
    return response({ error: 'invalid profile_id' }, 400);
  }
  if (!title || title.length > 120 || !messageBody || messageBody.length > 2000) {
    return response({ error: 'invalid notification content' }, 400);
  }
  const link = linkRaw === '' ? '/me/notifications' : linkRaw;
  if (
    link.length > 300 ||
    !link.startsWith('/') ||
    link.startsWith('//')
  ) {
    return response({ error: 'invalid notification link' }, 400);
  }
  const { data: profileRow, error: profileError } = await admin
    .from('profiles')
    .select('id, joined')
    .eq('id', profileId)
    .maybeSingle();
  if (profileError || !profileRow) return response({ error: 'recipient not found' }, 400);
  if (!(profileRow as { joined?: boolean }).joined) {
    return response({ error: 'recipient not joined' }, 400);
  }

  // 取模板：先取该类型的路由，无行则取 default 路由（Novu 取不到模板即抛错；
  // 本站 default 路由是种子行，永远存在，取不到才是部署问题）。
  const { data: routeRows, error: routeError } = await admin
    .from('notification_routes')
    .select('channel, priority')
    .eq('notification_type', notificationType)
    .order('priority', { ascending: true });
  if (routeError) return response({ error: 'route lookup failed' }, 500);
  let route = (routeRows ?? []) as { channel: Channel; priority: number }[];
  if (route.length === 0) {
    const { data: defaultRows, error: defaultError } = await admin
      .from('notification_routes')
      .select('channel, priority')
      .eq('notification_type', 'default')
      .order('priority', { ascending: true });
    if (defaultError || !defaultRows?.length) {
      return response({ error: 'default route missing' }, 500);
    }
    route = defaultRows as { channel: Channel; priority: number }[];
  }

  // 取 Provider 注册表 + 成员偏好（getActiveMessages 的移植）。
  const { data: channelRows } = await admin
    .from('notification_channels')
    .select('channel, enabled, config');
  const channels = new Map<string, { enabled: boolean; config: Record<string, unknown> }>(
    ((channelRows ?? []) as { channel: string; enabled: boolean; config: Record<string, unknown> }[]).map(
      (r) => [r.channel, { enabled: r.enabled, config: r.config ?? {} }],
    ),
  );
  const { data: prefRow } = await admin
    .from('profile_notification_preferences')
    .select('preferences')
    .eq('profile_id', profileId)
    .maybeSingle();
  const prefChannels = (
    (prefRow as { preferences?: { notifications?: { channels?: Record<string, unknown> } } } | null)
      ?.preferences?.notifications?.channels ?? {}
  ) as Record<string, unknown>;

  // attempt 列表 = 路由顺序 ∩ 渠道已启用 ∩ 成员偏好（in_app 是保底渠道，
  // 不进偏好开关，永远参与）。全空时强制只剩 in_app（保底，不让通知落空）。
  const attemptChannels = route
    .map((r) => r.channel)
    .filter((channel) => {
      if (!channels.get(channel)?.enabled) return false;
      if (channel === 'in_app') return true;
      return prefChannels[channel] === true;
    });
  const finalChannels = attemptChannels.length > 0 ? attemptChannels : (['in_app'] as Channel[]);

  const dispatchId = crypto.randomUUID();
  const { data: inserted, error: insertError } = await admin
    .from('notification_deliveries')
    .insert(
      finalChannels.map((channel) => ({
        dispatch_id: dispatchId,
        notification_type: notificationType,
        profile_id: profileId,
        channel,
        status: 'pending',
        attempt_count: 0,
        title,
        body: messageBody,
        link,
      })),
    )
    .select('id, channel');
  if (insertError || !inserted?.length) {
    return response({ error: 'delivery rows could not be created' }, 500);
  }
  const rowsByChannel = new Map<string, number>(
    (inserted as { id: number; channel: string }[]).map((r) => [r.channel, r.id]),
  );

  // 按序尝试：先成功即停，剩下的 pending 记 skipped（superseded）；
  // 失败记 failed + error_code，继续下一个渠道。
  const attempts: { channel: Channel; status: string; error_code: string | null }[] = [];
  let deliveredChannel: Channel | null = null;
  for (const channel of finalChannels) {
    const rowId = rowsByChannel.get(channel);
    if (rowId === undefined) continue;
    if (deliveredChannel) {
      await markDelivery(admin, rowId, { status: 'skipped', error_code: 'superseded' });
      attempts.push({ channel, status: 'skipped', error_code: 'superseded' });
      continue;
    }
    const config = channels.get(channel)?.config ?? {};
    try {
      const result = await attemptChannel(admin, {
        url,
        serviceKey,
        actorId,
        channel,
        channelConfig: config,
        dispatchId,
        profileId,
        title,
        body: messageBody,
        link,
      });
      await markDelivery(admin, rowId, {
        status: 'sent',
        attempt_count: 1,
        error_code: null,
        provider_message_id: result.providerMessageId,
      });
      attempts.push({ channel, status: 'sent', error_code: null });
      deliveredChannel = channel;
    } catch (e) {
      const err = e as { code?: string; skip?: boolean };
      if (err.skip) {
        await markDelivery(admin, rowId, {
          status: 'skipped',
          attempt_count: 1,
          error_code: err.code ?? 'not_configured',
        });
        attempts.push({ channel, status: 'skipped', error_code: err.code ?? 'not_configured' });
      } else {
        await markDelivery(admin, rowId, {
          status: 'failed',
          attempt_count: 1,
          error_code: err.code ?? 'dispatch_failed',
        });
        attempts.push({ channel, status: 'failed', error_code: err.code ?? 'dispatch_failed' });
      }
    }
  }

  return response({
    dispatch_id: dispatchId,
    delivered_channel: deliveredChannel,
    attempts,
    at: new Date().toISOString(),
  });
});
