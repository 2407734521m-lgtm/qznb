import './fx3-text.css';
import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from 'react';
import { useReducedMotion } from 'framer-motion';

/**
 * CountUp 计数（效果 110）：入视触发一次，从起始值按缓动数到终值；
 * 支持小数位、前缀、后缀与四种缓动。值后续变化时从当前显示值平滑续数，不跳变。
 * 区别于 fx NumberTicker（弹簧滚动、无前后缀）：这里用 rAF + 显式缓动曲线。
 * prefers-reduced-motion 时只把时长压到 0.15s 快速数完，不整卡静止。
 */
export type CountUpEasing = 'linear' | 'easeOutCubic' | 'easeInOutCubic' | 'easeOutExpo';

export function applyEasing(progress: number, easing: CountUpEasing): number {
  const t = Math.min(1, Math.max(0, progress));
  switch (easing) {
    case 'linear':
      return t;
    case 'easeInOutCubic':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'easeOutExpo':
      return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
    case 'easeOutCubic':
    default:
      return 1 - Math.pow(1 - t, 3);
  }
}

export function countUpValue(progress: number, from: number, to: number, easing: CountUpEasing = 'easeOutCubic'): number {
  return from + (to - from) * applyEasing(progress, easing);
}

export function formatCount(value: number, options?: { decimals?: number; prefix?: string; suffix?: string }): string {
  const decimals = Math.min(6, Math.max(0, Math.floor(options?.decimals ?? 0)));
  const num = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  return `${options?.prefix ?? ''}${num}${options?.suffix ?? ''}`;
}

interface CountUpProps extends ComponentPropsWithoutRef<'span'> {
  value: number;
  from?: number;
  /** 计数时长秒，默认 1.4 */
  duration?: number;
  delay?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  easing?: CountUpEasing;
}

export default function CountUp({
  value,
  from = 0,
  duration = 1.4,
  delay = 0,
  decimals = 0,
  prefix = '',
  suffix = '',
  easing = 'easeOutCubic',
  className,
  ...props
}: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const [inView, setInView] = useState(false);
  const currentRef = useRef(from);
  const startedRef = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    }, { threshold: 0.2 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView) return undefined;
    const startValue = startedRef.current ? currentRef.current : from;
    startedRef.current = true;
    const totalMs = (reduce ? Math.min(duration, 0.15) : duration) * 1000;
    let raf = 0;
    let startAt = 0;
    const delayTimer = window.setTimeout(() => {
      const tick = (now: number) => {
        if (!startAt) startAt = now;
        const progress = totalMs <= 0 ? 1 : Math.min(1, (now - startAt) / totalMs);
        const current = countUpValue(progress, startValue, value, easing);
        currentRef.current = current;
        if (ref.current) ref.current.textContent = formatCount(current, { decimals, prefix, suffix });
        if (progress < 1) raf = window.requestAnimationFrame(tick);
      };
      raf = window.requestAnimationFrame(tick);
    }, Math.max(0, delay) * 1000);
    return () => {
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(raf);
    };
  }, [inView, value, from, duration, delay, decimals, prefix, suffix, easing, reduce]);

  return (
    <span
      ref={ref}
      className={['fx3-countup', className].filter(Boolean).join(' ')}
      aria-label={formatCount(value, { decimals, prefix, suffix })}
      {...props}
    >
      {formatCount(from, { decimals, prefix, suffix })}
    </span>
  );
}
