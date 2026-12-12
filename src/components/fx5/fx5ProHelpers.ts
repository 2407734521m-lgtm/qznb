/**
 * fx5 批次1 纯函数助手：456 ProgressRingPro 高级进度环 / 403 Card3DTiltPro 3D 倾斜卡 Pro。
 * 全部无副作用，供单测与组件共用。只算数值与文案，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx5 一致：只减弱幅度与速度，不整卡静止。
 *
 * 与既有效果的区别（重复处理）：
 * - fx AnimatedCircularProgress：单色描边、入视一次 dashoffset 过渡、中心静态百分比。
 *   456 在此之上加渐变描边、端点光点、环与数字同源滚动、满员变色与状态文案，
 *   且值变化时从当前进度续滚（报名后人数变化不跳变）；旧环保留给上传进度等场景，不动它。
 * - fx TiltCard（useTiltCard）：倾角 4°/6°、减弱动效时整体关闭、无横滑让位。
 *   403 封顶 ±10°、减弱动效降到 ±4° 仍倾斜、镜面高光随倾斜平移，
 *   并与 151 CardStack 横滑手势分工：横向位移超阈值倾斜冻结回正。旧 TiltCard
 *   继续服务成员主页 hero，不动它。
 */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/* ---------- 456 ProgressRingPro 高级进度环 ---------- */

/**
 * 名额归一：只接受正整数（数字或数字字符串）；空 / 0 / 负数 / 非有限 / 非数字回 null，
 * 调用方据此回退原纯数字展示、不渲染环。
 */
export function normalizeCapacity(raw: unknown): number | null {
  const num = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (typeof num !== 'number' || !Number.isFinite(num)) return null;
  const int = Math.floor(num);
  return int > 0 ? int : null;
}

/** 从活动对象取 capacity（list_events_with_signups 现行不回该字段时为 null，走回退）。 */
export function pickEventCapacity(event: { capacity?: unknown } | null | undefined): number | null {
  if (!event) return null;
  return normalizeCapacity(event.capacity);
}

/** 报名进度分数 0..1：人数负数夹 0、超名额夹 1；capacity 无效回 0。 */
export function ringFraction(value: number, capacity: number | null): number {
  if (capacity == null || capacity <= 0) return 0;
  if (!Number.isFinite(value)) return 0;
  return clamp(value / capacity, 0, 1);
}

export type RingState = 'open' | 'nearly' | 'full';

/** 名额状态：满员 full、≥80% nearly、其余 open（驱动渐变与状态文案变色）。 */
export const RING_NEARLY_THRESHOLD = 0.8;

export function ringState(value: number, capacity: number | null): RingState {
  const fraction = ringFraction(value, capacity);
  if (fraction >= 1) return 'full';
  if (fraction >= RING_NEARLY_THRESHOLD) return 'nearly';
  return 'open';
}

/**
 * 满员判定（成员端报名按钮态）：有名额且已报名数 >= 名额为满员；
 * 名额为空/无效 = 不限名额，永不满员。与后端 member_event_signup 的
 * 'event full' 拦截口径一致（本人已报名不算被拦，由调用方先判 joined）。
 */
export function isEventFull(signupCount: unknown, capacity: unknown): boolean {
  const cap = normalizeCapacity(capacity);
  if (cap == null) return false;
  const count = typeof signupCount === 'number' && Number.isFinite(signupCount)
    ? Math.max(0, Math.floor(signupCount))
    : 0;
  return count >= cap;
}

/**
 * 名额输入解析（后台创建/编辑）：空字符串 = 不限名额回 null；
 * 正整数通过（小数向下取整）；0/负数/非数字回 undefined 表示输入无效，
 * 调用方据此提示且不提交。与 events_capacity_check（null 或 >0）对齐。
 */
export function parseCapacityInput(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return undefined;
  const int = Math.floor(num);
  return int > 0 ? int : undefined;
}

export interface RingGeometry {
  radius: number;
  circumference: number;
  center: number;
}

/** 环几何：半径 = (尺寸 - 描边宽) / 2，尺寸/描边异常时夹到可用值。 */
export function ringGeometry(size: number, strokeWidth: number): RingGeometry {
  const safeSize = clamp(size, 24, 240);
  const safeStroke = clamp(strokeWidth, 2, safeSize / 2);
  const radius = (safeSize - safeStroke) / 2;
  return { radius, circumference: 2 * Math.PI * radius, center: safeSize / 2 };
}

/** 描边偏移：fraction 0 → 全长（空环），1 → 0（满环）。 */
export function ringDashOffset(fraction: number, circumference: number): number {
  const f = clamp(fraction, 0, 1);
  const c = Number.isFinite(circumference) && circumference > 0 ? circumference : 0;
  return c * (1 - f);
}

export interface RingEndpoint {
  x: number;
  y: number;
  angleDeg: number;
}

/**
 * 端点光点位置：从 12 点钟方向顺时针扫过 fraction 圈。
 * fraction 0 → 顶部；0.25 → 右侧；0.5 → 底部；1 → 回到顶部。
 */
export function ringEndpoint(fraction: number, geometry: RingGeometry): RingEndpoint {
  const f = clamp(fraction, 0, 1);
  const angleDeg = -90 + f * 360;
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: geometry.center + geometry.radius * Math.cos(rad),
    y: geometry.center + geometry.radius * Math.sin(rad),
    angleDeg,
  };
}

/** 环扫过时长（ms）：减弱动效时更快收尾，但仍完整扫过。 */
export const RING_SWEEP_MS = 1150;
export const RING_SWEEP_REDUCED_MS = 480;

export function ringSweepMs(reduced = false): number {
  return reduced ? RING_SWEEP_REDUCED_MS : RING_SWEEP_MS;
}

/** rAF 节流帧间隔（ms）：常态约 29fps、减弱动效约 20fps，均 ≤30fps 上限。 */
export const RING_FRAME_MS = 34;
export const RING_FRAME_REDUCED_MS = 50;

export function ringFrameMs(reduced = false): number {
  return reduced ? RING_FRAME_REDUCED_MS : RING_FRAME_MS;
}

/** 环扫过缓动：easeOutCubic，t 夹 0..1。 */
export function ringEasedProgress(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

/** 滚动数字：按已缓动进度在 from→to 间取整，端点精确落终值。 */
export function ringDisplayCount(eased: number, from: number, to: number): number {
  const e = clamp(eased, 0, 1);
  const start = Number.isFinite(from) ? from : 0;
  const end = Number.isFinite(to) ? to : 0;
  if (e >= 1) return Math.round(end);
  if (e <= 0) return Math.round(start);
  return Math.round(start + (end - start) * e);
}

/** 中心百分比文案：0.374 → "37%"。 */
export function ringPercentText(fraction: number): string {
  return `${Math.round(clamp(fraction, 0, 1) * 100)}%`;
}

/** 状态文案：满员 / 还差 N 人；capacity 无效回空串（调用方不渲染环）。 */
export function ringStatusText(value: number, capacity: number | null): string {
  if (capacity == null || capacity <= 0) return '';
  const count = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  if (count >= capacity) return '已满员';
  return `还差 ${capacity - count} 人`;
}

/** 读屏文案：报名进度完整一句话。 */
export function ringAriaText(value: number, capacity: number | null): string {
  if (capacity == null || capacity <= 0) return '';
  const count = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return `报名进度：已报名 ${count} 人，共 ${capacity} 个名额，${ringStatusText(count, capacity)}`;
}

/* ---------- 403 Card3DTiltPro 3D 倾斜卡 Pro ---------- */

/** 单轴倾角封顶（度）：常态 ±10°，减弱动效 ±4° 仍倾斜不静止。 */
export const TILT_PRO_MAX_DEG = 10;
export const TILT_PRO_REDUCED_MAX_DEG = 4;

/** 透视距离（px），framer-motion 的 transformPerspective。 */
export const TILT_PRO_PERSPECTIVE = 1000;

/** 横滑让位阈值（px）：横向位移超过它，倾斜冻结回正、把手势让给卡堆切换。 */
export const TILT_YIELD_THRESHOLD_PX = 14;

export function tiltMaxDeg(reduced = false): number {
  return reduced ? TILT_PRO_REDUCED_MAX_DEG : TILT_PRO_MAX_DEG;
}

/** 倾角夹紧到 ±maxDeg（-0 归一为 0）。 */
export function clampTiltDeg(deg: number, maxDeg: number): number {
  const cap = Number.isFinite(maxDeg) && maxDeg > 0 ? maxDeg : TILT_PRO_MAX_DEG;
  const clamped = clamp(deg, -cap, cap);
  return clamped === 0 ? 0 : clamped;
}

export interface TiltAngles {
  rotateX: number;
  rotateY: number;
}

/**
 * 指针位置（卡内归一坐标 0..1）→ 倾角：右倾 rotateY 为正、下压 rotateX 为负，
 * 与 fx TiltCard 同口径；坐标越界先夹 0..1，倾角再夹 ±maxDeg。
 */
export function tiltFromPointer(px01: number, py01: number, maxDeg: number): TiltAngles {
  const px = clamp(px01, 0, 1) - 0.5;
  const py = clamp(py01, 0, 1) - 0.5;
  return {
    rotateX: clampTiltDeg(-py * 2 * maxDeg, maxDeg),
    rotateY: clampTiltDeg(px * 2 * maxDeg, maxDeg),
  };
}

/** 是否该让位给横滑：横向位移绝对值严格大于阈值。 */
export function tiltYielded(dxPx: number, thresholdPx: number = TILT_YIELD_THRESHOLD_PX): boolean {
  if (!Number.isFinite(dxPx)) return false;
  const threshold = Number.isFinite(thresholdPx) && thresholdPx >= 0 ? thresholdPx : TILT_YIELD_THRESHOLD_PX;
  return Math.abs(dxPx) > threshold;
}

export interface TiltSpring {
  stiffness: number;
  damping: number;
  mass: number;
}

/** 回正弹簧：减弱动效时更软更慢，仍弹簧回正不瞬移。 */
export function tiltSpring(reduced = false): TiltSpring {
  return reduced
    ? { stiffness: 140, damping: 26, mass: 0.7 }
    : { stiffness: 260, damping: 24, mass: 0.55 };
}

/**
 * 镜面光带横移（%）：rotateY 从 -maxDeg 到 +maxDeg 时光带由 -55% 扫到 +55%，
 * 光带元素以 transform 平移，不动画 background-position。
 */
export function sheenOffsetPct(rotateY: number, maxDeg: number): number {
  const cap = Number.isFinite(maxDeg) && maxDeg > 0 ? maxDeg : TILT_PRO_MAX_DEG;
  const ratio = clamp(rotateY, -cap, cap) / cap;
  return ratio * 55;
}

/** 镜面不透明度：倾角越大光越亮，封顶 0.24；回正时自然落 0。 */
export const TILT_GLARE_MAX_OPACITY = 0.24;

export function glareOpacity(rotateX: number, rotateY: number, maxDeg: number): number {
  const cap = Number.isFinite(maxDeg) && maxDeg > 0 ? maxDeg : TILT_PRO_MAX_DEG;
  const magnitude = Math.hypot(
    Number.isFinite(rotateX) ? rotateX : 0,
    Number.isFinite(rotateY) ? rotateY : 0,
  );
  return clamp(magnitude / (cap * Math.SQRT2), 0, 1) * TILT_GLARE_MAX_OPACITY;
}
