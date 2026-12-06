/**
 * fx3 批次3 寄语组纯函数助手（153 AnimatedTestimonials / 152 InfiniteMovingCards）。
 * 全部无副作用：轮播下标、滑动判定、自动轮播节奏、滚动带循环列表与时长、
 * 寄语原始行到卡片数据的映射。供组件与单测共用，不发请求、不改数据逻辑。
 */

export interface GreetingLike {
  id: number | string;
  author_id?: string | null;
  target_id?: string | null;
  content: string;
  created_at?: string | null;
}

export interface GreetingCardData {
  id: number | string;
  content: string;
  authorName: string;
  targetName: string;
  signature: string;
  dateLabel: string;
  initial: string;
}

/** 轮播下标归一化：total<=0 或下标非有限数时回到 0；负数从尾部绕回。 */
export function normalizeCarouselIndex(index: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  if (!Number.isFinite(index)) return 0;
  const t = Math.floor(total);
  const i = Math.floor(index);
  return ((i % t) + t) % t;
}

/** 前进 step 张（默认 1）后的下标，绕回开头。 */
export function nextCarouselIndex(current: number, total: number, step = 1): number {
  const s = Number.isFinite(step) ? Math.floor(step) : 1;
  return normalizeCarouselIndex(current + s, total);
}

/** 后退 step 张（默认 1）后的下标，绕回尾部。 */
export function prevCarouselIndex(current: number, total: number, step = 1): number {
  const s = Number.isFinite(step) ? Math.floor(step) : 1;
  return normalizeCarouselIndex(current - s, total);
}

/**
 * 触屏滑动判定：横向位移达到阈值且横向占优才算切换。
 * 左滑（deltaX<0）看下一张返回 +1，右滑看上一张返回 -1，其余返回 0（不切换，
 * 纵向滚动不受影响）。
 */
export function swipeStep(deltaX: number, deltaY: number, threshold = 42): -1 | 0 | 1 {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return 0;
  const t = Number.isFinite(threshold) && threshold > 0 ? threshold : 42;
  if (Math.abs(deltaX) < t) return 0;
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return 0;
  return deltaX < 0 ? 1 : -1;
}

/** 自动轮播间隔毫秒：减动效时放慢，不停摆。 */
export function autoplayDelayMs(reduced: boolean): number {
  return reduced ? 7200 : 4600;
}

export interface TestimonialMotion {
  /** 入场横向位移 px（按方向取正负） */
  enterX: number;
  /** 退场横向位移 px（与入场反向、幅度略小） */
  exitX: number;
  /** 入场缩放起点 */
  scaleFrom: number;
  /** 入场模糊半径 px */
  blurPx: number;
  /** 过渡时长秒 */
  duration: number;
}

/** 大卡切换动效参数：只动 transform/opacity/filter；减动效时位移/缩放/模糊减小、时长放慢。 */
export function testimonialMotion(reduced: boolean): TestimonialMotion {
  if (reduced) {
    return { enterX: 14, exitX: 10, scaleFrom: 0.99, blurPx: 2, duration: 0.5 };
  }
  return { enterX: 44, exitX: 32, scaleFrom: 0.955, blurPx: 7, duration: 0.42 };
}

export interface AutoplayGate {
  inView: boolean;
  paused: boolean;
  docHidden: boolean;
  count: number;
}

/** 自动轮播是否允许推进：须在视口内、未被按住/悬停暂停、页面可见且至少两张。 */
export function isAutoplayAllowed(gate: AutoplayGate): boolean {
  return gate.inView && !gate.paused && !gate.docHidden && gate.count > 1;
}

/** 取前 max 条做展示子集（入参已按时间倒序，即最新优先）；max 异常时回落默认 8。 */
export function pickGreetings<T>(list: readonly T[], max = 8): T[] {
  const cap = Number.isFinite(max) && max > 0 ? Math.floor(max) : 8;
  return list.slice(0, cap);
}

/**
 * 滚动带循环列表：条数不足 minCount 时按原顺序循环补足，
 * 保证一条带子横向排得满、无缝衔接不断档；空列表返回空。
 */
export function buildLoopGreetings<T>(items: readonly T[], minCount = 4): T[] {
  if (items.length === 0) return [];
  const floor = Number.isFinite(minCount) && minCount > 0 ? Math.floor(minCount) : 4;
  if (items.length >= floor) return [...items];
  const out: T[] = [];
  while (out.length < floor) {
    for (const item of items) {
      if (out.length >= floor) break;
      out.push(item);
    }
  }
  return out;
}

/**
 * 滚动带滚完一圈（单份列表宽度）的时长秒：每张约 4.4 秒，夹在 [16, 64]；
 * 减动效时放慢 1.8 倍，继续滚动不停摆。
 */
export function loopDurationSeconds(count: number, reduced: boolean): number {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 1;
  const base = Math.min(64, Math.max(16, n * 4.4));
  return reduced ? Math.round(base * 1.8 * 10) / 10 : base;
}

/** 署名行：作者 → 对象；无对象为全班；名字缺失回落「同学」。 */
export function greetingSignature(authorName?: string | null, targetName?: string | null): string {
  const author = authorName?.trim() ? authorName.trim() : '同学';
  const target = targetName?.trim() ? targetName.trim() : '全班';
  return `${author} → ${target}`;
}

/** 日期标签：与原列表一致的 MM-DD HH:mm 截取，空值返回空串。 */
export function formatGreetingDate(createdAt?: string | null): string {
  if (!createdAt) return '';
  return createdAt.slice(5, 16).replace('T', ' ');
}

/** 头像占位字：取名字首字（按字素切分，代理对不拆碎）；空名回落「同」。 */
export function initialOf(name?: string | null): string {
  const trimmed = name?.trim() ?? '';
  if (!trimmed) return '同';
  return Array.from(trimmed)[0] ?? '同';
}

/** 寄语原始行 + 名字表 → 卡片展示数据；纯映射，不改原行。 */
export function toGreetingCard(item: GreetingLike, names: Record<string, string>): GreetingCardData {
  const authorName = (item.author_id && names[item.author_id]) || '同学';
  const targetName = item.target_id ? (names[item.target_id] || '同学') : '全班';
  return {
    id: item.id,
    content: item.content ?? '',
    authorName,
    targetName,
    signature: greetingSignature(authorName, targetName),
    dateLabel: formatGreetingDate(item.created_at),
    initial: initialOf(authorName),
  };
}
