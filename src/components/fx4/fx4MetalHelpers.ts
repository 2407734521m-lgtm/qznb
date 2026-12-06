/**
 * fx4 批次5 金属组纯函数助手：352 BackgroundBeamsWithCollision（碰撞光束）/
 * 211 MetallicPaint（金属漆涂抹）/ 293 MoltenMetal（熔融金属）。
 * 全部无副作用，供单测与组件共用。只算几何、时序与封顶数值，不碰 DOM。
 * 重效果封顶口径：canvas 逻辑宽 ≤720、DPR ≤1.5、帧率 beams/paint ≤30fps、
 * molten ≤24fps；减弱动效只降速/收幅，仍持续流动（全动态，不整卡静止）。
 */

/* ---------- 通用封顶 ---------- */

export const FX4_CANVAS_MAX_WIDTH = 720;
export const FX4_CANVAS_MAX_DPR = 1.5;
export const FX4_BEAMS_MAX_FPS = 30;
export const FX4_PAINT_MAX_FPS = 30;
export const FX4_MOLTEN_MAX_FPS = 24;

/** 实际使用的 DPR：非法回 1，封顶 1.5。 */
export function cappedDpr(deviceDpr: number): number {
  if (!Number.isFinite(deviceDpr) || deviceDpr <= 0) return 1;
  return Math.min(deviceDpr, FX4_CANVAS_MAX_DPR);
}

/**
 * canvas 像素尺寸：CSS 宽先封顶 720（超宽按比例压高），再乘封顶 DPR。
 * 返回整数像素与实际缩放比（像素宽 / CSS 宽），供绘制坐标换算。
 */
export function cappedCanvasSize(cssWidth: number, cssHeight: number, deviceDpr = 1): {
  width: number;
  height: number;
  scale: number;
} {
  const w = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 1;
  const h = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 1;
  const cappedW = Math.min(w, FX4_CANVAS_MAX_WIDTH);
  const cappedH = h * (cappedW / w);
  const dpr = cappedDpr(deviceDpr);
  const width = Math.max(1, Math.round(cappedW * dpr));
  const height = Math.max(1, Math.round(cappedH * dpr));
  return { width, height, scale: width / w };
}

/** 帧率门控：距上一帧不足 1000/fps 毫秒则跳过本帧。 */
export function shouldRenderFrame(lastRenderMs: number, nowMs: number, maxFps: number): boolean {
  if (!Number.isFinite(nowMs)) return false;
  if (!Number.isFinite(lastRenderMs) || lastRenderMs <= 0) return true;
  const fps = Number.isFinite(maxFps) && maxFps > 0 ? maxFps : 30;
  return nowMs - lastRenderMs >= 1000 / fps;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** 确定性伪随机：同 seed 恒同值（0..1），供光束/粒子排布可测可复现。 */
export function seededUnit(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/* ---------- 352 BackgroundBeamsWithCollision 碰撞光束 ---------- */

export type BeamSpec = {
  /** 起点横向位置（容器宽百分比 0..100） */
  startXPct: number;
  /** 斜射角（度，相对竖直方向向右偏） */
  angleDeg: number;
  /** 全程时长（ms）：从顶部落到触底 */
  durationMs: number;
  /** 相位延迟（ms），错开各束触底时刻 */
  delayMs: number;
  /** 束宽（px） */
  widthPx: number;
  /** 色调：冷蓝为主、莓红克制一束 */
  tone: 'cool' | 'berry';
  /** 透明度上限 0..1 */
  opacity: number;
};

export const BEAM_COUNT = 6;
export const BEAM_COUNT_REDUCED = 4;
export const BEAM_PARTICLE_COUNT = 10;
export const BEAM_PARTICLE_COUNT_REDUCED = 6;
export const BEAM_PARTICLE_LIFE_MS = 720;

/** 光束排布：确定性生成；减弱动效时束更少、更慢、更淡，但仍下落碰撞。 */
export function beamSpecs(reduced = false): BeamSpec[] {
  const count = reduced ? BEAM_COUNT_REDUCED : BEAM_COUNT;
  const specs: BeamSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    const r1 = seededUnit(i * 3 + 1);
    const r2 = seededUnit(i * 3 + 2);
    const r3 = seededUnit(i * 3 + 3);
    specs.push({
      startXPct: 6 + (i / Math.max(1, count - 1)) * 78 + r1 * 6,
      angleDeg: 14 + r2 * 12,
      durationMs: Math.round((2600 + r3 * 1600) * (reduced ? 1.5 : 1)),
      delayMs: Math.round(r1 * 2400 + i * 420),
      widthPx: 2 + r2 * 2.4,
      tone: i === count - 2 ? 'berry' : 'cool',
      opacity: (0.5 + r3 * 0.4) * (reduced ? 0.7 : 1),
    });
  }
  return specs;
}

/** 触底后的停顿（ms）：停顿期内光束不绘制，只留碰撞粒子溅开。 */
export const BEAM_PAUSE_MS = 900;

/** 单束在当前循环内的本地时刻（ms）：0..duration+停顿。 */
export function beamCycleLocalMs(spec: BeamSpec, timeMs: number): number {
  if (!Number.isFinite(timeMs) || spec.durationMs <= 0) return 0;
  const cycle = spec.durationMs + BEAM_PAUSE_MS;
  return (((timeMs - spec.delayMs) % cycle) + cycle) % cycle;
}

/** 单束在时刻 t 的进度 0..1（循环）：下落期线性推进，停顿期停在 1（触底态）。 */
export function beamProgress(spec: BeamSpec, timeMs: number): number {
  return clamp01(beamCycleLocalMs(spec, timeMs) / spec.durationMs);
}

/** 光束本体是否绘制：仅下落期（含触底瞬间）绘制，停顿期隐藏。 */
export function beamVisible(spec: BeamSpec, timeMs: number): boolean {
  return beamCycleLocalMs(spec, timeMs) <= spec.durationMs;
}

/**
 * 光束头部位置：从顶部斜射到容器底部。x 随 y 按角度偏移，
 * 触底点即碰撞点。返回容器像素坐标。
 */
export function beamHeadPoint(
  spec: BeamSpec,
  progress: number,
  widthPx: number,
  heightPx: number,
): { x: number; y: number; hit: boolean } {
  const p = clamp01(progress);
  const w = Number.isFinite(widthPx) && widthPx > 0 ? widthPx : 1;
  const h = Number.isFinite(heightPx) && heightPx > 0 ? heightPx : 1;
  const startX = (spec.startXPct / 100) * w;
  const drift = Math.tan((spec.angleDeg * Math.PI) / 180) * h;
  return { x: startX + drift * p, y: h * p, hit: p >= 1 };
}

/** 碰撞粒子初速：第 i 个粒子按扇形向上溅开（角度 -160°..-20°，即向上半圆）。 */
export function burstParticleVelocity(index: number, seed = 0, reduced = false): { vx: number; vy: number } {
  const count = reduced ? BEAM_PARTICLE_COUNT_REDUCED : BEAM_PARTICLE_COUNT;
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const spread = count <= 1 ? 0.5 : i / (count - 1);
  const angleDeg = -160 + spread * 140 + (seededUnit(seed * 17 + i) - 0.5) * 18;
  const speed = (0.09 + seededUnit(seed * 29 + i * 2) * 0.14) * (reduced ? 0.65 : 1);
  const rad = (angleDeg * Math.PI) / 180;
  return { vx: Math.cos(rad) * speed, vy: Math.sin(rad) * speed };
}

/** 粒子在碰撞后 ageMs 的位置与透明度：重力下坠、线性淡出，寿命外回 null。 */
export function burstParticleState(
  origin: { x: number; y: number },
  velocity: { vx: number; vy: number },
  ageMs: number,
  reduced = false,
): { x: number; y: number; opacity: number } | null {
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > BEAM_PARTICLE_LIFE_MS) return null;
  const gravity = reduced ? 0.00016 : 0.00026;
  return {
    x: origin.x + velocity.vx * ageMs,
    y: origin.y + velocity.vy * ageMs + 0.5 * gravity * ageMs * ageMs,
    opacity: clamp01(1 - ageMs / BEAM_PARTICLE_LIFE_MS),
  };
}

/* ---------- 211 MetallicPaint 金属漆涂抹 ---------- */

export type PaintPoint = { x: number; y: number; t: number };

export const PAINT_BRUSH_RADIUS_PX = 26;
export const PAINT_BRUSH_RADIUS_REDUCED_PX = 20;
/** 涂抹光泽保留时长（ms）：之后缓慢淡出，画布不无限堆积。 */
export const PAINT_STROKE_LIFE_MS = 5200;
export const PAINT_MAX_POINTS = 220;

/** 笔刷半径（px）。 */
export function paintBrushRadius(reduced = false): number {
  return reduced ? PAINT_BRUSH_RADIUS_REDUCED_PX : PAINT_BRUSH_RADIUS_PX;
}

/**
 * 两点间插值补点：指针快速移动时按步长补齐，避免光泽断续。
 * 步长 = 半径的 0.45 倍；同点或非法输入只回终点。
 */
export function interpolatePaintPoints(
  from: PaintPoint,
  to: PaintPoint,
  radiusPx: number,
): PaintPoint[] {
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) return [];
  const step = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx * 0.45 : 10;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist <= step) return [to];
  const segments = Math.min(24, Math.ceil(dist / step));
  const points: PaintPoint[] = [];
  for (let i = 1; i <= segments; i += 1) {
    const k = i / segments;
    points.push({ x: from.x + dx * k, y: from.y + dy * k, t: from.t + (to.t - from.t) * k });
  }
  return points;
}

/** 涂抹点在 nowMs 的光泽强度：新鲜 1、寿命末 0，尾段加速淡出。 */
export function paintPointStrength(pointT: number, nowMs: number): number {
  if (!Number.isFinite(pointT) || !Number.isFinite(nowMs)) return 0;
  const age = nowMs - pointT;
  if (age < 0) return 1;
  if (age >= PAINT_STROKE_LIFE_MS) return 0;
  const p = age / PAINT_STROKE_LIFE_MS;
  return clamp01(1 - p * p * (3 - 2 * p));
}

/** 修剪涂抹点列：丢过期点并封顶数量（保新弃旧），防长涂内存增长。 */
export function prunePaintPoints(points: PaintPoint[], nowMs: number): PaintPoint[] {
  const alive = points.filter(point => paintPointStrength(point.t, nowMs) > 0);
  return alive.length > PAINT_MAX_POINTS ? alive.slice(alive.length - PAINT_MAX_POINTS) : alive;
}

/**
 * 无涂抹时的自动光泽带位置：沿对角缓慢往返流动（0..1），
 * 减弱动效时周期放慢 1.6 倍，仍流动不静止。
 */
export function autoSheenPosition(timeMs: number, reduced = false): number {
  if (!Number.isFinite(timeMs)) return 0;
  const period = reduced ? 11000 : 7000;
  const phase = (((timeMs % period) + period) % period) / period;
  return 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
}

/** 金属漆色标：深金→亮金→近白高光→金，按强度取色（供 canvas 渐变与单测）。 */
export function metallicStops(strength: number): Array<{ offset: number; color: string }> {
  const s = clamp01(strength);
  const alpha = (base: number) => Math.min(1, base * (0.35 + 0.65 * s)).toFixed(3);
  return [
    { offset: 0, color: `rgba(255, 246, 214, ${alpha(0.95)})` },
    { offset: 0.32, color: `rgba(240, 199, 102, ${alpha(0.9)})` },
    { offset: 0.62, color: `rgba(196, 141, 44, ${alpha(0.75)})` },
    { offset: 1, color: `rgba(160, 104, 28, 0)` },
  ];
}

/** 本次按压是否算涂抹（位移过阈值）：涂抹后松手不触发翻面点按。 */
export const PAINT_DRAG_THRESHOLD_PX = 10;
export function isPaintDrag(maxDistPx: number): boolean {
  return Number.isFinite(maxDistPx) && maxDistPx > PAINT_DRAG_THRESHOLD_PX;
}

/* ---------- 293 MoltenMetal 熔融金属 ---------- */

export const MOLTEN_BAND_HEIGHT_PX = 140;
export const MOLTEN_BLOB_COUNT = 5;

export type MoltenBlob = { x: number; y: number; r: number; hue: number };

/**
 * 熔融团块：5 团金属液按不同相位正弦游走（坐标为带宽/带高比例 0..1），
 * 减弱动效时速度减半、游走幅度收小，仍流动。
 */
export function moltenBlobs(timeMs: number, reduced = false): MoltenBlob[] {
  const t = Number.isFinite(timeMs) ? timeMs : 0;
  const speed = reduced ? 0.00022 : 0.00045;
  const amp = reduced ? 0.06 : 0.11;
  const blobs: MoltenBlob[] = [];
  for (let i = 0; i < MOLTEN_BLOB_COUNT; i += 1) {
    const phase = i * 1.7 + seededUnit(i * 7 + 2) * 2.4;
    blobs.push({
      x: 0.12 + (i / (MOLTEN_BLOB_COUNT - 1)) * 0.76 + Math.sin(t * speed + phase) * amp,
      y: 0.42 + Math.cos(t * speed * 1.31 + phase * 1.3) * amp * 1.5,
      r: 0.3 + seededUnit(i * 11 + 5) * 0.22 + Math.sin(t * speed * 0.7 + phase) * 0.05,
      hue: 36 + seededUnit(i * 13 + 3) * 14,
    });
  }
  return blobs;
}

/** 熔融底色渐变（深铜金→亮金→浅金），随时间在两档间缓慢呼吸。 */
export function moltenBaseStops(timeMs: number, reduced = false): Array<{ offset: number; color: string }> {
  const t = Number.isFinite(timeMs) ? timeMs : 0;
  const breathe = 0.5 + 0.5 * Math.sin(t * (reduced ? 0.00035 : 0.0007));
  const light = Math.round(64 + breathe * 10);
  return [
    { offset: 0, color: `hsl(32 62% ${light - 22}%)` },
    { offset: 0.45, color: `hsl(40 78% ${light}%)` },
    { offset: 0.75, color: `hsl(46 88% ${light + 12}%)` },
    { offset: 1, color: `hsl(38 70% ${light - 8}%)` },
  ];
}

/** 熔融带底部波浪边 y（比例）：多频正弦叠加，减弱动效时波幅收小。 */
export function moltenWaveY(xRatio: number, timeMs: number, reduced = false): number {
  const x = clamp01(xRatio);
  const t = Number.isFinite(timeMs) ? timeMs : 0;
  const speed = reduced ? 0.0005 : 0.001;
  const amp = reduced ? 0.035 : 0.07;
  return 0.86
    + Math.sin(x * Math.PI * 3.2 + t * speed * 2.1) * amp
    + Math.sin(x * Math.PI * 7.1 - t * speed * 3.3) * amp * 0.45;
}
