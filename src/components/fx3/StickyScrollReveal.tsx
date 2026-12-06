import './fx3-scroll.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from '../fx/scrollPause';
import {
  stickyActiveIndex,
  stickyLayerState,
  stickyPanelOpacity,
  stickyScrollProgress,
  stickySegmentFill,
} from './fx3ScrollHelpers';

export interface StickyScrollItem {
  id: string;
  title: string;
  /** 视觉卡上的小字标注（统计数字 / 分类名），可空 */
  kicker?: string;
  body: ReactNode;
  /** 视觉卡中央的图形（图标等），装饰性，整块 aria-hidden */
  visual: ReactNode;
  /** 面板底部的可选行动区（按钮 / 链接） */
  action?: ReactNode;
}

/**
 * StickyScrollReveal 粘性滚动揭示（第三轮 155）：视觉卡粘住不动，
 * 文案面板逐段滚过，视觉层（图标 + 标题 + 标注）随滚动进度交叉淡化切换。
 * - 桌面左右两栏（左粘性视觉、右文案），手机上下两段（视觉粘在上方）。
 * - 层样式（transform/opacity/filter）、面板透明度、分段填充都由 rAF 直接写 DOM，
 *   只有当前面板下标变化时才 setState（供 aria 与分段高亮）。
 * - 离屏暂停：IntersectionObserver 关掉滚动更新；全动态，
 *   prefers-reduced-motion 只减弱位移/模糊幅度，交叉淡化照常。
 */
export default function StickyScrollReveal({ items, className }: {
  items: StickyScrollItem[];
  className?: string;
}) {
  const reduce = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const panelRefs = useRef<Array<HTMLElement | null>>([]);
  const segmentRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeRef = useRef(0);
  const count = items.length;

  useEffect(() => {
    ensureFxScrollPause();
    const wrap = wrapRef.current;
    if (!wrap || count === 0) return undefined;
    let active = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!active) return;
      const rect = wrap.getBoundingClientRect();
      const progress = stickyScrollProgress(rect.top, rect.height, window.innerHeight || 0);
      for (let i = 0; i < count; i += 1) {
        const layer = stickyLayerState(progress, i, count, { reduce: Boolean(reduce) });
        const layerEl = layerRefs.current[i];
        if (layerEl) {
          layerEl.style.transform = `translate3d(0, ${layer.y}px, 0) scale(${layer.scale})`;
          layerEl.style.opacity = String(layer.opacity);
          layerEl.style.filter = layer.blur > 0.05 ? `blur(${layer.blur}px)` : 'none';
          layerEl.style.visibility = layer.opacity <= 0.01 ? 'hidden' : 'visible';
        }
        const panelEl = panelRefs.current[i];
        if (panelEl) {
          panelEl.style.opacity = String(stickyPanelOpacity(progress, i, count));
          panelEl.style.transform = `translate3d(0, ${Math.round((1 - layer.weight) * (reduce ? 4 : 10))}px, 0)`;
        }
        const segmentEl = segmentRefs.current[i];
        if (segmentEl) segmentEl.style.transform = `scaleX(${stickySegmentFill(progress, i, count)})`;
      }
      const index = stickyActiveIndex(progress, count);
      if (index >= 0 && index !== activeRef.current) {
        activeRef.current = index;
        setActiveIndex(index);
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
      }, { rootMargin: '5% 0px 5% 0px' });
      observer.observe(wrap);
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
  }, [count, reduce]);

  if (count === 0) return null;

  return (
    <div ref={wrapRef} className={['fx3-sticky', className].filter(Boolean).join(' ')}>
      <div className="fx3-sticky-grid">
        <div className="fx3-sticky-visual">
          <div className="fx3-sticky-card" aria-hidden="true">
            {items.map((item, i) => {
              const initial = stickyLayerState(0, i, count, { reduce: Boolean(reduce) });
              return (
                <div
                  key={item.id}
                  ref={el => { layerRefs.current[i] = el; }}
                  className="fx3-sticky-layer"
                  style={{
                    opacity: initial.opacity,
                    transform: `translate3d(0, ${initial.y}px, 0) scale(${initial.scale})`,
                    visibility: initial.opacity <= 0.01 ? 'hidden' : 'visible',
                  }}
                >
                  <span className="fx3-sticky-art">{item.visual}</span>
                  <strong className="fx3-sticky-layer-title">{item.title}</strong>
                  {item.kicker && <span className="fx3-sticky-layer-kicker">{item.kicker}</span>}
                </div>
              );
            })}
          </div>
          <div className="fx3-sticky-segments" aria-hidden="true">
            {items.map((item, i) => (
              <span key={item.id} className="fx3-sticky-segment">
                <span
                  ref={el => { segmentRefs.current[i] = el; }}
                  className="fx3-sticky-segment-fill"
                  style={{ transform: `scaleX(${stickySegmentFill(0, i, count)})` }}
                />
              </span>
            ))}
          </div>
        </div>
        <div className="fx3-sticky-panels">
          {items.map((item, i) => (
            <article
              key={item.id}
              ref={el => { panelRefs.current[i] = el; }}
              className={`fx3-sticky-panel${i === activeIndex ? ' is-active' : ''}`}
              aria-current={i === activeIndex ? 'true' : undefined}
              style={{ opacity: stickyPanelOpacity(0, i, count) }}
            >
              <span className="fx3-sticky-panel-index">{String(i + 1).padStart(2, '0')}</span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
              {item.action && <div className="fx3-sticky-panel-action">{item.action}</div>}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
