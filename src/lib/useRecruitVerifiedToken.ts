import { useEffect, useState } from 'react';
import {
  checkRecruitVerifiedToken,
  clearVerifiedRecruitToken,
  loadVerifiedRecruitToken,
} from './recruit';

/**
 * 共用 hook：给定邮箱，返回本设备存的免码 token（功能 A）。
 * - 本地未过期才返回 token，界面据此显示“该邮箱已验证，30 天内有效，可直接提交”。
 * - 返回的同时调服务端 check 确认一次；服务端说无效就清掉本地记录、回落收码流程。
 * - token 只认本设备/浏览器，换设备、清浏览器数据后要重新验一次码。
 */
export function useVerifiedRecruitToken(email: string): {
  token: string | null;
  checking: boolean;
  clear: () => void;
} {
  const trimmed = email.trim().toLowerCase();
  const [token, setToken] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const stored = trimmed ? loadVerifiedRecruitToken(trimmed) : null;
    setToken(stored?.verifyToken ?? null);
    if (!stored) return;
    let alive = true;
    setChecking(true);
    checkRecruitVerifiedToken(trimmed, stored.verifyToken)
      .then((ok) => {
        if (!alive) return;
        if (!ok) {
          clearVerifiedRecruitToken(trimmed);
          setToken(null);
        }
      })
      .catch(() => {
        // 服务端 check 失败时不拦提交：照常走免码提交，服务端还会再验一次。
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, [trimmed]);

  return {
    token,
    checking,
    clear: () => {
      clearVerifiedRecruitToken(trimmed);
      setToken(null);
    },
  };
}
