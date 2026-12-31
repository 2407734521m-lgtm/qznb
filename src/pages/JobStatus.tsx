import { useEffect, useState, type FormEvent } from 'react';
import { NavLink } from 'react-router-dom';
import {
  QQ_EMAIL_RE,
  RECRUIT_COMPANY,
  STATUS_LABEL,
  applicationTimelineSteps,
  clearApplicantSession,
  describeApplicantAuthError,
  formatDate,
  formatDateTime,
  getApplicantProfile,
  loadApplicantSession,
  loginApplicant,
  myApplications,
  qqAvatarUrl,
  requestApplicantPinResetCode,
  requestRecruitProgressCode,
  resetApplicantPin,
  saveApplicantSession,
  updateApplicantAvatar,
  validateRecruitPhotoFile,
  validateRecruitPin,
  type ApplicantProfile,
  type ApplicantSession,
  type RecruitMyApplication,
} from '../lib/recruit';
import './Jobs.css';

function Timeline({ app }: { app: RecruitMyApplication }) {
  const steps = applicationTimelineSteps(app);
  return (
    <ol className="rj-timeline" aria-label={`${app.position_title}申请进度`}>
      {steps.map(step => (
        <li key={step.key} className={`rj-timeline-step rj-timeline-step--${step.state}`}>
          <span className="rj-timeline-dot" aria-hidden="true" />
          <div className="rj-timeline-body">
            <b>{step.label}</b>
            {step.time ? <small>{step.key === 'interview' ? formatDateTime(step.time) : formatDate(step.time)}</small> : null}
            {step.note ? <small className="rj-status-reason">{step.key === 'interview' ? `说明：${step.note}` : `原因：${step.note}`}</small> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * 应聘者账号（功能 C）：QQ 邮箱 + 专属代码登录。
 * 未登录显示登录框 + “忘记代码”（走邮箱验证码重设）；登录后显示我的申请
 * 列表、现任职位、头像更换入口。本设备存的会话未过期时打开页面直接恢复。
 * 下面的验证码查询入口原样保留，两种方式都能查进度。
 */
function AccountPanel() {
  const [session, setSession] = useState<ApplicantSession | null>(() => loadApplicantSession());
  const [profile, setProfile] = useState<ApplicantProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetCodeSent, setResetCodeSent] = useState(false);
  const [resetResendIn, setResetResendIn] = useState(0);
  const [resetPin, setResetPin] = useState('');
  const [resetErr, setResetErr] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarErr, setAvatarErr] = useState('');

  // 重发倒计时：Login.tsx 同款写法，每秒减 1，到 0 才能重发。
  useEffect(() => {
    if (resetResendIn <= 0) return;
    const t = setTimeout(() => setResetResendIn(v => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resetResendIn]);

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

  async function onLogin(e: FormEvent) {
    e.preventDefault();
    const email = loginEmail.trim();
    if (!QQ_EMAIL_RE.test(email)) { setLoginErr('QQ 邮箱格式不对，请检查一下。'); return; }
    if (!/^\d{6,12}$/.test(loginPin.trim())) { setLoginErr('请输入 6 到 12 位纯数字代码。'); return; }
    setLoginErr('');
    setLoginBusy(true);
    try {
      const next = await loginApplicant({ qqEmail: email, pin: loginPin.trim() });
      saveApplicantSession(next);
      setSession(next);
      setProfileLoading(true);
      const p = await getApplicantProfile(next.sessionToken);
      setProfile(p);
    } catch (err) {
      setLoginErr(describeApplicantAuthError(err instanceof Error ? err.message : ''));
    } finally {
      setLoginBusy(false);
      setProfileLoading(false);
    }
  }

  function onLogout() {
    clearApplicantSession();
    setSession(null);
    setProfile(null);
    setLoginPin('');
  }

  async function onSendResetCode() {
    const email = resetEmail.trim();
    if (!QQ_EMAIL_RE.test(email)) { setResetErr('QQ 邮箱格式不对，请检查一下。'); return; }
    setResetErr('');
    setResetBusy(true);
    try {
      await requestApplicantPinResetCode(email);
      setResetCodeSent(true);
      setResetCode('');
      setResetResendIn(60);
    } catch {
      setResetErr('验证码暂时无法发送，请稍后重试。');
    } finally {
      setResetBusy(false);
    }
  }

  async function onResetPin(e: FormEvent) {
    e.preventDefault();
    const email = resetEmail.trim();
    if (!QQ_EMAIL_RE.test(email)) { setResetErr('QQ 邮箱格式不对，请检查一下。'); return; }
    if (!/^\d{6}$/.test(resetCode.trim())) { setResetErr('请输入邮件中的 6 位数字验证码。'); return; }
    const problem = validateRecruitPin(resetPin.trim());
    if (problem) { setResetErr(problem); return; }
    setResetErr('');
    setResetBusy(true);
    try {
      await resetApplicantPin({ qqEmail: email, code: resetCode.trim(), pin: resetPin.trim() });
      setResetDone(true);
    } catch (err) {
      setResetErr(describeApplicantAuthError(err instanceof Error ? err.message : ''));
    } finally {
      setResetBusy(false);
    }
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

  if (session) {
    const avatarSrc = profile?.avatarUrl ?? qqAvatarUrl(session.qqEmail);
    return (
      <section className="rj-status-results" aria-live="polite">
        <div className="rj-status-results-head">
          <div>
            <h2>我的账号</h2>
            <p>{profile?.name ? `${profile.name} · ` : ''}{session.qqEmail}</p>
          </div>
          <button type="button" className="rj-icon-btn" onClick={onLogout}>退出登录</button>
        </div>
        {profileLoading && !profile ? <div className="rj-empty">正在加载档案…</div> : null}
        {profile ? (
          <>
            <div className="rj-status-card">
              <div className="rj-status-head">
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <img src={avatarSrc} alt="我的头像" width={56} height={56} style={{ borderRadius: '50%', objectFit: 'cover' }} />
                  <div>
                    <span className="rj-status-card-kicker">头像</span>
                    <b>{profile.name || '应聘者'}</b>
                  </div>
                </div>
                <label className="rj-photo-pick" htmlFor="rj-avatar">
                  {avatarBusy ? '正在更换…' : '更换头像'}
                  <input
                    id="rj-avatar"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={avatarBusy}
                    onChange={e => { void onPickAvatar(e.target.files?.[0]); e.target.value = ''; }}
                  />
                </label>
              </div>
              {profile.currentPositions.length > 0
                ? <p className="rj-status-hint">现任职位：{profile.currentPositions.join('、')}</p>
                : null}
              {avatarErr ? <div className="rj-error" role="alert">{avatarErr}</div> : null}
              <p className="rj-field-hint">没上传头像时显示 QQ 头像；上传后优先显示上传的头像。</p>
            </div>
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
                  <Timeline app={{ ...app, photo_path: '', reviewed_at: null, admin_note: '', interview_at: null, interview_note: '' }} />
                </div>
              ))
            )}
          </>
        ) : null}
      </section>
    );
  }

  return (
    <section className="rj-form" aria-label="账号登录">
      <h2>账号登录</h2>
      <p>应聘时设过专属代码？用 QQ 邮箱 + 代码登录，就能看自己的申请、换头像。</p>
      <form onSubmit={onLogin}>
        {loginErr ? <div className="rj-error" role="alert">{loginErr}</div> : null}
        <div className="rj-field">
          <label htmlFor="rj-account-email">QQ 邮箱</label>
          <input
            id="rj-account-email"
            type="email"
            value={loginEmail}
            maxLength={254}
            onChange={e => setLoginEmail(e.target.value)}
            placeholder="例如：123456@qq.com"
            autoComplete="email"
          />
        </div>
        <div className="rj-field">
          <label htmlFor="rj-account-pin">专属代码</label>
          <input
            id="rj-account-pin"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={loginPin}
            maxLength={12}
            onChange={e => setLoginPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))}
            placeholder="6 到 12 位纯数字"
          />
        </div>
        <button className="rj-submit" type="submit" disabled={loginBusy}>
          {loginBusy ? '正在登录…' : '登录'}
        </button>
      </form>
      <button type="button" className="rj-icon-btn" onClick={() => setResetOpen(v => !v)}>忘记代码</button>
      {resetOpen ? (
        <form className="rj-form" onSubmit={onResetPin} style={{ marginTop: 16 }}>
          <h3>重设专属代码</h3>
          <p>往 QQ 邮箱发 6 位验证码，验过码就能重设代码。</p>
          {resetDone ? (
            <div className="rj-success" role="status">
              <p>代码已重设好，可以用新代码登录了。</p>
            </div>
          ) : (
            <>
              {resetErr ? <div className="rj-error" role="alert">{resetErr}</div> : null}
              <div className="rj-field">
                <label htmlFor="rj-reset-email">QQ 邮箱</label>
                <input
                  id="rj-reset-email"
                  type="email"
                  value={resetEmail}
                  maxLength={254}
                  onChange={e => setResetEmail(e.target.value)}
                  placeholder="例如：123456@qq.com"
                  autoComplete="email"
                />
              </div>
              <div className="rj-field">
                <label htmlFor="rj-reset-code">邮箱验证码</label>
                {!resetCodeSent ? (
                  <button type="button" className="rj-icon-btn" onClick={() => void onSendResetCode()} disabled={resetBusy || resetResendIn > 0}>
                    {resetBusy ? '发送中…' : '获取验证码'}
                  </button>
                ) : (
                  <>
                    <input
                      id="rj-reset-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={resetCode}
                      maxLength={6}
                      onChange={e => setResetCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                      placeholder="输入 6 位数字验证码"
                    />
                    <p className="rj-field-hint">验证码已发送到 {resetEmail.trim()}，10 分钟内有效，最多可尝试 5 次。</p>
                    <button type="button" className="tg-code-resend" disabled={resetBusy || resetResendIn > 0} onClick={() => void onSendResetCode()}>
                      {resetResendIn > 0 ? `重新发送验证码（${resetResendIn}s）` : '重新发送验证码'}
                    </button>
                  </>
                )}
              </div>
              <div className="rj-field">
                <label htmlFor="rj-reset-pin">新的专属代码</label>
                <input
                  id="rj-reset-pin"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={resetPin}
                  maxLength={12}
                  onChange={e => setResetPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))}
                  placeholder="6 到 12 位纯数字"
                />
                <p className="rj-field-hint">别用 123456、生日这类好猜的。</p>
              </div>
              <button className="rj-submit" type="submit" disabled={resetBusy}>
                {resetBusy ? '正在重设…' : '重设代码'}
              </button>
            </>
          )}
        </form>
      ) : null}
    </section>
  );
}

export default function JobStatus() {
  const [qqEmail, setQqEmail] = useState('');  const [verificationCode, setVerificationCode] = useState('');
  const [codeRequested, setCodeRequested] = useState(false);
  const [rows, setRows] = useState<RecruitMyApplication[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [searched, setSearched] = useState(false);

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    const trimmed = qqEmail.trim();
    if (!QQ_EMAIL_RE.test(trimmed)) { setErr('QQ 邮箱格式不对，请检查一下。'); return; }
    setErr('');
    setLoading(true);
    try {
      if (!codeRequested) {
        await requestRecruitProgressCode(trimmed);
        setCodeRequested(true);
        setVerificationCode('');
        setRows([]);
        setSearched(false);
        setNotice('如果这个邮箱存在申请记录，验证码已发送至该邮箱；验证码 10 分钟内有效。');
      } else {
        if (!/^\d{8}$/.test(verificationCode.trim())) {
          setErr('请输入邮件中的 8 位数字验证码。');
          return;
        }
        const data = await myApplications(trimmed, verificationCode.trim());
        setRows(data);
        setSearched(true);
        setNotice('');
      }
    } catch {
      setErr(codeRequested ? '验证码错误、已过期或暂时无法查询，请检查后重试。' : '验证码请求失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }

  function changeEmail() {
    setCodeRequested(false);
    setVerificationCode('');
    setRows([]);
    setSearched(false);
    setNotice('');
    setErr('');
  }

  return (
    <div className="rj-page rj-status-page">
      <header className="rj-hero rj-hero--compact">
        <p className="rj-hero-kicker">{RECRUIT_COMPANY} · 招聘中心</p>
        <h1>查询申请进度</h1>
        <p className="rj-hero-sub">输入应聘时使用的 QQ 邮箱，完成邮箱验证码验证后即可查看进度。</p>
        <nav className="rj-nav" aria-label="招聘导航">
          <NavLink to="/jobs" end>职位列表</NavLink>
          <NavLink to="/jobs/status" aria-current="page">查询申请进度</NavLink>
        </nav>
      </header>

      <AccountPanel />

      <form className="rj-form rj-status-search" onSubmit={onSearch}>
        {err ? <div className="rj-error" role="alert">{err}</div> : null}
        <div className="rj-field">
          <label htmlFor="rj-status-email">QQ 邮箱</label>
          <input
            id="rj-status-email"
            type="email"
            value={qqEmail}
            maxLength={254}
            disabled={codeRequested || loading}
            onChange={e => setQqEmail(e.target.value)}
            placeholder="例如：123456@qq.com"
            autoComplete="email"
          />
        </div>
        {codeRequested ? (
          <>
            <div className="rj-field">
              <label htmlFor="rj-status-code">邮箱验证码</label>
              <input
                id="rj-status-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={verificationCode}
                maxLength={8}
                onChange={e => setVerificationCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
                placeholder="输入 8 位数字验证码"
              />
            </div>
            {notice ? <p className="rj-field-hint" role="status">{notice}</p> : null}
            <button type="button" className="rj-icon-btn" onClick={changeEmail}>更换邮箱</button>
          </>
        ) : null}
        <button className="rj-submit" type="submit" disabled={loading}>
          {loading ? (codeRequested ? '正在验证…' : '正在发送…') : codeRequested ? '验证并查询' : '发送验证码'}
        </button>
      </form>

      {searched && !loading && (
        <section className="rj-status-results" aria-live="polite">
          <div className="rj-status-results-head">
            <div>
              <h2>查询结果</h2>
              <p>已通过邮箱验证码验证的申请记录与当前进度</p>
            </div>
            <span>{rows.length} 条记录</span>
          </div>
          {rows.length === 0 ? (
            <div className="rj-empty rj-status-empty">
              <strong>暂时没有申请记录</strong>
              <span>请确认邮箱是否与应聘时填写的一致。</span>
            </div>
          ) : (
            rows.map(r => (
              <div className="rj-status-card" key={r.id}>
                <div className="rj-status-head">
                  <div>
                    <span className="rj-status-card-kicker">应聘职位</span>
                    <b>{r.position_title}</b>
                  </div>
                  <span className={`rj-badge rj-badge--${r.status}`}>{STATUS_LABEL[r.status]}</span>
                </div>
                <Timeline app={r} />
                {r.status === 'approved' && (
                  <p className="rj-status-hint">审核已通过，录用通知已发到你的 QQ 邮箱，请留意查收。</p>
                )}
              </div>
            ))
          )}
        </section>
      )}
    </div>
  );
}
