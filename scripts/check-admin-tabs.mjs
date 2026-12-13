// 轻量一致性检查：后台页签注册表五处（+ 命令面板别名）id 集合必须一致。
// 用法：node scripts/check-admin-tabs.mjs
// 不一致时非零退出并打印缺失/多余项。
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const admin = read('../src/pages/Admin.tsx');
const navigation = read('../src/lib/adminNavigation.ts');
const workspace = read('../src/components/AdminWorkspace.tsx');

function block(source, start, end) {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`找不到起始标记：${start}`);
  const to = source.indexOf(end, from + start.length);
  if (to < 0) throw new Error(`找不到结束标记：${end}`);
  return source.slice(from, to);
}

function keysOfObject(source, start, end, indent) {
  const text = block(source, start, end);
  const re = new RegExp(`^${indent}([A-Za-z0-9_]+):`, 'gm');
  return [...text.matchAll(re)].map((m) => m[1]);
}

// TABS_ALL：['id', '中文名', 是否仅超管]
const tabsText = block(admin, 'const TABS_ALL', '];');
const tabsAll = [...tabsText.matchAll(/\['([A-Za-z0-9_]+)',/g)].map((m) => m[1]);

// ADMIN_NAV_GROUPS：每个分组的 ids: [...]
const navText = block(navigation, 'export const ADMIN_NAV_GROUPS', '] as const;');
const navGroups = [...navText.matchAll(/ids:\s*\[([\s\S]*?)\]/g)]
  .flatMap((m) => [...m[1].matchAll(/'([A-Za-z0-9_]+)'/g)].map((x) => x[1]));

// ICON_PATHS：对象键（另有 menu/star/search 等非页签图标，见 NON_TAB_ICONS）
const iconPaths = keysOfObject(workspace, 'export const ICON_PATHS', '\n};', '  ');

// descriptionFor 内的 descriptions 对象键
const descriptions = keysOfObject(
  workspace,
  'const descriptions: Record<string, string> = {',
  '\n  };',
  '    ',
);

// ADMIN_TAB_SHORT_LABELS 对象键
const shortLabels = keysOfObject(navigation, 'export const ADMIN_TAB_SHORT_LABELS', '\n};', '  ');

// TAB_ALIASES：命令面板搜索关键词对象键
const aliases = keysOfObject(workspace, 'const TAB_ALIASES', '\n};', '  ');

// ICON_PATHS 里不属于页签的通用图标（侧栏/命令面板用），不在五处集合里比对。
const NON_TAB_ICONS = new Set([
  'menu', 'star', 'search', 'logout', 'chevron', 'close', 'panel', 'external',
]);

function setOf(list) {
  return new Set(list);
}

function diff(a, b) {
  return [...a].filter((x) => !b.has(x));
}

let failed = false;
function fail(message) {
  console.error(`check-admin-tabs 失败：${message}`);
  failed = true;
}

function checkDuplicates(name, list) {
  const seen = new Set();
  const dupes = new Set();
  for (const id of list) {
    if (seen.has(id)) dupes.add(id);
    seen.add(id);
  }
  if (dupes.size) fail(`${name} 有重复 id：${[...dupes].sort().join(', ')}`);
}

checkDuplicates('TABS_ALL', tabsAll);
checkDuplicates('ADMIN_NAV_GROUPS', navGroups);

const tabs = setOf(tabsAll);
const nav = setOf(navGroups);
const icons = setOf(iconPaths);
const descs = setOf(descriptions);
const shorts = setOf(shortLabels);
const aliasSet = setOf(aliases);

// 五处集合（ICON_PATHS 先去掉已知非页签图标）必须完全一致。
const tabIcons = new Set([...icons].filter((id) => !NON_TAB_ICONS.has(id)));
const sets = {
  TABS_ALL: tabs,
  ADMIN_NAV_GROUPS: nav,
  ICON_PATHS: tabIcons,
  descriptionFor: descs,
  SHORT_LABELS: shorts,
  TAB_ALIASES: aliasSet,
};
for (const [name, set] of Object.entries(sets)) {
  const missing = diff(tabs, set);
  const extra = diff(set, tabs);
  if (missing.length) fail(`${name} 缺少：${missing.sort().join(', ')}`);
  if (extra.length) fail(`${name} 多余：${extra.sort().join(', ')}`);
}

if (failed) {
  console.error(`TABS_ALL 共 ${tabs.size} 个页签；各处数量：` +
    Object.entries(sets).map(([name, set]) => `${name}=${set.size}`).join('，'));
  process.exit(1);
}

console.log(`check-admin-tabs 通过：${tabs.size} 个页签，` +
  'TABS_ALL / ADMIN_NAV_GROUPS / ICON_PATHS / descriptionFor / SHORT_LABELS / TAB_ALIASES 六处一致。');
