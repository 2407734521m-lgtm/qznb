import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
function countImportantInDir(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += countImportantInDir(full);
    else if (entry.name.endsWith('.css')) total += readFileSync(full, 'utf8').split('!important').length - 1;
  }
  return total;
}
const styles = read('../src/styles-ios26-liquid-glass.css');
const login = read('../src/pages/Login.tsx');
const loginStyles = read('../src/pages/Login.polish.css');
const loginBackdrop = read('../src/styles-liquid-backdrop.css');
const visualRules = read('../src/styles-visual-rules.css');
const homePageStyles = read('../src/pages/Home.vibe.css');
const meHubStyles = read('../src/pages/MeHub.polish.css');
const tokens = read('../src/styles-ios26-tokens.css');
const mainEntry = read('../src/main.tsx');
const wallpaper = read('../src/lib/wallpaper.ts');
const app = read('../src/App.tsx');
const home = read('../src/pages/Home.tsx');
const homeCss = read('../src/pages/Home.vibe.css');
const baseStyles = read('../src/styles.css');
const editorialStyles = read('../src/styles-editorial.css');
const compatibilityStyles = read('../src/styles-archive.css');
const dockStyles = read('../src/styles-dock-rdev.css');
const memberProfile = read('../src/pages/Member.tsx');
const quietPremiumStyles = read('../src/styles-quiet-premium.css');
const chatPolishParts = [
  'Chat.polish.core.css',
  'Chat.polish.bubbles.css',
  'Chat.polish.composer.css',
  'Chat.polish.media.css',
  'Chat.polish.wallpaper.css',
  'Chat.polish.sync.css',
  'Chat.polish.refine.css',
  'Chat.polish.tail.css',
];
const chatPolishStyles = chatPolishParts.map((f) => read(`../src/pages/${f}`)).join('\n');

function assert(condition, message) {
  if (!condition) {
    console.error(`Style contract failed: ${message}`);
    process.exitCode = 1;
  }
}

function countLiteral(source, literal) {
  return source.split(literal).length - 1;
}

assert(/--visual-bg:\s*#ffffff/.test(tokens), 'the site canvas default must stay white');
assert((tokens.match(/:root\s*\{/g) || []).length === 1, 'canonical material tokens must use one root block');
assert(tokens.includes('--visual-bg: #ffffff;') && tokens.includes('--bg: #ffffff;'), 'canonical material tokens must preserve the white default canvas');
assert(!styles.includes('--qz26-ink:'), 'component CSS must not redefine canonical material tokens');
const tokenImport = mainEntry.indexOf("import './styles-ios26-tokens.css';");
const materialImport = mainEntry.indexOf("import './styles-ios26-liquid-glass.css';");
const formImport = mainEntry.indexOf("import './styles-form-ux.css';");
assert(tokenImport >= 0 && materialImport > tokenImport && formImport > materialImport, 'material tokens must load before material components and form refinements');
assert(/html, body, #root\s*\{[^}]*background:\s*#ffffff\s*!important/s.test(styles), 'the document canvas must stay white');
assert(/\.glow\s*\{[^}]*background:\s*transparent\s*!important/s.test(styles), 'the glow layer must not cover the wallpaper');
assert(!/\.app-bg(?:\.qz-ios26-backdrop)?\s*\{[^}]*background(?:-image)?\s*:[^;]*!important/s.test(styles), 'global CSS must not override the app wallpaper layer');
assert(wallpaper.includes("return { src: '#ffffff', kind: 'grad', blur: 0, dark: 0 };"), 'fresh installs must use a white default canvas');
assert(wallpaper.includes("return { src: 'default', kind: 'img', blur: 0, dark: 0 };"), 'an explicitly saved default wallpaper must be restored');
assert(app.includes('className="app-bg qz-ios26-backdrop"') && app.includes('filter: `blur(${wp.blur}px) brightness(${100 - wp.dark}%)`'), 'the app must retain dynamic wallpaper and filter bindings');
assert((home.includes('className="vh-load-state"') || home.includes('FeedSkeleton')) && home.includes('className="vh-load-error"'), 'the homepage must expose loading and error states');
assert(home.includes('setReloadKey(value => value + 1)'), 'the homepage error state must offer a retry action');
assert(home.includes('<Link') && homeCss.includes('.vh-hero:focus-visible') && homeCss.includes('.vh-feed-row:focus-visible'), 'homepage navigation links must have visible keyboard focus');
assert(/body:has\(\.vibe-home\)\s*\{[^}]*background:\s*#ffffff\s*!important/s.test(homeCss), 'the homepage canvas must stay white');
assert(/\.vibe-home\s*\{[^}]*background:\s*#fff\s*;/s.test(homeCss), 'the signed-in homepage surface must stay pure white');
assert(!/\.vibe-home\s*\{[^}]*background:\s*#f7f8f8/s.test(homeCss), 'the homepage must not restore the retired off-white canvas');
assert(/\.vh-wall-card:hover\s*\{[^}]*transform:\s*translateY\(-2px\)/s.test(homeCss), 'homepage wall cards must have restrained desktop hover feedback');
assert(homeCss.includes('--vh-filter-selected-bg: #F5E8EB;') && homeCss.includes('background: var(--vh-filter-selected-bg);'), 'selected homepage filters must use the batch-1 soft rose surface rather than a dark block');
assert(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.vh-wall-card[\s\S]*?transition:\s*none\s*!important/s.test(homeCss), 'homepage wall motion must respect reduced-motion preferences');
assert(!/body:has\(\.vibe-home\)\s+\.app-bg[^}]*display:\s*none\s*!important/s.test(homeCss), 'the homepage must not hide the user wallpaper layer');
assert(!/\.glow\s*,\s*\.app-bg\s*\{[^}]*display:\s*none\s*!important/s.test(baseStyles), 'the base white theme must not hide the wallpaper layer');
assert(!/\.glow\s*,\s*\.app-bg\s*\{[^}]*display:\s*none\s*!important/s.test(editorialStyles), 'the editorial theme must not hide the wallpaper layer');
assert(!/\.app-bg\s*\{[^}]*filter\s*:[^;]*!important/s.test(editorialStyles), 'the editorial theme must not override user blur or brightness settings');
assert(!/body\s*\{[^}]*background(?:-image|-color)?\s*:/s.test(baseStyles), 'the base stylesheet must not reintroduce a page wallpaper');
assert(!/\.app-bg\s*\{[^}]*filter\s*:/s.test(baseStyles), 'wallpaper blur and brightness must come only from user settings');
assert(!/background\s*:\s*#071b2a|background(?:-color)?\s*:\s*#06101f/i.test(baseStyles), 'the retired deep-sea canvas must be removed');
assert(!/(?:background|background-image)\s*:/i.test(editorialStyles), 'the legacy editorial stylesheet must be layout-only');
assert(!/color-scheme\s*:\s*dark|--visual-bg\s*:\s*#171614/i.test(visualRules), 'legacy warm/dark visual tokens must not compete with canonical tokens');
assert(!login.includes("from '../assets/cow.jpg'"), 'the retired bundled cow wallpaper must not be loaded');
assert(login.includes('LEGACY_DEFAULT_BACKGROUND') && login.includes('return LEGACY_DEFAULT_BACKGROUND.test(saved) ? DEFAULT_BG : saved;'), 'legacy stock wallpaper values must migrate to white while user selections remain');
assert(login.includes('bg && <div className="login-bg"') && login.includes('setBg(c.toDataURL'), 'user-uploaded login wallpapers must remain supported');
assert(!loginBackdrop.includes('flow-bg.webp') && !loginBackdrop.includes('qz-flow-drift'), 'the retired stock flow image and animation must be removed');
function loginFlowAnimationValues(source) {
  const block = source.match(/\.login-flow\s*\{[^}]*\}/s)?.[0] || '';
  return [...block.matchAll(/animation\s*:\s*([^;]+);/g)].map(m => m[1].replace(/!important/g, '').trim());
}
assert(loginFlowAnimationValues(loginBackdrop).every(v => v === 'none') && loginFlowAnimationValues(styles).every(v => v === 'none'), 'the login backdrop must stay static with no animation');
assert(/\.login-flow\s*\{[^}]*background:\s*linear-gradient\(160deg,\s*#e9eff9/s.test(loginBackdrop), 'the default login backdrop must use the static soft gradient (2026-12-13)');
assert(/\.login-flow\s*\{[^}]*background:\s*linear-gradient\(160deg,\s*#e9eff9/s.test(styles), 'the canonical login backdrop must use the static soft gradient (2026-12-13)');
assert(/\.login-wrap\s+\.login-card\s*\{[^}]*background:\s*transparent\s*!important/s.test(loginStyles), 'the login surface must be a fullscreen form with a transparent background (2026-12-13: no card, PR #1045 void)');
assert(!/backdrop-filter:\s*blur/.test(loginStyles), 'the login surface must not use frosted-glass blur (2026-12-13: no card)');
assert(!/\.login-wrap\s+\.login-card\s*\{[^}]*background:\s*linear-gradient/s.test(loginStyles), 'the login surface must not paint a card gradient background (2026-12-13: no card)');
assert(/\.login-wrap\s+\.login-card\s*\{[^}]*border-radius:\s*0\s*!important/s.test(loginStyles), 'the login surface must have no card radius (2026-12-13: fullscreen form)');
assert((baseStyles.match(/\.gpick-head\s*\{/g) || []).length === 1, 'duplicate game-picker heading rules must be removed');
assert((baseStyles.match(/\.priv-note\s*\{/g) || []).length === 1, 'duplicate privacy-note rules must be removed');
assert(!/body:has\(\.me-hub\)[^{]*\{[^}]*background\s*:/s.test(meHubStyles), 'the personal hub must not restore a retired page background');
assert(!/body:has\(\.me-hub\)\s+\.app-bg[^}]*display\s*:\s*none/s.test(meHubStyles), 'the personal hub must not hide the shared wallpaper layer');
assert(!/body:has\(\.vibe-home\)\s+\.topnav\s*\{/s.test(homePageStyles), 'the homepage must not replace the shared glass navigation with an old theme surface');
assert(countLiteral(homeCss, 'body:has(.vibe-home) .glow { display: none !important; }') === 1, 'the homepage glow visibility rule must not be duplicated');
assert(countLiteral(homeCss, '.vibe-home .vh-member .av { border-color: var(--vh-line); }') === 1, 'the homepage member avatar border rule must not be duplicated');
assert(countLiteral(meHubStyles, '.me-hub :where(button):active:not(:disabled) { transform: none !important; }') === 1, 'the reduced-motion account button rule must not be duplicated');
assert(!/button\.pri\s*\{/.test(compatibilityStyles), 'legacy compatibility CSS must not globally repaint primary buttons');
assert(!/\.qz-rdev-dock|qz-rdev-nav|qz-ios26-liquid-dock/.test(dockStyles), 'retired rdev Dock selectors must stay removed while FloatingDock owns navigation');
assert(compatibilityStyles.includes('.gexpand') && compatibilityStyles.includes('var(--qz-ink'), 'game picker compatibility styles must use the neutral token system');
assert(memberProfile.includes('>NO. {String(locState.no)') && !memberProfile.includes('>档案 No.'), 'member numbering must not use the retired archive label');
assert(!/\.im-page(?:\.im-page)?\s*\{[^}]*background\s*:\s*#fff(?:fff)?\s*!important/s.test(quietPremiumStyles), 'global CSS must not repaint the chat wallpaper surface white (DESIGN 4.3: wallpaper selection must visibly apply)');
assert(/\.chat-shell\s+\.im-page\.im-page\s*\{[^}]*background:\s*var\(--im-wallpaper/s.test(chatPolishStyles), 'the chat wallpaper rule must outrank global layers by specificity, not stylesheet order');
assert(/\.im-profile-sheet\s*\{[^}]*--chat-day-bg:\s*#EAF0F7/s.test(chatPolishStyles), 'the white profile sheet must keep light control tokens on dark wallpapers');

/* 样式冻结（2026-12-20 审计第 8 批）：src 下全部 CSS 的 !important 总数
   不得超过本批收尾时的 6982 处；新增 !important 须先删掉等量旧项，
   并同步更新此处上限与原因。上限按合入后实测：基底 f61c228 为 6991，
   本批减 21（删 cleanup），但 live main 在此期间另有合入加 12
   （liquid-glass-utils.css），合入后实测为 6982。另：深海块与 cleanup
   覆盖层已删，不得回潮。 */
const importantTotal = countImportantInDir(srcDir);
assert(importantTotal <= 6982, `!important total must not grow past the batch-8 freeze (6982), got ${importantTotal}`);
assert(!/rgba\(20,\s*31,\s*57|rgba\(23,\s*32,\s*55|rgba\(13,\s*21,\s*40/.test(baseStyles), 'the retired deep-sea gradients must stay removed from the base stylesheet');
assert(!mainEntry.includes('styles-light-cleanup'), 'the deleted light-cleanup override layer must not be re-imported');
const chatEntry = read('../src/pages/Chat.tsx');
assert(!chatEntry.includes("import './Chat.polish.css'"), 'the deleted single chat polish file must not be imported');
assert(chatPolishParts.every((f) => chatEntry.includes(`import './${f}';`)), 'all eight split chat polish parts must be imported in order');



if (process.exitCode) process.exit(process.exitCode);
console.log('Visual contracts passed: white default canvas, preserved user wallpaper, and accessible homepage states.');

/* 一致性整改 P2-1/P2-2（2026-12-20）：品牌门禁与动效时长检查。 */
import { readdirSync as __readdir } from 'node:fs';
function __walk(dir, out = []) {
  for (const e of __readdir(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) __walk(full, out);
    else if (/\.(tsx?|css)$/.test(e.name)) out.push(full);
  }
  return out;
}
const __brandAllow = new Set(['src/lib/brand.ts', 'src/lib/__tests__/brand.test.ts']);
for (const f of __walk(srcDir)) {
  const rel = f.slice(join(dirname(fileURLToPath(import.meta.url)), '..').length + 1);
  if (__brandAllow.has(rel)) continue;
  const src = readFileSync(f, 'utf8');
  assert(!src.includes('青春档案'), `retired brand copy must not re-enter production code: ${rel} contains 青春档案 (allowed only in src/lib/brand.ts)`);
  assert(!src.includes('我们的班级档案'), `retired brand copy must not re-enter production code: ${rel} contains 我们的班级档案`);
  assert(!src.includes('把我们的青春，留在这里'), `retired banner copy must not re-enter production code: ${rel} (use DEFAULT_BANNER_TEXT from src/lib/brand.ts)`);
  assert(!src.includes('欢迎来到堯'), `retired brand copy must not re-enter production code: ${rel} contains 欢迎来到堯`);
}
function __maxMotionMs(source) {
  let max = 0;
  for (const m of source.matchAll(/(?:animation|transition)[^;{}]*;/g)) {
    for (const v of m[0].matchAll(/(\d*\.?\d+)(ms|s)\b/g)) {
      max = Math.max(max, v[2] === 's' ? parseFloat(v[1]) * 1000 : parseFloat(v[1]));
    }
  }
  return max;
}
// 核心交互样式：动效时长上限 640ms（装饰特效，DESIGN §6）；420ms 为岛过渡禁词。
// 范围不含 fx4/fx5/liquid-glass 等效果库与环境氛围动画（另行分批收敛）。
for (const f of ['../src/styles-motion-polish.css', '../src/styles.css', '../src/styles-form-ux.css', '../src/styles-motion-premium.css', '../src/pages/Chat.polish.composer.css', '../src/pages/Chat.polish.core.css', '../src/pages/Chat.polish.bubbles.css']) {
  const src = read(f);
  assert(!__maxMotionMs(src) || __maxMotionMs(src) <= 640, `motion duration in ${f} must not exceed the 640ms decorative cap (DESIGN §6), got ${__maxMotionMs(src)}ms`);
  assert(!src.includes('420ms'), `420ms is banned in ${f} (island transition literal; use <=320ms)`);
}
