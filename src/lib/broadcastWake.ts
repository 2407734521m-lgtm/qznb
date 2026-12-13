import { supabase } from './supabase';

// 弹窗广播叫醒信号：后台发布新广播后，往 broadcast-wake 频道发一条轻信号，
// 成员端 BroadcastPopup 收到后立刻跑一次现有的 member_active_broadcasts 轮询，
// 不用等下一轮 60 秒定时。信号里只有事件名和时间戳，不带标题、正文、
// 收件人、kind 等任何定向内容；真正的广播内容一律走 RPC 轮询领取，RLS 在
// 服务端把关。不要用 admin_broadcasts 的 postgres_changes 做叫醒：
// 该表 RLS 只允许 admin/super_admin SELECT，成员订阅会被挡住。
export const BROADCAST_WAKE_CHANNEL = 'broadcast-wake';
export const BROADCAST_WAKE_EVENT = 'new-broadcast';

// 订阅/发送任一步超时都直接放弃：发信号只是加速，60 秒轮询兜底会补上。
const WAKE_TIMEOUT_MS = 2500;

function subscribeOnce(channel: ReturnType<typeof supabase.channel>): Promise<boolean> {
  return new Promise(resolve => {
    let done = false;
    const timer = window.setTimeout(() => finish(false), WAKE_TIMEOUT_MS);
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(ok);
    };
    try {
      // subscribe() 本身不返回 Promise，状态走回调；超时或拒接都算失败。
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED') finish(true);
        else if (status === 'TIMED_OUT' || status === 'CHANNEL_ERROR' || status === 'CLOSED') finish(false);
      });
    } catch {
      finish(false);
    }
  });
}

// 后台发布成功后顺手发一条叫醒信号。永不抛错、永不重试：
// 返回 false 只表示这次信号没发出去，发布本身不受影响。
export async function sendBroadcastWake(): Promise<boolean> {
  let channel: ReturnType<typeof supabase.channel> | null = null;
  try {
    channel = supabase.channel(BROADCAST_WAKE_CHANNEL, {
      config: { broadcast: { self: false } },
    });
    if (!(await subscribeOnce(channel))) return false;
    const result = await Promise.race([
      channel.send({
        type: 'broadcast',
        event: BROADCAST_WAKE_EVENT,
        payload: { event: BROADCAST_WAKE_EVENT, at: Date.now() },
      }),
      new Promise<'timed out'>(resolve => window.setTimeout(() => resolve('timed out'), WAKE_TIMEOUT_MS)),
    ]);
    return result === 'ok';
  } catch {
    return false;
  } finally {
    if (channel) {
      try {
        await supabase.removeChannel(channel);
      } catch { /* 频道清理失败不影响发布 */ }
    }
  }
}
