import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const supabaseClient = read('src/lib/supabase.ts');
const login = read('src/pages/AdminLogin.tsx');
const pinBoxes = read('src/components/PinBoxes.tsx');
const settings = read('src/components/AdminSecondaryPassword.tsx');
const admin = read('src/pages/Admin.tsx');
const pinGate = read('supabase/migrations/20261115030500_admin_secondary_pin_gate.sql');
const pinSqlTest = read('scripts/test-admin-secondary-pin-sql.mjs');
const appShell = read('src/main.tsx');

assert.ok(supabaseClient.includes("storageKey: 'qznb-admin-auth-v1'"),
  'the dedicated admin origin must keep its own auth session');
assert.equal(supabaseClient.includes('recoveryCodes'), false,
  'the admin client must not enable the TOTP recovery-code API anymore');

assert.equal(login.includes('.mfa.'), false,
  'admin login must not invoke Supabase MFA');
// 登录本身仍不用动态码；恢复后台密码表单会收集动态码并交给服务器校验，
// 页面不直接调用 MFA（上一条 .mfa. 禁令不变）。
assert.equal(login.includes('mfa.challenge') || login.includes('mfa.verify'), false,
  'admin login must not verify authenticator codes in the browser');
assert.ok(login.includes('admin_secondary_password_status'),
  'admin login must determine whether a secondary PIN needs first-time setup');
assert.ok(login.includes('admin_set_secondary_password'),
  'first admin login must set a six-digit secondary PIN');
assert.ok(login.includes('admin_verify_secondary_password'),
  'admin login must verify the secondary PIN using the server RPC');
assert.ok(login.includes('password_and_secondary_pin'),
  'successful login must be audited with the new authentication method');
assert.ok(login.includes('<PinBoxes'),
  'admin login must use the shared six-digit PIN input');
assert.ok(pinBoxes.includes('const BOX_COUNT = 6') && pinBoxes.includes('slice(0, BOX_COUNT)'),
  'the shared PIN input must limit secondary PIN entry to six digits');
assert.ok(login.includes('admin_login_is_admin'),
  'the login flow must verify the signed-in account admin role before requesting a PIN');

assert.ok(pinGate.includes("extensions.crypt(p_pin, extensions.gen_salt('bf', 12))"),
  'the six-digit PIN must be stored with a salted bcrypt hash');
assert.ok(pinGate.includes("when v_attempts >= 5 then now() + interval '15 minutes'"),
  'five failed PIN attempts must trigger a temporary lockout');
assert.ok(pinGate.includes("auth.jwt() ->> 'session_id'"),
  'the verified PIN must be tied to the signed-in Supabase session');
assert.ok(pinGate.includes("now() + interval '8 hours'"),
  'the verified session must expire automatically');
assert.ok(pinGate.includes('admin_secondary_verified_sessions'),
  'the database role gate must authorize admins only after server-side PIN verification');
assert.equal(/aal2|amr|totp/i.test(pinGate), false,
  'the replacement role gate must not depend on TOTP or AAL2');
assert.ok(pinSqlTest.includes('another session for the same admin must remain locked'),
  'database regression test must prove PIN verification is session-scoped');
assert.ok(pinSqlTest.includes('changing the PIN must revoke other devices'),
  'database regression test must prove PIN rotation revokes other verified sessions');
assert.ok(pinSqlTest.includes('five failed attempts trigger a 15-minute account lock'),
  'database regression test must cover PIN lockout');
assert.ok(pinSqlTest.includes('20261115030000_admin_password_only_login.sql'),
  'the SQL regression test must cover the migration already present on main before applying the PIN gate');

assert.ok(settings.includes('admin_change_secondary_password'),
  'the admin account security page must support changing the secondary PIN');
assert.ok(settings.includes('currentPin') && settings.includes('newPin') && settings.includes('confirmPin'),
  'PIN changes must require the current PIN and confirmation of the new PIN');
// 2026-12-06 用户令：改登录密码时使用身份验证器动态码（当前密码+动态码双重验证，
// 服务器端校验）。登录流程仍是账号密码+二级密码，上面的登录页 MFA 禁令不变；
// 账户安全页新增身份验证器绑定与改密码入口，下面断言锁定这条新规则。
assert.ok(settings.includes('admin_own_account'),
  'the admin account security page must load the own admin account snapshot');
assert.ok(settings.includes("action: 'change_username'") && settings.includes('提醒邮件'),
  'the admin account security page must change the login username through the server function with an email notice');
assert.equal(settings.includes("'admin_change_own_username'"), false,
  'the admin account security page must not call the username-change RPC directly (the server function sends the notice email)');
assert.ok(settings.includes("invoke('admin-account'"),
  'admin password changes must go through the server-side admin-account function');
assert.ok(settings.includes('.mfa.enroll(') && settings.includes('.mfa.listFactors('),
  'the admin account security page must manage authenticator enrollment for password changes');
assert.equal(settings.includes('recoveryCodes'), false,
  'the admin account security page must not enable the TOTP recovery-code API');
assert.ok(login.includes('qz_admin_last_ident') && login.includes("'qianzhi'"),
  'admin login must default to the qianzhi account and remember the last successful account');
assert.ok(login.includes("invoke('admin-account'") && login.includes("action: 'admin_login'"),
  'admin username sign-in must go through the server-side admin-account function');
assert.equal(login.includes("rpc('resolve_login_email'"), false,
  'admin login must not call the service-role-only resolve RPC from the client');
const accountMigration = read('supabase/migrations/20261206004000_admin_account_change.sql');
assert.ok(accountMigration.includes('admin_change_own_username') && accountMigration.includes('admin_verify_secondary_password'),
  'username changes must verify the secondary PIN inside the database function');
assert.ok(accountMigration.includes('admin_revoke_other_admin_sessions'),
  'password changes must revoke other admin sessions server-side');
assert.ok(accountMigration.includes('lower(p.username::text)'),
  'username resolution must be case-insensitive so QIANZHI signs in like qianzhi');
const accountFunction = read('supabase/functions/admin-account/index.ts');
assert.ok(accountFunction.includes('my_role') && accountFunction.includes('.mfa.verify(') && accountFunction.includes('signInWithPassword'),
  'the admin-account function must verify PIN-gated admin role, authenticator code and current password');
assert.ok(accountFunction.includes('updateUserById') && accountFunction.includes('admin_revoke_other_admin_sessions'),
  'the admin-account function must update the password via the Admin API and revoke other sessions');
assert.ok(accountFunction.includes('admin_login') && accountFunction.includes('admin_resolve_login_identity') && accountFunction.includes('admin_login_is_admin'),
  'the admin-account function must resolve usernames server-side and require an admin account');
assert.ok(accountFunction.includes('change_username') && accountFunction.includes('admin_change_own_username'),
  'the admin-account function must perform username changes server-side');
assert.ok(accountFunction.includes('email-dispatch') && accountFunction.includes('security_notice') && accountFunction.includes('sendSecurityEmail'),
  'the admin-account function must email a security notice after username and password changes');
const emailDispatch = read('supabase/functions/email-dispatch/index.ts');
assert.ok(emailDispatch.includes("'admin-account'"),
  'email-dispatch must allow the admin-account source for security notices');
const meAccount = read('src/pages/MeAccount.tsx');
assert.ok(meAccount.includes('getAuthenticatorAssuranceLevel') && meAccount.includes('账户安全'),
  'the member account page must route authenticator accounts to the admin password change');
const loginPage = read('src/pages/Login.tsx');
assert.ok(loginPage.includes('getAuthenticatorAssuranceLevel') && loginPage.includes('forgotTotpNeeded'),
  'password recovery must step up with the authenticator code for enrolled accounts');
assert.ok(admin.includes("{tab === 'mySecurity' && <AdminSecondaryPassword />}"),
  'the account security tab must render the secondary PIN manager');

assert.ok(appShell.includes('if (loading) return <DelayedPageSkeleton />;'),
  'the initial auth loading state may show a skeleton');
assert.ok(appShell.includes('<AdminLogin showBack={false} onAuthenticated='),
  'the login component must stay rendered while the session awaits PIN verification');

// 2026-11-21 用户令取消 20 分钟无操作自动退出：后台不再因闲置登出。
// 下面改成反向断言，防止以后有人把闲置登出悄悄加回来。
// 手动退出（signOut）仍保留，与闲置自动退出无关。
assert.equal(admin.includes('Date.now() - lastActivity >= 20 * 60 * 1000'), false,
  'admin UI must not auto-sign-out after 20 minutes idle (cancelled 2026-11-21)');
assert.equal(admin.includes('qz_admin_idle_logout'), false,
  'admin UI must not carry the idle-logout flag anymore');
assert.ok(admin.includes('member_presence'),
  'admin UI must still report the presence heartbeat without idle sign-out');

const hardening = read('supabase/migrations/20261115020000_admin_console_security_hardening.sql');
const securityCenter = read('src/components/AdminSecurityCenter.tsx');
const adminShared = read('src/pages/admin/shared.ts');
const accountManagement = read('src/components/AdminAccountManagement.tsx');
const sensitiveActionMigration = read('supabase/migrations/20261101150500_approval_requester_context.sql');
const deleteActionIndex = accountManagement.indexOf("p_action_type: 'delete_member_account'");
assert.ok(deleteActionIndex >= 0, 'member deletion must use the protected super-admin execution RPC');
const deleteActionArgs = accountManagement.slice(deleteActionIndex, deleteActionIndex + 400);
assert.ok(deleteActionArgs.includes('p_requested_role: null'),
  'member deletion must pass NULL for p_requested_role; the database RPC rejects non-NULL delete roles');
assert.ok(sensitiveActionMigration.includes("v_target_role <> 'member' or p_requested_role is not null"),
  'the database must keep member-only deletion and reject a requested role on delete');
assert.ok(login.includes("p_method: 'admin'"), 'admin login failures must be counted without recording credentials');
assert.ok(login.includes("alog('admin_login_success'"), 'successful admin login must be audited after PIN verification');
assert.ok(hardening.includes("check (method in ('email', 'username', 'admin'))"), 'login telemetry must distinguish admin login failures');
assert.ok(hardening.includes('function public.admin_list_own_sessions()'), 'database must expose a protected session inventory RPC');
assert.ok(hardening.includes('s.user_id = auth.uid()'), 'session inventory must be restricted to the current authenticated admin');
assert.ok(hardening.includes("auth.jwt() ->> 'session_id'"), 'session inventory must identify the current session from the signed JWT');
assert.ok(hardening.includes('insert into public.admin_audit_logs (actor, action, detail)'), 'admin audit records must populate the actor column');
assert.ok(hardening.includes('revoke all on table public.admin_audit_logs from public, anon, authenticated'), 'direct client writes to audit logs must be revoked');
assert.ok(securityCenter.includes('admin_list_own_sessions') && securityCenter.includes('管理员登录设备'), 'security center must show the signed-in admin’s own sessions');
assert.ok(securityCenter.includes("signOut({ scope: 'others' })"), 'security center must retain supported revoke-other-sessions behavior');
assert.ok(adminShared.includes('Promise<boolean>') && adminShared.includes('return false'), 'audit helper must report whether the write succeeded');

const securityOverviewGuard = read('supabase/migrations/20261117000859_admin_security_overview_null_role_guard.sql');
assert.ok(securityOverviewGuard.includes("coalesce(public.my_role(), '') <> 'super_admin'"),
  'admin security overview must reject authenticated sessions whose role lookup returns NULL');
assert.ok(securityOverviewGuard.includes('revoke all on function public.admin_security_overview()'),
  'admin security overview must revoke default/public execution privileges');
assert.ok(securityOverviewGuard.includes('grant execute on function public.admin_security_overview()'),
  'admin security overview must retain authenticated RPC access with its internal super-admin guard');

// 2026-12-06 用户令：后台密码与主站密码分开。后台登录统一走
// admin-account 函数（独立密码在服务器校验，未设置时走主站密码旧路），
// 登录页不再直调 Auth；独立密码的校验/写入 RPC 只授 service_role。
assert.equal(login.includes('signInWithPassword'), false,
  'admin login must not sign in through Auth directly anymore');
assert.ok(login.includes("action: 'admin_login'") && login.includes('separate_password_set'),
  'admin login must use the server login action and read the separate-password state');
assert.ok(login.includes('后台密码') && login.includes('忘记后台密码') && login.includes('recover_admin_password'),
  'admin login must label the admin password and offer main-password recovery');
assert.ok(settings.includes('admin_login_password_status') && settings.includes("action: 'set_admin_password'"),
  'the account security page must manage the separate admin password through the server function');
assert.ok(settings.includes('后台独立密码') && settings.includes('主站登录密码'),
  'the account security page must present main-site and admin passwords as separate credentials');
assert.ok(accountFunction.includes('set_admin_password') && accountFunction.includes('recover_admin_password'),
  'the admin-account function must implement separate-password setup and recovery');
assert.ok(accountFunction.includes('generateLink') && accountFunction.includes('verifyOtp') && accountFunction.includes('admin_verify_login_password'),
  'separate-password login must verify in the database and mint the session server-side');
assert.ok(accountFunction.includes('same_as_main_password') && accountFunction.includes('admin_upsert_login_password'),
  'the admin password must be rejected when it equals the main-site password');
assert.ok(accountFunction.includes('admin_login_password_set') && accountFunction.includes('admin_login_password_recovered'),
  'separate-password setup and recovery must be audited');
const separateMigration = read('supabase/migrations/20261206020000_admin_separate_password.sql');
assert.ok(separateMigration.includes('private.admin_login_passwords') && separateMigration.includes('enable row level security'),
  'separate admin passwords must live in an RLS-protected private table');
assert.ok(separateMigration.includes("extensions.crypt(p_password, extensions.gen_salt('bf', 12))"),
  'separate admin passwords must be stored with a salted bcrypt hash');
assert.ok(separateMigration.includes('revoke all on function public.admin_verify_login_password(uuid, text) from public, anon, authenticated')
  && separateMigration.includes('grant execute on function public.admin_verify_login_password(uuid, text) to service_role'),
  'separate-password verification must be service-role only');
assert.ok(separateMigration.includes('revoke all on function public.admin_upsert_login_password(uuid, text) from public, anon, authenticated')
  && separateMigration.includes('grant execute on function public.admin_upsert_login_password(uuid, text) to service_role'),
  'separate-password storage must be service-role only');
assert.ok(separateMigration.includes("when v_attempts >= 5 then now() + interval '15 minutes'"),
  'five failed separate-password attempts must trigger a temporary lockout');
assert.ok(separateMigration.includes('admin_resolve_login_identity'),
  'admin login identifiers must resolve server-side for both usernames and emails');

console.log('Admin secondary PIN and security overview regression checks passed.');
