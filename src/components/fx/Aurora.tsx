import './fx.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef, useState } from 'react';

/**
 * 极光（Aurora）：React Bits / Aceternity Aurora 思路的自研 CSS 版。
 * 多层 radial-gradient 色块只动 transform 慢速漂移，不用 WebGL shader；
 * 色带走方向 A（莓红/玫瑰/灰蓝/琥珀低饱和）。离屏、切后台、滚动中暂停；
 * reduced-motion、低端机（hardwareConcurrency<=4 或 saveData）走静态渐变。
 * 宿主需 position:relative + overflow:hidden；login 变体为 fixed 全屏。
 */
export function auroraIsStatic(opts: {
  reducedMotion: boolean;
  hardwareConcurrency?: number;
  saveData?: boolean;
}): boolean {
  if (opts.reducedMotion) return true;
  if (opts.saveData) return true;
  if (typeof opts.hardwareConcurrency === 'number' && opts.hardwareConcurrency <= 4) return true;
  return false;
}

function detectStatic(): boolean {
  if (typeof window === 'undefined') return true;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return auroraIsStatic({
    reducedMotion,
    hardwareConcurrency: nav.hardwareConcurrency,
    saveData: nav.connection?.saveData,
  });
}

export default function Aurora({
  variant = 'faint',
  className,
}: {
  variant?: 'login' | 'faint';
  className?: string;
}) {
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const inViewportRef = useRef(false);
  const [isActive, setIsActive] = useState(false);
  // faint 变体（首页头部）只作静态色晕不漂移：头部区滚动频繁，省图层重绘；漂移只留 Login
  const [isStatic] = useState(() => variant === 'faint' || detectStatic());

  useEffect(() => {
    ensureFxScrollPause();
    const element = rootRef.current;
    if (!element) return;
    const syncActivity = () => {
      setIsActive(inViewportRef.current && !document.hidden);
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inViewportRef.current = Boolean(entry?.isIntersecting);
        syncActivity();
      }, { rootMargin: '40px' });
      observer.observe(element);
    } else {
      inViewportRef.current = true;
      syncActivity();
    }
    document.addEventListener('visibilitychange', syncActivity);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', syncActivity);
    };
  }, []);

  return (
    <span
      ref={rootRef}
      aria-hidden="true"
      className={[
        'fx-aurora',
        variant === 'login' && 'fx-aurora-login',
        isActive && !isStatic && 'fx-aurora-active',
        isStatic && 'fx-aurora-static',
        className,
      ].filter(Boolean).join(' ')}
    >
      <i className="fx-aurora-blob fx-aurora-blob-a" />
      <i className="fx-aurora-blob fx-aurora-blob-b" />
      <i className="fx-aurora-blob fx-aurora-blob-c" />
    </span>
  );
}
