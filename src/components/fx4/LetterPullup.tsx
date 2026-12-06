import './fx4-text.css';
import { useMemo, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';
import {
  pullupDelayMs,
  pullupMotion,
  pullupRotationDeg,
  splitGraphemes,
} from './fx4TextHelpers';

/**
 * LetterPullup 字母上拉（第四轮 326）：标题逐字从遮罩下方升起、带轻微旋转落定，
 * 只用于短标题。拆字复用 fx3 模式（按字素簇拆，emoji/组合字不拆散）；
 * 与 fx BlurText 的区别：BlurText 是模糊浮现且减动效时整卡静止，本组件是遮罩上拉，
 * 减动效只收小升起距离/旋转/时长，逐字上拉照常。入视触发一次，离屏不重播。
 * 只动 transform/opacity；整行总时长见 pullupTotalMs，供同屏副文案排队。
 */
export default function LetterPullup({ text, className, style, baseDelayMs = 0 }: {
  text: string;
  className?: string;
  style?: CSSProperties;
  /** 整行基础延迟毫秒，默认 0 */
  baseDelayMs?: number;
}) {
  const reduce = useReducedMotion();
  const chars = useMemo(() => splitGraphemes(text), [text]);
  const motionParams = pullupMotion(Boolean(reduce));

  return (
    <span className={['fx4-pullup', className].filter(Boolean).join(' ')} style={style} aria-label={text}>
      {chars.map((ch, i) => (
        <span key={`${ch}-${i}`} className="fx4-pullup-mask" aria-hidden>
          <motion.span
            className="fx4-pullup-char"
            initial={{ y: `${motionParams.fromYPercent}%`, rotate: pullupRotationDeg(i, Boolean(reduce)), opacity: 0 }}
            whileInView={{ y: '0%', rotate: 0, opacity: 1 }}
            viewport={{ once: true, margin: '-24px' }}
            transition={{
              duration: motionParams.durationMs / 1000,
              delay: pullupDelayMs(i, Boolean(reduce), baseDelayMs) / 1000,
              ease: EASE,
            }}
          >
            {ch === ' ' ? ' ' : ch}
          </motion.span>
        </span>
      ))}
    </span>
  );
}
