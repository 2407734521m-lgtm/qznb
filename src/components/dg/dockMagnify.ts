/**
 * Dinggao 液态玻璃悬浮 Dock（motion-liquid-dock）落地助手：纯函数。
 *
 * 原版是 WebGL2 SDF 折射 + 划过图标液态放大（整屏 canvas 自绘背景与图标）。
 * 落站取舍（见 dg.css 头注与 PR 说明）：
 * - 真折射不做：Dock 是 DOM（四栏按钮/文字/滑动底片 + FluidGlassLayer），
 *   WebGL 采样不到 Dock 背后的真实页面；再开一个常驻 WebGL 上下文会与首页
 *   Iridescence 并存，违反“一次只跑一个 WebGL”。
 * - 落的是原版可见的两点：划过图标液态放大（高斯衰减）+ 跟随指针的液态
 *   透镜高光（CSS 径向高光 + 边缘色散 rim，不用 backdrop-filter，避免与
 *   Dock 本身的 .fx-glass 形成嵌套 blur）。鼠标悬停与手指划过都驱动
 *   同一套放大曲线（isTouchSlide 判定手指是否已成划过）。
 * - 放大只动图标区：图标 span 做 transform: scale，不动按钮盒、不动文字、
 *   不写居中 transform（2026-11-08 教训）；布局由 flex 决定，transform
 *   不参与布局，四栏位置恒定。
 */

/** 图标最大额外放大（1 + 0.22 = 1.22 倍），图标上沿仍留在 56px Dock 内。 */
export const DG_DOCK_MAG_MAX = 0.22;
/**
 * 触屏划过放大起效阈值（px）：与 domvybe 鼠标 6px 起拖同口径——手指横移
 * 超过它才算“划过”，轻点（几乎不动）不触发放大；竖划是滚页面，不放大。
 * 放大曲线本身不改（dockMagFactor / DG_DOCK_MAG_MAX 原样复用）。
 */
export const DG_DOCK_TOUCH_SLIDE_START_PX = 6;

/**
 * 手指这一次移动是否已成“划过放大”：横移超阈值、且横向主导。
 * dx/dy 是相对按下点的位移（px，可正可负）。
 */
export function isTouchSlide(dx: number, dy: number): boolean {
  return (
    Math.abs(dx) >= DG_DOCK_TOUCH_SLIDE_START_PX &&
    Math.abs(dx) > Math.abs(dy)
  );
}
/** 放大影响半径（px）：超过此距离的图标完全不受影响。 */
export const DG_DOCK_MAG_RADIUS_PX = 56;
/** 透镜直径（px）：与 Dinggao 透镜（半宽 46 * sc）同量级，Dock 高 56px。 */
export const DG_DOCK_LENS_PX = 72;
/** 透镜跟随阻尼率（/s）：指数阻尼，指针停下后透镜 120ms 内落定。 */
export const DG_DOCK_LENS_RATE = 18;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(Number.isFinite(value) ? value : min, min), max);
}

function smootherstep(t: number): number {
  const p = clamp(t, 0, 1);
  return p * p * p * (p * (p * 6 - 15) + 10);
}

/**
 * 指针到某图标中心距离 -> 放大系数 0..1。
 * 中心 1，边缘 0，smootherstep 衰减（Dinggao 透镜边缘同款缓动）。
 */
export function dockMagFactor(distancePx: number): number {
  if (!Number.isFinite(distancePx) || distancePx <= 0) return 1;
  if (distancePx >= DG_DOCK_MAG_RADIUS_PX) return 0;
  return 1 - smootherstep(distancePx / DG_DOCK_MAG_RADIUS_PX);
}

/** 放大系数 -> 图标 scale（1 .. 1.22）。 */
export function dockMagScale(mag: number): number {
  return 1 + DG_DOCK_MAG_MAX * clamp(mag, 0, 1);
}

/**
 * 透镜中心 x（相对 Dock 左沿），夹进 Dock 内侧，透镜永不探出 Dock 两端。
 */
export function dockLensCenterX(pointerX: number, navWidth: number): number {
  const half = DG_DOCK_LENS_PX / 2;
  return clamp(pointerX, half + 2, Math.max(half + 2, navWidth - half - 2));
}

/**
 * 帧率无关指数阻尼（Dinggao 原版 dampFactor 同款）：dtMs 夹紧 0..50，
 * 后台切回不跳变。返回逼近 target 一步后的值。
 */
export function dockDamp(current: number, target: number, dtMs: number, rate = DG_DOCK_LENS_RATE): number {
  const dt = clamp(dtMs, 0, 50) / 1000;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
