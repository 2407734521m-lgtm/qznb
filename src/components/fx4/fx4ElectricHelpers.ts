/**
 * fx4 批次4 电流组纯函数助手：203 ElectricBorder 电流边框 /
 * 302 ElectricLogo 电流标志 / 303 DitherVeil 抖动幕。
 * 全部无副作用，供单测与组件共用。只算数值与文案，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx4 一致：只减弱幅度与速度，不整卡静止。
 *
 * 与既有边框效果的区别：
 * - 15 BorderBeam（fx）：conic 宽幅扫光，一道柔光绕边框转一圈，
 *   reduced-motion 时整层不渲染；
 * - 368 BorderTrail（fx4）：一颗莓红光点拖着两段渐隐彗尾巡游，
 *   始终只有一颗「彗星」；
 * - 203 ElectricBorder：多段短促电荷沿边框同向流动（冷蓝主电荷 +
 *   一段莓红点缀电荷），外加沿周界偶发闪现的火花点与整圈微闪烁，
 *   读感是「电流在边框里跑」而不是光晕扫过或单点巡游。
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* ---------- 203 ElectricBorder 电流边框 ---------- */

/** 电荷绕边框一圈的时长（ms）；减弱动效时放慢但仍流动。 */
export const ELECTRIC_DURATION_MS = 7000;
export const ELECTRIC_DURATION_REDUCED_MS = 12000;

export function electricDurationMs(reduced = false): number {
  return reduced ? ELECTRIC_DURATION_REDUCED_MS : ELECTRIC_DURATION_MS;
}

export interface ElectricSegment {
  key: 'glow' | 'charge-a' | 'charge-b' | 'charge-c' | 'accent';
  /** stroke-dasharray（pathLength=100 口径） */
  dash: string;
  /** 该段落后主电荷的路径长度（0..100），靠相位差缀成多段电流 */
  lag: number;
  tone: 'blue' | 'berry';
}

/**
 * 电流分段：一层宽而淡的蓝辉光打底，三段长短不一的亮电荷同向流动，
 * 一段短莓红电荷作点缀（方向 A 的莓红 #B44355 克制使用）。
 * 渲染顺序即由淡到亮。
 */
export function electricSegments(): ElectricSegment[] {
  return [
    { key: 'glow', dash: '26 74', lag: 0, tone: 'blue' },
    { key: 'charge-a', dash: '6 94', lag: 0, tone: 'blue' },
    { key: 'charge-b', dash: '4 96', lag: 37, tone: 'blue' },
    { key: 'charge-c', dash: '2.6 97.4', lag: 69, tone: 'blue' },
    { key: 'accent', dash: '1.8 98.2', lag: 53, tone: 'berry' },
  ];
}

/**
 * 各段动画延迟（ms，负值=提前进入周期）：各段共用同一条
 * dashoffset 0→-100 的线性动画，靠相位差让电荷分布在整圈不同位置。
 */
export function electricPhaseDelayMs(lag: number, durationMs: number): number {
  const safeLag = Number.isFinite(lag) ? Math.min(100, Math.max(0, lag)) : 0;
  const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : ELECTRIC_DURATION_MS;
  const delay = -(safeLag / 100) * safeDuration;
  return delay === 0 ? 0 : delay;
}

/**
 * 火花点在边框周界上的位置（0..1 的周界分数，自左上角顺时针）。
 * 固定种子分布：避开四角正点、疏密不均，读感是偶发跳火而非灯串。
 */
export function sparkFractions(): number[] {
  return [0.07, 0.23, 0.41, 0.58, 0.74, 0.9];
}

/** 火花闪现周期（ms）；减弱动效时拉长周期、闪现更稀。 */
export const SPARK_CYCLE_MS = 8400;
export const SPARK_CYCLE_REDUCED_MS = 14000;

export function sparkCycleMs(reduced = false): number {
  return reduced ? SPARK_CYCLE_REDUCED_MS : SPARK_CYCLE_MS;
}

/**
 * 第 index 颗火花的延迟（ms）：黄金比例错开，避免多颗同时闪；
 * 结果落在 [0, cycle) 内，减弱动效时按更长周期摊开。
 */
export function sparkDelayMs(index: number, reduced = false): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const cycle = sparkCycleMs(reduced);
  return Math.round(((i * 0.6180339887) % 1) * cycle);
}

/**
 * 周界分数 → 矩形周界坐标：矩形为 (inset,inset) 到 (w-inset,h-inset)，
 * t=0 在左上角、顺时针走。宽高非法或退化时回左上角点。
 * 供火花点定位；圆角忽略（火花内缩 6px 以上，角部误差不入目）。
 */
export function pointOnRectPerimeter(
  width: number,
  height: number,
  inset: number,
  t: number,
): { x: number; y: number } {
  const w = Number.isFinite(width) ? Math.max(0, width) : 0;
  const h = Number.isFinite(height) ? Math.max(0, height) : 0;
  const ins = Number.isFinite(inset) ? Math.max(0, inset) : 0;
  const x0 = ins;
  const y0 = ins;
  const x1 = Math.max(x0, w - ins);
  const y1 = Math.max(y0, h - ins);
  const rw = x1 - x0;
  const rh = y1 - y0;
  const perimeter = 2 * (rw + rh);
  if (perimeter <= 0) return { x: x0, y: y0 };
  let d = clamp01(t) * perimeter;
  if (d <= rw) return { x: x0 + d, y: y0 };
  d -= rw;
  if (d <= rh) return { x: x1, y: y0 + d };
  d -= rh;
  if (d <= rw) return { x: x1 - d, y: y1 };
  d -= rw;
  return { x: x0, y: y1 - d };
}

/* ---------- 302 ElectricLogo 电流标志 ---------- */

/** 标题电流扫过的切片数：每片只点亮自己那一段字形，逐片接力成扫过。 */
export const LOGO_SLICES = 8;

/**
 * 第 index 片的 clip-path（inset 口径）：相邻片重叠 2% 防接缝漏光，
 * 首尾片贴边。count 非法时回落整幅不裁。
 */
export function logoSliceClip(index: number, count = LOGO_SLICES): string {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : LOGO_SLICES;
  const i = Number.isFinite(index) ? Math.min(n - 1, Math.max(0, Math.floor(index))) : 0;
  const step = 100 / n;
  const left = Math.max(0, i * step - 1);
  const right = Math.max(0, 100 - (i + 1) * step - 1);
  return `inset(0 ${right}% 0 ${left}%)`;
}

/** 电流扫过周期（ms）：入场即播第一遍，之后低频循环；减弱动效拉长周期。 */
export const LOGO_SWEEP_PERIOD_MS = 9000;
export const LOGO_SWEEP_PERIOD_REDUCED_MS = 16000;

export function logoSweepPeriodMs(reduced = false): number {
  return reduced ? LOGO_SWEEP_PERIOD_REDUCED_MS : LOGO_SWEEP_PERIOD_MS;
}

/** 逐片接力延迟（ms）：每片晚亮一小步，整趟扫过约 0.9 秒。 */
export function logoSliceDelayMs(index: number, reduced = false): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return i * (reduced ? 170 : 105);
}

export interface LogoSpark {
  /** 横向位置（标题宽度的百分比） */
  leftPct: number;
  /** 纵向位置（标题行高的百分比，负值=字形上方） */
  topPct: number;
}

/** 标题微火花位置：贴近字形上下缘，固定分布不抢字。 */
export function logoSparks(): LogoSpark[] {
  return [
    { leftPct: 11, topPct: -12 },
    { leftPct: 37, topPct: 104 },
    { leftPct: 64, topPct: -14 },
    { leftPct: 88, topPct: 102 },
  ];
}

/** 微火花延迟（ms）：与边框火花同黄金比例错开法，周期取扫过周期。 */
export function logoSparkDelayMs(index: number, reduced = false): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const cycle = logoSweepPeriodMs(reduced);
  return Math.round((((i + 2) * 0.6180339887) % 1) * cycle);
}

/* ---------- 303 DitherVeil 抖动幕 ---------- */

/** Bayer 4×4 有序抖动阈值矩阵（0..1，含 0.5 偏移居中）。 */
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const;

export function bayerThreshold(x: number, y: number): number {
  const xi = Number.isFinite(x) ? Math.abs(Math.floor(x)) % 4 : 0;
  const yi = Number.isFinite(y) ? Math.abs(Math.floor(y)) % 4 : 0;
  return (BAYER4[yi][xi] + 0.5) / 16;
}

/**
 * 有序抖动量化：把连续值 value 抖到 levels 个色阶上，
 * 小数部分与 Bayer 阈值比较决定进位，得到点阵颗粒感的阶梯色。
 */
export function ditherShade(value: number, x: number, y: number, levels = 5): number {
  const n = Number.isFinite(levels) && levels >= 2 ? Math.floor(levels) : 5;
  const scaled = clamp01(value) * (n - 1);
  const base = Math.floor(scaled);
  const frac = scaled - base;
  const stepped = base + (frac > bayerThreshold(x, y) ? 1 : 0);
  return Math.min(n - 1, stepped) / (n - 1);
}

export interface VeilSample {
  /** 冷蓝晕强度 0..1 */
  blue: number;
  /** 莓红晕强度 0..1（克制，峰值低于蓝） */
  berry: number;
}

/**
 * 抖动幕的连续场：两团低饱和色晕在画面里极慢漂移（t 为秒），
 * 蓝晕在左上、莓红晕在右下，另带一层自上而下的极淡纵深。
 * x/y 为 0..1 归一坐标；返回未抖动的连续强度，抖动在绘制层做。
 */
export function veilSample(x: number, y: number, t: number): VeilSample {
  const nx = clamp01(x);
  const ny = clamp01(y);
  const time = Number.isFinite(t) ? t : 0;
  const blob = (cx: number, cy: number, falloff: number) => {
    const dx = nx - cx;
    const dy = ny - cy;
    return 1 / (1 + (dx * dx + dy * dy) * falloff);
  };
  const blueCx = 0.26 + 0.15 * Math.sin(time * 0.1);
  const blueCy = 0.22 + 0.11 * Math.cos(time * 0.083);
  const berryCx = 0.79 + 0.11 * Math.cos(time * 0.07);
  const berryCy = 0.74 + 0.1 * Math.sin(time * 0.12);
  const blue = clamp01(blob(blueCx, blueCy, 5.2) * 0.85 + (1 - ny) * 0.1);
  const berry = clamp01(blob(berryCx, berryCy, 6.4) * 0.55);
  return { blue, berry };
}

/** 抖动幕画布内部分辨率上限（宽）：低分辨率 + CSS 放大即是点阵颗粒。 */
export const VEIL_MAX_WIDTH = 360;
export const VEIL_MAX_HEIGHT = 720;
export const VEIL_MAX_DPR = 1.5;

/**
 * 画布像素尺寸：DPR 封顶 1.5 且总宽封顶 360，CSS 尺寸非法时回 1×1。
 * 高度按宽高比跟随并封顶 720，避免长屏画布过大。
 */
export function veilCanvasSize(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): { width: number; height: number } {
  const cw = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 0;
  const ch = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 0;
  if (cw <= 0 || ch <= 0) return { width: 1, height: 1 };
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, VEIL_MAX_DPR) : 1;
  const width = Math.max(1, Math.min(Math.round(cw * safeDpr), VEIL_MAX_WIDTH));
  const height = Math.max(1, Math.min(Math.round(width * (ch / cw)), VEIL_MAX_HEIGHT));
  return { width, height };
}

/** 抖动幕帧间隔（ms）：常态 20fps、减弱动效 10fps，均 ≤30fps 上限。 */
export function veilFrameIntervalMs(reduced = false): number {
  return reduced ? 100 : 50;
}

/** 场漂移的时间倍率：减弱动效时放慢到约三分之一，仍缓缓流动。 */
export function veilTimeScale(reduced = false): number {
  return reduced ? 0.35 : 1;
}
