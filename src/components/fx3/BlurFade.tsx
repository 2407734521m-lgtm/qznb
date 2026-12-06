import './fx3-base.css';
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { CSSProperties, ReactNode } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';

/**
 * BlurFade 模糊淡入（第三轮 127）：IntersectionObserver 入场底座，
 * 元素进视口后 blur→清晰 + 上浮 + 淡入一次，随后 disconnect。
 * 只动 filter/transform/opacity；delay 做同屏 stagger（长列表用 blurFadeDelay 只给首屏批次）。
 * 全动态：prefers-reduced-motion 只减弱幅度（位移/模糊变小、时长变短），不取消动画。
 * 挂载时元素已在视口上方（滚动恢复 / 虚拟列表回滚挂载）立即显示，不留隐形内容。
 */
export default function BlurFade({ children, delay = 0, y = 12, blur = 8, duration = 0.55, className, style }: {
  children: ReactNode;
  /** 入场延迟秒，默认 0 */
  delay?: number;
  /** 上浮距离 px，默认 12 */
  y?: number;
  /** 初始模糊 px，默认 8 */
  blur?: number;
  /** 过渡时长秒，默认 0.55 */
  duration?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const element = ref.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return undefined;
    }
    if (element.getBoundingClientRect().bottom < 0) {
      setShown(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setShown(true);
        observer.disconnect();
      }
    }, { threshold: 0.12, rootMargin: '0px 0px -4% 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const effectiveY = reduce ? Math.round(y * 0.25) : y;
  const effectiveBlur = reduce ? Math.min(blur, 2) : blur;
  const effectiveDuration = reduce ? duration * 0.6 : duration;

  return (
    <div
      ref={ref}
      className={['fx3-blurfade', shown && 'fx3-blurfade-in', done && 'fx3-blurfade-done', className].filter(Boolean).join(' ')}
      style={{
        '--fx3-bf-y': `${effectiveY}px`,
        '--fx3-bf-blur': `${effectiveBlur}px`,
        '--fx3-bf-duration': `${effectiveDuration}s`,
        transitionDelay: shown && !done ? `${Math.max(0, delay)}s` : '0s',
        ...style,
      } as CSSProperties}
      onTransitionEnd={event => {
        if (event.propertyName === 'opacity') setDone(true);
      }}
    >
      {children}
    </div>
  );
}
