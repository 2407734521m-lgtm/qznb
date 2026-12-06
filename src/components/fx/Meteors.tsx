import './fx.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

/**
 * 流星（Meteors）：Magic UI Meteors 思路的自研 CSS 版。
 * 固定 7 颗、位置与节奏写死（不做运行时随机，避免每次渲染跳位）；
 * 只动 transform/opacity，离屏或页面隐藏时暂停，prefers-reduced-motion 时整体隐藏。
 * 适合横幅/头部区低透明度点缀，不要铺满整页。
 */
const METEORS = [
  { left: '8%', top: '12%', delay: '0s', duration: '7s', length: '64px', opacity: 0.5 },
  { left: '26%', top: '4%', delay: '2.4s', duration: '8.5s', length: '52px', opacity: 0.38 },
  { left: '44%', top: '18%', delay: '4.1s', duration: '7.6s', length: '72px', opacity: 0.44 },
  { left: '60%', top: '8%', delay: '1.2s', duration: '9s', length: '48px', opacity: 0.34 },
  { left: '74%', top: '22%', delay: '5.3s', duration: '8s', length: '58px', opacity: 0.4 },
  { left: '86%', top: '6%', delay: '3.2s', duration: '7.2s', length: '44px', opacity: 0.32 },
  { left: '93%', top: '16%', delay: '6s', duration: '9.4s', length: '54px', opacity: 0.36 },
] as const;

export default function Meteors({ className }: { className?: string }) {
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const inViewportRef = useRef(false);
  const [isActive, setIsActive] = useState(false);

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
      className={['fx-meteors', isActive && 'fx-meteors-active', className].filter(Boolean).join(' ')}
    >
      {METEORS.map((meteor, i) => (
        <i
          key={i}
          className="fx-meteor"
          style={{
            left: meteor.left,
            top: meteor.top,
            '--fx-meteor-delay': meteor.delay,
            '--fx-meteor-duration': meteor.duration,
            '--fx-meteor-length': meteor.length,
            '--fx-meteor-opacity': String(meteor.opacity),
            '--fx-meteor-color': i % 3 === 1 ? 'rgba(222, 143, 62, .55)' : 'rgba(180, 67, 85, .5)',
          } as CSSProperties}
        />
      ))}
    </span>
  );
}
