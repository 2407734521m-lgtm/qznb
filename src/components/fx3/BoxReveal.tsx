import './fx3-text.css';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';

/**
 * BoxReveal 色块揭字（效果 128）：色块从左扫入盖满标题，再向右退去揭开文字。
 * rAF 按 boxRevealPhase 逐帧写 transform/opacity，入视触发一次；
 * prefers-reduced-motion 时总时长缩短、文字位移减小，不整卡静止。
 * 色块只动 scaleX（transform-origin 左右切换），不触发布局。
 */
export function boxRevealPhase(progress: number): {
  scaleX: number;
  origin: 'left' | 'right';
  textOpacity: number;
  textY: number;
} {
  const t = Math.min(1, Math.max(0, progress));
  const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
  const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  if (t < 0.45) {
    return { scaleX: easeOut(t / 0.45), origin: 'left', textOpacity: 0, textY: 6 };
  }
  if (t < 0.55) {
    return { scaleX: 1, origin: 'left', textOpacity: 0, textY: 6 };
  }
  const p = (t - 0.55) / 0.45;
  const eased = easeOut(p);
  return { scaleX: 1 - easeInOut(p), origin: 'right', textOpacity: eased, textY: 6 * (1 - eased) };
}

/** 揭字总时长（秒）：减动效时缩短但保留扫过动作。 */
export function boxRevealDuration(reduced: boolean): number {
  return reduced ? 0.45 : 0.95;
}

export default function BoxReveal({ text, blockColor = '#22314a', delay = 0.08, className, style }: {
  text: string;
  blockColor?: string;
  /** 入视后延迟秒，默认 0.08 */
  delay?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const blockRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    }, { threshold: 0.3 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!inView) return undefined;
    const totalMs = boxRevealDuration(reduce === true) * 1000;
    const riseScale = reduce ? 0.35 : 1;
    let raf = 0;
    let startAt = 0;
    const apply = (progress: number) => {
      const phase = boxRevealPhase(progress);
      if (blockRef.current) {
        blockRef.current.style.transform = `scaleX(${phase.scaleX})`;
        blockRef.current.style.transformOrigin = `${phase.origin} center`;
      }
      if (textRef.current) {
        textRef.current.style.opacity = String(phase.textOpacity);
        textRef.current.style.transform = `translateY(${phase.textY * riseScale}px)`;
      }
    };
    const delayTimer = window.setTimeout(() => {
      const tick = (now: number) => {
        if (!startAt) startAt = now;
        const progress = Math.min(1, (now - startAt) / totalMs);
        apply(progress);
        if (progress < 1) raf = window.requestAnimationFrame(tick);
      };
      raf = window.requestAnimationFrame(tick);
    }, Math.max(0, delay) * 1000);
    return () => {
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(raf);
    };
  }, [inView, reduce, delay]);

  return (
    <span ref={rootRef} className={['fx3-boxreveal', className].filter(Boolean).join(' ')} style={style} aria-label={text}>
      <span
        ref={textRef}
        className="fx3-boxreveal-text"
        aria-hidden
        style={{ opacity: 0, transform: 'translateY(6px)' }}
      >
        {text}
      </span>
      <span
        ref={blockRef}
        className="fx3-boxreveal-block"
        aria-hidden
        style={{ transform: 'scaleX(0)', ['--fx3-box-color' as any]: blockColor }}
      />
    </span>
  );
}
