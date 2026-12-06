// fx3 弹窗通知组（第三轮批次2）：130 MorphingDialog / 138 SpringModal / 139 ToastStack 的纯函数与共享参数。
// 动画只动 transform / opacity / filter；reduced-motion 只减弱幅度，不停用。

/** 全站弹窗统一弹簧（138）：DialogHost / MorphingDialog / Popover 共用这一套，不再各写各的。 */
export const MODAL_SPRING = { type: 'spring' as const, stiffness: 380, damping: 28, mass: 0.8 };
/** reduced-motion 版：更硬、更少过冲，幅度减弱但弹簧手感保留。 */
export const MODAL_SPRING_REDUCED = { type: 'spring' as const, stiffness: 520, damping: 40, mass: 0.8 };

export interface TriggerPoint { x: number; y: number }
export interface SizeLike { width: number; height: number }

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export interface SpringOriginResult {
  /** transform-origin 横向百分比（相对卡片自身，已钳制） */
  xPct: number;
  /** transform-origin 纵向百分比（相对卡片自身，已钳制） */
  yPct: number;
  /** 可直接喂给 style.transformOrigin 的字符串 */
  css: string;
}

/**
 * 弹簧缩放原点（138 纯函数）：卡片在视口中居中时，把触发点换算成卡片内的
 * transform-origin 百分比，让弹窗像从触发元素处长出来。
 * 无触发点 / 输入异常时回落到卡片中心（50% 50%），永不产生 NaN。
 */
export function springOrigin(
  trigger: TriggerPoint | null | undefined,
  card: SizeLike,
  viewport: SizeLike,
): SpringOriginResult {
  const vw = Math.max(0, finite(viewport.width, 0));
  const vh = Math.max(0, finite(viewport.height, 0));
  const w = Math.max(1, finite(card.width, 1));
  const h = Math.max(1, finite(card.height, 1));
  if (!trigger || !Number.isFinite(trigger.x) || !Number.isFinite(trigger.y) || vw <= 0 || vh <= 0) {
    return { xPct: 50, yPct: 50, css: '50% 50%' };
  }
  // 卡片 flex 居中：布局左上角 = 视口中心 - 卡片半宽高（钳到不小于 0）
  const left = Math.max(0, (vw - w) / 2);
  const top = Math.max(0, (vh - h) / 2);
  const xPct = clamp(((trigger.x - left) / w) * 100, 4, 96);
  const yPct = clamp(((trigger.y - top) / h) * 100, 4, 96);
  return { xPct, yPct, css: `${xPct}% ${yPct}%` };
}

/**
 * 入场位移（138 纯函数）：从触发点方向带一点位移进入，与缩放原点一起卖「从触发点长出」。
 * 位移只取触发点偏离视口中心的 8%，并钳制在 ±max 内；无触发点时为 0。
 */
export function springOffset(
  trigger: TriggerPoint | null | undefined,
  viewport: SizeLike,
  max = 28,
): { x: number; y: number } {
  const vw = Math.max(0, finite(viewport.width, 0));
  const vh = Math.max(0, finite(viewport.height, 0));
  const m = Math.max(0, finite(max, 28));
  if (!trigger || !Number.isFinite(trigger.x) || !Number.isFinite(trigger.y) || vw <= 0 || vh <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: Math.round(clamp((trigger.x - vw / 2) * 0.08, -m, m)),
    y: Math.round(clamp((trigger.y - vh / 2) * 0.08, -m, m)),
  };
}

/** 变形卡宽度（130 纯函数）：桌面封顶 420，手机留 8vw 边距，窄到极端也不低于 260。 */
export function morphCardWidth(viewportWidth: number): number {
  const vw = Math.max(0, finite(viewportWidth, 0));
  if (vw <= 0) return 420;
  return Math.round(clamp(vw * 0.92, 260, 420));
}

/** 变形过渡（130）：常规走全站弹窗弹簧；reduced-motion 换硬弹簧（幅度减弱、不断动画）。 */
export function morphTransition(reduceMotion: boolean) {
  return reduceMotion ? MODAL_SPRING_REDUCED : MODAL_SPRING;
}

/** 通知堆叠上限（139）：最多同时露 3 条，其余排队等前面的走。 */
export const TOAST_VISIBLE_MAX = 3;

/** 把任意 visibleToasts 配置钳到 [1, TOAST_VISIBLE_MAX] 的整数（139 纯函数）。 */
export function clampVisibleToasts(value: number): number {
  const n = Math.round(finite(value, TOAST_VISIBLE_MAX));
  return clamp(n, 1, TOAST_VISIBLE_MAX);
}

export interface ToastOffsets {
  offset: { bottom: number };
  mobileOffset: { bottom: string };
}

/**
 * 通知底部偏移（139 纯函数）：桌面离底 20px；手机抬到 Dock 之上
 * （Dock 底边距 16px + 高度约 64px + 间隙，取 96px）并叠加安全区。
 */
export function toastOffsets(): ToastOffsets {
  return {
    offset: { bottom: 20 },
    mobileOffset: { bottom: 'calc(96px + env(safe-area-inset-bottom))' },
  };
}

export type ToastDotKind = 'success' | 'error' | 'info' | 'warning';

/** 方向 A 状态色点 class（139 纯函数）：未知类型回落 info 点。 */
export function toastDotClass(kind: string): string {
  const k: ToastDotKind = kind === 'success' || kind === 'error' || kind === 'warning' ? kind : 'info';
  return `fx3-toast-dot fx3-toast-dot-${k}`;
}
