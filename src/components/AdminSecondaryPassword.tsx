import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import PinBoxes from './PinBoxes';
import PasswordField from './PasswordField';
import { confirmDialog } from '../lib/dialog';
import { adminErrorMessage } from '../lib/errorMessage';
import { alog } from '../pages/admin/shared';

// 账户安全（2026-12-06）：登录账号名、主站登录密码、后台独立密码
// 与二级密码都在这里改。主站密码修改走双重验证：当前密码 +
// 身份验证器动态码，由 admin-account Edge Function 在服务器端校验
// 后才真正改密码。后台独立密码与主站密码分开：设置后后台只认
// 后台密码；未设置时后台暂时用主站密码登录。身份验证器只用于
// 改密码；管理员登录仍是密码 + 二级密码。

interface OwnAccount {
  username: string;
  display_name: string | null;
  role: string;
  email: string;
}

interface TotpFactorInfo {
  id: string;
  friendlyName: string;
  createdAt: string;
}

const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 700 };
const errStyle: React.CSSProperties = { color: '#cf1322', fontSize: 13, margin: 0 };
const okStyle: React.CSSProperties = { color: '#166534', fontSize: 13, margin: 0 };

function roleLabel(role: string) {
  return role === 'super_admin' ? '超级管理员' : role === 'admin' ? '管理员' : role;
}

// TOTP 30 秒倒计时（借 brutalharsh/TwoFactorAuth-Web 的绑定流程思路：二维码、
// 手动密钥、30 秒倒计时、首次验证码校验）。只展示当前码剩余有效时间，不做校验。
function TotpCountdown() {
  const [secondsLeft, setSecondsLeft] = useState(() => 30 - (Math.floor(Date.now() / 1000) % 30));
  useEffect(() => {
    const timer = window.setInterval(() => setSecondsLeft(30 - (Math.floor(Date.now() / 1000) % 30)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div style={{ display: 'grid', gap: 5 }}>
      <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, lineHeight: 1.6 }}>当前动态码剩余 {secondsLeft} 秒（每 30 秒更换一次）</span>
      <div style={{ height: 6, borderRadius: 999, background: 'rgba(0,0,0,.08)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: (secondsLeft / 30 * 100) + '%', background: secondsLeft <= 5 ? '#ff4d4f' : '#1677ff', borderRadius: 999 }} />
      </div>
    </div>
  );
}

async function invokeErrorBody(error: unknown): Promise<{ code?: string; error?: string }> {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = await context.clone().json() as { code?: unknown; error?: unknown };
      return {
        code: typeof body.code === 'string' ? body.code : undefined,
        error: typeof body.error === 'string' ? body.error : undefined,
      };
    } catch {
      return {};
    }
  }
  return {};
}

export default function AdminSecondaryPassword() {
  // 二级密码（原有区块，状态名保持不变）
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // 登录账号
  const [account, setAccount] = useState<OwnAccount | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [usernamePin, setUsernamePin] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [accountNotice, setAccountNotice] = useState('');

  // 身份验证器与登录密码
  const [totpFactor, setTotpFactor] = useState<TotpFactorInfo | null>(null);
  const [factorsLoading, setFactorsLoading] = useState(false);
  const [enrollStep, setEnrollStep] = useState<'idle' | 'pin' | 'scan'>('idle');
  const [enrollPin, setEnrollPin] = useState('');
  const [enrollFactorId, setEnrollFactorId] = useState('');
  const [enrollQr, setEnrollQr] = useState('');
  const [enrollSecret, setEnrollSecret] = useState('');
  const [enrollCode, setEnrollCode] = useState('');
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [pwTotp, setPwTotp] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [unenrollPin, setUnenrollPin] = useState('');
  const [unenrollCode, setUnenrollCode] = useState('');
  const [unenrollBusy, setUnenrollBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwNotice, setPwNotice] = useState('');

  // 后台独立密码
  const [separateSet, setSeparateSet] = useState<boolean | null>(null);
  const [separateLoading, setSeparateLoading] = useState(false);
  const [sepCur, setSepCur] = useState('');
  const [sepPin, setSepPin] = useState('');
  const [sepTotp, setSepTotp] = useState('');
  const [sepNew, setSepNew] = useState('');
  const [sepNew2, setSepNew2] = useState('');
  const [sepBusy, setSepBusy] = useState(false);
  const [sepError, setSepError] = useState('');
  const [sepNotice, setSepNotice] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: statusError } = await supabase.rpc(
        'admin_secondary_password_status' as any
      );
      if (statusError) throw statusError;
      setConfigured(data === true);
    } catch {
      setConfigured(null);
      setError('暂时无法读取二级密码状态，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAccount = useCallback(async () => {
    setAccountLoading(true);
    try {
      const { data, error: accountError } = await supabase.rpc('admin_own_account' as any);
      if (accountError) throw accountError;
      const rows = (data ?? []) as OwnAccount[];
      setAccount(rows[0] ?? null);
      if (!rows[0]) setAccountError('暂时无法读取账号信息，请刷新后重试。');
    } catch {
      setAccount(null);
      setAccountError('暂时无法读取账号信息，请刷新后重试。');
    } finally {
      setAccountLoading(false);
    }
  }, []);

  const loadFactors = useCallback(async () => {
    setFactorsLoading(true);
    try {
      const { data, error: factorsError } = await supabase.auth.mfa.listFactors();
      if (factorsError) throw factorsError;
      const verified = (data?.totp ?? []).find((factor) => factor.status === 'verified');
      setTotpFactor(verified ? {
        id: verified.id,
        friendlyName: verified.friendly_name || '身份验证器',
        createdAt: verified.created_at,
      } : null);
    } catch {
      setTotpFactor(null);
    } finally {
      setFactorsLoading(false);
    }
  }, []);

  const loadSeparate = useCallback(async () => {
    setSeparateLoading(true);
    try {
      const { data, error: separateError } = await supabase.rpc(
        'admin_login_password_status' as any
      );
      if (separateError) throw separateError;
      setSeparateSet(data === true);
    } catch {
      setSeparateSet(null);
    } finally {
      setSeparateLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    void loadAccount();
    void loadFactors();
    void loadSeparate();
  }, [loadStatus, loadAccount, loadFactors, loadSeparate]);

  async function verifyPinFresh(pin: string): Promise<boolean> {
    const { data, error: verifyError } = await supabase.rpc(
      'admin_verify_secondary_password' as any,
      { p_pin: pin } as any
    );
    return !verifyError && data === true;
  }

  async function changeUsername() {
    const name = newUsername.trim();
    if (name.length < 2 || name.length > 20 || /\s/.test(name) || name.includes('@')) {
      setAccountError('账号名需 2-20 个字符，不能有空格或 @。');
      return;
    }
    if (account && name.toLowerCase() === account.username.toLowerCase()) {
      setAccountError('新账号名与当前相同。');
      return;
    }
    if (!/^\d{6}$/.test(usernamePin)) {
      setAccountError('请输入 6 位二级密码确认本次修改。');
      return;
    }
    const confirmed = await confirmDialog(
      `把登录账号名改成「${name}」？改后用新账号名登录，旧账号名立即失效；QQ 邮箱登录不受影响。改后会发一封提醒邮件到你的 QQ 邮箱。`,
      { confirmText: '确认修改' }
    );
    if (!confirmed) return;

    setAccountBusy(true);
    setAccountError('');
    setAccountNotice('');
    try {
      // 走 admin-account 服务器函数：改名后由服务器发提醒邮件到账号邮箱，
      // 并写审计日志；二级密码复验与重名校验仍在数据库函数里完成。
      const { data, error: invokeError } = await supabase.functions.invoke('admin-account', {
        body: { action: 'change_username', new_username: name, current_pin: usernamePin },
      });
      if (invokeError) {
        const body = await invokeErrorBody(invokeError);
        setUsernamePin('');
        setAccountError(
          body.code === 'username_taken' ? '这个账号名已被占用，换一个试试。'
            : body.code === 'pin_failed' ? '二级密码不正确，或验证次数过多已暂时锁定。'
              : body.code === 'invalid_username' ? '账号名需 2-20 个字符，不能有空格或 @。'
                : body.code === 'same_username' ? '新账号名与当前相同。'
                  : body.code === 'not_admin' || body.code === 'unauthorized' ? '当前会话没有管理员权限，请重新登录后台。'
                    : body.error || '修改失败，请稍后重试。'
        );
        return;
      }
      const result = data as { ok?: boolean; username?: string; email_sent?: boolean } | null;
      if (!result?.ok) throw new Error('修改失败，请稍后重试。');
      try { localStorage.setItem('qz_admin_last_ident', name); } catch { /* 忽略存储失败 */ }
      setNewUsername('');
      setUsernamePin('');
      setAccountNotice(
        `登录账号名已改成「${name}」，下次登录请用新账号名。`
        + (result.email_sent ? '提醒邮件已发送到你的 QQ 邮箱。' : '提醒邮件没发出去，修改本身已生效。')
      );
      await loadAccount();
    } catch {
      setUsernamePin('');
      setAccountError('修改失败，请稍后重试。');
    } finally {
      setAccountBusy(false);
    }
  }

  async function startEnroll() {
    if (!/^\d{6}$/.test(enrollPin)) {
      setPwError('请输入 6 位二级密码确认绑定。');
      return;
    }
    setEnrollBusy(true);
    setPwError('');
    setPwNotice('');
    try {
      if (!(await verifyPinFresh(enrollPin))) {
        setEnrollPin('');
        setPwError('二级密码不正确，或验证次数过多已暂时锁定。');
        return;
      }
      // 清理上次未完成的绑定，避免残留未验证的验证器。
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const factor of existing?.totp ?? []) {
        if (factor.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => undefined);
        }
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'Class Memory',
        friendlyName: '管理员身份验证器',
      });
      if (enrollError || !data?.id) throw enrollError ?? new Error('enroll_failed');
      setEnrollFactorId(data.id);
      setEnrollQr(data.totp.qr_code);
      setEnrollSecret(data.totp.secret);
      setEnrollCode('');
      setEnrollPin('');
      setEnrollStep('scan');
    } catch (enrollFailure) {
      setPwError(`绑定启动失败：${adminErrorMessage(enrollFailure, '请稍后重试。')}`);
    } finally {
      setEnrollBusy(false);
    }
  }

  async function confirmEnroll() {
    if (!/^\d{6}$/.test(enrollCode)) {
      setPwError('请输入身份验证器上的 6 位动态码。');
      return;
    }
    setEnrollBusy(true);
    setPwError('');
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: enrollFactorId,
      });
      if (challengeError || !challenge?.id) throw challengeError ?? new Error('challenge_failed');
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: enrollFactorId,
        challengeId: challenge.id,
        code: enrollCode,
      });
      if (verifyError) throw verifyError;
      void alog('admin_totp_enrolled', { method: 'totp' });
      setEnrollStep('idle');
      setEnrollFactorId('');
      setEnrollQr('');
      setEnrollSecret('');
      setEnrollCode('');
      setPwNotice('身份验证器已绑定。以后改主站密码和后台密码时需要输入动态码；登录后台仍用密码加二级密码。');
      await loadFactors();
    } catch {
      setEnrollCode('');
      setPwError('动态码不正确或已过期，请用最新动态码重试。');
    } finally {
      setEnrollBusy(false);
    }
  }

  async function cancelEnroll() {
    if (enrollFactorId) {
      await supabase.auth.mfa.unenroll({ factorId: enrollFactorId }).catch(() => undefined);
    }
    setEnrollStep('idle');
    setEnrollFactorId('');
    setEnrollQr('');
    setEnrollSecret('');
    setEnrollCode('');
    setEnrollPin('');
    setPwError('');
  }

  async function changeLoginPassword() {
    if (!curPw) {
      setPwError('请输入当前主站密码。');
      return;
    }
    if (newPw.length < 8) {
      setPwError('新密码至少 8 位。');
      return;
    }
    if (newPw !== newPw2) {
      setPwError('两次输入的新密码不一致。');
      return;
    }
    if (newPw === curPw) {
      setPwError('新密码不能与当前密码相同。');
      return;
    }
    if (!/^\d{6}$/.test(pwTotp)) {
      setPwError('请输入身份验证器上的 6 位动态码。');
      return;
    }
    const confirmed = await confirmDialog(
      '修改主站密码后，其他设备会退出登录，本机保持登录，并会发一封提醒邮件到你的 QQ 邮箱。后台独立密码不受影响。确定修改吗？',
      { confirmText: '确认修改' }
    );
    if (!confirmed) return;

    setPwBusy(true);
    setPwError('');
    setPwNotice('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('admin-account', {
        body: {
          action: 'change_password',
          current_password: curPw,
          totp_code: pwTotp,
          new_password: newPw,
        },
      });
      if (invokeError) {
        const body = await invokeErrorBody(invokeError);
        throw new Error(body.error || '修改失败，请稍后重试。');
      }
      const result = data as { ok?: boolean; sessions_revoked?: boolean; email_sent?: boolean; error?: string } | null;
      if (!result?.ok) throw new Error(result?.error || '修改失败，请稍后重试。');
      setCurPw('');
      setNewPw('');
      setNewPw2('');
      setPwTotp('');
      setPwNotice((result.sessions_revoked === false
        ? '主站密码已修改。其他设备退出未完成，请到安全中心手动退出其他设备。'
        : '主站密码已修改。其他设备已退出登录，本机保持登录；下次登录主站请用新密码。')
        + (result.email_sent ? '提醒邮件已发送到你的 QQ 邮箱。' : '提醒邮件没发出去，修改本身已生效。'));
    } catch (changeFailure) {
      setPwTotp('');
      setPwError(adminErrorMessage(changeFailure, '修改失败，请稍后重试。'));
    } finally {
      setPwBusy(false);
    }
  }

  async function setSeparatePassword() {
    if (!sepCur) {
      setSepError(separateSet ? '请输入当前后台密码。' : '请输入当前主站密码。');
      return;
    }
    if (!/^\d{6}$/.test(sepPin)) {
      setSepError('请输入 6 位二级密码确认本次修改。');
      return;
    }
    if (totpFactor && !/^\d{6}$/.test(sepTotp)) {
      setSepError('请输入身份验证器上的 6 位动态码。');
      return;
    }
    if (sepNew.length < 8) {
      setSepError('新后台密码至少 8 位。');
      return;
    }
    if (sepNew !== sepNew2) {
      setSepError('两次输入的新后台密码不一致。');
      return;
    }
    if (separateSet && sepNew === sepCur) {
      setSepError('新后台密码不能与当前后台密码相同。');
      return;
    }
    const confirmed = await confirmDialog(
      separateSet
        ? '修改后台独立密码后，其他设备会退出登录，本机保持登录，并会发一封提醒邮件到你的 QQ 邮箱。主站密码不变。确定修改吗？'
        : '设置后台独立密码后，登录后台将只认后台密码，主站密码不能再登录后台；其他设备会退出登录，本机保持登录，并会发一封提醒邮件到你的 QQ 邮箱。确定设置吗？',
      { confirmText: separateSet ? '确认修改' : '确认设置' }
    );
    if (!confirmed) return;

    setSepBusy(true);
    setSepError('');
    setSepNotice('');
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('admin-account', {
        body: {
          action: 'set_admin_password',
          current_password: sepCur,
          current_pin: sepPin,
          totp_code: sepTotp.trim(),
          new_password: sepNew,
        },
      });
      if (invokeError) {
        const body = await invokeErrorBody(invokeError);
        setSepPin('');
        setSepTotp('');
        setSepError(
          body.code === 'current_password_failed' ? (separateSet ? '当前后台密码不正确。' : '当前主站密码不正确。')
            : body.code === 'pin_failed' ? '二级密码不正确，或验证次数过多已暂时锁定。'
              : body.code === 'totp_failed' ? '动态码不正确或已过期，请用最新动态码重试。'
                : body.code === 'same_as_main_password' ? '后台密码不能与主站密码相同，请换一个。'
                  : body.code === 'same_password' ? '新后台密码不能与当前后台密码相同。'
                    : body.code === 'weak_password' ? '新后台密码至少 8 位，且不能太长。'
                      : body.code === 'rate_limited' ? '试得太频繁了，稍后再试。'
                        : body.code === 'not_admin' || body.code === 'unauthorized' ? '当前会话没有管理员权限，请重新登录后台。'
                          : body.error || '保存失败，请稍后重试。'
        );
        return;
      }
      const result = data as { ok?: boolean; sessions_revoked?: boolean; email_sent?: boolean; error?: string } | null;
      if (!result?.ok) throw new Error(result?.error || '保存失败，请稍后重试。');
      setSepCur('');
      setSepPin('');
      setSepTotp('');
      setSepNew('');
      setSepNew2('');
      try { sessionStorage.removeItem('qz_admin_separate_pw_hint'); } catch { /* 忽略存储失败 */ }
      setSepNotice((separateSet ? '后台独立密码已修改。' : '后台独立密码已设置，下次登录后台请用后台密码。')
        + (result.sessions_revoked === false
          ? '其他设备退出未完成，请到安全中心手动退出其他设备。'
          : '其他设备已退出登录，本机保持登录。')
        + (result.email_sent ? '提醒邮件已发送到你的 QQ 邮箱。' : '提醒邮件没发出去，修改本身已生效。'));
      await loadSeparate();
    } catch (setFailure) {
      setSepPin('');
      setSepTotp('');
      setSepError(adminErrorMessage(setFailure, '保存失败，请稍后重试。'));
    } finally {
      setSepBusy(false);
    }
  }

  async function unenrollTotp() {
    if (!totpFactor) return;
    if (!/^\d{6}$/.test(unenrollPin)) {
      setPwError('请输入 6 位二级密码确认解绑。');
      return;
    }
    if (!/^\d{6}$/.test(unenrollCode)) {
      setPwError('请输入身份验证器上的 6 位动态码。');
      return;
    }
    const confirmed = await confirmDialog(
      '解除绑定后，改主站密码将停用，直到重新绑定身份验证器；后台独立密码的设置与修改不再需要动态码。登录后台不受影响。确定解绑吗？',
      { danger: true, confirmText: '确认解绑' }
    );
    if (!confirmed) return;

    setUnenrollBusy(true);
    setPwError('');
    setPwNotice('');
    try {
      if (!(await verifyPinFresh(unenrollPin))) {
        setUnenrollPin('');
        setPwError('二级密码不正确，或验证次数过多已暂时锁定。');
        return;
      }
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: totpFactor.id,
      });
      if (challengeError || !challenge?.id) throw challengeError ?? new Error('challenge_failed');
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: totpFactor.id,
        challengeId: challenge.id,
        code: unenrollCode,
      });
      if (verifyError) throw verifyError;
      const { error: unenrollError } = await supabase.auth.mfa.unenroll({ factorId: totpFactor.id });
      if (unenrollError) throw unenrollError;
      void alog('admin_totp_unenrolled', { method: 'totp' });
      setUnenrollPin('');
      setUnenrollCode('');
      setPwNotice('身份验证器已解除绑定。需要改主站密码时，请重新绑定。');
      await loadFactors();
    } catch {
      setUnenrollCode('');
      setPwError('解绑失败：动态码不正确或已过期，请用最新动态码重试。');
    } finally {
      setUnenrollBusy(false);
    }
  }

  async function changePassword() {
    if (!/^\d{6}$/.test(currentPin)) {
      setError('请输入当前 6 位二级密码。');
      return;
    }
    if (!/^\d{6}$/.test(newPin) || !/^\d{6}$/.test(confirmPin)) {
      setError('新二级密码必须为 6 位数字。');
      return;
    }
    if (newPin !== confirmPin) {
      setError('两次输入的新二级密码不一致。');
      return;
    }
    if (/^(\d)\1{5}$/.test(newPin)
      || ['012345', '123456', '234567', '345678', '456789',
        '987654', '876543', '765432', '654321', '543210'].includes(newPin)) {
      setError('请勿使用连续数字或 6 位相同数字。');
      return;
    }

    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { data, error: changeError } = await supabase.rpc(
        'admin_change_secondary_password' as any,
        { p_current_pin: currentPin, p_new_pin: newPin } as any
      );
      if (changeError) throw changeError;
      if (data !== true) throw new Error('secondary_pin_change_failed');

      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setNotice('二级密码已更新。本设备保持后台授权，其他登录设备的后台授权已撤销。');
      void alog('admin_secondary_password_changed', { method: 'current_pin' });
      await loadStatus();
    } catch {
      setCurrentPin('');
      setError('修改失败：当前二级密码错误、验证已锁定，或新密码格式无效。');
    } finally {
      setBusy(false);
    }
  }

  const qrSrc = enrollQr
    ? (enrollQr.startsWith('data:') ? enrollQr : `data:image/svg+xml;utf8,${encodeURIComponent(enrollQr)}`)
    : '';

  return <div style={{ display: 'grid', gap: 12 }}>
    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">安全总览</h3>
      <div style={{ display: 'grid', gap: 8 }}>
        {[
          ['二级密码', configured === true ? '已设置' : configured === false ? '未设置' : '读取中…', configured === true],
          ['身份验证器（TOTP）', totpFactor ? '已绑定' : '未绑定', Boolean(totpFactor)],
          ['后台独立密码', separateSet === true ? '已设置' : separateSet === false ? '未设置' : '读取中…', separateSet === true],
          ['改主站密码双重验证', totpFactor ? '已启用（当前密码 + 动态码）' : '未启用（先绑定身份验证器）', Boolean(totpFactor)],
        ].map(([label, value, ok]) => (
          <div key={String(label)} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', padding: '7px 0', borderBottom: '1px solid rgba(0,0,0,.08)' }}>
            <span style={{ fontSize: 13.5 }}>{label}</span>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: ok ? '#166534' : '#b45309', textAlign: 'right' }}>{value}</span>
          </div>
        ))}
      </div>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>TOTP 密钥由服务端加密存储；绑定与解绑须先验当前二级密码或动态码，改密码须当前密码加动态码双重验证，改后吊销其他设备会话。</p>
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">登录账号</h3>
      {accountLoading && <p className="admin-pro-panel-sub">正在读取账号信息…</p>}
      {account && <div style={{ display: 'grid', gap: 4, marginBottom: 12 }}>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>当前登录账号名</p>
        <p style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{account.username}</p>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
          {account.display_name ? `${account.display_name} · ` : ''}{roleLabel(account.role)} · 登录邮箱 {account.email}
        </p>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>邮箱用于找回密码和接收通知，不在这里修改。用账号名或邮箱都能登录。</p>
      </div>}
      <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
        <label htmlFor="admin-new-username" style={labelStyle}>新账号名</label>
        <input id="admin-new-username" value={newUsername} onChange={(event) => setNewUsername(event.target.value)}
          placeholder="2-20 个字符，不能有空格或 @" autoComplete="off" disabled={accountBusy || accountLoading} />
        <label htmlFor="admin-username-pin" style={labelStyle}>二级密码（确认本次修改）</label>
        <PinBoxes id="admin-username-pin" value={usernamePin} onChange={setUsernamePin}
          autoComplete="current-password" disabled={accountBusy || accountLoading} />
        <button type="button" className="mini" disabled={accountBusy || accountLoading} onClick={() => void changeUsername()}>
          {accountBusy ? '正在修改…' : '修改账号名'}
        </button>
      </div>
      {accountError && <p role="alert" style={errStyle}>{accountError}</p>}
      {accountNotice && <p role="status" style={okStyle}>{accountNotice}</p>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">主站登录密码</h3>
      <p className="admin-pro-panel-sub">
        这里改的是主站登录密码，需要双重验证：当前密码加身份验证器动态码，两样都在服务器校验通过才会修改。
        未设置独立后台密码时，后台也用这个密码登录；设置后后台只认后台密码。身份验证器只用于改密码。
      </p>
      {factorsLoading && <p className="admin-pro-panel-sub">正在读取身份验证器状态…</p>}
      {!factorsLoading && !totpFactor && enrollStep === 'idle' && <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>尚未绑定身份验证器。绑定后才能修改主站密码；绑定时请用验证器 App（如 2FAS）扫码。</p>
        <button type="button" className="mini" disabled={enrollBusy} onClick={() => { setPwError(''); setEnrollStep('pin'); }}>
          绑定身份验证器
        </button>
      </div>}
      {!factorsLoading && !totpFactor && enrollStep === 'pin' && <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
        <label htmlFor="admin-enroll-pin" style={labelStyle}>二级密码（确认绑定）</label>
        <PinBoxes id="admin-enroll-pin" value={enrollPin} onChange={setEnrollPin}
          autoComplete="current-password" disabled={enrollBusy} />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="mini" disabled={enrollBusy} onClick={() => void startEnroll()}>
            {enrollBusy ? '正在生成二维码…' : '下一步：生成绑定二维码'}
          </button>
          <button type="button" className="mini" disabled={enrollBusy} onClick={() => void cancelEnroll()}>取消</button>
        </div>
      </div>}
      {!factorsLoading && !totpFactor && enrollStep === 'scan' && <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>用验证器 App 扫下面的二维码，然后输入 App 里的 6 位动态码完成绑定。二维码和密钥只显示这一次，不要发给任何人。</p>
        {qrSrc && <div style={{ background: '#ffffff', border: '1px solid #e5e8ec', borderRadius: 12, padding: 12, width: 'fit-content' }}>
          <img src={qrSrc} alt="身份验证器绑定二维码" width={200} height={200} style={{ display: 'block' }} />
        </div>}
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>扫不了时可手动输入密钥：</p>
        <code style={{ fontSize: 12.5, wordBreak: 'break-all', background: '#f8fafc', border: '1px solid #e5eaf2', borderRadius: 8, padding: '8px 10px' }}>{enrollSecret}</code>
        <TotpCountdown />
        <label htmlFor="admin-enroll-code" style={labelStyle}>身份验证器动态码</label>
        <PinBoxes id="admin-enroll-code" value={enrollCode} onChange={setEnrollCode}
          autoComplete="one-time-code" disabled={enrollBusy} label="身份验证器动态码" />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="mini" disabled={enrollBusy} onClick={() => void confirmEnroll()}>
            {enrollBusy ? '正在绑定…' : '确认绑定'}
          </button>
          <button type="button" className="mini" disabled={enrollBusy} onClick={() => void cancelEnroll()}>取消绑定</button>
        </div>
      </div>}
      {!factorsLoading && totpFactor && <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
        <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
          身份验证器已绑定（{totpFactor.friendlyName}）。验证器丢了改不了主站密码时找栀处理；登录后台不受影响。
        </p>
        <TotpCountdown />
        <label htmlFor="admin-current-login-pw" style={labelStyle}>当前主站密码</label>
        <PasswordField value={curPw} onChange={setCurPw} placeholder="当前密码" autoComplete="current-password"
          disabled={pwBusy} ariaLabel="当前主站密码" />
        <label htmlFor="admin-new-login-pw" style={labelStyle}>新主站密码</label>
        <PasswordField value={newPw} onChange={setNewPw} placeholder="新密码（至少 8 位）" autoComplete="new-password"
          disabled={pwBusy} ariaLabel="新主站密码" strength />
        <label htmlFor="admin-confirm-login-pw" style={labelStyle}>确认新主站密码</label>
        <PasswordField value={newPw2} onChange={setNewPw2} placeholder="再输入一次新密码" autoComplete="new-password"
          disabled={pwBusy} ariaLabel="确认新主站密码" />
        <label htmlFor="admin-pw-totp" style={labelStyle}>身份验证器动态码</label>
        <PinBoxes id="admin-pw-totp" value={pwTotp} onChange={setPwTotp}
          autoComplete="one-time-code" disabled={pwBusy} label="身份验证器动态码" />
        <button type="button" className="mini" disabled={pwBusy} onClick={() => void changeLoginPassword()}>
          {pwBusy ? '正在验证并修改…' : '修改主站密码'}
        </button>
        <div style={{ borderTop: '1px solid rgba(0,0,0,.08)', paddingTop: 12, display: 'grid', gap: 8 }}>
          <p className="admin-pro-panel-sub" style={{ margin: 0 }}>解除绑定需要二级密码加动态码。解绑后改主站密码停用，直到重新绑定。</p>
          <label htmlFor="admin-unenroll-pin" style={labelStyle}>二级密码（确认解绑）</label>
          <PinBoxes id="admin-unenroll-pin" value={unenrollPin} onChange={setUnenrollPin}
            autoComplete="current-password" disabled={unenrollBusy} />
          <label htmlFor="admin-unenroll-code" style={labelStyle}>身份验证器动态码</label>
          <PinBoxes id="admin-unenroll-code" value={unenrollCode} onChange={setUnenrollCode}
            autoComplete="one-time-code" disabled={unenrollBusy} label="身份验证器动态码" />
          <button type="button" className="mini danger" disabled={unenrollBusy} onClick={() => void unenrollTotp()}>
            {unenrollBusy ? '正在解绑…' : '解除绑定'}
          </button>
        </div>
      </div>}
      {pwError && <p role="alert" style={errStyle}>{pwError}</p>}
      {pwNotice && <p role="status" style={okStyle}>{pwNotice}</p>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">备用码</h3>
      <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
        备用码用于验证器丢失时恢复改密码能力，目前未启用：服务端还没有备用码的生成与核销能力，本页不生成假备用码。
        验证器丢失时请联系另一位超级管理员或找栀处理，按后台密码恢复流程核验身份后重绑验证器。
      </p>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>状态：未启用（需后端支持，权限审计线出方案后接）。</p>
    </section>

    <section className="admin-pro-panel" style={separateSet === false ? { border: '1px solid #ffe58f', background: '#fffbe6' } : undefined}>
      <h3 className="admin-pro-panel-title">后台独立密码</h3>
      <p className="admin-pro-panel-sub">
        后台独立密码与主站密码分开：设置后登录后台只认后台密码，主站密码不能登录后台；主站登录仍用主站密码。
        忘记后台密码时，可在后台登录页用主站密码加二级密码恢复。
      </p>
      {separateLoading && <p className="admin-pro-panel-sub">正在读取后台独立密码状态…</p>}
      {!separateLoading && separateSet === null && <p className="admin-pro-panel-sub">暂时无法读取后台独立密码状态，请刷新后重试。</p>}
      {!separateLoading && separateSet === true && <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
        <strong style={{ color: '#166534' }}>已设置。</strong>登录后台请用后台密码；主站密码只能登录主站。
      </p>}
      {!separateLoading && separateSet === false && <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
        <strong style={{ color: '#b45309' }}>未设置。</strong>现在后台和主站共用一个密码，建议设置独立后台密码把两个密码分开。
      </p>}
      {!separateLoading && separateSet !== null && <div style={{ display: 'grid', gap: 8, maxWidth: 520, marginTop: 10 }}>
        <label htmlFor="admin-separate-current" style={labelStyle}>{separateSet ? '当前后台密码' : '当前主站密码（确认本人）'}</label>
        <PasswordField value={sepCur} onChange={setSepCur}
          placeholder={separateSet ? '当前后台密码' : '当前主站密码'} autoComplete="current-password"
          disabled={sepBusy} ariaLabel={separateSet ? '当前后台密码' : '当前主站密码'} />
        <label htmlFor="admin-separate-pin" style={labelStyle}>二级密码（确认本次修改）</label>
        <PinBoxes id="admin-separate-pin" value={sepPin} onChange={setSepPin}
          autoComplete="current-password" disabled={sepBusy} />
        {totpFactor && <>
          <label htmlFor="admin-separate-totp" style={labelStyle}>身份验证器动态码</label>
          <PinBoxes id="admin-separate-totp" value={sepTotp} onChange={setSepTotp}
            autoComplete="one-time-code" disabled={sepBusy} label="身份验证器动态码" />
        </>}
        <label htmlFor="admin-separate-new" style={labelStyle}>新后台密码</label>
        <PasswordField value={sepNew} onChange={setSepNew} placeholder="新后台密码（至少 8 位，不能与主站密码相同）" autoComplete="new-password"
          disabled={sepBusy} ariaLabel="新后台密码" strength />
        <label htmlFor="admin-separate-confirm" style={labelStyle}>确认新后台密码</label>
        <PasswordField value={sepNew2} onChange={setSepNew2} placeholder="再输入一次新后台密码" autoComplete="new-password"
          disabled={sepBusy} ariaLabel="确认新后台密码" />
        <button type="button" className="mini" disabled={sepBusy} onClick={() => void setSeparatePassword()}>
          {sepBusy ? '正在验证并保存…' : separateSet ? '修改后台独立密码' : '设置后台独立密码'}
        </button>
      </div>}
      {sepError && <p role="alert" style={errStyle}>{sepError}</p>}
      {sepNotice && <p role="status" style={okStyle}>{sepNotice}</p>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">管理员二级密码</h3>
      <p className="admin-pro-panel-sub">
        每个管理员账号分别设置 6 位数字二级密码。密码仅以慢速哈希保存；连续验证失败会暂时锁定验证。
      </p>
      {loading && <p className="admin-pro-panel-sub">正在读取状态…</p>}
      {configured === false && <p role="alert" style={{ color: '#cf1322', fontSize: 13 }}>
        当前账号尚未完成二级密码设置。请退出后台后重新登录，按照登录页提示完成首次设置。
      </p>}
      {configured === true && <div style={{ display: 'grid', gap: 8, maxWidth: 420 }}>
        <label htmlFor="admin-current-pin" style={labelStyle}>当前二级密码</label>
        <PinBoxes id="admin-current-pin" value={currentPin} onChange={setCurrentPin}
          autoComplete="current-password" disabled={busy || loading} />
        <label htmlFor="admin-new-pin" style={labelStyle}>新二级密码</label>
        <PinBoxes id="admin-new-pin" value={newPin} onChange={setNewPin}
          autoComplete="new-password" disabled={busy || loading} />
        <label htmlFor="admin-confirm-pin" style={labelStyle}>确认新二级密码</label>
        <PinBoxes id="admin-confirm-pin" value={confirmPin} onChange={setConfirmPin}
          autoComplete="new-password" disabled={busy || loading} />
        <button type="button" className="mini" disabled={busy || loading} onClick={() => void changePassword()}>
          {busy ? '正在更新…' : '更新二级密码'}
        </button>
      </div>}
      {error && <p role="alert" style={errStyle}>{error}</p>}
      {notice && <p role="status" style={okStyle}>{notice}</p>}
      <button type="button" className="mini" disabled={busy || loading} onClick={() => void loadStatus()}>
        {loading ? '读取中…' : '刷新状态'}
      </button>
    </section>
    <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
      6 位二级密码的强度低于身份验证器。请使用不重复、不连续的数字组合，并避免与主站密码或后台密码相同。
    </p>
  </div>;
}
