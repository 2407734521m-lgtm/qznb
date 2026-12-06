import './fx3-cards.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import BlurImg from '../fx/BlurImg';
import {
  carouselAutoplayMs,
  carouselCardScale,
  clampCarouselIndex,
  isDragClick,
  nextCarouselIndex,
} from './fx3CardsHelpers';

export interface CarouselAlbumItem {
  id: number;
  title: string;
  category: string;
  /** 已签名可直接展示的封面地址；无封面为 null/undefined */
  coverUrl?: string | null;
  count: number;
}

/**
 * AppleCardsCarousel 大卡轮播（fx3 批次3 · 145）：相册页顶部横滑大卡区。
 * 触屏走原生 scroll-snap 横滑，桌面鼠标可按住拖动滚动；当前卡展开
 * （缩放回 1 + 展开「打开相册」区），点非当前卡先滑到它、点当前卡进详情。
 * 自动推进离屏暂停、用户交互后暂停一轮；只动 transform/opacity。
 * 全动态：prefers-reduced-motion 只减弱缩放差并放慢推进，不静止。
 */
export default function AppleCardsCarousel({ items, onOpen }: {
  items: CarouselAlbumItem[];
  onOpen: (id: number) => void;
}) {
  const reduce = useReducedMotion() === true;
  const trackRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const [inView, setInView] = useState(false);
  const [dragging, setDragging] = useState(false);
  const activeRef = useRef(0);
  const interactedAtRef = useRef(0);
  const scrollRafRef = useRef(0);
  const dragRef = useRef<{ startX: number; startScroll: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);

  const total = items.length;

  const scrollToIndex = useCallback((index: number) => {
    const track = trackRef.current;
    const card = cardRefs.current[clampCarouselIndex(index, total)];
    if (!track || !card) return;
    const left = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2;
    track.scrollTo({ left, behavior: 'smooth' });
  }, [total]);

  // 离屏暂停自动推进（中成本一屏一处：看不见就不滚）
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => setInView(Boolean(entry?.isIntersecting)), { threshold: 0.15 });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);

  // 自动推进：离屏、拖动中、刚交互过（一个周期内）都不推进
  useEffect(() => {
    if (!inView || total <= 1 || dragging) return undefined;
    const intervalMs = carouselAutoplayMs(reduce);
    const timer = window.setInterval(() => {
      if (Date.now() - interactedAtRef.current < intervalMs) return;
      scrollToIndex(nextCarouselIndex(activeRef.current, total));
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [inView, total, dragging, reduce, scrollToIndex]);

  useEffect(() => () => window.cancelAnimationFrame(scrollRafRef.current), []);

  // 滚动中以 rAF 节流推算居中卡，只在下标变化时 setState（不逐帧重渲染）
  const handleScroll = () => {
    if (scrollRafRef.current) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const track = trackRef.current;
      if (!track || total === 0) return;
      const center = track.scrollLeft + track.clientWidth / 2;
      let best = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      cardRefs.current.forEach((card, i) => {
        if (!card) return;
        const dist = Math.abs(card.offsetLeft + card.offsetWidth / 2 - center);
        if (dist < bestDist) { bestDist = dist; best = i; }
      });
      if (best !== activeRef.current) {
        activeRef.current = best;
        setActive(best);
      }
    });
  };

  const markInteracted = () => { interactedAtRef.current = Date.now(); };

  // 桌面鼠标拖动滚动（触屏走原生横滑，不拦截）
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    markInteracted();
    if (e.pointerType !== 'mouse') return;
    const track = trackRef.current;
    if (!track) return;
    dragRef.current = { startX: e.clientX, startScroll: track.scrollLeft, moved: false };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const track = trackRef.current;
    if (!drag || !track || e.pointerType !== 'mouse') return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && !isDragClick(dx, 0)) {
      drag.moved = true;
      setDragging(true);
    }
    if (drag.moved) track.scrollLeft = drag.startScroll - dx;
  };
  const endDrag = () => {
    if (dragRef.current?.moved) {
      suppressClickRef.current = true;
      setDragging(false);
      scrollToIndex(activeRef.current);
    }
    dragRef.current = null;
  };

  const handleCardClick = (index: number, id: number) => {
    markInteracted();
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (index === activeRef.current) onOpen(id);
    else scrollToIndex(index);
  };

  if (total === 0) return null;

  const idleScale = carouselCardScale(1, reduce);

  return (
    <section className="fx3-acc" aria-label="精选相册轮播">
      <div className="fx3-acc-head">
        <h2 className="fx3-acc-title">
          精选相册
          <small>左右滑动看看，点当前卡打开相册</small>
        </h2>
        {total > 1 && (
          <div className="fx3-acc-nav">
            <button type="button" className="fx3-acc-arrow" aria-label="上一张"
              onClick={() => { markInteracted(); scrollToIndex(clampCarouselIndex(activeRef.current - 1, total)); }}>‹</button>
            <button type="button" className="fx3-acc-arrow" aria-label="下一张"
              onClick={() => { markInteracted(); scrollToIndex(nextCarouselIndex(activeRef.current, total)); }}>›</button>
          </div>
        )}
      </div>
      <div
        ref={trackRef}
        className={`fx3-acc-track${dragging ? ' is-dragging' : ''}`}
        style={{ '--fx3-acc-idle-scale': idleScale } as CSSProperties}
        onScroll={handleScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={endDrag}
        onTouchStart={markInteracted}
        onWheel={markInteracted}
      >
        {items.map((item, i) => (
          <button
            key={item.id}
            type="button"
            ref={el => { cardRefs.current[i] = el; }}
            className={`fx3-acc-card${i === active ? ' is-active' : ''}`}
            aria-label={i === active ? `打开相册 ${item.title}` : `查看相册 ${item.title}`}
            onClick={() => handleCardClick(i, item.id)}
          >
            <span className="fx3-acc-cover">
              {item.coverUrl
                ? <BlurImg src={item.coverUrl} alt="" draggable={false} />
                : <span style={{ fontSize: 44 }}>{(item.title || '?').slice(0, 1)}</span>}
            </span>
            <span className="fx3-acc-body" style={{ display: 'block' }}>
              <span className="fx3-acc-cardtitle" style={{ display: 'block' }}>{item.title}</span>
              <span className="fx3-acc-meta" style={{ display: 'block' }}>{item.category} · {item.count} 张照片</span>
              <span className="fx3-acc-expand">
                <span className="fx3-acc-badge">Class Memory 精选</span>
                <span className="fx3-acc-open">打开相册</span>
              </span>
            </span>
          </button>
        ))}
      </div>
      {total > 1 && (
        <div className="fx3-acc-dots" role="group" aria-label="轮播位置">
          {items.map((item, i) => (
            <button key={item.id} type="button"
              className={`fx3-acc-dot${i === active ? ' is-active' : ''}`}
              aria-label={`第 ${i + 1} 张：${item.title}`}
              aria-current={i === active || undefined}
              onClick={() => { markInteracted(); scrollToIndex(i); }} />
          ))}
        </div>
      )}
    </section>
  );
}
