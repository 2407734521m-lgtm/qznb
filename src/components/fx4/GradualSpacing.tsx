import './fx4-text.css';
import { useState, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';
import { gradualSpacingMotion } from './fx4TextHelpers';

/**
 * GradualSpacing 渐进字距（第四轮 328）：页标题字距从宽收拢到正常 + 淡入入场。
 * letter-spacing 过渡是本效果本体，只在入场短暂运行：落定后切回普通 span，
 * 字距交回站点 CSS（.page .hero h1 的 .035em），不再留行内样式。
 * 入视触发一次；减动效只把字距差与时长收小，收拢照常。
 * 整段文本不拆字：字距动画作用于整行，与逐字类效果（326/370）分页面不叠加。
 */
export default function GradualSpacing({ text, className, style }: {
  text: string;
  className?: string;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion();
  const [done, setDone] = useState(false);
  const motionParams = gradualSpacingMotion(Boolean(reduce));

  if (done) {
    return (
      <span className={['fx4-gradual', className].filter(Boolean).join(' ')} style={style}>
        {text}
      </span>
    );
  }

  return (
    <motion.span
      className={['fx4-gradual', className].filter(Boolean).join(' ')}
      style={style}
      initial={{ opacity: 0, letterSpacing: `${motionParams.fromEm}em` }}
      whileInView={{ opacity: 1, letterSpacing: `${motionParams.toEm}em` }}
      viewport={{ once: true, margin: '-24px' }}
      transition={{
        duration: motionParams.durationMs / 1000,
        delay: motionParams.delayMs / 1000,
        ease: EASE,
      }}
      onAnimationComplete={() => setDone(true)}
    >
      {text}
    </motion.span>
  );
}
