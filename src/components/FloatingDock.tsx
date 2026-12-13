import { motion } from 'framer-motion';
import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import './fx/glass.css';
import './dg/dg.css';
import { DG_DOCK_LENS_PX, dockDamp, dockLensCenterX, dockMagFactor } from './dg/dockMagnify';
import type { DockOffset } from './dg/dockDrag';
import FluidGlassLayer from './fx4/FluidGlassLayer';
import { fluidHighlightState, fluidPointerPosition } from './fx4/fx4StageHelpers';

// 悬浮 Dock：版式借 Aceternity Floating Dock（GitHub aceternity/ui，
// 居中悬浮胶囊、玻璃底、弹簧按压），按用户要求去掉图标放大：
// 本站四栏图标+文字不变，选中态用滑动底片表示；手机与桌面同一套。
// 不用 liquid-glass-react：它的行内 transform 自居中会跟悬浮定位打架
// （2026-11-08 曾因此把栏目推出屏幕），这里用 left/right + margin
// auto 居中，不写 transform。
export interface FloatingDockItem {
  id: string;
  label: string;
  icon: ReactNode;
}

const TAB_CLASS = 'qz-floating-dock-tab';
// :focus-visible 写不进内联样式，随组件带一小段 <style>。
// 红点样式也放这里：旧的 .qz26-dock-unread 只挂在已死的 .qz-ios26-liquid-dock
// 选择器下，现役 Dock 里看不见；这里按现役 class 重新给一份，带弹出动画。
const TAB_CSS = `
/* 材质走共享玻璃 token（fx/glass.css，效果 16）：胶囊几何与四栏布局不变。
   Dock 按用户 2026-12-12 指令固定之前的白色：不随壁纸/系统深色/外观变色，
   文字与选中底片恒为深色配浅底。 */
.${TAB_CLASS} { color: rgba(44, 62, 80, .94); }
.${TAB_CLASS}[aria-current="page"] { color: #263b4f; }
.qz-floating-dock-pill-bg {
  background: rgba(38, 59, 79, .10);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.9), inset 0 -1px 0 rgba(38,59,79,.06);
}
.${TAB_CLASS}:focus-visible {
  outline: none;
  border-radius: 22px;
  box-shadow: inset 0 0 0 1.5px rgba(38, 59, 79, 0.55), 0 0 0 3px rgba(255, 255, 255, 0.65);
}
.qz-floating-dock .qz26-dock-icon-wrap {
  position: relative;
  display: inline-flex;
}
.qz-floating-dock .qz26-dock-unread {
  position: absolute;
  top: -1px;
  right: -3px;
  width: 6px;
  height: 6px;
  border: 1.5px solid rgba(255,255,255,.94);
  border-radius: 50%;
  background: #e56b7a;
  box-shadow: 0 0 0 2px rgba(229,107,122,.12);
  animation: qz26-dock-unread-in 320ms cubic-bezier(.2,.78,.22,1) both;
}
@keyframes qz26-dock-unread-in {
  from { transform: scale(0); }
  60% { transform: scale(1.35); }
  to { transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .qz-floating-dock .qz26-dock-unread { animation: none; }
}
@media (forced-colors: active) {
  .${TAB_CLASS}:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
`;

export default function FloatingDock({ items, activeItem, onItemChange, reducedMotion = false, offset, dragging = false }: {
  items: FloatingDockItem[];
  activeItem: string;
  onItemChange: (id: string) => void;
  reducedMotion?: boolean;
  /** 拖动偏移（App 仲裁手势后传入）；不传即默认底部中央。 */
  offset?: DockOffset;
  /** 正在拖动时不做高光/放大，结束时几何缓存失效。 */
  dragging?: boolean;
}) {
  // fx4 批次5（241 流体玻璃）：高光团位置写入 nav 的 CSS 变量供 FluidGlassLayer 读取。
  // 只写变量、不触发重渲染；rAF 节流封顶帧率。底色与文字色完全不动，
  // 高光层 pointer-events:none 且在按钮之下，结构/导航/命中区不变。
  const navRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef(0);
  const fadeTimerRef = useRef(0);
  const pendingRef = useRef<{ x: number; y: number; pointerType: string } | null>(null);
  // D1 Dinggao Dock：液态放大 + 透镜。放大只写各按钮的 --dg-mag（图标
  // span 做 transform: scale），透镜只写 --dg-lens-x（自身 transform 位移）
  // 与透明度；布局、居中、滑动底片一律不动。触屏与 reduced-motion 不放大、
  // 不显示透镜。
  const lensRef = useRef<HTMLSpanElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabCentersRef = useRef<Array<number | undefined>>([]);
  const navGeomRef = useRef<{ left: number; width: number } | null>(null);
  const lensXRef = useRef<number | null>(null);
  const lastLensMsRef = useRef(0);

  const writeHighlight = (active: boolean, clientX = 0, clientY = 0) => {
    const nav = navRef.current;
    if (!nav) return;
    const rect = nav.getBoundingClientRect();
    const position = fluidPointerPosition(clientX, clientY, rect);
    const state = fluidHighlightState(position, active, rect.width, rect.height, reducedMotion);
    nav.style.setProperty('--fx4-fx', `${state.xPx}px`);
    nav.style.setProperty('--fx4-fy', `${state.yPx}px`);
    nav.style.setProperty('--fx4-fopacity', String(state.opacity));
    nav.style.setProperty('--fx4-fscale', String(state.scale));
  };
  const updateDockMagnification = (clientX: number, pointerType: string, nowMs: number) => {
    const nav = navRef.current;
    if (!nav) return;
    const isHover = (pointerType === 'mouse' || pointerType === 'pen') && !reducedMotion;
    // Dock 几何取缓存（ResizeObserver 刷新）：Dock 是 fixed 定位，滚动
    // 不改 left/width；每帧不再读 getBoundingClientRect。
    let geom = navGeomRef.current;
    if (!geom) {
      const rect = nav.getBoundingClientRect();
      geom = { left: rect.left, width: rect.width };
      navGeomRef.current = geom;
    }
    const centers = tabCentersRef.current;
    for (let i = 0; i < tabRefs.current.length; i++) {
      const btn = tabRefs.current[i];
      if (!btn) continue;
      let centerX = centers[i];
      if (centerX === undefined) {
        const r = btn.getBoundingClientRect();
        centerX = r.left + r.width / 2;
        centers[i] = centerX;
      }
      const target = isHover ? dockMagFactor(Math.abs(clientX - centerX)) : 0;
      btn.style.setProperty('--dg-mag', target.toFixed(3));
    }
    const lens = lensRef.current;
    if (!lens) return;
    const dt = lastLensMsRef.current ? nowMs - lastLensMsRef.current : 16.7;
    lastLensMsRef.current = nowMs;
    if (isHover) {
      const targetX = dockLensCenterX(clientX - geom.left, geom.width);
      const nextX = dockDamp(lensXRef.current ?? targetX, targetX, dt);
      lensXRef.current = nextX;
      // 透镜横向走 transform（合成器层，不触发布局）；见 dg.css 注释。
      lens.style.setProperty('--dg-lens-x', `${nextX - DG_DOCK_LENS_PX / 2}px`);
      lens.style.setProperty('--dg-lens-opacity', '1');
    } else {
      lens.style.setProperty('--dg-lens-opacity', '0');
    }
  };
  const resetDockMagnification = () => {
    for (const btn of tabRefs.current) {
      if (btn) btn.style.setProperty('--dg-mag', '0');
    }
    lensXRef.current = null;
    lastLensMsRef.current = 0;
    lensRef.current?.style.setProperty('--dg-lens-opacity', '0');
  };
  const scheduleHighlight = (clientX: number, clientY: number, pointerType = 'mouse') => {
    pendingRef.current = { x: clientX, y: clientY, pointerType };
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame((nowMs) => {
      rafRef.current = 0;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (!pending) return;
      writeHighlight(true, pending.x, pending.y);
      updateDockMagnification(pending.x, pending.pointerType, nowMs);
    });
  };
  const clearFade = () => {
    if (fadeTimerRef.current) window.clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = 0;
  };
  const onDockPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    // 拖动中不做高光/放大：指针被外层捕获，几何缓存也会过期，松手后重读。
    if (dragging) return;
    clearFade();
    scheduleHighlight(e.clientX, e.clientY, e.pointerType);
  };
  const onDockPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    clearFade();
    writeHighlight(true, e.clientX, e.clientY);
  };
  const onDockPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    // 触摸松手后没有后续 move：高光停留片刻再缓缓回中心；鼠标悬停则继续跟随。
    if (e.pointerType !== 'touch') return;
    clearFade();
    fadeTimerRef.current = window.setTimeout(() => writeHighlight(false), 600);
  };
  const onDockPointerLeave = () => {
    clearFade();
    writeHighlight(false);
    resetDockMagnification();
  };

  // 拖动：开始时关掉放大与透镜；结束时 Dock 位置变了，几何缓存失效，
  // 下次指针移动时重读（ResizeObserver 只看尺寸，不看位置）。
  useEffect(() => {
    if (dragging) {
      resetDockMagnification();
    } else {
      navGeomRef.current = null;
      tabCentersRef.current = [];
    }
    // resetDockMagnification 只写样式，不依赖闭包状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);

  useEffect(() => {
    writeHighlight(false);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      clearFade();
    };
    // 挂载时把高光放到正中心；reducedMotion 变化时重写一遍强度口径。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion]);

  // 图标中心缓存：挂载、栏位变化、选中切换（字重 400→600 会改文字宽）、
  // Dock 尺寸变化时刷新；指针移动期间不再读布局。
  useEffect(() => {
    const refresh = () => {
      tabCentersRef.current = tabRefs.current.map((btn) => {
        if (!btn) return undefined;
        const r = btn.getBoundingClientRect();
        return r.left + r.width / 2;
      });
      const nav = navRef.current;
      if (nav) {
        const r = nav.getBoundingClientRect();
        navGeomRef.current = { left: r.left, width: r.width };
      }
    };
    refresh();
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(refresh);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [items, activeItem]);

  return (
    <nav
      ref={navRef}
      className="qz-floating-dock fx-glass"
      aria-label="主导航"
      onPointerMove={onDockPointerMove}
      onPointerDown={onDockPointerDown}
      onPointerUp={onDockPointerUp}
      onPointerLeave={onDockPointerLeave}
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 'calc(16px + env(safe-area-inset-bottom))',
        margin: '0 auto',
        width: 'min(360px, calc(100vw - 24px))',
        height: 56,
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        padding: '0 7px',
        borderRadius: 28,
        userSelect: 'none',
        WebkitUserSelect: 'none',
        // 拖动：只加一个 translate 偏移，left/right + margin auto 的居中不动，
        // translate 不参与布局、不改命中区（2026-11-08 的教训是别用
        // transform 自居中，这里不是自居中，只是平移）。
        transform: offset && (offset.dx !== 0 || offset.dy !== 0)
          ? `translate(${offset.dx}px, ${offset.dy}px)`
          : undefined,
        // 触摸拖动需要 pointermove 不被浏览器当作滚动抢走。
        touchAction: 'none',
      }}
    >
      <style>{TAB_CSS}</style>
      <FluidGlassLayer reducedMotion={reducedMotion} />
      {/* D1 Dinggao 液态透镜：跟随指针的圆形高光（CSS 近似 SDF 透镜，
          无 backdrop-filter、不写 transform、不参与布局与命中）。 */}
      <span ref={lensRef} className="dg-dock-lens" aria-hidden="true" />
      {items.map((item, index) => {
        const active = item.id === activeItem;
        return (
          <motion.button
            key={item.id}
            ref={(el) => { tabRefs.current[index] = el; }}
            type="button"
            className={TAB_CLASS}
            aria-current={active ? 'page' : undefined}
            aria-label={item.label}
            onClick={() => onItemChange(item.id)}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={{ duration: 0.15 }}
            style={{
              position: 'relative',
              // 241：按钮层压在流体高光层之上，高光永不盖住文字与选中底片。
              zIndex: 1,
              flex: '1 1 0',
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              padding: '6px 8px',
              border: 'none',
              background: 'none',
              fontSize: 11,
              lineHeight: 1.1,
              fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
              fontWeight: active ? 600 : 400,
              cursor: 'pointer',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            {active && (
              <motion.span
                layoutId="qz-floating-dock-pill"
                className="qz-floating-dock-pill-bg"
                aria-hidden="true"
                transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 38 }}
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: 22,
                }}
              />
            )}
            <span style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
              {/* D1：放大只动图标 span（transform: scale），文字不动。 */}
              <span className="dg-dock-icon" aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </span>
          </motion.button>
        );
      })}
    </nav>
  );
}
