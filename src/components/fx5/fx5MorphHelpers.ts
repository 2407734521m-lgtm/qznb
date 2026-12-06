/**
 * fx5 419 MorphModalPro（变形弹窗 Pro）纯函数层：共享元素变形的几何 / 插值 / 时序。
 * 全部无副作用、不碰 DOM，供 MorphModalPro 组件与单测共用。
 *
 * 变形模型（FLIP 式）：弹窗卡片布局始终是居中目标 rect，动画只用
 * transform（translate + scaleX/scaleY，transform-origin 取卡片中心）把卡片
 * 视觉上压回触发元素 rect，再弹簧插值回 identity；border-radius 同步插值
 * （变形插值允许项），内容在变形后段淡入，避免非等比缩放拉变形文字。
 * 动画只动 transform / opacity / filter + border-radius 插值，不动布局尺寸。
 *
 * 与既有效果的区别（重复处理）：
 * - 138 SpringModal（fx3Dialog2 springOrigin/springOffset）：只取触发点中心，
 *   卡片以该点为原点 scale 0.9→1 长出，不匹配触发元素的位置/尺寸/圆角。
 *   419 在其上升级为真共享元素变形（rect 对 rect）；无可用触发 rect 时
 *   原样回退 138，138 的纯函数与弹簧参数继续复用、不改。
 * - 130 MorphingDialog（layoutId 共享布局）：触发端与浮层须同树共用 layoutId，
 *   只服务成员详情一处；全站弹窗由 dialog.tsx 队列命令式打开、触发元素不在
 *   同一 React 树里，无法用 layoutId，故 419 走「入队时量 rect + FLIP 插值」，
 *   130 保留不动。
 *
 * 减弱动效口径：只减弱幅度（起始 rect 向目标收拢）与速度（时长缩短、过冲减小），
 * 不整卡静止。变形时长硬封顶 420ms。
 */

export interface MorphRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MorphSize {
  width: number;
  height: number;
}

export interface MorphTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

/** 变形时长硬封顶（ms）：打开/关闭任何一程都不得超过。 */
export const MORPH_MAX_MS = 420;
export const MORPH_OPEN_MS = 380;
export const MORPH_EXIT_MS = 300;
export const MORPH_OPEN_REDUCED_MS = 240;
export const MORPH_EXIT_REDUCED_MS = 200;
/** 内容淡入起点（变形进度 0..1）：前半段只变形卡面，后半段内容淡入。 */
export const MORPH_CONTENT_FADE_START = 0.5;
/** 弹窗卡片目标圆角（与 dialog.tsx cardStyle 的 18 一致）。 */
export const MORPH_CARD_RADIUS = 18;
/** 触发元素最小可用边长（px）：更小的目标变形无意义，走 138 回退。 */
export const MORPH_MIN_TRIGGER_PX = 16;

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(finite(value, min), min), Math.max(min, max));
}
function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/* ---------- 时序（封顶 420ms） ---------- */

/** 把任意请求时长钳进 [80, 420]ms；非有限输入回落打开时长。 */
export function clampMorphDurationMs(ms: number): number {
  if (!Number.isFinite(ms)) return MORPH_OPEN_MS;
  return Math.round(clamp(ms, 80, MORPH_MAX_MS));
}

export type MorphPhase = 'open' | 'exit';

/** 变形时长：打开 380 / 关闭 300，reduced-motion 缩短但仍完整变形。 */
export function morphDurationMs(phase: MorphPhase, reduced = false): number {
  const base = phase === 'exit'
    ? (reduced ? MORPH_EXIT_REDUCED_MS : MORPH_EXIT_MS)
    : (reduced ? MORPH_OPEN_REDUCED_MS : MORPH_OPEN_MS);
  return clampMorphDurationMs(base);
}

/**
 * 变形过渡：时长型弹簧（duration 保证 ≤420ms 内收尾，bounce 给弹簧过冲感）。
 * reduced-motion 减小过冲，不停用。
 */
export function morphTransition(phase: MorphPhase, reduced = false) {
  return {
    type: 'spring' as const,
    duration: morphDurationMs(phase, reduced) / 1000,
    bounce: reduced ? 0.08 : 0.16,
  };
}

/** 内容淡入过渡：打开时延迟到变形后段，关闭时立刻淡出（不陪卡面缩回）。 */
export function morphContentTransition(phase: MorphPhase, reduced = false) {
  if (phase === 'exit') {
    return { duration: 0.1, delay: 0, ease: [0.22, 1, 0.36, 1] as const };
  }
  return {
    duration: reduced ? 0.14 : 0.2,
    delay: reduced ? 0.06 : 0.16,
    ease: [0.22, 1, 0.36, 1] as const,
  };
}

/* ---------- 目标 rect ---------- */

/**
 * 卡片在视口居中时的目标 rect（与 overlay flex 居中一致）。
 * 卡片大于视口时 flex 仍以视口中心对齐（上下等量溢出），故 left/top 允许为负，
 * 保证中心换算正确；蒙层 padding 四边对称，不影响中心。
 */
export function centeredTargetRect(card: MorphSize, viewport: MorphSize): MorphRect {
  const vw = Math.max(0, finite(viewport.width, 0));
  const vh = Math.max(0, finite(viewport.height, 0));
  const w = Math.max(1, finite(card.width, 1));
  const h = Math.max(1, finite(card.height, 1));
  return {
    left: (vw - w) / 2,
    top: (vh - h) / 2,
    width: w,
    height: h,
  };
}

/**
 * 首帧估算卡片尺寸（量到真实 offsetWidth 前用，与 dialog.tsx 既有估算同口径）：
 * 宽取 min(400, vw-40) 且不低于 200，高取 220。布局量测后会被真实尺寸取代。
 */
export function estimateDialogSize(viewport: MorphSize): MorphSize {
  const vw = Math.max(0, finite(viewport.width, 0));
  return { width: Math.min(400, Math.max(200, vw - 40)), height: 220 };
}

export function rectCenter(rect: MorphRect): { x: number; y: number } {
  return {
    x: finite(rect.left, 0) + finite(rect.width, 0) / 2,
    y: finite(rect.top, 0) + finite(rect.height, 0) / 2,
  };
}

/* ---------- 触发 rect 可用性 ---------- */

/**
 * 触发 rect 是否可用于变形：尺寸有限且 ≥16px、与视口相交、中心在视口
 * 扩展边距内、面积不占满视口（近全屏元素变形无意义）。异常输入一律 false。
 */
export function isUsableTriggerRect(
  rect: MorphRect | null | undefined,
  viewport: MorphSize,
): rect is MorphRect {
  if (!rect) return false;
  const vw = finite(viewport.width, 0);
  const vh = finite(viewport.height, 0);
  if (vw <= 0 || vh <= 0) return false;
  const { left, top, width, height } = rect;
  if (![left, top, width, height].every(Number.isFinite)) return false;
  if (width < MORPH_MIN_TRIGGER_PX || height < MORPH_MIN_TRIGGER_PX) return false;
  if (width * height >= vw * vh * 0.9) return false;
  if (left + width <= 0 || top + height <= 0 || left >= vw || top >= vh) return false;
  const c = rectCenter(rect);
  return c.x >= -40 && c.x <= vw + 40 && c.y >= -40 && c.y <= vh + 40;
}

/**
 * 是否值得变形：触发 rect 可用，且与目标 rect 有足够差异
 * （位置/尺寸都几乎相同时变形看不出来，直接走 138 弹簧更干净）。
 */
export function morphEligible(
  from: MorphRect | null | undefined,
  to: MorphRect,
  viewport: MorphSize,
): boolean {
  if (!isUsableTriggerRect(from, viewport)) return false;
  const t = morphTransform(from, to);
  const scaleNear = t.scaleX >= 0.9 && t.scaleX <= 1.1 && t.scaleY >= 0.9 && t.scaleY <= 1.1;
  const dist = Math.hypot(t.x, t.y);
  return !(scaleNear && dist < 28);
}

/* ---------- 变形几何与插值 ---------- */

/**
 * FLIP 变换：把目标 rect 的卡片视觉压到 from rect 处
 * （transform-origin 取中心：位移 = 两 rect 中心差，缩放 = 尺寸比，钳制防极端值）。
 */
export function morphTransform(from: MorphRect, to: MorphRect): MorphTransform {
  const toW = Math.max(1, finite(to.width, 1));
  const toH = Math.max(1, finite(to.height, 1));
  const fc = rectCenter(from);
  const tc = rectCenter(to);
  return {
    x: round1(fc.x - tc.x),
    y: round1(fc.y - tc.y),
    scaleX: round1(clamp(finite(from.width, toW) / toW, 0.08, 1.8) * 1000) / 1000,
    scaleY: round1(clamp(finite(from.height, toH) / toH, 0.08, 1.8) * 1000) / 1000,
  };
}

export function lerp(a: number, b: number, t: number): number {
  const u = clamp(t, 0, 1);
  return finite(a, 0) + (finite(b, 0) - finite(a, 0)) * u;
}

export function lerpRect(from: MorphRect, to: MorphRect, t: number): MorphRect {
  return {
    left: lerp(from.left, to.left, t),
    top: lerp(from.top, to.top, t),
    width: lerp(from.width, to.width, t),
    height: lerp(from.height, to.height, t),
  };
}

/** 内容不透明度（变形进度 t）：前半段为 0，后半段 smoothstep 淡入到 1。 */
export function contentOpacityAt(t: number): number {
  const u = clamp((clamp(t, 0, 1) - MORPH_CONTENT_FADE_START) / (1 - MORPH_CONTENT_FADE_START), 0, 1);
  return u * u * (3 - 2 * u);
}

export interface MorphFrame {
  rect: MorphRect;
  transform: MorphTransform;
  radius: number;
  contentOpacity: number;
}

/**
 * 变形某一进度帧的完整状态（供单测与需要手动插值的调用方）：
 * rect 线性插值、transform 由插值 rect 对目标换算、圆角同步插值、内容后段淡入。
 */
export function interpolateMorph(
  from: MorphRect,
  to: MorphRect,
  t: number,
  fromRadius = MORPH_CARD_RADIUS,
  toRadius = MORPH_CARD_RADIUS,
): MorphFrame {
  const u = clamp(t, 0, 1);
  const rect = lerpRect(from, to, u);
  return {
    rect,
    transform: morphTransform(rect, to),
    radius: round1(lerp(fromRadius, toRadius, u)),
    contentOpacity: contentOpacityAt(u),
  };
}

/** reduced-motion 起始 rect：向目标收拢 blend 比例，位移与缩放幅度同步减弱。 */
export function reducedMorphFrom(from: MorphRect, to: MorphRect, blend = 0.55): MorphRect {
  return lerpRect(from, to, clamp(blend, 0, 1));
}

/* ---------- 圆角 ---------- */

/**
 * 解析计算样式圆角（px / % / 数字）为 px 值：% 按 rect 短边换算，
 * 结果钳到 [0, 短边/2]（胶囊按钮的 999px 落到半高）；解析失败回落卡片圆角。
 */
export function parseRadiusPx(
  value: string | number | null | undefined,
  rect?: MorphRect | null,
  fallback = MORPH_CARD_RADIUS,
): number {
  const maxR = rect && Number.isFinite(rect.width) && Number.isFinite(rect.height)
    ? Math.min(rect.width, rect.height) / 2
    : 999;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? clamp(value, 0, maxR) : fallback;
  }
  if (typeof value !== 'string') return fallback;
  const m = value.trim().match(/^(-?\d+(?:\.\d+)?)(px|%)?/);
  if (!m) return fallback;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return fallback;
  const px = m[2] === '%' ? (n / 100) * Math.min(rect?.width ?? 0, rect?.height ?? 0) : n;
  return clamp(px, 0, maxR);
}

/**
 * 起始圆角（元素空间）：卡片被 scale 压缩时，视觉圆角 ≈ 元素圆角 × 缩放，
 * 故按平均缩放反算，让起始帧视觉上贴合触发元素圆角；钳到 [10, 56] 防极端。
 */
export function morphStartRadius(triggerRadius: number, transform: MorphTransform): number {
  const avg = Math.max(0.08, (finite(transform.scaleX, 1) + finite(transform.scaleY, 1)) / 2);
  return round1(clamp(finite(triggerRadius, MORPH_CARD_RADIUS) / avg, 10, 56));
}

/* ---------- 关闭方向决策 ---------- */

export type MorphExitDecision =
  | { mode: 'morph'; from: MorphRect }
  | { mode: 'fallback' };

/**
 * 关闭时收回方向：触发元素关闭瞬间实测 rect 仍可用且值得变形 → 反向收回该 rect；
 * 元素已卸载/不可见（liveFrom 为 null）或 rect 不可用 → 回退 138 弹簧收起。
 */
export function resolveMorphExit(
  liveFrom: MorphRect | null | undefined,
  to: MorphRect,
  viewport: MorphSize,
): MorphExitDecision {
  if (liveFrom && morphEligible(liveFrom, to, viewport)) {
    return { mode: 'morph', from: liveFrom };
  }
  return { mode: 'fallback' };
}
