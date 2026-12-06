/**
 * fx4 批次2 数字组纯函数助手：366 AnimatedNumber 逐位滚动数字 /
 * 367 SlidingNumber 滑动数字 / 368 BorderTrail 边框拖尾。
 * 全部无副作用，供单测与组件共用。只算数值与文案，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx4 一致：只减弱幅度与速度，不整卡静止。
 *
 * 与既有数字效果的区别：
 * - 11 NumberTicker（fx）：framer 弹簧插值整值文本，数字逐个跳变；
 * - 110 CountUp（fx3）：rAF 缓动插值整值文本，可带前后缀；
 * - 366 AnimatedNumber：每一位是独立滚轮（0-9 纵列 translateY 滚动），
 *   入视一次逐位错峰滚到目标位，之后值变化时滚轮平滑续滚；
 * - 367 SlidingNumber：值变化时每一位旧字滑出、新字滑入（方向随增减），
 *   不做入视计数，专供倒计时这类持续变化的数字。
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* ---------- 366 AnimatedNumber 逐位滚动 ---------- */

/** 计数归一：非有限回 0，负数夹到 0，小数四舍五入到整数。 */
export function normalizeCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

/** 逐位拆分：1204 → [1,2,0,4]，0 → [0]。 */
export function digitColumns(value: number): number[] {
  const n = normalizeCount(value);
  return String(n).split('').map(ch => ch.charCodeAt(0) - 48);
}

/** zh-CN 千分位分组文本：1204 → "1,204"。 */
export function formatGroupedCount(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(normalizeCount(value));
}

export type GroupedToken =
  | { type: 'digit'; digit: number }
  | { type: 'sep'; char: string };

/** 分组文本拆成渲染令牌：数字位走滚轮，分隔符静态呈现。 */
export function groupedTokens(value: number): GroupedToken[] {
  return formatGroupedCount(value).split('').map(ch => (
    ch >= '0' && ch <= '9'
      ? { type: 'digit' as const, digit: ch.charCodeAt(0) - 48 }
      : { type: 'sep' as const, char: ch }
  ));
}

/** 滚轮滚动时长（ms）；减弱动效时加快但仍完整滚动。 */
export const DIGIT_WHEEL_DURATION_MS = 900;
export const DIGIT_WHEEL_DURATION_REDUCED_MS = 360;

export function digitWheelDurationMs(reduced = false): number {
  return reduced ? DIGIT_WHEEL_DURATION_REDUCED_MS : DIGIT_WHEEL_DURATION_MS;
}

/** 逐位错峰延迟：从左到右每位 +70ms（减弱动效 +25ms），封顶防长数字拖尾。 */
export const DIGIT_WHEEL_STAGGER_MS = 70;
export const DIGIT_WHEEL_STAGGER_REDUCED_MS = 25;
export const DIGIT_WHEEL_MAX_DELAY_MS = 350;

export function digitWheelDelayMs(index: number, reduced = false): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const step = reduced ? DIGIT_WHEEL_STAGGER_REDUCED_MS : DIGIT_WHEEL_STAGGER_MS;
  return Math.min(i * step, DIGIT_WHEEL_MAX_DELAY_MS);
}

/** 滚轮纵列位移（em）：显示 digit 时整列上移 digit 个字高。 */
export function digitWheelOffsetEm(digit: number): number {
  const d = Number.isFinite(digit) ? Math.min(9, Math.max(0, Math.floor(digit))) : 0;
  return d === 0 ? 0 : -d;
}

/** 无障碍全文：前缀 + 分组数字 + 后缀，与视觉文本一致。 */
export function animatedNumberLabel(value: number, prefix = '', suffix = ''): string {
  return `${prefix}${formatGroupedCount(value)}${suffix}`;
}

/**
 * 发现页成员计数拆分：与 fx3 memberCountLabel 同口径——
 * 未加载或 0 人回 null（呈现回落纯文本「班级成员」）；
 * 达上限时数字只数到上限、后缀带「+」；其余数字为真实人数。
 * value + suffix 拼回的文本与 memberCountLabel 输出一致。
 */
export function splitCountLabel(
  count: number,
  limit: number,
  loaded = true,
): { value: number; suffix: string } | null {
  if (!loaded) return null;
  const n = normalizeCount(count);
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : n;
  if (n <= 0) return null;
  if (n >= cap) return { value: cap, suffix: '+ 位成员' };
  return { value: n, suffix: ' 位成员' };
}

/* ---------- 367 SlidingNumber 滑动数字 ---------- */

/**
 * 倒计时天/小时拆分：口径与胶囊页 countdown() 完全一致
 * （864e5 一天、36e5 一小时、向下取整）；已到期或非法回 null，
 * 调用方回落原 countdown 文本。
 */
export function countdownDayHour(diffMs: number): { days: number; hours: number } | null {
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  const days = Math.floor(diffMs / 864e5);
  const hours = Math.floor((diffMs % 864e5) / 36e5);
  return { days, hours };
}

/** 按 pad 左补零拆位：splitDigits(5, 2) → [0,5]；pad=0 不补。 */
export function splitDigits(value: number, pad = 0): number[] {
  const digits = digitColumns(value);
  const target = Number.isFinite(pad) ? Math.min(12, Math.max(0, Math.floor(pad))) : 0;
  while (digits.length < target) digits.unshift(0);
  return digits;
}

/**
 * 滑动方向：值变大回 1（新字自下滚入，像里程表进位），
 * 值变小回 -1（新字自上落下，倒计时递减），不变回 0。
 */
export function digitSlideDirection(prev: number, next: number): 1 | -1 | 0 {
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return 0;
  if (next > prev) return 1;
  if (next < prev) return -1;
  return 0;
}

/** 单字滑动时长（ms）；减弱动效时加快。 */
export const SLIDING_DIGIT_DURATION_MS = 420;
export const SLIDING_DIGIT_DURATION_REDUCED_MS = 200;

export function slidingDigitDurationMs(reduced = false): number {
  return reduced ? SLIDING_DIGIT_DURATION_REDUCED_MS : SLIDING_DIGIT_DURATION_MS;
}

/** 单字滑动行程（字高百分比）；减弱动效时收小行程但仍滑动。 */
export function slidingDigitOffsetPct(reduced = false): number {
  return reduced ? 45 : 100;
}

/* ---------- 368 BorderTrail 边框拖尾 ---------- */

/** 一圈巡游时长（ms）；减弱动效时放慢但仍巡游。 */
export const TRAIL_DURATION_MS = 5200;
export const TRAIL_DURATION_REDUCED_MS = 9000;

export function trailDurationMs(reduced = false): number {
  return reduced ? TRAIL_DURATION_REDUCED_MS : TRAIL_DURATION_MS;
}

/** 拖尾两段长度（pathLength=100 口径）：近尾亮而短，远尾淡而长。 */
export const TRAIL_NEAR_LENGTH = 10;
export const TRAIL_FAR_LENGTH = 22;
/** 光点头的虚线长：近 0 长 + 圆头线帽即一颗圆点。 */
export const TRAIL_HEAD_LENGTH = 0.1;

export interface TrailSegment {
  key: 'far' | 'near' | 'head';
  /** stroke-dasharray（pathLength=100 口径） */
  dash: string;
  /** 该段起点落后光点头的路径长度 */
  lag: number;
}

/** 拖尾三段：远尾、近尾、光点头，渲染顺序即由淡到亮。 */
export function trailSegments(): TrailSegment[] {
  return [
    { key: 'far', dash: `${TRAIL_FAR_LENGTH} ${100 - TRAIL_FAR_LENGTH}`, lag: TRAIL_FAR_LENGTH },
    { key: 'near', dash: `${TRAIL_NEAR_LENGTH} ${100 - TRAIL_NEAR_LENGTH}`, lag: TRAIL_NEAR_LENGTH },
    { key: 'head', dash: `${TRAIL_HEAD_LENGTH} ${100 - TRAIL_HEAD_LENGTH}`, lag: 0 },
  ];
}

/**
 * 各段动画延迟（ms，负值=提前进入周期）：三段共用同一条
 * dashoffset 0→-100 的线性动画，靠相位差让拖尾缀在光点头之后。
 * 以远尾为相位基准（延迟 0），近尾与光点头按落后差提前。
 */
export function trailPhaseDelayMs(lag: number, durationMs: number): number {
  const safeLag = Number.isFinite(lag) ? Math.min(100, Math.max(0, lag)) : 0;
  const safeDuration = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : TRAIL_DURATION_MS;
  const delay = -((TRAIL_FAR_LENGTH - safeLag) / 100) * safeDuration;
  return delay === 0 ? 0 : delay;
}

/** 某进度下光点头在路径上的位置（0..100），供单测校验相位口径。 */
export function trailHeadPosition(progress: number): number {
  return clamp01(progress) * 100;
}

/**
 * 边框矩形几何：按宿主实测宽高内缩半个线宽，圆角夹进半宽/半高，
 * 宿主圆角非法（NaN/负）时回落 14px，与站内卡片常用圆角一致。
 */
export function trailRectGeometry(
  width: number,
  height: number,
  radius: number,
  strokeWidth = 2,
): { x: number; y: number; width: number; height: number; rx: number } {
  const w = Number.isFinite(width) ? Math.max(0, width) : 0;
  const h = Number.isFinite(height) ? Math.max(0, height) : 0;
  const sw = Number.isFinite(strokeWidth) && strokeWidth > 0 ? strokeWidth : 2;
  const inset = sw / 2;
  const rectW = Math.max(0, w - sw);
  const rectH = Math.max(0, h - sw);
  const rawRadius = Number.isFinite(radius) && radius >= 0 ? radius : 14;
  const rx = Math.min(rawRadius, rectW / 2, rectH / 2);
  return { x: inset, y: inset, width: rectW, height: rectH, rx };
}

export interface TrailCandidate {
  id: number;
  /** 开启日期 YYYY-MM-DD */
  openAt: string;
}

/**
 * 拖尾归属：只给「下一颗未开启胶囊」（开启日期最早且晚于今天）一卡，
 * 同日并列取列表中靠前者；无未开启胶囊回 null（一屏至多一处拖尾）。
 */
export function pickTrailCapsuleId(candidates: TrailCandidate[], today: string): number | null {
  let best: TrailCandidate | null = null;
  for (const c of candidates) {
    if (!c || typeof c.openAt !== 'string' || c.openAt <= today) continue;
    if (!best || c.openAt < best.openAt) best = c;
  }
  return best ? best.id : null;
}
