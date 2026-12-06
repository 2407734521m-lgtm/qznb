/**
 * fx4 菜单组纯函数（批次3）：249 ScrollStack 滚动叠卡 / 250 StaggeredMenu 错落菜单 /
 * 235 BubbleMenu 气泡菜单共用的数值与分组逻辑。全部纯函数、无副作用，
 * 组件只消费这里算出的 transform / opacity / delay 数值。
 * reduced-motion 只减弱幅度与时长，不整卡静止。
 */

/** 把任意数值夹到 [0, 1]，非有限值按 0 处理。 */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* ---------------- 249 ScrollStack 滚动叠卡 ---------------- */

/** 叠卡粘性顶边基准：大标题吸顶条 44px + 12px 间距。 */
export const STACK_BASE_TOP_PX = 56;
/** 每深一层露出的顶部条带高度。 */
export const STACK_PEEK_PX = 8;
export const STACK_PEEK_REDUCED_PX = 5;
/** 顶边偏移封顶层数：更深的卡与第 5 层同顶边整张盖住，避免偏移无限累积。 */
export const STACK_MAX_DEPTH = 5;
/** 卡高与视口的判定余量：卡高超过「视口高 - 顶边 - 余量」就不参与粘性叠卡。 */
export const STACK_FIT_MARGIN_PX = 12;

/** 第 index 张卡的粘性顶边（px）：逐张下移一条 peek，封顶后同顶边。 */
export function stackTopOffsetPx(index: number, reduce = false): number {
  const depth = Math.min(Math.max(0, Math.floor(index) || 0), STACK_MAX_DEPTH);
  return STACK_BASE_TOP_PX + depth * (reduce ? STACK_PEEK_REDUCED_PX : STACK_PEEK_PX);
}

/**
 * 被盖进度：scrollY 到达「卡顶抵达粘性顶边」处为 0，再滚动一整张卡高为 1
 * （卡底抵达顶边、后卡整张盖住）。itemDocTop 为卡顶的文档绝对位置。
 */
export function stackCoverProgress(scrollY: number, itemDocTop: number, itemHeight: number, topPx: number): number {
  if (!Number.isFinite(scrollY) || !Number.isFinite(itemDocTop) || !Number.isFinite(itemHeight) || itemHeight <= 0) return 0;
  return clamp01((scrollY - (itemDocTop - topPx)) / itemHeight);
}

/**
 * 卡片被后卡覆盖进度 progress（0=刚粘住，1=被整张盖住）→ 前卡的缩小/上移/变淡。
 * 只动 transform / opacity；reduce 时幅度减半以上但仍有可见变化。
 */
export function stackCoverStyle(progress: number, reduce = false): { scale: number; y: number; opacity: number } {
  const p = clamp01(progress);
  const shrink = reduce ? 0.03 : 0.07;
  const lift = reduce ? 4 : 10;
  const fade = reduce ? 0.15 : 0.4;
  return {
    scale: 1 - p * shrink,
    y: 0 - p * lift,
    opacity: 1 - p * fade,
  };
}

/**
 * 卡片是否适合参与粘性叠卡：卡高必须完整装进「顶边到视口底」的可用区，
 * 否则粘住后下半截内容会被后卡盖住读不到——这类卡走普通流式排布。
 */
export function isStackableHeight(cardHeightPx: number, viewportHeightPx: number, topPx: number): boolean {
  if (!Number.isFinite(cardHeightPx) || !Number.isFinite(viewportHeightPx) || cardHeightPx <= 0) return false;
  return cardHeightPx <= viewportHeightPx - topPx - STACK_FIT_MARGIN_PX;
}

/* ---------------- 250 StaggeredMenu 错落菜单 ---------------- */

export const STAGGER_STEP_MS = 55;
export const STAGGER_STEP_REDUCED_MS = 25;
export const STAGGER_CAP_MS = 520;
export const STAGGER_CAP_REDUCED_MS = 240;

/** 第 index 项的错落延迟（ms）：逐项递增、封顶，避免长菜单尾项等太久。 */
export function staggerDelayMs(index: number, reduce = false): number {
  const i = Math.max(0, Math.floor(index) || 0);
  const step = reduce ? STAGGER_STEP_REDUCED_MS : STAGGER_STEP_MS;
  const cap = reduce ? STAGGER_CAP_REDUCED_MS : STAGGER_CAP_MS;
  return Math.min(i * step, cap);
}

/** 菜单项弹入的起始位移/缩放与时长；reduce 减小位移与时长但不静止。 */
export function staggerItemMotion(reduce = false): { y: number; scale: number; durationMs: number } {
  return reduce
    ? { y: 6, scale: 0.985, durationMs: 220 }
    : { y: 14, scale: 0.96, durationMs: 380 };
}

export interface MenuCategoryGroup<T> {
  category: string;
  items: T[];
}

/** 按 category 分组并保持条目与分组的首次出现顺序（不重排、不丢项）。 */
export function groupMenuByCategory<T extends { category: string }>(items: readonly T[]): MenuCategoryGroup<T>[] {
  const groups: MenuCategoryGroup<T>[] = [];
  const byCategory = new Map<string, MenuCategoryGroup<T>>();
  for (const item of items) {
    let group = byCategory.get(item.category);
    if (!group) {
      group = { category: item.category, items: [] };
      byCategory.set(item.category, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/**
 * 分组菜单里某个条目的全局错落序号：每组组头也占一个序号，
 * 组头先入场、组内条目随后，整体是一条连续的错落序列。
 */
export function menuSequenceIndex(groupIndex: number, itemIndex: number, groupSizes: readonly number[]): number {
  let sequence = 0;
  for (let g = 0; g < groupIndex; g += 1) {
    sequence += 1 + (groupSizes[g] ?? 0);
  }
  return sequence + 1 + Math.max(0, itemIndex);
}

/** 组头自身的错落序号（该组第一个序号）。 */
export function menuGroupSequenceIndex(groupIndex: number, groupSizes: readonly number[]): number {
  let sequence = 0;
  for (let g = 0; g < groupIndex; g += 1) {
    sequence += 1 + (groupSizes[g] ?? 0);
  }
  return sequence;
}

/* ---------------- 235 BubbleMenu 气泡菜单 ---------------- */

export const BUBBLE_STEP_MS = 45;
export const BUBBLE_STEP_REDUCED_MS = 20;
export const BUBBLE_ARC_PX = 14;
export const BUBBLE_ARC_REDUCED_PX = 5;

/**
 * 第 index 个子气泡的展开布局：沿一条浅弧排开（中间最高、两端低），
 * 逐个延迟弹开；reduce 时弧度变浅、起始缩放更接近 1、延迟更短。
 */
export function bubbleLayout(index: number, count: number, reduce = false): { y: number; delayMs: number; fromScale: number } {
  const total = Math.max(1, Math.floor(count) || 1);
  const i = Math.min(Math.max(0, Math.floor(index) || 0), total - 1);
  const arc = reduce ? BUBBLE_ARC_REDUCED_PX : BUBBLE_ARC_PX;
  const t = total === 1 ? 0.5 : (i + 0.5) / total;
  const y = -Math.round(arc * Math.sin(Math.PI * t));
  return {
    y,
    delayMs: i * (reduce ? BUBBLE_STEP_REDUCED_MS : BUBBLE_STEP_MS),
    fromScale: reduce ? 0.75 : 0.3,
  };
}

/** 主气泡按钮的无障碍名（展开/收起两态）。 */
export function bubbleMainLabel(open: boolean): string {
  return open ? '收起快捷气泡' : '展开快捷气泡';
}
