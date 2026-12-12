import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import worker from '../worker/index.mjs';

const html = readFileSync(new URL('../public/download.html', import.meta.url), 'utf8');

test('one-click login card exists at the top with status, chips and bind entry', () => {
  assert.match(html, /id="oneClickCard"/);
  assert.match(html, /id="oneClickBtn"/);
  assert.match(html, /一键登录/);
  assert.match(html, /id="oneClickStatus"/);
  assert.match(html, /id="oneClickProviders"/);
  assert.match(html, /id="oneClickBindBtn"/);
  assert.match(html, /data-oneclick-state/);
});

test('one-click state machine covers every login state with an explicit notice', () => {
  assert.match(html, /function oneClickLogin\(/);
  assert.match(html, /function oneClickState\(/);
  assert.match(html, /function renderOneClick\(/);
  // a/b：没本站账号 / 有账号没登录——两条路都给，不猜
  assert.match(html, /还没有本站账号？先去注册（QQ 邮箱验证）/);
  assert.match(html, /有账号就直接登录本站/);
  // c：第一次绑定，只弹一次码
  assert.match(html, /第一次要扫一次码绑一下/);
  assert.match(html, /oneClickBindPromptShown/);
  // d：过期给重新绑定入口
  assert.match(html, /登录过期了，重新扫码绑一次/);
  assert.match(html, /neteaseExpired/);
  // e：已登录显示已绑平台，不再弹码
  assert.match(html, /已登录：/);
  // 本站刚登完自动尝试一次一键登录（不自动弹码）
  assert.match(html, /oneClickAutoAfterSiteLogin/);
  assert.match(html, /oneClickLogin\(\{ auto: true \}\)/);
});

test('one-click login uses the site account, never QQ Connect', () => {
  assert.doesNotMatch(html, /QQ互联/);
  assert.doesNotMatch(html, /qqConnect/i);
  assert.doesNotMatch(html, /qqLogin/i);
  assert.match(html, /本站账号登，不是 QQ 登录/);
});

test('no native dialogs anywhere on the download page', () => {
  assert.doesNotMatch(html, /\b(?:alert|confirm|prompt)\s*\(/);
});

test('SPlayer-style track rows keep source, quality, trial and shared badges', () => {
  assert.match(html, /src-badge/);
  assert.match(html, /sourceLabel/);
  assert.match(html, /试听30秒/);
  assert.match(html, /共享/);
  assert.match(html, /track-cover/);
});

test('batch download only covers NetEase full tracks, never other sources', () => {
  assert.match(html, /id="batchBar"/);
  assert.match(html, /id="batchDownloadBtn"/);
  assert.match(html, /批量下载所选/);
  assert.match(html, /function batchDownloadSelected\(\)/);
  assert.match(html, /function batchSelectAllNetease\(\)/);
  assert.match(html, /batchNeteaseTracks/);
  assert.match(html, /批量下载仅下网易云完整版/);
  assert.match(html, /isNonNeteaseTrack/);
});

test('light/dark toggle follows the SPlayer theme pattern with pure CSS', () => {
  assert.match(html, /id="themeBtn"/);
  assert.match(html, /data-theme="dark"/);
  assert.match(html, /qz_musicdl_theme_v1/);
  assert.match(html, /function applyTheme\(/);
});

test('download page inline JavaScript remains syntactically valid', () => {
  const scripts = Array.from(html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi), match => match[1])
    .filter(source => source.trim());
  assert.ok(scripts.length > 0, 'expected at least one inline script');
  scripts.forEach(source => assert.doesNotThrow(() => new vm.Script(source)));
});

test('aggregate search stays behind the site-account gate', async () => {
  const response = await worker.fetch(
    new Request('https://radio.qianzhi.pw/api/dl/aggregate-search?keywords=test'),
    {},
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: 'SITE_LOGIN_REQUIRED',
    siteLoggedIn: false,
  });
});
