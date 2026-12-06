/**
 * fx5 批次3 玻璃材质纯函数助手：404 LiquidGlassNav 液态玻璃导航 / 392 GlassPanelPro 玻璃面板 Pro。
 * 全部无副作用，供单测与组件共用。只算几何、时序与封顶数值，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx5 一致：只减弱幅度与速度，不整卡静止（全动态）。
 *
 * 与既有效果的区别（重复处理）：
 * - 359 ResizableNavbar（fx4 useResizableNav + fx4-nav.css）：只管吸顶条收缩状态机与
 *   药丸内缩几何，毛玻璃底沿用 rgba(252,253,255,.86)+blur(14px) 的静态材质。
 *   404 只在其药丸上叠液态玻璃材质层（折射高光随滚动/指针流动、收缩时高光拉伸、
 *   顶部 sheen 与底部边缘光），收缩逻辑、44px 占位与命中区零改动；不重复实现收缩。
 * - 241 FluidGlassLayer（fx4）：Dock 的流体玻璃高光层，高光团随指针流动、SVG 湍流
 *   位移只作用于高光团。404 复用同一折射高光模式（独立滤镜 id，避免与 Dock 同页冲突），
 *   但服务顶栏药丸：新增滚动驱动漂移与收缩拉伸，Dock 的层与逻辑不动。
 * - 132 Disclosure（fx3）：只管设置面板高度插值展开/收起。392 只给面板换玻璃材质
 *   （清透玻璃底 + 边缘高光 + 展开扫光 + 面板间光泽呼应），展开逻辑与内容零改动，
 *   高度动画与材质动画共存（材质只动 transform/opacity）。
 *
 * 材质硬规矩：玻璃用渐变/高光/SVG 折射模拟，不新增 backdrop-filter（不嵌套模糊）；
 * 动画只动 transform/opacity/filter；顶栏与面板保持浅色清透（深字浅底保对比）。
 */

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/* ---------- 404 LiquidGlassNav 液态玻璃导航 ---------- */

/** 高光团不透明度封顶：常态 0.62、减弱动效 0.45，保证药丸上深色标题对比不被高光吃掉。 */
export const NAV_HIGHLIGHT_MAX_OPACITY = 0.62;
export const NAV_HIGHLIGHT_REDUCED_MAX_OPACITY = 0.45;

/** 无指针时的高光团基础不透明度（药丸仍有液态光泽，不静止成死白）。 */
export const NAV_HIGHLIGHT_IDLE_OPACITY = 0.3;

/** 指针贴近药丸时额外点亮的幅度（叠加在基础值上，再按封顶夹紧）。 */
export const NAV_HIGHLIGHT_POINTER_BOOST = 0.3;

/** 收缩态高光拉伸封顶：横向拉长、纵向压扁，模拟药丸变形时液面被抻开。 */
export const NAV_STRETCH_MAX_X = 1.32;
export const NAV_STRETCH_MIN_Y = 0.8;
export const NAV_STRETCH_REDUCED_MAX_X = 1.12;
export const NAV_STRETCH_REDUCED_MIN_Y = 0.92;

/** 滚动漂移周期（px）：滚过一个周期高光团完成一次左右往返相位。 */
export const NAV_SCROLL_CYCLE_PX = 480;

/** 滚动漂移幅度（百分点）：常态 ±16、减弱动效 ±7，仍流动不静止。 */
export const NAV_SCROLL_DRIFT_PCT = 16;
export const NAV_SCROLL_DRIFT_REDUCED_PCT = 7;

/** 指针感应外扩边距（px）：指针在药丸外此范围内高光已开始迎向指针。 */
export const NAV_POINTER_MARGIN_PX = 28;

/** 高光团位置跟随过渡（ms）：指针/滚动驱动的平移平滑，常态 160、减弱 240（更慢更稳）。 */
export const NAV_FOLLOW_MS = 160;
export const NAV_FOLLOW_REDUCED_MS = 240;

/** 拉伸过渡默认时长（ms）：与 359 药丸变形同节奏（调用方可传 nav.durationMs 覆盖）。 */
export const NAV_STRETCH_MS = 260;
export const NAV_STRETCH_REDUCED_MS = 140;

/** 高光团宽度夹取范围（px）：按药丸宽度比例算，窄屏不溢出、宽屏不糊成一片。 */
export const NAV_BLOB_MIN_PX = 120;
export const NAV_BLOB_MAX_PX = 260;
export const NAV_BLOB_WIDTH_RATIO = 0.42;

export interface NavRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface NavPointer {
  /** 指针在药丸内的归一横坐标 0..1（越界已夹紧） */
  x01: number;
  /** 指针在药丸内的归一纵坐标 0..1（越界已夹紧） */
  y01: number;
  /** 贴近程度 0..1：药丸内为 1，向外扩边距线性衰减到 0 */
  proximity01: number;
}

/**
 * 指针位置 → 药丸归一坐标与贴近程度。矩形无效（宽高非正/非有限）回中心且贴近 0，
 * 调用方据此走滚动漂移，不把高光钉在错误位置。
 */
export function navPointerFromClient(
  clientX: number,
  clientY: number,
  rect: NavRect,
  marginPx: number = NAV_POINTER_MARGIN_PX,
): NavPointer {
  const margin = Number.isFinite(marginPx) && marginPx > 0 ? marginPx : NAV_POINTER_MARGIN_PX;
  if (
    !Number.isFinite(clientX) || !Number.isFinite(clientY)
    || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)
    || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)
    || rect.width <= 0 || rect.height <= 0
  ) {
    return { x01: 0.5, y01: 0.5, proximity01: 0 };
  }
  const x01 = clamp01((clientX - rect.left) / rect.width);
  const y01 = clamp01((clientY - rect.top) / rect.height);
  const dx = Math.max(rect.left - clientX, 0, clientX - (rect.left + rect.width));
  const dy = Math.max(rect.top - clientY, 0, clientY - (rect.top + rect.height));
  const outside = Math.hypot(dx, dy);
  const proximity01 = clamp01(1 - outside / margin);
  return { x01, y01, proximity01 };
}

/** 滚动相位 0..1：scrollY 按周期取模，负数/非有限回 0（回弹 overscroll 不倒转相位）。 */
export function navScrollPhase(scrollY: number, cyclePx: number = NAV_SCROLL_CYCLE_PX): number {
  const cycle = Number.isFinite(cyclePx) && cyclePx > 0 ? cyclePx : NAV_SCROLL_CYCLE_PX;
  if (!Number.isFinite(scrollY) || scrollY <= 0) return 0;
  return (scrollY % cycle) / cycle;
}

/**
 * 滚动驱动的高光横移（百分点，相对药丸中心）：正弦往返，
 * phase 0 → 0、0.25 → +幅度、0.5 → 0、0.75 → -幅度。
 */
export function navScrollDriftXPct(scrollY: number, reduced = false): number {
  const amplitude = reduced ? NAV_SCROLL_DRIFT_REDUCED_PCT : NAV_SCROLL_DRIFT_PCT;
  return Math.sin(navScrollPhase(scrollY) * Math.PI * 2) * amplitude;
}

export interface NavStretch {
  scaleX: number;
  scaleY: number;
}

/** 收缩拉伸目标：展开态 1/1，收缩态横拉纵压（减弱动效幅度收小，仍有变形感）。 */
export function navStretch(compact: boolean, reduced = false): NavStretch {
  if (!compact) return { scaleX: 1, scaleY: 1 };
  return reduced
    ? { scaleX: NAV_STRETCH_REDUCED_MAX_X, scaleY: NAV_STRETCH_REDUCED_MIN_Y }
    : { scaleX: NAV_STRETCH_MAX_X, scaleY: NAV_STRETCH_MIN_Y };
}

/** 高光团不透明度：基础 + 指针贴近点亮 + 收缩态微亮，封顶夹紧；减弱动效整体更淡。 */
export function navHighlightOpacity(proximity01: number, compact: boolean, reduced = false): number {
  const cap = reduced ? NAV_HIGHLIGHT_REDUCED_MAX_OPACITY : NAV_HIGHLIGHT_MAX_OPACITY;
  const base = reduced ? NAV_HIGHLIGHT_IDLE_OPACITY * 0.8 : NAV_HIGHLIGHT_IDLE_OPACITY;
  const value = base + clamp01(proximity01) * NAV_HIGHLIGHT_POINTER_BOOST + (compact ? 0.06 : 0);
  return clamp(value, 0, cap);
}

export interface NavHighlightGeometry {
  /** 高光团中心横位置（%）：4..96，不贴边溢出药丸圆角 */
  xPct: number;
  /** 高光团中心纵位置（%）：8..92 */
  yPct: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
}

/**
 * 高光团完整几何：指针贴近时按贴近程度在「滚动漂移中心」与「指针位置」间混合，
 * 无指针时纯滚动漂移；纵向无指针时回中线。所有输出夹紧到封顶内。
 */
export function navHighlightGeometry(input: {
  pointer: NavPointer;
  scrollY: number;
  compact: boolean;
  reduced?: boolean;
}): NavHighlightGeometry {
  const reduced = input.reduced ?? false;
  const proximity = clamp01(input.pointer.proximity01);
  const driftCenterPct = 50 + navScrollDriftXPct(input.scrollY, reduced);
  const pointerXPct = clamp01(input.pointer.x01) * 100;
  const pointerYPct = clamp01(input.pointer.y01) * 100;
  const xPct = clamp(driftCenterPct + (pointerXPct - driftCenterPct) * proximity, 4, 96);
  const yPct = clamp(50 + (pointerYPct - 50) * proximity, 8, 92);
  const stretch = navStretch(input.compact, reduced);
  return {
    xPct,
    yPct,
    scaleX: stretch.scaleX,
    scaleY: stretch.scaleY,
    opacity: navHighlightOpacity(proximity, input.compact, reduced),
  };
}

/** 高光团宽度（px）：药丸宽度的比例值夹取；减弱动效收小 20%。 */
export function navBlobWidthPx(containerWidthPx: number, reduced = false): number {
  const width = Number.isFinite(containerWidthPx) && containerWidthPx > 0 ? containerWidthPx : 320;
  const blob = clamp(width * NAV_BLOB_WIDTH_RATIO, NAV_BLOB_MIN_PX, NAV_BLOB_MAX_PX);
  return reduced ? blob * 0.8 : blob;
}

/** 位置跟随过渡时长（ms）。 */
export function navFollowMs(reduced = false): number {
  return reduced ? NAV_FOLLOW_REDUCED_MS : NAV_FOLLOW_MS;
}

/** 拉伸过渡时长（ms）：调用方传 359 的 durationMs 时优先对齐药丸变形节奏。 */
export function navStretchMs(reduced = false, pillDurationMs?: number): number {
  if (Number.isFinite(pillDurationMs) && (pillDurationMs as number) > 0) return pillDurationMs as number;
  return reduced ? NAV_STRETCH_REDUCED_MS : NAV_STRETCH_MS;
}

export interface NavIdleDrift {
  durationMs: number;
  amplitudePx: number;
}

/** 无指针/无滚动时的高光团慢漂移：减弱动效更慢更小，仍漂移不静止（与 241 同口径）。 */
export function navIdleDrift(reduced = false): NavIdleDrift {
  return reduced
    ? { durationMs: 12000, amplitudePx: 6 }
    : { durationMs: 7600, amplitudePx: 13 };
}

/* ---------- 392 GlassPanelPro 玻璃面板 Pro ---------- */

/** 展开扫光时长（ms）：减弱动效更慢（速度减弱）且光带更淡，仍完整扫过。 */
export const PANEL_SWEEP_MS = 920;
export const PANEL_SWEEP_REDUCED_MS = 1500;

/** 扫光光带不透明度封顶：常态 0.5、减弱 0.32，扫过文字下方不抢对比。 */
export const PANEL_SWEEP_MAX_OPACITY = 0.5;
export const PANEL_SWEEP_REDUCED_MAX_OPACITY = 0.32;

/** 扫光行程（光带自身宽度的 %）：-160 起、360 止，完整穿过面板不露边。 */
export const PANEL_SWEEP_FROM_PCT = -160;
export const PANEL_SWEEP_TO_PCT = 360;

/** 面板间光泽呼应：每面板扫光延迟步进与封顶（第 4 面板起不再累加，避免等太久）。 */
export const PANEL_ECHO_STEP_MS = 90;
export const PANEL_ECHO_MAX_MS = 270;
export const PANEL_ECHO_REDUCED_STEP_MS = 60;
export const PANEL_ECHO_REDUCED_MAX_MS = 180;

/** 呼应索引夹取上限：面板序号再大也只按此档算角度/色泽偏移。 */
export const PANEL_ECHO_MAX_INDEX = 7;

/** 扫光角度（deg）：基础 104°，每面板 +5° 呼应偏移，封顶 139°。 */
export const PANEL_SHEEN_BASE_DEG = 104;
export const PANEL_SHEEN_STEP_DEG = 5;
export const PANEL_SHEEN_MAX_DEG = 139;

/** 边缘高光呼吸周期（ms）：减弱动效更慢，仍呼吸不静止。 */
export const PANEL_EDGE_BREATH_MS = 5200;
export const PANEL_EDGE_BREATH_REDUCED_MS = 9000;

/** 边缘高光不透明度：基础 0.5、呼吸幅度 ±0.18，封顶 0.85（减弱幅度 ±0.1）。 */
export const PANEL_EDGE_BASE_OPACITY = 0.5;
export const PANEL_EDGE_MAX_OPACITY = 0.85;
export const PANEL_EDGE_BREATH_AMPLITUDE = 0.18;
export const PANEL_EDGE_BREATH_REDUCED_AMPLITUDE = 0.1;

/** 玻璃底最小不透明度：底色够实，深色文字在浅玻璃上保持可读对比。 */
export const PANEL_BASE_MIN_ALPHA = 0.62;

/** 面板序号归一：非有限/负数回 0，小数向下取整，封顶 PANEL_ECHO_MAX_INDEX。 */
export function normalizePanelIndex(index: number): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(Math.floor(index), PANEL_ECHO_MAX_INDEX);
}

/** 展开扫光时长（ms）。 */
export function panelSweepMs(reduced = false): number {
  return reduced ? PANEL_SWEEP_REDUCED_MS : PANEL_SWEEP_MS;
}

/** 面板间呼应延迟（ms）：序号越大扫光越晚起跑，封顶不累加。 */
export function panelEchoDelayMs(index: number, reduced = false): number {
  const i = normalizePanelIndex(index);
  return reduced
    ? Math.min(i * PANEL_ECHO_REDUCED_STEP_MS, PANEL_ECHO_REDUCED_MAX_MS)
    : Math.min(i * PANEL_ECHO_STEP_MS, PANEL_ECHO_MAX_MS);
}

/** 扫光角度（deg）：随面板序号微转，面板间光泽方向呼应而非完全复制。 */
export function panelSheenAngleDeg(index: number): number {
  const deg = PANEL_SHEEN_BASE_DEG + normalizePanelIndex(index) * PANEL_SHEEN_STEP_DEG;
  return Math.min(deg, PANEL_SHEEN_MAX_DEG);
}

/** 冷色泽光晕横位置（%）：序号越大光晕越靠左，78 起步、每档 -4、下限 50。 */
export function panelTintXPct(index: number): number {
  return Math.max(78 - normalizePanelIndex(index) * 4, 50);
}

/** 扫光缓动：easeInOutCubic，起止慢、中段快，t 夹 0..1。 */
export function panelSweepEased(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** 扫光光带横移（光带自身宽度的 %）：t 0→-160、1→360，端点精确。 */
export function panelSweepXPct(t: number): number {
  return PANEL_SWEEP_FROM_PCT + (PANEL_SWEEP_TO_PCT - PANEL_SWEEP_FROM_PCT) * panelSweepEased(t);
}

/** 扫光光带不透明度：正弦钟形，进出淡入淡出、中段最亮，封顶夹紧。 */
export function panelSweepOpacity(t: number, reduced = false): number {
  const cap = reduced ? PANEL_SWEEP_REDUCED_MAX_OPACITY : PANEL_SWEEP_MAX_OPACITY;
  return Math.sin(clamp01(t) * Math.PI) * cap;
}

/** 边缘高光呼吸周期（ms）。 */
export function panelEdgeBreathMs(reduced = false): number {
  return reduced ? PANEL_EDGE_BREATH_REDUCED_MS : PANEL_EDGE_BREATH_MS;
}

/** 边缘高光不透明度（相位 0..1）：基础值 ± 呼吸幅度，封顶夹紧。 */
export function panelEdgeOpacity(phase01: number, reduced = false): number {
  const amplitude = reduced ? PANEL_EDGE_BREATH_REDUCED_AMPLITUDE : PANEL_EDGE_BREATH_AMPLITUDE;
  const value = PANEL_EDGE_BASE_OPACITY + Math.sin(clamp01(phase01) * Math.PI * 2) * amplitude;
  return clamp(value, 0, PANEL_EDGE_MAX_OPACITY);
}

export interface PanelGlassStop {
  /** 渐变位置（%） */
  posPct: number;
  /** 该处玻璃底不透明度（0..1） */
  alpha: number;
}

/**
 * 玻璃底渐变停靠点（清透浅玻璃）：上亮、中透、下实，
 * 每一档 alpha 都 ≥ PANEL_BASE_MIN_ALPHA，深字浅底对比有底线。
 */
export function panelGlassStops(): PanelGlassStop[] {
  return [
    { posPct: 0, alpha: 0.86 },
    { posPct: 46, alpha: 0.68 },
    { posPct: 100, alpha: 0.88 },
  ];
}
