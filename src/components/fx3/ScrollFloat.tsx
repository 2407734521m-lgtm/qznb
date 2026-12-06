import './fx3-text.css';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from '../fx/scrollPause';

/**
 * ScrollFloat 滚动浮字（效果 114）：标题随滚动在视口中的位置轻微浮动——
 * 靠近视口中心时归位最清晰，滑向上下边缘时小幅偏移并略淡。
 * 持续型动画：接 ensureFxScrollPause，且 IntersectionObserver 离屏即停监听更新；
 * 位移直接写 DOM style 不触发 React 重渲染；只动 transform/opacity。
 * prefers-reduced-motion 时振幅压到约三成、透明度下限抬高，不整卡静止。
 */
export function scrollFloatOffset(
  rectTop: number,
  rectHeight: number,
  viewportHeight: number,
  options?: { amplitude?: number; minOpacity?: number },
): { y: number; opacity: number } {
  const amplitude = options?.amplitude ?? 8;
  const minOpacity = Math.min(1, Math.max(0, options?.minOpacity ?? 0.62));
  if (viewportHeight <= 0) return { y: 0, opacity: 1 };
  const ratio = (rectTop + rectHeight / 2) / viewportHeight;
  const clamped = Math.min(1.15, Math.max(-0.15, ratio));
  const y = (clamped - 0.5) * 2 * amplitude;
  const edge = Math.min(1, Math.abs(clamped - 0.5) * 2);
  const opacity = 1 - edge * (1 - minOpacity);
  return { y: Math.round(y * 100) / 100, opacity: Math.round(opacity * 1000) / 1000 };
}

export default function ScrollFloat({ children, amplitude = 8, className, style }: {
  children: ReactNode;
  /** 浮动振幅 px，默认 8 */
  amplitude?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    ensureFxScrollPause();
    const el = ref.current;
    if (!el) return undefined;
    const amp = reduce ? amplitude * 0.3 : amplitude;
    const minOpacity = reduce ? 0.88 : 0.62;
    let active = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!active) return;
      const rect = el.getBoundingClientRect();
      const { y, opacity } = scrollFloatOffset(rect.top, rect.height, window.innerHeight, { amplitude: amp, minOpacity });
      el.style.transform = `translate3d(0, ${y}px, 0)`;
      el.style.opacity = String(opacity);
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        active = Boolean(entry?.isIntersecting);
        if (active) schedule();
      }, { rootMargin: '12% 0px 12% 0px' });
      observer.observe(el);
    }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [amplitude, reduce]);

  return (
    <div ref={ref} className={['fx3-scrollfloat', className].filter(Boolean).join(' ')} style={style}>
      {children}
    </div>
  );
}
