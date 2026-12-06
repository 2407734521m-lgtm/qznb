/**
 * fx4 批次3 画廊组纯函数助手：AccordionGallery（252 手风琴画廊）/
 * BranchedMenu（313 分支菜单）/ DepthCarousel（254 纵深轮播）。
 * 全部无副作用，供单测与组件共用。只算数值与结构，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx3/fx4 一致：只减弱幅度与速度，不整卡静止。
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* ---------- 252 AccordionGallery 手风琴画廊 ---------- */

/** 展开条的 flex 权重（相对收窄条）；减弱动效时展开幅度收小但仍展开。 */
export const ACCORDION_EXPANDED_FLEX = 5.2;
export const ACCORDION_EXPANDED_FLEX_REDUCED = 3.4;
export const ACCORDION_COLLAPSED_FLEX = 1;

/** 某条的 flex-grow：展开条变宽、其余收窄。 */
export function accordionFlexGrow(expanded: boolean, reduced = false): number {
  if (!expanded) return ACCORDION_COLLAPSED_FLEX;
  return reduced ? ACCORDION_EXPANDED_FLEX_REDUCED : ACCORDION_EXPANDED_FLEX;
}

/** 宽度过渡时长（ms）：减弱动效时更快收尾、不拖长。 */
export function accordionTransitionMs(reduced = false): number {
  return reduced ? 220 : 460;
}

/** 展开条内图片缩放：展开时微微放大取景，收窄时回到 1.12 填满窄条。 */
export function accordionImgScale(expanded: boolean, reduced = false): number {
  if (expanded) return reduced ? 1.02 : 1.06;
  return reduced ? 1.08 : 1.16;
}

/** 展开条标题/张数的不透明度：只有展开条露出文字。 */
export function accordionLabelOpacity(expanded: boolean): number {
  return expanded ? 1 : 0;
}

export type AccordionTapAction = 'expand' | 'open';

/**
 * 点按语义：未展开的条先展开；已展开的条再点进详情。
 * 桌面悬停已展开的条，点按即进入（与触屏「再点进入」同一口径）。
 */
export function accordionTapAction(isExpanded: boolean): AccordionTapAction {
  return isExpanded ? 'open' : 'expand';
}

/** 初始展开下标：默认展开第一条；空列表回 -1。 */
export function accordionInitialIndex(count: number): number {
  return count > 0 ? 0 : -1;
}

/** 列表变化后夹紧展开下标（筛选切换时不越界、不丢展开态）。 */
export function clampAccordionIndex(index: number, count: number): number {
  if (count <= 0) return -1;
  if (!Number.isFinite(index) || index < 0) return 0;
  return Math.min(Math.floor(index), count - 1);
}

/* ---------- 313 BranchedMenu 分支菜单 ---------- */

export interface CategoryCount {
  category: string;
  count: number;
}

export interface BranchSubItem {
  /** 传给既有筛选逻辑的值（'全部' 或分类名），口径与原 chips 完全一致。 */
  value: string;
  label: string;
  count: number;
}

export interface CategoryBranch {
  /** 主项分类名；'全部' 主项无分支（点按直接筛选）。 */
  main: string;
  count: number;
  /** 分支子项：无子分类数据时为「全部 / 该分类」二级结构。 */
  subs: BranchSubItem[];
}

/**
 * 由真实分类与相册数构建分支：每个分类主项展开两条子项——
 * 「全部相册」与「仅看该分类」。分类数据来自页面已有 rows，不编造子分类。
 */
export function buildCategoryBranches(categories: CategoryCount[], totalCount: number): CategoryBranch[] {
  const total = Math.max(0, Math.floor(totalCount) || 0);
  const branches: CategoryBranch[] = [{
    main: '全部',
    count: total,
    subs: [],
  }];
  for (const item of categories) {
    const name = (item.category ?? '').trim();
    if (!name || name === '全部') continue;
    const count = Math.max(0, Math.floor(item.count) || 0);
    branches.push({
      main: name,
      count,
      subs: [
        { value: '全部', label: '全部相册', count: total },
        { value: name, label: `仅看${name}`, count },
      ],
    });
  }
  return branches;
}

/** 子项错落弹入延迟（ms）：逐项递增并封顶；减弱动效时步进收小。 */
export function branchStaggerDelayMs(index: number, reduced = false): number {
  const i = Math.max(0, Math.floor(index) || 0);
  const step = reduced ? 18 : 46;
  const cap = reduced ? 72 : 184;
  return Math.min(i * step, cap);
}

/** 子项弹入位移（px）：从主项下方错落升起；减弱动效时幅度收小。 */
export function branchSubRisePx(reduced = false): number {
  return reduced ? 4 : 12;
}

/** 点主项的动作：'全部' 直接筛选；分类主项切换分支展开/收起。 */
export function branchMainAction(main: string, openMain: string | null): 'filter-all' | 'open' | 'close' {
  if (main === '全部') return 'filter-all';
  return openMain === main ? 'close' : 'open';
}

/** 分支是否含当前筛选值（主项高亮口径：筛选为该分类时主项点亮）。 */
export function branchIsActive(branch: CategoryBranch, activeFilter: string): boolean {
  return branch.main === activeFilter;
}

/* ---------- 254 DepthCarousel 纵深轮播 ---------- */

export interface DepthTransform {
  /** 横向位移（px，相对中心） */
  x: number;
  /** 纵深后退（px，translateZ 负值） */
  z: number;
  /** 侧向转角（deg）：右侧照片向左转、左侧向右转，朝向中心 */
  rotateY: number;
  scale: number;
  opacity: number;
  /** 亮度（filter brightness 倍率）：越靠后越暗 */
  brightness: number;
}

/** 纵深参数：步距/后退/转角；减弱动效时纵深收浅但仍有层次。 */
export const DEPTH_STEP_PX = 118;
export const DEPTH_STEP_PX_REDUCED = 96;
export const DEPTH_Z_PX = 130;
export const DEPTH_Z_PX_REDUCED = 70;
export const DEPTH_ROTATE_DEG = 26;
export const DEPTH_ROTATE_DEG_REDUCED = 12;
/** 可见半径：中心 ±3 张，超出窗口的不渲染（性能）。 */
export const DEPTH_RADIUS = 3;

/**
 * 由相对中心的偏移（-3..3，可为小数做拖动插值）算纵深变换。
 * 中心最大最亮，两侧后退、缩小、变暗、转角朝向中心。
 */
export function depthTransform(offset: number, reduced = false): DepthTransform {
  const o = Number.isFinite(offset) ? offset : 0;
  const abs = Math.min(Math.abs(o), DEPTH_RADIUS + 0.5);
  const step = reduced ? DEPTH_STEP_PX_REDUCED : DEPTH_STEP_PX;
  const zStep = reduced ? DEPTH_Z_PX_REDUCED : DEPTH_Z_PX;
  const rot = reduced ? DEPTH_ROTATE_DEG_REDUCED : DEPTH_ROTATE_DEG;
  return {
    x: o * step,
    z: abs === 0 ? 0 : -abs * zStep,
    rotateY: o === 0 ? 0 : -Math.sign(o) * rot * Math.min(abs, 1),
    scale: 1 - abs * (reduced ? 0.05 : 0.09),
    opacity: abs <= DEPTH_RADIUS ? 1 - abs * 0.14 : 0,
    brightness: 1 - abs * (reduced ? 0.08 : 0.16),
  };
}

/** 夹紧当前下标；空列表回 -1。 */
export function clampDepthIndex(index: number, count: number): number {
  if (count <= 0) return -1;
  if (!Number.isFinite(index)) return 0;
  return Math.min(Math.max(Math.floor(index), 0), count - 1);
}

/** 前进/后退一格（首尾循环，与查看器 goView 同口径）。 */
export function nextDepthIndex(index: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  const cur = clampDepthIndex(index, count);
  return ((cur + Math.trunc(delta)) % count + count) % count;
}

/**
 * 可见窗口下标（中心 ±radius，循环取）：照片很多时只渲染窗口内几张。
 * 返回按相对偏移升序的 {index, offset} 列表。
 */
export function depthWindow(active: number, count: number, radius = DEPTH_RADIUS): { index: number; offset: number }[] {
  if (count <= 0) return [];
  const center = clampDepthIndex(active, count);
  const r = Math.max(0, Math.floor(radius) || 0);
  const out: { index: number; offset: number }[] = [];
  const seen = new Set<number>();
  for (let offset = -r; offset <= r; offset++) {
    const index = nextDepthIndex(center, offset, count);
    if (seen.has(index)) continue;
    seen.add(index);
    out.push({ index, offset });
  }
  return out;
}

/** 自动推进间隔（ms）：减弱动效时放慢，不停摆。 */
export function depthAutoplayMs(reduced = false): number {
  return reduced ? 6500 : 4200;
}

/** 横滑判定：拖动距离过阈值才切一格（左滑下一张、右滑上一张）。 */
export const DEPTH_SWIPE_THRESHOLD_PX = 42;
export function depthSwipeDelta(dxPx: number): number {
  if (!Number.isFinite(dxPx) || Math.abs(dxPx) < DEPTH_SWIPE_THRESHOLD_PX) return 0;
  return dxPx < 0 ? 1 : -1;
}

/** 点按语义：点中心开查看器，点侧边先移到中心。 */
export function depthTapAction(offset: number): 'open' | 'center' {
  return offset === 0 ? 'open' : 'center';
}

/** 拖动中的连续偏移（格）：dx/步距，夹进 ±1.2 格防拖飞。 */
export function depthDragOffset(dxPx: number, reduced = false): number {
  if (!Number.isFinite(dxPx)) return 0;
  const step = reduced ? DEPTH_STEP_PX_REDUCED : DEPTH_STEP_PX;
  const raw = -dxPx / step;
  return Math.min(1.2, Math.max(-1.2, raw));
}

export { clamp01 as fx4GalleryClamp01 };
