import './fx3-greetings.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { EASE } from '../../lib/motion';
import GlareLayer from '../fx4/GlareCard';
import {
  autoplayDelayMs,
  isAutoplayAllowed,
  nextCarouselIndex,
  normalizeCarouselIndex,
  prevCarouselIndex,
  swipeStep,
  testimonialMotion,
  type GreetingCardData,
} from './fx3GreetingsHelpers';

/**
 * AnimatedTestimonials 大卡轮播（效果 153）：页面上部一张大卡展示一条寄语，
 * 自动轮播 + 点按（箭头/圆点）切换，切换带缩放/位移/模糊过渡；
 * 离屏暂停自动轮播、滑回恢复；触屏左右滑切换。
 * 只动 transform/opacity/filter；减动效时幅度减小、节奏放慢，不停摆。
 * 数据由页面传入（复用已有寄语列表），本组件不发请求。
 */
export default function AnimatedTestimonials({ items }: { items: GreetingCardData[] }) {
  const reduce = useReducedMotion() ?? false;
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(false);
  const [docHidden, setDocHidden] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const count = items.length;
  const safeIndex = normalizeCarouselIndex(index, count);
  const current = count > 0 ? items[safeIndex] : undefined;
  const motionParams = testimonialMotion(reduce);
  const autoplayOn = isAutoplayAllowed({ inView, paused, docHidden, count });
  const delayMs = autoplayDelayMs(reduce);

  // 列表缩短（删寄语后重拉）时下标夹回有效范围。
  useEffect(() => {
    setIndex(prev => normalizeCarouselIndex(prev, count));
  }, [count]);

  // 离屏暂停自动轮播，滑回视口恢复。
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: '60px 0px', threshold: 0.12 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 切后台暂停，切回恢复。
  useEffect(() => {
    const onVisibility = () => setDocHidden(document.hidden);
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const goTo = useCallback((next: number, dir: number) => {
    setDirection(dir >= 0 ? 1 : -1);
    setIndex(normalizeCarouselIndex(next, count));
  }, [count]);

  const goNext = useCallback(() => {
    setDirection(1);
    setIndex(prev => nextCarouselIndex(prev, count));
  }, [count]);

  const goPrev = useCallback(() => {
    setDirection(-1);
    setIndex(prev => prevCarouselIndex(prev, count));
  }, [count]);

  // 自动轮播：每张停留 delayMs 后前进；手动切换会重置计时（依赖 safeIndex）。
  useEffect(() => {
    if (!autoplayOn) return;
    const timer = window.setTimeout(() => {
      setDirection(1);
      setIndex(prev => nextCarouselIndex(prev, count));
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [autoplayOn, safeIndex, count, delayMs]);

  if (!current) return null;

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touchStart.current = { x: t.clientX, y: t.clientY };
    setPaused(true);
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    setPaused(false);
    if (!start) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const step = swipeStep(t.clientX - start.x, t.clientY - start.y);
    if (step === 1) goNext();
    else if (step === -1) goPrev();
  };

  return (
    <section
      ref={rootRef}
      className="fx3-testimonials"
      aria-roledescription="carousel"
      aria-label="精选寄语轮播"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false); }}
    >
      <div className="fx3-testimonials-head">
        <span className="fx3-testimonials-label">精选寄语</span>
        <span className="fx3-testimonials-count">{safeIndex + 1} / {count}</span>
      </div>
      <div
        className="fx3-testimonials-stage"
        tabIndex={0}
        role="group"
        aria-label={`第 ${safeIndex + 1} 条寄语，共 ${count} 条，可左右滑动切换`}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => { touchStart.current = null; setPaused(false); }}
        onKeyDown={e => {
          if (e.key === 'ArrowRight') goNext();
          else if (e.key === 'ArrowLeft') goPrev();
        }}
      >
        <div className="fx3-testimonials-ghost fx3-testimonials-ghost-b" aria-hidden />
        <div className="fx3-testimonials-ghost fx3-testimonials-ghost-a" aria-hidden />
        <AnimatePresence initial={false} custom={direction} mode="wait">
          <motion.article
            key={`${current.id}-${safeIndex}`}
            className="fx3-testimonials-card"
            custom={direction}
            initial={{
              opacity: 0,
              x: direction * motionParams.enterX,
              scale: motionParams.scaleFrom,
              filter: `blur(${motionParams.blurPx}px)`,
            }}
            animate={{ opacity: 1, x: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{
              opacity: 0,
              x: direction * -motionParams.exitX,
              scale: motionParams.scaleFrom,
              filter: `blur(${motionParams.blurPx}px)`,
            }}
            transition={{ duration: motionParams.duration, ease: EASE }}
          >
            <div className="fx3-testimonials-quote" aria-hidden>“</div>
            <div className="fx3-testimonials-content">{current.content}</div>
            <div className="fx3-testimonials-foot">
              <span className="fx3-testimonials-avatar" aria-hidden>{current.initial}</span>
              <span>
                <span className="fx3-testimonials-sig">{current.signature}</span>
                {current.dateLabel && <span className="fx3-testimonials-date" style={{ display: 'block' }}>{current.dateLabel}</span>}
              </span>
            </div>
            {/* fx4 批次3：264 GlareCard 眩光层（指针跟随/触屏扫过，只动 transform/opacity，轮播逻辑不变） */}
            <GlareLayer />
          </motion.article>
        </AnimatePresence>
      </div>
      {count > 1 && (
        <>
          <div className="fx3-testimonials-controls">
            <button type="button" className="fx3-testimonials-nav" aria-label="上一条寄语" onClick={goPrev}>‹</button>
            <div className="fx3-testimonials-dots">
              {items.map((item, i) => (
                <button
                  key={`${item.id}-${i}`}
                  type="button"
                  className={`fx3-testimonials-dot${i === safeIndex ? ' is-active' : ''}`}
                  aria-label={`看第 ${i + 1} 条寄语`}
                  aria-current={i === safeIndex || undefined}
                  onClick={() => goTo(i, i >= safeIndex ? 1 : -1)}
                >
                  <i aria-hidden />
                </button>
              ))}
            </div>
            <button type="button" className="fx3-testimonials-nav" aria-label="下一条寄语" onClick={goNext}>›</button>
          </div>
          <div className="fx3-testimonials-progress" aria-hidden>
            {autoplayOn ? (
              <motion.div
                key={`p-${safeIndex}-${delayMs}`}
                className="fx3-testimonials-progress-fill"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: delayMs / 1000, ease: 'linear' }}
              />
            ) : (
              <div className="fx3-testimonials-progress-fill" style={{ transform: 'scaleX(0)' }} />
            )}
          </div>
        </>
      )}
    </section>
  );
}
