// 工单 #55 新后台大功能第 2 批：登录异常提醒（wo55-417/418/419/423/424）
// 登录成功后前端 fire-and-forget 调这个函数上报设备指纹：
//   - 只存 UA 的 SHA-256 哈希 + IP 网段（/24 或 /64），不存原始 IP 全文与原始 UA 全文。
//   - 识别到的设备只更新 last_seen_at；新设备记事件，并按 423/424 决定是否提醒：
//     423 注册 24 小时窗口内首次登录不触发；424 同一 UA 哈希 7 天内只提醒一次，
//     被 mute 的设备不再提醒。
//   - 提醒 = 向全部超管插 notifications 行（照抄 maintenance-notify 的写法）+
//     给成员本人发 security_notice 邮件（走 email-dispatch，source login-alert），
//     邮件里附一键下线链接（token 存 login_revoke_tokens，单次有效，24 小时过期）。
//   - 邮件/提醒失败不让上报失败：事件行已落库，管理员列表仍能看到；只记 console.error。
// 来源思路：PhoenixKit（MIT），只借模型，已按本站表结构适配，没有照搬其代码。
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const DEVICE_TYPES = new Set(['desktop', 'mobile', 'tablet', 'other']);
const DEVICE_LABEL: Record<string, string> = {
  desktop: '电脑',
  mobile: '手机',
  tablet: '平板',
  other: '其他设备',
};
const HEX64_RE = /^[0-9a-f]{64}$/i;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function sha256Hex(value: string): Promise<string> {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)).then((buf) =>
    [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  );
}

// 只要网段：IPv4 取前三段 + .0/24；IPv6 取前四组 + ::/64；其它返回 null。
function networkOf(ip: string | null): string | null {
  if (!ip) return null;
  const v4 = IPV4_RE.exec(ip.trim());
  if (v4) {
    const parts = v4.slice(1, 5).map(Number);
    if (parts.some((n) => n < 0 || n > 255)) return null;
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  }
  const v6 = ip.trim().split(':');
  if (v6.length >= 4 && /^[0-9a-fA-F:]+$/.test(ip.trim())) {
    return `${v6.slice(0, 4).join(':')}::/64`;
  }
  return null;
}

function fmtTime(d: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) return response({ error: 'Mail service is not configured' }, 500);

  const authHeader = req.headers.get('Authorization') ?? '';
  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  const userId = userData?.user?.id;
  if (userError || !userId) return response({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => null);
  const uaHash = typeof body?.ua_hash === 'string' ? body.ua_hash.trim().toLowerCase() : '';
  const deviceType = typeof body?.device_type === 'string' && DEVICE_TYPES.has(body.device_type)
    ? body.device_type
    : 'other';
  if (!HEX64_RE.test(uaHash)) return response({ error: 'Invalid device fingerprint' }, 400);

  const forwarded = req.headers.get('x-forwarded-for');
  const rawIp = req.headers.get('cf-connecting-ip')
    ?? (forwarded ? forwarded.split(',')[0].trim() : null)
    ?? req.headers.get('x-real-ip');
  const ipNetwork = networkOf(rawIp);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // 滥用兜底：同一账号 1 小时内新设备事件超过 10 条就不再记新事件。
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count: recentCount } = await admin
    .from('login_device_events')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('created_at', hourAgo);
  if ((recentCount ?? 0) >= 10) return response({ ok: false, error: 'too_many_reports' }, 429);

  // 识别到的设备：只更新 last_seen_at（417）。
  let deviceQuery = admin
    .from('known_devices')
    .select('id, muted')
    .eq('user_id', userId)
    .eq('ua_hash', uaHash);
  deviceQuery = ipNetwork === null
    ? deviceQuery.is('ip_network', null)
    : deviceQuery.eq('ip_network', ipNetwork);
  const { data: existingDevice, error: deviceLookupError } = await deviceQuery.maybeSingle();
  if (deviceLookupError) {
    console.error('known_devices lookup failed');
    return response({ error: 'Device lookup failed' }, 500);
  }
  if (existingDevice) {
    await admin
      .from('known_devices')
      .update({ last_seen_at: new Date().toISOString() })
      .eq('id', existingDevice.id);
    return response({ ok: true, is_new_device: false, muted: existingDevice.muted === true });
  }

  const { data: deviceRow, error: deviceInsertError } = await admin
    .from('known_devices')
    .insert({ user_id: userId, ip_network: ipNetwork, ua_hash: uaHash, device_type: deviceType })
    .select('id')
    .single();
  if (deviceInsertError || !deviceRow?.id) {
    console.error('known_devices insert failed');
    return response({ error: 'Device record failed' }, 500);
  }
  const deviceId = deviceRow.id as string;

  const { data: profile } = await admin
    .from('profiles')
    .select('display_name, username, created_at')
    .eq('id', userId)
    .maybeSingle();
  const memberName = (profile?.display_name as string | null)
    ?? (profile?.username as string | null)
    ?? '成员';
  const now = new Date();

  // 423：注册 24 小时窗口内首次登录不触发，只记设备与事件。
  const registeredAt = profile?.created_at ? Date.parse(profile.created_at as string) : NaN;
  if (!Number.isNaN(registeredAt) && now.getTime() - registeredAt < 24 * 60 * 60 * 1000) {
    await admin.from('login_device_events').insert({
      user_id: userId, device_id: deviceId, ua_hash: uaHash,
      ip_network: ipNetwork, device_type: deviceType,
      status: 'handled', handled_note: 'first_login_window',
    });
    return response({ ok: true, is_new_device: true, alerted: false, reason: 'first_login' });
  }

  // 424：同一 UA 哈希 7 天内已提醒过一次，不再重复提醒。
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: recentEvent } = await admin
    .from('login_device_events')
    .select('id')
    .eq('user_id', userId)
    .eq('ua_hash', uaHash)
    .gte('created_at', sevenDaysAgo)
    .limit(1)
    .maybeSingle();
  if (recentEvent) {
    await admin.from('login_device_events').insert({
      user_id: userId, device_id: deviceId, ua_hash: uaHash,
      ip_network: ipNetwork, device_type: deviceType,
      status: 'handled', handled_note: 'dedup_7d',
    });
    return response({ ok: true, is_new_device: true, alerted: false, reason: 'dedup_7d' });
  }

  const { data: eventRow, error: eventInsertError } = await admin
    .from('login_device_events')
    .insert({
      user_id: userId, device_id: deviceId, ua_hash: uaHash,
      ip_network: ipNetwork, device_type: deviceType, status: 'pending',
    })
    .select('id')
    .single();
  if (eventInsertError || !eventRow?.id) {
    console.error('login_device_events insert failed');
    return response({ error: 'Event record failed' }, 500);
  }
  const eventId = eventRow.id as number;

  // 419：给全部超管写一条异常提醒（link 指向安全防护页签的异常列表）。
  const timeText = fmtTime(now);
  const networkText = ipNetwork ?? '未知网络';
  try {
    const { data: supers } = await admin.from('profiles').select('id').eq('role', 'super_admin');
    const rows = ((supers ?? []) as Array<{ id: string }>).map((s) => ({
      profile_id: s.id,
      type: 'login_anomaly',
      title: '新设备登录提醒',
      body: `${memberName} 在新设备上登录（${DEVICE_LABEL[deviceType] ?? '其他设备'} · ${networkText}），时间 ${timeText}。如不是本人操作，请在安全防护页签一键下线该账号全部会话。`,
      link: '/admin/security',
    }));
    if (rows.length > 0) {
      const { error: notifyError } = await admin.from('notifications').insert(rows);
      if (notifyError) console.error('login anomaly notification insert failed');
    }
  } catch {
    console.error('login anomaly notification unreachable');
  }

  // 418：给成员本人发新设备邮件，附一键下线链接（走 420 的 token 落地页）。
  let emailSent = false;
  try {
    const { data: authUser } = await admin.auth.admin.getUserById(userId);
    const email = authUser?.user?.email ?? null;
    if (email) {
      const token = crypto.randomUUID();
      const tokenHash = await sha256Hex(token);
      const { error: tokenError } = await admin.from('login_revoke_tokens').insert({
        token_hash: tokenHash,
        user_id: userId,
        event_id: eventId,
        expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      });
      if (tokenError) {
        console.error('login revoke token insert failed');
      } else {
        const revokeLink = `https://qianzhi.pw/revoke-sessions?token=${token}`;
        const text = `你好，${memberName}！\n\n你的 Class Memory 账号刚刚在一台新设备上登录：\n设备：${DEVICE_LABEL[deviceType] ?? '其他设备'}\n网络：${networkText}\n时间：${timeText}（北京时间）\n\n换手机、换浏览器或换网络后出现这封邮件是正常的，不用担心。\n\n如果这不是你本人操作的，请马上点下面的链接下线该账号的全部会话（链接 24 小时内有效，只能用一次）：\n${revokeLink}\n\n下线后所有设备都要重新登录。如果你确认是自己登录的，不用做任何事。`;
        const dispatchResponse = await fetch(`${url}/functions/v1/email-dispatch`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            to: email,
            subject: 'Class Memory — 你的账号在新设备上登录',
            text,
            category: 'security_notice',
            source: 'login-alert',
            eventKey: `login-new-device:${eventId}`,
            actorId: userId,
            recipientUserId: userId,
            referenceId: `login-device-event:${eventId}`,
          }),
        });
        const dispatchResult = await dispatchResponse.json().catch(() => ({}));
        if (dispatchResponse.ok && dispatchResult?.ok === true) {
          emailSent = true;
        } else {
          console.error('login alert email failed:', dispatchResponse.status, String(dispatchResult?.errorCode ?? ''));
        }
      }
    }
  } catch {
    console.error('login alert email unreachable');
  }

  if (emailSent) {
    await admin.from('login_device_events').update({ email_sent: true }).eq('id', eventId);
  }

  try {
    await admin.from('admin_audit_logs').insert({
      actor: userId,
      action: 'login_new_device_detected',
      target: userId,
      detail: { device_type: deviceType, ip_network: ipNetwork, event_id: eventId },
    });
  } catch {
    console.error('login anomaly audit insert failed');
  }

  return response({ ok: true, is_new_device: true, alerted: true, event_id: eventId, email_sent: emailSent });
});
