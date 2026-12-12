import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const page = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'download.html'),
  'utf8',
);

test('manual update entry exists in the Me settings card and is App-only', () => {
  // 入口行：与“下载记录”同一套 lx-me-row 样式，放在“记录与设置”卡里。
  assert.match(page, /id="lxCheckUpdate"/);
  assert.match(page, /检查更新/);
  assert.match(page, /当前版本 v' \+ appVer\.name/);
  // 只在 App 内渲染：必须同时有 MusicDL 下载桥、能读到 UA 里的版本号、手动检查钩子。
  assert.match(page, /canManualUpdate = inApp && !!appVer/);
  assert.match(page, /typeof window\.MusicDL\.downloadUpdate === 'function'/);
  assert.match(page, /typeof window\.__musicdlManualUpdateCheck === 'function'/);
  // 浏览器里没有原生弹窗，也不许用 alert。
  assert.doesNotMatch(page, /[^a-zA-Z]alert\s*\(/);
});

test('manual check reports all three outcomes in the in-page dialog', () => {
  assert.match(page, /window\.__musicdlManualUpdateCheck = function \(\) \{ checkAppUpdate\(true\); \}/);
  assert.match(page, /showManualUpdateResult\('已是最新版'/);
  assert.match(page, /showManualUpdateResult\('检查失败'/);
  assert.match(page, /没查到新版本信息，请检查网络后重试/);
  // 手动点按绕过之前点过的“忽略”；自动检查仍受忽略标记约束。
  assert.match(page, /if \(!manual && !forced\)/);
  // 手动结果弹窗复用站内更新弹窗，忽略按钮只在有新版时出现。
  assert.match(page, /function showManualUpdateResult\(title, versions, notes\)/);
});

test('automatic check on launch stays silent when up to date or unreachable', () => {
  assert.match(page, /checkAppUpdate\(\);/);
  // 已是最新 / 查不到时，只有手动才弹结果窗；自动一律静默。
  assert.match(page, /if \(latestCode <= current\.code\) \{\s*if \(manual\) showManualUpdateResult\('已是最新版'/);
  assert.match(page, /if \(manual\) showManualUpdateResult\('检查失败'/);
});
