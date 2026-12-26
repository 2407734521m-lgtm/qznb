// 游客会话结束原因：一次性 sessionStorage 标志（P1-4）。
// 会话过期/被撤销时由 leaveGuest(reason) 写入，登录页读到后显示一次提示条，
// 读后立即清除，不跨标签页、不入库、不进任何统计。
export type GuestEndedReason = 'expired' | 'revoked';

const GUEST_ENDED_REASON_KEY = 'qz_guest_ended_reason';

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

export function writeGuestEndedReason(reason: GuestEndedReason): void {
  try { storage()?.setItem(GUEST_ENDED_REASON_KEY, reason); } catch { /* 忽略：写不上就不提示 */ }
}

/** 读一次并清除：返回 'expired' | 'revoked'，无标志或值非法返回 null。 */
export function readGuestEndedReason(): GuestEndedReason | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(GUEST_ENDED_REASON_KEY);
    store.removeItem(GUEST_ENDED_REASON_KEY);
    return raw === 'expired' || raw === 'revoked' ? raw : null;
  } catch {
    return null;
  }
}

export function clearGuestEndedReason(): void {
  try { storage()?.removeItem(GUEST_ENDED_REASON_KEY); } catch { /* 忽略 */ }
}
