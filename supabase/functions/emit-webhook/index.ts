// 工单 #55 第 14 批（529~537）：事件 Webhook 对外推送 Edge Function emit-webhook。
//
// 直接抄 svix/svix-webhooks（MIT，见 THIRD_PARTY_NOTICES.md）的投递模型，
// 按原样逐行移植成 Deno Edge Function，只改必须适配本站的地方：
//
//   * 签名：standard-webhooks（Svix JS SDK 直接委托它）：密钥去空白、去
//     `whsec_` 前缀、base64 解码得 key；待签串 = `{msgId}.{unix秒}.{payload}`；
//     签名 = `v1,{base64(HMAC-SHA256(key, 待签串))}`；头为 svix-id /
//     svix-timestamp / svix-signature；验签容差 5 分钟。本函数的 send 步骤
//     即此签名的移植（每次发送都用当前 unix 秒重签，重试也一样）。
//   * 重试：`server/svix-server/config.default.toml` 的 retry_schedule
//     `[5, 300, 1800, 7200, 18000, 36000, 36000]` 秒；本批最多 3 次重试，
//     取前 3 段（5 秒、300 秒、1800 秒），第 3 次重试失败后记 failed。
//   * 投递记录：Svix 的 MessageAttempt（status / response status code /
//     response body 摘要 / next retry）——本批 webhook_deliveries 即此结构
//     的移植；drain 的认领步骤（pending → sending）与失联认领回收（sending
//     超 5 分钟回 pending）是 outbox 模式的标准做法。
//   * 订阅模型：订阅 = 事件类型 + 目标 URL + 密钥——本函数按 subscription_id
//     取目标 URL，按 get_webhook_secret（仅 service_role）取 Vault 里的明文。
//
// 触发身份（二选一，与 dispatch-notification 同款）：
// - 内部调用：apikey 头 = SUPABASE_SERVICE_ROLE_KEY，或 Bearer service_role JWT；
// - 管理员手动触发：Bearer 用户 JWT + my_role() = 'admin' / 'super_admin'。
// verify_jwt 保持 true（默认），网关先验 JWT。
//
// 动作：
// - drain（默认）：排空最多 50 行 pending 且到期的投递（next_retry_at <= now），
//   返回 {drained, sent, failed, skipped}。
// - send：{delivery_id}，立即发一条 pending 的投递（测试推送与手动重推的入口）。
// - ping：只验身份 + 读订阅/投递计数，不发任何投递（部署 tick 用）。
//
// 注意：本函数不直接写业务表之外的表；订阅、投递、密钥全部由迁移
// 20261226080000_wo55_big14_webhook.sql 的表与 RPC 管；密钥明文只经
// get_webhook_secret 从 Vault 读，绝不写日志、不进响应。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Svix retry_schedule 的前 3 段（本批最多 3 次重试）。
const RETRY_DELAYS_SECONDS = [5, 300, 1800];
const STALE_CLAIM_MINUTES = 5;
const DRAIN_LIMIT = 50;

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

type DeliveryRow = {
  id: number;
  subscription_id: number;
  event_id: string;
  event_type: string;
  payload_text: string;
  status: string;
  retry_count: number;
  next_retry_at: string;
};

// ---- 签名：standard-webhooks 的移植 ------------------------------------------
// 密钥去空白、去 `whsec_` 前缀、base64 解码得 key；待签串 =
// `{msgId}.{unix秒}.{payload}`；签名 = `v1,{base64(HMAC-SHA256(key, 待签串))}`。
async function signPayload(secret: string, msgId: string, timestamp: number, payloadText: string): Promise<string> {
  const clean = secret.trim().replace(/^whsec_/, '');
  const raw = Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const msg = `${msgId}.${timestamp}.${payloadText}`;
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return `v1,${b64}`;
}

async function markDelivery(admin: Db, id: number, patch: Record<string, unknown>) {
  const { error } = await admin
    .from('webhook_deliveries')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) console.error('delivery update failed', id, error.message);
}

async function claimDelivery(admin: Db, id: number): Promise<boolean> {
  const { data, error } = await admin
    .from('webhook_deliveries')
    .update({ status: 'sending', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id');
  if (error) {
    console.error('delivery claim failed', id, error.message);
    return false;
  }
  return (data?.length ?? 0) > 0;
}

// ---- 发送一条已认领的投递 -----------------------------------------------------
// 成功记 sent；失败按重试表推进（retry_count < 3 回 pending + 下次重试时间，
// 第 3 次重试失败记 failed）。response_summary 只存目标返回的摘要（截断 500 字），
// 不回显 payload。
async function sendClaimed(
  admin: Db,
  delivery: DeliveryRow,
): Promise<{ status: string; error_code: string | null; http_status: number | null }> {
  const { data: subRow, error: subError } = await admin
    .from('webhook_subscriptions')
    .select('target_url, is_enabled')
    .eq('id', delivery.subscription_id)
    .maybeSingle();
  if (subError || !subRow) {
    await markDelivery(admin, delivery.id, {
      status: 'failed',
      retry_count: 3,
      http_status: null,
      response_summary: 'subscription not found',
    });
    return { status: 'failed', error_code: 'subscription_not_found', http_status: null };
  }
  const sub = subRow as { target_url: string; is_enabled: boolean };
  if (!sub.is_enabled) {
    await markDelivery(admin, delivery.id, {
      status: 'failed',
      retry_count: 3,
      http_status: null,
      response_summary: 'subscription disabled',
    });
    return { status: 'failed', error_code: 'subscription_disabled', http_status: null };
  }

  const { data: secret, error: secretError } = await admin.rpc('get_webhook_secret', {
    p_subscription_id: delivery.subscription_id,
  });
  if (secretError || typeof secret !== 'string' || !secret) {
    await markDelivery(admin, delivery.id, {
      status: 'failed',
      retry_count: 3,
      http_status: null,
      response_summary: 'webhook secret not found',
    });
    return { status: 'failed', error_code: 'webhook_secret_not_found', http_status: null };
  }

  const timestamp = Math.floor(Date.now() / 1000);
  let signature: string;
  try {
    signature = await signPayload(secret, delivery.event_id, timestamp, delivery.payload_text);
  } catch {
    await markDelivery(admin, delivery.id, {
      status: 'failed',
      retry_count: 3,
      http_status: null,
      response_summary: 'signing failed',
    });
    return { status: 'failed', error_code: 'signing_failed', http_status: null };
  }

  let res: Response;
  try {
    res = await fetch(sub.target_url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': delivery.event_id,
        'svix-timestamp': String(timestamp),
        'svix-signature': signature,
      },
      body: delivery.payload_text,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return await recordFailure(admin, delivery, null, 'webhook_network_error', 'network error');
  }

  const text = await res.text().catch(() => '');
  const summary = text.slice(0, 500);
  if (res.ok) {
    await markDelivery(admin, delivery.id, {
      status: 'sent',
      http_status: res.status,
      response_summary: summary,
    });
    return { status: 'sent', error_code: null, http_status: res.status };
  }
  return await recordFailure(admin, delivery, res.status, `webhook_http_${res.status}`, summary);
}

async function recordFailure(
  admin: Db,
  delivery: DeliveryRow,
  httpStatus: number | null,
  errorCode: string,
  summary: string,
): Promise<{ status: string; error_code: string; http_status: number | null }> {
  const nextRetry = delivery.retry_count + 1;
  if (nextRetry >= 3) {
    await markDelivery(admin, delivery.id, {
      status: 'failed',
      retry_count: 3,
      http_status: httpStatus,
      response_summary: summary,
    });
    return { status: 'failed', error_code: errorCode, http_status: httpStatus };
  }
  const delaySeconds = RETRY_DELAYS_SECONDS[nextRetry - 1];
  await markDelivery(admin, delivery.id, {
    status: 'pending',
    retry_count: nextRetry,
    http_status: httpStatus,
    response_summary: summary,
    next_retry_at: new Date(Date.now() + delaySeconds * 1000).toISOString(),
  });
  return { status: 'pending', error_code: errorCode, http_status: httpStatus };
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
      return response({ error: '仅管理员可以投递 Webhook。' }, 403);
    }
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json().catch(() => ({}));
  } catch {
    body = {};
  }
  const action = typeof body.action === 'string' ? body.action : 'drain';
  if (!['drain', 'send', 'ping'].includes(action)) {
    return response({ error: 'unknown action' }, 400);
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // ping：只验身份 + 读订阅/投递计数，不发任何投递（部署 tick 用）。
  if (action === 'ping') {
    const { count: subCount } = await admin
      .from('webhook_subscriptions')
      .select('id', { count: 'exact', head: true });
    const { count: deliveryCount } = await admin
      .from('webhook_deliveries')
      .select('id', { count: 'exact', head: true });
    const { count: pendingCount } = await admin
      .from('webhook_deliveries')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending');
    return response({
      ok: true,
      subscriptions: subCount ?? 0,
      deliveries: deliveryCount ?? 0,
      pending: pendingCount ?? 0,
      at: new Date().toISOString(),
    });
  }

  // send：立即发一条 pending 的投递（测试推送与手动重推的入口）。
  if (action === 'send') {
    const deliveryId = body.delivery_id;
    if (typeof deliveryId !== 'number' || !Number.isInteger(deliveryId)) {
      return response({ error: 'invalid delivery_id' }, 400);
    }
    const { data: row, error: rowError } = await admin
      .from('webhook_deliveries')
      .select('*')
      .eq('id', deliveryId)
      .maybeSingle();
    if (rowError || !row) return response({ error: 'delivery not found' }, 404);
    const delivery = row as DeliveryRow;
    if (delivery.status !== 'pending') {
      return response({ sent: false, reason: `delivery status is ${delivery.status}` });
    }
    const claimed = await claimDelivery(admin, delivery.id);
    if (!claimed) {
      return response({ sent: false, reason: 'delivery already claimed' });
    }
    const result = await sendClaimed(admin, delivery);
    return response({ sent: result.status === 'sent', delivery_id: delivery.id, ...result });
  }

  // drain：排空到期的 pending 投递（先回收失联认领，再认领发送）。
  const staleCutoff = new Date(Date.now() - STALE_CLAIM_MINUTES * 60 * 1000).toISOString();
  await admin
    .from('webhook_deliveries')
    .update({ status: 'pending', updated_at: new Date().toISOString() })
    .eq('status', 'sending')
    .lt('updated_at', staleCutoff);

  const { data: pendingRows, error: pendingError } = await admin
    .from('webhook_deliveries')
    .select('id, subscription_id, event_id, event_type, payload_text, status, retry_count, next_retry_at')
    .eq('status', 'pending')
    .lte('next_retry_at', new Date().toISOString())
    .order('next_retry_at', { ascending: true })
    .limit(DRAIN_LIMIT);
  if (pendingError) return response({ error: 'pending lookup failed' }, 500);

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const row of (pendingRows ?? []) as DeliveryRow[]) {
    const claimed = await claimDelivery(admin, row.id);
    if (!claimed) {
      skipped += 1;
      continue;
    }
    const result = await sendClaimed(admin, row);
    if (result.status === 'sent') sent += 1;
    else failed += 1;
  }
  return response({
    drained: (pendingRows ?? []).length,
    sent,
    failed,
    skipped,
    at: new Date().toISOString(),
  });
});
