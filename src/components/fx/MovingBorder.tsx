import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import { ensureFxScrollPause } from './scrollPause';
import type { CSSProperties } from 'react';

/**
 * 移动边框（MovingBorder）：改编自 Aceternity UI MovingBorder（免费层可商用、
 * 不可再分发组件本身），自研纯 CSS 实现。一段亮光沿卡片边框绕行；
 * 离屏/切后台暂停，滚动中暂停（.fx-scrolling），reduced-motion 不渲染。
 * 宿主需 position:relative。与 BorderBeam 同卡不叠加（分工见计划）。
 */
export default function MovingBorder({
  duration = 6,
  color = 'rgba(180, 67, 85, .65)',
  borderWidth = 1.5,
}: {
  duration?: number;
  color?: string;
  borderWidth?: number;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inViewportRef = useRef(false);
  const [isActive, setIsActive] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const element = ref.current;
    if (!element) return;
    const syncActivity = () => {
      setIsActive(inViewportRef.current && !document.hidden);
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inViewportRef.current = Boolean(entry?.isIntersecting);
        syncActivity();
      }, { rootMargin: '80px' });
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

  const style = {
    '--fx2-mb-duration': `${Math.max(3, duration)}s`,
    '--fx2-mb-color': color,
    '--fx2-mb-width': `${Math.max(0.5, borderWidth)}px`,
  } as CSSProperties;
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={['fx2-moving-border', isActive && 'fx2-moving-border-active'].filter(Boolean).join(' ')}
      style={style}
    />
  );
}
