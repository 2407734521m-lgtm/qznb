import './fx4-mask-reveal.css';
import { useEffect, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import { maskGradientCss, maskRevealDelayMs, maskRevealTotalMs, maskSweepMotion } from './fx4DialHelpers';

/**
 * MaskReveal 遮罩显影（第四轮 361 SVGMaskEffect）：卡片入视口时，
 * 一道带软边的渐变遮罩从左向右扫过、内容随扫过逐段显影，同时轻微上浮；
 * 扫过结束后撤掉遮罩，卡片阴影与交互完全恢复原样。只触发一次。
 *
 * 实现注记：Aceternity 原版用 SVG <mask> 元素；SVG mask 以 url(#id) 挂到
 * HTML 元素在 Chrome 上不可靠（会整卡不可见），故用等价的 CSS 渐变遮罩
 * （mask-image 线性渐变 + mask-position 扫过）实现同一视觉，跨浏览器稳定。
 * 遮罩只动 mask-position/transform/opacity；减动效直接出终态（P3-15），不扫过。
 */
export default function MaskReveal({ index = 0, className, children }: {
  /** 列表下标：错峰延迟来源（6 张后封顶） */
  index?: number;
  className?: string;
  children: ReactNode;
}) {
  const reduce = Boolean(useReducedMotion());
  const motion = maskSweepMotion(reduce);
  const { ref, inView } = useFx4InView<HTMLDivElement>({ once: true, rootMargin: '60px' });
  const [done, setDone] = useState(false);

  useEffect(() => {
    // P3-15：减弱动效时直接出终态（is-done 撤罩、无过渡），不扫过、不上浮。
    if (reduce) { setDone(true); return undefined; }
    if (!inView) return undefined;
    const timer = window.setTimeout(() => setDone(true), maskRevealTotalMs(index, reduce));
    return () => window.clearTimeout(timer);
  }, [inView, index, reduce]);

  const vars = {
    '--fx4-mr-sweep-ms': `${motion.sweepMs}ms`,
    '--fx4-mr-delay-ms': `${maskRevealDelayMs(index, reduce)}ms`,
    '--fx4-mr-rise': `${motion.risePx}px`,
    '--fx4-mr-gradient': maskGradientCss(reduce),
  } as CSSProperties;

  const stateClass = done ? 'is-done' : inView ? 'is-revealing' : 'is-armed';
  return (
    <div ref={ref} className={`fx4-mr ${stateClass}${className ? ` ${className}` : ''}`} style={vars}>
      {children}
    </div>
  );
}
