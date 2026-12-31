import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  clearApplicantSession,
  getApplicantProfile,
  loadApplicantSession,
  qqAvatarUrl,
  type ApplicantProfile,
  type ApplicantSession,
} from '../lib/recruit';

function AccountIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c1.5-3.2 4.2-4.8 8-4.8s6.5 1.6 8 4.8" />
    </svg>
  );
}

/**
 * 招聘总揽页右上角的账号按钮：两种状态都跳到个人中心页 /jobs/account。
 * - 未登录：账号图标 + “登录”，点开去个人中心页登录/注册。
 * - 已登录：显示头像（上传过的头像优先，没有就用 QQ 头像），点开去个人中心页。
 * 登录弹窗已去掉（2026-12-31：避免登录弹窗与个人中心页两套登录并存；登录只在
 * /jobs/account 独立界面里，/jobs/status 的内嵌登录保留不动）。
 * 本设备存的会话未过期时打开页面直接恢复登录态；会话失效就清掉、回到未登录。
 */
export default function JobsAccountButton() {
  const navigate = useNavigate();
  const [session, setSession] = useState<ApplicantSession | null>(() => loadApplicantSession());
  const [profile, setProfile] = useState<ApplicantProfile | null>(null);

  // 恢复登录态：本设备存的会话未过期时拉档案拿头像；会话失效就清掉。
  useEffect(() => {
    const saved = loadApplicantSession();
    if (!saved) return;
    setSession(saved);
    let alive = true;
    getApplicantProfile(saved.sessionToken)
      .then(p => { if (alive) setProfile(p); })
      .catch(() => {
        clearApplicantSession();
        if (alive) { setSession(null); setProfile(null); }
      });
    return () => { alive = false; };
    // 只在打开页面时恢复一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function goAccount() {
    navigate('/jobs/account');
  }

  if (!session) {
    return (
      <div className="rj-jobs-account">
        <button type="button" className="rj-jobs-account-btn" onClick={goAccount}>
          <AccountIcon />登录
        </button>
      </div>
    );
  }

  const avatarSrc = profile?.avatarUrl ?? qqAvatarUrl(session.qqEmail);
  return (
    <div className="rj-jobs-account">
      <button
        type="button"
        className="rj-jobs-account-btn rj-jobs-account-btn--avatar"
        aria-label="个人中心"
        onClick={goAccount}
      >
        <img src={avatarSrc} alt="" />
      </button>
    </div>
  );
}
