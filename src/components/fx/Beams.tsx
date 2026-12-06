import './fx.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef, useState } from 'react';

/**
 * 光束（Beams）：Aceternity Background Beams 思路的自研 SVG 版。
 * 顶部细光束静态构图 + 极慢透明度呼吸，只动 opacity；
 * 离屏、切后台、滚动中暂停；reduced-motion 时静态弱光。
 * 只用于 Login 页一处，与 Aurora 同屏时压淡（Aurora 主导、光束作顶部细光）。
 */
const BEAMS = [
  { x1: 50, x2: 8, opacity: 0.1, width: 1.4 },
  { x1: 50, x2: 26, opacity: 0.16, width: 1.8 },
  { x1: 50, x2: 42, opacity: 0.2, width: 2 },
  { x1: 50, x2: 58, opacity: 0.2, width: 2 },
  { x1: 50, x2: 74, opacity: 0.16, width: 1.8 },
  { x1: 50, x2: 92, opacity: 0.1, width: 1.4 },
] as const;

export default function Beams({ className }: { className?: string }) {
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
      className={['fx-beams', isActive && 'fx-beams-active', className].filter(Boolean).join(' ')}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        <defs>
          <linearGradient id="fx-beam-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#B44355" stopOpacity="0.85" />
            <stop offset="55%" stopColor="#59748D" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#59748D" stopOpacity="0" />
          </linearGradient>
        </defs>
        {BEAMS.map((beam, i) => (
          <line
            key={i}
            x1={beam.x1}
            y1={-4}
            x2={beam.x2}
            y2={100}
            stroke="url(#fx-beam-fade)"
            strokeWidth={beam.width}
            strokeLinecap="round"
            opacity={beam.opacity}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </span>
  );
}
