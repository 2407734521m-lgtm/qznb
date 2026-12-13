/**
 * GlassCarousel（原库 GlassCarousel.vue + upstream/GlassCarouselIndicator.vue 的 React 版）。
 *
 * 原库参数对照（见 ~/workspace/liquidglass-batch2-spec.md §5）：
 * - 面圆角 22px；横向默认 slideSize 72%，纵向默认 height × 0.66；height 默认 '20rem'（320px）
 * - 激活面 scale 1 / opacity 1，其余 scale 0.94 / opacity 0.64，
 *   过渡 opacity 250ms ease、transform 340ms cubic-bezier(.22,.85,.29,1)
 * - 淡出遮罩 edge clamp(20px, 11%, 68px)；箭头/播放钮 44px；圆点按钮横向 30×42px、纵向 42×26px，点 7×7px
 * - 指示器横向 16×7px、纵向 7×16px，位置平滑移动（原库 SPRINGS.slide omega 14 / zeta 0.75，
 *   液态拉伸与玻璃高光层不移植，见规格 §5.7）
 * - interval 无效值（≤0/非有限）→ 5000；playing 初值 = autoplay；reduced-motion 挂载即停播
 * - 控制条初次进入视口后才播放入场动画（440ms cubic-bezier(.2,.8,.3,1)）
 *
 * 降档（不移植，见规格 §7）：
 * - 真 WebGL 折射不开；`bend` 只保留签名，视觉无操作（不做 SVG feDisplacementMap 置换，
 *   也不做 ≤8° 透视近似——本批缺省无操作）
 * - view-timeline 逐帧联动降为两档（激活 1/1，其余 0.94/0.64）
 * - `@ui-sdk/vue/carousel` 引擎手写：framer-motion translate + pointer 拖拽，不引新依赖
 * - 圆点胶囊的 GlassLayer 用 `.glass-piece--soft`（blur 16px + 55% 白底）替代
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface GlassCarouselItem {
  id: string | number;
  label?: string;
}

export interface GlassCarouselLabels {
  previous?: string;
  next?: string;
  pages?: string;
  page?: string;
  play?: string;
  pause?: string;
}

export interface GlassCarouselProps<Slide extends GlassCarouselItem> {
  items: readonly Slide[];
  /** Carousel 的 aria-label（原库必填）。 */
  label: string;
  orientation?: 'horizontal' | 'vertical';
  /** 非受控初始页。 */
  defaultPage?: number;
  /** 受控当前页。 */
  page?: number;
  onPageChange?: (page: number) => void;
  height?: number | string;
  slideSize?: number | string;
  loop?: boolean;
  fade?: boolean;
  /**
   * 折射弯曲（原库 SVG feDisplacementMap 置换）。CSS 版视觉无操作，
   * 只保留签名，调用方不要以为已生效。
   */
  bend?: boolean;
  /** 自动播放间隔 ms；无效值（≤0/非有限）→ 5000（原库行为）。 */
  interval?: number;
  autoplay?: boolean;
  labels?: GlassCarouselLabels;
  /** 自定义幻灯片内容 (item, index) => 内容；不传则渲染 item.label。 */
  children?: (item: Slide, index: number) => ReactNode;
  className?: string;
}

const GAP = 12;

function cssLength(size: number | string | undefined): string | undefined {
  if (size === undefined) return undefined;
  return typeof size === 'number' ? `${size}px` : size;
}

function resolveInterval(value: number | undefined): number {
  const v = value ?? 5000;
  return Number.isFinite(v) && v > 0 ? v : 5000;
}

export default function GlassCarousel<Slide extends GlassCarouselItem>({
  items,
  label,
  orientation = 'horizontal',
  defaultPage = 0,
  page: controlledPage,
  onPageChange,
  height = '20rem',
  slideSize,
  loop = false,
  fade = true,
  bend: _bend,
  interval: intervalProp,
  autoplay = false,
  labels,
  children,
  className,
}: GlassCarouselProps<Slide>) {
  const vertical = orientation === 'vertical';
  const multiple = items.length > 1;
  const count = items.length;
  const reduceMotion = useReducedMotion();

  const [innerPage, setInnerPage] = useState(() =>
    count === 0 ? 0 : Math.min(Math.max(defaultPage, 0), count - 1),
  );
  const page = controlledPage ?? innerPage;
  const clampedPage = count === 0 ? 0 : Math.min(Math.max(page, 0), count - 1);

  const goTo = useCallback(
    (next: number) => {
      if (count === 0) return;
      let target = next;
      if (loop) {
        target = ((next % count) + count) % count;
      } else {
        target = Math.min(Math.max(next, 0), count - 1);
      }
      if (controlledPage === undefined) setInnerPage(target);
      onPageChange?.(target);
    },
    [count, loop, controlledPage, onPageChange],
  );
  const goNext = useCallback(() => goTo(clampedPage + 1), [goTo, clampedPage]);
  const goPrev = useCallback(() => goTo(clampedPage - 1), [goTo, clampedPage]);

  // rotation：有轮播才有播放/暂停钮（原库：multiple && (autoplay || interval !== undefined)）
  const rotation = multiple && (autoplay || intervalProp !== undefined);
  const interval = resolveInterval(intervalProp);
  const [playing, setPlaying] = useState(autoplay);
  useEffect(() => {
    if (!rotation) setPlaying(false);
  }, [rotation]);
  useEffect(() => {
    setPlaying(autoplay);
  }, [autoplay]);
  useEffect(() => {
    if (reduceMotion) setPlaying(false);
  }, [reduceMotion]);

  useEffect(() => {
    if (!playing || !multiple) return;
    const timer = window.setInterval(() => {
      goTo(clampedPage + 1);
    }, interval);
    return () => window.clearInterval(timer);
  }, [playing, multiple, interval, goTo, clampedPage]);

  // 控制条初次进入视口后才播放入场动画（原库 IntersectionObserver）。
  const controlsRef = useRef<HTMLDivElement>(null);
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    const element = controlsRef.current;
    if (!element || arrived) return;
    if (typeof IntersectionObserver === 'undefined') {
      setArrived(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      setArrived(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [arrived, multiple]);

  // 轨道位移：按实测容器尺寸算（slideSize 72% + gap 12px，激活项居中）。
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState(0);
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const measure = () => {
      setViewportSize(vertical ? element.clientHeight : element.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [vertical]);

  const slideFraction =
    typeof slideSize === 'number'
      ? viewportSize > 0
        ? slideSize / viewportSize
        : 0.72
      : 0.72;
  const slidePx = vertical
    ? typeof slideSize === 'number'
      ? slideSize
      : viewportSize * 0.66
    : viewportSize * slideFraction;
  const step = slidePx + GAP;
  const offset = Math.max((viewportSize - slidePx) / 2, 0);
  const trackPos = multiple ? offset - clampedPage * step : offset;

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!multiple) return;
    const prevKey = vertical ? 'ArrowUp' : 'ArrowLeft';
    const nextKey = vertical ? 'ArrowDown' : 'ArrowRight';
    if (event.key === prevKey) {
      event.preventDefault();
      goPrev();
    } else if (event.key === nextKey) {
      event.preventDefault();
      goNext();
    } else if (event.key === 'Home') {
      event.preventDefault();
      goTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      goTo(count - 1);
    }
  };

  const prevDisabled = !multiple || (!loop && clampedPage <= 0);
  const nextDisabled = !multiple || (!loop && clampedPage >= count - 1);
  const prevLabel = labels?.previous ?? 'Previous slide';
  const nextLabel = labels?.next ?? 'Next slide';
  const pagesLabel = labels?.pages ?? 'Choose a slide';
  const pageLabel = labels?.page ?? 'Slide';
  const playLabel = labels?.play ?? 'Play slideshow';
  const pauseLabel = labels?.pause ?? 'Pause slideshow';

  const rootStyle = {
    '--glass-carousel-height': cssLength(height),
    '--glass-carousel-slide-size': cssLength(slideSize),
  } as CSSProperties;

  return (
    <div
      className={['glass-carousel', className].filter(Boolean).join(' ')}
      data-vertical={vertical || undefined}
      data-fade={(fade && multiple) || undefined}
      data-arrived={arrived || undefined}
      style={rootStyle}
      role="region"
      aria-label={label}
      aria-roledescription="carousel"
      onKeyDown={onKeyDown}
    >
      <div className="glass-carousel-frame">
        <div className="glass-carousel-screen">
          <div className="glass-carousel-optics">
            <div ref={viewportRef} className="glass-carousel-viewport" tabIndex={0}>
              <motion.div
                className="glass-carousel-track"
                animate={vertical ? { y: trackPos } : { x: trackPos }}
                transition={
                  reduceMotion ? { duration: 0 } : { duration: 0.34, ease: [0.22, 0.85, 0.29, 1] }
                }
                drag={multiple ? (vertical ? 'y' : 'x') : false}
                dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                dragElastic={0.12}
                onDragEnd={(_event, info) => {
                  const delta = vertical ? info.offset.y : info.offset.x;
                  if (delta < -50 || info.velocity[vertical ? 'y' : 'x'] < -500) goNext();
                  else if (delta > 50 || info.velocity[vertical ? 'y' : 'x'] > 500) goPrev();
                }}
              >
                {items.map((item, index) => {
                  const active = index === clampedPage;
                  return (
                    <div
                      key={item.id}
                      className="glass-carousel-item"
                      data-active={active || undefined}
                      aria-label={item.label}
                      aria-roledescription="slide"
                      aria-current={active || undefined}
                    >
                      <div className="glass-carousel-face">
                        {children ? children(item, index) : item.label}
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            </div>
          </div>
        </div>

        {multiple && (
          <>
            <button
              type="button"
              className="glass-carousel-arrow glass-carousel-chrome is-previous"
              aria-label={prevLabel}
              aria-disabled={prevDisabled}
              disabled={prevDisabled}
              onClick={goPrev}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 5 7 7-7 7" />
              </svg>
            </button>
            <button
              type="button"
              className="glass-carousel-arrow glass-carousel-chrome is-next"
              aria-label={nextLabel}
              aria-disabled={nextDisabled}
              disabled={nextDisabled}
              onClick={goNext}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m9 5 7 7-7 7" />
              </svg>
            </button>
          </>
        )}
      </div>

      {multiple && (
        <div ref={controlsRef} className="glass-carousel-controls">
          <div className="glass-carousel-control-shell">
            {rotation && (
              <button
                type="button"
                className="glass-carousel-play glass-carousel-chrome"
                aria-label={playing ? pauseLabel : playLabel}
                aria-pressed={playing}
                onClick={() => setPlaying((v) => !v)}
              >
                {playing ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M9 6v12m6-12v12" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M9 5.8a.75.75 0 0 0-1.15.63v11.14a.75.75 0 0 0 1.15.63l8.6-5.57a.75.75 0 0 0 0-1.26Z" />
                  </svg>
                )}
              </button>
            )}
            <div
              className={`glass-carousel-pill glass-carousel-chrome glass-piece--soft${rotation ? ' has-play' : ''}`}
              data-glass-host
            >
              <div
                className="glass-carousel-dots"
                role="group"
                aria-label={pagesLabel}
                aria-orientation={orientation}
              >
                <div className="glass-carousel-dot-row">
                  <span
                    className="glass-carousel-indicator"
                    data-vertical={vertical || undefined}
                    aria-hidden="true"
                    style={{
                      transform: vertical
                        ? `translate(-50%, -50%) translateY(${clampedPage * 26}px)`
                        : `translate(-50%, -50%) translateX(${clampedPage * 30}px)`,
                    }}
                  />
                  {items.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      className="glass-carousel-dot"
                      data-carousel-page={index + 1}
                      aria-label={`${pageLabel} ${index + 1}`}
                      aria-current={index === clampedPage || undefined}
                      onClick={() => goTo(index)}
                    >
                      <span className="glass-carousel-dot-mark" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
