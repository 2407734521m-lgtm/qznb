/**
 * 精密阻尼旋钮（Dinggao 免费 MIT 成品 motion-damped-dial，dinggao.design）
 * 纯函数：角度换算与阻尼。
 *
 * 原版几何（照搬）：270° 弧，起角 135°、顺时针过顶到 405°；60 根刻度；
 * 0–1 值。原版的 8 秒自动关键帧演示循环不要——落站是真控件，值由调用方
 * 控制；阻尼只做显示值向目标值的指数逼近（原版 dampFactor k=11.5）。
 */

/** 弧起角（度，原版 135°）。 */
export const DG_DIAL_START_DEG = 135;
/** 弧扫角（度，原版 270°）。 */
export const DG_DIAL_SWEEP_DEG = 270;
/** 底部死区半宽（度）：指针正下方 ±45° 外才换算，死区内取最近一端。 */
export const DG_DIAL_DEAD_HALF_DEG = 45;
/** 阻尼系数（原版 11.5）。 */
export const DG_DIAL_DAMP_K = 11.5;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 帧率无关的指数阻尼系数（原版 dampFactor，dt 夹紧 0.05s）。 */
export function dampFactor(k: number, dt: number): number {
  return 1 - Math.exp(-k * Math.min(dt, 0.05));
}

/** 显示值向目标值逼近一步，不超调（原版 curVal 的 lerp 步进）。 */
export function dialDamp(current: number, target: number, dt: number): number {
  return current + (target - current) * dampFactor(DG_DIAL_DAMP_K, dt);
}

/**
 * 指针位置（与表盘中心同一坐标系）换算成 0–1（与原版 updateFromPointer
 * 同义）：角度从起角量起，死区内取最近一端。
 */
export function dialValueFromPoint(x: number, y: number, cx: number, cy: number): number {
  let deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  let rel = deg - DG_DIAL_START_DEG;
  if (rel < -DG_DIAL_DEAD_HALF_DEG) rel += 360;
  return clamp(rel / DG_DIAL_SWEEP_DEG, 0, 1);
}

/** 值换算成表盘角度（弧度，供绘制）。 */
export function dialAngleForValue(value: number): number {
  return ((DG_DIAL_START_DEG + clamp(value, 0, 1) * DG_DIAL_SWEEP_DEG) * Math.PI) / 180;
}

/** 0–1 值换算成 0–100 整数百分比（中心读数）。 */
export function dialPercent(value: number): number {
  return Math.round(clamp(value, 0, 1) * 100);
}
