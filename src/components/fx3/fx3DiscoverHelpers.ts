/**
 * fx3 批次3 发现页纯函数助手：150 FocusCards 聚焦状态机 / 170 BentoGridPro 入口映射。
 * 全部无副作用，供单测与组件共用；不触碰数据请求与权限逻辑。
 */

/* ---------------- 150 FocusCards：聚焦状态机 ---------------- */

export type FocusCardVisual = 'focused' | 'dimmed' | 'idle';

/** 单卡视觉态：无聚焦时全 idle；有聚焦时聚焦卡 focused、其余 dimmed（模糊变暗）。 */
export function focusCardVisual(focusedId: string | null, id: string): FocusCardVisual {
  if (!focusedId) return 'idle';
  return focusedId === id ? 'focused' : 'dimmed';
}

export interface FocusActivateResult {
  /** 激活后的聚焦卡 id */
  focusedId: string | null;
  /** 是否放行打开资料预览（Popover）；false 表示本次只聚焦、先拦下点击 */
  openPreview: boolean;
}

/**
 * 点按/点击激活一张卡（两步协调 Popover 167）：
 * - 点未聚焦卡：只聚焦（放大突出、其余模糊），不打开预览；
 * - 点已聚焦卡：放行打开预览，聚焦保持。
 * 桌面 hover 已先聚焦，鼠标点击天然是第二步；键盘聚焦同理。
 */
export function resolveFocusActivate(focusedId: string | null, targetId: string): FocusActivateResult {
  if (focusedId === targetId) return { focusedId: targetId, openPreview: true };
  return { focusedId: targetId, openPreview: false };
}

/**
 * 悬停聚焦：只有鼠标/笔的悬停才移动聚焦；触屏没有真悬停，保持原聚焦不变，
 * 避免触摸滚动时 pointerenter 误触发聚焦跳动。
 */
export function resolveFocusHover(focusedId: string | null, targetId: string, pointerType: string): string | null {
  if (pointerType === 'mouse' || pointerType === 'pen') return targetId;
  return focusedId;
}

/**
 * 焦点事件是否应触发聚焦：点按/鼠标按下也会让按钮获得焦点（pointerdown→focus→click），
 * 若把这种指针引起的焦点也当作「已聚焦」，第一下点击就会误开预览、两步聚焦失效。
 * 只有非指针引起的焦点（键盘 Tab 等）才直接聚焦；指针路径交给 click 两步判定。
 */
export function shouldFocusOnFocusEvent(pointerDownId: string | null, focusId: string): boolean {
  return pointerDownId !== focusId;
}

/**
 * 焦点离开一张卡：焦点仍在墙内（移到另一张卡）时保持聚焦等新卡接管；
 * 焦点彻底离开墙时清除聚焦，整墙恢复清晰。
 */
export function resolveFocusBlur(focusedId: string | null, blurredId: string, focusStaysInWall: boolean): string | null {
  if (focusStaysInWall) return focusedId;
  return focusedId === blurredId ? null : focusedId;
}

export interface FocusMotion {
  /** 聚焦卡放大倍数 */
  scale: number;
  /** 非聚焦卡模糊 px（只在聚焦态启用） */
  blurPx: number;
  /** 非聚焦卡不透明度 */
  dimOpacity: number;
  /** 非聚焦卡收缩倍数 */
  dimScale: number;
  /** 过渡时长 ms */
  durationMs: number;
}

/** 聚焦动效参数：reduced-motion 只减弱幅度与速度，不取消聚焦动画。 */
export function focusMotion(reduced: boolean): FocusMotion {
  if (reduced) return { scale: 1.03, blurPx: 1.5, dimOpacity: 0.65, dimScale: 0.99, durationMs: 180 };
  return { scale: 1.08, blurPx: 3, dimOpacity: 0.5, dimScale: 0.97, durationMs: 280 };
}

/** 成员墙首屏展示条数：超出部分收起，点「展开全部」再看，避免长墙把动态推太远。 */
export const FOCUS_WALL_PAGE_SIZE = 12;

/** 当前应展示的成员数：展开时全部，未展开时至多一页。 */
export function visibleMemberCount(total: number, expanded: boolean, pageSize: number = FOCUS_WALL_PAGE_SIZE): number {
  const count = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const page = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : FOCUS_WALL_PAGE_SIZE;
  return expanded ? count : Math.min(count, page);
}

/** 是否还有成员被收起（决定「展开全部」按钮是否出现）。 */
export function hasHiddenMembers(total: number, expanded: boolean, pageSize: number = FOCUS_WALL_PAGE_SIZE): boolean {
  return visibleMemberCount(total, expanded, pageSize) < Math.max(0, Math.floor(Number.isFinite(total) ? total : 0));
}

/* ---------------- 170 BentoGridPro：入口映射与计数 ---------------- */

/** member_directory 单次拉取上限（与发现页既有 RPC 参数一致），计数达到上限时显示为「30+」。 */
export const MEMBER_DIRECTORY_LIMIT = 30;

/**
 * 成员入口计数文案：数据未回来或为空时只显示「班级成员」不编造数字；
 * 达到拉取上限说明可能还有更多，显示「30+ 位成员」。
 */
export function memberCountLabel(count: number, limit: number = MEMBER_DIRECTORY_LIMIT, loaded = true): string {
  if (!loaded) return '班级成员';
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : MEMBER_DIRECTORY_LIMIT;
  if (n <= 0) return '班级成员';
  if (n >= cap) return `${cap}+ 位成员`;
  return `${n} 位成员`;
}

export type BentoSize = 'lg' | 'md' | 'sm';

/** 便当格尺寸归一：非法尺寸回退 sm，避免布局塌陷。 */
export function normalizeBentoSize(size: unknown): BentoSize {
  return size === 'lg' || size === 'md' || size === 'sm' ? size : 'sm';
}

/** 便当格入场 stagger 延迟 ms：逐格递增并封顶；reduced-motion 时更短。 */
export function bentoStaggerDelayMs(index: number, reduced: boolean): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  const step = reduced ? 30 : 70;
  const cap = reduced ? 120 : 280;
  return Math.min(Math.floor(index) * step, cap);
}

export type BentoAction =
  | { type: 'tab'; tab: 'feed' | 'albums' }
  | { type: 'scroll-members' }
  | { type: 'none' };

/**
 * 入口动作映射（导航口径与原 seg 切换一致）：
 * 动态/相册切换页内 tab；班级成员滚动到本页成员墙；未知入口不动作。
 */
export function resolveBentoAction(entryId: string): BentoAction {
  if (entryId === 'feed') return { type: 'tab', tab: 'feed' };
  if (entryId === 'albums') return { type: 'tab', tab: 'albums' };
  if (entryId === 'members') return { type: 'scroll-members' };
  return { type: 'none' };
}

/** 入口是否处于当前选中态：只有 tab 类入口有选中态，成员入口是滚动动作永不选中。 */
export function bentoEntryIsActive(entryId: string, tab: 'feed' | 'albums'): boolean {
  const action = resolveBentoAction(entryId);
  return action.type === 'tab' && action.tab === tab;
}
