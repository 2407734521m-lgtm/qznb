/**
 * fx4 批次2（轻文字组）纯函数助手：326 LetterPullup 字母上拉 /
 * 370 TextEffect 逐词模糊入场 / 328 GradualSpacing 渐进字距。
 * 全部无副作用，供单测与组件共用；减动效只减弱幅度与时长，不停动画。
 * 拆字口径与 fx3 一致：优先 Intl.Segmenter 按字素簇拆（emoji ZWJ 序列、
 * 组合字不拆散），环境不支持时回落 Array.from 按码点拆。
 */

/* ---------------- 通用拆分 ---------------- */

interface GraphemeSegmenter {
  segment(input: string): Iterable<{ segment: string }>;
}
type GraphemeSegmenterCtor = new (
  locales?: string | string[],
  options?: { granularity: 'grapheme' },
) => GraphemeSegmenter;

/** 按字素簇拆分文本：中文逐字、英文逐字母，emoji/组合字保持完整。 */
export function splitGraphemes(text: string): string[] {
  const source = text ?? '';
  if (!source) return [];
  const SegmenterCtor = (Intl as unknown as { Segmenter?: GraphemeSegmenterCtor }).Segmenter;
  if (typeof SegmenterCtor === 'function') {
    const segmenter = new SegmenterCtor(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(source), part => part.segment);
  }
  return Array.from(source);
}

function safeIndex(index: number): number {
  return Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
}

/* ---------------- 326 LetterPullup 字母上拉 ---------------- */

/** 逐字上拉错峰步进（毫秒）：减动效压短，标题更快落定。 */
export function pullupStaggerMs(reduceMotion: boolean): number {
  return reduceMotion ? 22 : 55;
}

/** 第 index 个字的上拉延迟（毫秒）= 基础延迟 + 错峰，非法下标夹紧为 0。 */
export function pullupDelayMs(index: number, reduceMotion: boolean, baseMs = 0): number {
  const base = Number.isFinite(baseMs) ? Math.max(0, baseMs) : 0;
  return base + safeIndex(index) * pullupStaggerMs(reduceMotion);
}

/**
 * 第 index 个字的起始旋转角（度）：确定性伪随机，正常档 [-4, 4]、
 * 减动效收小到 [-1.5, 1.5]，落定时统一回 0（同标题每次渲染一致）。
 */
export function pullupRotationDeg(index: number, reduceMotion: boolean): number {
  const x = Math.sin((safeIndex(index) + 1) * 91.7) * 24634.6345;
  const frac = x - Math.floor(x);
  const range = reduceMotion ? 1.5 : 4;
  return Math.round((frac * range * 2 - range) * 10) / 10;
}

export interface PullupMotion {
  /** 单字上拉时长（毫秒） */
  durationMs: number;
  /** 起始下沉比例（相对字高百分比，遮罩内升起） */
  fromYPercent: number;
}

/** 上拉动效参数：减动效只把升起距离与时长收小，逐字上拉照常。 */
export function pullupMotion(reduceMotion: boolean): PullupMotion {
  return reduceMotion
    ? { durationMs: 260, fromYPercent: 45 }
    : { durationMs: 520, fromYPercent: 110 };
}

/** 整行上拉总时长（毫秒）：最后一字落定的时刻，供同屏副文案排队。 */
export function pullupTotalMs(count: number, reduceMotion: boolean, baseMs = 0): number {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const lastDelay = total > 0 ? pullupDelayMs(total - 1, reduceMotion, baseMs) : Math.max(0, baseMs || 0);
  return lastDelay + pullupMotion(reduceMotion).durationMs;
}

/**
 * 相册 hero 编排：副文案在标题最后一字落定前 140ms 接棒（减动效 60ms），
 * 标题先行、副文案后入，两段不叠加打架也不留空档；结果不为负。
 */
export function heroSubtitleBaseMs(titleCount: number, reduceMotion: boolean): number {
  const overlap = reduceMotion ? 60 : 140;
  return Math.max(0, pullupTotalMs(titleCount, reduceMotion) - overlap);
}

/* ---------------- 370 TextEffect 逐词模糊入场 ---------------- */

/** 逐词显现步进（毫秒）：减动效压短，整句更快读完。 */
export function textEffectStepMs(reduceMotion: boolean): number {
  return reduceMotion ? 26 : 68;
}

/** 逐词延迟封顶（毫秒，不含基础延迟）：长句尾部不拖尾。 */
export const TEXT_EFFECT_DELAY_CAP_MS = 1500;

/** 第 index 个词的显现延迟（毫秒）= 基础延迟 + 步进×下标（步进部分封顶）。 */
export function textEffectDelayMs(index: number, reduceMotion: boolean, baseMs = 0): number {
  const base = Number.isFinite(baseMs) ? Math.max(0, baseMs) : 0;
  const stepPart = Math.min(safeIndex(index) * textEffectStepMs(reduceMotion), TEXT_EFFECT_DELAY_CAP_MS);
  return base + stepPart;
}

export interface TextEffectMotion {
  /** 单词显现时长（毫秒） */
  durationMs: number;
  /** 起始模糊（px） */
  blurPx: number;
  /** 起始下沉距离（px） */
  risePx: number;
}

/** 逐词动效参数：减动效只把模糊/位移/时长收小，逐词显现照常。 */
export function textEffectMotion(reduceMotion: boolean): TextEffectMotion {
  return reduceMotion
    ? { durationMs: 240, blurPx: 2, risePx: 2 }
    : { durationMs: 480, blurPx: 9, risePx: 7 };
}

/* ---------------- 328 GradualSpacing 渐进字距 ---------------- */

export interface GradualSpacingMotion {
  /** 起始字距（em，宽） */
  fromEm: number;
  /** 落定字距（em，与 .page .hero h1 的 .035em 对齐，动画后交回 CSS） */
  toEm: number;
  /** 收拢时长（毫秒） */
  durationMs: number;
  /** 基础延迟（毫秒） */
  delayMs: number;
}

/** 渐进字距参数：减动效只把字距差与时长收小，收拢入场照常。 */
export function gradualSpacingMotion(reduceMotion: boolean): GradualSpacingMotion {
  return reduceMotion
    ? { fromEm: 0.14, toEm: 0.035, durationMs: 420, delayMs: 30 }
    : { fromEm: 0.34, toEm: 0.035, durationMs: 920, delayMs: 60 };
}
