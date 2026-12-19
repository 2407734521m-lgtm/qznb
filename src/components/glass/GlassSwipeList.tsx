import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import './glass.css';

/**
 * 样式说明：`.glass-swipe-*` 在 glass.css 里不存在（glass.css 只到第一批
 * + Carousel 段），且任务要求不动 glass.css，所以本文件把行/轨道/切换钮/
 * 操作区的 CSS 就地写在文件内、挂载时一次性注入
 * `<style id="glass-swipe-list-inline-style">`（原库 SlideToConfirm 也有
 * onMounted(installGlassStyles) 的同款做法）。数值逐字抄原库
 * GlassSwipeListRow.vue 的 scoped CSS（见规格 §1.4）。
 */
const GLASS_SWIPE_LIST_STYLE_ID = 'glass-swipe-list-inline-style';
const GLASS_SWIPE_LIST_CSS = `
.glass-swipe-list { display: grid; margin: 0; padding: 0; list-style: none; }
.glass-swipe-row { --glass-swipe-row-inset-y: 10px; --glass-swipe-slide-duration: 220ms; min-width: 0; margin-block: calc(-1 * var(--glass-swipe-row-inset-y)); padding: var(--glass-swipe-row-inset-y) 14px; overflow: hidden; overflow: clip; }
.glass-swipe-track { --glass-swipe-action-inset: 8px; display: flex; gap: 8px; direction: ltr; transition: transform var(--glass-swipe-slide-duration) cubic-bezier(.2, .8, .25, 1); }
.glass-swipe-track.is-open { transform: translateX(calc(-1 * var(--glass-swipe-reveal))); }
.glass-swipe-track.is-dragging { transition: none; user-select: none; }
.glass-swipe-surface { display: flex; align-items: center; gap: 10px; flex: 0 0 100%; min-width: 0; min-height: 68px; padding: 10px 12px 10px 16px; box-sizing: border-box; touch-action: pan-y pinch-zoom; }
.glass-swipe-surface--card { background: linear-gradient(145deg, rgb(255 255 255 / var(--glass-swipe-card-alpha, 55%)), rgb(244 248 254 / var(--glass-swipe-card-alpha, 55%))); -webkit-backdrop-filter: blur(var(--glass-swipe-card-blur, 16px)) saturate(1.5); backdrop-filter: blur(var(--glass-swipe-card-blur, 16px)) saturate(1.5); box-shadow: var(--glass-card-shadow, none); }
.glass-swipe-surface-content { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; }
.glass-swipe-copy { display: grid; flex: 1; gap: 3px; min-width: 0; overflow-wrap: anywhere; line-height: 1.35; }
.glass-swipe-copy strong { font-size: 14px; font-weight: 650; }
.glass-swipe-copy p { margin: 0; font-size: 13px; opacity: .78; }
.glass-swipe-leading, .glass-swipe-trailing { flex: none; }
.glass-swipe-toggle { display: grid; place-items: center; width: 44px; height: 44px; flex: none; padding: 0; border: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; }
.glass-swipe-toggle:focus-visible { outline: 2px solid #3291ff; outline-offset: -2px; }
.glass-swipe-toggle:hover { background: color-mix(in srgb, currentColor 8%, transparent); }
.glass-swipe-toggle svg { width: 18px; height: 18px; }
.glass-swipe-actions { display: flex; flex: 0 0 max(0px, var(--glass-swipe-reveal) - 8px); align-items: center; gap: 8px; min-width: 0; box-sizing: border-box; padding: var(--glass-swipe-action-inset); overflow-x: auto; scrollbar-width: none; }
.glass-swipe-row:not([data-open]) .glass-swipe-track:not(.is-dragging) > .glass-swipe-actions { visibility: hidden; transition: visibility 0s var(--glass-swipe-slide-duration); }
.glass-swipe-actions::-webkit-scrollbar { display: none; }
.glass-swipe-actions > .glass-swipe-action { flex: 1 0 52px; min-width: 0; min-height: 48px; height: auto; padding: 4px 8px; white-space: normal; overflow-wrap: anywhere; text-align: center; border: 1px solid rgb(0 0 0 / .08); border-radius: 18px; background-color: color-mix(in srgb, var(--glass-tint, Canvas) var(--glass-swipe-action-tint, 60%), transparent); color: inherit; font: inherit; cursor: pointer; }
.glass-swipe-actions > .glass-swipe-action.is-destructive { color: #b0404f; }
.glass-swipe-actions > .glass-swipe-action:focus-visible { outline: 2px solid #3291ff; outline-offset: -4px; }
.glass-swipe-actions > .glass-swipe-action:disabled { opacity: .4; cursor: not-allowed; }
@media (prefers-reduced-motion: reduce) { .glass-swipe-row { --glass-swipe-slide-duration: 0ms; } }
`;

function ensureGlassSwipeListStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(GLASS_SWIPE_LIST_STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = GLASS_SWIPE_LIST_STYLE_ID;
  el.textContent = GLASS_SWIPE_LIST_CSS;
  document.head.appendChild(el);
}

/**
 * GlassSwipeList（+ GlassSwipeListRow）——原库 GlassSwipeList.vue /
 * GlassSwipeListRow.vue / swipe-list.ts 的 React 版。
 *
 * 原库逐字参数：gap 12 / 行圆角 22 / ACTION_WIDTH 84 / ACTION_GAP 8 /
 * AXIS_THRESHOLD 8px / 回弹 transition transform 220ms
 * cubic-bezier(.2,.8,.25,1) / 松手阈值 reveal×0.3（已打开时×0.7）/
 * 行 min-height 68px / 轨道至少留 56px 可见。
 * 同一时间最多一行打开（openItem 单值）；行关闭时操作区 inert +
 * aria-hidden；切换钮 aria-expanded / aria-controls；Esc 关行。
 *
 * CSS 近似降档：真 WebGL 折射不做，行卡片走 .glass-piece--soft
 * （blur 16px + 55% 白底）；`followGlass` 逐帧测量不做，只在状态
 * 变化点重排；液滴凝聚/拉伸不做。
 *
 * ⚠️ 与站内 SwipeToDelete 的语义差（回报里单列）：本站旧件是
 * 「滑过条目一半宽度松手即滑出触发删除」（SWIPE_INTENT_THRESHOLD_PX=10、
 * SWIPE_EXIT_MS=180）；本组件按原库是「左滑露出操作按钮，点按钮才执行」，
 * 松手阈值 reveal×0.3（打开时×0.7）。两件共用同一个 5 秒撤销窗口
 * （showUndoToast，UNDO_WINDOW_MS=5000，settled 互斥守门）：先界面拿掉、
 * 5 秒内可撤销、超时才真正提交——这条红线三处落点一字未动。
 * 删除核对只用测试账号/测试数据，绝不在真数据上测。
 */

export const SWIPE_AXIS_THRESHOLD_PX = 8;
export const SWIPE_ACTION_WIDTH = 84;
export const SWIPE_ACTION_GAP = 8;
export const SWIPE_ROW_MIN_VISIBLE_PX = 56;
export const SWIPE_SNAP_MS = 220;

/** 露出宽度：操作区宽 + 2×8px，但行至少留 56px 可见。 */
export function swipeListRevealPx(actionsCount: number, rowWidthPx: number): number {
  const actionsWidth = actionsCount * (SWIPE_ACTION_WIDTH + SWIPE_ACTION_GAP);
  return Math.min(actionsWidth + 2 * SWIPE_ACTION_GAP, Math.max(0, rowWidthPx - SWIPE_ROW_MIN_VISIBLE_PX));
}

/** 松手判定：offset ≥ reveal ×（已打开 ? 0.7 : 0.3）则打开，否则关闭。 */
export function shouldOpenSwipeRow(offsetPx: number, revealPx: number, isOpen: boolean): boolean {
  if (revealPx <= 0) return false;
  return offsetPx >= revealPx * (isOpen ? 0.7 : 0.3);
}

export type GlassSwipeListId = string | number;

export interface GlassSwipeListAction {
  id: GlassSwipeListId;
  label: string;
  /** 'clear' | 'tinted'，缺省：有 color → 'tinted'，无 color → 'clear'。 */
  material?: 'clear' | 'tinted';
  /** clear 材质时的覆盖度，缺省 0.6。 */
  tint?: number;
  /** clear 时为 --glass-tint；tinted 时为背景色（字变白 #fff）。 */
  color?: string;
  radius?: number | string;
  disabled?: boolean;
  /** 无 color 时的危险样式：字用站内印泥红 #b0404f。 */
  destructive?: boolean;
}

export interface GlassSwipeListItem {
  id: GlassSwipeListId;
  title: string;
  description: string;
  actions?: readonly GlassSwipeListAction[];
}

export interface GlassSwipeListRowProps {
  children: ReactNode;
  actions: readonly GlassSwipeListAction[];
  /** 点操作后先关行再发事件（原库 emit('action') 语义）。 */
  onAction: (action: GlassSwipeListAction) => void;
  /** 受控打开态；不传则内部管理。 */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 行卡片圆角，默认 22（list 模式）；wrap 模式下行面由 children 自带。 */
  radius?: number | string;
  /** 操作按钮圆角，默认 18。 */
  actionRadius?: number | string;
  /** list 模式：行卡片走玻璃底 + 内边距；wrap 模式：行面透明，由 children 自带卡片。 */
  mode?: 'list' | 'wrap';
  /** 是否渲染行内 `…` 切换钮（默认 true；wrap 落点为不侵入既有卡片布局可传 false）。 */
  showToggle?: boolean;
  openLabel?: string;
  closeLabel?: string;
  /** 切换钮 aria-label 的行名；不传则用 children 的文本兜底（仅作无障碍名）。 */
  title?: string;
  disabled?: boolean;
  /** 原库透传给行内 GlassCard 的值：CSS 降档下行卡片走 .glass-piece--soft
   *  （blur 16px + 55% 白底），显式传了 tint/blur 才覆盖这两个缺省值；
   *  live 在 CSS 下无逐帧重拍，只保留签名。 */
  tint?: number;
  blur?: number;
  live?: boolean;
}

const INTERACTIVE_SELECTOR = 'button, a, input, textarea, select, [contenteditable]';

export function GlassSwipeListRow({
  children,
  actions,
  onAction,
  open: openProp,
  onOpenChange,
  radius = 22,
  actionRadius = 18,
  mode = 'wrap',
  showToggle = true,
  openLabel = 'Show actions',
  closeLabel = 'Hide actions',
  title,
  disabled = false,
  tint,
  blur,
  live = false,
}: GlassSwipeListRowProps) {
  useEffect(() => {
    ensureGlassSwipeListStyle();
  }, []);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = openProp ?? internalOpen;
  const [activated, setActivated] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [offset, setOffset] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const suppressClickRef = useRef(false);
  const gestureRef = useRef({
    pointerId: -1,
    startX: 0,
    startY: 0,
    startOffset: 0,
    offset: 0,
    maxDx: 0,
    decided: false,
    active: false,
    reveal: 0,
  });
  const actionsIdRef = useRef(`glass-swipe-actions-${Math.random().toString(36).slice(2, 9)}`);

  const actionsCount = actions.length;
  const revealVar = `min(${actionsCount * (SWIPE_ACTION_WIDTH + SWIPE_ACTION_GAP) + 2 * SWIPE_ACTION_GAP}px, max(0px, calc(100% - ${SWIPE_ROW_MIN_VISIBLE_PX}px)))`;

  function setOpen(next: boolean) {
    if (openProp === undefined) setInternalOpen(next);
    onOpenChange?.(next);
    if (next) setActivated(true);
  }

  // openItem 指向无操作的项时清回 null（原库 watch immediate 语义的本地版）。
  useEffect(() => {
    if (open && actionsCount === 0) setOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, actionsCount]);

  // 原库 keepHorizontalGesture：pointer capture 下仍须另拦浏览器的横向 pan。
  // React 的 onTouchMove 是 passive、preventDefault 会被忽略，故用原生
  // { passive: false } 监听：横向一旦胜出（dx ≥ 8 且 dx > dy）即取消。
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return undefined;
    function onTouchMove(event: TouchEvent) {
      const g = gestureRef.current;
      if (g.pointerId === -1 || !event.cancelable || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = Math.abs(touch.clientX - g.startX);
      const dy = Math.abs(touch.clientY - g.startY);
      if (g.active || (dx >= SWIPE_AXIS_THRESHOLD_PX && dx > dy)) event.preventDefault();
    }
    surface.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => surface.removeEventListener('touchmove', onTouchMove);
  }, []);

  function measureReveal(): number {
    const width = rootRef.current?.offsetWidth ?? 0;
    return swipeListRevealPx(actionsCount, width);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || actionsCount === 0) return;
    if (!event.isPrimary) return;
    if (gestureRef.current.pointerId !== -1) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    suppressClickRef.current = false;
    const target = event.target as Element | null;
    const interactive = target?.closest?.(INTERACTIVE_SELECTOR);
    if (interactive) {
      // 会话行本身就是一个 <button>（整行点按打开会话）：从行根元素起拖
      // 是左滑手势，只有嵌在行内的更小控件（卡片里的查看 / 删除按钮等）
      // 才让路。旧版一刀切拦掉所有交互元素，整行是按钮时手势根本起不来，
      // 桌面鼠标拖拽左滑 180px 无位移、无隐藏按钮（触屏走同一路径也被拦）。
      const rowRoot = surfaceRef.current?.querySelector('.glass-swipe-surface-content > *') ?? null;
      if (interactive !== rowRoot) return;
    }
    const reveal = measureReveal();
    if (reveal <= 0) return;
    // 从当前 transform 读出现偏移（原库 begin 口径）：手指中途抓住正在
    // 回弹的行也能续拖，不能只按 open ? reveal : 0 猜。
    let startOffset = open ? reveal : 0;
    const track = trackRef.current;
    if (track) {
      const transform = getComputedStyle(track).transform;
      if (transform && transform !== 'none') {
        const m41 = new DOMMatrixReadOnly(transform).m41;
        startOffset = Math.max(0, Math.min(reveal, -m41));
      }
    }
    gestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startOffset,
      offset: startOffset,
      maxDx: 0,
      decided: false,
      active: false,
      reveal,
    };
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (g.pointerId !== event.pointerId) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (!g.decided) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_AXIS_THRESHOLD_PX) return;
      g.decided = true;
      // 纵向胜出：整个手势取消，交给页面滚动。
      if (Math.abs(dy) >= Math.abs(dx)) {
        gestureRef.current.pointerId = -1;
        return;
      }
      g.active = true;
      setActivated(true);
      setDragging(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // 指针已释放时 setPointerCapture 会抛错，忽略即可。
      }
    }
    if (!g.active) return;
    if (event.pointerType === 'mouse') event.preventDefault();
    g.maxDx = Math.max(g.maxDx, Math.abs(dx));
    const next = Math.min(g.reveal, Math.max(0, g.startOffset - dx));
    g.offset = next;
    setOffset(next);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (g.pointerId !== event.pointerId) return;
    gestureRef.current.pointerId = -1;
    if (!g.active) {
      setDragging(false);
      return;
    }
    // 拖过阈值后松手会紧跟一个 click：桌面鼠标拖拽没有触屏那种
    // pointer capture 后的天然抑制，不拦就会在左滑开操作区的同时
    // 把会话点开。只在真的拖动过时抑制，普通点按不受影响。
    if (g.maxDx > SWIPE_AXIS_THRESHOLD_PX) suppressClickRef.current = true;
    setDragging(false);
    setOffset(0);
    // 判定用手势对象里实时记的 offset，不用 state（pointermove 的 setState
    // 在 pointerup 同任务里可能还没刷新，旧代码会拿上一帧的 offset 判定）。
    setOpen(shouldOpenSwipeRow(g.offset, g.reveal, open));
  }

  function handlePointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    if (gestureRef.current.pointerId !== event.pointerId) return;
    gestureRef.current.pointerId = -1;
    setDragging(false);
    setOffset(0);
  }

  function handleClickCapture(event: React.MouseEvent<HTMLDivElement>) {
    // 拖过阈值后跟随的那个 click 在这里拦掉，别误触行里的按钮；
    // 标记在下一次 pointerdown 时清掉，不会吞掉后面的正常点按。
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function handlePointerLeave(event: ReactPointerEvent<HTMLDivElement>) {
    // 手势未进入 dragging 即丢弃（避免悬停残留）；只认同一指针。
    if (gestureRef.current.pointerId === event.pointerId && !gestureRef.current.active) {
      gestureRef.current.pointerId = -1;
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      // 原库 close()：关后焦点回切换钮（防滚动）。
      toggleRef.current?.focus({ preventScroll: true });
      setOpen(false);
    }
  }

  const trackStyle: React.CSSProperties | undefined = dragging
    ? { transform: `translateX(${-offset}px)`, transition: 'none' }
    : undefined;

  return (
    <div
      ref={rootRef}
      className="glass-swipe-row"
      data-open={open || undefined}
      style={{ '--glass-swipe-reveal': revealVar } as React.CSSProperties}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={trackRef}
        className={`glass-swipe-track${open && !dragging ? ' is-open' : ''}${dragging ? ' is-dragging' : ''}`}
        style={trackStyle}
      >
        <div
          ref={surfaceRef}
          className={`glass-swipe-surface${mode === 'list' ? ' glass-swipe-surface--card' : ''}`}
          data-glass-live={live ? 'true' : undefined}
          style={{
            ...(mode === 'list'
              ? {
                  borderRadius: typeof radius === 'number' ? `${radius}px` : radius,
                  '--glass-swipe-card-alpha': tint === undefined ? undefined : `${Math.round(Math.min(1, Math.max(0, tint)) * 100)}%`,
                  '--glass-swipe-card-blur': blur === undefined ? undefined : `${Math.max(0, blur)}px`,
                }
              : {}),
          } as React.CSSProperties}
          data-dragging={dragging ? 'true' : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={handlePointerLeave}
          onClickCapture={handleClickCapture}
        >
          <div className="glass-swipe-surface-content">{children}</div>
          {showToggle && mode === 'list' && actionsCount > 0 && (
            <button
              ref={toggleRef}
              type="button"
              className="glass-swipe-toggle"
              aria-expanded={open}
              aria-controls={actionsIdRef.current}
              aria-label={`${open ? closeLabel : openLabel}${title ? `: ${title}` : ''}`}
              onClick={() => setOpen(!open)}
            >
              {open ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h.01m6.99 0h.01m6.99 0h.01" /></svg>
              )}
            </button>
          )}
        </div>
        <div
          ref={actionsRef}
          id={actionsIdRef.current}
          className="glass-swipe-actions"
          aria-hidden={!open || undefined}
          inert={!open}
        >
          {activated && actions.map(action => {
            const material = action.material ?? (action.color ? 'tinted' : 'clear');
            const tinted = material === 'tinted';
            return (
              <button
                key={String(action.id)}
                type="button"
                className={`glass-swipe-action${action.destructive && !action.color ? ' is-destructive' : ''}`}
                style={{
                  borderRadius: typeof (action.radius ?? actionRadius) === 'number'
                    ? `${action.radius ?? actionRadius}px`
                    : String(action.radius ?? actionRadius),
                  ...(tinted && action.color
                    ? { backgroundColor: action.color, color: '#fff' }
                    : {
                        '--glass-tint': action.color ?? 'Canvas',
                        '--glass-swipe-action-tint': `${Math.round(Math.min(1, Math.max(0, action.tint ?? 0.6)) * 100)}%`,
                      } as React.CSSProperties),
                }}
                disabled={action.disabled}
                onClick={() => {
                  // 原库 select()：焦点在操作区里时先回切换钮，再关行、再发事件。
                  if (actionsRef.current?.contains(document.activeElement)) {
                    toggleRef.current?.focus({ preventScroll: true });
                  }
                  setOpen(false);
                  onAction(action);
                }}
              >
                {action.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export interface GlassSwipeListProps {
  items: readonly GlassSwipeListItem[];
  actions?: readonly GlassSwipeListAction[];
  gap?: number | string;
  radius?: number | string;
  tint?: number;
  blur?: number;
  live?: boolean;
  actionRadius?: number | string;
  openItem?: GlassSwipeListId | null;
  onOpenItemChange?: (id: GlassSwipeListId | null) => void;
  onAction: (action: GlassSwipeListAction, item: GlassSwipeListItem) => void;
  leading?: (item: GlassSwipeListItem) => ReactNode;
  trailing?: (item: GlassSwipeListItem) => ReactNode;
  openLabel?: string;
  closeLabel?: string;
}

/** 列表版：同一时间最多一行打开（openItem 单值）。 */
export default function GlassSwipeList({
  items,
  actions: listActions,
  gap = 12,
  radius = 22,
  tint,
  blur,
  live,
  actionRadius = 18,
  openItem: openItemProp,
  onOpenItemChange,
  onAction,
  leading,
  trailing,
  openLabel = 'Show actions',
  closeLabel = 'Hide actions',
}: GlassSwipeListProps) {
  useEffect(() => {
    ensureGlassSwipeListStyle();
  }, []);
  const [internalOpen, setInternalOpen] = useState<GlassSwipeListId | null>(null);
  const openItem = openItemProp ?? internalOpen;
  function setOpenItem(id: GlassSwipeListId | null) {
    if (openItemProp === undefined) setInternalOpen(id);
    onOpenItemChange?.(id);
  }
  // 原库 watch immediate：openItem 指向不存在或无操作的项时立即清回 null。
  useEffect(() => {
    if (openItem === null) return;
    const target = items.find(item => item.id === openItem);
    const targetActions = target?.actions ?? listActions ?? [];
    if (!target || targetActions.length === 0) setOpenItem(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openItem, items, listActions]);
  return (
    <ul
      className="glass-swipe-list"
      role="list"
      style={{ gap: typeof gap === 'number' ? `${gap}px` : gap }}
    >
      {items.map(item => {
        const actions = item.actions ?? listActions ?? [];
        return (
          <li key={String(item.id)}>
            <GlassSwipeListRow
              actions={actions}
              mode="list"
              radius={radius}
              tint={tint}
              blur={blur}
              live={live}
              actionRadius={actionRadius}
              title={item.title}
              open={openItem === item.id}
              onOpenChange={next => setOpenItem(next ? item.id : null)}
              onAction={action => onAction(action, item)}
              openLabel={openLabel}
              closeLabel={closeLabel}
            >
              {leading?.(item)}
              <div className="glass-swipe-copy" dir="auto">
                <strong>{item.title}</strong>
                <p>{item.description}</p>
              </div>
              {trailing?.(item)}
            </GlassSwipeListRow>
          </li>
        );
      })}
    </ul>
  );
}
