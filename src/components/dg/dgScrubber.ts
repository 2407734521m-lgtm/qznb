/**
 * 磁力游标精密刻度尺（Dinggao 免费 MIT 成品 motion-vernier-scrubber，dinggao.design）
 * 纯函数：拖动/点按换算与步进。
 *
 * 原版几何（照搬）：49 根刻度、间距 12.2（×sc）、高斯邻近物理（σ=46×sc）、
 * 中央固定游标针、拖满 65% 宽度走完全程。原版读数是焦距 16–85mm，
 * 落站改成时间（秒），换算只走归一化 0–1。
 *
 * 一处有意改动：原版拖动是“标尺跟手”（右移减小值）；落站是进度条，
 * 按进度条惯例取“值跟手”（右移增大值），刻度场随之反向滑动。
 */

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 刻度总数（原版 49）。 */
export const DG_SCRUBBER_TICKS = 49;
/** 刻度间距（×sc，原版 12.2）。 */
export const DG_SCRUBBER_TICK_SPACING = 12.2;
/** 拖满多少宽度走完全程（原版 0.65）。 */
export const DG_SCRUBBER_DRAG_WIDTH = 0.65;
/** 阻尼系数（原版 14.0）。 */
export const DG_SCRUBBER_DAMP_K = 14.0;

/** 帧率无关的指数阻尼系数（与 dgDial 同式）。 */
export function dampFactor(k: number, dt: number): number {
  return 1 - Math.exp(-k * Math.min(dt, 0.05));
}

/** 显示值向目标值逼近一步，不超调。 */
export function scrubberDamp(current: number, target: number, dt: number): number {
  return current + (target - current) * dampFactor(DG_SCRUBBER_DAMP_K, dt);
}

/** 秒 ↔ 归一化 0–1（max<=min 时回落 0）。 */
export function scrubberSecondsToRatio(seconds: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  return clamp((seconds - min) / (max - min), 0, 1);
}

export function scrubberRatioToSeconds(ratio: number, min: number, max: number): number {
  return min + clamp(ratio, 0, 1) * Math.max(0, max - min);
}

/**
 * 拖动：从起点值出发，手指横移 dx，走 65% 宽度为全程（原版 0.65）。
 * 右移增大值（进度条惯例；原版标尺跟手是反向）。
 */
export function scrubberDragValue(startValue: number, dxPx: number, widthPx: number): number {
  if (!(widthPx > 0)) return clamp(startValue, 0, 1);
  return clamp(startValue + dxPx / (widthPx * DG_SCRUBBER_DRAG_WIDTH), 0, 1);
}

/**
 * 点按：按在标尺某处直接跳到该处对应的值。刻度场以当前值为中心排布，
 * 点按位置相对中心针的偏移按整段刻度跨度换算。
 */
export function scrubberTapValue(
  currentValue: number,
  tapX: number,
  centerX: number,
  sc: number,
): number {
  const fullSpan = (DG_SCRUBBER_TICKS - 1) * DG_SCRUBBER_TICK_SPACING * sc;
  if (!(fullSpan > 0)) return clamp(currentValue, 0, 1);
  return clamp(currentValue + (tapX - centerX) / fullSpan, 0, 1);
}

/** 步进取整（默认 1 秒；step<=0 不取整）。 */
export function scrubberSnapValue(valueSeconds: number, step: number): number {
  if (!(step > 0)) return valueSeconds;
  return Math.round(valueSeconds / step) * step;
}
