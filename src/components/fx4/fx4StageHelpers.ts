/**
 * fx4 批次5 舞台组纯函数助手：240 DomeGallery 穹顶画廊 /
 * 357 MacbookScroll 笔记本滚动展示 / 241 FluidGlass 流体玻璃高光。
 * 全部无副作用，供单测与组件共用。只算数值与结构，不碰 DOM / 数据请求。
 * 口径：全动态实现；reduced-motion 只减弱幅度与速度，不整卡静止；
 * 渲染项封顶、帧间隔夹紧，动画只动 transform / opacity / filter。
 */

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(finite(value, min), min), Math.max(min, max));
}
function clamp01(value: number): number {
  return clamp(value, 0, 1);
}
function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * clamp01(t);
}
function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

/** easeInOutCubic：笔记本展开的统一缓动（起步缓、落定稳，不冲过正对面）。 */
export function stageEaseInOutCubic(t: number): number {
  const p = clamp01(t);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

/** 帧间隔夹紧（ms）：切后台回来或长帧时不让惯性一步跳飞；上限 50ms。 */
export function stageFrameDtMs(lastMs: number, nowMs: number): number {
  const dt = finite(nowMs, 0) - finite(lastMs, 0);
  return clamp(dt, 0, 50);
}

/* ---------------- 240 DomeGallery 穹顶画廊 ---------------- */

/** 渲染封顶：穹顶最多贴 24 张，超出只取前 24（相册页其余区仍可达全部）。 */
export const DOME_MAX_RENDER = 24;
/** 点按与拖动的分界（px）：累计移动不超过此值才算点照片进入相册。 */
export const DOME_CLICK_MAX_MOVE_PX = 7;
export const DOME_PITCH_LIMIT_DEG = 24;
export const DOME_PITCH_LIMIT_REDUCED_DEG = 14;
/** 惯性角速度上限（deg/s）：防猛甩把穹顶甩成残影。 */
export const DOME_MAX_VELOCITY_DEG_S = 340;

/** 实际渲染张数：总数夹进 0..24。 */
export function domeRenderCount(total: number): number {
  return Math.min(Math.max(Math.floor(finite(total, 0)) || 0, 0), DOME_MAX_RENDER);
}

// phi 符号口径：照片纵向位置 y = -R·sin(phi)（CSS y 向下为正），
// phi 为正时照片在穹顶上半、为负时在下半；顶环 phi 最大、张数最少。
const DOME_RINGS: { phis: number[]; weights: number[] }[] = [
  { phis: [8], weights: [1] },
  { phis: [26, -8], weights: [0.42, 0.58] },
  { phis: [36, 10, -18], weights: [0.25, 0.42, 0.33] },
];

/** 环数：≤6 张单环、≤12 张双环、其余三环，少图时不摊薄成空穹顶。 */
export function domeRingCount(count: number): number {
  const n = domeRenderCount(count);
  if (n <= 6) return 1;
  if (n <= 12) return 2;
  return 3;
}

/**
 * 各环张数：按环周权重分配（赤道环最密、顶环最疏），余数补给小数部分大的环。
 * 总和恒等于渲染张数；张数不少于环数时每环至少 1 张。
 */
export function domeRingCounts(count: number): number[] {
  const n = domeRenderCount(count);
  if (n <= 0) return [];
  const rings = DOME_RINGS[domeRingCount(n) - 1];
  const raw = rings.weights.map(w => w * n);
  const counts = raw.map(v => Math.floor(v));
  let rest = n - counts.reduce((sum, v) => sum + v, 0);
  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  let cursor = 0;
  while (rest > 0) {
    counts[order[cursor % order.length].i] += 1;
    rest -= 1;
    cursor += 1;
  }
  // 每环至少 1 张：从最满的环匀一张给空环。
  for (let i = 0; i < counts.length; i += 1) {
    if (counts[i] > 0) continue;
    const donor = counts.indexOf(Math.max(...counts));
    if (donor >= 0 && counts[donor] > 1) {
      counts[donor] -= 1;
      counts[i] += 1;
    }
  }
  return counts;
}

export interface DomePosition {
  /** 经度（deg，0..360）：绕穹顶一周的位置 */
  thetaDeg: number;
  /** 纬度（deg，正为穹顶上半）：所在环的倾角，纵向位置 y=-R·sin(phi) */
  phiDeg: number;
  ring: number;
  indexInRing: number;
  ringCount: number;
}

/**
 * 球面排布：逐环均分经度，相邻环错开 18° 避免照片上下对齐成列。
 * 返回长度 = domeRenderCount(count)，顺序与传入 items 一致。
 */
export function domePositions(count: number): DomePosition[] {
  const n = domeRenderCount(count);
  if (n <= 0) return [];
  const counts = domeRingCounts(n);
  const phis = DOME_RINGS[counts.length - 1].phis;
  const out: DomePosition[] = [];
  counts.forEach((ringCount, ring) => {
    for (let i = 0; i < ringCount; i += 1) {
      const theta = (i / ringCount) * 360 + ring * 18;
      out.push({
        thetaDeg: round(((theta % 360) + 360) % 360, 2),
        phiDeg: phis[ring],
        ring,
        indexInRing: i,
        ringCount,
      });
    }
  });
  return out;
}

/**
 * 穹顶半径（px）：随舞台宽度伸缩并封顶。封顶 200px 是按透视放大
 * （perspective 1200px）核算的：静止时顶环照片不溢出舞台上下边；
 * 减弱动效时略收小、纵深更浅。
 */
export function domeRadiusPx(stageWidthPx: number, reduced = false): number {
  const width = finite(stageWidthPx, 360);
  const base = clamp(width * 0.46, 130, 200);
  return Math.round(reduced ? base * 0.92 : base);
}

/** 俯仰夹紧：穹顶只在可读范围内倾斜，不翻到顶朝下。 */
export function domeClampPitch(pitchDeg: number, reduced = false): number {
  const limit = reduced ? DOME_PITCH_LIMIT_REDUCED_DEG : DOME_PITCH_LIMIT_DEG;
  return clamp(pitchDeg, -limit, limit);
}

/**
 * 拖动位移 → 转角：横拖转经度、纵拖转纬度（纵向打七折防误触滚动感）。
 * 窄屏每像素转角更大（同手势转过同等画面），并夹进可控区间。
 */
export function domeDragDelta(dxPx: number, dyPx: number, stageWidthPx: number): { yawDeg: number; pitchDeg: number } {
  const width = Math.max(160, finite(stageWidthPx, 360));
  const degPerPx = clamp(220 / width, 0.18, 0.55);
  return {
    yawDeg: round(finite(dxPx, 0) * degPerPx, 3),
    pitchDeg: round(-finite(dyPx, 0) * degPerPx * 0.7, 3),
  };
}

/** 自动旋转速度（deg/s）：减弱动效放慢一半多，仍持续转。 */
export function domeAutoSpeedDegPerSec(reduced = false): number {
  return reduced ? 3 : 7;
}

/**
 * 惯性一步：角速度按指数衰减（时间常数：正常 900ms、减弱 450ms 更快收住），
 * 返回衰减后的速度与本帧转角。速度先夹进上限，dt 先夹进 0..50ms。
 */
export function domeInertiaStep(
  velocityDegPerSec: number,
  dtMs: number,
  reduced = false,
): { velocityDegPerSec: number; deltaDeg: number } {
  const velocity = clamp(velocityDegPerSec, -DOME_MAX_VELOCITY_DEG_S, DOME_MAX_VELOCITY_DEG_S);
  const dt = clamp(dtMs, 0, 50);
  const tau = reduced ? 450 : 900;
  const decay = Math.exp(-dt / tau);
  const nextVelocity = velocity * decay;
  const deltaDeg = ((velocity + nextVelocity) / 2) * (dt / 1000);
  return { velocityDegPerSec: round(nextVelocity, 3), deltaDeg: round(deltaDeg, 4) };
}

/** 左右按钮的角速度冲量（deg/s）：点按推一把，惯性接管后续转动。 */
export function domeNudgeVelocity(direction: number, reduced = false): number {
  const dir = finite(direction, 0) < 0 ? -1 : 1;
  return dir * (reduced ? 80 : 150);
}

/** 累计移动是否仍算点按（未拖成旋转）。 */
export function domeIsClick(movePx: number): boolean {
  return Math.abs(finite(movePx, 0)) <= DOME_CLICK_MAX_MOVE_PX;
}

/**
 * 照片朝向（-1..1）：1 = 正对观者、0 = 侧对、负 = 背对。
 * 由球面法线经穹顶 rotateX(pitch)·rotateY(yaw) 旋转后的 z 分量导出，
 * 与组件的 CSS transform 顺序一致。
 */
export function domeFacing(thetaDeg: number, phiDeg: number, yawDeg: number, pitchDeg: number): number {
  const toRad = Math.PI / 180;
  const theta = finite(thetaDeg, 0) * toRad;
  const phi = finite(phiDeg, 0) * toRad;
  const yaw = finite(yawDeg, 0) * toRad;
  const pitch = finite(pitchDeg, 0) * toRad;
  const facing = Math.cos(phi) * Math.cos(theta + yaw) * Math.cos(pitch) - Math.sin(phi) * Math.sin(pitch);
  return round(clamp(facing, -1, 1), 4);
}

export interface DomeTileShade {
  opacity: number;
  brightness: number;
  scale: number;
  /** 是否可点：侧对/背对的照片不抢命中，正面转过来才可点 */
  clickable: boolean;
}

/**
 * 按朝向给照片定影：正对最亮最大，侧对渐暗渐小，背对完全隐藏。
 * 减弱动效时明暗与缩放落差收小，层次仍在。
 */
export function domeTileShade(facing: number, reduced = false): DomeTileShade {
  const f = clamp(facing, -1, 1);
  const front = clamp01(f);
  const opacity = f <= 0.02 ? 0 : round(clamp01((f - 0.02) / 0.5), 3);
  return {
    opacity,
    brightness: round(lerp(reduced ? 0.88 : 0.76, reduced ? 1 : 1.03, front), 3),
    scale: round(lerp(reduced ? 0.97 : 0.93, reduced ? 1.01 : 1.04, front), 3),
    clickable: f > 0.18,
  };
}

/** 单张照片的球面定位 transform（定位部分，缩放由定影另行拼接）。 */
export function domeTileTransform(position: DomePosition, radiusPx: number): string {
  const radius = Math.max(0, Math.round(finite(radiusPx, 220)));
  return `rotateY(${round(position.thetaDeg, 2)}deg) rotateX(${round(position.phiDeg, 2)}deg) translateZ(${radius}px)`;
}

/** 穹顶整体旋转 transform（先俯仰后经度，与 domeFacing 的推导一致）。 */
export function domeSphereTransform(yawDeg: number, pitchDeg: number): string {
  return `rotateX(${round(finite(pitchDeg, 0), 2)}deg) rotateY(${round(finite(yawDeg, 0), 2)}deg)`;
}

/* ---------------- 357 MacbookScroll 笔记本滚动展示 ---------------- */

/** 滚动轨道高度（svh）：减弱动效时轨道更短，同等滚动更快展开完。 */
export function macbookTrackHeightVh(reduced = false): number {
  return reduced ? 180 : 235;
}

/**
 * 展开进度 0..1：轨道顶边抵达视口顶开始（粘性段锁定），
 * 轨道底边抵达视口底时展开完毕；往回滚可逆收回。
 * 视口高度异常时回落 1（直接正对展示，不留半开状态）。
 */
export function macbookProgress(rectTop: number, rectHeight: number, viewportHeight: number): number {
  const vh = finite(viewportHeight, 0);
  if (vh <= 0) return 1;
  const height = finite(rectHeight, 0);
  const total = height - vh;
  if (total <= 0) return clamp01((vh - finite(rectTop, vh)) / vh);
  return clamp01(-finite(rectTop, 0) / total);
}

export interface MacbookFrame {
  /** 屏幕倾角（deg）：倾斜展开到 0 正对观者 */
  lidRotateXDeg: number;
  screenScale: number;
  screenYpx: number;
  screenOpacity: number;
  /** 键盘底座不透明度 */
  baseOpacity: number;
  /** 屏幕后光晕不透明度 */
  glowOpacity: number;
  titleOpacity: number;
  titleYpx: number;
  shadowScale: number;
  shadowOpacity: number;
  /** 进度条填充（scaleX） */
  progressScaleX: number;
  /** 「继续下滑」提示不透明度：展开完淡出 */
  hintOpacity: number;
}

/**
 * 逐帧数值：进度经 easeInOutCubic 后映射到倾角/缩放/位移/透明度。
 * 减弱动效时倾角与位移幅度收小、透明度下限抬高，仍随滚动展开。
 */
export function macbookFrame(progress: number, reduced = false): MacbookFrame {
  const eased = stageEaseInOutCubic(progress);
  return {
    lidRotateXDeg: round(lerp(reduced ? 20 : 46, 0, eased), 2),
    screenScale: round(lerp(reduced ? 0.965 : 0.9, 1, eased), 3),
    screenYpx: round(lerp(reduced ? 12 : 30, 0, eased), 1),
    screenOpacity: round(lerp(reduced ? 0.72 : 0.38, 1, eased), 3),
    baseOpacity: round(lerp(reduced ? 0.55 : 0.28, 1, eased), 3),
    glowOpacity: round(lerp(0.12, reduced ? 0.34 : 0.52, eased), 3),
    titleOpacity: round(lerp(0.4, 1, clamp01(eased * 1.6)), 3),
    titleYpx: round(lerp(reduced ? 5 : 12, 0, eased), 1),
    shadowScale: round(lerp(reduced ? 0.9 : 0.8, 1, eased), 3),
    shadowOpacity: round(lerp(0.16, reduced ? 0.24 : 0.32, eased), 3),
    progressScaleX: round(eased, 3),
    hintOpacity: round(1 - clamp01((eased - 0.55) / 0.35), 3),
  };
}

/**
 * 屏幕内界面逐行显影：每行在自己的进度窗口内淡入上浮，行间错峰。
 * 窗口自进度 0.18 起、每行错开 0.075、单行跨度 0.2，
 * 第 8 个显影项（下标 7）在进度约 0.91 前落定，进度走满时全部显影。
 */
export function macbookUiReveal(
  progress: number,
  index: number,
  reduced = false,
): { opacity: number; yPx: number } {
  const i = Math.max(0, Math.floor(finite(index, 0)) || 0);
  const start = 0.18 + i * 0.075;
  const local = stageEaseInOutCubic(clamp01((clamp01(progress) - start) / 0.2));
  return {
    opacity: round(lerp(reduced ? 0.35 : 0.08, 1, local), 3),
    yPx: round(lerp(reduced ? 4 : 10, 0, local), 1),
  };
}

/* ---------------- 241 FluidGlass 流体玻璃高光 ---------------- */

/** 高光团直径（px）：减弱动效时更小、更收敛。 */
export function fluidBlobPx(reduced = false): number {
  return reduced ? 150 : 196;
}

/** 高光跟随过渡时长（ms）：减弱动效时更慢更钝，不追手。 */
export function fluidTransitionMs(reduced = false): number {
  return reduced ? 260 : 150;
}

/** 无指针时高光团的缓慢漂移参数：减弱动效时幅度减半、周期拉长，仍流动。 */
export function fluidIdleDrift(reduced = false): { durationMs: number; amplitudePx: number } {
  return reduced ? { durationMs: 11000, amplitudePx: 6 } : { durationMs: 7000, amplitudePx: 13 };
}

export interface FluidRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FluidPointerPosition {
  /** 相对 Dock 左上角的像素坐标（已夹进 Dock 范围） */
  xPx: number;
  yPx: number;
  xPct: number;
  yPct: number;
  inside: boolean;
}

/** 指针坐标 → Dock 内相对位置；矩形异常时回落正中心。 */
export function fluidPointerPosition(clientX: number, clientY: number, rect: FluidRect): FluidPointerPosition {
  const width = finite(rect?.width, 0);
  const height = finite(rect?.height, 0);
  if (width <= 0 || height <= 0) {
    return { xPx: 0, yPx: 0, xPct: 50, yPct: 50, inside: false };
  }
  const rawX = finite(clientX, rect.left) - finite(rect.left, 0);
  const rawY = finite(clientY, rect.top) - finite(rect.top, 0);
  const xPx = clamp(rawX, 0, width);
  const yPx = clamp(rawY, 0, height);
  return {
    xPx: round(xPx, 1),
    yPx: round(yPx, 1),
    xPct: round((xPx / width) * 100, 1),
    yPct: round((yPx / height) * 100, 1),
    inside: rawX >= 0 && rawX <= width && rawY >= 0 && rawY <= height,
  };
}

export interface FluidHighlightState {
  xPx: number;
  yPx: number;
  /** 高光不透明度（封顶 0.85，永不盖住 Dock 文字对比） */
  opacity: number;
  scale: number;
}

/**
 * 高光团状态：有指针时跟随指针（减弱动效时行程向中心收 45%），
 * 无指针时回到正中心并淡到闲置亮度。高光只做装饰层，
 * 不改变 Dock 底色与文字颜色（颜色由 CSS 固定、此处只给几何与强度）。
 */
export function fluidHighlightState(
  position: FluidPointerPosition,
  active: boolean,
  rectWidth: number,
  rectHeight: number,
  reduced = false,
): FluidHighlightState {
  const width = Math.max(0, finite(rectWidth, 0));
  const height = Math.max(0, finite(rectHeight, 0));
  const centerX = width / 2;
  const centerY = height / 2;
  if (!active) {
    return {
      xPx: round(centerX, 1),
      yPx: round(centerY, 1),
      opacity: reduced ? 0.3 : 0.42,
      scale: 1,
    };
  }
  const amplitude = reduced ? 0.55 : 1;
  return {
    xPx: round(centerX + (finite(position.xPx, centerX) - centerX) * amplitude, 1),
    yPx: round(centerY + (finite(position.yPx, centerY) - centerY) * amplitude, 1),
    opacity: reduced ? 0.58 : 0.85,
    scale: reduced ? 1.02 : 1.08,
  };
}
