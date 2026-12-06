/**
 * fx3 批次3 卡片组纯函数助手：AppleCardsCarousel（145）/ DraggableCard（184）。
 * 全部无副作用，供单测与组件共用。只算数值，不碰 DOM / 数据请求。
 */

/** 轮播自动推进间隔（毫秒）；减弱动效时放慢但不停。 */
export const CAROUSEL_AUTOPLAY_MS = 4200;
export const CAROUSEL_AUTOPLAY_REDUCED_MS = 7000;
/** 轮播非当前卡的缩放（当前卡为 1）；减弱动效时差值减半。 */
export const CAROUSEL_IDLE_SCALE = 0.92;
export const CAROUSEL_IDLE_SCALE_REDUCED = 0.96;
/** 拖拽判定为「点击」的最大位移（px）：小于等于它算点按打开，大于算拖动。 */
export const DRAG_CLICK_THRESHOLD_PX = 8;
/** 照片墙卡片最大倾角（度）；减弱动效时减半。 */
export const WALL_MAX_TILT_DEG = 6;
export const WALL_MAX_TILT_REDUCED_DEG = 2.5;
/** 照片墙最多展示的卡片数，避免一屏堆太多中成本卡片。 */
export const WALL_MAX_CARDS = 8;

function finiteInt(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.floor(value) : fallback;
}

/** 把轮播下标夹进 [0, total-1]；total<=0 返回 0。 */
export function clampCarouselIndex(index: number, total: number): number {
  const count = Math.max(0, finiteInt(total));
  if (count === 0) return 0;
  return Math.min(count - 1, Math.max(0, finiteInt(index)));
}

/** 轮播下一张下标（末尾回到首张）；单张/空时保持 0。 */
export function nextCarouselIndex(current: number, total: number): number {
  const count = Math.max(0, finiteInt(total));
  if (count <= 1) return 0;
  return (clampCarouselIndex(current, count) + 1) % count;
}

/**
 * 由横向滚动位置推算当前居中卡下标。
 * cardStep = 卡宽 + 间距；scrollLeft 以首张居中时为 0 的坐标系传入
 * （调用方先减去首张的居中偏移），结果四舍五入后夹紧。
 */
export function carouselIndexFromScroll(scrollLeft: number, cardStep: number, total: number): number {
  const count = Math.max(0, finiteInt(total));
  if (count === 0) return 0;
  if (!Number.isFinite(scrollLeft) || !Number.isFinite(cardStep) || cardStep <= 0) return 0;
  return clampCarouselIndex(Math.round(scrollLeft / cardStep), count);
}

/**
 * 轮播卡缩放：与当前卡距离 0 → 1，距离 >=1 → idleScale，
 * 中间按距离线性过渡（供滚动中途的连续缩放，距离可为小数）。
 */
export function carouselCardScale(distance: number, reduced = false): number {
  const idle = reduced ? CAROUSEL_IDLE_SCALE_REDUCED : CAROUSEL_IDLE_SCALE;
  const d = Number.isFinite(distance) ? Math.min(1, Math.max(0, Math.abs(distance))) : 1;
  return 1 - (1 - idle) * d;
}

/** 轮播自动推进间隔；减弱动效只放慢、不停（全动态要求）。 */
export function carouselAutoplayMs(reduced = false): number {
  return reduced ? CAROUSEL_AUTOPLAY_REDUCED_MS : CAROUSEL_AUTOPLAY_MS;
}

/** 确定性伪随机 [0,1)：同一 seed 永远同值，保证重渲染时倾角/位置不跳。 */
export function seededUnit(seed: number): number {
  const s = Number.isFinite(seed) ? Math.floor(Math.abs(seed)) : 0;
  // xorshift 风格整数散列，纯函数、无 Math.random。
  let x = (s * 2654435761) >>> 0;
  x ^= x >>> 13;
  x = (x * 2246822519) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** 照片墙卡片倾角（度）：按 seed 在 [-max, max] 内取确定值；减弱动效减半幅度。 */
export function wallTiltDeg(seed: number, reduced = false): number {
  const max = reduced ? WALL_MAX_TILT_REDUCED_DEG : WALL_MAX_TILT_DEG;
  return Math.round((seededUnit(seed) * 2 - 1) * max * 10) / 10;
}

export interface WallSlot {
  /** 左偏移百分比（0–100，相对于墙容器宽） */
  leftPct: number;
  /** 上偏移百分比（0–100，相对于墙容器高） */
  topPct: number;
}

/**
 * 照片墙散布位置：第 index 张在网格骨架上加确定性抖动，
 * 保证卡片大致铺开又带趣味错落；同一 (index,total,seed) 结果稳定。
 */
export function wallSlot(index: number, total: number, seed = 0): WallSlot {
  const count = Math.max(1, finiteInt(total, 1));
  const i = clampCarouselIndex(index, count);
  const cols = count <= 2 ? count : count <= 6 ? 3 : 4;
  const rows = Math.ceil(count / cols);
  const col = i % cols;
  const row = Math.floor(i / cols);
  const cellW = 100 / cols;
  const cellH = 100 / Math.max(1, rows);
  const jitterX = (seededUnit(seed * 31 + i * 7 + 1) - 0.5) * cellW * 0.36;
  const jitterY = (seededUnit(seed * 17 + i * 13 + 5) - 0.5) * cellH * 0.36;
  const leftPct = Math.min(88, Math.max(0, col * cellW + jitterX));
  const topPct = Math.min(86, Math.max(0, row * cellH + jitterY));
  return { leftPct: Math.round(leftPct * 10) / 10, topPct: Math.round(topPct * 10) / 10 };
}

/** 拖动位移是否小到算一次点按（用于拖完不误触打开相册）。 */
export function isDragClick(offsetX: number, offsetY: number, threshold = DRAG_CLICK_THRESHOLD_PX): boolean {
  const dx = Number.isFinite(offsetX) ? offsetX : 0;
  const dy = Number.isFinite(offsetY) ? offsetY : 0;
  const t = Number.isFinite(threshold) && threshold >= 0 ? threshold : DRAG_CLICK_THRESHOLD_PX;
  return Math.hypot(dx, dy) <= t;
}

/** 照片墙选卡：优先有封面的相册，不足再补无封面的；总数封顶 WALL_MAX_CARDS。 */
export function pickWallItems<T extends { coverUrl?: string | null }>(items: readonly T[], max = WALL_MAX_CARDS): T[] {
  const cap = Math.max(0, finiteInt(max, WALL_MAX_CARDS));
  if (cap === 0) return [];
  const withCover = items.filter(item => Boolean(item.coverUrl));
  const withoutCover = items.filter(item => !item.coverUrl);
  return [...withCover, ...withoutCover].slice(0, cap);
}
