import './fx3-dialog.css';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { SPRING_SNAPPY } from '../../lib/motion';

/**
 * 气泡卡（Popover，动效图鉴 167）：点按触发的小浮层预览。
 * 定位：优先出现在触发点下方，下方空间不够自动翻到上方，左右贴边钳制；
 * 点浮层外部或按 Esc 关闭；入场弹簧缩放淡入，缩放原点对准触发点。
 * 浮层走 portal 挂到 body + fixed 定位，不被宿主的 overflow 裁剪；
 * 打开期间用 rAF 跟踪触发点位置（宿主在滚动/跑马灯里移动时浮层跟随），
 * 触发点完全离开视口时自动关闭。
 */

export interface PopoverAnchorRect { top: number; left: number; width: number; height: number }
export interface PopoverSize { width: number; height: number }
export interface PopoverViewport { width: number; height: number }
export interface PopoverPlacementResult {
  side: 'top' | 'bottom';
  top: number;
  left: number;
  /** 缩放原点/箭头在浮层内的横向位置（px），已钳制在浮层内 */
  originX: number;
}

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * 上下翻转判定（纯函数）：下方放得下就放下方；放不下且上方更宽敞则翻到上方；
 * 两边都放不下时选更宽敞的一边，最终位置钳制在视口边距内。
 */
export function popoverPlacement(
  anchor: PopoverAnchorRect,
  size: PopoverSize,
  viewport: PopoverViewport,
  gap = 8,
  margin = 10,
): PopoverPlacementResult {
  const vw = Math.max(0, finite(viewport.width, 0));
  const vh = Math.max(0, finite(viewport.height, 0));
  const w = Math.max(0, finite(size.width, 0));
  const h = Math.max(0, finite(size.height, 0));
  const aTop = finite(anchor.top, 0);
  const aLeft = finite(anchor.left, 0);
  const aWidth = Math.max(0, finite(anchor.width, 0));
  const aHeight = Math.max(0, finite(anchor.height, 0));
  const g = Math.max(0, finite(gap, 8));
  const m = Math.max(0, finite(margin, 10));

  const spaceBelow = vh - (aTop + aHeight) - g - m;
  const spaceAbove = aTop - g - m;
  const side: 'top' | 'bottom' = spaceBelow >= h || spaceBelow >= spaceAbove ? 'bottom' : 'top';

  const rawTop = side === 'bottom' ? aTop + aHeight + g : aTop - h - g;
  const top = clamp(rawTop, m, vh - h - m);

  const anchorCenterX = aLeft + aWidth / 2;
  const left = clamp(anchorCenterX - w / 2, m, vw - w - m);
  const originX = clamp(anchorCenterX - left, 18, w - 18);

  return { side, top, left, originX };
}

export interface PopoverProps {
  /** 触发按钮内容（头像+名字等） */
  trigger: ReactNode;
  triggerClassName?: string;
  /** 触发按钮无障碍标签，如「查看某某的资料预览」 */
  triggerLabel: string;
  /** 浮层内容 */
  children: ReactNode;
  /** 浮层无障碍标签 */
  label?: string;
  /** 浮层宽度（px），默认 264，窄屏自动收窄 */
  width?: number;
}

export default function Popover({
  trigger,
  triggerClassName,
  triggerLabel,
  children,
  label,
  width = 264,
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<PopoverPlacementResult | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const popId = useId();
  const reduceMotion = Boolean(useReducedMotion());

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  // 打开期间逐帧跟踪触发点：滚动、宿主动画移动时浮层跟随；触发点离屏则关闭。
  useLayoutEffect(() => {
    if (!open) return;
    let raf = 0;
    const track = () => {
      const anchorEl = triggerRef.current;
      const popEl = popRef.current;
      if (anchorEl && popEl) {
        const rect = anchorEl.getBoundingClientRect();
        if (rect.right < 0 || rect.left > window.innerWidth || rect.bottom < 0 || rect.top > window.innerHeight) {
          setOpen(false);
          return;
        }
        const next = popoverPlacement(
          { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
          { width: popEl.offsetWidth, height: popEl.offsetHeight },
          { width: window.innerWidth, height: window.innerHeight },
        );
        setPlacement(prev => (
          prev && prev.side === next.side
            && Math.abs(prev.top - next.top) < 0.5
            && Math.abs(prev.left - next.left) < 0.5
            && Math.abs(prev.originX - next.originX) < 0.5
            ? prev
            : next
        ));
      }
      raf = window.requestAnimationFrame(track);
    };
    track();
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // 点外部关闭 + Esc 关闭（Esc 后焦点回触发按钮）。
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (popRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close(true);
    }
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  // 打开后把焦点移进浮层（只移一次），方便键盘/读屏用户读内容。
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!open) { focusedRef.current = false; return; }
    if (placement && !focusedRef.current) {
      focusedRef.current = true;
      popRef.current?.focus({ preventScroll: true });
    }
  }, [open, placement]);

  const side = placement?.side ?? 'bottom';
  const enterScale = reduceMotion ? 0.98 : 0.9;
  const enterY = reduceMotion ? 2 : 6;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={['fx3-pop-trigger', triggerClassName].filter(Boolean).join(' ')}
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popId}
        onClick={() => setOpen(v => !v)}
      >
        {trigger}
      </button>
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={popRef}
              key="fx3-popover"
              id={popId}
              role="dialog"
              aria-label={label ?? triggerLabel}
              tabIndex={-1}
              className={`fx3-popover fx3-popover-${side}`}
              style={{
                top: placement?.top ?? 0,
                left: placement?.left ?? 0,
                width,
                visibility: placement ? 'visible' : 'hidden',
                transformOrigin: `${placement?.originX ?? width / 2}px ${side === 'bottom' ? '0%' : '100%'}`,
                ['--fx3-pop-arrow-x' as string]: `${placement?.originX ?? width / 2}px`,
              }}
              initial={{ opacity: 0, scale: enterScale, y: side === 'bottom' ? -enterY : enterY }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: reduceMotion ? 0.99 : 0.94, y: side === 'bottom' ? -3 : 3 }}
              transition={SPRING_SNAPPY}
            >
              {children}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
