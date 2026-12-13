/**
 * Dock 拖动（2026-12-13 用户令加）：纯函数部分。
 * Dock 默认底部中央（position: fixed、left/right 0、margin auto）；拖动只改
 * 一个 translate 偏移量，不动居中布局。偏移量存 localStorage，刷新/重进保留。
 */

export interface DockOffset {
  dx: number;
  dy: number;
}

/** 按住移动超过这个距离才算拖动，否则是点按/长按。 */
export const DOCK_DRAG_THRESHOLD_PX = 8;

/** localStorage 键：Dock 相对默认位置的偏移。 */
export const DOCK_OFFSET_STORAGE_KEY = 'ca_dock_offset';

/** Dock 自身尺寸（与 FloatingDock 的内联样式一致）。 */
export const DOCK_HEIGHT_PX = 56;
export const DOCK_BOTTOM_PX = 16;
/** 拖动后 Dock 与屏幕边缘至少留的距离。 */
export const DOCK_EDGE_MARGIN_PX = 8;

/** Dock 宽度（与 FloatingDock 的 min(360px, 100vw-24px) 一致）。 */
export function dockWidthFor(viewportWidth: number): number {
  return Math.min(360, viewportWidth - 24);
}

const clampAxis = (value: number, min: number, max: number): number => {
  if (!Number.isFinite(value)) return 0;
  if (min > max) return 0;
  return Math.min(max, Math.max(min, value));
};

/**
 * 把偏移量夹在屏幕内：Dock 默认居中，左右不超出屏幕、上下留在安全区内。
 * safeBottomPx/safeTopPx 是 env(safe-area-inset-*)，JS 读不到时传 0（保守：
 * 只保证 Dock 不出屏，不保证贴到安全区边缘）。
 */
export function clampDockOffset(
  offset: DockOffset,
  viewportWidth: number,
  viewportHeight: number,
  dockWidth: number,
  dockHeight: number,
  safeBottomPx = 0,
  safeTopPx = 0,
): DockOffset {
  const left = (viewportWidth - dockWidth) / 2;
  const top = viewportHeight - DOCK_BOTTOM_PX - safeBottomPx - dockHeight;
  return {
    dx: clampAxis(offset.dx, DOCK_EDGE_MARGIN_PX - left, viewportWidth - DOCK_EDGE_MARGIN_PX - (left + dockWidth)),
    dy: clampAxis(offset.dy, safeTopPx + DOCK_EDGE_MARGIN_PX - top, viewportHeight - DOCK_EDGE_MARGIN_PX - (top + dockHeight)),
  };
}

/** 移动距离是否超过拖动阈值（点按/长按与拖动的分界）。 */
export function hasDraggedBeyondThreshold(startX: number, startY: number, x: number, y: number): boolean {
  return Math.hypot(x - startX, y - startY) > DOCK_DRAG_THRESHOLD_PX;
}

/** 解析存的偏移量：坏掉/缺字段/非数字一律回默认 {0, 0}，不抛错。 */
export function parseDockOffset(raw: string | null | undefined): DockOffset {
  if (!raw) return { dx: 0, dy: 0 };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { dx: 0, dy: 0 };
    const { dx, dy } = parsed as { dx?: unknown; dy?: unknown };
    return {
      dx: typeof dx === 'number' && Number.isFinite(dx) ? dx : 0,
      dy: typeof dy === 'number' && Number.isFinite(dy) ? dy : 0,
    };
  } catch {
    return { dx: 0, dy: 0 };
  }
}
