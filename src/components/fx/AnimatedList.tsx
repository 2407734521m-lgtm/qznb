import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';
import type { CSSProperties, KeyboardEventHandler, MouseEventHandler, ReactNode } from 'react';

/**
 * 列表逐条入场（AnimatedList）：Magic UI AnimatedList 思路的 framer-motion 版。
 * 容器进视口后条目依次浮现，stagger 只给前 12 条（之后同时出现，避免长列表等太久）；
 * prefers-reduced-motion 时无位移直接显示。条目按 key 挂载动画，列表追加新条目时旧条目不重播。
 *
 * 注意：默认 whileInView + once 只触发一次，之后追加的条目挂载时父级不会再触发，
 * 新条目会一直卡在 hidden（opacity: 0）——首页帖子墙哨兵自动加载就是这么变空白的
 * （2026-12-20 实测：首批可见，追加的 12→40 条全是透明空白）。会追加条目的列表
 * 请传 reveal="onMount"：容器用 animate="show"，条目挂载即按当前状态显示，
 * 首批仍有入场动画，追加的条目也不再等那次用完的触发。
 */
const MAX_STAGGER = 12;
const STAGGER_STEP = 0.045;

/** 第 index 条的入场延迟（秒）：只给前 12 条递增，之后封顶，避免长列表尾巴等太久。 */
export function animatedListDelay(index: number): number {
  return Math.min(Math.max(0, index), MAX_STAGGER - 1) * STAGGER_STEP;
}

export function AnimatedList({ children, className, style, 'aria-live': ariaLive, reveal = 'inView' }: {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  'aria-live'?: 'off' | 'assertive' | 'polite';
  /** 'inView'：容器进视口触发一次（默认，适合一次性列表）；'onMount'：挂载即显示，适合会追加条目的列表。 */
  reveal?: 'inView' | 'onMount';
}) {
  const reduce = useReducedMotion();
  if (reduce) {
    return <div className={className} style={style} aria-live={ariaLive}>{children}</div>;
  }
  if (reveal === 'onMount') {
    return (
      <motion.div
        className={className}
        style={style}
        aria-live={ariaLive}
        initial="hidden"
        animate="show"
      >
        {children}
      </motion.div>
    );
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
