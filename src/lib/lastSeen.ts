// 最近上线时间：登录时间与在线心跳两者中较晚的一个。
//
// auth.users.last_sign_in_at 只在凭据登录（输密码/扫码）那一刻更新；
// 成员登录后长期不退出、每天只靠会话续期打开站点，它就一直停在旧日期，
// 后台看着像是很久没上线。member_presence.updated_at 由站内/后台心跳
// 每分钟在页面可见且 5 分钟内有操作时续期，是更真的上线时间。
// 实测生产数据：只只的 last_sign_in_at 是 11-15，心跳是 12-13，相差 27 天。
export function lastSeenAt(account: {
  last_sign_in_at?: string | null;
  presence_updated_at?: string | null;
}): string | null {
  const times = [account.last_sign_in_at, account.presence_updated_at]
    .map((value) => (value ? Date.parse(value) : NaN))
    .filter((n) => Number.isFinite(n));
  if (!times.length) return null;
  return new Date(Math.max(...times)).toISOString();
}
