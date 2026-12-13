import { useEffect, useRef, useState, type ReactNode } from 'react';
import './glass.css';

/**
 * 样式说明：`.glass-menu-*` 在 glass.css 里不存在（glass.css 只到第一批
 * + Carousel 段），且任务要求不动 glass.css，所以本文件把触发器/面板/
 * 菜单项/子面板的 CSS 就地写在文件内、挂载时一次性注入
 * `<style id="glass-menu-inline-style">`（原库 SlideToConfirm 也有
 * onMounted(installGlassStyles) 的同款做法）。数值逐字抄原库
 * GlassMenu.vue / GlassMenuItem.vue（见规格 §2.2/§2.4），另按规格 §6
 * 面板走实色白底（GlassSearch __list 同款：#fff + 1px #e5e8ea +
 * 0 16px 42px rgba(28,39,55,.16)），不挂 backdrop-filter；暗色走
 * prefers-color-scheme media query（跟第一批，不跟原库 .dark class）。
 */
const GLASS_MENU_STYLE_ID = 'glass-menu-inline-style';
const GLASS_MENU_CSS = `
.glass-menu { position: relative; display: inline-flex; }
.glass-menu-trigger { display: inline-flex; flex-shrink: 0; cursor: pointer; align-items: center; justify-content: center; gap: 8px; border-radius: 999px; border: 1px solid rgb(0 0 0 / .1); background: rgb(255 255 255 / .6); padding: 0 20px; white-space: nowrap; color: #171717; outline: none; user-select: none; }
.glass-menu-trigger:focus-visible { outline: 2px solid #3291ff; outline-offset: 2px; }
.glass-menu-trigger:disabled { cursor: not-allowed; opacity: .4; }
.glass-menu-trigger-chevron { width: 16px; height: 16px; flex-shrink: 0; }
.glass-menu[data-glass-menu-mode="dropdown"] .glass-menu-trigger { height: 40px; font-size: 14px; font-weight: 600; }
.glass-menu[data-glass-menu-mode="grow"] .glass-menu-trigger { height: 48px; font-size: 15px; font-weight: 500; }
.glass-menu-panel { position: fixed; z-index: 80; min-width: 176px; border-radius: 24px; padding: 6px; font-size: 15px; color: #171717; outline: none; background: #fff; border: 1px solid #e5e8ea; box-shadow: 0 16px 42px rgb(28 39 55 / .16); animation: glass-menu-panel-in 150ms cubic-bezier(0.23, 1, 0.32, 1) both; }
.glass-menu-panel.is-instant, .glass-menu-panel.is-instant .glass-menu-item-wrap { animation: none; }
.glass-menu-panel--inline { position: relative; top: auto; left: auto; animation: none; }
@keyframes glass-menu-panel-in { from { opacity: 0; scale: .97; } to { opacity: 1; scale: 1; } }
.glass-menu-list { display: flex; flex-direction: column; }
.glass-menu-item-wrap { position: relative; animation: glass-menu-item-in 220ms both; animation-delay: calc(var(--glass-i, 0) * 0.06s); }
@keyframes glass-menu-item-in { from { opacity: 0; translate: 0 6px; } to { opacity: 1; translate: 0 0; } }
.glass-menu-item { position: relative; display: flex; width: 100%; height: 40px; cursor: pointer; align-items: center; gap: 10px; border: 0; border-radius: 16px; padding: 0 14px; font: inherit; font-weight: 500; white-space: nowrap; outline: none; user-select: none; background: transparent; color: inherit; text-align: left; }
.glass-menu-item svg { width: 16px; height: 16px; flex-shrink: 0; }
.glass-menu-item.is-highlighted, .glass-menu-item[data-highlighted] { background: rgb(0 0 0 / .06); }
.glass-menu-item[data-disabled], .glass-menu-item:disabled { --glass-base: .4; opacity: .4; cursor: not-allowed; }
.glass-menu-item.is-destructive, .glass-menu-item[data-destructive] { color: #dc2626; }
.glass-menu-item-chevron { margin-left: auto; opacity: .5; }
.glass-menu-item-wrap:has(.glass-menu-subpanel) > .glass-menu-item { background: rgb(0 0 0 / .06); }
.glass-menu-subpanel { position: absolute; left: calc(100% + 14px); top: -6px; z-index: 81; min-width: 176px; border-radius: 24px; padding: 6px; font-size: 15px; color: #171717; background: #fff; border: 1px solid #e5e8ea; box-shadow: 0 16px 42px rgb(28 39 55 / .16); animation: glass-menu-panel-in 150ms cubic-bezier(0.23, 1, 0.32, 1) both; }
@media (prefers-color-scheme: dark) {
  .glass-menu-trigger { border-color: rgb(255 255 255 / .15); background: rgb(255 255 255 / .1); color: #fff; }
  .glass-menu-panel, .glass-menu-subpanel { background: rgb(23 23 23 / .98); border-color: rgb(255 255 255 / .14); color: #fff; }
  .glass-menu-item.is-highlighted, .glass-menu-item[data-highlighted] { background: rgb(255 255 255 / .1); }
  .glass-menu-item.is-destructive, .glass-menu-item[data-destructive] { color: #f87171; }
}
@media (prefers-reduced-motion: reduce) {
  .glass-menu-panel, .glass-menu-subpanel, .glass-menu-item-wrap { animation: none; }
}
`;

function ensureGlassMenuStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(GLASS_MENU_STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = GLASS_MENU_STYLE_ID;
  el.textContent = GLASS_MENU_CSS;
  document.head.appendChild(el);
}

/**
 * GlassMenu（原库 GlassMenu.vue + upstream/menu-types.ts 的内部实现，
 * GlassDropdownMenu 的底层；不直接导出给调用方）。
 *
 * 原库用 @ui-sdk/vue/menu 做定位/焦点/键盘导航/子菜单管理，React 侧
 * 没有这些包，用站内自有原语重写：fixed 定位（视口内夹取翻转）、
 * roving 焦点（ArrowUp/Down/Home/End/Enter/Esc）、点击外部关闭、
 * 子菜单 hover/Enter 展开。`side/align/sideOffset` 默认值照原库
 * （dropdown：side bottom / align center / sideOffset：有 over 时 0，
 * 否则 12；子菜单 side-offset 14 / align-offset -6）。
 *
 * CSS 近似降档：真 WebGL gooey/morph 开场不做；面板走实色白底 +
 * 1px 边 + 阴影（GlassSearch __list 同款，不嵌套 backdrop-filter），
 * 入场 scale 0.97→1 / opacity 0→1 / 150ms cubic-bezier(0.23,1,0.32,1)，
 * 逐项 6px 上浮（itemsGap 0.06s stagger）；`over='center'/'edge'`
 * 只保留定位语义（translateY 修正），morph 的“触发器变表面”不做。
 * 危险项 text-red-600（暗色 text-red-400，以原库为准）；危险项与普通项
 * 之间调用方须用分隔（见 GlassDropdownMenu 的 separator 注释）。
 * 默认值（原库 GlassMenu.vue）：mode 'grow'、side 'bottom'、align
 * grow 'start' / dropdown 'center'、sideOffset grow 8、dropdown 有 over
 * 时 0、否则 12；子菜单 side-offset 14 / align-offset -6。
 */

export interface GlassMenuEntry {
  value: string;
  label: string;
  disabled?: boolean;
  destructive?: boolean;
  items?: GlassMenuEntry[];
}

export type GlassMenuSide = 'top' | 'right' | 'bottom' | 'left';
export type GlassMenuAlign = 'start' | 'center' | 'end';

export interface GlassMenuProps {
  /** 触发器内容；不传则退化为无触发器的纯菜单内容。 */
  trigger?: ReactNode;
  items?: GlassMenuEntry[];
  children?: ReactNode;
  mode?: 'grow' | 'dropdown';
  side?: GlassMenuSide;
  align?: GlassMenuAlign;
  sideOffset?: number;
  /** 有 over → morph 开场（本批只留定位语义）；无 over → stretch 开场。 */
  over?: 'center' | 'edge';
  from?: 'top' | 'bottom';
  onSelect: (value: string) => void;
  /** 触发器无障碍名。 */
  triggerLabel?: string;
}

interface PanelPosition {
  top: number;
  left: number;
  side: GlassMenuSide;
  /** 触发器实高：over='center'/'edge' 的 translateY 按它算，不猜 40px。 */
  anchorHeight: number;
}

export function GlassMenu({
  trigger,
  items,
  children,
  mode = 'grow',
  side,
  align,
  sideOffset,
  over,
  from = 'top',
  onSelect,
  triggerLabel,
}: GlassMenuProps) {
  useEffect(() => {
    ensureGlassMenuStyle();
  }, []);
  const [open, setOpen] = useState(false);
  const [byKey, setByKey] = useState(false);
  const [position, setPosition] = useState<PanelPosition | null>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [submenuOpen, setSubmenuOpen] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // 原库 GlassMenu.vue：mode 默认 'grow'、side 默认 'bottom'；over='center'
  // 时 side 强制 'bottom'（面板中心盖触发器中心）；sideOffset：grow 8、
  // dropdown 有 over 时 0、否则 12。
  const effectiveSide: GlassMenuSide = over === 'center' ? 'bottom' : (side ?? 'bottom');
  const effectiveAlign: GlassMenuAlign = align ?? (mode === 'dropdown' ? 'center' : 'start');
  const effectiveOffset = sideOffset ?? (mode === 'grow' ? 8 : over ? 0 : 12);
  // OVER_CENTER / OVER_EDGE 只在 sideOffset 未显式传时才挂（原库条件）。
  const overClass = over && sideOffset === undefined ? over : undefined;

  const flatItems = items ?? [];
  const hasSubmenu = (entry: GlassMenuEntry) => (entry.items?.length ?? 0) > 0;

  function measure(triggerEl: HTMLButtonElement): PanelPosition {
    const rect = triggerEl.getBoundingClientRect();
    const panelWidth = 176;
    const panelHeight = Math.min((flatItems.length || 1) * 40 + 12, window.innerHeight * 0.7);
    const anchorHeight = rect.height;
    let top = effectiveSide === 'bottom' ? rect.bottom + effectiveOffset : rect.top - panelHeight - effectiveOffset;
    // 视口下沿不够就翻到上面（原库 position-try-fallbacks 的最小实现）。
    if (effectiveSide === 'bottom' && top + panelHeight > window.innerHeight - 8) {
      top = rect.top - panelHeight - effectiveOffset;
      return { top: Math.max(8, top), left: alignLeft(rect, panelWidth), side: 'top', anchorHeight };
    }
    if (effectiveSide === 'top' && top < 8) {
      top = rect.bottom + effectiveOffset;
      return { top, left: alignLeft(rect, panelWidth), side: 'bottom', anchorHeight };
    }
    return { top: Math.max(8, top), left: alignLeft(rect, panelWidth), side: effectiveSide, anchorHeight };
  }

  function alignLeft(rect: DOMRect, panelWidth: number): number {
    if (effectiveAlign === 'center') return Math.min(Math.max(8, rect.left + rect.width / 2 - panelWidth / 2), window.innerWidth - panelWidth - 8);
    if (effectiveAlign === 'end') return Math.min(Math.max(8, rect.right - panelWidth), window.innerWidth - panelWidth - 8);
    return Math.min(Math.max(8, rect.left), window.innerWidth - panelWidth - 8);
  }

  function openMenu(fromKeyboard: boolean) {
    const el = triggerRef.current;
    if (!el) return;
    setByKey(fromKeyboard);
    setPosition(measure(el));
    setHighlighted(0);
    setSubmenuOpen(null);
    setOpen(true);
  }

  function closeMenu() {
    setOpen(false);
    setSubmenuOpen(null);
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      closeMenu();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeMenu();
        triggerRef.current?.focus();
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open ]);

  useEffect(() => {
    if (!open) return;
    // 原库 @ui-sdk 菜单是 roving 焦点：无论指针还是键盘打开，焦点都进
    // 第一项，之后 ArrowUp/Down/Home/End 在项上走；旧代码键盘打开时焦点
    // 停在触发器上，再按 ArrowDown 只会重复 openMenu、永远走不到下一项。
    itemRefs.current[highlighted]?.focus();
  }, [open, highlighted]);

  // 键盘开合走瞬间出现/消失，无动效（原库 byKey 口径：键盘一天按多次，动效只会显慢）。
  // over 的 translateY 用实测的触发器高度（--glass-anchor-height 由 measure 写），
  // 不再猜 40px：自定义触发器高于 h-10 时旧写法会把面板顶偏半个触发器。
  const panelStyle: React.CSSProperties = (position
    ? {
        top: position.top,
        left: position.left,
        '--glass-anchor-height': `${position.anchorHeight}px`,
        ...(overClass === 'center' && position.side === 'bottom'
          ? { transform: 'translateY(calc(var(--glass-anchor-height) * -0.5))' }
          : overClass === 'center' && position.side === 'top'
            ? { transform: 'translateY(calc(var(--glass-anchor-height) * 0.5))' }
            : overClass === 'edge' && position.side === 'bottom'
              ? { transform: 'translateY(calc(var(--glass-anchor-height) * -1))' }
              : overClass === 'edge' && position.side === 'top'
                ? { transform: 'translateY(var(--glass-anchor-height))' }
                : {}),
      }
    : {}) as React.CSSProperties;

  function handleTriggerKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openMenu(true);
    }
  }

  /** roving 焦点：跳过 disabled 项（原库 @ui-sdk 菜单口径）；全禁时不动。 */
  function stepHighlight(delta: number) {
    const n = flatItems.length;
    if (n === 0) return;
    let next = highlighted;
    for (let i = 0; i < n; i += 1) {
      next = (next + delta + n) % n;
      if (!flatItems[next].disabled) {
        setHighlighted(next);
        return;
      }
    }
  }

  function edgeHighlight(toStart: boolean) {
    const n = flatItems.length;
    if (n === 0) return;
    const ordered = toStart ? flatItems : [...flatItems].reverse();
    const found = ordered.findIndex(entry => !entry.disabled);
    if (found === -1) return;
    setHighlighted(toStart ? found : n - 1 - found);
  }

  function handleItemKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, entry: GlassMenuEntry) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      stepHighlight(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      stepHighlight(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      edgeHighlight(true);
    } else if (event.key === 'End') {
      event.preventDefault();
      edgeHighlight(false);
    } else if (event.key === 'ArrowRight' && hasSubmenu(entry)) {
      event.preventDefault();
      setSubmenuOpen(entry.value);
    } else if (event.key === 'ArrowLeft' && submenuOpen) {
      event.preventDefault();
      setSubmenuOpen(null);
    }
  }

  /** 子菜单项键盘：上下在子菜单内走、左键收起子菜单（原库 MenuSub 口径的最小实现）。 */
  function handleSubItemKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const list = event.currentTarget.closest('.glass-menu-list');
    const buttons = list ? Array.from(list.querySelectorAll('button:not(:disabled)')) : [];
    const index = buttons.indexOf(event.currentTarget);
    if (event.key === 'ArrowDown' && buttons.length > 0) {
      event.preventDefault();
      (buttons[(index + 1) % buttons.length] as HTMLButtonElement).focus();
    } else if (event.key === 'ArrowUp' && buttons.length > 0) {
      event.preventDefault();
      (buttons[(index - 1 + buttons.length) % buttons.length] as HTMLButtonElement).focus();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setSubmenuOpen(null);
    }
  }

  function choose(entry: GlassMenuEntry) {
    if (entry.disabled) return;
    if (hasSubmenu(entry)) {
      setSubmenuOpen(submenuOpen === entry.value ? null : entry.value);
      return;
    }
    closeMenu();
    onSelect(entry.value);
  }

  if (!trigger && !items && !children) return null;

  // 无触发器：退化为纯菜单内容（原库 label === undefined 且无 anchor/trigger 分支）。
  if (!trigger) {
    return (
      <div className="glass-menu-panel glass-menu-panel--inline" role="menu" data-glass-popup="" data-glass-skip="" data-glass-from={from}>
        <div className="glass-menu-list" data-glass-list="">
          {children ?? flatItems.map(entry => (
            <button key={entry.value} type="button" role="menuitem" className={`glass-menu-item${entry.destructive ? ' is-destructive' : ''}`}
              disabled={entry.disabled} onClick={() => choose(entry)}>
              {entry.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="glass-menu" data-glass-menu-mode={mode}>
      <button
        ref={triggerRef}
        type="button"
        className="glass-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
        onClick={() => (open ? closeMenu() : openMenu(false))}
        onKeyDown={handleTriggerKeyDown}
      >
        {trigger}
        <svg className="glass-menu-trigger-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div
          ref={panelRef}
          className={`glass-menu-panel${byKey ? ' is-instant' : ''}${overClass === 'center' ? ' is-over-center' : ''}${overClass === 'edge' ? ' is-over-edge' : ''}`}
          role="menu"
          data-glass-popup=""
          data-glass-skip=""
          data-glass-from={from}
          data-side={position?.side ?? effectiveSide}
          style={panelStyle}
        >
          <div className="glass-menu-list" data-glass-list="">
            {children ?? flatItems.map((entry, index) => (
              <div key={entry.value} className="glass-menu-item-wrap" style={{ '--glass-i': index } as React.CSSProperties}>
                <button
                  ref={el => { itemRefs.current[index] = el; }}
                  type="button"
                  role="menuitem"
                  aria-haspopup={hasSubmenu(entry) ? 'menu' : undefined}
                  aria-expanded={hasSubmenu(entry) ? submenuOpen === entry.value : undefined}
                  aria-disabled={entry.disabled || undefined}
                  data-highlighted={highlighted === index || undefined}
                  data-disabled={entry.disabled || undefined}
                  data-destructive={entry.destructive || undefined}
                  className={`glass-menu-item${entry.destructive ? ' is-destructive' : ''}${highlighted === index ? ' is-highlighted' : ''}`}
                  disabled={entry.disabled}
                  onClick={() => choose(entry)}
                  onKeyDown={event => handleItemKeyDown(event, entry)}
                  onMouseEnter={() => {
                    setHighlighted(index);
                    if (hasSubmenu(entry)) setSubmenuOpen(entry.value);
                  }}
                >
                  <span className="glass-menu-item-label">{entry.label}</span>
                  {hasSubmenu(entry) && (
                    <svg className="glass-menu-item-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                  )}
                </button>
                {hasSubmenu(entry) && submenuOpen === entry.value && (
                  <div className="glass-menu-subpanel" role="menu" data-glass-popup="" data-glass-skip="">
                    <div className="glass-menu-list" data-glass-list="">
                      {entry.items!.map(sub => (
                        <button
                          key={sub.value}
                          type="button"
                          role="menuitem"
                          data-destructive={sub.destructive || undefined}
                          className={`glass-menu-item${sub.destructive ? ' is-destructive' : ''}`}
                          disabled={sub.disabled}
                          onClick={() => choose(sub)}
                          onKeyDown={handleSubItemKeyDown}
                        >
                          {sub.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
