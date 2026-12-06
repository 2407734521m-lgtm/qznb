import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import { ensureFxScrollPause } from './scrollPause';

/**
 * 词语聚焦（TrueFocus）：改编自 React Bits TrueFocus（MIT + Commons Clause），
 * 自研实现。轮换词中当前词清晰高亮、其余轻微模糊降透明（blur 仅限数个轮换词）；
 * 离屏/切后台/滚动中暂停轮换；prefers-reduced-motion 时全部静态清晰显示。
 */
export function nextFocusIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return (index + 1) % length;
}

export function focusIsPaused(state: {
  reducedMotion: boolean;
  inViewport: boolean;
  documentHidden: boolean;
  scrolling: boolean;
}): boolean {
  return state.reducedMotion || !state.inViewport || state.documentHidden || state.scrolling;
}

export default function TrueFocus({ words, intervalMs = 2400, className }: {
  words: string[];
  intervalMs?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inViewportRef = useRef(false);
  const [active, setActive] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const el = ref.current;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    if (!el || mq.matches || words.length < 2) return;
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inViewportRef.current = Boolean(entry?.isIntersecting);
      }, { threshold: 0.2 });
      observer.observe(el);
    } else {
      inViewportRef.current = true;
    }
    const timer = window.setInterval(() => {
      const paused = focusIsPaused({
        reducedMotion: mq.matches,
        inViewport: inViewportRef.current,
        documentHidden: document.hidden,
        scrolling: document.documentElement.classList.contains('fx-scrolling'),
      });
      if (!paused) setActive(prev => nextFocusIndex(prev, words.length));
    }, intervalMs);
    return () => {
      observer?.disconnect();
      window.clearInterval(timer);
    };
  }, [words, intervalMs]);

  return (
    <span ref={ref} className={['fx2-focus', className].filter(Boolean).join(' ')} aria-label={words.join('、')}>
      {words.map((word, i) => (
        <span key={`${word}-${i}`} aria-hidden="true" style={{ display: 'contents' }}>
          {i > 0 && <span className="fx2-focus-sep">·</span>}
          <span className={`fx2-focus-word${reduced || i === active ? ' fx2-focus-word-on' : ''}`}>{word}</span>
        </span>
      ))}
    </span>
  );
}
