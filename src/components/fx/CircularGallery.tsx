import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from './scrollPause';

/**
 * 环形画廊（CircularGallery）：思路借鉴 React Bits CircularGallery
 * （MIT + Commons Clause，可用在产品里、不可转售组件本身），
 * 本文件为自研 CSS 3D + pointer 实现，零新依赖。
 *
 * 卡片按 rotateY(i*step) translateZ(radius) 排成 3D 环；横向拖拽旋转、
 * 松手惯性衰减后吸附最近卡，位移小于 6px 的点按打开卡片。
 * 方向锁定口径对齐 StackCards：纵向占优放行页面滚动（touch-action: pan-y）。
 * 慢速自转只在可见、非交互、非滚动、文档可见时跑，rAF 直写 transform；
 * prefers-reduced-motion 无自转无惯性，拖拽与短吸附保留（弱动态）。
 */

export const GALLERY_CARD_WIDTH = 160;
export const GALLERY_DRAG_DEG_PER_PX = 0.35;
export const GALLERY_TAP_MAX_PX = 6;

const AUTO_ROTATE_DEG_PER_SEC = 6;
const INERTIA_MIN_DEG_PER_SEC = 24;
const SNAP_MS = 260;
const REDUCED_SNAP_MS = 140;

export type GalleryDragLock = 'horizontal' | 'vertical' | 'pending';

/** 方向锁定：|dx|>10 且 |dx|>|dy| 才捕获为横向拖拽；纵向占优放行滚动。 */
export function galleryDragLock(dx: number, dy: number): GalleryDragLock {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 'pending';
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax > 10 && ax > ay) return 'horizontal';
  if (ay > 10 && ay >= ax) return 'vertical';
  return 'pending';
}

/** 每张卡的角度步长；数量非法时回 0。 */
export function galleryStepDeg(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return 360 / Math.floor(count);
}

/** 当前旋转角下最靠前的卡片下标：front 满足 rotation + index*step ≡ 0。 */
export function snapGalleryIndex(rotationDeg: number, count: number): number {
  if (!Number.isFinite(rotationDeg) || !Number.isFinite(count) || count <= 0) return 0;
  const total = Math.floor(count);
  const step = galleryStepDeg(total);
  const raw = Math.round(-rotationDeg / step);
  return ((raw % total) + total) % total;
}

/** 离当前旋转角最近的吸附角（选最近的等价角，不多转一整圈）。 */
export function snapGalleryRotation(rotationDeg: number, count: number): number {
  if (!Number.isFinite(rotationDeg) || !Number.isFinite(count) || count <= 0) return 0;
  const step = galleryStepDeg(count);
  const snapped = Math.round(rotationDeg / step) * step;
  return snapped === 0 ? 0 : snapped;
}

/** 把某张卡转到正前方时、离当前旋转角最近的等价目标角。 */
export function galleryRotationForIndex(index: number, count: number, currentRotation: number): number {
  if (!Number.isFinite(index) || !Number.isFinite(count) || count <= 0) return 0;
  const total = Math.floor(count);
  const step = galleryStepDeg(total);
  const normalized = ((Math.floor(index) % total) + total) % total;
  const base = -normalized * step;
  const current = Number.isFinite(currentRotation) ? currentRotation : 0;
  const target = base + Math.round((current - base) / 360) * 360;
  return target === 0 ? 0 : target;
}

/** 环半径：按卡宽与数量算弦长半径，并设下限保证 3 张时也不挤成一团。 */
export function galleryRadius(count: number, cardWidth: number = GALLERY_CARD_WIDTH): number {
  const width = Number.isFinite(cardWidth) && cardWidth > 0 ? cardWidth : GALLERY_CARD_WIDTH;
  if (!Number.isFinite(count) || count < 3) return 120;
  const total = Math.floor(count);
  return Math.max(120, Math.round((width / 2) / Math.tan(Math.PI / total)));
}

export interface GalleryPauseState {
  reducedMotion: boolean;
  inViewport: boolean;
  documentHidden: boolean;
  scrolling: boolean;
  interacting: boolean;
  animating: boolean;
}

/** 自转门控：任一暂停条件成立就不自转。 */
export function galleryAutoPaused(state: GalleryPauseState): boolean {
  return state.reducedMotion
    || !state.inViewport
    || state.documentHidden
    || state.scrolling
    || state.interacting
    || state.animating;
}

export interface CircularGalleryItem {
  id: number | string;
  title: string;
  meta?: string;
  coverUrl?: string;
}

export interface CircularGalleryProps {
  items: CircularGalleryItem[];
  onOpen: (id: number | string) => void;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  startRotation: number;
  lastX: number;
  lastT: number;
  velocity: number;
  locked: boolean;
  rejected: boolean;
  tapIndex: number;
}

export default function CircularGallery({ items, onOpen }: CircularGalleryProps) {
  const reduce = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedCoverKeys, setFailedCoverKeys] = useState<ReadonlySet<string>>(new Set());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const rotationRef = useRef(0);
  const velocityRef = useRef(0);
  const modeRef = useRef<'idle' | 'inertia' | 'snap'>('idle');
  const snapRef = useRef<{ from: number; to: number; start: number; duration: number } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const interactingRef = useRef(false);
  const inViewportRef = useRef(false);
  const rafRef = useRef(0);
  const lastFrameRef = useRef(0);
  const suppressClickUntilRef = useRef(0);
  const activeIndexRef = useRef(0);

  const count = items.length;
  const step = galleryStepDeg(count);
  const radius = galleryRadius(count);
  const itemKey = items.map(item => String(item.id)).join('|');

  const paint = (rotation: number) => {
    const ring = ringRef.current;
    if (ring) ring.style.transform = `translateZ(${-radius}px) rotateY(${rotation}deg)`;
  };

  const syncActive = (rotation: number) => {
    const next = snapGalleryIndex(rotation, count);
    if (next !== activeIndexRef.current) {
      activeIndexRef.current = next;
      setActiveIndex(next);
    }
  };

  const setRotation = (rotation: number, sync = true) => {
    rotationRef.current = rotation;
    paint(rotation);
    if (sync) syncActive(rotation);
  };

  const stopLoop = () => {
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
  };

  const shouldKeepLoop = () => inViewportRef.current
    && !document.hidden
    && (modeRef.current !== 'idle' || !reduce);

  const loop = (now: number) => {
    rafRef.current = 0;
    if (count < 3) return;
    const dt = Math.min(50, Math.max(0, now - lastFrameRef.current));
    lastFrameRef.current = now;

    if (modeRef.current === 'snap' && snapRef.current) {
      const snap = snapRef.current;
      const p = snap.duration <= 0 ? 1 : Math.min(1, (now - snap.start) / snap.duration);
      const eased = 1 - (1 - p) ** 3;
      setRotation(snap.from + (snap.to - snap.from) * eased);
      if (p >= 1) {
        modeRef.current = 'idle';
        snapRef.current = null;
        syncActive(snap.to);
      }
    } else if (modeRef.current === 'inertia') {
      setRotation(rotationRef.current + velocityRef.current * dt / 1000);
      velocityRef.current *= Math.exp(-dt / 170);
      if (Math.abs(velocityRef.current) < 10) {
        startSnap(snapGalleryRotation(rotationRef.current, count), reduce ? REDUCED_SNAP_MS : SNAP_MS);
      }
    } else if (!galleryAutoPaused({
      reducedMotion: !!reduce,
      inViewport: inViewportRef.current,
      documentHidden: document.hidden,
      scrolling: document.documentElement.classList.contains('fx-scrolling'),
      interacting: interactingRef.current,
      animating: modeRef.current !== 'idle',
    })) {
      setRotation(rotationRef.current - AUTO_ROTATE_DEG_PER_SEC * dt / 1000);
    }

    if (shouldKeepLoop()) rafRef.current = window.requestAnimationFrame(loop);
  };

  const startLoop = () => {
    if (rafRef.current || count < 3) return;
    lastFrameRef.current = performance.now();
    rafRef.current = window.requestAnimationFrame(loop);
  };

  const startSnap = (to: number, duration: number) => {
    velocityRef.current = 0;
    if (duration <= 0 || Math.abs(to - rotationRef.current) < 0.01) {
      modeRef.current = 'idle';
      snapRef.current = null;
      setRotation(to);
      return;
    }
    modeRef.current = 'snap';
    snapRef.current = { from: rotationRef.current, to, start: performance.now(), duration };
    startLoop();
  };

  const settleAnimation = () => {
    if (modeRef.current === 'snap' && snapRef.current) {
      setRotation(snapRef.current.to);
    } else if (modeRef.current === 'inertia') {
      setRotation(snapGalleryRotation(rotationRef.current, count));
    }
    modeRef.current = 'idle';
    snapRef.current = null;
    velocityRef.current = 0;
  };

  const animateToIndex = (index: number) => {
    startSnap(
      galleryRotationForIndex(index, count, rotationRef.current),
      reduce ? REDUCED_SNAP_MS : 280,
    );
  };

  const rotateBy = (delta: number) => animateToIndex(activeIndexRef.current + delta);

  useEffect(() => { ensureFxScrollPause(); }, []);

  // 相册集合变化（切分类等）时回到第一张，不沿用旧集合的旋转角。
  useEffect(() => {
    rotationRef.current = 0;
    velocityRef.current = 0;
    modeRef.current = 'idle';
    snapRef.current = null;
    activeIndexRef.current = 0;
    setActiveIndex(0);
    paint(0);
    if (count >= 3) startLoop();
    // paint/startLoop 只写 ref/DOM；以 itemKey 为重置信号。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemKey]);

  // 离屏/切后台暂停：未完成的吸附直接落点，避免回来时跳变。
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || count < 3) return;
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inViewportRef.current = !!entry?.isIntersecting;
        if (inViewportRef.current) startLoop();
        else { settleAnimation(); stopLoop(); }
      }, { threshold: 0.08 });
      observer.observe(stage);
    } else {
      inViewportRef.current = true;
      startLoop();
    }
    const onVisibility = () => {
      if (document.hidden) { settleAnimation(); stopLoop(); }
      else startLoop();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      stopLoop();
    };
    // startLoop/settleAnimation/stopLoop 只写 ref/DOM；count/reduce/radius 变化时重挂。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, reduce, radius]);

  const cardIndexFromEvent = (e: ReactPointerEvent<HTMLDivElement>): number => {
    const el = (e.target as HTMLElement).closest?.('[data-gallery-index]');
    const raw = el?.getAttribute('data-gallery-index');
    const index = raw === null || raw === undefined ? Number.NaN : Number(raw);
    return Number.isInteger(index) && index >= 0 && index < count ? index : -1;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (count < 3) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    modeRef.current = 'idle';
    snapRef.current = null;
    velocityRef.current = 0;
    interactingRef.current = true;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startRotation: rotationRef.current,
      lastX: e.clientX,
      lastT: e.timeStamp,
      velocity: 0,
      locked: false,
      rejected: false,
      tapIndex: cardIndexFromEvent(e),
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId || drag.rejected) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.locked) {
      const lock = galleryDragLock(dx, dy);
      if (lock === 'vertical') {
        drag.rejected = true;
        interactingRef.current = false;
        return;
      }
      if (lock !== 'horizontal') return;
      drag.locked = true;
      suppressClickUntilRef.current = performance.now() + 400;
      try { stageRef.current?.setPointerCapture(e.pointerId); } catch { /* 捕获失败仍按普通 move 跟踪 */ }
      stageRef.current?.classList.add('is-dragging');
    }
    const dt = e.timeStamp - drag.lastT;
    if (dt >= 4) {
      const instant = ((e.clientX - drag.lastX) * GALLERY_DRAG_DEG_PER_PX / dt) * 1000;
      // 钳制瞬时速度：合成事件/异常高频采样 dt 过小会把速度放大到失真，
      // 真人快滑的角速度也远低于此上限。
      drag.velocity = Math.min(900, Math.max(-900, drag.velocity * 0.65 + instant * 0.35));
    }
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    // 拖动只直写 transform，不同步 active，避免高频重渲染。
    setRotation(drag.startRotation + dx * GALLERY_DRAG_DEG_PER_PX, false);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    interactingRef.current = false;
    stageRef.current?.classList.remove('is-dragging');
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (cancelled) {
      if (drag.locked) startSnap(snapGalleryRotation(rotationRef.current, count), reduce ? REDUCED_SNAP_MS : SNAP_MS);
      return;
    }

    if (!drag.locked) {
      if (!drag.rejected && Math.abs(dx) < GALLERY_TAP_MAX_PX && Math.abs(dy) < GALLERY_TAP_MAX_PX && drag.tapIndex >= 0) {
        suppressClickUntilRef.current = performance.now() + 400;
        onOpen(items[drag.tapIndex].id);
      } else if (Math.abs(dx) >= GALLERY_TAP_MAX_PX || Math.abs(dy) >= GALLERY_TAP_MAX_PX) {
        suppressClickUntilRef.current = performance.now() + 400;
        syncActive(rotationRef.current);
        startLoop();
      }
      return;
    }

    suppressClickUntilRef.current = performance.now() + 400;
    syncActive(rotationRef.current);
    velocityRef.current = drag.velocity;
    if (!reduce && Math.abs(drag.velocity) > INERTIA_MIN_DEG_PER_SEC) {
      modeRef.current = 'inertia';
      startLoop();
    } else {
      startSnap(snapGalleryRotation(rotationRef.current, count), reduce ? REDUCED_SNAP_MS : SNAP_MS);
    }
  };

  const onPointerLeave = () => {
    const drag = dragRef.current;
    if (drag && !drag.locked) {
      dragRef.current = null;
      interactingRef.current = false;
    }
  };

  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onStageKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); rotateBy(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); rotateBy(-1); }
    else if (e.key === 'Home') { e.preventDefault(); animateToIndex(0); }
  };

  if (count < 3) return null;

  return (
    <section className="fx2-gallery" aria-label="精选画廊">
      <div className="fx2-gallery-head">
        <div>
          <h2 className="fx2-gallery-title">精选画廊</h2>
          <p className="fx2-gallery-status" aria-live="polite">
            第 {activeIndex + 1} / {count} 个相册 · 左右拖动旋转，点按打开
          </p>
        </div>
        <div className="fx2-gallery-controls">
          <button type="button" className="fx2-gallery-nav" aria-label="上一个相册" onClick={() => rotateBy(-1)}>‹</button>
          <button type="button" className="fx2-gallery-nav" aria-label="下一个相册" onClick={() => rotateBy(1)}>›</button>
        </div>
      </div>
      <div
        ref={stageRef}
        className="fx2-gallery-stage"
        role="region"
        aria-label="相册环形画廊，可左右拖动"
        tabIndex={0}
        onKeyDown={onStageKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={e => endDrag(e, false)}
        onPointerCancel={e => endDrag(e, true)}
        onPointerLeave={onPointerLeave}
        onClickCapture={onClickCapture}
      >
        <div
          ref={ringRef}
          className="fx2-gallery-ring"
          style={{ transform: `translateZ(${-radius}px) rotateY(${rotationRef.current}deg)` }}
        >
          {items.map((item, i) => {
            const rawDistance = Math.abs(i - activeIndex);
            const distance = Math.min(rawDistance, count - rawDistance);
            const opacity = distance === 0 ? 1 : distance === 1 ? 0.86 : 0.58;
            return (
              <button
                key={item.id}
                type="button"
                data-gallery-index={i}
                className={`fx2-gallery-card${i === activeIndex ? ' is-active' : ''}`}
                style={{ transform: `rotateY(${i * step}deg) translateZ(${radius}px)`, opacity }}
                aria-label={`打开相册：${item.title}${item.meta ? `，${item.meta}` : ''}`}
                onClick={() => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onOpen(item.id);
                }}
              >
                <span className="fx2-gallery-cover">
                  {item.coverUrl && !failedCoverKeys.has(`${item.id}:${item.coverUrl}`)
                    ? (
                      <img
                        src={item.coverUrl}
                        alt=""
                        className="fx2-gallery-img"
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        onError={() => setFailedCoverKeys(prev => {
                          const key = `${item.id}:${item.coverUrl}`;
                          if (prev.has(key)) return prev;
                          const next = new Set(prev);
                          next.add(key);
                          return next;
                        })}
                      />
                    )
                    : <span className="fx2-gallery-fallback">{(item.title || '?').slice(0, 1)}</span>}
                </span>
                <span className="fx2-gallery-text">
                  <span className="fx2-gallery-name">{item.title}</span>
                  <span className="fx2-gallery-meta">{item.meta || '班级相册'}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="fx2-gallery-hint">键盘可用左右方向键切换，Enter 打开当前相册。</p>
    </section>
  );
}
