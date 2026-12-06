import './fx3-text.css';
import { useMemo, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';

/**
 * FallingText 坠落字（效果 111）：字符逐个带轻微旋转从上方坠落入场，只用于短标题。
 * 旋转角由序号确定性生成（同标题每次渲染一致，不用随机数）；
 * 入视触发一次；prefers-reduced-motion 时坠落距离与旋转大幅减小，只留轻微淡入下沉。
 */
export function splitChars(text: string): string[] {
  return Array.from(text);
}

/** 第 index 个字的入场旋转角（度），确定性伪随机，范围 [-13, 13]。 */
export function fallingRotation(index: number): number {
  const x = Math.sin((Math.max(0, index) + 1) * 127.1) * 43758.5453;
  const frac = x - Math.floor(x);
  return Math.round((frac * 26 - 13) * 10) / 10;
}

export function fallingDelay(index: number, stagger = 0.045): number {
  return Math.max(0, index) * Math.max(0, stagger);
}

export default function FallingText({ text, className, style, stagger = 0.045, fallDistance = 26 }: {
  text: string;
  className?: string;
  style?: CSSProperties;
  /** 逐字延迟步长秒，默认 0.045 */
  stagger?: number;
  /** 坠落距离 px，默认 26 */
  fallDistance?: number;
}) {
  const reduce = useReducedMotion();
  const chars = useMemo(() => splitChars(text), [text]);
  const fall = reduce ? Math.min(fallDistance, 5) : fallDistance;
  const step = reduce ? stagger * 0.4 : stagger;

  return (
    <span className={['fx3-falling', className].filter(Boolean).join(' ')} style={style} aria-label={text}>
      {chars.map((ch, i) => (
        <motion.span
          key={`${ch}-${i}`}
          className="fx3-falling-char"
          aria-hidden
          initial={{ opacity: 0, y: -fall, rotate: reduce ? 0 : fallingRotation(i) }}
          whileInView={{ opacity: 1, y: 0, rotate: 0 }}
          viewport={{ once: true, margin: '-24px' }}
          transition={{ duration: reduce ? 0.22 : 0.5, delay: fallingDelay(i, step), ease: EASE }}
        >
          {ch === ' ' ? ' ' : ch}
        </motion.span>
      ))}
    </span>
  );
}
