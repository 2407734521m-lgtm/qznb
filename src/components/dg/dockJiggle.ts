// Dock 抖动换位：交互思路来自两处（只取思路，不拷代码）：
// ① uibrik Jiggle Grid：https://github.com/Malay146/uibrik
//    （components/jiggle-grid/jiggle-grid.tsx，MIT，Copyright (c) 2026 uibrik，
//    署名见 THIRD_PARTY_NOTICES.md）——进编辑模式 → 图标摇晃 → 拖一个、
//    其余弹簧让位 → 松手换位、顺序立即存下。
// ② domvybe liquid dock：https://github.com/UlviShabanbayli/domvybe-liquid-dock
//    （MIT，署名见 THIRD_PARTY_NOTICES.md；教程 https://domvybe.com/library/liquid-dock/）
//    ——拖拽按压判定：鼠标移 6px 就算拖；手指按住不动 320ms 再拖，320ms 前横移
//    超过 8px 就取消拖；图标抬出玻璃层、按静止位置算落点、松手回弹。只取这套
//    按压判定与落点思路，不搬它的玻璃、不搬 shader、不引新依赖、不搬 Tailwind。
//    不要它的网格布局（Dock 是 4 栏横排）、不要删除功能（4 栏固定）。
//
// 换位弹簧走本站已有的 framer-motion（motion value + animate），抖动走纯 CSS
// 关键帧，不引新包、不双开动画引擎。之前用的 framer-motion Reorder 已撤掉：
// 它在触屏上迟钝——换位要速度非零才触发、拖到一半停住松手会弹回原位，
// 且拖动跟随只走 motion 值、不经过 React state（PR #1065 的教训：每
// pointermove 一次 setState 会让整个 Shell 重渲染、切栏变卡）。
//
// 防卡教训（PR #1065 撤掉的根因，实测）：拖动过程里每 pointermove 一次
// setState 会让整个 Shell 重渲染、切栏变卡。所以这里的拖动只在“落位”
// 那一刻才提交一次顺序；拖动中的跟随与让位只走 motion value/DOM，
// 不经过 React state。

/** 顺序存本机 localStorage 的键（只存本机，不走账号）。 */
export const DOCK_JIGGLE_STORAGE_KEY = 'qz-dock-order-v1';

/** domvybe 按压判定：鼠标移这么多 px 就算拖。 */
export const DOCK_DRAG_MOUSE_START_PX = 6;
/** domvybe 按压判定：手指按住不动这么久（ms）再拖。 */
export const DOCK_DRAG_TOUCH_HOLD_MS = 320;
/** domvybe 按压判定：320ms 前横移超过这么多 px 就取消拖（那是划过放大/点按）。 */
export const DOCK_DRAG_TOUCH_CANCEL_PX = 8;
/** 拖起来的图标抬高这么多 px（只动视觉，不管落点，落点只看横向）。 */
export const DOCK_DRAG_LIFT_PX = 8;
/** 拖起来的图标放大到这么多倍。 */
export const DOCK_DRAG_LIFT_SCALE = 1.12;

/**
 * 按横向位置算落点（domvybe 的 updateGap 思路：按静止位置算，不靠速度）：
 * slotCenters 是 Dock 四个槽位的静止中心（固定不动，不随拖动变）；
 * 返回离被拖图标中心最近的槽位下标（0..slotCenters.length-1）。
 * 用最近槽位而不是“过了几个中心”：图标中心过两个槽中点才算进了下一槽，
 * 拖到哪、停住、松手都按这个位置落，不会因速度归零弹回。
 */
export function dropIndexForX(pointerCenterX: number, slotCenters: number[]): number {
  let best = 0;
  for (let i = 1; i < slotCenters.length; i++) {
    if (Math.abs(slotCenters[i] - pointerCenterX) < Math.abs(slotCenters[best] - pointerCenterX)) best = i;
  }
  return best;
}

/** 把被拖图标中心夹在 Dock 两端栏的中心之间，拖不出 Dock 边缘。 */
export function clampDragCenterX(centerX: number, firstCenter: number, lastCenter: number): number {
  return Math.min(Math.max(centerX, firstCenter), lastCenter);
}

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
