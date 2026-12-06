import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import { ensureFxScrollPause } from './scrollPause';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';

/**
 * 脉冲按钮（PulsatingButton）：改编自 Magic UI PulsatingButton（MIT），自研 CSS 重写。
 * 两圈扩散环只动 transform/opacity，离屏/切后台/滚动/禁用时暂停；
 * prefers-reduced-motion 时关脉冲，只留按钮本身。按钮面默认暖橙渐变（站内主按钮色）。
 */
export interface PulsatingButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 扩散环颜色，默认暖橙半透 */
  pulseColor?: string;
  /** 圆角，默认 999px */
  borderRadius?: string;
  children?: ReactNode;
}

export default function PulsatingButton({
  pulseColor = 'rgba(222, 143, 62, .55)',
  borderRadius = '999px',
  className,
  style,
  children,
  disabled,
  ...props
}: PulsatingButtonProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const inViewportRef = useRef(false);
  const [isActive, setIsActive] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const element = buttonRef.current;
    if (!element) return;
    const syncActivity = () => {
      setIsActive(inViewportRef.current && !document.hidden && !disabled);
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
  }, [disabled]);

  const vars = {
    '--fx2-pulse-ring': pulseColor,
    '--fx2-pulse-radius': borderRadius,
  } as CSSProperties;
  return (
    <button
      ref={buttonRef}
      type="button"
      className={['fx2-pulse-btn', isActive && 'fx2-pulse-btn-active', className].filter(Boolean).join(' ')}
      style={{ ...vars, ...style }}
      disabled={disabled}
      {...props}
    >
      <span className="fx2-pulse-ring" aria-hidden="true" />
      <span className="fx2-pulse-ring fx2-pulse-ring-b" aria-hidden="true" />
      <span className="fx2-pulse-label">{children}</span>
    </button>
  );
}
