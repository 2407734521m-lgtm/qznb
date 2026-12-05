import { createClient} from 'https://esm.sh/@supabase/supabase-js@2';

// Admin account security (2026-12-06), five actions:
//
// admin_login — sign-in for the admin console (username or email).
// Identifiers are resolved server-side (admin_resolve_login_identity
// is service-role only) so the browser never learns the account
// email before a password check. Admins who set a separate admin
// password (see set_admin_password) are verified against it and
// receive a session minted server-side through a magic-link token
// exchange; the token never leaves the server. Admins without a
// separate password keep the legacy path: sign in through Auth with
// the main-site password. Either way the account must be an admin,
// and failures are indistinguishable (unknown identifier, wrong
// password and non-admin accounts all return invalid_login).
//
// set_admin_password — set or change the caller's separate admin
// password. The caller must hold a PIN-verified admin session
// (my_role gate), then this function re-verifies the secondary PIN,
// the authenticator (TOTP) code when one is enrolled, and the
// current credential (main-site password before first setup, the
// current admin password afterwards). The new admin password must
// differ from the main-site password. Other sessions are revoked.
//
// recover_admin_password — unauthenticated recovery for a forgotten
// admin password: main-site password + secondary PIN (+ TOTP code
// when enrolled) set a new admin password. Every failure returns
// the same generic code so callers cannot tell which step failed.
//
// change_password — dual-factor main-site password change. The
// caller must already hold a PIN-verified admin session (my_role
// gate), then this function verifies BOTH the authenticator (TOTP)
// code and the current login password on the server before updating
// the password through the Auth Admin API. TOTP is used only here;
// admin login itself stays password + secondary PIN.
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
headers: {...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store'},
});
}

function fail(code: string, error: string, status = 400) {
return response({ ok: false, code, error}, status);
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
headers: { apikey: serviceKey, 'Content-Type': 'application/json'},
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
const body = await resp.json().catch(() => ({})) as { ok?: unknown; errorCode?: unknown};
if (!resp.ok || body.ok!== true) {
console.error('admin-account security email failed:', resp.status, String(body.errorCode?? ''));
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
const claims = JSON.parse(atob(padded)) as { session_id?: unknown};
const sessionId = typeof claims.session_id === 'string'? claims.session_id: '';
return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)
? sessionId
: null;
} catch {
return null;
}
}

type ServiceClient = ReturnType<typeof createClient>;
type AnonClient = ReturnType<typeof createClient>;

interface LoginIdentity {
userId: string;
email: string;
}

// Resolves a username or email to the account, server-side only.
// Returns null for unknown or ambiguous identifiers; throws only on
// infrastructure errors so callers can answer 503 instead of
// pretending the credentials were wrong.
async function resolveIdentity(
service: ServiceClient,
ident: string,
): Promise<LoginIdentity | null> {
const { data, error} = await service.rpc('admin_resolve_login_identity', {
p_ident: ident,
});
if (error) {
console.error('admin-account identity resolve failed:', error.message);
throw new Error('resolve_failed');
}
const rows = (data?? []) as Array<{ user_id?: unknown; email?: unknown}>;
const row = rows.length === 1? rows[0]: null;
if (!row || typeof row.user_id!== 'string' || typeof row.email!== 'string' ||!row.email) {
return null;
}
return { userId: row.user_id, email: row.email};
}

// Runs the separate-password check in the database (bcrypt compare
// plus PIN-style lockout). Returns ok / invalid / locked / not_set.
async function verifySeparatePassword(
service: ServiceClient,
userId: string,
password: string,
): Promise<string> {
const { data, error} = await service.rpc('admin_verify_login_password', {
p_user_id: userId,
p_password: password,
});
if (error) {
console.error('admin-account separate password verify failed:', error.message);
throw new Error('verify_failed');
}
return typeof data === 'string'? data: 'invalid';
}

// Spends one bcrypt comparison for unknown identifiers so response
// timing does not reveal whether the account exists.
async function dummyVerify(service: ServiceClient, password: string) {
try {
await service.rpc('admin_verify_login_password', {
p_user_id: '00000000-0000-0000-0000-000000000000',
p_password: password || 'dummy-password',
});
} catch {
// Timing equalization only; a failed dummy check must not fail login.
}
}

function isRateLimited(message: string) {
return /429|rate.?limit|too many/i.test(message);
}

// Throwaway main-site password sign-in used only to check a password
// on the server. The temporary session is dropped immediately.
async function signInMainPassword(
url: string,
anonKey: string,
email: string,
password: string,
) {
const signer = createClient(url, anonKey, { auth: { persistSession: false}});
const { data, error} = await signer.auth.signInWithPassword({ email, password});
return { signer, data, error};
}

// Mints an Auth session without a password after the separate admin
// password has been verified: generateLink creates a one-time
// magic-link token server-side (no email is sent) and verifyOtp
// exchanges it for a session. Returns null on infrastructure
// failure.
async function mintSession(url: string, anonKey: string, service: ServiceClient, email: string) {
const { data: linkData, error: linkError} = await service.auth.admin.generateLink({
type: 'magiclink',
email,
});
const tokenHash = linkData?.properties?.hashed_token;
if (linkError ||!tokenHash) {
console.error('admin-account session mint link failed:', linkError?.message?? 'no token');
return null;
}
const minter = createClient(url, anonKey, { auth: { persistSession: false}});
const { data: otpData, error: otpError} = await minter.auth.verifyOtp({
token_hash: tokenHash,
type: 'magiclink',
});
if (otpError ||!otpData.session) {
console.error('admin-account session mint exchange failed:', otpError?.message?? 'no session');
return null;
}
return { session: otpData.session, client: minter};
}

// Verifies the authenticator code when the account has a verified
// TOTP factor. Returns 'ok' (verified or no factor enrolled),
// 'failed' (code missing or wrong), or 'error' (infrastructure).
async function verifyTotpIfEnrolled(
caller: AnonClient,
totpCode: string,
): Promise<'ok' | 'failed' | 'error'> {
const { data: factors, error: factorsError} = await caller.auth.mfa.listFactors();
if (factorsError) {
console.error('admin-account listFactors failed:', factorsError.message);
return 'error';
}
const totpFactor = (factors?.totp?? []).find((factor) => factor.status === 'verified');
if (!totpFactor) return 'ok';
if (!/^\d{6}$/.test(totpCode)) return 'failed';
const { data: challenge, error: challengeError} = await caller.auth.mfa.challenge({
factorId: totpFactor.id,
});
if (challengeError ||!challenge?.id) {
console.error('admin-account MFA challenge failed:', challengeError?.message);
return 'failed';
}
const { error: verifyError} = await caller.auth.mfa.verify({
factorId: totpFactor.id,
challengeId: challenge.id,
code: totpCode,
});
return verifyError? 'failed': 'ok';
}

async function hasVerifiedTotp(caller: AnonClient): Promise<boolean> {
const { data: factors} = await caller.auth.mfa.listFactors();
return (factors?.totp?? []).some((factor) => factor.status === 'verified');
}

async function adminLogin(
url: string,
anonKey: string,
serviceKey: string,
payload: { ident?: unknown; password?: unknown},
) {
const ident = typeof payload.ident === 'string'? payload.ident.trim(): '';
const password = typeof payload.password === 'string'? payload.password: '';
// Every failure below returns the same generic code so callers
// cannot tell unknown identifiers from wrong passwords.
if (!ident || ident.length > 254 ||!password || byteLength(password) > 72) {
return fail('invalid_login', '账号或密码不正确。');
}

const service = createClient(url, serviceKey, { auth: { persistSession: false}});
let identity: LoginIdentity | null;
try {
identity = await resolveIdentity(service, ident);
} catch {
return fail('server_unavailable', '登录服务暂不可用，请稍后重试。', 503);
}
if (!identity) {
await dummyVerify(service, password);
return fail('invalid_login', '账号或密码不正确。');
}

let status: string;
try {
status = await verifySeparatePassword(service, identity.userId, password);
} catch {
return fail('server_unavailable', '登录服务暂不可用，请稍后重试。', 503);
}
if (status === 'locked') {
return fail('rate_limited', '试得太频繁了，稍后再试。', 429);
}
if (status === 'invalid') {
return fail('invalid_login', '账号或密码不正确。');
}

let session: { access_token: string; refresh_token: string};
let sessionClient: AnonClient;
const separatePasswordSet = status === 'ok';
if (separatePasswordSet) {
const minted = await mintSession(url, anonKey, service, identity.email);
if (!minted) {
return fail('server_unavailable', '登录服务暂不可用，请稍后重试。', 503);
}
session = minted.session;
sessionClient = minted.client;
} else {
// Legacy path: no separate password yet, sign in with the
// main-site password exactly as before.
const { signer, data: signInData, error: signInError} = await signInMainPassword(
url,
anonKey,
identity.email,
password,
);
if (signInError ||!signInData.session) {
if (isRateLimited(signInError?.message?? '')) {
return fail('rate_limited', '试得太频繁了，稍后再试。', 429);
}
return fail('invalid_login', '账号或密码不正确。');
}
session = signInData.session;
sessionClient = signer;
}

const caller = createClient(url, anonKey, {
global: { headers: { Authorization: `Bearer ${session.access_token}`}},
auth: { persistSession: false},
});
const { data: isAdmin, error: identityError} = await caller.rpc('admin_login_is_admin');
if (identityError || isAdmin!== true) {
await sessionClient.auth.signOut({ scope: 'local'}).catch(() => undefined);
return fail('invalid_login', '账号或密码不正确。');
}

return response({
ok: true,
access_token: session.access_token,
refresh_token: session.refresh_token,
separate_password_set: separatePasswordSet,
});
}

async function setAdminPassword(
url: string,
anonKey: string,
serviceKey: string,
caller: AnonClient,
user: { id: string; email: string},
accessToken: string,
payload: {
current_password?: unknown;
current_pin?: unknown;
totp_code?: unknown;
new_password?: unknown;
},
) {
const currentPassword = typeof payload.current_password === 'string'? payload.current_password: '';
const currentPin = typeof payload.current_pin === 'string'? payload.current_pin.trim(): '';
const totpCode = typeof payload.totp_code === 'string'? payload.totp_code.trim(): '';
const newPassword = typeof payload.new_password === 'string'? payload.new_password: '';

if (newPassword.length < 8 || byteLength(newPassword) > 72) {
return fail('weak_password', '后台密码至少 8 位，且不能太长。');
}
if (!currentPassword || byteLength(currentPassword) > 72) {
return fail('current_password_failed', '当前凭据不正确。');
}
if (!/^\d{6}$/.test(currentPin)) {
return fail('pin_failed', '请输入 6 位二级密码确认本次修改。');
}

// Gate: PIN-verified admin session only (my_role returns
// admin/super_admin only for sessions that passed PIN checks).
const { data: role, error: roleError} = await caller.rpc('my_role');
if (roleError || (role!== 'admin' && role!== 'super_admin')) {
return fail('not_admin', '当前会话没有管理员权限，请重新登录后台。', 403);
}

const totpEnrolled = await hasVerifiedTotp(caller);

// Factor: fresh secondary-PIN verification (also refreshes this
// session's PIN authorization).
const { data: pinVerified, error: pinError} = await caller.rpc(
'admin_verify_secondary_password',
{ p_pin: currentPin},
);
if (pinError || pinVerified!== true) {
return fail('pin_failed', '二级密码不正确，或验证次数过多已暂时锁定。');
}

// Factor: authenticator code, required only when one is enrolled
// so admins who have not bound a verifier yet are not locked out.
const totpResult = await verifyTotpIfEnrolled(caller, totpCode);
if (totpResult === 'error') {
return fail('server_unavailable', '验证服务暂不可用，请稍后重试。', 503);
}
if (totpResult === 'failed') {
return fail('totp_failed', '动态码不正确或已过期，请用最新动态码重试。');
}

// Factor: current credential. Before first setup that is the
// main-site password; afterwards it is the current admin password
// (checked in the database, with its lockout).
const service = createClient(url, serviceKey, { auth: { persistSession: false}});
let status: string;
try {
status = await verifySeparatePassword(service, user.id, currentPassword);
} catch {
return fail('server_unavailable', '验证服务暂不可用，请稍后重试。', 503);
}
if (status === 'locked') {
return fail('rate_limited', '试得太频繁了，稍后再试。', 429);
}
if (status === 'invalid') {
return fail('current_password_failed', '当前后台密码不正确。');
}
const wasSet = status === 'ok';
if (!wasSet) {
const { signer, data: signInData, error: signInError} = await signInMainPassword(
url,
anonKey,
user.email,
currentPassword,
);
if (signInError || signInData.user?.id!== user.id) {
if (isRateLimited(signInError?.message?? '')) {
return fail('rate_limited', '试得太频繁了，稍后再试。', 429);
}
return fail('current_password_failed', '当前主站密码不正确。');
}
await signer.auth.signOut({ scope: 'local'}).catch(() => undefined);
} else if (newPassword === currentPassword) {
return fail('same_password', '新后台密码不能与当前后台密码相同。');
}

// The admin password must differ from the main-site password:
// if the new password signs in through Auth, it IS the main-site
// password and gets rejected.
const { signer: probe, data: probeData, error: probeError} = await signInMainPassword(
url,
anonKey,
user.email,
newPassword,
);
if (!probeError && probeData.user?.id === user.id) {
await probe.auth.signOut({ scope: 'local'}).catch(() => undefined);
return fail('same_as_main_password', '后台密码不能与主站密码相同，请换一个。');
}
if (probeError && isRateLimited(probeError.message)) {
return fail('rate_limited', '试得太频繁了，稍后再试。', 429);
}

const { data: stored, error: storeError} = await service.rpc('admin_upsert_login_password', {
p_user_id: user.id,
p_password: newPassword,
});
if (storeError || stored!== true) {
console.error('admin-account separate password store failed:', storeError?.message?? 'rejected');
return fail('update_failed', '后台密码保存失败，请稍后重试。', 500);
}

// Revoke other devices: Auth sessions + PIN-verified admin sessions.
const keepSessionId = sessionIdFromToken(accessToken);
const { error: revokeError} = await service.rpc('admin_revoke_other_admin_sessions', {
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
wasSet ? '【Class Memory】后台独立密码已修改' : '【Class Memory】后台独立密码已设置',
[
wasSet
? '你的 Class Memory 后台独立密码已修改。'
: '你的 Class Memory 后台独立密码已设置。',
'',
`登录邮箱：${user.email}`,
`修改时间：${shanghaiNow()}（北京时间）`,
'',
'主站密码不变；下次登录管理后台请用后台密码，主站密码将不能再登录后台。',
sessionsRevoked
? '其他设备已退出登录，本机保持登录。'
: '其他设备退出未完成，请到管理后台安全中心手动退出其他设备。',
'忘记后台密码时，可在后台登录页用主站密码加二级密码恢复。',
'如果不是你本人操作，请立即登录管理后台检查，并联系栀处理。',
].join('\n'),
'admin_password',
);

const { error: auditError} = await caller.rpc('log_admin_action', {
p_action: wasSet? 'admin_login_password_changed': 'admin_login_password_set',
p_detail: JSON.stringify({
method: totpEnrolled? 'current_credential_pin_totp': 'current_credential_pin',
sessions_revoked: sessionsRevoked,
email_sent: emailSent,
}),
});
if (auditError) {
console.error('admin-account audit log failed:', auditError.message);
}

return response({
ok: true,
separate_password_set: true,
sessions_revoked: sessionsRevoked,
email_sent: emailSent,
});
}

async function recoverAdminPassword(
url: string,
anonKey: string,
serviceKey: string,
payload: {
ident?: unknown;
main_password?: unknown;
current_pin?: unknown;
totp_code?: unknown;
new_password?: unknown;
},
) {
const ident = typeof payload.ident === 'string'? payload.ident.trim(): '';
const mainPassword = typeof payload.main_password === 'string'? payload.main_password: '';
const currentPin = typeof payload.current_pin === 'string'? payload.current_pin.trim(): '';
const totpCode = typeof payload.totp_code === 'string'? payload.totp_code.trim(): '';
const newPassword = typeof payload.new_password === 'string'? payload.new_password: '';

// Every credential failure returns this same generic response so
// callers cannot tell which step failed or whether the account
// exists. The PIN lockout and Auth rate limits still apply.
const generic = () => fail(
'recover_failed',
'恢复失败，请检查账号、主站密码、二级密码和动态码后重试。',
);

if (!ident || ident.length > 254
||!mainPassword || byteLength(mainPassword) > 72
||!/^\d{6}$/.test(currentPin)
|| newPassword.length < 8 || byteLength(newPassword) > 72
|| newPassword === mainPassword) {
return generic();
}

const service = createClient(url, serviceKey, { auth: { persistSession: false}});
let identity: LoginIdentity | null;
try {
identity = await resolveIdentity(service, ident);
} catch {
return fail('server_unavailable', '恢复服务暂不可用，请稍后重试。', 503);
}
if (!identity) {
await dummyVerify(service, mainPassword);
return generic();
}

const { signer, data: signInData, error: signInError} = await signInMainPassword(
url,
anonKey,
identity.email,
mainPassword,
);
if (signInError ||!signInData.session || signInData.user?.id!== identity.userId) {
return generic();
}
const dropSession = () => signer.auth.signOut({ scope: 'local'}).catch(() => undefined);

const caller = createClient(url, anonKey, {
global: { headers: { Authorization: `Bearer ${signInData.session.access_token}`}},
auth: { persistSession: false},
});
const { data: isAdmin, error: identityError} = await caller.rpc('admin_login_is_admin');
if (identityError || isAdmin!== true) {
await dropSession();
return generic();
}

const totpEnrolled = await hasVerifiedTotp(caller);
const totpResult = await verifyTotpIfEnrolled(caller, totpCode);
if (totpResult === 'error') {
await dropSession();
return fail('server_unavailable', '恢复服务暂不可用，请稍后重试。', 503);
}
if (totpResult === 'failed') {
await dropSession();
return generic();
}

const { data: pinVerified, error: pinError} = await caller.rpc(
'admin_verify_secondary_password',
{ p_pin: currentPin},
);
if (pinError || pinVerified!== true) {
await dropSession();
return generic();
}

const { data: stored, error: storeError} = await service.rpc('admin_upsert_login_password', {
p_user_id: identity.userId,
p_password: newPassword,
});
if (storeError || stored!== true) {
console.error('admin-account separate password recovery store failed:', storeError?.message?? 'rejected');
await dropSession();
return fail('server_unavailable', '恢复服务暂不可用，请稍后重试。', 503);
}

const emailSent = await sendSecurityEmail(
url,
serviceKey,
identity.userId,
identity.email,
'【Class Memory】后台独立密码已重置',
[
'你的 Class Memory 后台独立密码已通过恢复流程重置。',
'',
`登录邮箱：${identity.email}`,
`重置时间：${shanghaiNow()}（北京时间）`,
'',
'主站密码不变；下次登录管理后台请用新设置的后台密码。所有设备已退出登录，请重新登录。',
'如果不是你本人操作，请立即修改主站密码，并联系栀处理。',
].join('\n'),
'admin_password_recovered',
);

const { error: auditError} = await caller.rpc('log_admin_action', {
p_action: 'admin_login_password_recovered',
p_detail: JSON.stringify({
method: totpEnrolled? 'main_password_pin_totp': 'main_password_pin',
email_sent: emailSent,
}),
});
if (auditError) {
console.error('admin-account audit log failed:', auditError.message);
}

// A credential reset revokes every session of the account,
// including the throwaway one used for this recovery.
const { error: revokeError} = await service.rpc('admin_revoke_other_admin_sessions', {
p_user_id: identity.userId,
p_keep_session_id: null,
});
let sessionsRevoked = true;
if (revokeError) {
sessionsRevoked = false;
console.error('admin-account session revoke failed:', revokeError.message);
}
await dropSession();

return response({ ok: true, sessions_revoked: sessionsRevoked, email_sent: emailSent});
}

async function changeUsername(
url: string,
serviceKey: string,
caller: ReturnType<typeof createClient>,
user: { id: string; email: string},
payload: { new_username?: unknown; current_pin?: unknown},
) {
const newUsername = typeof payload.new_username === 'string'? payload.new_username.trim(): '';
const currentPin = typeof payload.current_pin === 'string'? payload.current_pin.trim(): '';
if (!newUsername || newUsername.length > 64) {
return fail('invalid_username', '账号名需 2-20 个字符，不能有空格或 @。');
}
if (!/^\d{6}$/.test(currentPin)) {
return fail('pin_failed', '请输入 6 位二级密码确认本次修改。');
}

const { data: role, error: roleError} = await caller.rpc('my_role');
if (roleError || (role!== 'admin' && role!== 'super_admin')) {
return fail('not_admin', '当前会话没有管理员权限，请重新登录后台。', 403);
}

const { data: accountRows} = await caller.rpc('admin_own_account');
const rows = (accountRows?? []) as Array<{ username?: unknown}>;
const from = typeof rows[0]?.username === 'string'? rows[0].username: '';

const { data: status, error: changeError} = await caller.rpc('admin_change_own_username', {
p_new_username: newUsername,
p_current_pin: currentPin,
});
if (changeError) {
console.error('admin-account username change failed:', changeError.message);
return fail('update_failed', '修改失败，请稍后重试。', 500);
}
switch (String(status?? '')) {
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

const { error: auditError} = await caller.rpc('log_admin_action', {
p_action: 'admin_username_changed',
p_detail: JSON.stringify({ from, to: newUsername, email_sent: emailSent}),
});
if (auditError) {
console.error('admin-account audit log failed:', auditError.message);
}

return response({ ok: true, username: newUsername, email_sent: emailSent});
}

Deno.serve(async (req: Request) => {
if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders});
if (req.method!== 'POST') return fail('method_not_allowed', '请求方式不正确。', 405);

const url = Deno.env.get('SUPABASE_URL');
const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!url ||!anonKey ||!serviceKey) {
return fail('server_unavailable', '服务暂不可用，请稍后重试。', 500);
}

let payload: {
action?: unknown;
ident?: unknown;
password?: unknown;
main_password?: unknown;
current_password?: unknown;
current_pin?: unknown;
totp_code?: unknown;
new_password?: unknown;
new_username?: unknown;
};
try {
payload = await req.json();
} catch {
return fail('invalid_request', '请求内容不正确。');
}

if (payload.action === 'admin_login') {
return adminLogin(url, anonKey, serviceKey, payload);
}
if (payload.action === 'recover_admin_password') {
return recoverAdminPassword(url, anonKey, serviceKey, payload);
}
if (payload.action!== 'change_password' && payload.action!== 'change_username'
&& payload.action!== 'set_admin_password') {
return fail('invalid_request', '请求内容不正确。');
}

const authHeader = req.headers.get('Authorization');
if (!authHeader?.startsWith('Bearer ')) return fail('unauthorized', '请先登录。', 401);
const accessToken = authHeader.slice('Bearer '.length).trim();

const caller = createClient(url, anonKey, {
global: { headers: { Authorization: authHeader}},
auth: { persistSession: false},
});
const { data: userData, error: userError} = await caller.auth.getUser();
if (userError ||!userData.user?.email) {
return fail('unauthorized', '登录已失效，请重新登录。', 401);
}
const user = userData.user;

if (payload.action === 'change_username') {
return changeUsername(url, serviceKey, caller, { id: user.id, email: user.email}, payload);
}
if (payload.action === 'set_admin_password') {
return setAdminPassword(
url,
anonKey,
serviceKey,
caller,
{ id: user.id, email: user.email},
accessToken,
payload,
);
}

const currentPassword = typeof payload.current_password === 'string'? payload.current_password: '';
const newPassword = typeof payload.new_password === 'string'? payload.new_password: '';
const totpCode = typeof payload.totp_code === 'string'? payload.totp_code.trim(): '';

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
const { data: role, error: roleError} = await caller.rpc('my_role');
if (roleError || (role!== 'admin' && role!== 'super_admin')) {
return fail('not_admin', '当前会话没有管理员权限，请重新登录后台。', 403);
}

// Factor 2 first: verify the authenticator code against a verified
// TOTP factor. Auth rate-limits verification attempts, and each
// attempt needs a fresh code, which also throttles password guessing.
const { data: factors, error: factorsError} = await caller.auth.mfa.listFactors();
if (factorsError) {
console.error('admin-account listFactors failed:', factorsError.message);
return fail('server_unavailable', '验证服务暂不可用，请稍后重试。', 503);
}
const totpFactor = (factors?.totp?? []).find((factor) => factor.status === 'verified');
if (!totpFactor) {
return fail('totp_not_enrolled', '尚未绑定身份验证器，请先在「账户安全」里完成绑定。');
}
const { data: challenge, error: challengeError} = await caller.auth.mfa.challenge({
factorId: totpFactor.id,
});
if (challengeError ||!challenge?.id) {
console.error('admin-account MFA challenge failed:', challengeError?.message);
return fail('totp_failed', '动态码验证失败，请等动态码刷新后重试。');
}
const { error: verifyError} = await caller.auth.mfa.verify({
factorId: totpFactor.id,
challengeId: challenge.id,
code: totpCode,
});
if (verifyError) {
return fail('totp_failed', '动态码不正确或已过期，请用最新动态码重试。');
}

// Factor 1: verify the current login password with a throwaway
// sign-in, then immediately drop that temporary session.
const verifier = createClient(url, anonKey, { auth: { persistSession: false}});
const { data: signInData, error: signInError} = await verifier.auth.signInWithPassword({
email: user.email,
password: currentPassword,
});
if (signInError || signInData.user?.id!== user.id) {
return fail('current_password_failed', '当前密码不正确。');
}
await verifier.auth.signOut({ scope: 'local'}).catch(() => undefined);

// Both factors passed: update the password via the Admin API.
const admin = createClient(url, serviceKey, { auth: { persistSession: false}});
const { error: updateError} = await admin.auth.admin.updateUserById(user.id, {
password: newPassword,
});
if (updateError) {
console.error('admin-account password update failed:', updateError.message);
return fail('update_failed', '密码修改失败，请稍后重试。', 500);
}

// Revoke other devices: Auth sessions + PIN-verified admin sessions.
const keepSessionId = sessionIdFromToken(accessToken);
const { error: revokeError} = await admin.rpc('admin_revoke_other_admin_sessions', {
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
'【Class Memory】主站登录密码已修改',
[
'你的 Class Memory 主站登录密码已修改。后台独立密码不受影响；未设置独立后台密码时，后台也用这个新密码登录。',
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

const { error: auditError} = await caller.rpc('log_admin_action', {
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

return response({ ok: true, sessions_revoked: sessionsRevoked, email_sent: emailSent});
});
