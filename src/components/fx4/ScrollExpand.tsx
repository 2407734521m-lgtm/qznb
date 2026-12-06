import './fx4-flow.css';
import { useEffect, useRef, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  eventDateBadge,
  eventGradientVariant,
  eventWatermarkChar,
  scrollExpandClipPath,
  scrollExpandFrame,
  scrollExpandProgress,
} from './fx4FlowHelpers';

/**
 * ScrollExpand 滚动展开（fx4 批次4 · 221）：活动卡媒体随滚动进度从
 * 内缩圆角展开到全宽。进度与滚动位置绑定（往回滚收回），rAF 节流 +
 * IntersectionObserver 离屏停更新，样式直写 DOM 不触发重渲染；
 * 只动 clip-path / transform / opacity（已结束活动另加静态 saturate）。
 * 有封面图用图；无图用清透冷色渐变占位（按活动确定性选色）同样展开。
 * reduced-motion 时内缩与缩放幅度减半，仍随滚动展开，不静止。
 * 沿用 fx3 ScrollFloat 的「IO 门控 + rAF + 直写 style」口径，不重复造轮子；
 * 本效果由滚动驱动，故不接 scrollPause（滚动中暂停会与展开相斥）。
 */
export default function ScrollExpand({ coverUrl, title, eventAt, seed, ended = false, style }: {
  /** 封面图 URL（pickEventCoverUrl 选取）；为空走渐变占位 */
  coverUrl?: string | null;
  title: string;
  eventAt?: string | null;
  /** 占位选色种子（活动 id），保证同活动同色 */
  seed?: string | number;
  ended?: boolean;
  style?: CSSProperties;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<HTMLDivElement>(null);
  const sheenRef = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion() === true;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    let active = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!active) return;
      const rect = root.getBoundingClientRect();
      const frame = scrollExpandFrame(scrollExpandProgress(rect.top, window.innerHeight), reduce);
      if (mediaRef.current) {
        mediaRef.current.style.clipPath = scrollExpandClipPath(frame);
        mediaRef.current.style.transform = `scale(${frame.scale})`;
        mediaRef.current.style.opacity = String(frame.opacity);
      }
      if (sheenRef.current) {
        sheenRef.current.style.transform = `translate3d(${frame.sheen * 130}%, 0, 0) skewX(-14deg)`;
        sheenRef.current.style.opacity = String(0.25 + (1 - Math.abs(frame.sheen)) * 0.55);
      }
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        active = Boolean(entry?.isIntersecting);
        if (active) schedule();
      }, { rootMargin: '18% 0px 18% 0px' });
      observer.observe(root);
    }
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [reduce]);

  const variant = eventGradientVariant(seed ?? title);
  const initial = scrollExpandFrame(0, reduce);

  return (
    <div ref={rootRef} className={ended ? 'fx4-sexpand is-ended' : 'fx4-sexpand'} style={style} aria-hidden="true">
      <div
        ref={mediaRef}
        className="fx4-sexpand-media"
        style={{
          clipPath: scrollExpandClipPath(initial),
          transform: `scale(${initial.scale})`,
          opacity: initial.opacity,
        }}
      >
        {coverUrl ? (
          <img src={coverUrl} alt="" loading="lazy" decoding="async" draggable={false} />
        ) : (
          <>
            <span className={`fx4-sexpand-grad fx4-sexpand-grad--${variant}`} />
            <span className="fx4-sexpand-watermark">{eventWatermarkChar(title)}</span>
          </>
        )}
        <span ref={sheenRef} className="fx4-sexpand-sheen" />
        <span className="fx4-sexpand-badge">
          {eventDateBadge(eventAt)}
          <em>Class Memory</em>
        </span>
      </div>
    </div>
  );
}
