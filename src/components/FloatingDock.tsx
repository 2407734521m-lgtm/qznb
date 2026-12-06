import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import './fx/glass.css';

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
/* 材质走共享玻璃 token（fx/glass.css，效果 16）：胶囊几何与四栏布局不变，
   只换表面。文字色与选中底片随玻璃深浅配对切换，对比度在两种玻璃上都达标。 */
.${TAB_CLASS} { color: rgba(44, 62, 80, .94); }
.${TAB_CLASS}[aria-current="page"] { color: #263b4f; }
.qz-floating-dock-pill-bg {
  background: rgba(38, 59, 79, .10);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.9), inset 0 -1px 0 rgba(38,59,79,.06);
}
@media (prefers-color-scheme: dark) {
  .${TAB_CLASS} { color: rgba(226, 235, 248, .78); }
  .${TAB_CLASS}[aria-current="page"] { color: #eef3fa; }
  .qz-floating-dock-pill-bg {
    background: rgba(255, 255, 255, .14);
    box-shadow: inset 0 1px 0 rgba(255,255,255,.22), inset 0 -1px 0 rgba(255,255,255,.05);
  }
  .qz-floating-dock .qz26-dock-unread { border-color: rgba(20,25,38,.94); }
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
  return (
    <nav
      className="qz-floating-dock fx-glass"
      aria-label="主导航"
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
      }}
    >
      <style>{TAB_CSS}</style>
      {items.map((item) => {
        const active = item.id === activeItem;
        return (
          <motion.button
            key={item.id}
            type="button"
            className={TAB_CLASS}
            aria-current={active ? 'page' : undefined}
            aria-label={item.label}
            onClick={() => onItemChange(item.id)}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={{ duration: 0.15 }}
            style={{
              position: 'relative',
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
              {item.icon}
              <span>{item.label}</span>
            </span>
          </motion.button>
        );
      })}
    </nav>
  );
}
