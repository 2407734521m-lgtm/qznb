import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';
import type { CSSProperties, KeyboardEventHandler, MouseEventHandler, ReactNode } from 'react';

/**
 * 列表逐条入场（AnimatedList）：Magic UI AnimatedList 思路的 framer-motion 版。
 * 容器进视口后条目依次浮现，stagger 只给前 12 条（之后同时出现，避免长列表等太久）；
 * prefers-reduced-motion 时无位移直接显示。条目按 key 挂载动画，列表追加新条目时旧条目不重播。
 */
const MAX_STAGGER = 12;
const STAGGER_STEP = 0.045;

/** 第 index 条的入场延迟（秒）：只给前 12 条递增，之后封顶，避免长列表尾巴等太久。 */
export function animatedListDelay(index: number): number {
  return Math.min(Math.max(0, index), MAX_STAGGER - 1) * STAGGER_STEP;
}

export function AnimatedList({ children, className, style, 'aria-live': ariaLive }: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  'aria-live'?: 'off' | 'assertive' | 'polite';
}) {
  const reduce = useReducedMotion();
  if (reduce) {
    return <div className={className} style={style} aria-live={ariaLive}>{children}</div>;
  }
  return (
    <motion.div
      className={className}
      style={style}
      aria-live={ariaLive}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.08 }}
    >
      {children}
    </motion.div>
  );
}

export function AnimatedListItem({ children, index = 0, as = 'div', className, style, role, tabIndex, 'aria-label': ariaLabel, onClick, onKeyDown }: {
  children: ReactNode;
  /** 条目序号，用于 stagger 延迟（上限前 12 条） */
  index?: number;
  as?: 'div' | 'article';
  className?: string;
  style?: CSSProperties;
  role?: string;
  tabIndex?: number;
  'aria-label'?: string;
  onClick?: MouseEventHandler<HTMLElement>;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
}) {
  const reduce = useReducedMotion();
  const delay = animatedListDelay(index);
  const shared = { className, style, role, tabIndex, 'aria-label': ariaLabel, onClick, onKeyDown };
  if (reduce) {
    const Plain = as;
    return <Plain {...shared}>{children}</Plain>;
  }
  const Comp = as === 'article' ? motion.article : motion.div;
  return (
    <Comp
      {...shared}
      className={['fx-animated-item', className].filter(Boolean).join(' ')}
      variants={{
        hidden: { opacity: 0, y: 10 },
        show: { opacity: 1, y: 0, transition: { duration: 0.34, delay, ease: EASE } },
      }}
    >
      {children}
    </Comp>
  );
}
