import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { inputGlowMs, inputGlowTone } from './fx4FormHelpers';
import './fx4-form.css';

/**
 * 382 InputGlow 发光输入：包住登录卡的输入控件，聚焦时柔和冷光晕边框
 * （只过渡 box-shadow 与边框色，效果本体）；有校验错误时红光优先，
 * 不被冷光盖住。只加呈现层，不动任何校验与提交逻辑。
 */
export default function InputGlow({ error = false, children }: {
  /** 与 FloatField 的 error 同源：有错时聚焦亮红光 */
  error?: boolean;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const tone = inputGlowTone(error);
  const style = { '--fx4-glow-ms': `${inputGlowMs(!!reduce)}ms` } as CSSProperties;
  return (
    <div className={`fx4-glow${tone === 'error' ? ' is-error' : ''}`} style={style}>
      {children}
    </div>
  );
}
