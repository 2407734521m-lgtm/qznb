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

// ---- 第二批：SPlayer 组件代码真正移植后的覆盖 ----

test('SPlayer QR state machine: exact tip texts, 1s poll, 802 avatar overlay, 803 auto-regenerate', () => {
  // LoginQRCode.vue 的 qrCodeTip 原文
  assert.match(html, /800: '二维码过期，即将重试'/);
  assert.match(html, /801: '请打开云音乐 APP 扫码登录'/);
  assert.match(html, /802: '扫描成功，请在客户端确认登录'/);
  assert.match(html, /803: '登录成功'/);
  assert.match(html, /function checkQrStatus\(\)/);
  assert.match(html, /setInterval\(checkQrStatus, 1000\)/);
  // 802 浮层：头像 + 昵称，二维码变暗虚化
  assert.match(html, /id="qrLoginData"/);
  assert.match(html, /id="qrLoginAvatar"/);
  assert.match(html, /id="qrLoginName"/);
  assert.match(html, /qr-success/);
  assert.match(html, /opacity:0\.5; filter:blur\(4px\)/);
  // 803 无凭证：报错并自动换一张，不是只让用户手动点
  assert.match(html, /登录出错，请重试，正在换一张二维码/);
  // 切后台暂停轮询（SPlayer pause prop 的本站实现）
  assert.match(html, /visibilitychange/);
  assert.match(html, /function pauseQrPoll\(\)/);
  assert.match(html, /function resumeQrPoll\(\)/);
});

test('SPlayer SongCard quality colors and VIP/EP privilege tags', () => {
  assert.match(html, /function splayerQualityColor\(q\)/);
  assert.match(html, /Hi-Res\|高清臻音\|无损\|\^SQ\$/);
  assert.match(html, /q-warning/);
  assert.match(html, /q-info/);
  assert.match(html, /q-primary/);
  // fee=1 → VIP，fee=4 → EP（SPlayer 的 free===1/4）
  assert.match(html, /Number\(t\.fee\) === 1/);
  assert.match(html, /Number\(t\.fee\) === 4/);
  assert.match(html, /ep-badge/);
  assert.match(html, /EP<\/span>/);
  // 音质徽标与来源徽标是两个独立 tag
  assert.match(html, /quality-tag/);
});

test('SPlayer DownloadModal: compliance notice, quality radios, batch count text', () => {
  assert.match(html, /请知悉：本站仅支持从官方途径合法合规下载歌曲/);
  assert.match(html, /严格按你账号的权限提供/);
  assert.match(html, /name="downloadQuality"/);
  for (const value of ['standard', 'exhigh', 'lossless', 'hires', 'jymaster']) {
    assert.match(html, new RegExp(`value="${value}"`));
  }
  assert.match(html, /如果歌曲没有对应的音质，将自动下载最高可用音质/);
  assert.match(html, /已选择 .* 首歌曲，将添加到下载队列/);
});

test('SPlayer downloading list: header, sort priority, retry/remove, empty state', () => {
  assert.match(html, /id="downloadTasks"/);
  assert.match(html, /id="downloadTaskList"/);
  assert.match(html, /暂无正在下载的任务/);
  assert.match(html, /function downloadTaskPriority\(st\)/);
  assert.match(html, /function renderDownloadTasks\(\)/);
  assert.match(html, /function refreshDownloadTasks\(\)/);
  assert.match(html, /data-task-retry/);
  assert.match(html, /data-task-remove/);
  assert.match(html, /等待下载…/);
  assert.match(html, /已触发下载/);
  assert.match(html, /下载失败/);
  // 不编造下载进度百分比
  assert.doesNotMatch(html, /downloadTaskProgress|taskProgress%/);
});

test('SPlayer theme modes: light/dark/auto with live system follow', () => {
  assert.match(html, /THEME_MODES = \['light', 'dark', 'auto'\]/);
  assert.match(html, /function themeResolved\(\)/);
  assert.match(html, /function cycleTheme\(\)/);
  assert.match(html, /跟随系统/);
  assert.match(html, /addEventListener\('change', onSystemThemeChange\)/);
});

test('AGPL-3.0 compliance files name the SPlayer version and commit', () => {
  const license = readFileSync(new URL('../SPLAYER-LICENSE.txt', import.meta.url), 'utf8');
  assert.match(license, /GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.match(license, /Version 3, 19 November 2007/);
  const notice = readFileSync(new URL('../NOTICE.md', import.meta.url), 'utf8');
  assert.match(notice, /imsyy\/SPlayer/);
  assert.match(notice, /3\.1\.1/);
  assert.match(notice, /40d9ec6/);
  assert.match(notice, /SPLAYER-LICENSE\.txt/);
  assert.match(notice, /AGPL-3\.0/);
});
