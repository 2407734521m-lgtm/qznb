/**
 * fx4 批次4 纯函数助手：358 消散输入 / 334 主题切换过渡 / 361 遮罩显影 / 269 彗星拨盘。
 * 全部无副作用，供单测与组件共用；只算数值与文案，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx4 一致：只减弱幅度与速度，不整卡静止。
 *
 * 与既有效果的分工：
 * - 358 与 fx4 InputGlow（382 发光输入）不同：382 只做聚焦光晕边框，本批做
 *   placeholder 轮换 + 输入/提交时文字消散；
 * - 334 与 284 SunMoonToggle 分工：284 是开关本体（滑钮/日月形变/氛围状态与
 *   白昼覆盖样式），334 只加切换时的圆形扩散过渡层，不改开关与氛围逻辑；
 * - 361 与 fx3 BlurFade（127）不同：127 是模糊淡入，本批是渐变遮罩扫过显影；
 * - 269 与 fx AnimatedCircularProgress 不同：后者是静态入视进度环，本批是
 *   带彗星巡游、可拖动/键盘切换指标的拨盘，进度环只作拨盘底环复用其口径。
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function safeIndex(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/* ---------- 358 PlaceholdersAndVanishInput 消散输入 ---------- */

/** 发现页搜索提示语轮换表：多条提示轮流淡入淡出，指向动态内容搜索面。 */
export const VANISH_PLACEHOLDERS: readonly string[] = [
  '搜索动态：试试「运动会」',
  '搜一句你记得的动态内容…',
  '搜索动态：试试「生日快乐」',
  '想找哪条动态？输入关键词',
  '搜索动态：试试「合唱」',
];

/** 下一条提示语下标：循环推进，表为空或只有一条时恒为 0。 */
export function nextPlaceholderIndex(current: number, count: number): number {
  const total = safeIndex(count);
  if (total <= 1) return 0;
  return (safeIndex(current) + 1) % total;
}

/** 提示语停留时长（毫秒）：减动效停留更久、切换更缓，但仍轮换。 */
export function placeholderHoldMs(reduceMotion: boolean): number {
  return reduceMotion ? 4200 : 2800;
}

/** 提示语切换淡出时长（毫秒）：旧提示先消散再换新提示。 */
export function placeholderFadeMs(reduceMotion: boolean): number {
  return reduceMotion ? 160 : 240;
}

export interface VanishMotion {
  /** 单字消散时长（毫秒） */
  charMs: number;
  /** 逐字错峰步进（毫秒） */
  staggerMs: number;
  /** 消散时上飘距离（px） */
  risePx: number;
  /** 消散模糊半径（px） */
  blurPx: number;
}

/** 消散动效参数：减动效只收小上飘与模糊、压缩错峰，消散照常发生。 */
export function vanishMotion(reduceMotion: boolean): VanishMotion {
  return reduceMotion
    ? { charMs: 200, staggerMs: 14, risePx: 4, blurPx: 3 }
    : { charMs: 340, staggerMs: 26, risePx: 10, blurPx: 6 };
}

/** 第 index 个字消散延迟（毫秒）：从左到右逐字消散，长文本步进自动压缩防拖尾。 */
export function vanishCharDelayMs(index: number, count: number, reduceMotion: boolean): number {
  const motion = vanishMotion(reduceMotion);
  const total = safeIndex(count);
  const i = Math.min(safeIndex(index), Math.max(0, total - 1));
  const step = total > 16 ? Math.max(8, Math.floor(motion.staggerMs * 16 / total)) : motion.staggerMs;
  return i * step;
}

/** 整段文字消散总时长（毫秒）：组件据此在消散结束后提交搜索。 */
export function vanishTotalMs(text: string, reduceMotion: boolean): number {
  const chars = Array.from(text ?? '');
  if (chars.length === 0) return 0;
  const motion = vanishMotion(reduceMotion);
  return vanishCharDelayMs(chars.length - 1, chars.length, reduceMotion) + motion.charMs;
}

/** 逐字拆分：按码点拆，避免把 emoji/生僻字拆成半个代理对。 */
export function splitVanishChars(text: string): string[] {
  return Array.from(text ?? '');
}

/* ---------- 334 AnimatedThemeToggler 主题切换过渡 ---------- */

/**
 * 圆形扩散半径（px）：从开关中心到容器四角的最远距离，保证圆能盖满全页。
 * 坐标系为容器内像素坐标；非法输入回退 0。
 */
export function themeRevealRadiusPx(originX: number, originY: number, width: number, height: number): number {
  const w = Number.isFinite(width) ? Math.max(0, width) : 0;
  const h = Number.isFinite(height) ? Math.max(0, height) : 0;
  const x = Number.isFinite(originX) ? originX : 0;
  const y = Number.isFinite(originY) ? originY : 0;
  return Math.ceil(Math.max(
    Math.hypot(x, y),
    Math.hypot(w - x, y),
    Math.hypot(x, h - y),
    Math.hypot(w - x, h - y),
  ));
}

/** clip-path 圆形字符串：circle(r at x y)，数值取整避免亚像素抖动。 */
export function clipCircleCss(radiusPx: number, originX: number, originY: number): string {
  const r = Math.max(0, Math.round(Number.isFinite(radiusPx) ? radiusPx : 0));
  const x = Math.round(Number.isFinite(originX) ? originX : 0);
  const y = Math.round(Number.isFinite(originY) ? originY : 0);
  return `circle(${r}px at ${x}px ${y}px)`;
}

export interface ThemeRevealTiming {
  /** 圆形扩散时长（毫秒），恒 ≤600 */
  expandMs: number;
  /** 扩散到何时翻转氛围（毫秒）：圆基本盖满后翻，翻转藏在遮罩下 */
  flipAtMs: number;
  /** 翻转后遮罩淡出时长（毫秒） */
  fadeMs: number;
}

/** 334 过渡时序：减动效扩散更快、淡出更短，但仍是圆形扩散而非瞬切。 */
export function themeRevealTiming(reduceMotion: boolean): ThemeRevealTiming {
  return reduceMotion
    ? { expandMs: 260, flipAtMs: 150, fadeMs: 120 }
    : { expandMs: 540, flipAtMs: 380, fadeMs: 170 };
}

/** 过渡总时长（毫秒）：组件据此卸载过渡层。 */
export function themeRevealTotalMs(reduceMotion: boolean): number {
  const t = themeRevealTiming(reduceMotion);
  return t.expandMs + t.fadeMs;
}

/* ---------- 361 SVGMaskEffect 遮罩显影 ---------- */

export interface MaskSweepMotion {
  /** 遮罩扫过时长（毫秒） */
  sweepMs: number;
  /** 显影时上浮距离（px） */
  risePx: number;
  /** 遮罩渐变软边宽度（百分比点）：越大扫过边缘越柔 */
  softEdgePct: number;
}

/** 遮罩显影参数：减动效只收小上浮、加快扫过，显影照常发生。 */
export function maskSweepMotion(reduceMotion: boolean): MaskSweepMotion {
  return reduceMotion
    ? { sweepMs: 420, risePx: 4, softEdgePct: 18 }
    : { sweepMs: 780, risePx: 12, softEdgePct: 26 };
}

/** 第 index 张卡的显影延迟（毫秒）：错峰入场，超过 6 张后不再累加防长列表拖尾。 */
export function maskRevealDelayMs(index: number, reduceMotion: boolean): number {
  const capped = Math.min(safeIndex(index), 6);
  return capped * (reduceMotion ? 40 : 80);
}

/** 遮罩总时长（毫秒）：组件据此在扫过结束后撤掉遮罩、恢复卡片阴影。 */
export function maskRevealTotalMs(index: number, reduceMotion: boolean): number {
  return maskRevealDelayMs(index, reduceMotion) + maskSweepMotion(reduceMotion).sweepMs;
}

/**
 * 遮罩渐变（mask-image 值）：105° 斜扫，实心段后接 softEdgePct 宽的渐隐软边。
 * 配合 mask-size 260% 与 mask-position 100%→0% 实现扫过显影：
 * 透明点落在渐变 65% 处，保证起始位（position 100%）整卡被遮住、
 * 终点位（position 0%）整卡实心可见。
 */
export function maskGradientCss(reduceMotion: boolean): string {
  const soft = maskSweepMotion(reduceMotion).softEdgePct;
  const transparentAt = 65;
  const solidEnd = transparentAt - soft;
  return `linear-gradient(105deg, #000 ${solidEnd}%, transparent ${transparentAt}%)`;
}

/* ---------- 269 CometDial 彗星拨盘 ---------- */

export interface DialMetric {
  id: string;
  /** 指标名（拨盘中心与无障碍文案） */
  label: string;
  value: number;
  max: number;
  /** 中心读数文本，如「5/7」 */
  centerText: string;
  /** 指标说明小字 */
  note: string;
  /** 环与彗星颜色 */
  color: string;
}

/**
 * 拨盘指标表：只用 get_my_growth_summary 已有返回派生（活跃天数 + 荣誉达成数），
 * 零新增请求。两指标各占半圈扇区，拖动/点按/方向键在两者间切换。
 */
export function buildDialMetrics(activeDays: number, earnedCount: number, badgeTotal: number): DialMetric[] {
  const days = Number.isFinite(activeDays) ? Math.max(0, Math.floor(activeDays)) : 0;
  const total = Number.isFinite(badgeTotal) ? Math.max(0, Math.floor(badgeTotal)) : 0;
  const earned = Math.min(total, Number.isFinite(earnedCount) ? Math.max(0, Math.floor(earnedCount)) : 0);
  const sevenValue = Math.min(days, 7);
  return [
    {
      id: 'seven-days',
      label: '七日足迹',
      value: sevenValue,
      max: 7,
      centerText: `${sevenValue}/7`,
      note: '在 7 个不同日期留下社区记录',
      color: '#DE8F3E',
    },
    {
      id: 'honors',
      label: '社区荣誉',
      value: earned,
      max: Math.max(total, 1),
      centerText: `${earned}/${total}`,
      note: '已获得的荣誉与纪念徽章',
      color: '#E88CA0',
    },
  ];
}

/** 指标进度分数 0–1：max 非正或数值非法时回 0。 */
export function dialFraction(metric: Pick<DialMetric, 'value' | 'max'>): number {
  if (!metric || !Number.isFinite(metric.max) || metric.max <= 0) return 0;
  return clamp01((Number.isFinite(metric.value) ? metric.value : 0) / metric.max);
}

/** 进度环描边偏移：与 fx AnimatedCircularProgress 同口径（满圈长 × (1−分数)）。 */
export function dialDashOffset(fraction: number, circumference: number): number {
  const c = Number.isFinite(circumference) ? Math.max(0, circumference) : 0;
  return c * (1 - clamp01(fraction));
}

/** 指针相对拨盘中心的角度（度，0°=正右、顺时针为正，与 CSS rotate 同向）。 */
export function pointerAngleDeg(dx: number, dy: number): number {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return 0;
  const deg = Math.atan2(dy, dx) * 180 / Math.PI;
  return deg < 0 ? deg + 360 : deg;
}

/** 角度差归一到 (−180, 180]：拖动跨越 0° 时不跳变。 */
export function angleDeltaDeg(fromDeg: number, toDeg: number): number {
  if (!Number.isFinite(fromDeg) || !Number.isFinite(toDeg)) return 0;
  let delta = (toDeg - fromDeg) % 360;
  if (delta > 180) delta -= 360;
  if (delta <= -180) delta += 360;
  return delta;
}

/** 拖动吸附阈值（度）：转过此角度才切指标，不足则回弹原位。 */
export const DIAL_SNAP_THRESHOLD_DEG = 42;

/**
 * 拖动松手后吸附到哪个指标：顺时针转过阈值进下一个、逆时针退上一个（循环），
 * 未过阈值回原指标。指标数 ≤1 时恒为 0。
 */
export function dialSnapIndex(startIndex: number, rotationDeg: number, count: number): number {
  const total = safeIndex(count);
  if (total <= 1) return 0;
  const start = ((safeIndex(startIndex) % total) + total) % total;
  if (!Number.isFinite(rotationDeg) || Math.abs(rotationDeg) < DIAL_SNAP_THRESHOLD_DEG) return start;
  const step = rotationDeg > 0 ? 1 : -1;
  return ((start + step) % total + total) % total;
}

/** 键盘切换：方向键 ±1 循环切换指标。 */
export function nextDialIndex(current: number, delta: number, count: number): number {
  const total = safeIndex(count);
  if (total <= 1) return 0;
  const cur = ((safeIndex(current) % total) + total) % total;
  const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
  return ((cur + step) % total + total) % total;
}

/** 第 index 个指标在拨盘上的扇区中心角（度）：从正上方起顺时针均分。 */
export function dialSectorAngleDeg(index: number, count: number): number {
  const total = safeIndex(count);
  if (total <= 0) return -90;
  return -90 + (safeIndex(index) % total) * (360 / total);
}

export interface CometMotion {
  /** 彗星绕环一周时长（毫秒） */
  orbitMs: number;
  /** 拖尾点数量 */
  tailDots: number;
  /** 相邻拖尾点角度间隔（度） */
  tailStepDeg: number;
  /** 指标切换时拨盘面回弹时长（毫秒） */
  snapMs: number;
}

/** 彗星动效参数：减动效只放慢巡游、缩短拖尾，彗星照常绕环。 */
export function cometMotion(reduceMotion: boolean): CometMotion {
  return reduceMotion
    ? { orbitMs: 9000, tailDots: 4, tailStepDeg: 7, snapMs: 200 }
    : { orbitMs: 5200, tailDots: 7, tailStepDeg: 9, snapMs: 340 };
}

/** 拖尾点不透明度：第 0 点最亮，向后逐点衰减。 */
export function cometTailOpacity(dotIndex: number, tailDots: number): number {
  const total = Math.max(1, safeIndex(tailDots));
  const i = Math.min(safeIndex(dotIndex), total - 1);
  return Math.round((0.85 * (1 - i / total) + 0.08) * 100) / 100;
}

/** 拨盘无障碍读数文案：指标名 + 读数 + 操作提示。 */
export function dialAriaText(metric: DialMetric | undefined, index: number, count: number): string {
  if (!metric) return '成长进度拨盘';
  const total = Math.max(1, safeIndex(count));
  const pos = Math.min(safeIndex(index), total - 1) + 1;
  return `${metric.label}，${metric.centerText}，第 ${pos} 个指标，共 ${total} 个。用左右方向键或拖动拨盘切换指标`;
}
