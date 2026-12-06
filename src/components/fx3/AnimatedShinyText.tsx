import './fx3-text.css';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';

/**
 * AnimatedShinyText 流光字（效果 126）：渐变流光无限扫过文字，用于徽章/小标题点缀。
 * 区别于 fx ShinyText（41，一次性扫光）：这里循环扫动，两者不要同屏叠用。
 * 持续型动画：接 ensureFxScrollPause（滚动中暂停），离屏/切后台暂停；
 * prefers-reduced-motion 时由 CSS 放慢一倍余，不停摆。
 */
export function shinyGradient(base: string, shine: string): string {
  return `linear-gradient(110deg, ${base} 35%, ${shine} 50%, ${base} 65%)`;
}

/** 流光一圈时长（秒），钳制在 [1.2, 12] 防过快闪烁或近乎静止。 */
export function shinyDuration(speed: number): number {
  if (!Number.isFinite(speed)) return 3.6;
  return Math.min(12, Math.max(1.2, speed));
}

export default function AnimatedShinyText({ text, base = '#8c96a4', shine = '#ffffff', speed = 3.6, className, style }: {
  text: string;
  base?: string;
  shine?: string;
  /** 一圈秒数，默认 3.6 */
  speed?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const el = ref.current;
    let inView = true;
    const sync = () => setPaused(!inView || document.hidden);
    let observer: IntersectionObserver | undefined;
    if (el && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inView = Boolean(entry?.isIntersecting);
        sync();
      }, { threshold: 0.1 });
      observer.observe(el);
    }
    document.addEventListener('visibilitychange', sync);
    sync();
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return (
    <span
      ref={ref}
      className={['fx3-shiny', paused && 'fx3-shiny-paused', className].filter(Boolean).join(' ')}
      style={{
        backgroundImage: shinyGradient(base, shine),
        // 落点类名可能自带 color（如 Discover 的徽章标签），用 text-fill-color 保证渐变字不被实色盖掉
        WebkitTextFillColor: 'transparent',
        ['--fx3-shine-duration' as any]: `${shinyDuration(speed)}s`,
        ...style,
      }}
    >
      {text}
    </span>
  );
}
