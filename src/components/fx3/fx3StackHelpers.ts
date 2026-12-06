/**
 * CardStack（第三轮 151）纯函数助手：精选帖挑选 / 堆叠层级样式 /
 * 抽换判定 / 队列轮换 / 摘要与媒体判定。全部无副作用，供单测与组件共用。
 * 只做呈现层派生，不新增请求、不改数据逻辑。
 */

/** 卡堆最多展示的精选条数。 */
export const STACK_MAX_CARDS = 5;
/** 卡堆同时可见的层数（更深的层只作轮换储备，opacity 0）。 */
export const STACK_VISIBLE_DEPTH = 3;
/** 拖动超过此距离（px）即抽走当前卡。 */
export const STACK_DISMISS_OFFSET_PX = 88;
/** 拖动释放速度超过此值（px/s）即抽走当前卡（快速轻甩）。 */
export const STACK_DISMISS_VELOCITY = 480;
/** 精选卡正文摘要上限字数。 */
export const STACK_EXCERPT_MAX = 90;

export interface StackPostLike {
  id: number;
  created_at: string;
  moderation_status?: string | null;
  is_featured?: boolean | null;
}

export interface PickFeaturedOptions {
  /** 最多取几条，默认 STACK_MAX_CARDS */
  limit?: number;
  /** 最少要有几条点赞>0 的帖子才展示卡堆，默认 2 */
  minCount?: number;
}

/**
 * 从已加载帖子中挑「精选」：点赞数倒序，次序键依次为精选标记、新帖优先、id 倒序（稳定排序）。
 * 只收点赞数 > 0 的帖子；已隐藏帖不进精选区（与列表的隐藏呈现保持一致，不额外曝光）。
 * 合格条数不足 minCount 时返回空数组（调用方据此不渲染卡堆）。
 */
export function pickFeaturedPosts<T extends StackPostLike>(
  posts: readonly T[],
  likes: Readonly<Record<number, number>>,
  options: PickFeaturedOptions = {},
): T[] {
  const limit = Math.max(0, Math.floor(options.limit ?? STACK_MAX_CARDS));
  const minCount = Math.max(1, Math.floor(options.minCount ?? 2));
  if (!posts.length || limit === 0) return [];
  const likeOf = (p: T) => {
    const n = likes[p.id];
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };
  const candidates = posts.filter(p => p.moderation_status !== 'hidden' && likeOf(p) > 0);
  candidates.sort((a, b) => {
    const byLikes = likeOf(b) - likeOf(a);
    if (byLikes !== 0) return byLikes;
    const byFeatured = Number(b.is_featured === true) - Number(a.is_featured === true);
    if (byFeatured !== 0) return byFeatured;
    const byTime = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    if (Number.isFinite(byTime) && byTime !== 0) return byTime;
    return b.id - a.id;
  });
  const picked = candidates.slice(0, limit);
  return picked.length >= minCount ? picked : [];
}

export interface StackDepthStyle {
  /** 纵向错位 px */
  y: number;
  /** 缩放 */
  scale: number;
  /** 旋转 deg */
  rotate: number;
  /** 透明度 0–1 */
  opacity: number;
  /** 堆叠层级（越大越靠前） */
  zIndex: number;
}

/**
 * 第 depth 层卡片的静止堆叠样式（depth 0 为最前卡）。
 * 后层逐层下移、缩小、交替微旋；超出可见层数的卡 opacity 0（仍保留在队列中待轮换）。
 * reduce=true 时只减弱错位/旋转/缩放幅度，不整卡静止（动画与拖动照常）。
 */
export function stackDepthStyle(depth: number, reduce = false): StackDepthStyle {
  const d = Number.isFinite(depth) ? Math.max(0, Math.floor(depth)) : 0;
  const amp = reduce ? 0.45 : 1;
  const zIndex = 30 - d;
  if (d === 0) return { y: 0, scale: 1, rotate: 0, opacity: 1, zIndex };
  if (d === 1) return { y: Math.round(10 * amp), scale: 1 - 0.04 * amp, rotate: 1.3 * amp, opacity: 1, zIndex };
  if (d === 2) return { y: Math.round(19 * amp), scale: 1 - 0.08 * amp, rotate: -1.7 * amp, opacity: 1, zIndex };
  return { y: Math.round(19 * amp), scale: 1 - 0.08 * amp, rotate: 0, opacity: 0, zIndex };
}

/**
 * 拖动释放时是否抽走当前卡：位移或速度任一过阈即抽走；
 * 方向取位移符号，位移为 0 时取速度符号（纯甩动）。
 */
export function stackDismissDecision(
  offsetX: number,
  velocityX: number,
  thresholds: { offset?: number; velocity?: number } = {},
): { dismiss: boolean; direction: 1 | -1 } {
  const offsetLimit = thresholds.offset ?? STACK_DISMISS_OFFSET_PX;
  const velocityLimit = thresholds.velocity ?? STACK_DISMISS_VELOCITY;
  const offset = Number.isFinite(offsetX) ? offsetX : 0;
  const velocity = Number.isFinite(velocityX) ? velocityX : 0;
  const dismiss = Math.abs(offset) >= offsetLimit || Math.abs(velocity) >= velocityLimit;
  const direction: 1 | -1 = offset !== 0 ? (offset > 0 ? 1 : -1) : velocity < 0 ? -1 : 1;
  return { dismiss, direction };
}

/**
 * 抽走一张卡后的新队列：被抽走的卡移到队尾（循环轮换），其余相对次序不变。
 * 队列长度 ≤1 或目标不在队列中时原样返回（不制造空堆）。
 */
export function rotateStackOrder(order: readonly number[], dismissedId: number): number[] {
  if (order.length <= 1 || !order.includes(dismissedId)) return [...order];
  return [...order.filter(id => id !== dismissedId), dismissedId];
}

/**
 * 把当前队列与最新精选 id 集合对齐：保留仍存在的卡的相对次序，
 * 新入选的卡按精选次序追加到队尾；已掉出精选的卡移除。
 */
export function reconcileStackOrder(order: readonly number[], featuredIds: readonly number[]): number[] {
  const featured = new Set(featuredIds);
  const kept = order.filter(id => featured.has(id));
  const keptSet = new Set(kept);
  const added = featuredIds.filter(id => !keptSet.has(id));
  return [...kept, ...added];
}

/** 卡面正文摘要：折叠空白后截断，超长加省略号；空正文返回占位文案。 */
export function stackExcerpt(content: string, max = STACK_EXCERPT_MAX): string {
  const text = (content ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '（图片动态）';
  const limit = Math.max(1, Math.floor(max));
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

/** 签名 URL 是否为图片（卡面只做图片缩略，视频不进卡堆缩略位）。 */
export function isStackImageUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const path = url.split(/[?#]/)[0].toLowerCase();
  return /\.(jpe?g|png|webp|gif|avif|bmp)$/.test(path);
}
