/**
 * 第三轮批次3滚动组纯函数助手：154 Timeline 时间线滚动进度 / 155 StickyScrollReveal 粘性滚动。
 * 全部无副作用，供单测与组件共用；组件只负责读 rect、写 DOM style。
 */

/** 把任意数值夹进 0–1；NaN / 非有限数按 0 处理，避免滚动计算把样式写坏。 */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded; // 归一 -0，避免样式与断言出现负零
}

/** 时间线阅读焦点线在视口中的位置比例：焦点线扫过容器多少，进度线就填充多少。 */
export const TIMELINE_FOCUS_RATIO = 0.55;

/**
 * 时间线进度线填充比例（0–1）：焦点线（视口 focusRatio 处）相对容器顶部的推进量 / 容器高度。
 * 容器还没滚到焦点线时为 0，焦点线扫过容器底部时为 1；容器高度或视口异常时回 0。
 */
export function timelineProgress(
  rectTop: number,
  rectHeight: number,
  viewportHeight: number,
  focusRatio: number = TIMELINE_FOCUS_RATIO,
): number {
  if (!Number.isFinite(rectTop) || rectHeight <= 0 || viewportHeight <= 0) return 0;
  const focusY = viewportHeight * clamp01(focusRatio);
  return round3(clamp01((focusY - rectTop) / rectHeight));
}

/**
 * 当前时间线节点下标：最后一个顶部已越过焦点线的条目；还没到第一条时为 -1（无当前节点）。
 * tops 为各条目相对视口的 top（getBoundingClientRect().top），顺序与渲染顺序一致。
 */
export function activeIndexFromTops(tops: readonly number[], focusY: number): number {
  if (!Number.isFinite(focusY)) return -1;
  let active = -1;
  for (let i = 0; i < tops.length; i += 1) {
    const top = tops[i];
    if (Number.isFinite(top) && top <= focusY) active = i;
  }
  return active;
}

export type TimelineNodeState = 'passed' | 'current' | 'upcoming';

/** 节点相对当前阅读位置的状态：已读过 / 正在读 / 还没读到；activeIndex 为 -1 时全部未读。 */
export function timelineNodeState(index: number, activeIndex: number): TimelineNodeState {
  if (!Number.isFinite(index) || index < 0) return 'upcoming';
  if (activeIndex < 0) return 'upcoming';
  if (index < activeIndex) return 'passed';
  if (index === activeIndex) return 'current';
  return 'upcoming';
}

/** 时间线条目入场参数：reduced-motion 只减弱位移 / 模糊 / 时长，不取消入场动画。 */
export function timelineReveal(reduce: boolean): { y: number; blur: number; duration: number } {
  return reduce ? { y: 4, blur: 2, duration: 0.32 } : { y: 16, blur: 6, duration: 0.55 };
}

/**
 * 粘性滚动进度（0–1）：容器顶部贴住视口顶部后，剩余可滚动距离被走完的比例。
 * 容器比视口矮（没有可粘行程）时：已滚过顶部为 1，否则 0。
 */
export function stickyScrollProgress(rectTop: number, rectHeight: number, viewportHeight: number): number {
  if (!Number.isFinite(rectTop) || rectHeight <= 0 || viewportHeight <= 0) return 0;
  const travel = rectHeight - viewportHeight;
  if (travel <= 0) return rectTop < 0 ? 1 : 0;
  return round3(clamp01(-rectTop / travel));
}

/** 连续位置：progress 映射到 0..count-1，整数点正好落在对应面板上。count<=1 时恒为 0。 */
export function stickyPosition(progress: number, count: number): number {
  if (!Number.isFinite(count) || count <= 1) return 0;
  return round3(clamp01(progress) * (Math.floor(count) - 1));
}

/** 当前面板下标：连续位置四舍五入到最近的面板；count<=0 时为 -1。 */
export function stickyActiveIndex(progress: number, count: number): number {
  if (!Number.isFinite(count) || count <= 0) return -1;
  const total = Math.floor(count);
  return Math.min(total - 1, Math.max(0, Math.round(stickyPosition(progress, total))));
}

export interface StickyLayerState {
  /** 该层在交叉淡化中的权重 0–1（1 为完全当前） */
  weight: number;
  opacity: number;
  /** 纵向位移 px：未到的层在下方等候，已过的层向上退走 */
  y: number;
  scale: number;
  /** 模糊 px，越偏离当前越糊 */
  blur: number;
}

/**
 * 粘性视觉层状态：相邻两层按连续位置做三角权重交叉淡化。
 * reduced-motion 时位移 / 缩放 / 模糊幅度减弱，但交叉淡化照常进行。
 */
export function stickyLayerState(
  progress: number,
  index: number,
  count: number,
  options?: { reduce?: boolean },
): StickyLayerState {
  const reduce = options?.reduce ?? false;
  if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(index) || index < 0) {
    return { weight: 0, opacity: 0, y: 0, scale: 1, blur: 0 };
  }
  const d = stickyPosition(progress, count) - index;
  const ad = Math.abs(d);
  const weight = round3(clamp01(1 - ad));
  const y = d < 0 ? ad * (reduce ? 5 : 16) : -ad * (reduce ? 3 : 10);
  return {
    weight,
    opacity: weight,
    y: round3(y),
    scale: round3(1 - ad * (reduce ? 0.015 : 0.045)),
    blur: round3(ad * (reduce ? 2 : 7)),
  };
}

/** 右侧文案面板透明度：当前面板全显，其余压到下限但仍可读。 */
export function stickyPanelOpacity(progress: number, index: number, count: number): number {
  const { weight } = stickyLayerState(progress, index, count);
  return round3(0.34 + 0.66 * weight);
}

/** 进度分段填充（0–1）：第 index 段在连续位置逼近它时逐步填满，轮到它时正好满格。 */
export function stickySegmentFill(progress: number, index: number, count: number): number {
  if (!Number.isFinite(count) || count <= 0 || !Number.isFinite(index) || index < 0) return 0;
  return round3(clamp01(stickyPosition(progress, count) - index + 1));
}
