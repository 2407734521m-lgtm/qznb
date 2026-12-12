import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../public/download.html', import.meta.url), 'utf8');

test('browser auth: one-click login in App opens system-browser auth instead of the site gate modal', () => {
  assert.match(html, /function oneClickLogin\(/);
  // needs-site 分支：App 内且有 openAuth 桥时走浏览器授权
  assert.match(html, /typeof window\.MusicDL\.openAuth === 'function'/);
  assert.match(html, /window\.__qzAuthPending = true/);
  assert.match(html, /已打开浏览器授权，完成后自动回到 App；如果没回来，再点一次一键登录。/);
  assert.match(html, /window\.MusicDL\.openAuth\(\)/);
  // 授权分支 return 在网页版落点之前；网页版（无 openAuth）不再弹 #siteGateModal，
  // 改为切到“我的”页、打开本站登录弹窗并聚焦（见 focusSiteLogin）；
  // App 内其余路径仍保留弹框（inApp 守卫）。
  const pendingAt = html.indexOf('window.__qzAuthPending = true');
  const focusAt = html.indexOf('focusSiteLogin()', pendingAt);
  assert.ok(pendingAt > 0 && focusAt > pendingAt, 'openAuth branch must return before the web focusSiteLogin fallback');
  assert.match(html, /function focusSiteLogin\(\)/);
  assert.match(html, /if \(inApp\) showSiteGatePopup\(\)/);
});

test('me profile: login form lives in a modal, me view shows an avatar header', () => {
  // 我的页不再直接摆登录表单：siteCard 里只有头像头图容器
  assert.doesNotMatch(html, /<h2>本站账号登录<\/h2>/);
  // 登录弹窗与头像头图
  assert.match(html, /id="siteLoginModal"/);
  assert.match(html, /id="siteLoginBox"/);
  assert.match(html, /id="siteLoginTitle">本站账号登录</);
  assert.match(html, /me-profile-avatar/);
  assert.match(html, /登录\/注册/);
  assert.match(html, /点头像登录本站账号/);
  // 表单渲染进弹窗（siteLoginBox），头像头图渲染进 siteBox
  assert.match(html, /function renderSiteLoggedOut\([\s\S]*?siteLoginBox[\s\S]*?siteIdent/);
  // focusSiteLogin：切到“我的”页 + 打开弹窗
  assert.match(html, /function focusSiteLogin\(\) \{[\s\S]*?openSiteLoginModal\(\)/);
  // 登录成功关弹窗；“我有账号，去登录”开弹窗
  assert.match(html, /function renderSiteLoggedIn\(\) \{[\s\S]*?closeSiteLoginModal\(\)/);
  assert.match(html, /\$\('gateLoginBtn'\)\.addEventListener\('click', function \(\) \{ hideSiteGatePopup\(\); openSiteLoginModal\(\); \}\)/);
});

function loadLoginModalHandlers() {
  const openMatch = html.match(/function openSiteLoginModal\(\) \{[\s\S]*?\n  \}/);
  const closeMatch = html.match(/function closeSiteLoginModal\(\) \{[\s\S]*?\n  \}/);
  const focusMatch = html.match(/function focusSiteLogin\(\) \{[\s\S]*?\n  \}/);
  assert.ok(openMatch && closeMatch && focusMatch, 'expected login modal handlers in download.html');
  assert.ok(!focusMatch[0].includes('scrollIntoView'), 'focusSiteLogin must not scroll to the old card');
  assert.ok(focusMatch[0].includes('openSiteLoginModal()'), 'focusSiteLogin must open the login modal');
  const calls = { dockClicked: 0, focused: 0, classes: new Set() };
  const modal = { classList: { add(c) { calls.classes.add(c); }, remove(c) { calls.classes.delete(c); } } };
  const ident = { focus() { calls.focused += 1; } };
  const sandbox = {
    $: (id) => (id === 'siteLoginModal' ? modal : id === 'siteIdent' ? ident : null),
    document: { querySelector: (sel) => (sel.includes('data-view="me"') ? { click() { calls.dockClicked += 1; } } : null) },
  };
  vm.createContext(sandbox);
  vm.runInContext(openMatch[0] + '\n' + closeMatch[0] + '\n' + focusMatch[0], sandbox);
  return { sandbox, calls };
}

test('login modal handlers: focusSiteLogin switches to me, opens the modal and focuses the input', () => {
  const { sandbox, calls } = loadLoginModalHandlers();
  sandbox.focusSiteLogin();
  assert.equal(calls.dockClicked, 1);
  assert.ok(calls.classes.has('open'));
  assert.equal(calls.focused, 1);
  sandbox.closeSiteLoginModal();
  assert.ok(!calls.classes.has('open'));
});

test('browser auth: __qzSetSiteSession only accepts while auth is pending', () => {
  assert.match(html, /window\.__qzSetSiteSession = function \(sessionJsonString\)/);
  assert.match(html, /if \(!window\.__qzAuthPending\) return;/);
  // 两个 token 都得是非空字符串，否则忽略
  assert.match(html, /typeof sess\.access_token !== 'string' \|\| !sess\.access_token/);
  assert.match(html, /typeof sess\.refresh_token !== 'string' \|\| !sess\.refresh_token/);
  // 存会话、清 pending、刷新登录态
  assert.match(html, /expires_at: Date\.now\(\) \+ \(Number\(sess\.expires_in\) \|\| 3600\) \* 1000/);
  assert.match(html, /user_id: \(sess\.user && sess\.user\.id\) \|\| ''/);
  assert.match(html, /window\.__qzAuthPending = false;\n    siteAuthLost = false;\n    renderSiteLoggedIn\(\);\n    checkLogin\(\);/);
  assert.match(html, /已通过浏览器授权登录本站账号。/);
});

test('browser auth: __qzAuthError maps all four failure kinds to plain text', () => {
  assert.match(html, /window\.__qzAuthError = function \(kind\)/);
  assert.match(html, /if \(kind === 'denied'\) text = '已拒绝授权，点一键登录可以再试一次。'/);
  assert.match(html, /else if \(kind === 'expired'\) text = '授权过期了，请重新点一键登录。'/);
  assert.match(html, /else if \(kind === 'state'\) text = '校验没通过，请重新点一键登录。'/);
  assert.match(html, /var text = '授权没完成，点一键登录可以再试一次。'/);
});

test('browser auth: the page never builds the authorize URL and never touches tokens in a URL', () => {
  // openAuth 无参：授权 URL（PKCE 参数）由原生拼，页面只调桥
  assert.match(html, /window\.MusicDL\.openAuth\(\)/);
  assert.doesNotMatch(html, /code_verifier/);
  assert.doesNotMatch(html, /code_challenge/);
  assert.doesNotMatch(html, /auth\/authorize/);
  assert.doesNotMatch(html, /access_token.*authorize|authorize.*access_token/);
});

test('browser auth: register entry still goes to the main site', () => {
  assert.match(html, /\$\('gateRegisterBtn'\)\.addEventListener\('click', function \(\) \{ window\.location\.href = 'https:\/\/qianzhi\.pw\/'; \}\)/);
});

// ---- 行为测试：只取两个回调的源码，在 vm 里跑 ----

function loadAuthHandlers() {
  const match = html.match(/window\.__qzSetSiteSession = function[\s\S]*?window\.__qzAuthError = function[\s\S]*?\n  \};/);
  assert.ok(match, 'expected browser-auth handlers in download.html');
  const calls = { saved: null, status: '', rendered: 0, checked: 0 };
  const sandbox = {
    window: {},
    siteAuthLost: false,
    saveSiteSession(s) { calls.saved = s; },
    renderSiteLoggedIn() { calls.rendered += 1; },
    checkLogin() { calls.checked += 1; },
    setOneClickStatus(text) { calls.status = text; },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(match[0], sandbox);
  return { sandbox, calls };
}

test('browser auth handlers: pending guard, bad input and error texts actually behave', () => {
  const { sandbox, calls } = loadAuthHandlers();
  const valid = JSON.stringify({
    access_token: 'at-1', refresh_token: 'rt-1', expires_in: 7200,
    user: { id: 'u-1', email: 'a@qq.com' },
  });

  // 无 pending：有效会话也不接受
  sandbox.window.__qzSetSiteSession(valid);
  assert.equal(calls.saved, null);
  assert.equal(calls.rendered, 0);

  // 有 pending：解析失败静默忽略，不弹框不抛错
  sandbox.window.__qzAuthPending = true;
  assert.doesNotThrow(() => sandbox.window.__qzSetSiteSession('{bad json'));
  assert.equal(calls.saved, null);
  assert.equal(sandbox.window.__qzAuthPending, true);

  // 有 pending：缺 refresh_token 忽略
  sandbox.window.__qzSetSiteSession(JSON.stringify({ access_token: 'at-1' }));
  assert.equal(calls.saved, null);

  // 有 pending：有效会话存入，expires_at 按 expires_in 算，pending 清掉
  const before = Date.now();
  sandbox.window.__qzSetSiteSession(valid);
  assert.equal(sandbox.window.__qzAuthPending, false);
  assert.equal(calls.saved.access_token, 'at-1');
  assert.equal(calls.saved.refresh_token, 'rt-1');
  assert.equal(calls.saved.user_id, 'u-1');
  assert.equal(calls.saved.label, '');
  assert.ok(calls.saved.expires_at >= before + 7200 * 1000);
  assert.ok(calls.saved.expires_at <= Date.now() + 7200 * 1000);
  assert.equal(calls.rendered, 1);
  assert.equal(calls.checked, 1);
  assert.equal(calls.status, '已通过浏览器授权登录本站账号。');

  // 错误映射四种
  const cases = {
    denied: '已拒绝授权，点一键登录可以再试一次。',
    expired: '授权过期了，请重新点一键登录。',
    state: '校验没通过，请重新点一键登录。',
    somethingElse: '授权没完成，点一键登录可以再试一次。',
  };
  for (const [kind, text] of Object.entries(cases)) {
    sandbox.window.__qzAuthPending = true;
    sandbox.window.__qzAuthError(kind);
    assert.equal(sandbox.window.__qzAuthPending, false);
    assert.equal(calls.status, text);
  }
});
