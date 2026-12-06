import './fx5-kinetic.css';
import { useEffect, useMemo, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from '../fx4/useFx4InView';
import {
  KINETIC_MAX_CHARS,
  capGraphemes,
  kineticAmplitude,
  kineticCharWave,
  kineticScrollProgress,
  kineticTransformString,
} from './fx5TextHelpers';

/**
 * KineticTypography 动感排版（fx5 455）：首页 hero 中文标语行。
 * 逐字随滚动进度与指针位置产生字宽拉伸（scaleX）/倾斜（skewX）/字重感
 * （scaleX 与 scaleY 耦合模拟）的波浪式动感排版；静止时有缓慢呼吸波，
 * 滚动时波幅加大，指针附近的字局部增强。幅度封顶 scaleX 0.92–1.12、
 * skew ±6°，逐字 span 封顶 24 字。
 * 驱动方式：rAF 直写每字 transform/opacity（不触发 React 重渲染），
 * 滚动进度在帧内平滑趋近目标值；离屏/切后台停帧、滑回恢复
 * （useFx4InView）。reduced-motion 只减弱幅度与速度，波浪不停。
 * 英文标题的 302 ElectricLogo 不受影响（本组件只管中文标语行）。
 */
export default function KineticTypography({ text, className, style }: {
  text: string;
  className?: string;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLSpanElement>({ rootMargin: '60px' });
  const chars = useMemo(() => capGraphemes(text, KINETIC_MAX_CHARS), [text]);
  const charRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const pointerRef = useRef({ x01: 0.5, active: false });

  useEffect(() => {
    if (!inView || chars.length === 0) return undefined;
    let raf = 0;
    let smoothedScroll = kineticScrollProgress(window.scrollY, window.innerHeight);
    const frame = (now: number) => {
      const target = kineticScrollProgress(window.scrollY, window.innerHeight);
      smoothedScroll += (target - smoothedScroll) * 0.12;
      const amplitude = kineticAmplitude(smoothedScroll, reduce);
      const pointer = pointerRef.current;
      for (let i = 0; i < chars.length; i += 1) {
        const el = charRefs.current[i];
        if (!el) continue;
        const state = kineticCharWave({
          index: i,
          count: chars.length,
          timeMs: now,
          amplitude,
          pointer01: pointer.x01,
          pointerActive: pointer.active,
          reduceMotion: reduce,
        });
        el.style.transform = kineticTransformString(state);
        el.style.opacity = String(state.opacity);
      }
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [inView, chars, reduce]);

  const handlePointerMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    pointerRef.current = {
      x01: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      active: true,
    };
  };

  return (
    <span
      ref={ref}
      className={['fx5-kinetic', className].filter(Boolean).join(' ')}
      style={style}
      aria-label={text}
      onPointerMove={handlePointerMove}
      onPointerLeave={() => { pointerRef.current.active = false; }}
    >
      {chars.map((ch, i) => (
        <span
          key={`${ch}-${i}`}
          ref={el => { charRefs.current[i] = el; }}
          className={ch === '·' ? 'fx5-kinetic-char fx5-kinetic-sep' : 'fx5-kinetic-char'}
          aria-hidden="true"
        >
          {ch === ' ' ? ' ' : ch}
        </span>
      ))}
    </span>
  );
}
