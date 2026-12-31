import { useEffect, useState, type FormEvent } from 'react';
import CodeInput from './CodeInput';
import {
  QQ_EMAIL_RE,
  describeApplicantAuthError,
  loginApplicant,
  requestApplicantPinResetCode,
  requestRecruitVerifyCode,
  resetApplicantPin,
  saveApplicantSession,
  saveVerifiedRecruitToken,
  setApplicantPin,
  validateRecruitPin,
  verifyRecruitRegisterCode,
  type ApplicantSession,
} from '../lib/recruit';

/**
 * 应聘者账号登录 / 注册共用表单（/jobs 右上角账号按钮的登录弹窗与
 * /jobs/status 的登录入口共用同一份实现，保持一致）：
 * - 登录页签：QQ 邮箱 + 专属代码登录；“忘记代码”走邮箱验证码重设。
 * - 注册页签：QQ 邮箱 → 收 6 位验证码 → 验码通过 → 设专属代码 → 建账号
 *   并直接进入登录态；注册时邮箱已验证，免码 token 直接存本设备，注册完
 *   直接去应聘不用再收码。已有账号的邮箱点注册，提示后切回登录页签。
 * 会话 token 的存取与 /jobs/status 共用 recruit.ts 的同一套 helper
 * （localStorage 键 qz_recruit_session），登录后两边状态一致。
 */
export default function ApplicantAuthForm({
  onLoggedIn,
}: {
  onLoggedIn: (session: ApplicantSession) => void;
}) {
  const [tab, setTab] = useState<'login' | 'register'>('login');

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

  const [regEmail, setRegEmail] = useState('');
  const [regCode, setRegCode] = useState('');
  const [regCodeSent, setRegCodeSent] = useState(false);
  const [regResendIn, setRegResendIn] = useState(0);
  const [regPin, setRegPin] = useState('');
  const [regErr, setRegErr] = useState('');
  const [regBusy, setRegBusy] = useState(false);

  // 重发倒计时：Login.tsx 同款写法，每秒减 1，到 0 才能重发。
  useEffect(() => {
    if (resetResendIn <= 0 && regResendIn <= 0) return;
    const t = setTimeout(() => {
      if (resetResendIn > 0) setResetResendIn(v => v - 1);
      if (regResendIn > 0) setRegResendIn(v => v - 1);
    }, 1000);
    return () => clearTimeout(t);
  }, [resetResendIn, regResendIn]);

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
      onLoggedIn(next);
    } catch (err) {
      setLoginErr(describeApplicantAuthError(err instanceof Error ? err.message : ''));
    } finally {
      setLoginBusy(false);
    }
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

  async function onSendRegisterCode() {
    const email = regEmail.trim();
    if (!QQ_EMAIL_RE.test(email)) { setRegErr('QQ 邮箱格式不对，请检查一下。'); return; }
    if (regBusy || regResendIn > 0) return;
    setRegErr('');
    setRegBusy(true);
    try {
      await requestRecruitVerifyCode(email, 'register');
      setRegCodeSent(true);
      setRegCode('');
      setRegResendIn(60);
    } catch {
      setRegErr('验证码暂时无法发送，请稍后重试。');
    } finally {
      setRegBusy(false);
    }
  }

  function onRegEmailChange(value: string) {
    setRegEmail(value);
    // 邮箱改了，之前那封码就作废了：收回码框，让用户按新邮箱重发。
    if (regCodeSent) {
      setRegCodeSent(false);
      setRegCode('');
      setRegResendIn(0);
    }
  }

  async function onRegister(e: FormEvent) {
    e.preventDefault();
    const email = regEmail.trim();
    if (!QQ_EMAIL_RE.test(email)) { setRegErr('QQ 邮箱格式不对，请检查一下。'); return; }
    if (!regCodeSent) { setRegErr('请先点击“获取验证码”，把 QQ 邮箱里收到的 6 位验证码填进来。'); return; }
    if (!/^\d{6}$/.test(regCode.trim())) { setRegErr('请输入邮件中的 6 位数字验证码。'); return; }
    const problem = validateRecruitPin(regPin.trim());
    if (problem) { setRegErr(problem); return; }
    setRegErr('');
    setRegBusy(true);
    try {
      const issued = await verifyRecruitRegisterCode(email, regCode.trim());
      // 注册时邮箱已验证：免码 token 直接存本设备，注册完直接去应聘不用再收码。
      saveVerifiedRecruitToken({ qqEmail: email, verifyToken: issued.verifyToken, expiresAt: issued.verifyExpiresAt });
      try {
        await setApplicantPin({ qqEmail: email, pin: regPin.trim(), verifyToken: issued.verifyToken });
      } catch (err) {
        const message = err instanceof Error ? err.message : '';
        if (message.includes('pin already set')) {
          // 该邮箱已有账号：提示后切回登录页签，邮箱带过去直接登录。
          setRegCodeSent(false);
          setRegCode('');
          setRegResendIn(0);
          setLoginEmail(email);
          setLoginPin('');
          setLoginErr('该邮箱已注册，请直接登录。');
          setTab('login');
          return;
        }
        throw err;
      }
      const next = await loginApplicant({ qqEmail: email, pin: regPin.trim() });
      saveApplicantSession(next);
      onLoggedIn(next);
    } catch (err) {
      setRegErr(describeApplicantAuthError(err instanceof Error ? err.message : ''));
    } finally {
      setRegBusy(false);
    }
  }

  return (
    <div className="rj-form rj-auth">
      <div className="rj-auth-tabs" role="tablist" aria-label="账号">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'login'}
          className="rj-auth-tab"
          onClick={() => setTab('login')}
        >
          登录
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'register'}
          className="rj-auth-tab"
          onClick={() => setTab('register')}
        >
          注册账号
        </button>
      </div>

      {tab === 'login' ? (
        <>
          <form onSubmit={onLogin}>
            {loginErr ? <div className="rj-error" role="alert">{loginErr}</div> : null}
            <div className="rj-field">
              <label htmlFor="rj-auth-login-email">QQ 邮箱</label>
              <input
                id="rj-auth-login-email"
                type="email"
                value={loginEmail}
                maxLength={254}
                onChange={e => setLoginEmail(e.target.value)}
                placeholder="例如：123456@qq.com"
                autoComplete="email"
              />
            </div>
            <div className="rj-field">
              <label htmlFor="rj-auth-login-pin">专属代码</label>
              <input
                id="rj-auth-login-pin"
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
                    <label htmlFor="rj-auth-reset-email">QQ 邮箱</label>
                    <input
                      id="rj-auth-reset-email"
                      type="email"
                      value={resetEmail}
                      maxLength={254}
                      onChange={e => setResetEmail(e.target.value)}
                      placeholder="例如：123456@qq.com"
                      autoComplete="email"
                    />
                  </div>
                  <div className="rj-field">
                    <label htmlFor="rj-auth-reset-code">邮箱验证码</label>
                    {!resetCodeSent ? (
                      <button type="button" className="rj-icon-btn" onClick={() => void onSendResetCode()} disabled={resetBusy || resetResendIn > 0}>
                        {resetBusy ? '发送中…' : '获取验证码'}
                      </button>
                    ) : (
                      <>
                        <CodeInput value={resetCode} onChange={setResetCode} length={6} />
                        <p className="rj-field-hint">验证码已发送到 {resetEmail.trim()}，10 分钟内有效，最多可尝试 5 次。</p>
                        <button type="button" className="tg-code-resend" disabled={resetBusy || resetResendIn > 0} onClick={() => void onSendResetCode()}>
                          {resetResendIn > 0 ? `重新发送验证码（${resetResendIn}s）` : '重新发送验证码'}
                        </button>
                      </>
                    )}
                  </div>
                  <div className="rj-field">
                    <label htmlFor="rj-auth-reset-pin">新的专属代码</label>
                    <input
                      id="rj-auth-reset-pin"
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
        </>
      ) : (
        <form onSubmit={onRegister}>
          {regErr ? <div className="rj-error" role="alert">{regErr}</div> : null}
          <div className="rj-field">
            <label htmlFor="rj-auth-reg-email">QQ 邮箱</label>
            <input
              id="rj-auth-reg-email"
              type="email"
              value={regEmail}
              maxLength={254}
              onChange={e => onRegEmailChange(e.target.value)}
              placeholder="例如：123456@qq.com"
              autoComplete="email"
            />
          </div>
          <div className="rj-field">
            <label htmlFor="rj-auth-reg-code">邮箱验证码</label>
            {!regCodeSent ? (
              <button type="button" className="rj-icon-btn" onClick={() => void onSendRegisterCode()} disabled={regBusy || regResendIn > 0}>
                {regBusy ? '发送中…' : '获取验证码'}
              </button>
            ) : (
              <>
                <CodeInput value={regCode} onChange={setRegCode} length={6} />
                <p className="rj-field-hint">验证码已发送到 {regEmail.trim()}，10 分钟内有效，最多可尝试 5 次。</p>
                <button type="button" className="tg-code-resend" disabled={regBusy || regResendIn > 0} onClick={() => void onSendRegisterCode()}>
                  {regResendIn > 0 ? `重新发送验证码（${regResendIn}s）` : '重新发送验证码'}
                </button>
              </>
            )}
          </div>
          <div className="rj-field">
            <label htmlFor="rj-auth-reg-pin">专属代码</label>
            <input
              id="rj-auth-reg-pin"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={regPin}
              maxLength={12}
              onChange={e => setRegPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 12))}
              placeholder="6 到 12 位纯数字"
            />
            <p className="rj-field-hint">别用 123456、生日这类好猜的。注册完这个邮箱就验证过了，直接去应聘不用再收码。</p>
          </div>
          <button className="rj-submit" type="submit" disabled={regBusy}>
            {regBusy ? '正在注册…' : '注册并登录'}
          </button>
        </form>
      )}
    </div>
  );
}
