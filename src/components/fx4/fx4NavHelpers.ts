/**
 * fx4 批次3（359 ResizableNavbar 可缩导航）纯函数助手：吸顶条收缩状态机与动效参数。
 * 全部无副作用，供单测与组件共用；减动效只减弱幅度与速度，不停收缩（全动态口径）。
 *
 * 粘性偏移协调（与首页 155 StickyScrollReveal 的 top 计算对齐）：
 * - 吸顶条布局占位恒为 NAV_BAR_HEIGHT_PX（44px，height 与 margin-bottom:-44px 不变），
 *   收缩只发生在视觉层（毛玻璃药丸内缩 + 标题缩放），文档流与吸顶位置零变化。
 * - 155 粘性视觉列 top 为桌面 54px / 手机 50px（fx3-scroll.css），
 *   两态下与 44px 占位的间隙恒为 10px / 6px，粘性卡不跳动、不被盖。
 */

/** 吸顶条布局高度（px）：收缩前后不变，是 155 粘性偏移的计算基准。 */
export const NAV_BAR_HEIGHT_PX = 44;

/** 进入收缩态的滚动阈值（px）：大标题收起行程（110px）走完后再收缩，避免与淡入打架。 */
export const NAV_COMPACT_ENTER_PX = 168;

/** 退出收缩态的滚动阈值（px）：与进入阈值拉开迟滞带，阈值附近来回滚不闪烁。 */
export const NAV_COMPACT_EXIT_PX = 120;

/**
 * 收缩状态机（迟滞）：未收缩时 scrollY 达到进入阈值才收缩；
 * 已收缩时 scrollY 回落到退出阈值及以下才恢复。非法值 / 回到顶部一律恢复。
 */
export function resolveNavCompact(scrollY: number, wasCompact: boolean): boolean {
  if (!Number.isFinite(scrollY) || scrollY <= 0) return false;
  return wasCompact ? scrollY > NAV_COMPACT_EXIT_PX : scrollY >= NAV_COMPACT_ENTER_PX;
}

export interface NavMotion {
  /** 收缩 / 恢复过渡时长（毫秒） */
  durationMs: number;
  /** 收缩态吸顶小标题缩放（字号视觉缩小，transform 实现） */
  titleScale: number;
  /** 收缩态毛玻璃药丸上下内缩（px，视觉高度 = 44 - 2×此值） */
  pillInsetYPx: number;
  /** 收缩态毛玻璃药丸左右内缩（px） */
  pillInsetXPx: number;
}

/** 收缩动效参数：减动效只把内缩幅度与时长收小、标题缩放收小，收缩照常。 */
export function navMotion(reduceMotion: boolean): NavMotion {
  return reduceMotion
    ? { durationMs: 140, titleScale: 0.95, pillInsetYPx: 2, pillInsetXPx: 6 }
    : { durationMs: 260, titleScale: 0.88, pillInsetYPx: 4, pillInsetXPx: 10 };
}

/** 吸顶条视觉高度（px）：展开态 44，收缩态按药丸内缩减小；布局占位恒 44 不受此影响。 */
export function navVisualHeightPx(compact: boolean, reduceMotion: boolean): number {
  if (!compact) return NAV_BAR_HEIGHT_PX;
  return NAV_BAR_HEIGHT_PX - navMotion(reduceMotion).pillInsetYPx * 2;
}

/**
 * 粘性元素与吸顶条占位的间隙（px）：stickyTopPx 为粘性元素的 top 偏移
 * （155 桌面 54 / 手机 50）。占位恒 44，两态间隙不变且为正——收缩不盖粘性卡。
 */
export function navStickyGapPx(stickyTopPx: number): number {
  return stickyTopPx - NAV_BAR_HEIGHT_PX;
}
