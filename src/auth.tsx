import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { writeGuestEndedReason, type GuestEndedReason } from './lib/guestSession';

export type GuestIdentity = {
  nickname: string;
  startedAt: number;
  expiresAt: number;
  sessionEpoch: string;
};
const GUEST_SESSION_KEY = 'qznb_guest_identity_v1';

function readGuestIdentity(): GuestIdentity | null {
  try {
    const raw = sessionStorage.getItem(GUEST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const nickname = typeof parsed?.nickname === 'string' ? parsed.nickname.trim().slice(0, 20) : '';
    const startedAt = Number(parsed?.startedAt);
    const expiresAt = Number(parsed?.expiresAt);
    const sessionEpoch = typeof parsed?.sessionEpoch === 'string' ? parsed.sessionEpoch : '';
    if (!nickname || !Number.isFinite(startedAt) || !Number.isFinite(expiresAt)
      || expiresAt <= Date.now() || !sessionEpoch) {
      sessionStorage.removeItem(GUEST_SESSION_KEY);
      return null;
    }
    return { nickname, startedAt, expiresAt, sessionEpoch };
  } catch {
    try { sessionStorage.removeItem(GUEST_SESSION_KEY); } catch {}
    return null;
  }
}

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  guest: GuestIdentity | null;
  enterGuest: (nickname: string, sessionMinutes: number, sessionEpoch: string) => void;
  leaveGuest: (reason?: GuestEndedReason) => void;
};

const C = createContext<AuthContextValue>({
  session: null,
  loading: true,
  guest: null,
  enterGuest: () => {},
  leaveGuest: () => {},
});
export const useAuth = () => useContext(C);

// Guest identity is a tab-scoped browsing convenience only. It never creates
// a Supabase Auth user, profile row, member-presence record, or member count.
//
// SECURITY BOUNDARY (P2-21, 2026-12-26, accepted as-is by design — no
// anonymous-login refactor): this identity is NOT a credential. No guest RPC
// receives or verifies it, and the server never checks whether a caller is a
// "valid guest": anyone holding the anon key gets exactly the same data as a
// guest whose session is still fresh, because every guest gate lives in
// site_settings (guest_browse_available + the per-section switches) and is
// enforced inside the SECURITY DEFINER RPCs, not in this session. Expiry /
// revocation only clears this local sessionStorage entry (see leaveGuest +
// the 10s poll below); it does not — and cannot — invalidate data already
// fetched or Storage signed URLs already issued (those live 3600s, see
// src/lib/media.ts). In other words: the real boundary is the guest master
// switch, not the session. Guest browsing is public content by design; if a
// future product decision needs "expired means cut off", the path is
// supabase.auth.signInAnonymously() + checking auth.jwt()->>'is_anonymous'
// and exp inside the RPCs — a large, risky refactor deliberately not done
// in this batch.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [guest, setGuest] = useState<GuestIdentity | null>(readGuestIdentity);

  function enterGuest(nickname: string, sessionMinutes: number, sessionEpoch: string) {
    const value = nickname.trim().slice(0, 20);
    if (!value) return;
    const minutes = Number.isFinite(sessionMinutes) ? Math.min(1440, Math.max(15, sessionMinutes)) : 60;
    const startedAt = Date.now();
    const identity: GuestIdentity = {
      nickname: value,
      startedAt,
      expiresAt: startedAt + minutes * 60 * 1000,
      sessionEpoch: String(sessionEpoch || '1'),
    };
    try { sessionStorage.setItem(GUEST_SESSION_KEY, JSON.stringify(identity)); } catch {}
    setGuest(identity);
  }

  // reason 只在会话过期/被撤销时传：登录页读到后显示一次“游客浏览已结束”
  // 提示条。手动退出、登录成功清理不传，不留提示。
  function leaveGuest(reason?: GuestEndedReason) {
    try { sessionStorage.removeItem(GUEST_SESSION_KEY); } catch {}
    if (reason) writeGuestEndedReason(reason);
    setGuest(null);
  }

  useEffect(() => {
    let alive = true;
    const finish = (s: Session | null) => {
      if (!alive) return;
      setSession(s);
      if (s) {
        try { sessionStorage.removeItem(GUEST_SESSION_KEY); } catch {}
        setGuest(null);
      }
      setLoading(false);
    };
    const timer = setTimeout(() => { if (alive) setLoading(false); }, 8000);
    supabase.auth.getSession()
      .then(({ data }) => { clearTimeout(timer); finish(data.session); })
      .catch((error) => {
        clearTimeout(timer);
        // 审计第 6 批 D-04：getSession 失败此前静默按未登录处理；只记一条日志，
        // 不弹错、不改流程。getSession 的错误不含密码/令牌。
        console.warn('auth session load failed', error);
        if (alive) setLoading(false);
      });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      if (!alive) return;
      setSession(s);
      if (s) {
        try { sessionStorage.removeItem(GUEST_SESSION_KEY); } catch {}
        setGuest(null);
      }
      setLoading(false);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, []);

  // Expiration is anchored to entry time, not extended by activity. Recheck
  // on focus so a suspended mobile browser exits immediately when resumed.
  useEffect(() => {
    if (!guest) return;
    const checkExpiry = () => {
      if (Date.now() >= guest.expiresAt) leaveGuest('expired');
    };
    const interval = window.setInterval(checkExpiry, 10_000);
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    checkExpiry();
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [guest]);

  return <C.Provider value={{ session, loading, guest, enterGuest, leaveGuest }}>{children}</C.Provider>;
}
