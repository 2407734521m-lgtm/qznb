import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';

/**
 * 叠卡抽换（StackCards）：改编自 React Bits Stack（MIT + Commons Clause，
 * 可用在产品里、不可转售组件本身），自研 pointer 实现重写，零新依赖。
 * 顶卡横向拖拽抽换：方向锁定后才捕获指针，拖动只直写 transform（零重渲染），
 * 松手过阈值飞出换下一张、否则回弹；另有「下一张」按钮兜底，手势不是唯一路径。
 * 卡片 touch-action: pan-y 保纵向滚动；prefers-reduced-motion 直接切换、无飞出动画。
 * 许可口径见 THIRD_PARTY_NOTICES.md。
 */

/** 方向锁定：横向位移超过此像素才考虑捕获（px）。 */
export const STACK_CAPTURE_MIN_PX = 12;
/** 方向锁定：|dx| 必须大于 |dy| 的此倍数才判横向。 */
export const STACK_CAPTURE_RATIO = 1.2;
/** 抽换去留：位移绝对值超过此像素即飞出（px）。 */
export const STACK_DISMISS_DISTANCE_PX = 90;
/** 抽换去留：横向速度绝对值超过此值即飞出（px/s）。 */
export const STACK_DISMISS_VELOCITY_PX_PER_SEC = 500;

export type StackDragLock = 'horizontal' | 'vertical' | 'pending';

/**
 * 方向锁定判定：横向占优且位移够大判 horizontal（捕获拖拽）；
 * 纵向占优判 vertical（放行页面滚动）；其余 pending（继续观察）。
 */
export function stackDragLock(dx: number, dy: number): StackDragLock {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 'pending';
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax > STACK_CAPTURE_MIN_PX && ax > ay * STACK_CAPTURE_RATIO) return 'horizontal';
  if (ay > STACK_CAPTURE_MIN_PX && ay >= ax) return 'vertical';
  return 'pending';
}

/** 是否应捕获为横向拖拽（stackDragLock 的布尔版，供单测与调用方简化判断）。 */
export function shouldCaptureStackDrag(dx: number, dy: number): boolean {
  return stackDragLock(dx, dy) === 'horizontal';
}

/**
 * 抽换去留判定：位移过阈值或速度过阈值任一成立即飞出换下一张。
 * velocityX 为横向速度（px/s，带方向）。
 */
export function shouldDismissStackCard(dx: number, velocityX: number): boolean {
  if (!Number.isFinite(dx) || !Number.isFinite(velocityX)) return false;
  return Math.abs(dx) > STACK_DISMISS_DISTANCE_PX
    || Math.abs(velocityX) > STACK_DISMISS_VELOCITY_PX_PER_SEC;
}

/** 飞出方向：去留判定成立时返回 -1（左）/ 1（右），否则 0；速度过阈值时按速度方向（甩动优先），否则按位移方向。 */
export function stackDismissDirection(dx: number, velocityX: number): -1 | 0 | 1 {
  if (!shouldDismissStackCard(dx, velocityX)) return 0;
  const basis = Math.abs(velocityX) > STACK_DISMISS_VELOCITY_PX_PER_SEC ? velocityX : dx;
  return basis < 0 ? -1 : 1;
}

/** 索引钳制：total<=0 时回 0；index 超出末尾时停在 total（结束态）。 */
export function clampStackIndex(index: number, total: number): number {
  if (!Number.isFinite(index) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(Math.max(Math.floor(index), 0), Math.floor(total));
}

export interface StackCardItem {
  id: string;
  category: string;
  categoryBg: string;
  categoryFg: string;
  content: string;
  recipientName?: string | null;
  timeLabel: string;
  commentCount: number;
  /** 作者行文案（匿名帖由调用方传「匿名同学」，本组件不接触作者身份）。 */
  authorLabel: string;
  mediaCount?: number;
}

export interface StackCardsProps {
  items: StackCardItem[];
  onViewComments: (id: string) => void;
  onExitToList?: () => void;
  emptyText?: string;
  /** F6：抽卡模式举报入口（与列表同文案「举报」，复用调用方的 reportLove）。 */
  onReport?: (id: string) => void;
  /** F6：可删除的卡片 id 集合（自己的投稿）；命中时渲染「删除投稿」而非「举报」。 */
  canDeleteIds?: Set<string>;
  /** F6：抽卡模式删除入口，复用调用方的 deletePost。 */
  onDelete?: (id: string) => void;
  /** 正在删除的卡片 id（删除中禁用按钮，与列表口径一致）。 */
  deletingId?: string | null;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  lastT: number;
  velocityX: number;
  locked: boolean;
  rejected: boolean;
  dx: number;
}

export default function StackCards({ items, onViewComments, onExitToList, emptyText, onReport, canDeleteIds, onDelete, deletingId }: StackCardsProps) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const topRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const flyTimerRef = useRef<number | null>(null);

  const total = items.length;
  const safeIndex = clampStackIndex(index, total);
  const finished = total > 0 && safeIndex >= total;
  const top = finished ? undefined : items[safeIndex];

  useEffect(() => () => {
    if (flyTimerRef.current !== null) window.clearTimeout(flyTimerRef.current);
  }, []);

  function clearDragVisual() {
    const el = topRef.current;
    if (el) {
      el.classList.remove('fx2-stack-dragging', 'fx2-stack-fly');
      el.style.transform = '';
      el.style.opacity = '';
    }
    stageRef.current?.style.setProperty('--fx2-stack-p', '0');
  }

  function advance(direction: -1 | 1) {
    const el = topRef.current;
    if (reduce || !el) {
      clearDragVisual();
      setIndex(i => clampStackIndex(i + 1, total));
      return;
    }
    el.classList.remove('fx2-stack-dragging');
    el.classList.add('fx2-stack-fly');
    el.style.transform = `translateX(${direction * 120}%) rotate(${direction * 9}deg)`;
    el.style.opacity = '0';
    if (flyTimerRef.current !== null) window.clearTimeout(flyTimerRef.current);
    flyTimerRef.current = window.setTimeout(() => {
      flyTimerRef.current = null;
      setIndex(i => clampStackIndex(i + 1, total));
    }, 240);
  }

  function goPrev() {
    if (flyTimerRef.current !== null) { window.clearTimeout(flyTimerRef.current); flyTimerRef.current = null; }
    clearDragVisual();
    setIndex(i => clampStackIndex(i - 1, total));
  }

  function restart() {
    if (flyTimerRef.current !== null) { window.clearTimeout(flyTimerRef.current); flyTimerRef.current = null; }
    clearDragVisual();
    setIndex(0);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (flyTimerRef.current !== null) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastT: e.timeStamp,
      velocityX: 0,
      locked: false,
      rejected: false,
      dx: 0,
    };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    const el = topRef.current;
    if (!drag || !el || e.pointerId !== drag.pointerId || drag.rejected) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.locked) {
      const lock = stackDragLock(dx, dy);
      if (lock === 'vertical') { drag.rejected = true; return; }
      if (lock !== 'horizontal') return;
      drag.locked = true;
      try { el.setPointerCapture(e.pointerId); } catch { /* 捕获失败仍按普通 move 跟踪 */ }
      el.classList.add('fx2-stack-dragging');
    }
    const dt = e.timeStamp - drag.lastT;
    if (dt > 0) {
      const instant = ((e.clientX - drag.lastX) / dt) * 1000;
      drag.velocityX = drag.velocityX * 0.7 + instant * 0.3;
    }
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    drag.dx = dx;
    const rotate = Math.max(-9, Math.min(9, dx * 0.045));
    el.style.transform = `translateX(${dx}px) rotate(${rotate}deg)`;
    stageRef.current?.style.setProperty('--fx2-stack-p', String(Math.min(1, Math.abs(dx) / 160)));
  }

  function endDrag(cancelled: boolean) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || !drag.locked) return;
    const direction = cancelled ? 0 : stackDismissDirection(drag.dx, drag.velocityX);
    if (direction !== 0) {
      advance(direction);
      return;
    }
    const el = topRef.current;
    if (el) {
      el.classList.remove('fx2-stack-dragging');
      el.style.transform = '';
      el.style.opacity = '';
    }
    stageRef.current?.style.setProperty('--fx2-stack-p', '0');
  }

  function onStageKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (finished) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); advance(-1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
  }

  if (total === 0) {
    return (
      <div className="fx2-stack">
        <div className="fx2-stack-empty">{emptyText || '这里还没有内容。'}</div>
      </div>
    );
  }

  if (finished) {
    return (
      <div className="fx2-stack">
        <div className="fx2-stack-end">
          <b>这一叠看完了</b>
          <span className="fx2-stack-count">共 {total} 张，都抽过了。</span>
          <div className="fx2-stack-actions">
            <button type="button" className="fx2-stack-btn fx2-stack-btn-primary" onClick={restart}>重新开始</button>
            {onExitToList && (
              <button type="button" className="fx2-stack-btn" onClick={onExitToList}>回到列表浏览</button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const behind = items.slice(safeIndex + 1, safeIndex + 3);
  const progress = total > 0 ? safeIndex / total : 0;

  return (
    <div className="fx2-stack">
      <div className="fx2-stack-head">
        <span className="fx2-stack-count" aria-live="polite">第 {safeIndex + 1} 张，共 {total} 张</span>
        <span className="fx2-stack-count">左右拖动抽换，或点下一张</span>
      </div>
      <div className="fx2-stack-progress" aria-hidden="true">
        <span className="fx2-stack-progress-bar" style={{ transform: `scaleX(${progress})` }} />
      </div>
      <div
        ref={stageRef}
        className="fx2-stack-stage"
        role="region"
        aria-label="表白抽卡浏览"
        tabIndex={0}
        onKeyDown={onStageKeyDown}
      >
        {behind.map((item, i) => {
          const depth = i + 1;
          const restY = depth * 10;
          const restScale = 1 - depth * 0.04;
          return (
            <article
              key={item.id}
              className="fx2-stack-card fx2-stack-behind"
              aria-hidden="true"
              style={{
                transform: `translateY(calc(${restY}px - var(--fx2-stack-p, 0) * ${restY}px)) scale(calc(${restScale} + var(--fx2-stack-p, 0) * ${depth * 0.04}))`,
                opacity: 1 - depth * 0.18,
                zIndex: 3 - depth,
              }}
            >
              <div className="fx2-stack-meta-row">
                <span className="fx2-stack-chip" style={{ background: item.categoryBg, color: item.categoryFg }}>{item.category}</span>
                <span className="fx2-stack-time">{item.timeLabel}</span>
              </div>
              <p className="fx2-stack-content">{item.content}</p>
            </article>
          );
        })}
        {top && (
          <article
            key={top.id}
            ref={topRef}
            className="fx2-stack-card fx2-stack-top"
            style={{ zIndex: 3 }}
            aria-label={`${top.category}表白`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => endDrag(false)}
            onPointerCancel={() => endDrag(true)}
          >
            <div className="fx2-stack-meta-row">
              <span className="fx2-stack-chip" style={{ background: top.categoryBg, color: top.categoryFg }}>{top.category}</span>
              <span className="fx2-stack-time">{top.timeLabel}</span>
            </div>
            {top.recipientName && <div className="fx2-stack-to">TO · <b>{top.recipientName}</b></div>}
            <p className="fx2-stack-content">{top.content}</p>
            {(top.mediaCount ?? 0) > 0 && (
              <div className="fx2-stack-media-hint">含 {top.mediaCount} 个照片 / 视频附件，点「看评论」在列表里查看</div>
            )}
            <div className="fx2-stack-foot">
              <span className="fx2-stack-author">{top.authorLabel} · 评论{top.commentCount ? `（${top.commentCount}）` : ''}</span>
              <div className="fx2-stack-actions">
                <button
                  type="button"
                  className="fx2-stack-btn"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={() => onViewComments(top.id)}
                >看评论</button>
                {/* F6：抽卡模式举报/删除入口——自己的投稿显示「删除投稿」，其余显示「举报」，与列表同文案。 */}
                {(() => {
                  const canDeleteTop = !!onDelete && !!canDeleteIds?.has(top.id);
                  if (!canDeleteTop && !onReport) return null;
                  const deleting = canDeleteTop && deletingId === top.id;
                  return (
                    <button
                      type="button"
                      className="fx2-stack-btn"
                      disabled={!!deleting}
                      onPointerDown={e => e.stopPropagation()}
                      style={canDeleteTop ? { color: '#ad394b', borderColor: '#f0d8dc', background: '#fff7f8' } : undefined}
                      onClick={() => { if (canDeleteTop) onDelete(top.id); else onReport?.(top.id); }}
                    >{canDeleteTop ? (deleting ? '删除中…' : '删除投稿') : '举报'}</button>
                  );
                })()}
                <button
                  type="button"
                  className="fx2-stack-btn"
                  disabled={safeIndex === 0}
                  onPointerDown={e => e.stopPropagation()}
                  onClick={goPrev}
                >上一张</button>
                <button
                  type="button"
                  className="fx2-stack-btn fx2-stack-btn-primary"
                  onPointerDown={e => e.stopPropagation()}
                  onClick={() => advance(-1)}
                >下一张</button>
              </div>
            </div>
          </article>
        )}
      </div>
      <div className="fx2-stack-hint">拖动卡片左右抽换；键盘可用左右方向键</div>
    </div>
  );
}
