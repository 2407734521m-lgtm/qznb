import './fx2.css';
import { useEffect, useRef } from 'react';
import { ensureFxScrollPause } from './scrollPause';

/**
 * 滚动速度字（ScrollVelocity）：改编自 React Bits ScrollVelocity（MIT + Commons Clause），
 * 自研实现。分隔带文字匀速横移，滚动越快移得越快、反向滚动时短暂反向；
 * rAF 直写 transform（零 React 重渲染），离屏/切后台暂停，reduced-motion 静态。
 */
export function clampVelocity(boost: number, maxBoost = 900): number {
  if (!Number.isFinite(boost)) return 0;
  return Math.max(-maxBoost, Math.min(maxBoost, boost));
}

export default function ScrollVelocity({ text, baseVelocity = 42, className }: {
  text: string;
  baseVelocity?: number;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const wrap = wrapRef.current;
    const track = trackRef.current;
    if (!wrap || !track) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let raf = 0;
    let inViewport = false;
    let offset = 0;
    let boost = 0;
    let lastScrollY = window.scrollY;
    let lastScrollT = performance.now();
    let lastFrameT = performance.now();

    const onScroll = () => {
      const now = performance.now();
      const dy = window.scrollY - lastScrollY;
      const dt = Math.max(1, now - lastScrollT);
      // 下滑加速左移、上滑反向；增益钳制防失控
      boost = clampVelocity((dy / dt) * 260);
      lastScrollY = window.scrollY;
      lastScrollT = now;
    };

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(50, t - lastFrameT) / 1000;
      lastFrameT = t;
      if (!inViewport || document.hidden) return;
      boost *= 0.92; // 增益衰减回基础速度
      if (Math.abs(boost) < 1) boost = 0;
      const half = track.scrollWidth / 2;
      if (half <= 0) return;
      offset -= (baseVelocity + boost) * dt;
      if (offset <= -half) offset += half;
      if (offset > 0) offset -= half;
      track.style.transform = `translate3d(${offset.toFixed(1)}px, 0, 0)`;
    };

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inViewport = Boolean(entry?.isIntersecting);
      }, { rootMargin: '40px' });
      observer.observe(wrap);
    } else {
      inViewport = true;
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [baseVelocity]);

  const copy = `${text} · `;
  return (
    <div ref={wrapRef} className={['fx2-velocity', className].filter(Boolean).join(' ')} aria-hidden="true">
      <div ref={trackRef} className="fx2-velocity-track">
        <span className="fx2-velocity-copy">{copy.repeat(4)}</span>
        <span className="fx2-velocity-copy">{copy.repeat(4)}</span>
      </div>
    </div>
  );
}
