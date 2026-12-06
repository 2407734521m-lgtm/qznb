import './fx3-scroll.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { activeIndexFromTops, timelineProgress, TIMELINE_FOCUS_RATIO } from './fx3ScrollHelpers';

/**
 * FxTimeline 时间线滚动进度（第三轮 154）：纵向时间线加滚动进度线与当前节点跟踪。
 * - 进度线：焦点线（视口 55% 处）扫过容器多少，莓红填充就 scaleY 到多少，进度头沿轨道下滑；
 *   填充与进度头只写 DOM transform，不触发 React 重渲染。
 * - 当前节点：最后一个顶部越过焦点线的条目（[data-fx3-timeline-item]），
 *   变化时才经 onActiveChange 通知页面给卡片/节点上状态类。
 * - 条目入场由页面用 BlurFade 包裹（进视口淡入上浮 + 节点放大落定，见 fx3-scroll.css）。
 * 持续型滚动动画：rAF 节流 + IntersectionObserver 离屏暂停；只动 transform/opacity。
 */
export default function FxTimeline({ children, onActiveChange, className }: {
  children: ReactNode;
  /** 当前节点下标变化时回调（-1 表示还没读到第一条） */
  onActiveChange?: (index: number) => void;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const headRef = useRef<HTMLSpanElement>(null);
  const activeRef = useRef(-1);
  const callbackRef = useRef(onActiveChange);

  useEffect(() => { callbackRef.current = onActiveChange; }, [onActiveChange]);

  useEffect(() => {
    ensureFxScrollPause();
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    let active = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!active) return;
      // 先批量读 rect 再批量写样式，避免读写交错逼浏览器逐帧重排。
      const rect = wrap.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 0;
      const items = wrap.querySelectorAll<HTMLElement>('[data-fx3-timeline-item]');
      const tops: number[] = [];
      items.forEach(item => tops.push(item.getBoundingClientRect().top));
      const progress = timelineProgress(rect.top, rect.height, viewportHeight);
      const index = activeIndexFromTops(tops, viewportHeight * TIMELINE_FOCUS_RATIO);
      if (fillRef.current) fillRef.current.style.transform = `scaleY(${progress})`;
      if (headRef.current) {
        headRef.current.style.transform = `translate(-50%, ${Math.round(progress * rect.height)}px)`;
        headRef.current.style.opacity = progress > 0.001 ? '1' : '0';
      }
      if (index !== activeRef.current) {
        activeRef.current = index;
        callbackRef.current?.(index);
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
      }, { rootMargin: '10% 0px 10% 0px' });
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
  }, []);

  return (
    <div ref={wrapRef} className={['fx3-tl', className].filter(Boolean).join(' ')}>
      <span className="fx3-tl-rail" aria-hidden="true">
        <span ref={fillRef} className="fx3-tl-fill" />
        <span ref={headRef} className="fx3-tl-head" />
      </span>
      {children}
    </div>
  );
}
