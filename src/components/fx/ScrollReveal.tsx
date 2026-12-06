import './fx.css';
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { CSSProperties, ReactNode } from 'react';

/**
 * 滚动渐显（ScrollReveal）：IntersectionObserver 包裹，元素进视口后淡入上浮一次，随后 disconnect。
 * 只动 opacity/transform；delay 做同屏 stagger；prefers-reduced-motion 或无 IO 时直接显示。
 * 挂载时若元素已在视口上方（滚动恢复场景），立即显示，不留隐形内容。
 */
export default function ScrollReveal({ children, delay = 0, y = 14, className, style }: {
  children: ReactNode;
  /** 入场延迟秒，默认 0 */
  delay?: number;
  /** 上浮距离 px，默认 14 */
  y?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (reduce) {
      setShown(true);
      return undefined;
    }
    const element = ref.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return undefined;
    }
    // 已滚过的位置（滚动恢复时挂载在视口上方）：直接显示，避免回滚时才冒出来。
    if (element.getBoundingClientRect().bottom < 0) {
      setShown(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setShown(true);
        observer.disconnect();
      }
    }, { threshold: 0.15, rootMargin: '0px 0px -6% 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [reduce]);

  return (
    <div
      ref={ref}
      className={['fx-reveal', shown && 'fx-reveal-in', className].filter(Boolean).join(' ')}
      style={{ '--fx-reveal-y': `${y}px`, transitionDelay: shown ? `${Math.max(0, delay)}s` : '0s', ...style } as CSSProperties}
    >
      {children}
    </div>
  );
}
