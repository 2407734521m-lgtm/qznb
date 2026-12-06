import './fx4-flow.css';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  diaCharDelayMs,
  diaCharDurationMs,
  diaSkew,
  diaTotalMs,
  splitDiaChars,
} from './fx4FlowHelpers';
import { useFx4InView } from './useFx4InView';

/**
 * DiaTextReveal 斜切显字（fx4 批次4 · 324）：标题逐字以斜切遮罩显现——
 * 每字 clip-path 多边形斜边扫入，伴随小幅横移 + 倾斜归位，只动
 * clip-path / transform / opacity。逐字拆分复用 263 的 splitRevealChars。
 * 与 208 同屏时序错开：基础延迟等激光背景先亮起（diaBaseDelayMs）再显字。
 * 入视触发一次，落定后卸掉 will-change 与 clip；全文给 aria-label、
 * 逐字 span aria-hidden，读屏读整词。reduced-motion 时延迟/倾角收小，
 * 仍逐字斜切显现，不静止。只用于短标题（长文请用 263 TextRevealCard）。
 */
export default function DiaTextReveal({ text, className, style }: {
  text: string;
  className?: string;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLSpanElement>({ once: true, rootMargin: '40px' });
  const [done, setDone] = useState(false);
  const chars = useMemo(() => splitDiaChars(text), [text]);
  const skew = diaSkew(reduce);

  useEffect(() => {
    if (!inView) return undefined;
    const timer = window.setTimeout(() => setDone(true), diaTotalMs(chars.length, reduce) + 60);
    return () => window.clearTimeout(timer);
  }, [inView, chars.length, reduce]);

  return (
    <span
      ref={ref}
      className={['fx4-dia', inView && 'is-in', done && 'is-done', className].filter(Boolean).join(' ')}
      style={style}
      aria-label={text}
    >
      {chars.map((ch, i) => (
        <span
          key={`${ch}-${i}`}
          className="fx4-dia-char"
          aria-hidden="true"
          style={{
            '--fx4-dia-delay': `${diaCharDelayMs(i, reduce)}ms`,
            '--fx4-dia-duration': `${diaCharDurationMs(reduce)}ms`,
            '--fx4-dia-x': `${skew.xEm}em`,
            '--fx4-dia-skew': `${skew.skewDeg}deg`,
          } as CSSProperties}
        >
          {ch === ' ' ? ' ' : ch}
        </span>
      ))}
    </span>
  );
}
