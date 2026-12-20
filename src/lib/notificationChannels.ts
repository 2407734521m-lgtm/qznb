// 工单 #55 第 13 批（520~528）多渠道通知路由：成员通知偏好渠道选择。
// 规则全部照抄后端契约 docs/wo55-big13-notify-contract.md §3/§5/§6，不自拟：
//   * RPC：get_my_notification_preferences（读，无行返回默认值、不建行）、
//     update_my_notification_preferences(p_channels jsonb)（写，只改自己；
//     键只许 email/wechat/qq、值须布尔值；in_app 不可改；合并写入
//     preferences.notifications.channels，其它偏好键原样保留）；
//   * 默认偏好 {email:false, wechat:false, qq:false}，in_app 恒 true
//     （外部渠道须成员自己打开，避免新邮件打扰 + 微信/QQ 尚无绑定；
//     in_app 是站内通知栏本身，不可关）；
//   * 渠道启用种子：in_app 启用、email 启用、wechat 停用、qq 停用
//     （wechat / qq 未配 webhook_url，未配之前只会跳过，不会报错）。
// 上游 novuhq/novu 的通知路由模型（通知 = 模板 + 收件人 + 渠道优先级，
// 每个渠道一个 Provider；MIT，见 THIRD_PARTY_NOTICES.md）。
import { supabase } from './supabase';

export type NotificationChannelKey = 'email' | 'wechat' | 'qq';

export type NotificationChannels = {
  email: boolean;
  wechat: boolean;
  qq: boolean;
  /** 站内信始终送达，不可关；读接口也恒返回 true。 */
  in_app: true;
};

export const NOTIFICATION_CHANNEL_KEYS: NotificationChannelKey[] = ['email', 'wechat', 'qq'];

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannelKey | 'in_app', string> = {
  in_app: '站内信',
  email: '邮件',
  wechat: '微信',
  qq: 'QQ',
};

/** 契约 §5 的默认偏好：外部渠道全关，in_app 恒开。 */
export const DEFAULT_NOTIFICATION_CHANNELS: NotificationChannels = {
  email: false,
  wechat: false,
  qq: false,
  in_app: true,
};

/** 把 RPC 返回的 channels 解析成前端形状：缺键按默认关，非布尔值按关，in_app 永远 true。 */
export function normalizeNotificationChannels(value: unknown): NotificationChannels {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    email: raw.email === true,
    wechat: raw.wechat === true,
    qq: raw.qq === true,
    in_app: true,
  };
}

/** 写接口只接受三个外部渠道键，in_app 不进请求体（后端也拒绝改它）。 */
export function toChannelUpdate(channels: NotificationChannels): {
  email: boolean;
  wechat: boolean;
  qq: boolean;
} {
  return { email: channels.email, wechat: channels.wechat, qq: channels.qq };
}

export async function loadMyNotificationChannels(): Promise<{
  channels: NotificationChannels;
  error: Error | null;
}> {
  const { data, error } = await supabase.rpc('get_my_notification_preferences');
  if (error) return { channels: DEFAULT_NOTIFICATION_CHANNELS, error: error as Error };
  return { channels: normalizeNotificationChannels(data), error: null };
}

export async function saveMyNotificationChannels(
  channels: NotificationChannels,
): Promise<{ channels: NotificationChannels; error: Error | null }> {
  const { data, error } = await supabase.rpc('update_my_notification_preferences', {
    p_channels: toChannelUpdate(channels),
  });
  if (error) return { channels, error: error as Error };
  return { channels: normalizeNotificationChannels(data), error: null };
}
