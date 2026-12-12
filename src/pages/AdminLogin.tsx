import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import PasswordField from '../components/PasswordField';
import PinBoxes from '../components/PinBoxes';
import { alog } from './admin/shared';

type Step = 'credentials' | 'pin_setup' | 'pin_verify' | 'recover' | 'success';

function isValidPin(value: string) {
  return /^\d{6}$/.test(value);
}

function isWeakPin(value: string) {
  return /^(\d)\1{5}$/.test(value)
    || ['012345', '123456', '234567', '345678', '456789',
      '987654', '876543', '765432', '654321', '543210'].includes(value);
}

const LAST_IDENT_KEY = 'qz_admin_last_ident';
export const SEPARATE_PW_HINT_KEY = 'qz_admin_separate_pw_hint';

function initialIdent() {
  try {
    return localStorage.getItem(LAST_IDENT_KEY) || 'qianzhi';
  } catch {
    return 'qianzhi';
  }
}

async function invokeErrorBody(error: unknown): Promise<{ code?: string }> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = await context.clone().json() as { code?: unknown };
      return { code: typeof body.code === 'string' ? body.code : undefined };
    } catch {
      return {};
    }
  }
  return {};
}

export default function AdminLogin({
  showBack = true,
  onAuthenticated,
}: {
  showBack?: boolean;
  onAuthenticated?: () => void;
}) {
  const [ident, setIdent] = useState(initialIdent);
  const [pw, setPw] = useState('');
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [step, setStep] = useState<Step>('credentials');
  // 忘记后台密码恢复表单
  const [recoverMainPw, setRecoverMainPw] = useState('');
  const [recoverPin, setRecoverPin] = useState('');
  const [recoverTotp, setRecoverTotp] = useState('');
  const [recoverNewPw, setRecoverNewPw] = useState('');
  const [recoverNewPw2, setRecoverNewPw2] = useState('');
  // 六格输满自动提交与回车/按钮提交可能同一次触发，用 ref 挡住重复验证。
  const pinVerifyRef = useRef(false);

  async function recordFailure(failureClass: 'invalid_credentials' | 'rate_limited' | 'network' | 'other') {
    const { error: monitorError } = await supabase.rpc('record_auth_login_failure' as any, {
      p_method: 'admin',
      p_failure_class: failureClass,
    } as any);
    if (monitorError) console.warn('管理员登录失败统计暂不可用：', monitorError.message);
  }

  async function finishAdminLogin() {
    const { data: role, error: roleError } = await supabase.rpc('my_role');
    if (roleError) throw roleError;
    if (role !== 'admin' && role !== 'super_admin') {
      throw new Error('admin_secondary_password_gate_failed');
    }

    await alog('admin_login_success', { method: 'password_and_secondary_pin' });
    setPin('');
    setPinConfirm('');
    setSuccess(true);
    setErr('');
    setStep('success');
    onAuthenticated?.();
  }

  async function beginSecondaryPasswordFlow() {
    const { data: isAdmin, error: identityError } = await supabase.rpc('admin_login_is_admin' as any);
    if (identityError) throw identityError;
    if (isAdmin !== true) {
      await recordFailure('other');
      await supabase.auth.signOut({ scope: 'local' });
      throw new Error('admin_identity_required');
    }

    const { data: configured, error: statusError } = await supabase.rpc(
      'admin_secondary_password_status' as any
    );
    if (statusError) throw statusError;

    setPin('');
    setPinConfirm('');
    setStep(configured === true ? 'pin_verify' : 'pin_setup');
  }

  // pinValue 显式传值：六格输满自动提交时 state 尚未更新，直接用回调带回的完整值，避免读到旧的 5 位。
  async function verifyPin(pinValue: string = pin) {
    if (pinVerifyRef.current) return;
    if (!isValidPin(pinValue)) {
      setErr('请输入 6 位数字二级密码。');
      return;
    }

    pinVerifyRef.current = true;
    setBusy(true);
    setErr('');
    try {
      const { data: verified, error: verifyError } = await supabase.rpc(
        'admin_verify_secondary_password' as any,
        { p_pin: pinValue } as any
      );
      if (verifyError) throw verifyError;
      if (verified !== true) throw new Error('secondary_pin_invalid_or_locked');
      await finishAdminLogin();
    } catch (error) {
      console.error('管理员二级密码验证失败', error);
      setPin('');
      setErr('二级密码错误，或验证次数过多已暂时锁定。请检查后重试。');
    } finally {
      pinVerifyRef.current = false;
      setBusy(false);
    }
  }

  async function setupPin() {
    if (!isValidPin(pin) || !isValidPin(pinConfirm)) {
      setErr('请设置并确认 6 位数字二级密码。');
      return;
    }
    if (pin !== pinConfirm) {
      setErr('两次输入的二级密码不一致。');
      return;
    }
    if (isWeakPin(pin)) {
      setErr('请勿使用连续数字或 6 位相同数字。');
      return;
    }

    setBusy(true);
    setErr('');
    try {
      const { data: created, error: setError } = await supabase.rpc(
        'admin_set_secondary_password' as any,
        { p_pin: pin } as any
      );
      if (setError) throw setError;

      if (created !== true) {
        const { data: configured } = await supabase.rpc('admin_secondary_password_status' as any);
        if (configured === true) {
          setStep('pin_verify');
          setPin('');
          setPinConfirm('');
          setErr('此账号的二级密码已设置，请输入现有二级密码。');
          return;
        }
        throw new Error('secondary_pin_setup_failed');
      }

      const { data: verified, error: verifyError } = await supabase.rpc(
        'admin_verify_secondary_password' as any,
        { p_pin: pin } as any
      );
      if (verifyError || verified !== true) {
        throw verifyError ?? new Error('secondary_pin_verify_failed');
      }
      await finishAdminLogin();
    } catch (error) {
      console.error('管理员二级密码初始化失败', error);
      setPin('');
      setPinConfirm('');
      setErr('二级密码设置失败。请换一个 6 位数字组合后重试。');
    } finally {
      setBusy(false);
    }
  }

  async function doLogin() {
    const id = ident.trim();
    if (!id) {
      setErr('请输入管理员账号');
      return;
    }
    if (!pw) {
      setErr('请输入后台密码');
      return;
    }

    setErr('');
    setNotice('');
    setBusy(true);
    let signedIn = false;

    try {
      // 所有后台登录统一走 admin-account 函数：服务器解析账号、
      // 校验后台独立密码（未设置时校验主站密码）并确认管理员身份，
      // 失败一律返回 invalid_login，不暴露账号是否存在。
      const { data, error: invokeError } = await supabase.functions.invoke('admin-account', {
        body: { action: 'admin_login', ident: id, password: pw },
      });
      if (invokeError) {
        const body = await invokeErrorBody(invokeError);
        if (body.code === 'rate_limited') throw new Error('rate_limited');
        if (body.code === 'invalid_login') throw new Error('invalid_login');
        throw new Error('network');
      }
      const result = data as {
        ok?: boolean;
        access_token?: string;
        refresh_token?: string;
        separate_password_set?: boolean;
      } | null;
      if (!result?.ok || !result.access_token || !result.refresh_token) {
        throw new Error('invalid_login');
      }
      const { error: sessionError } = await supabase.auth.setSession({
        access_token: result.access_token,
        refresh_token: result.refresh_token,
      });
      if (sessionError) throw sessionError;
      signedIn = true;
      setPw('');
      try {
        if (result.separate_password_set === true) {
          sessionStorage.removeItem(SEPARATE_PW_HINT_KEY);
        } else {
          sessionStorage.setItem(SEPARATE_PW_HINT_KEY, '1');
        }
      } catch { /* 忽略存储失败 */ }

      try {
        await beginSecondaryPasswordFlow();
        try { localStorage.setItem(LAST_IDENT_KEY, id); } catch { /* 忽略存储失败 */ }
      } catch (error) {
        await supabase.auth.signOut({ scope: 'local' });
        signedIn = false;
        throw error;
      }
    } catch (error) {
      if (signedIn) await supabase.auth.signOut({ scope: 'local' });
      const message = String((error as { message?: unknown })?.message ?? error).toLowerCase();
      const failureClass = /429|rate.?limit|too many/.test(message)
        ? 'rate_limited'
        : /network|fetch|timeout|failed to fetch/.test(message)
          ? 'network'
          : 'invalid_credentials';
      if (!/admin_identity_required/.test(message)) await recordFailure(failureClass);
      setErr(message.includes('admin_identity_required')
        ? '账号或密码错误，或该账号没有管理权限'
        : failureClass === 'rate_limited'
          ? '试得太频繁了，稍后再试'
          : '账号或密码错误，或暂时无法登录，请检查后重试');
      setStep('credentials');
    } finally {
      setBusy(false);
    }
  }

  function openRecover() {
    setErr('');
    setNotice('');
    setRecoverMainPw('');
    setRecoverPin('');
    setRecoverTotp('');
    setRecoverNewPw('');
    setRecoverNewPw2('');
    setStep('recover');
  }

  async function doRecover() {
    const id = ident.trim();
    if (!id) {
      setErr('请输入管理员账号');
      return;
    }
    if (!recoverMainPw) {
      setErr('请输入主站密码');
      return;
    }
    if (!isValidPin(recoverPin)) {
      setErr('请输入 6 位数字二级密码。');
      return;
    }
    if (recoverNewPw.length < 8) {
      setErr('新后台密码至少 8 位。');
      return;
    }
    if (recoverNewPw !== recoverNewPw2) {
      setErr('两次输入的新后台密码不一致。');
      return;
    }
    if (recoverNewPw === recoverMainPw) {
      setErr('后台密码不能与主站密码相同，请换一个。');
      return;
    }

    setBusy(true);
    setErr('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('admin-account', {
        body: {
          action: 'recover_admin_password',
          ident: id,
          main_password: recoverMainPw,
          current_pin: recoverPin,
          totp_code: recoverTotp.trim(),
          new_password: recoverNewPw,
        },
      });
      if (invokeError) {
        const body = await invokeErrorBody(invokeError);
        if (body.code === 'server_unavailable') {
          setErr('恢复服务暂不可用，请稍后重试。');
        } else {
          setErr('恢复失败，请检查账号、主站密码、二级密码和动态码后重试。');
        }
        setRecoverPin('');
        setRecoverTotp('');
        return;
      }
      const result = data as { ok?: boolean } | null;
      if (!result?.ok) {
        setErr('恢复失败，请检查账号、主站密码、二级密码和动态码后重试。');
        setRecoverPin('');
        setRecoverTotp('');
        return;
      }
      setRecoverMainPw('');
      setRecoverPin('');
      setRecoverTotp('');
      setRecoverNewPw('');
      setRecoverNewPw2('');
      setPw('');
      setNotice('后台密码已重置。所有设备已退出登录，请用新后台密码登录。');
      setStep('credentials');
    } catch {
      setRecoverPin('');
      setRecoverTotp('');
      setErr('恢复失败，请检查账号、主站密码、二级密码和动态码后重试。');
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    if (step === 'credentials') void doLogin();
    else if (step === 'pin_setup') void setupPin();
    else if (step === 'pin_verify') void verifyPin();
    else if (step === 'recover') void doRecover();
  }

  return (
    <div className="admin-login-page" style={{ minHeight: '72vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="login-card" style={{ background: '#ffffff', color: '#202a35', border: '1px solid #e5e8ec', maxWidth: 380, width: '100%' }}>
        <h1 style={{ fontSize: 20 }}>管理后台</h1>
        <p className="sub">
          {step === 'credentials' ? '管理员登录'
            : step === 'pin_setup' ? '设置二级密码'
              : step === 'pin_verify' ? '二级密码验证'
                : step === 'recover' ? '恢复后台密码' : '验证成功'}
        </p>

        {step === 'credentials' && <>
          <label htmlFor="admin-ident">管理员账号</label>
          <input id="admin-ident" value={ident} onChange={(event) => setIdent(event.target.value)}
            placeholder="管理员账号（用户名或 QQ 邮箱）" autoComplete="username"
            onKeyDown={(event) => event.key === 'Enter' && submit()} disabled={busy} />
          <label htmlFor="admin-password">后台密码</label>
          <PasswordField value={pw} onChange={setPw} placeholder="后台密码" autoComplete="current-password"
            onKeyDown={(event) => event.key === 'Enter' && submit()} />
          <p className="priv-note">未设置独立后台密码时，这里填主站密码；设置后填后台密码，主站密码将不能登录后台。</p>
        </>}

        {step === 'pin_setup' && <div style={{ display: 'grid', gap: 12 }}>
          <p className="priv-note">首次登录需要为当前管理员账号设置个人专属的 6 位数字二级密码。以后每次进入后台都需要验证。</p>
          <label htmlFor="admin-pin">设置 6 位二级密码</label>
          <PinBoxes id="admin-pin" value={pin} onChange={setPin}
            autoComplete="new-password" disabled={busy} onEnterKey={submit} />
          <label htmlFor="admin-pin-confirm">再次输入二级密码</label>
          <PinBoxes id="admin-pin-confirm" value={pinConfirm} onChange={setPinConfirm}
            autoComplete="new-password" disabled={busy} onEnterKey={submit} />
          <p className="priv-note">请勿使用生日、连续数字或 6 位相同数字。二级密码按账号分别保存，不会在前端或数据库明文存储。</p>
        </div>}

        {step === 'pin_verify' && <div style={{ display: 'grid', gap: 12 }}>
          <p className="priv-note">请输入当前管理员账号的 6 位数字二级密码。</p>
          <label htmlFor="admin-pin">二级密码</label>
          <PinBoxes id="admin-pin" value={pin} onChange={setPin}
            autoComplete="one-time-code" disabled={busy}
            onComplete={(completePin) => { void verifyPin(completePin); }}
            onEnterKey={submit} />
        </div>}

        {step === 'recover' && <div style={{ display: 'grid', gap: 12 }}>
          <p className="priv-note">忘记后台密码时，用主站密码加二级密码重置一个新后台密码。主站密码不变；重置后所有设备会退出登录。</p>
          <label htmlFor="admin-recover-ident">管理员账号</label>
          <input id="admin-recover-ident" value={ident} onChange={(event) => setIdent(event.target.value)}
            placeholder="管理员账号（用户名或 QQ 邮箱）" autoComplete="username" disabled={busy} />
          <label htmlFor="admin-recover-main-pw">主站密码</label>
          <PasswordField value={recoverMainPw} onChange={setRecoverMainPw} placeholder="主站密码" autoComplete="current-password"
            disabled={busy} ariaLabel="主站密码" />
          <label htmlFor="admin-recover-pin">二级密码</label>
          <PinBoxes id="admin-recover-pin" value={recoverPin} onChange={setRecoverPin}
            autoComplete="current-password" disabled={busy} />
          <label htmlFor="admin-recover-totp">身份验证器动态码（绑了验证器才填）</label>
          <PinBoxes id="admin-recover-totp" value={recoverTotp} onChange={setRecoverTotp}
            autoComplete="one-time-code" disabled={busy} label="身份验证器动态码" />
          <label htmlFor="admin-recover-new-pw">新后台密码</label>
          <PasswordField value={recoverNewPw} onChange={setRecoverNewPw} placeholder="新后台密码（至少 8 位，不能与主站密码相同）" autoComplete="new-password"
            disabled={busy} ariaLabel="新后台密码" strength />
          <label htmlFor="admin-recover-confirm-pw">确认新后台密码</label>
          <PasswordField value={recoverNewPw2} onChange={setRecoverNewPw2} placeholder="再输入一次新后台密码" autoComplete="new-password"
            disabled={busy} ariaLabel="确认新后台密码" onKeyDown={(event) => event.key === 'Enter' && submit()} />
        </div>}

        {success && <p className="priv-note" role="status">验证成功，正在进入后台…</p>}
        {notice && <p className="priv-note" role="status">{notice}</p>}
        {err && <p className="err" role="alert">{err}</p>}
        {step !== 'success' && <button className="pri" disabled={busy} onClick={submit}>
          {busy ? '验证中…' : step === 'credentials' ? '验证账号密码并继续'
            : step === 'pin_setup' ? '设置二级密码并进入后台'
              : step === 'recover' ? '重置后台密码' : '验证二级密码并进入后台'}
        </button>}
        {step === 'credentials' && <p className="login-switch">
          <button type="button" className="mini ghost" disabled={busy} onClick={openRecover}>忘记后台密码</button>
        </p>}
        {step === 'recover' && <p className="login-switch">
          <button type="button" className="mini ghost" disabled={busy} onClick={() => { setErr(''); setStep('credentials'); }}>返回登录</button>
        </p>}
        {showBack && step === 'credentials' && <p className="login-switch"><Link to="/home">← 返回站点</Link></p>}
      </div>
    </div>
  );
}
