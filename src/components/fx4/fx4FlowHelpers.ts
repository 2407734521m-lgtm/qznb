// fx4 批次4（221 ScrollExpand / 214 PixelTransition / 208 LaserFlow / 324 DiaTextReveal）
// 纯函数与共享参数。动画只动 transform / opacity / filter / clip-path；
// reduced-motion 只减弱幅度与节奏，不整卡静止、不取消动画。

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
function clamp01(value: number): number {
  return clamp(finite(value, 0), 0, 1);
}
/** easeOutCubic：展开/显影的统一缓动（与 BoxReveal 同族手感）。 */
export function easeOutCubic(t: number): number {
  const p = clamp01(t);
  return 1 - Math.pow(1 - p, 3);
}

/* ---------------- 221 ScrollExpand 滚动展开（活动卡图） ---------------- */

/**
 * 展开进度 0..1：卡片媒体顶边进入视口下部开始展开，顶边到达视口约 38% 高度处展开完毕。
 * 与滚动位置绑定（可逆）：往回滚会收回，与 ScrollExpand 的滚动驱动语义一致。
 * 视口高度异常时回落 1（直接全展开，不留半截图）。
 */
export function scrollExpandProgress(rectTop: number, viewportHeight: number): number {
  const vh = finite(viewportHeight, 0);
  if (vh <= 0) return 1;
  const start = vh * 0.94;
  const end = vh * 0.38;
  return clamp01((start - finite(rectTop, start)) / (start - end));
}

export interface ScrollExpandFrame {
  /** clip-path inset 的纵向内缩（%）：0 = 全宽展开 */
  insetYPct: number;
  /** clip-path inset 的横向内缩（%） */
  insetXPct: number;
  /** clip 圆角（px）：内缩时大圆角，展开后收为卡片圆角 */
  radiusPx: number;
  /** 媒体缩放：内缩时略放大营造纵深，展开归 1 */
  scale: number;
  /** 媒体不透明度 */
  opacity: number;
  /** 高光斜带横向偏移（-1..1，乘以带宽后写 transform） */
  sheen: number;
}

/**
 * 221 逐帧样式数值：进度经 easeOutCubic 后映射到 clip/scale/opacity。
 * reduced-motion 时内缩与缩放幅度减半、透明度下限抬高，但仍随滚动展开。
 */
export function scrollExpandFrame(progress: number, reduceMotion: boolean): ScrollExpandFrame {
  const eased = easeOutCubic(progress);
  const insetY = reduceMotion ? 4.5 : 11;
  const insetX = reduceMotion ? 3 : 7;
  const radiusFrom = reduceMotion ? 18 : 26;
  const radiusTo = 12;
  const scaleFrom = reduceMotion ? 1.02 : 1.07;
  const opacityFrom = reduceMotion ? 0.92 : 0.82;
  return {
    insetYPct: Math.round(insetY * (1 - eased) * 100) / 100,
    insetXPct: Math.round(insetX * (1 - eased) * 100) / 100,
    radiusPx: Math.round((radiusFrom + (radiusTo - radiusFrom) * eased) * 10) / 10,
    scale: Math.round((scaleFrom + (1 - scaleFrom) * eased) * 1000) / 1000,
    opacity: Math.round((opacityFrom + (1 - opacityFrom) * eased) * 1000) / 1000,
    sheen: Math.round((eased * 2 - 1) * 1000) / 1000,
  };
}

/** 221 clip-path 字符串：inset(纵% 横% round 圆角px)。 */
export function scrollExpandClipPath(frame: ScrollExpandFrame): string {
  return `inset(${frame.insetYPct}% ${frame.insetXPct}% round ${frame.radiusPx}px)`;
}

/** 活动数据里可作封面的字段（当前 RPC 未回图字段，未来加字段时零改动接上）。 */
const EVENT_COVER_KEYS = ['cover_url', 'image_url', 'photo_url', 'banner_url', 'coverUrl'] as const;

/**
 * 221 封面图选取：只接受非空字符串且为 http(s)/data/blob/站内相对路径，
 * 其余一律回落渐变占位（无图活动同样展开，不留空白块）。
 */
export function pickEventCoverUrl(event: Record<string, unknown> | null | undefined): string | null {
  if (!event) return null;
  for (const key of EVENT_COVER_KEYS) {
    const value = event[key];
    if (typeof value !== 'string') continue;
    const url = value.trim();
    if (!url) continue;
    if (/^(https?:\/\/|data:image\/|blob:|\/)/i.test(url)) return url;
  }
  return null;
}

/** 221 渐变占位变体数：清透冷色四档（灰蓝 / 莓红雾 / 青灰 / 雾紫灰）。 */
export const EVENT_GRADIENT_VARIANTS = 4;

/**
 * 221 占位变体：按活动 id + 标题做确定性哈希，同一活动每次渲染同色，
 * 列表滚动回收重挂不闪色。seed 异常时回落 0。
 */
export function eventGradientVariant(seed: string | number | null | undefined): number {
  const text = String(seed ?? '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash % EVENT_GRADIENT_VARIANTS;
}

/** 221 占位水印字：标题首个非空白字符（按码点取），空标题回落「活」。 */
export function eventWatermarkChar(title: string | null | undefined): string {
  const chars = Array.from((title ?? '').trim());
  return chars[0] ?? '活';
}

/** 221 占位日期标：活动时间格式化为「M月D日」，无时间/无效回落「待定」。 */
export function eventDateBadge(eventAt: string | null | undefined): string {
  if (!eventAt) return '时间待定';
  const time = new Date(eventAt).getTime();
  if (!Number.isFinite(time)) return '时间待定';
  const date = new Date(time);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/* ---------------- 214 PixelTransition 像素转场（相册查看器） ---------------- */

/** 214 像素网格：横 8 × 纵 6 = 48 格（单格过渡 120ms，总时长封顶 450ms）。 */
export const PIXEL_COLS = 8;
export const PIXEL_ROWS = 6;
export const PIXEL_CELL_MS = 130;
export const PIXEL_TOTAL_MAX_MS = 450;
export const PIXEL_TOTAL_REDUCED_MS = 240;

/** 214 单格 clip-path：把整图裁到该格矩形（百分比 inset）。 */
export function pixelCellClipPath(col: number, row: number, cols = PIXEL_COLS, rows = PIXEL_ROWS): string {
  const c = clamp(Math.round(finite(col, 0)), 0, Math.max(1, cols) - 1);
  const r = clamp(Math.round(finite(row, 0)), 0, Math.max(1, rows) - 1);
  const left = (c / cols) * 100;
  const right = 100 - ((c + 1) / cols) * 100;
  const top = (r / rows) * 100;
  const bottom = 100 - ((r + 1) / rows) * 100;
  const f = (v: number) => Math.round(v * 100) / 100;
  return `inset(${f(top)}% ${f(right)}% ${f(bottom)}% ${f(left)}%)`;
}

/** 确定性伪随机 0..1（格序抖动用，同一格每次同值，不闪烁）。 */
export function pixelJitter(col: number, row: number): number {
  let hash = (Math.round(finite(col, 0)) * 374761393 + Math.round(finite(row, 0)) * 668265263) >>> 0;
  hash = (hash ^ (hash >> 13)) >>> 0;
  hash = Math.imul(hash, 1274126177) >>> 0;
  return ((hash ^ (hash >> 16)) >>> 0) / 4294967295;
}

/**
 * 214 单格显影延迟（ms）：以切换方向为波前（下一张自左向右、上一张自右向左），
 * 叠加对角分量与确定性抖动，形成像素逐格显影而非整行扫过。
 * 延迟 + 单格时长 ≤ 总时长上限；reduced-motion 波前更平、总时长更短，仍逐格。
 */
export function pixelCellDelayMs(
  col: number,
  row: number,
  reduceMotion: boolean,
  direction: 1 | -1 = 1,
  cols = PIXEL_COLS,
  rows = PIXEL_ROWS,
): number {
  const c = clamp(Math.round(finite(col, 0)), 0, Math.max(1, cols) - 1);
  const r = clamp(Math.round(finite(row, 0)), 0, Math.max(1, rows) - 1);
  const waveX = direction >= 0 ? c / Math.max(1, cols - 1) : 1 - c / Math.max(1, cols - 1);
  const waveY = r / Math.max(1, rows - 1);
  const jitterAmp = reduceMotion ? 0.08 : 0.22;
  const order = clamp01(waveX * 0.62 + waveY * 0.26 + pixelJitter(c, r) * jitterAmp);
  const spread = (reduceMotion ? PIXEL_TOTAL_REDUCED_MS : PIXEL_TOTAL_MAX_MS) - PIXEL_CELL_MS;
  return Math.round(order * Math.max(0, spread));
}

/** 214 转场总时长（ms）：封顶 450ms；reduced-motion 更短但仍逐格显影。 */
export function pixelTransitionTotalMs(reduceMotion: boolean): number {
  return reduceMotion ? PIXEL_TOTAL_REDUCED_MS : PIXEL_TOTAL_MAX_MS;
}

/** 214 格子列表：行优先展开，供组件直接 map 渲染。 */
export function pixelCells(cols = PIXEL_COLS, rows = PIXEL_ROWS): { col: number; row: number; key: string }[] {
  const cells: { col: number; row: number; key: string }[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      cells.push({ col, row, key: `${col}-${row}` });
    }
  }
  return cells;
}

/* ---------------- 208 LaserFlow 激光流（探索页 hero 背景） ---------------- */

export interface LaserBeam {
  /** 束色（冷蓝为主，一道莓红点缀） */
  color: string;
  /** 束宽 px */
  widthPx: number;
  /** 斜置顶边偏移 %（相对 hero 高） */
  topPct: number;
  /** 倾角 deg（负为右上斜） */
  rotateDeg: number;
  /** 一次横穿时长 s */
  durationS: number;
  /** 循环错峰延迟 s（负值表示挂载时已在途中） */
  delayS: number;
  /** 峰值不透明度 */
  opacity: number;
}

/**
 * 208 激光束编排：四道斜向流光（冷蓝三道 + 莓红一道克制点缀），
 * 速度/错峰各异避免齐步走。reduced-motion 时流速放慢、束更淡、行程由 CSS 收短。
 */
export function laserBeams(reduceMotion: boolean): LaserBeam[] {
  const slow = reduceMotion ? 1.9 : 1;
  const fade = reduceMotion ? 0.62 : 1;
  const beams: LaserBeam[] = [
    { color: 'rgba(94, 152, 240, 0.85)', widthPx: 2, topPct: 18, rotateDeg: -14, durationS: 5.2, delayS: -1.2, opacity: 0.5 },
    { color: 'rgba(126, 184, 255, 0.8)', widthPx: 3, topPct: 42, rotateDeg: -11, durationS: 7.4, delayS: -3.8, opacity: 0.38 },
    { color: 'rgba(180, 67, 85, 0.75)', widthPx: 2, topPct: 62, rotateDeg: -16, durationS: 6.1, delayS: -0.4, opacity: 0.34 },
    { color: 'rgba(88, 140, 225, 0.7)', widthPx: 1.5, topPct: 80, rotateDeg: -9, durationS: 8.6, delayS: -5.5, opacity: 0.3 },
  ];
  return beams.map(beam => ({
    ...beam,
    durationS: Math.round(beam.durationS * slow * 10) / 10,
    opacity: Math.round(beam.opacity * fade * 1000) / 1000,
  }));
}

/** 208 背景入场时长（ms）：激光先于标题亮起（与 324 时序错开的锚点）。 */
export function laserIntroMs(reduceMotion: boolean): number {
  return reduceMotion ? 220 : 340;
}

/* ---------------- 324 DiaTextReveal 斜切显字（探索页标题） ---------------- */

/** 324 标题基础延迟（ms）：等 208 背景先亮起再显字；reduced-motion 提前但仍错开。 */
export function diaBaseDelayMs(reduceMotion: boolean): number {
  return reduceMotion ? 110 : 280;
}

/** 324 单字显字时长（ms）。 */
export function diaCharDurationMs(reduceMotion: boolean): number {
  return reduceMotion ? 300 : 460;
}

/** 324 单字延迟（ms）：基础延迟 + 逐字错峰；index 异常钳制，永不负延迟。 */
export function diaCharDelayMs(index: number, reduceMotion: boolean): number {
  const i = Math.max(0, Math.round(finite(index, 0)));
  const step = reduceMotion ? 34 : 58;
  return diaBaseDelayMs(reduceMotion) + i * step;
}

/** 324 斜切入场总时长（ms）：最后一字落定的时刻，供同屏编排参考。 */
export function diaTotalMs(charCount: number, reduceMotion: boolean): number {
  const count = Math.max(1, Math.round(finite(charCount, 1)));
  return diaCharDelayMs(count - 1, reduceMotion) + diaCharDurationMs(reduceMotion);
}

/** 324 斜切幅度：起始横移 em 与倾角 deg；reduced-motion 收小但仍斜切。 */
export function diaSkew(reduceMotion: boolean): { xEm: number; skewDeg: number } {
  return reduceMotion ? { xEm: -0.08, skewDeg: -3 } : { xEm: -0.22, skewDeg: -9 };
}

/** 324 逐字拆分复用 fx4RevealHelpers.splitRevealChars（263），此处不重复实现。 */
export { splitRevealChars as splitDiaChars } from './fx4RevealHelpers';
