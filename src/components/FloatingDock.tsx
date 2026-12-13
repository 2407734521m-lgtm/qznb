import { motion } from 'framer-motion';
import { useEffect, useRef } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import './fx/glass.css';
import './dg/dg.css';
import { TabBar } from 'glisse';
import 'glisse/styles.css';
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

export default function FloatingDock({ items, activeItem, onItemChange, reducedMotion = false }: {
  items: FloatingDockItem[];
  activeItem: string;
  onItemChange: (id: string) => void;
  reducedMotion?: boolean;
}) {
  // fx4 批次5（241 流体玻璃）：高光团位置写入 nav 的 CSS 变量供 FluidGlassLayer 读取。
  // 只写变量、不触发重渲染；rAF 节流封顶帧率。底色与文字色完全不动，
  // 高光层 pointer-events:none 且在按钮之下，结构/导航/命中区不变。
  const navRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef(0);
  const fadeTimerRef = useRef(0);
  const pendingRef = useRef<{ x: number; y: number; pointerType: string } | null>(null);
  // glisse TabBar 可拖透镜：非 reduced-motion 时由它渲染四栏
  // （按住透镜升起、拖动跟随、松手落最近栏切页）；
  // reduced-motion 下透镜弹簧与放大都关掉，点按切页不变。
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);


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
  const scheduleHighlight = (clientX: number, clientY: number, pointerType = 'mouse') => {
    pendingRef.current = { x: clientX, y: clientY, pointerType };
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (!pending) return;
      writeHighlight(true, pending.x, pending.y);
    });
  };
  const clearFade = () => {
    if (fadeTimerRef.current) window.clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = 0;
  };
  // 241 流体高光只跟随指针写 CSS 变量，不经过 React state；透镜选页
  // 由 glisse TabBar 自己处理，这里的指针事件不再驱动放大。
  // 不调 setPointerCapture：松手的 click 必须正常落到栏目按钮上
  // （PR #1065 教训：抢捕获会把点按重定向走）。
  const onDockPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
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
  const onDockPointerCancel = () => {
    clearFade();
    writeHighlight(false);
  };
  const onDockPointerLeave = () => {
    clearFade();
    writeHighlight(false);
  };

  useEffect(() => {
    writeHighlight(false);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      clearFade();
    };
    // 挂载时把高光放到正中心；reducedMotion 变化时重写一遍强度口径。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion]);

  // 单栏按钮（reduced-motion / 非透镜态用）：普通 motion.button，点按切页。
  const renderTabButton = (item: FloatingDockItem, index: number) => {
    const active = item.id === activeItem;
    const buttonStyle: CSSProperties = {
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
    };
    const content = (
      <>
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
        <span
          style={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
          }}
        >
          <span aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span>
        </span>
      </>
    );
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
        style={buttonStyle}
      >
        {content}
      </motion.button>
    );
  };

  // glisse TabBar 可拖透镜只在非 reduced-motion 时渲染；
  // reduced-motion 仍走普通按钮（静态点按）。
  const useGlisseLens = !reducedMotion;

  return (
    <nav
      ref={navRef}
      className="qz-floating-dock fx-glass"
      aria-label="主导航"
      onPointerMove={onDockPointerMove}
      onPointerDown={onDockPointerDown}
      onPointerUp={onDockPointerUp}
      onPointerCancel={onDockPointerCancel}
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
        justifyContent: useGlisseLens ? 'center' : undefined,
        padding: '0 7px',
        borderRadius: 28,
        userSelect: 'none',
        WebkitUserSelect: 'none',
        // 横向拖动归透镜，纵向仍交给浏览器滚页面（不写 pan-x，不拦横划）。
        touchAction: 'pan-y',
      }}
    >
      <style>{TAB_CSS}</style>
      <FluidGlassLayer reducedMotion={reducedMotion} />
      {useGlisseLens ? (
        <TabBar
          data-theme="light"
          items={items.map((item) => ({ value: item.id, label: item.label, icon: item.icon }))}
          value={activeItem || null}
          onValueChange={(value) => onItemChange(value)}
          style={{
            // 强制浅色：data-theme="light" 让 glisse 用浅色变量；下面再把
            // 选中底片与选中字色对回本站 Dock 的深色配浅底（本站 Dock 固定
            // 白色，不随系统深色变）。
            // 尺寸贴合现有 360×56 Dock 壳：4 栏 × 80px + 两侧 4px 内边距。
            // --lg-blur: 0：透镜层自己的 backdrop blur 关掉，Dock 本身已是
            // .fx-glass（带 blur），再套一层即嵌套 backdrop-blur（禁）；
            // 磨砂由本站玻璃层提供，透镜折射仍走 glisse 自己的折射层。
            '--lg-tab-width': '80px',
            '--lg-tab-height': '48px',
            '--lg-tab-inset': '4px',
            '--lg-blur': '0px',
            '--lg-field-glass': 'transparent',
            '--lg-tab-selection': 'rgba(38,59,79,.10)',
            '--lg-fill': '#263b4f',
            width: '100%',
            justifyContent: 'center',
          } as CSSProperties}
        />
      ) : (
        items.map((item, index) => renderTabButton(item, index))
      )}
    </nav>
  );
}
