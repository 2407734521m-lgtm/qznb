import './fx4-bubble.css';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { bubbleLayout, bubbleMainLabel } from './fx4MenuHelpers';

/**
 * BubbleMenu 气泡菜单（第四轮 235，我的页快捷气泡层）：
 * 点主气泡，子功能气泡沿一条浅弧逐个弹开（缩放 + 上浮 + 淡入，弹簧收尾），
 * 再点主气泡或选中任一子气泡即收回。子气泡全部来自页面已有功能入口，
 * 点按回调复用页面既有导航；原有入口列表保留，气泡只作快捷层。
 * 只动 transform / opacity；展开一轮播完即停，无持续动画；
 * prefers-reduced-motion 只减小弧度、起始缩放幅度与错落步长，不整卡静止。
 */

export interface BubbleMenuItem {
  id: string;
  label: string;
  icon: ReactNode;
}

function BubbleDotsIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
      <circle cx="3.5" cy="3.5" r="2.1" />
      <circle cx="10.5" cy="3.5" r="2.1" />
      <circle cx="3.5" cy="10.5" r="2.1" />
      <circle cx="10.5" cy="10.5" r="2.1" />
    </svg>
  );
}

export default function BubbleMenu({ open, onToggle, items, onSelect, panelId }: {
  open: boolean;
  onToggle: () => void;
  items: readonly BubbleMenuItem[];
  onSelect: (item: BubbleMenuItem) => void;
  panelId: string;
}) {
  const reduce = useReducedMotion() ?? false;

  return (
    <div className="fx4-bubble">
      <motion.button
        type="button"
        className="fx4-bubble-main"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={bubbleMainLabel(open)}
        onClick={onToggle}
        whileTap={{ scale: reduce ? 0.97 : 0.93 }}
        transition={{ type: 'spring', stiffness: 420, damping: 24 }}
      >
        <motion.span
          className="fx4-bubble-main-ball"
          aria-hidden="true"
          animate={{ rotate: open ? 45 : 0, scale: open ? 1.08 : 1 }}
          transition={{ type: 'spring', stiffness: 320, damping: 20 }}
        >
          <BubbleDotsIcon />
        </motion.span>
        快捷气泡
      </motion.button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            id={panelId}
            className="fx4-bubble-row"
            aria-label="快捷气泡入口"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            onKeyDown={event => {
              if (event.key === 'Escape') onToggle();
            }}
          >
            {items.map((item, index) => {
              const layout = bubbleLayout(index, items.length, reduce);
              return (
                <motion.li
                  key={item.id}
                  initial={{ opacity: 0, scale: layout.fromScale, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: layout.y }}
                  exit={{
                    opacity: 0,
                    scale: layout.fromScale,
                    y: 8,
                    transition: { duration: 0.13, delay: 0 },
                  }}
                  transition={{
                    type: 'spring',
                    stiffness: reduce ? 380 : 320,
                    damping: reduce ? 28 : 21,
                    delay: layout.delayMs / 1000,
                  }}
                >
                  <button
                    type="button"
                    className="fx4-bubble-item"
                    aria-label={item.label}
                    onClick={() => onSelect(item)}
                  >
                    <span className="fx4-bubble-ball" aria-hidden="true">{item.icon}</span>
                    <span className="fx4-bubble-label">{item.label}</span>
                  </button>
                </motion.li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
