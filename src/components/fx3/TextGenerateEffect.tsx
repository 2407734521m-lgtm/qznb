import './fx3-text.css';
import { useMemo, type CSSProperties } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';

/**
 * TextGenerateEffect 逐词生成（效果 125）：短句逐词从模糊中显现，只用于短句。
 * 切词：汉字逐字成词、英文/数字按词成组，其余符号单独成词，保留原空格位置；
 * 入视触发一次；prefers-reduced-motion 时模糊与位移大幅减小、步长变短，不整卡静止。
 */
export interface WordToken {
  text: string;
  spaceBefore: boolean;
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/;

export function splitWordTokens(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  let pendingSpace = false;
  let latin = '';
  const flushLatin = () => {
    if (!latin) return;
    tokens.push({ text: latin, spaceBefore: pendingSpace && tokens.length > 0 });
    latin = '';
    pendingSpace = false;
  };
  for (const ch of Array.from(text)) {
    if (/\s/.test(ch)) {
      flushLatin();
      pendingSpace = true;
    } else if (/[A-Za-z0-9]/.test(ch)) {
      latin += ch;
    } else if (CJK.test(ch)) {
      flushLatin();
      tokens.push({ text: ch, spaceBefore: pendingSpace && tokens.length > 0 });
      pendingSpace = false;
    } else {
      flushLatin();
      tokens.push({ text: ch, spaceBefore: pendingSpace && tokens.length > 0 });
      pendingSpace = false;
    }
  }
  flushLatin();
  return tokens;
}

export function splitWords(text: string): string[] {
  return splitWordTokens(text).map(token => token.text);
}

/** 第 index 个词的显现延迟（秒），步长默认 0.09，总延迟封顶防长句拖尾。 */
export function wordDelay(index: number, step = 0.09, cap = 2.2): number {
  return Math.min(Math.max(0, index) * Math.max(0, step), Math.max(0, cap));
}

export default function TextGenerateEffect({ text, className, style, step = 0.09 }: {
  text: string;
  className?: string;
  style?: CSSProperties;
  /** 逐词延迟步长秒，默认 0.09 */
  step?: number;
}) {
  const reduce = useReducedMotion();
  const tokens = useMemo(() => splitWordTokens(text), [text]);
  const blur = reduce ? 2 : 8;
  const rise = reduce ? 2 : 6;
  const stepSec = reduce ? step * 0.35 : step;

  return (
    <span className={['fx3-textgen', className].filter(Boolean).join(' ')} style={style} aria-label={text}>
      {tokens.map((token, i) => (
        <motion.span
          key={`${token.text}-${i}`}
          className="fx3-textgen-word"
          aria-hidden
          initial={{ opacity: 0, y: rise, filter: `blur(${blur}px)` }}
          whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          viewport={{ once: true, margin: '-24px' }}
          transition={{ duration: reduce ? 0.24 : 0.45, delay: wordDelay(i, stepSec), ease: EASE }}
        >
          {token.spaceBefore ? ` ${token.text}` : token.text}
        </motion.span>
      ))}
    </span>
  );
}
