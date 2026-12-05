import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Admin account security (2026-12-06), three actions:
//
// admin_login — username sign-in for the admin console. The
// resolve_login_email RPC is service-role only (20261031104452 removed
// client access to stop username-to-email enumeration), so the admin
// login page cannot resolve usernames itself. This action resolves
// the username server-side, signs in through Auth, confirms the
// account is an admin, and returns the session tokens. Failures are
// indistinguishable (unknown username, wrong password and non-admin
// accounts all return invalid_login). Email sign-in stays direct.
//
// change_password — dual-factor password change. The caller must
// already hold a PIN-verified admin session (my_role gate), then this
// function verifies BOTH the authenticator (TOTP) code and the
// current login password on the server before updating the password
// through the Auth Admin API. TOTP is used only here; admin login
// itself stays password + secondary PIN.
//
// change_username — rename the caller's login username through the
// admin_change_own_username RPC (secondary-PIN re-verification and
// name checks stay in the database).
//
// After a successful password or username change, this function sends
// a security notice email to the account's own email address through
// the internal email-dispatch function, so the account owner hears
// about the change even if someone else made it. A failed email never
// rolls back the change; the response reports email_sent instead.
//
// Passwords and codes are never logged or stored by this function.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function fail(code: string, error: string, status = 400) {
  return response({ ok: false, code, error }, status);
}

function byteLength(value: string) {
  return new TextEncoder().encode(value).length;
}

function shanghaiNow() {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

// Sends a security notice to the account owner's own email through the
// internal email-dispatch function. The recipient always comes from
// the verified Auth user, never from the request payload. Returns
// whether the mail provider accepted the message; never throws, so a
// mail outage cannot fail an already-completed account change.
async function sendSecurityEmail(
  url: string,
  serviceKey: string,
  userId: string,
  to: string,
  subject: string,
  text: string,
  eventKind: string,
): Promise<boolean> {
  try {
    const resp = await fetch(`${url}/functions/v1/email-dispatch`, {
      method: 'POST',
      headers: { apikey: serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to,
        subject,
        text,
        category: 'security_notice',
        source: 'admin-account',
        eventKey: `admin-account:${eventKind}:${userId}:${Date.now()}`,
        actorId: userId,
        recipientUserId: userId,
      }),
    });
    const body = await resp.json().catch(() => ({})) as { ok?: unknown; errorCode?: unknown };
    if (!resp.ok || body.ok !== true) {
      console.error('admin-account security email failed:', resp.status, String(body.errorCode ?? ''));
      return false;
    }
    return true;
  } catch {
    console.error('admin-account security email unreachable');
    return false;
  }
}

function sessionIdFromToken(token: string): string | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const claims = JSON.parse(atob(padded)) as { session_id?: unknown };
    const sessionId = typeof claims.session_id === 'string' ? claims.session_id : '';
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)
      ? sessionId
      : null;
  } catch {
    return null;
  }
}

async function adminLogin(
  url: string,
  anonKey: string,
  serviceKey: string,
  payload: { ident?: unknown; password?: unknown },
) {
  const ident = typeof payload.ident === 'string' ? payload.ident.trim() : '';
  const password = typeof payload.password === 'string' ? payload.password : '';
  // Username path only; email sign-in stays on the direct Auth call.
  // Every failure below returns the same generic code so callers
  // cannot tell unknown usernames from wrong passwords.
  if (!ident || ident.length > 64 || ident.includes('@') || !password || byteLength(password) > 72) {
    return fail('invalid_login', '账号或密码不正确。');
  }

  const service = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: email, error: resolveError } = await service.rpc('resolve_login_email', {
    ident,
  });
  if (resolveError) {
    console.error('admin-account login resolve failed:', resolveError.message);
    return fail('server_unavailable', '登录服务暂不可用，请稍后重试。', 503);
  }
  if (!email || typeof email !== 'string') {
    return fail('invalid_login', '账号或密码不正确。');
  }

  const signer = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: signInData, error: signInError } = await signer.auth.signInWithPassword({
    email,
    password,
  });
  if (signInError || !signInData.session) {
    const message = signInError?.message ?? '';
    if (/429|rate.?limit|too many/i.test(message)) {
      return fail('rate_limited', '试得太频繁了，稍后再试。', 429);
    }
    return fail('invalid_login', '账号或密码不正确。');
  }

  const session = signInData.session;
  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${session.access_token}` } },
    auth: { persistSession: false },
  });
  const { data: isAdmin, error: identityError } = await caller.rpc('admin_login_is_admin');
  if (identityError || isAdmin !== true) {
    await signer.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return fail('invalid_login', '账号或密码不正确。');
  }

  return response({
    ok: true,
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
}

async function changeUsername(
  url: string,
  serviceKey: string,
  caller: ReturnType<typeof createClient>,
  user: { id: string; email: string },
  payload: { new_username?: unknown; current_pin?: unknown },
) {
  const newUsername = typeof payload.new_username === 'string' ? payload.new_username.trim() : '';
  const currentPin = typeof payload.current_pin === 'string' ? payload.current_pin.trim() : '';
  if (!newUsername || newUsername.length > 64) {
    return fail('invalid_username', '账号名需 2-20 个字符，不能有空格或 @。');
  }
  if (!/^\d{6}$/.test(currentPin)) {
    return fail('pin_failed', '请输入 6 位二级密码确认本次修改。');
  }

  const { data: role, error: roleError } = await caller.rpc('my_role');
  if (roleError || (role !== 'admin' && role !== 'super_admin')) {
    return fail('not_admin', '当前会话没有管理员权限，请重新登录后台。', 403);
  }

  const { data: accountRows } = await caller.rpc('admin_own_account');
  const rows = (accountRows ?? []) as Array<{ username?: unknown }>;
  const from = typeof rows[0]?.username === 'string' ? rows[0].username : '';

  const { data: status, error: changeError } = await caller.rpc('admin_change_own_username', {
    p_new_username: newUsername,
    p_current_pin: currentPin,
  });
  if (changeError) {
    console.error('admin-account username change failed:', changeError.message);
    return fail('update_failed', '修改失败，请稍后重试。', 500);
  }
  switch (String(status ?? '')) {
    case 'ok':
      break;
    case 'taken':
      return fail('username_taken', '这个账号名已被占用，换一个试试。', 409);
    case 'pin_failed':
      return fail('pin_failed', '二级密码不正确，或验证次数过多已暂时锁定。');
    case 'invalid':
      return fail('invalid_username', '账号名需 2-20 个字符，不能有空格或 @。');
    case 'same':
      return fail('same_username', '新账号名与当前相同。');
    default:
      return fail('not_admin', '当前会话没有管理员权限，请重新登录后台。', 403);
  }

  const emailSent = await sendSecurityEmail(
    url,
    serviceKey,
    user.id,
    user.email,
    '【Class Memory】管理员登录账号名已修改',
    [
      '你的 Class Memory 管理员登录账号名已修改。',
      '',
      `原账号名：${from || '（未知）'}`,
      `新账号名：${newUsername}`,
      `修改时间：${shanghaiNow()}（北京时间）`,
      '',
      '下次登录请用新账号名；QQ 邮箱登录不受影响。',
      '如果不是你本人操作，请立即登录管理后台检查，并联系栀处理。',
    ].join('\n'),
    'username',
  );

  const { error: auditError } = await caller.rpc('log_admin_action', {
    p_action: 'admin_username_changed',
    p_detail: JSON.stringify({ from, to: newUsername, email_sent: emailSent }),
  });
  if (auditError) {
    console.error('admin-account audit log failed:', auditError.message);
  }

  return response({ ok: true, username: newUsername, email_sent: emailSent });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return fail('method_not_allowed', '请求方式不正确。', 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) {
    return fail('server_unavailable', '服务暂不可用，请稍后重试。', 500);
  }

  let payload: {
    action?: unknown;
    ident?: unknown;
    password?: unknown;
    current_password?: unknown;
    totp_code?: unknown;
    new_password?: unknown;
    new_username?: unknown;
    current_pin?: unknown;
  };
  try {
    payload = await req.json();
  } catch {
    return fail('invalid_request', '请求内容不正确。');
  }

  if (payload.action === 'admin_login') {
    return adminLogin(url, anonKey, serviceKey, payload);
  }
  if (payload.action !== 'change_password' && payload.action !== 'change_username') {
    return fail('invalid_request', '请求内容不正确。');
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return fail('unauthorized', '请先登录。', 401);
  const accessToken = authHeader.slice('Bearer '.length).trim();

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user?.email) {
    return fail('unauthorized', '登录已失效，请重新登录。', 401);
  }
  const user = userData.user;

  if (payload.action === 'change_username') {
    return changeUsername(url, serviceKey, caller, { id: user.id, email: user.email }, payload);
  }

  const currentPassword = typeof payload.current_password === 'string' ? payload.current_password : '';
  const newPassword = typeof payload.new_password === 'string' ? payload.new_password : '';
  const totpCode = typeof payload.totp_code === 'string' ? payload.totp_code.trim() : '';

  if (!currentPassword || byteLength(currentPassword) > 72) {
    return fail('current_password_failed', '当前密码不正确。');
  }
  if (newPassword.length < 8 || byteLength(newPassword) > 72) {
    return fail('weak_password', '新密码至少 8 位，且不能太长。');
  }
  if (newPassword === currentPassword) {
    return fail('same_password', '新密码不能与当前密码相同。');
  }
  if (!/^\d{6}$/.test(totpCode)) {
    return fail('totp_failed', '请输入身份验证器上的 6 位动态码。');
  }

  // Gate: PIN-verified admin session only. my_role() returns
  // admin/super_admin only when this session passed secondary-PIN
  // verification, so a password-only session cannot reach this point.
  const { data: role, error: roleError } = await caller.rpc('my_role');
  if (roleError || (role !== 'admin' && role !== 'super_admin')) {
    return fail('not_admin', '当前会话没有管理员权限，请重新登录后台。', 403);
  }

  // Factor 2 first: verify the authenticator code against a verified
  // TOTP factor. Auth rate-limits verification attempts, and each
  // attempt needs a fresh code, which also throttles password guessing.
  const { data: factors, error: factorsError } = await caller.auth.mfa.listFactors();
  if (factorsError) {
    console.error('admin-account listFactors failed:', factorsError.message);
    return fail('server_unavailable', '验证服务暂不可用，请稍后重试。', 503);
  }
  const totpFactor = (factors?.totp ?? []).find((factor) => factor.status === 'verified');
  if (!totpFactor) {
    return fail('totp_not_enrolled', '尚未绑定身份验证器，请先在「账户安全」里完成绑定。');
  }
  const { data: challenge, error: challengeError } = await caller.auth.mfa.challenge({
    factorId: totpFactor.id,
  });
  if (challengeError || !challenge?.id) {
    console.error('admin-account MFA challenge failed:', challengeError?.message);
    return fail('totp_failed', '动态码验证失败，请等动态码刷新后重试。');
  }
  const { error: verifyError } = await caller.auth.mfa.verify({
    factorId: totpFactor.id,
    challengeId: challenge.id,
    code: totpCode,
  });
  if (verifyError) {
    return fail('totp_failed', '动态码不正确或已过期，请用最新动态码重试。');
  }

  // Factor 1: verify the current login password with a throwaway
  // sign-in, then immediately drop that temporary session.
  const verifier = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data: signInData, error: signInError } = await verifier.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });
  if (signInError || signInData.user?.id !== user.id) {
    return fail('current_password_failed', '当前密码不正确。');
  }
  await verifier.auth.signOut({ scope: 'local' }).catch(() => undefined);

  // Both factors passed: update the password via the Admin API.
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
    password: newPassword,
  });
  if (updateError) {
    console.error('admin-account password update failed:', updateError.message);
    return fail('update_failed', '密码修改失败，请稍后重试。', 500);
  }

  // Revoke other devices: Auth sessions + PIN-verified admin sessions.
  const keepSessionId = sessionIdFromToken(accessToken);
  const { error: revokeError } = await admin.rpc('admin_revoke_other_admin_sessions', {
    p_user_id: user.id,
    p_keep_session_id: keepSessionId,
  });
  let sessionsRevoked = true;
  if (revokeError) {
    sessionsRevoked = false;
    console.error('admin-account session revoke failed:', revokeError.message);
  }

  const emailSent = await sendSecurityEmail(
    url,
    serviceKey,
    user.id,
    user.email,
    '【Class Memory】管理员登录密码已修改',
    [
      '你的 Class Memory 管理员登录密码已修改。',
      '',
      `登录邮箱：${user.email}`,
      `修改时间：${shanghaiNow()}（北京时间）`,
      '',
      sessionsRevoked
        ? '其他设备已退出登录，本机保持登录；下次登录请用新密码。'
        : '其他设备退出未完成，请到管理后台安全中心手动退出其他设备；下次登录请用新密码。',
      '如果不是你本人操作，请立即登录管理后台修改密码并检查操作日志，处理不了就联系栀。',
    ].join('\n'),
    'password',
  );

  const { error: auditError } = await caller.rpc('log_admin_action', {
    p_action: 'admin_password_changed',
    p_detail: JSON.stringify({
      method: 'current_password_and_totp',
      sessions_revoked: sessionsRevoked,
      email_sent: emailSent,
    }),
  });
  if (auditError) {
    console.error('admin-account audit log failed:', auditError.message);
  }

  return response({ ok: true, sessions_revoked: sessionsRevoked, email_sent: emailSent });
});
