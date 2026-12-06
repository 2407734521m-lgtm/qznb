import './fx3-greetings.css';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  buildLoopGreetings,
  loopDurationSeconds,
  type GreetingCardData,
} from './fx3GreetingsHelpers';

/**
 * InfiniteMovingCards 无限滚动带（效果 152）：页面下部寄语卡横向无缝循环滚动。
 * 列表复制一份做无缝衔接（轨道平移 -50% 回到起点），滚动走 CSS transform 动画，
 * 不触发 React 重渲染；离屏暂停、按住/悬停暂停、松开恢复。
 * 减动效时放慢滚动继续走，不停摆。与发现页 23 跑马灯分页面、不冲突。
 * 数据由页面传入（复用已有寄语列表），本组件不发请求。
 */
export default function InfiniteMovingCards({ items }: { items: GreetingCardData[] }) {
  const reduce = useReducedMotion() ?? false;
  const [inView, setInView] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const rootRef = useRef<HTMLElement>(null);

  const loopItems = useMemo(() => buildLoopGreetings(items, 4), [items]);
  const duration = loopDurationSeconds(loopItems.length, reduce);
  const paused = !inView || pressed || hovered;

  // 离屏暂停滚动，滑回视口恢复，避免屏外合成开销。
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: '80px 0px', threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (loopItems.length === 0) return null;

  const trackStyle = { '--fx3-moving-duration': `${duration}s` } as CSSProperties;

  return (
    <section ref={rootRef} className="fx3-moving" aria-label="寄语滚动带">
      <div className="fx3-moving-head">
        <span className="fx3-moving-label">寄语长廊</span>
        <span className="fx3-moving-hint">按住暂停</span>
      </div>
      <div
        className="fx3-moving-viewport"
        onPointerDown={() => setPressed(true)}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onPointerLeave={() => { setPressed(false); setHovered(false); }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <div
          className={`fx3-moving-track${inView ? ' is-live' : ''}${paused ? ' is-paused' : ''}`}
          style={trackStyle}
        >
          {[0, 1].map(copy => (
            <div key={copy} className="fx3-moving-copy" aria-hidden={copy > 0 || undefined}>
              {loopItems.map((item, i) => (
                <article key={`${copy}-${item.id}-${i}`} className="fx3-moving-card">
                  <div className="fx3-moving-content">{item.content}</div>
                  <div className="fx3-moving-foot">
                    <span className="fx3-moving-avatar" aria-hidden>{item.initial}</span>
                    <span className="fx3-moving-sig">{item.signature}</span>
                    {item.dateLabel && <span className="fx3-moving-date">{item.dateLabel}</span>}
                  </div>
                </article>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
