/* 邮件函数健康探针判定（批次2-C）。
 *
 * 旧探针 POST 到一个根本不存在的 /functions/v1/notify，还带着硬编码的旧
 * publishable key，网关回 401 就被判成「正常」——假阳性。
 *
 * 新探针用 GET 请求真实存在的 email-dispatch：该函数对非 POST 直接回
 * 405（在鉴权与发信逻辑之前），所以 405 恰好证明函数已部署且可达，
 * 且探针本身绝不会触发发信。401/403/404 说明密钥、权限或函数部署真有
 * 问题，必须如实报异常，不能再当正常。
 */
export type NotifyProbeState = 'ok' | 'warn' | 'fail';

export function classifyNotifyProbe(status: number | null): { state: NotifyProbeState; label: string } {
  if (status === null) return { state: 'fail', label: '异常（网络不可达）' };
  if (status === 405) return { state: 'ok', label: '正常（邮件函数可达）' };
  if (status >= 200 && status < 300) return { state: 'ok', label: '正常' };
  if (status === 400 || status === 422) return { state: 'ok', label: '正常（邮件函数可达）' };
  if (status === 401 || status === 403) return { state: 'fail', label: '异常（未授权，探针密钥或函数权限有问题）' };
  if (status === 404) return { state: 'fail', label: '异常（邮件函数不存在）' };
  if (status === 503) return { state: 'warn', label: '警告（邮件服务未配置）' };
  if (status >= 500) return { state: 'fail', label: `异常（函数错误 ${status}）` };
  return { state: 'warn', label: `警告（意外状态 ${status}）` };
}
