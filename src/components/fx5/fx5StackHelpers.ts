// fx5 堆叠组纯函数（第五轮批次1）：421 ToastPhysics 通知物理弹性 / 452 StickyStackPro 时间线粘性叠卡。
// 全部纯函数、无副作用：组件只消费这里算出的缓动字符串 / transform / opacity 数值。
// 动画只动 transform / opacity；reduced-motion 只减弱幅度与速度，不整卡静止。

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** 把任意数值夹到 [0, 1]，非有限值按 0 处理。 */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* ================= 421 ToastPhysics：弹簧物理 ================= */

export interface SpringParams {
  /** 刚度 k：越大回弹越快 */
  stiffness: number;
  /** 阻尼 c：越大过冲越小 */
  damping: number;
  /** 质量 m */
  mass: number;
}

export interface SpringState {
  /** 当前位置（进度口径：0 = 起点，1 = 目标） */
  x: number;
  /** 当前速度（进度/秒） */
  v: number;
}

/** 弹簧参数封顶：超出范围的参数一律夹回，保证模拟永不发散、过冲有界。 */
export const SPRING_LIMITS = {
  stiffness: { min: 40, max: 600 },
  damping: { min: 4, max: 80 },
  mass: { min: 0.4, max: 3 },
} as const;

/** 把任意弹簧参数夹到安全范围（非有限值回落到进场弹簧）。 */
export function clampSpringParams(params: SpringParams): SpringParams {
  return {
    stiffness: clamp(finite(params.stiffness, 320), SPRING_LIMITS.stiffness.min, SPRING_LIMITS.stiffness.max),
    damping: clamp(finite(params.damping, 17), SPRING_LIMITS.damping.min, SPRING_LIMITS.damping.max),
    mass: clamp(finite(params.mass, 1), SPRING_LIMITS.mass.min, SPRING_LIMITS.mass.max),
  };
}

/** 单步步长封顶（秒）：帧率抖动 / 切后台回来时不让积分一步跳飞。 */
export const SPRING_MAX_DT_SEC = 1 / 30;

/**
 * 弹簧单步积分（半隐式欧拉）：a = (-k(x-target) - c·v) / m，先更新速度再更新位置，
 * 对刚性弹簧比显式欧拉稳定得多。dt 夹到 [0, SPRING_MAX_DT_SEC]。
 */
export function stepSpring(state: SpringState, target: number, params: SpringParams, dtSec: number): SpringState {
  const p = clampSpringParams(params);
  const dt = clamp(finite(dtSec, 0), 0, SPRING_MAX_DT_SEC);
  const x = finite(state.x, 0);
  const v = finite(state.v, 0);
  const t = finite(target, 1);
  if (dt <= 0) return { x, v };
  const accel = (-p.stiffness * (x - t) - p.damping * v) / p.mass;
  const nextV = v + accel * dt;
  return { x: x + nextV * dt, v: nextV };
}

export interface SpringSample {
  tMs: number;
  /** 进度值：0 起点、1 目标，过冲时 > 1 */
  value: number;
}

export interface SpringSimulation {
  samples: SpringSample[];
  /** 落定时刻（ms）：此后进度与目标的偏差保持在容差内；未落定则为封顶时长 */
  settleMs: number;
  /** 过冲比例：峰值进度 - 1（0 表示无过冲） */
  overshoot: number;
  peakValue: number;
}

/** 模拟时长封顶（ms）：再慢的弹簧也只模拟到这里，缓动曲线在尾部补到 1。 */
export const SPRING_DURATION_CAP_MS = 1200;
const SPRING_SUBSTEP_SEC = 1 / 240;
const SPRING_SETTLE_EPS = 0.0015;
const SPRING_SETTLE_VELOCITY = 0.02;

/**
 * 离线模拟一条 0→1 的弹簧曲线：240Hz 子步积分、约 60Hz 采样。
 * 落定判定：连续 6 个采样点都满足 |x-1| < eps 且 |v| < 阈值。
 */
export function simulateSpring(params: SpringParams, options?: { durationCapMs?: number }): SpringSimulation {
  const p = clampSpringParams(params);
  const capMs = clamp(finite(options?.durationCapMs ?? SPRING_DURATION_CAP_MS, SPRING_DURATION_CAP_MS), 60, SPRING_DURATION_CAP_MS);
  const totalSteps = Math.round((capMs / 1000) / SPRING_SUBSTEP_SEC);
  const sampleEvery = 4; // 240Hz / 4 ≈ 60Hz 采样
  const samples: SpringSample[] = [{ tMs: 0, value: 0 }];
  let state: SpringState = { x: 0, v: 0 };
  let peakValue = 0;
  let settleMs = capMs;
  let calmSamples = 0;
  for (let step = 1; step <= totalSteps; step += 1) {
    state = stepSpring(state, 1, p, SPRING_SUBSTEP_SEC);
    peakValue = Math.max(peakValue, state.x);
    if (step % sampleEvery !== 0) continue;
    const tMs = Math.round(step * SPRING_SUBSTEP_SEC * 1000);
    samples.push({ tMs, value: state.x });
    if (Math.abs(state.x - 1) < SPRING_SETTLE_EPS && Math.abs(state.v) < SPRING_SETTLE_VELOCITY) {
      calmSamples += 1;
      if (calmSamples >= 6 && settleMs === capMs) settleMs = tMs;
    } else {
      calmSamples = 0;
    }
  }
  return { samples, settleMs, overshoot: Math.max(0, peakValue - 1), peakValue };
}

/** linear() 缓动采样点封顶：点再多浏览器解析也无收益，25 点足够还原过冲波形。 */
export const SPRING_EASING_MAX_POINTS = 25;
/** 缓动进度值封顶：过冲再大也夹住，防止 toast 飞出屏幕。 */
export const SPRING_EASING_VALUE_MAX = 1.4;
export const SPRING_EASING_VALUE_MIN = -0.05;

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * 把弹簧曲线烘焙成 CSS linear() 缓动字符串：真实积分采样（含过冲波形），
 * 而不是手写贝塞尔猜的弹跳。采样点抽稀到封顶数、必含峰值点、时间严格递增、
 * 首点 0 / 末点 1，保证任何弹簧参数下输出合法。
 */
export function springLinearEasing(params: SpringParams, durationMs: number): string {
  const duration = clamp(finite(durationMs, 560), 60, SPRING_DURATION_CAP_MS);
  const { samples } = simulateSpring(params, { durationCapMs: duration });
  // 抽稀：均匀取样 + 峰值点，确保过冲峰不被抽掉；抽完再硬封顶一次。
  const picked = new Map<number, SpringSample>();
  const stride = Math.max(1, Math.ceil(samples.length / (SPRING_EASING_MAX_POINTS - 2)));
  samples.forEach((sample, index) => {
    if (index % stride === 0) picked.set(index, sample);
  });
  let peakIndex = 0;
  samples.forEach((sample, index) => {
    if (sample.value > (samples[peakIndex]?.value ?? -Infinity)) peakIndex = index;
  });
  const peak = samples[peakIndex];
  if (peak) picked.set(peakIndex, peak);
  let points = [...picked.values()].sort((a, b) => a.tMs - b.tMs);
  if (points.length > SPRING_EASING_MAX_POINTS) {
    const keep = new Set<number>([0, points.length - 1]);
    const step = (points.length - 1) / (SPRING_EASING_MAX_POINTS - 1);
    for (let i = 1; i < SPRING_EASING_MAX_POINTS - 1; i += 1) keep.add(Math.round(i * step));
    const peakPoint = points.reduce((best, point) => (point.value > best.value ? point : best), points[0] as SpringSample);
    points = points.filter((point, index) => keep.has(index) || point === peakPoint);
  }
  const parts: string[] = ['0'];
  let lastPct = 0;
  for (const point of points) {
    if (point.tMs <= 0) continue;
    const pct = roundTo((point.tMs / duration) * 100, 1);
    if (pct <= lastPct || pct >= 100) continue;
    lastPct = pct;
    const value = roundTo(clamp(point.value, SPRING_EASING_VALUE_MIN, SPRING_EASING_VALUE_MAX), 3);
    parts.push(`${value} ${pct}%`);
  }
  parts.push('1');
  return `linear(${parts.join(', ')})`;
}

export type ToastSpringKind = 'enter' | 'yield' | 'squash';

/**
 * Toast 三种弹簧（421）：
 * - enter 新 toast 入场：ζ≈0.48，过冲约 18%，冲过落点再弹回；
 * - yield 旧 toast 被顶起让位：ζ≈0.61，过冲约 9%，更软更沉；
 * - squash 入场挤压形变：ζ≈0.41，形变幅度小、回弹干脆。
 * reduced-motion 换 ζ≈0.7 的硬弹簧：过冲压到约 5%，动画保留、幅度减弱。
 */
export function toastSpringParams(kind: ToastSpringKind, reduce = false): SpringParams {
  if (reduce) {
    if (kind === 'yield') return { stiffness: 360, damping: 30, mass: 1 };
    if (kind === 'squash') return { stiffness: 460, damping: 30, mass: 0.9 };
    return { stiffness: 420, damping: 29, mass: 1 };
  }
  if (kind === 'yield') return { stiffness: 240, damping: 19, mass: 1 };
  if (kind === 'squash') return { stiffness: 380, damping: 15, mass: 0.9 };
  return { stiffness: 320, damping: 17, mass: 1 };
}

/** 各弹簧的动画时长（ms）：让位比入场慢一点，读作「被顶起的沉重感」。 */
export function toastSpringDurationMs(kind: ToastSpringKind, reduce = false): number {
  if (reduce) return kind === 'yield' ? 480 : 420;
  if (kind === 'yield') return 640;
  if (kind === 'squash') return 480;
  return 560;
}

/** linear() 不可用时的贝塞尔兜底：back-out 过冲曲线，方向与弹簧一致。 */
export function springBezierFallback(kind: ToastSpringKind, reduce = false): string {
  if (reduce) return 'cubic-bezier(0.3, 1.12, 0.5, 1)';
  if (kind === 'yield') return 'cubic-bezier(0.3, 1.3, 0.6, 1)';
  return 'cubic-bezier(0.34, 1.45, 0.64, 1)';
}

/** 按浏览器能力选缓动：支持 linear() 用真实弹簧曲线，否则用贝塞尔兜底。 */
export function toastSpringEasing(kind: ToastSpringKind, reduce: boolean, linearSupported: boolean): string {
  if (!linearSupported) return springBezierFallback(kind, reduce);
  return springLinearEasing(toastSpringParams(kind, reduce), toastSpringDurationMs(kind, reduce));
}

/**
 * 离场坠落（421）：加速 ease-in 模拟重力，时长比入场短——掉下去比弹上来快。
 * reduced-motion 同样坠落，只缩短时长、减弱加速度。
 */
export function toastExitTiming(reduce = false): { durationMs: number; easing: string } {
  return reduce
    ? { durationMs: 240, easing: 'cubic-bezier(0.5, 0.1, 0.8, 0.45)' }
    : { durationMs: 300, easing: 'cubic-bezier(0.55, 0.06, 0.85, 0.4)' };
}

/** 入场挤压形变幅度封顶：横向拉伸 / 纵向压缩都不超过约 7%。 */
export const SQUASH_MAX_X = 1.045;
export const SQUASH_MIN_X = 0.99;
export const SQUASH_MAX_Y = 1.03;
export const SQUASH_MIN_Y = 0.92;

/**
 * 挤压形变映射（421）：弹簧进度 p（0→1，可过冲）→ 独立 scale 属性的横/纵缩放。
 * p=0 时纵向压扁、横向摊开（落地挤压）；过冲时纵向拉长、横向收窄（回弹拉伸）。
 * 结果双向封顶，任何 p（含异常值）都不会把 toast 压变形。
 */
export function squashScale(progress: number, reduce = false): { sx: number; sy: number } {
  const p = clamp(finite(progress, 1), -0.2, 1.5);
  const ampY = reduce ? 0.03 : 0.07;
  const ampX = reduce ? 0.015 : 0.035;
  return {
    sx: clamp(1 + (1 - p) * ampX, SQUASH_MIN_X, SQUASH_MAX_X),
    sy: clamp(1 - (1 - p) * ampY, SQUASH_MIN_Y, SQUASH_MAX_Y),
  };
}

/** 挤压弹簧是否落定：位置与速度都进容差即可收尾清样式。 */
export function squashSettled(state: SpringState): boolean {
  return Math.abs(finite(state.x, 1) - 1) < 0.002 && Math.abs(finite(state.v, 0)) < 0.02;
}

/* ================= 452 StickyStackPro：时间线粘性叠卡 ================= */

/** 年份粘性标题顶边（px）：大标题吸顶条 44px + 8px 间距（安全区由 CSS calc 叠加）。 */
export const STICKY_HEAD_TOP_PX = 52;
/** 第一张卡的粘性顶边（px）：年份标题底边（52 + 36 高）之下留 8px。 */
export const STICKY_CARD_BASE_PX = 96;
/** 每深一层露出的顶部条带高度。 */
export const STICKY_PEEK_PX = 7;
export const STICKY_PEEK_REDUCED_PX = 4;
/** 顶边偏移封顶层数：更深的卡与第 5 层同顶边整张盖住，避免偏移无限累积。 */
export const STICKY_MAX_DEPTH = 5;
/** 超高卡判定线：卡高超过视口 70% 就退出粘性，防长内容被后卡遮挡。 */
export const STICKY_VIEWPORT_RATIO = 0.7;
/** 卡高与视口的判定余量：顶边到视口底还要再留这么多。 */
export const STICKY_FIT_MARGIN_PX = 12;

/** 第 depth 张卡（同一年内序号）的粘性顶边（px）：逐张下移一条 peek，封顶后同顶边。 */
export function stickyTopOffsetPx(depth: number, reduce = false): number {
  const d = Math.min(Math.max(0, Math.floor(finite(depth, 0)) || 0), STICKY_MAX_DEPTH);
  return STICKY_CARD_BASE_PX + d * (reduce ? STICKY_PEEK_REDUCED_PX : STICKY_PEEK_PX);
}

/**
 * 被盖进度：scrollY 到达「卡顶抵达粘性顶边」处为 0，再滚动一整张卡高为 1
 * （后卡顶上来整张盖住）。itemDocTop 为卡前哨兵的文档绝对位置（粘性卡自身 rect 粘住后会冻结，不能测）。
 */
export function stickyCoverProgress(scrollY: number, itemDocTop: number, itemHeight: number, topPx: number): number {
  if (!Number.isFinite(scrollY) || !Number.isFinite(itemDocTop) || !Number.isFinite(itemHeight) || itemHeight <= 0) return 0;
  return clamp01((scrollY - (itemDocTop - topPx)) / itemHeight);
}

export interface StickyCoverStyle {
  scale: number;
  y: number;
  opacity: number;
  /** 变暗遮罩不透明度（0 = 不暗）：只动 opacity 的压暗层，莓红电影感压暗 */
  dim: number;
}

/** 被盖样式封顶：缩放不低于 0.94、压暗不超过 0.16、透明度不低于 0.9。 */
export const STICKY_SCALE_MIN = 0.94;
export const STICKY_SCALE_MIN_REDUCED = 0.97;
export const STICKY_DIM_MAX = 0.16;
export const STICKY_DIM_MAX_REDUCED = 0.08;
export const STICKY_OPACITY_MIN = 0.9;
export const STICKY_OPACITY_MIN_REDUCED = 0.95;
export const STICKY_LIFT_PX = 6;
export const STICKY_LIFT_REDUCED_PX = 3;

/**
 * 前卡被后卡覆盖进度 progress（0=刚粘住，1=被整张盖住）→ 缩放 / 上移 / 变淡 / 压暗。
 * 只动 transform / opacity；进度先走 smoothstep 让中段更顺、两头更稳。
 * reduce 时幅度减半以上但仍有可见变化（不整卡静止）。
 */
export function stickyCoverStyle(progress: number, reduce = false): StickyCoverStyle {
  const p = clamp01(progress);
  const eased = p * p * (3 - 2 * p);
  const scaleMin = reduce ? STICKY_SCALE_MIN_REDUCED : STICKY_SCALE_MIN;
  const dimMax = reduce ? STICKY_DIM_MAX_REDUCED : STICKY_DIM_MAX;
  const opacityMin = reduce ? STICKY_OPACITY_MIN_REDUCED : STICKY_OPACITY_MIN;
  const lift = reduce ? STICKY_LIFT_REDUCED_PX : STICKY_LIFT_PX;
  return {
    scale: 1 - eased * (1 - scaleMin),
    y: 0 - eased * lift,
    opacity: 1 - eased * (1 - opacityMin),
    dim: eased * dimMax,
  };
}

/**
 * 卡片是否适合参与粘性叠卡：卡高既不能超过视口 70%（452 超高卡退出线），
 * 也必须完整装进「顶边到视口底」的可用区，否则粘住后下半截会被后卡盖住读不到。
 * 两条线取更严的一条；输入异常一律不粘。
 */
export function isStickyEligible(cardHeightPx: number, viewportHeightPx: number, topPx: number): boolean {
  if (!Number.isFinite(cardHeightPx) || !Number.isFinite(viewportHeightPx) || cardHeightPx <= 0 || viewportHeightPx <= 0) return false;
  const ratioLimit = viewportHeightPx * STICKY_VIEWPORT_RATIO;
  const fitLimit = viewportHeightPx - finite(topPx, STICKY_CARD_BASE_PX) - STICKY_FIT_MARGIN_PX;
  return cardHeightPx <= Math.min(ratioLimit, fitLimit);
}
