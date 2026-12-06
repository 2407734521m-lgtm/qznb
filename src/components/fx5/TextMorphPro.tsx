import './fx5-morph.css';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from '../fx4/useFx4InView';
import {
  MORPH_HOLD_MS,
  MORPH_MAX_CHARS,
  MORPH_REST_STATE,
  capGraphemes,
  morphCharState,
  morphPhaseDurationMs,
  morphTransformString,
  nextMorphIndex,
  type MorphPhase,
} from './fx5TextHelpers';

/**
 * TextMorphPro 文字变形 Pro（fx5 465）：首页欢迎卡文案。
 * 欢迎语在多句站内文案间轮换变形——旧字逐字收缩模糊消散、新字逐字
 * 展开显形，中间态 scaleX 冲过 1 形成字形拉伸的 morph 感；每句停留
 * 约 4s。首次入场即 enter 阶段（模糊+下沉+拉伸展开），等价呈现原
 * 125 TextGenerateEffect 的逐字生成感并多一层拉伸变形，故不再叠加
 * 125 本体（避免双重逐字动画打架）。
 * 驱动：阶段切换走 React 状态（每周期 3 次），变形帧内 rAF 直写每字
 * transform/opacity/filter，不触发整树重渲染；离屏暂停轮换与帧循环，
 * 滑回后当前阶段重新计时（停留重计 4s）。只动 transform/opacity/filter，
 * 无 backdrop-blur。reduced-motion 只收小模糊/拉伸/位移，变形照常。
 * 读屏：轮换区 aria-live 关闭、逐字 span aria-hidden，另给 sr-only
 * 静态全文，读屏一次读完所有句子、不被轮换打扰。
 */
export default function TextMorphPro({ phrases, className, style }: {
  phrases: string[];
  className?: string;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLSpanElement>({ rootMargin: '60px' });
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [phase, setPhase] = useState<MorphPhase>('enter');
  const charRefs = useRef<Array<HTMLSpanElement | null>>([]);

  const safePhrases = useMemo(
    () => phrases.map(p => (p ?? '').trim()).filter(Boolean),
    [phrases],
  );
  const currentText = safePhrases[phraseIndex % Math.max(1, safePhrases.length)] ?? '';
  const chars = useMemo(() => capGraphemes(currentText, MORPH_MAX_CHARS), [currentText]);
  const srText = useMemo(() => safePhrases.join('。'), [safePhrases]);

  useEffect(() => {
    if (!inView || chars.length === 0) return undefined;

    const applyState = (stateFor: (i: number) => ReturnType<typeof morphCharState>) => {
      for (let i = 0; i < chars.length; i += 1) {
        const el = charRefs.current[i];
        if (!el) continue;
        const state = stateFor(i);
        el.style.transform = morphTransformString(state);
        el.style.opacity = String(state.opacity);
        el.style.filter = state.blurPx > 0.05 ? `blur(${state.blurPx}px)` : 'none';
      }
    };

    if (phase === 'hold') {
      applyState(() => MORPH_REST_STATE);
      if (safePhrases.length < 2) return undefined;
      const timer = window.setTimeout(() => setPhase('exit'), MORPH_HOLD_MS);
      return () => window.clearTimeout(timer);
    }

    const duration = morphPhaseDurationMs(phase, chars.length, reduce);
    applyState(i => morphCharState(0, i, chars.length, phase, reduce));
    let raf = 0;
    let start = 0;
    const frame = (now: number) => {
      if (!start) start = now;
      const progress = Math.min(1, (now - start) / duration);
      applyState(i => morphCharState(progress, i, chars.length, phase, reduce));
      if (progress < 1) {
        raf = window.requestAnimationFrame(frame);
        return;
      }
      if (phase === 'enter') {
        setPhase('hold');
      } else {
        setPhraseIndex(prev => nextMorphIndex(prev, safePhrases.length));
        setPhase('enter');
      }
    };
    raf = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(raf);
  }, [inView, phase, chars, reduce, safePhrases.length]);

  if (safePhrases.length === 0) return null;

  return (
    <span ref={ref} className={['fx5-morph', className].filter(Boolean).join(' ')} style={style} aria-live="off">
      <span className="fx5-sr-only">{srText}</span>
      <span className="fx5-morph-stage" aria-hidden="true">
        {chars.map((ch, i) => (
          <span
            key={`${phraseIndex}-${ch}-${i}`}
            ref={el => { charRefs.current[i] = el; }}
            className="fx5-morph-char"
          >
            {ch === ' ' ? ' ' : ch}
          </span>
        ))}
      </span>
    </span>
  );
}
