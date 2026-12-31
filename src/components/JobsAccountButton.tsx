import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import ApplicantAuthForm from './ApplicantAuthForm';
import { useScrollLock } from '../lib/useScrollLock';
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
 * 招聘总揽页右上角的账号按钮：
 * - 未登录：账号图标 + “登录”，点开站内登录弹窗（QQ 邮箱 + 专属代码 +
 *   “忘记代码”，登录/注册两个页签），用 ApplicantAuthForm（与 /jobs/status
 *   的登录入口同一份实现），登录逻辑走 recruit-applicant-auth，会话 token
 *   的存取与 /jobs/status 共用 recruit.ts 的同一套 helper，登录后两边状态一致。
 * - 已登录：显示头像（上传过的头像优先，没有就用 QQ 头像），点开小菜单：
 *   邮箱、我的申请（跳 /jobs/status）、换头像（跳 /jobs/status 的换头像区）、
 *   退出登录（清会话 token）。
 * 本设备存的会话未过期时打开页面直接恢复登录态；会话失效就清掉、回到未登录。
 * 登录弹窗是真正的模态层（2026-12-31 用户真机反馈：弹窗没有层级，职位
 * 卡片盖过它、背景还能上下滑）：
 * - 弹窗 portal 到 document.body：按钮祖先链上有 backdrop-filter（按钮
 *   自己与 stats 卡片都有），会把 position: fixed 的后代拽进自己的层叠
 *   上下文、相对祖先定位；职位卡片又有 transform 动画各自成层，DOM 顺序
 *   在后就盖过被困住的弹窗。portal 后只认视口（站内 FeedbackModal 同款）。
 * - 打开时 useScrollLock 锁住背后页面滚动（html + body 一起锁，见
 *   src/lib/useScrollLock），关闭时恢复；弹窗内容超长只滚弹窗内部。
 */
export default function JobsAccountButton() {
  const navigate = useNavigate();
  const [session, setSession] = useState<ApplicantSession | null>(() => loadApplicantSession());
  const [profile, setProfile] = useState<ApplicantProfile | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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

  // 小菜单：点外面或按 Esc 关闭。
  useEffect(() => {
    if (!menuOpen) return;
    function onDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setMenuOpen(false); }
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // 登录弹窗：按 Esc 关闭；打开时锁住背后页面滚动（见文件头注释）。
  useScrollLock(loginOpen);
  useEffect(() => {
    if (!loginOpen) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setLoginOpen(false); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loginOpen]);

  function handleLoggedIn(next: ApplicantSession) {
    setSession(next);
    setLoginOpen(false);
    setMenuOpen(false);
    getApplicantProfile(next.sessionToken)
      .then(setProfile)
      .catch(() => { /* 头像拿不到就用 QQ 头像兜底 */ });
  }

  function onLogout() {
    clearApplicantSession();
    setSession(null);
    setProfile(null);
    setMenuOpen(false);
  }

  function goStatus() {
    setMenuOpen(false);
    navigate('/jobs/status');
  }

  if (!session) {
    return (
      <div className="rj-jobs-account">
        <button type="button" className="rj-jobs-account-btn" onClick={() => setLoginOpen(true)}>
          <AccountIcon />登录
        </button>
        {loginOpen ? createPortal((
          <div className="rj-modal-overlay" role="dialog" aria-modal="true" aria-label="账号登录" onClick={() => setLoginOpen(false)}>
            <div className="rj-modal-card" onClick={e => e.stopPropagation()}>
              <div className="rj-modal-head">
                <h2>账号登录</h2>
                <button type="button" className="rj-modal-close" aria-label="关闭" onClick={() => setLoginOpen(false)}>×</button>
              </div>
              <p>用 QQ 邮箱 + 专属代码登录，就能看自己的申请、换头像。没账号先注册一个。</p>
              <ApplicantAuthForm onLoggedIn={handleLoggedIn} />
            </div>
          </div>
        ), document.body) : null}
      </div>
    );
  }

  const avatarSrc = profile?.avatarUrl ?? qqAvatarUrl(session.qqEmail);
  return (
    <div className="rj-jobs-account" ref={menuRef}>
      <button
        type="button"
        className="rj-jobs-account-btn rj-jobs-account-btn--avatar"
        aria-label="我的账号"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(v => !v)}
      >
        <img src={avatarSrc} alt="" />
      </button>
      {menuOpen ? (
        <div className="rj-jobs-account-menu" role="menu">
          <div className="rj-jobs-account-menu-head">
            <img src={avatarSrc} alt="" />
            <div>
              <b>{profile?.name || '应聘者'}</b>
              <small>{session.qqEmail}</small>
            </div>
          </div>
          <button type="button" className="rj-jobs-account-menu-item" role="menuitem" onClick={goStatus}>我的申请</button>
          <button type="button" className="rj-jobs-account-menu-item" role="menuitem" onClick={goStatus}>换头像</button>
          <button type="button" className="rj-jobs-account-menu-item rj-jobs-account-menu-item--danger" role="menuitem" onClick={onLogout}>退出登录</button>
        </div>
      ) : null}
    </div>
  );
}
