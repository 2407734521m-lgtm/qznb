import './fx2.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';

/**
 * 视差长廊（ParallaxScroll）：思路借鉴 Aceternity ParallaxScroll（免费层），自研实现。
 * Album 展示带新增一区：相册封面三列排布，滚动时各列以不同速度纵向位移（视差长廊），
 * 只写列 transform、rAF 节流、IO 门控（离屏不跑）。图片复用页面已有签名封面，
 * 不新增请求；点按进相册详情（原跳转不变）。
 * reduced-motion：速度差减半保留动态。封面不足 6 张不渲染（页面亦门控）。
 */

export type ParallaxItem = { id: number; title: string; coverUrl: string | null };

export const PARALLAX_MIN_ITEMS = 6;
export const PARALLAX_MAX_ITEMS = 12;
export const PARALLAX_COLUMNS = 3;
/** 各列速度（px 全程位移，负=逆向）；reduced 时整体减半。 */
export const PARALLAX_SPEEDS = [-34, 22, -48] as const;

/** 区块穿过视口的进度：区块顶在视口底=0，区块底在视口顶=1，钳制 0..1。 */
export function parallaxProgress(rectTop: number, rectHeight: number, viewportHeight: number): number {
  const span = rectHeight + viewportHeight;
  if (span <= 0 || !Number.isFinite(rectTop)) return 0;
  const raw = (viewportHeight - rectTop) / span;
  return Math.min(1, Math.max(0, raw));
}

/** 列偏移：进度 0.5 为中位 0，向两端对称位移。 */
export function columnOffset(progress: number, speedPx: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0.5));
  return (p - 0.5) * speedPx + 0;
}

/** 轮转分列（保持原顺序的相对次序），cols<=0 回单列。 */
export function splitColumns<T>(items: readonly T[], cols: number): T[][] {
  const count = cols > 0 ? Math.floor(cols) : 1;
  const columns: T[][] = Array.from({ length: count }, () => []);
  items.forEach((item, index) => columns[index % count].push(item));
  return columns;
}

export function parallaxSpeeds(reducedMotion: boolean): number[] {
  return PARALLAX_SPEEDS.map(speed => (reducedMotion ? speed / 2 : speed));
}

const ASPECTS = ['3 / 4', '1 / 1', '4 / 5', '3 / 4', '4 / 5', '1 / 1'] as const;

export default function ParallaxScroll({ items, onOpen }: {
  items: ParallaxItem[];
  onOpen: (id: number) => void;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const columnRefs = useRef<Array<HTMLDivElement | null>>([]);

  const usable = items.filter(item => item.coverUrl).slice(0, PARALLAX_MAX_ITEMS);

  useEffect(() => {
    ensureFxScrollPause();
    const section = sectionRef.current;
    if (!section) return undefined;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const speeds = parallaxSpeeds(reducedMotion);
    let active = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    const update = () => {
      raf = 0;
      if (!active) return;
      const rect = section.getBoundingClientRect();
      const progress = parallaxProgress(rect.top, rect.height, window.innerHeight || 0);
      columnRefs.current.forEach((column, index) => {
        if (column) column.style.transform = `translateY(${columnOffset(progress, speeds[index] ?? 0).toFixed(1)}px)`;
      });
    };
    const schedule = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        active = Boolean(entry?.isIntersecting);
        if (active) schedule();
      }, { rootMargin: '12% 0px 12% 0px' });
      observer.observe(section);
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

  if (usable.length < PARALLAX_MIN_ITEMS) return null;
  const columns = splitColumns(usable, PARALLAX_COLUMNS);

  return (
    <section ref={sectionRef} className="fx2-parallax" aria-label="视差长廊">
      <div className="fx2-parallax-head">
        <h3>视差长廊</h3>
        <p>滚动时封面以不同速度流过，点一张进相册</p>
      </div>
      <div className="fx2-parallax-cols">
        {columns.map((column, colIndex) => (
          <div
            key={colIndex}
            ref={node => { columnRefs.current[colIndex] = node; }}
            className="fx2-parallax-col"
          >
            {column.map((item, itemIndex) => (
              <button
                key={item.id}
                type="button"
                className="fx2-parallax-card"
                style={{ aspectRatio: ASPECTS[(colIndex * 2 + itemIndex) % ASPECTS.length] }}
                onClick={() => onOpen(item.id)}
                aria-label={`打开相册 ${item.title}`}
              >
                <img src={item.coverUrl ?? undefined} alt="" loading="lazy" draggable={false} />
                <span>{item.title}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
