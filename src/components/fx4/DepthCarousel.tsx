import './fx4-gallery.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import BlurImg from '../fx/BlurImg';
import {
  clampDepthIndex,
  depthAutoplayMs,
  depthDragOffset,
  depthSwipeDelta,
  depthTapAction,
  depthTransform,
  depthWindow,
  nextDepthIndex,
} from './fx4GalleryHelpers';
import { useFx4InView } from './useFx4InView';

export interface DepthPhotoItem {
  id: number;
  url?: string | null;
  caption?: string | null;
}

/**
 * DepthCarousel 纵深轮播（fx4 批次3 · 254）：相册详情照片区上方的 3D 预览。
 * 中心照片最大最亮，两侧后退、缩小、变暗并转角朝向中心（只动
 * transform/opacity/filter）；横滑或点两侧照片切换中心，点中心照片打开
 * 页面既有查看器（复用 setView 逻辑）。自动推进离屏/切后台暂停，拖动与
 * 悬停时暂停一轮；只渲染中心 ±3 张窗口。数据复用已有 photos + photoUrls，
 * 零新增请求；减弱动效只收浅纵深、放慢推进，不静止。
 */
export default function DepthCarousel({ items, onOpen }: {
  items: DepthPhotoItem[];
  onOpen: (id: number) => void;
}) {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLDivElement>();
  const [active, setActive] = useState(0);
  const [dragOffset, setDragOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartX = useRef<number | null>(null);
  const dragMoved = useRef(false);
  const pauseUntilRef = useRef(0);

  const count = items.length;
  const center = clampDepthIndex(active, count);

  const go = useCallback((delta: number) => {
    setActive(prev => nextDepthIndex(prev, delta, count));
  }, [count]);

  // 自动推进：仅在屏内、页面可见、未拖动且不在手动暂停窗内时前进一格。
  useEffect(() => {
    if (count <= 1 || !inView || dragging) return undefined;
    const timer = window.setInterval(() => {
      if (Date.now() < pauseUntilRef.current) return;
      go(1);
    }, depthAutoplayMs(reduce));
    return () => window.clearInterval(timer);
  }, [count, inView, dragging, reduce, go]);

  if (count === 0 || center < 0) return null;

  const pauseAutoplay = () => { pauseUntilRef.current = Date.now() + depthAutoplayMs(reduce); };

  const handleTap = (index: number, offset: number) => {
    pauseAutoplay();
    if (depthTapAction(offset) === 'open') onOpen(items[index].id);
    else setActive(index);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    dragStartX.current = e.clientX;
    dragMoved.current = false;
    setDragging(true);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartX.current === null) return;
    const dx = e.clientX - dragStartX.current;
    if (Math.abs(dx) > 6) dragMoved.current = true;
    setDragOffset(depthDragOffset(dx, reduce));
  };
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartX.current === null) return;
    const delta = depthSwipeDelta(e.clientX - dragStartX.current);
    dragStartX.current = null;
    setDragging(false);
    setDragOffset(0);
    if (delta !== 0) {
      pauseAutoplay();
      go(delta);
    }
  };

  const windowItems = depthWindow(center, count);

  return (
    <section ref={ref} className="fx4-depth" aria-label="照片纵深预览">
      <div className="fx4-depth-head">
        <h3>照片预览</h3>
        <span>{center + 1} / {count} · 点中心照片查看大图</span>
      </div>
      <div
        className="fx4-depth-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onMouseEnter={pauseAutoplay}
      >
        <div className="fx4-depth-scene">
          {windowItems.map(({ index, offset }) => {
            const item = items[index];
            const t = depthTransform(offset + dragOffset, reduce);
            const style = {
              transform: `translate3d(${t.x}px, 0, ${t.z}px) rotateY(${t.rotateY}deg) scale(${t.scale})`,
              opacity: t.opacity,
              filter: `brightness(${t.brightness})`,
              zIndex: 10 - Math.abs(offset),
              pointerEvents: t.opacity === 0 ? 'none' : 'auto',
            } as CSSProperties;
            return (
              <button
                key={item.id}
                type="button"
                className="fx4-depth-card"
                style={style}
                data-reduced={reduce ? 'true' : 'false'}
                data-dragging={dragging ? 'true' : 'false'}
                aria-label={offset === 0 ? '查看这张照片' : '把这张照片移到中间'}
                onClick={() => { if (!dragMoved.current) handleTap(index, offset); }}
              >
                {item.url && <BlurImg src={item.url} alt={item.caption ?? ''} />}
                {offset === 0 && item.caption && <span className="fx4-depth-cap">{item.caption}</span>}
              </button>
            );
          })}
        </div>
        {count > 1 && (
          <>
            <button type="button" className="fx4-depth-nav fx4-depth-prev" aria-label="上一张照片"
              onClick={() => { pauseAutoplay(); go(-1); }}>‹</button>
            <button type="button" className="fx4-depth-nav fx4-depth-next" aria-label="下一张照片"
              onClick={() => { pauseAutoplay(); go(1); }}>›</button>
          </>
        )}
      </div>
      {count > 1 && (
        <div className="fx4-depth-dots" role="group" aria-label="照片位置">
          {items.slice(0, 12).map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={`fx4-depth-dot${index === center ? ' on' : ''}`}
              aria-label={`第 ${index + 1} 张照片`}
              aria-pressed={index === center}
              onClick={() => { pauseAutoplay(); setActive(index); }}
            />
          ))}
        </div>
      )}
    </section>
  );
}
