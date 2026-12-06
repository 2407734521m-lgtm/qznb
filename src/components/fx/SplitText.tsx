import { useMemo, useRef } from 'react';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';

/**
 * 逐字入场（SplitText）：React Bits SplitText 思路的 framer-motion 版。
 * 逐字 stagger 浮现（opacity + 位移 + 短暂模糊），进视口播一次；
 * 全文给 aria-label、逐字 span aria-hidden，读屏不逐字念。
 * prefers-reduced-motion 时直接静态显示。只用于短标题（长文请用 BlurText 或静态文本）。
 */
export default function SplitText({ text, style, className }: {
  text: string;
  style?: React.CSSProperties;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const pieces = useMemo(() => Array.from(text), [text]);
  if (reduce) return <span style={style} className={className}>{text}</span>;
  return (
    <span key={text} ref={ref} style={{ display: 'inline-block', ...style }} className={className} aria-label={text}>
      {pieces.map((ch, i) => (
        <motion.span
          key={i}
          aria-hidden
          style={{ display: 'inline-block', willChange: 'transform, opacity' }}
          initial={{ opacity: 0, y: 12, filter: 'blur(6px)' }}
          animate={inView ? { opacity: 1, y: 0, filter: 'blur(0px)' } : undefined}
          transition={{ duration: 0.46, delay: i * 0.032, ease: EASE }}
        >
          {ch === ' ' ? ' ' : ch}
        </motion.span>
      ))}
    </span>
  );
}
