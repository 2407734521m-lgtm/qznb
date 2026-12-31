import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavLink } from 'react-router-dom';
import ApplicantAuthForm from '../components/ApplicantAuthForm';
import { useScrollLock } from '../lib/useScrollLock';
import {
  RECRUIT_COMPANY,
  STATUS_LABEL,
  clearApplicantSession,
  describeApplicantAuthError,
  describeResignError,
  formatDate,
  getApplicantProfile,
  loadApplicantSession,
  qqAvatarUrl,
  resignPosition,
  updateApplicantAvatar,
  validateRecruitPhotoFile,
  type ApplicantProfile,
  type ApplicantProfileApplication,
  type ApplicantSession,
} from '../lib/recruit';
import './Jobs.css';

/**
 * 个人中心（/jobs/account，独立界面，不是弹窗）：
 * - 未登录：登录 / 注册共用表单（ApplicantAuthForm，与 /jobs/status 同一份实现）。
 * - 已登录：头像（可换）、QQ 邮箱、我的申请（职位 + 状态）、我的职位
 *   （已通过的申请，每条带“辞职”按钮）、退出登录。
 * - 辞职：本人自愿、立即生效，不用管理员审批。点“辞职”先站内弹窗确认，
 *   确认后调 recruit-resign；成功后刷新档案，该职位随即从“我的职位”消失、
 *   申请变成“已离职”，名额空出；想回来要重新应聘。
 * 本设备存的会话未过期时打开页面直接恢复登录态；会话失效就清掉、回到未登录。
 */
export default function JobAccount() {
  const [session, setSession] = useState<ApplicantSession | null>(() => loadApplicantSession());
  const [profile, setProfile] = useState<ApplicantProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarErr, setAvatarErr] = useState('');

  const [resignTarget, setResignTarget] = useState<ApplicantProfileApplication | null>(null);
  const [resignBusy, setResignBusy] = useState(false);
  const [resignErr, setResignErr] = useState('');
  const [resignDone, setResignDone] = useState('');

  // 恢复登录态：本设备存的会话未过期时直接拉档案；会话失效就清掉。
  useEffect(() => {
    const saved = loadApplicantSession();
    if (!saved) return;
    setSession(saved);
    setProfileLoading(true);
    getApplicantProfile(saved.sessionToken)
      .then(setProfile)
      .catch(() => {
        clearApplicantSession();
        setSession(null);
        setProfile(null);
      })
      .finally(() => setProfileLoading(false));
    // 只在打开页面时恢复一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshProfile(token: string) {
    setProfileLoading(true);
    try {
      setProfile(await getApplicantProfile(token));
    } catch {
      clearApplicantSession();
      setSession(null);
      setProfile(null);
    } finally {
      setProfileLoading(false);
    }
  }

  // 登录 / 注册成功后进登录态：拉档案显示申请、现任职位与头像。
  function handleLoggedIn(next: ApplicantSession) {
    setSession(next);
    void refreshProfile(next.sessionToken);
  }

  function onLogout() {
    clearApplicantSession();
    setSession(null);
    setProfile(null);
  }

  async function onPickAvatar(f?: File) {
    if (!f || !session) return;
    const problem = validateRecruitPhotoFile(f);
    if (problem) { setAvatarErr(problem); return; }
    setAvatarErr('');
    setAvatarBusy(true);
    try {
      const result = await updateApplicantAvatar(session.sessionToken, f);
      setProfile(p => (p ? { ...p, avatarPath: result.avatarPath, avatarUrl: result.avatarUrl } : p));
    } catch (err) {
      setAvatarErr(describeApplicantAuthError(err instanceof Error ? err.message : ''));
    } finally {
      setAvatarBusy(false);
    }
  }

  // 辞职确认弹窗：按 Esc 或点遮罩关闭；打开时锁住背后页面滚动。
  useScrollLock(resignTarget !== null);
  useEffect(() => {
    if (!resignTarget) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setResignTarget(null); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [resignTarget]);

  async function onConfirmResign() {
    if (!resignTarget || !session) return;
    setResignErr('');
    setResignBusy(true);
    try {
      const result = await resignPosition({ sessionToken: session.sessionToken, positionId: resignTarget.position_id });
      setResignTarget(null);
      setResignDone(`已辞去「${result.positionTitle}」，名额已空出，想回来要重新应聘。`);
      await refreshProfile(session.sessionToken);
    } catch (err) {
      setResignErr(describeResignError(err instanceof Error ? err.message : ''));
    } finally {
      setResignBusy(false);
    }
  }

  const approved = (profile?.applications ?? []).filter(a => a.status === 'approved');

  return (
    <div className="rj-page rj-status-page">
      <header className="rj-hero rj-hero--compact">
        <p className="rj-hero-kicker">{RECRUIT_COMPANY} · 招聘中心</p>
        <h1>个人中心</h1>
        <p className="rj-hero-sub">登录后看自己的申请、担任的职位、换头像；不想干了也能在这里辞职。</p>
        <nav className="rj-nav" aria-label="招聘导航">
          <NavLink to="/jobs" end>职位列表</NavLink>
          <NavLink to="/jobs/account" aria-current="page">个人中心</NavLink>
          <NavLink to="/jobs/status">查询申请进度</NavLink>
        </nav>
      </header>

      {!session ? (
        <section className="rj-form" aria-label="账号登录">
          <h2>账号登录</h2>
          <p>应聘时设过专属代码？用 QQ 邮箱 + 代码登录，就能看自己的申请、换头像。没账号先注册一个。</p>
          <ApplicantAuthForm onLoggedIn={handleLoggedIn} />
        </section>
      ) : (
        <section className="rj-status-results" aria-live="polite">
          <div className="rj-status-results-head">
            <div>
              <h2>我的账号</h2>
              <p>{profile?.name ? `${profile.name} · ` : ''}{session.qqEmail}</p>
            </div>
            <button type="button" className="rj-icon-btn" onClick={onLogout}>退出登录</button>
          </div>
          {profileLoading && !profile ? <div className="rj-empty">正在加载档案…</div> : null}
          {resignDone ? <div className="rj-success" role="status"><p>{resignDone}</p></div> : null}
          {profile ? (
            <>
              <div className="rj-status-card">
                <div className="rj-status-head">
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <img
                      src={profile.avatarUrl ?? qqAvatarUrl(session.qqEmail)}
                      alt="我的头像"
                      width={56}
                      height={56}
                      style={{ borderRadius: '50%', objectFit: 'cover' }}
                    />
                    <div>
                      <span className="rj-status-card-kicker">头像</span>
                      <b>{profile.name || '应聘者'}</b>
                    </div>
                  </div>
                  <label className="rj-photo-pick" htmlFor="rj-account-avatar">
                    {avatarBusy ? '正在更换…' : '更换头像'}
                    <input
                      id="rj-account-avatar"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={avatarBusy}
                      onChange={e => { void onPickAvatar(e.target.files?.[0]); e.target.value = ''; }}
                    />
                  </label>
                </div>
                {avatarErr ? <div className="rj-error" role="alert">{avatarErr}</div> : null}
                <p className="rj-field-hint">没上传头像时显示 QQ 头像；上传后优先显示上传的头像。</p>
              </div>

              <div className="rj-section" aria-label="我的职位">
                <h2>我的职位</h2>
                {approved.length === 0 ? (
                  <p className="rj-status-hint">还没有担任任何职位，通过审核后这里会显示。</p>
                ) : (
                  approved.map(app => (
                    <div className="rj-status-card" key={app.id}>
                      <div className="rj-status-head">
                        <div>
                          <span className="rj-status-card-kicker">现任职位</span>
                          <b>{app.position_title}</b>
                        </div>
                        <button
                          type="button"
                          className="rj-danger-btn"
                          onClick={() => { setResignErr(''); setResignDone(''); setResignTarget(app); }}
                        >
                          辞职
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="rj-section" aria-label="我的申请">
                <h2>我的申请</h2>
                {profile.applications.length === 0 ? (
                  <div className="rj-empty rj-status-empty">
                    <strong>暂时没有申请记录</strong>
                    <span>这个邮箱还没有提交过应聘申请。</span>
                  </div>
                ) : (
                  profile.applications.map(app => (
                    <div className="rj-status-card" key={app.id}>
                      <div className="rj-status-head">
                        <div>
                          <span className="rj-status-card-kicker">应聘职位</span>
                          <b>{app.position_title}</b>
                        </div>
                        <span className={`rj-badge rj-badge--${app.status}`}>{STATUS_LABEL[app.status]}</span>
                      </div>
                      <p className="rj-status-hint">提交于 {formatDate(app.created_at)}</p>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}
        </section>
      )}

      {resignTarget ? createPortal((
        <div
          className="rj-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="确认辞职"
          onClick={() => { if (!resignBusy) setResignTarget(null); }}
        >
          <div className="rj-modal-card" onClick={e => e.stopPropagation()}>
            <div className="rj-modal-head">
              <h2>确认辞职</h2>
              <button
                type="button"
                className="rj-modal-close"
                aria-label="关闭"
                disabled={resignBusy}
                onClick={() => setResignTarget(null)}
              >
                ×
              </button>
            </div>
            <p>确定要辞去「{resignTarget.position_title}」吗？辞职后职位空出，需要重新应聘才能回来。</p>
            {resignErr ? <div className="rj-error" role="alert">{resignErr}</div> : null}
            <div className="rj-modal-actions">
              <button type="button" className="rj-icon-btn" disabled={resignBusy} onClick={() => setResignTarget(null)}>
                取消
              </button>
              <button type="button" className="rj-danger-btn" disabled={resignBusy} onClick={() => void onConfirmResign()}>
                {resignBusy ? '正在处理…' : '确认辞职'}
              </button>
            </div>
          </div>
        </div>
      ), document.body) : null}
    </div>
  );
}
