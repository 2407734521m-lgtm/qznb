import './fx4-text.css';
import { useMemo, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';
import { splitWordTokens } from '../fx3/TextGenerateEffect';
import { textEffectDelayMs, textEffectMotion } from './fx4TextHelpers';

/**
 * TextEffect 文字效果（第四轮 370）：副文案逐词 blur+opacity+y 依次显现，只用于短句。
 * 拆词直接复用 fx3 TextGenerateEffect 的 splitWordTokens（汉字逐字、英文按词、
 * 保留空格位置），不重复造拆分；与 125 的区别在编排：本组件带 baseDelayMs，
 * 可排在同屏标题动画之后接棒（相册 hero：326 标题先落定、副文案后入）。
 * 入视触发一次；减动效只把模糊/位移/时长收小，逐词显现照常。
 * 只动 transform/opacity/filter。
 */
export default function TextEffect({ text, className, style, baseDelayMs = 0 }: {
  text: string;
  className?: string;
  style?: CSSProperties;
  /** 整句基础延迟毫秒（同屏编排用），默认 0 */
  baseDelayMs?: number;
}) {
  const reduce = useReducedMotion();
  const tokens = useMemo(() => splitWordTokens(text), [text]);
  const motionParams = textEffectMotion(Boolean(reduce));

  return (
    <span className={['fx4-texteffect', className].filter(Boolean).join(' ')} style={style} aria-label={text}>
      {tokens.map((token, i) => (
        <motion.span
          key={`${token.text}-${i}`}
          className="fx4-texteffect-word"
          aria-hidden
          initial={{ opacity: 0, y: motionParams.risePx, filter: `blur(${motionParams.blurPx}px)` }}
          whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          viewport={{ once: true, margin: '-24px' }}
          transition={{
            duration: motionParams.durationMs / 1000,
            delay: textEffectDelayMs(i, Boolean(reduce), baseDelayMs) / 1000,
            ease: EASE,
          }}
        >
          {token.spaceBefore ? ` ${token.text}` : token.text}
        </motion.span>
      ))}
    </span>
  );
}
