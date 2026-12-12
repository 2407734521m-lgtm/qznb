/**
 * fx4 批次5 背景组纯函数助手：292 CRTWarp CRT 扭曲背景 /
 * 298 SlicedWaves 切片波浪 / 350 BackgroundLines 背景线条。
 * 全部无副作用，供单测与组件共用。只算数值与路径字符串，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx4 一致：只减弱幅度与速度，不整卡静止。
 *
 * 与既有背景效果的区别：
 * - Aurora（fx）：径向色晕漂移，没有网格结构；
 * - Beams（fx）：顶部静态细光束呼吸，没有扭曲与扫描线；
 * - DitherVeil（fx4 303）：点阵抖动色晕，没有 CRT 桶形扭曲；
 * - 292 CRTWarp：桶形扭曲网格 + 扫描线 + 滚动亮带 + 边缘色散，
 *   读感是「老显像管屏幕」而不是色晕或光束；
 * - 298 SlicedWaves：整条波浪被水平切片逐片错位流动，切口错位是本体，
 *   不是整幅波浪平移；
 * - 350 BackgroundLines：SVG 长线条以虚线流动（dashoffset 沿线条本体走），
 *   不是 LaserFlow 的斜向光束横穿。
 */

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
function clamp01(value: number): number {
  return clamp(finite(value, 0), 0, 1);
}

/* ---------- 292 CRTWarp CRT 扭曲背景（登录页） ---------- */

/** 画布内部分辨率上限：宽封顶 480、DPR 封顶 1（登录页真机卡顿后下调：纸面纹理不需要高清）。 */
export const CRT_MAX_WIDTH = 480;
export const CRT_MAX_HEIGHT = 1600;
export const CRT_MAX_DPR = 1;

/**
 * 画布像素尺寸：DPR 封顶 1 且总宽封顶 480，高度按宽高比跟随并封顶 1600；
 * CSS 尺寸非法时回 1×1。登录纸面比视口高（长表单）时高度封顶后由 CSS 拉伸，
 * 网格按画布像素计算，拉伸只让格子略高，不影响扭曲读感。
 */
export function crtCanvasSize(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): { width: number; height: number } {
  const cw = finite(cssWidth, 0);
  const ch = finite(cssHeight, 0);
  if (cw <= 0 || ch <= 0) return { width: 1, height: 1 };
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, CRT_MAX_DPR) : 1;
  const width = Math.max(1, Math.min(Math.round(cw * safeDpr), CRT_MAX_WIDTH));
  const height = Math.max(1, Math.min(Math.round(width * (ch / cw)), CRT_MAX_HEIGHT));
  return { width, height };
}

/** 帧间隔（ms）：常态 67ms ≈ 15fps（纸面纹理缓动足够，真机卡顿后由 24fps 下调），减弱动效 125ms = 8fps。 */
export function crtFrameIntervalMs(reduced = false): number {
  return reduced ? 125 : 67;
}

/** 扭曲场的时间倍率：减弱动效放慢到约三分之一，网格仍缓缓呼吸。 */
export function crtTimeScale(reduced = false): number {
  return reduced ? 0.35 : 1;
}

export interface CrtWarpParams {
  /** 桶形扭曲强度：边缘点向外推的比例系数 */
  barrel: number;
  /** 横向波纹幅度（归一坐标） */
  rippleX: number;
  /** 纵向波纹幅度（归一坐标） */
  rippleY: number;
}

/** 扭曲参数：减弱动效时桶形与波纹幅度同步收小，仍有可辨扭曲。 */
export function crtWarpParams(reduced = false): CrtWarpParams {
  return reduced
    ? { barrel: 0.05, rippleX: 0.004, rippleY: 0.003 }
    : { barrel: 0.11, rippleX: 0.009, rippleY: 0.007 };
}

/**
 * CRT 扭曲映射：归一坐标 (0..1) → 扭曲后归一坐标。
 * 桶形项把点按半径平方向外推（显像管球面），波纹项叠加两列慢速正弦
 * 让网格像信号不稳时那样轻轻晃；波纹在中心最弱、边缘最强。
 * 中心点近似不动，四角被推向画外（由画布裁切成管面弧边）。
 */
export function crtWarpPoint(
  nx: number,
  ny: number,
  t: number,
  reduced = false,
): { x: number; y: number } {
  const cx = clamp01(nx) - 0.5;
  const cy = clamp01(ny) - 0.5;
  const time = finite(t, 0);
  const params = crtWarpParams(reduced);
  const r2 = clamp01((cx * cx + cy * cy) * 2);
  const factor = 1 + params.barrel * r2;
  const rippleGain = 0.35 + 0.65 * r2;
  const wx = cx * factor + Math.sin(cy * 11 + time * 1.35) * params.rippleX * rippleGain;
  const wy = cy * factor + Math.cos(cx * 9 - time * 1.05) * params.rippleY * rippleGain;
  return { x: wx + 0.5, y: wy + 0.5 };
}

/**
 * 色散偏移（归一坐标，带符号）：红/蓝通道沿径向错开，中心为 0、
 * 向边缘线性增大并封顶；符号随左右半屏翻转（向外色散）。
 * 720px 宽时常态峰值约 2.3px，是「轻微」色散而非故障风。
 */
export const CRT_CHROMA_MAX = 0.0032;
export const CRT_CHROMA_MAX_REDUCED = 0.0016;

export function crtChromaOffset(nx: number, ny: number, reduced = false): number {
  const cx = clamp01(nx) - 0.5;
  const cy = clamp01(ny) - 0.5;
  const radial = Math.sqrt(clamp01((cx * cx + cy * cy) * 2));
  const max = reduced ? CRT_CHROMA_MAX_REDUCED : CRT_CHROMA_MAX;
  const sign = cx >= 0 ? 1 : -1;
  return sign * radial * max;
}

/**
 * 网格密度：目标格距约 44 画布像素，列数封顶 24、行数封顶 40，
 * 保证每帧描边段数有界；尺寸非法时回落最疏网格。
 */
export function crtGridCounts(width: number, height: number): { cols: number; rows: number } {
  const w = finite(width, 0);
  const h = finite(height, 0);
  if (w <= 0 || h <= 0) return { cols: 6, rows: 6 };
  return {
    cols: clamp(Math.round(w / 44), 6, 24),
    rows: clamp(Math.round(h / 44), 6, 40),
  };
}

/** 滚动亮带周期（秒）：亮带自上而下扫过整屏一趟的时长。 */
export function crtRollPeriodS(reduced = false): number {
  return reduced ? 14 : 9;
}

/**
 * 滚动亮带中心位置（归一纵坐标）：在一个周期内自 -0.12 线性走到 1.12
 * （带宽留出屏外余量），周期末尾无缝回到起点。
 */
export function crtRollBandY(t: number, reduced = false): number {
  const period = crtRollPeriodS(reduced);
  const time = finite(t, 0);
  const frac = (((time % period) + period) % period) / period;
  return -0.12 + frac * 1.24;
}

/**
 * 扫描线强度（0..1）：周期 3 画布像素的余弦明暗，绘制层再乘极低的
 * 实际不透明度（约 0.055），只留细密横纹不压正文对比。
 */
export function crtScanlineAlpha(yPx: number): number {
  const y = finite(yPx, 0);
  return 0.5 + 0.5 * Math.cos(y * ((Math.PI * 2) / 3));
}

/**
 * 整屏微闪烁倍率（0..1）：电流不稳的呼吸感，常态下探到 0.965、
 * 减弱动效只下探到 0.985，永不闪到熄灭。
 */
export function crtFlicker(t: number, reduced = false): number {
  const amp = reduced ? 0.015 : 0.035;
  const time = finite(t, 0);
  return 1 - amp * (0.5 + 0.5 * Math.sin(time * 11.3));
}

/**
 * 管面暗角强度（0..1）：中心 0、四角 1，按半径 1.4 次幂收边，
 * 绘制层以此缩放径向渐变的最深不透明度。
 */
export function crtVignette(nx: number, ny: number): number {
  const cx = clamp01(nx) - 0.5;
  const cy = clamp01(ny) - 0.5;
  const r2 = clamp01((cx * cx + cy * cy) * 2);
  return Math.pow(r2, 1.4);
}

/* ---------- 298 SlicedWaves 切片波浪（寄语页标题带） ---------- */

/** 标题带高度（CSS px）：约 120px 的装饰带，标题居中其上。 */
export const SLICED_BAND_HEIGHT_PX = 120;
/** 水平切片数：带高 120px 时每片约 13px，切口错位清晰可辨。 */
export const SLICE_COUNT = 9;
/** 画布封顶：宽 720、DPR 1.5、高 200（120 CSS px × 1.5 = 180，留余量）。 */
export const SLICED_MAX_WIDTH = 720;
export const SLICED_MAX_HEIGHT = 200;
export const SLICED_MAX_DPR = 1.5;

export function slicedCanvasSize(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): { width: number; height: number } {
  const cw = finite(cssWidth, 0);
  const ch = finite(cssHeight, 0);
  if (cw <= 0 || ch <= 0) return { width: 1, height: 1 };
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(dpr, SLICED_MAX_DPR) : 1;
  const width = Math.max(1, Math.min(Math.round(cw * safeDpr), SLICED_MAX_WIDTH));
  const height = Math.max(1, Math.min(Math.round(width * (ch / cw)), SLICED_MAX_HEIGHT));
  return { width, height };
}

/** 帧间隔（ms）：常态 34ms ≈ 29.4fps（≤30fps 上限），减弱动效 68ms。 */
export function slicedFrameIntervalMs(reduced = false): number {
  return reduced ? 68 : 34;
}

/** 波浪流动的时间倍率：减弱动效放慢到 0.4 倍，切片仍错位流动。 */
export function slicedTimeScale(reduced = false): number {
  return reduced ? 0.4 : 1;
}

export interface SliceBand {
  index: number;
  /** 切片上沿（画布像素） */
  y0: number;
  /** 切片下沿（画布像素），与下一片的 y0 相接 */
  y1: number;
}

/**
 * 切片划分：把带高均分成 count 片（取整相接、严丝合缝覆盖全高），
 * count 钳制 1..24；高度非法时回空数组。
 */
export function sliceBands(heightPx: number, count = SLICE_COUNT): SliceBand[] {
  const h = finite(heightPx, 0);
  if (h <= 0) return [];
  const n = clamp(Math.round(finite(count, SLICE_COUNT)), 1, 24);
  const bands: SliceBand[] = [];
  for (let i = 0; i < n; i += 1) {
    bands.push({
      index: i,
      y0: Math.round((i * h) / n),
      y1: Math.round(((i + 1) * h) / n),
    });
  }
  return bands;
}

/**
 * 单片横向错位（归一值 -1..1）：两列不同频正弦叠加，相邻片相位错开，
 * 读感是波浪被切开后各片独立滑移；减弱动效幅度收小到约三分之一。
 */
export function sliceOffsetNorm(index: number, t: number, reduced = false): number {
  const i = Math.max(0, Math.round(finite(index, 0)));
  const time = finite(t, 0);
  const amp = reduced ? 0.35 : 1;
  const wave = Math.sin(time * 1.15 + i * 0.92) * 0.62
    + Math.sin(time * 0.53 - i * 0.41) * 0.38;
  return clamp(wave * amp, -1, 1);
}

/** 全部切片的错位数组（顺序与 sliceBands 的 index 对齐）。 */
export function sliceOffsets(t: number, reduced = false, count = SLICE_COUNT): number[] {
  const n = clamp(Math.round(finite(count, SLICE_COUNT)), 1, 24);
  return Array.from({ length: n }, (_, i) => sliceOffsetNorm(i, t, reduced));
}

/**
 * 切片最大横移（画布像素）：按画布宽比例给错位留量，封顶 22px；
 * 绘制时波浪路径向两侧多画出此余量，错位后不露白边。
 */
export function sliceMaxOffsetPx(canvasWidth: number, reduced = false): number {
  const w = finite(canvasWidth, 0);
  if (w <= 0) return 0;
  const ratio = reduced ? 0.012 : 0.026;
  return Math.min(22, Math.round(w * ratio));
}

/**
 * 波浪脊线纵坐标（归一 0..1，0 在带顶）：双正弦叠加的缓波，
 * layer 越大基线越低（后层波浪更靠下），相位逐层错开；
 * 减弱动效振幅收小，波浪仍起伏流动。
 */
export function slicedWaveY(xNorm: number, t: number, reduced = false, layer = 0): number {
  const x = clamp01(xNorm);
  const time = finite(t, 0);
  const l = clamp(Math.round(finite(layer, 0)), 0, 4);
  const amp1 = reduced ? 0.05 : 0.09;
  const amp2 = reduced ? 0.02 : 0.035;
  const base = 0.52 + l * 0.13;
  const y = base
    + Math.sin(x * 4.6 + time * 1.25 + l * 1.7) * amp1
    + Math.sin(x * 9.3 - time * 0.8 + l * 0.6) * amp2;
  return clamp(y, 0.05, 0.95);
}

/* ---------- 350 BackgroundLines 背景线条（时间线页） ---------- */

/** 线条数：7 条长线横贯页面，中段一条莓红点缀（方向 A 克制用色）。 */
export const BG_LINE_COUNT = 7;
export const BG_VIEW_WIDTH = 1000;
export const BG_VIEW_HEIGHT = 640;

const BG_DASH_LENGTHS = [26, 18, 34, 22, 16, 30, 20] as const;
const BG_STROKES = [
  '#7d9cc4', '#5b84c4', '#59748D', '#B44355', '#7d9cc4', '#5b84c4', '#59748D',
] as const;

function bgLineIndex(index: number): number {
  return clamp(Math.round(finite(index, 0)), 0, BG_LINE_COUNT - 1);
}

/**
 * 单条背景线路径（SVG path d）：四段三次贝塞尔横贯 viewBox，
 * 两端伸出画外 60 单位防露头；每段纵向偏移由确定性正弦表给出，
 * 同一 index 每次生成同路径（重渲染不跳线）。
 */
export function bgLinePath(index: number, width = BG_VIEW_WIDTH, height = BG_VIEW_HEIGHT): string {
  const i = bgLineIndex(index);
  const w = Number.isFinite(width) && width > 0 ? width : BG_VIEW_WIDTH;
  const h = Number.isFinite(height) && height > 0 ? height : BG_VIEW_HEIGHT;
  const segments = 4;
  const x0 = -60;
  const step = (w + 120) / segments;
  const baseY = h * (0.08 + i * 0.14);
  const pointY = (seg: number) => baseY
    + Math.sin(i * 1.7 + seg * 2.3) * h * 0.045
    + Math.cos(i * 0.9 - seg * 1.4) * h * 0.02;
  const f = (v: number) => Math.round(v * 10) / 10;
  let d = `M ${f(x0)} ${f(pointY(0))}`;
  for (let seg = 0; seg < segments; seg += 1) {
    const xa = x0 + step * seg;
    const xb = x0 + step * (seg + 1);
    const ya = pointY(seg);
    const yb = pointY(seg + 1);
    const bow = Math.sin(i * 2.1 + seg * 1.3) * h * 0.03;
    const c1x = xa + step / 3;
    const c2x = xa + (step * 2) / 3;
    const c1y = ya + (yb - ya) / 3 + bow;
    const c2y = ya + ((yb - ya) * 2) / 3 - bow;
    d += ` C ${f(c1x)} ${f(c1y)}, ${f(c2x)} ${f(c2y)}, ${f(xb)} ${f(yb)}`;
  }
  return d;
}

/** 线条虚线段长（viewBox 单位）：逐条不同，流动节奏不齐步。 */
export function bgLineDashLength(index: number): number {
  return BG_DASH_LENGTHS[bgLineIndex(index)];
}

/** 虚线间隔：段长的 2.2 倍，线条读感是稀疏光点串而非密虚线。 */
export function bgLineDashGap(index: number): number {
  return Math.round(bgLineDashLength(index) * 2.2);
}

/** stroke-dasharray 字符串（段长 + 间隔）。 */
export function bgLineDashArray(index: number): string {
  return `${bgLineDashLength(index)} ${bgLineDashGap(index)}`;
}

/**
 * dashoffset 动画终点：恰好走完一个「段+间隔」周期，
 * 循环接缝处虚线图案严丝合缝，不跳帧。
 */
export function bgLineDashOffsetEnd(index: number): number {
  return -(bgLineDashLength(index) + bgLineDashGap(index));
}

/** 单条线流完一个虚线周期的时长（ms）：逐条递增错开，减弱动效放慢 1.8 倍仍流动。 */
export function bgLineDurationMs(index: number, reduced = false): number {
  const i = bgLineIndex(index);
  const base = 9000 + i * 1600;
  return reduced ? Math.round(base * 1.8) : base;
}

/**
 * 动画负延迟（ms）：黄金比例相位错开，挂载时各线已在途中不同位置，
 * 结果落在 (-duration, 0] 内。
 */
export function bgLineDelayMs(index: number, reduced = false): number {
  const i = bgLineIndex(index);
  const duration = bgLineDurationMs(i, reduced);
  const frac = (i * 0.6180339887) % 1;
  const delay = -Math.round(frac * duration);
  return delay === 0 ? 0 : delay;
}

/** 线条描边色：冷蓝灰三档轮换，index 3 为莓红 #B44355 点缀。 */
export function bgLineStroke(index: number): string {
  return BG_STROKES[bgLineIndex(index)];
}

/** 线条不透明度：整体压在 0.3..0.55，莓红线略醒目但不抢正文。 */
export function bgLineOpacity(index: number): number {
  const i = bgLineIndex(index);
  const table = [0.42, 0.5, 0.38, 0.55, 0.34, 0.46, 0.3];
  return table[i];
}

/** 线条粗细（viewBox 单位）：莓红线 1.8，其余 1.2..1.5 交替。 */
export function bgLineWidth(index: number): number {
  const i = bgLineIndex(index);
  if (i === 3) return 1.8;
  return i % 2 === 0 ? 1.2 : 1.5;
}
