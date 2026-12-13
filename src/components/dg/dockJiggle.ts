// Dock 抖动换位（uibrik Jiggle Grid 移植，只取交互思路，不拷代码）：
// https://github.com/Malay146/uibrik（components/jiggle-grid/jiggle-grid.tsx，
// MIT，Copyright (c) 2026 uibrik，署名见 THIRD_PARTY_NOTICES.md）。
// 取的是这套手感：长按/点入口进编辑模式 → 图标左右摇晃 → 拖一个、其余
// 弹簧让位 → 松手换位、顺序立即存下。不要它的网格布局（Dock 是 4 栏横排）、
// 不要删除功能（4 栏固定）、不要 Tailwind、不要 Motion 包（本站用
// framer-motion；抖动走纯 CSS 关键帧，换位弹簧走 framer-motion Reorder，
// 不引新包、不双开动画引擎）。
//
// 防卡教训（PR #1065 撤掉的根因，实测）：拖动过程里每 pointermove 一次
// setState 会让整个 Shell 重渲染、切栏变卡。所以这里的拖动只在“换位”
// 那一刻才提交一次顺序（Reorder 的 onReorder 只在跨位时触发）；拖动中
// 的跟随位置只走 motion 值/DOM，不经过 React state。

/** 顺序存本机 localStorage 的键（只存本机，不走账号）。 */
export const DOCK_JIGGLE_STORAGE_KEY = 'qz-dock-order-v1';

/** 抖动幅度（度），与 Jiggle Grid 的 jiggle=2 一致。 */
export const DOCK_JIGGLE_ANGLE_DEG = 2;

/** 默认栏位顺序（App.tsx 的 TABS 的 `to`），与 TABS 保持一致。 */
export const DEFAULT_DOCK_ORDER = ['/home', '/explore', '/friends', '/me'];

/**
 * 把一个顺序解析成合法顺序：只留已知栏、去重、缺的按默认顺序补到后面。
 * 存坏了（不是数组、含未知栏、缺栏）也永远能回到一个可用的顺序。
 */
export function resolveDockOrder(order: unknown, knownIds: string[] = DEFAULT_DOCK_ORDER): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  if (Array.isArray(order)) {
    for (const id of order) {
      if (typeof id === 'string' && knownIds.includes(id) && !seen.has(id)) {
        seen.add(id);
        next.push(id);
      }
    }
  }
  for (const id of knownIds) {
    if (!seen.has(id)) {
      seen.add(id);
      next.push(id);
    }
  }
  return next;
}

/** 解析存下来的原始字符串（坏 JSON 也回默认顺序）。 */
export function parseDockOrder(raw: string | null, knownIds: string[] = DEFAULT_DOCK_ORDER): string[] {
  if (!raw) return [...knownIds];
  try {
    return resolveDockOrder(JSON.parse(raw), knownIds);
  } catch {
    return [...knownIds];
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** 读本机存的顺序（读不到/坏了回默认顺序）。 */
export function loadDockOrder(
  knownIds: string[] = DEFAULT_DOCK_ORDER,
  storage: Pick<Storage, 'getItem'> | null = safeStorage(),
): string[] {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(DOCK_JIGGLE_STORAGE_KEY) ?? null;
  } catch {
    raw = null;
  }
  return parseDockOrder(raw, knownIds);
}

/** 存顺序到本机（存失败静默忽略，不挡换位）。 */
export function saveDockOrder(
  order: string[],
  storage: Pick<Storage, 'setItem'> | null = safeStorage(),
): void {
  try {
    storage?.setItem(DOCK_JIGGLE_STORAGE_KEY, JSON.stringify(order));
  } catch {
    /* storage unavailable */
  }
}

/** 移动一栏：把 from 位置的栏挪到 to 位置（与 Jiggle Grid 的 splice 换位一致）。 */
export function moveDockTab(order: string[], from: number, to: number): string[] {
  if (from < 0 || from >= order.length || to < 0 || to >= order.length || from === to) return [...order];
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * 每栏抖动的相位种子（与 Jiggle Grid 一样按 id 散开，栏与栏永不同步）。
 * 注意不用只看首字符的种子：4 栏的 id 都以 '/' 开头，只看首字符会撞相位。
 */
export function jigglePhaseFor(id: string): { angleDeg: number; durationMs: number; delayMs: number } {
  let seed = 0;
  for (let i = 0; i < id.length; i++) seed = (seed * 37 + id.charCodeAt(i) * 13) % 100;
  return {
    angleDeg: DOCK_JIGGLE_ANGLE_DEG,
    durationMs: Math.round((0.24 + (seed % 7) * 0.012) * 1000),
    delayMs: Math.round(-(seed % 10) * 0.05 * 1000),
  };
}
