import './fx3-stack.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion';
import type { PanInfo } from 'framer-motion';
import BlurImg from '../fx/BlurImg';
import { useFx4InView } from '../fx4/useFx4InView';
import { CardTiltProSheen, useCard3DTiltPro } from '../fx5/Card3DTiltPro';
import {
  STACK_VISIBLE_DEPTH,
  reconcileStackOrder,
  rotateStackOrder,
  stackDepthStyle,
  stackDismissDecision,
} from './fx3StackHelpers';

/**
 * CardStack 精选卡片堆（第三轮 151）：动态列表上方展示点赞靠前的已加载帖子。
 * 卡片堆叠三层可见，横滑 / 点「换一张」把最前卡抽走（飞出动画后移到队尾循环），
 * 点卡片打开对应帖子（由父组件复用列表既有定位高亮导航）。
 * 拖动全程走 framer-motion motion values（x / rotate / 下一层 scale·y·rotate），
 * 不触发 React 重渲染；动画只动 transform / opacity。
 * 舞台固定高度、卡片绝对定位，与虚拟列表行高测量互不干扰；
 * 横向拖动保留纵向页面滚动（framer drag="x" 的 touch-action: pan-y）。
 * 全动态：prefers-reduced-motion 只减弱错位/旋转/飞出幅度与时长，不整卡静止。
 * fx5 403 Card3DTiltPro 在最前卡上叠 3D 倾斜层（±10°、镜面高光、弹簧回正）：
 * 横滑位移超阈值时倾斜冻结回正让位，切换与数据逻辑不变。
 */

export interface CardStackItem {
  id: number;
  authorName: string;
  avatarUrl?: string;
  timeLabel: string;
  excerpt: string;
  /** 仅图片缩略（视频不进缩略位，由父组件用 isStackImageUrl 过滤） */
  imageUrl?: string;
  likeCount: number;
  commentCount: number;
  isFeatured?: boolean;
  isPinned?: boolean;
}

interface ExitingState {
  id: number;
  direction: 1 | -1;
  distance: number;
}

export default function CardStack({ items, title, onOpen }: {
  items: CardStackItem[];
  title: string;
  onOpen: (postId: number) => void;
}) {
  const reduce = useReducedMotion() ?? false;
  const [order, setOrder] = useState<number[]>(() => items.map(item => item.id));
  const [exiting, setExiting] = useState<ExitingState | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const exitingRef = useRef<ExitingState | null>(null);
  const suppressClickRef = useRef(false);

  // 拖动 motion values：最前卡 x 驱动自身旋转与下一层卡的“顶上”进度。
  const dragX = useMotionValue(0);
  const frontRotate = useTransform(dragX, [-220, 220], reduce ? [-3, 3] : [-7, 7]);
  const nextRest = stackDepthStyle(1, reduce);
  const nextScale = useTransform(dragX, value => {
    const progress = Math.min(1, Math.abs(value) / 180);
    return nextRest.scale + (1 - nextRest.scale) * progress;
  });
  const nextY = useTransform(dragX, value => nextRest.y * (1 - Math.min(1, Math.abs(value) / 180)));
  const nextRotate = useTransform(dragX, value => nextRest.rotate * (1 - Math.min(1, Math.abs(value) / 180)));

  // fx5 403 Card3DTiltPro：最前卡 3D 倾斜层（±10° + 镜面高光 + 弹簧回正）。
  // 横滑让位：指针横移或 dragX 超阈值时倾斜冻结回正；飞出中冻结、离屏暂停。
  // 只叠倾斜 transform 与高光层，下方横滑切换与数据逻辑零改动。
  const { ref: tiltViewRef, inView: tiltInView } = useFx4InView<HTMLDivElement>();
  const tilt = useCard3DTiltPro({ dragX, frozen: exiting != null, enabled: tiltInView });

  const itemsSignature = items.map(item => item.id).join(',');
  useEffect(() => {
    setOrder(previous => reconcileStackOrder(previous, items.map(item => item.id)));
    // itemsSignature 变化即精选集合变化（点赞数据到达/翻页），据此对齐队列。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemsSignature]);

  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const frontId = order[0];

  const finishDismiss = useCallback(() => {
    const current = exitingRef.current;
    if (!current) return;
    exitingRef.current = null;
    setExiting(null);
    setOrder(previous => rotateStackOrder(previous, current.id));
    dragX.set(0);
  }, [dragX]);

  const dismiss = useCallback((direction: 1 | -1) => {
    if (exitingRef.current || frontId == null || order.length <= 1) return;
    const width = stageRef.current?.clientWidth ?? 360;
    const distance = Math.min(560, Math.max(240, width * (reduce ? 0.85 : 1.05)));
    const next: ExitingState = { id: frontId, direction, distance };
    exitingRef.current = next;
    setExiting(next);
  }, [frontId, order.length, reduce]);

  // 飞出动画完成事件的兜底：定时强制收尾，避免个别环境漏发 complete 时卡堆停滞。
  useEffect(() => {
    if (!exiting) return undefined;
    const timer = window.setTimeout(finishDismiss, reduce ? 300 : 460);
    return () => window.clearTimeout(timer);
  }, [exiting, finishDismiss, reduce]);

  const handleDragEnd = useCallback((_event: unknown, info: PanInfo) => {
    if (Math.abs(info.offset.x) > 6) suppressClickRef.current = true;
    const decision = stackDismissDecision(info.offset.x, info.velocity.x);
    if (decision.dismiss) {
      dismiss(decision.direction);
    } else {
      animate(dragX, 0, { type: 'spring', stiffness: 380, damping: 32 });
    }
  }, [dismiss, dragX]);

  const openFront = useCallback((postId: number) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (exitingRef.current) return;
    onOpen(postId);
  }, [onOpen]);

  if (items.length < 2 || frontId == null) return null;

  const spring = { type: 'spring' as const, stiffness: reduce ? 340 : 280, damping: 30 };

  return (
    <section className="fx3-stack" aria-label={`${title}卡片堆`}>
      <div className="fx3-stack-head">
        <h2 className="fx3-stack-title">{title}</h2>
        <span className="fx3-stack-count">共 {items.length} 条</span>
        <button
          type="button"
          className="fx3-stack-next"
          disabled={exiting != null}
          onClick={() => dismiss(1)}
          aria-label="换一张精选卡片"
        >
          换一张
        </button>
      </div>
      <div
        className="fx3-stack-stage"
        ref={el => {
          stageRef.current = el;
          tiltViewRef.current = el;
        }}
      >
        {order.map((id, depth) => {
          const item = byId.get(id);
          if (!item) return null;
          const isFront = depth === 0;
          const isExitingThis = exiting?.id === id;
          const depthStyle = stackDepthStyle(depth, reduce);
          const buried = depth >= STACK_VISIBLE_DEPTH;
          return (
            <motion.article
              key={id}
              className={`fx3-stack-card is-depth-${Math.min(depth, 2)}${isFront ? ' is-front' : ''}${buried ? ' is-buried' : ''}`}
              style={{
                zIndex: isExitingThis ? 40 : depthStyle.zIndex,
                ...(isFront
                  ? {
                      x: dragX,
                      rotate: frontRotate,
                      // fx5 403：倾斜层与横滑 x/rotate 同元素叠加（framer 合成 transform）
                      rotateX: tilt.rotateX,
                      rotateY: tilt.rotateY,
                      transformPerspective: tilt.perspective,
                    }
                  : depth === 1
                    ? { scale: nextScale, y: nextY, rotate: nextRotate }
                    : undefined),
              }}
              initial={isFront
                ? { opacity: 0, y: reduce ? 4 : 12, scale: 0.985 }
                : depth === 1
                  ? { opacity: 0 }
                  : { opacity: 0, y: depthStyle.y + (reduce ? 4 : 12), scale: depthStyle.scale, rotate: depthStyle.rotate }}
              animate={isExitingThis
                ? { x: exiting.direction * exiting.distance, y: 0, scale: 1, opacity: 0 }
                : isFront
                  ? { x: 0, y: 0, scale: 1, opacity: 1 }
                  : depth === 1
                    ? { opacity: 1 }
                    : { y: depthStyle.y, scale: depthStyle.scale, rotate: depthStyle.rotate, opacity: depthStyle.opacity }}
              transition={isExitingThis
                ? { duration: reduce ? 0.22 : 0.32, ease: [0.32, 0.72, 0, 1] }
                : spring}
              drag={isFront && !exiting ? 'x' : false}
              dragConstraints={{ left: -320, right: 320 }}
              dragElastic={0.35}
              dragMomentum={false}
              onDragEnd={isFront ? handleDragEnd : undefined}
              onAnimationComplete={isFront ? finishDismiss : undefined}
              onPointerDown={isFront ? tilt.onPointerDown : undefined}
              onPointerMove={isFront ? tilt.onPointerMove : undefined}
              onPointerUp={isFront ? tilt.onPointerUp : undefined}
              onPointerCancel={isFront ? tilt.onPointerCancel : undefined}
              onPointerLeave={isFront ? tilt.onPointerLeave : undefined}
              onClick={isFront ? () => openFront(id) : undefined}
              onKeyDown={isFront ? event => {
                if (event.key === 'ArrowRight') { event.preventDefault(); dismiss(1); }
                else if (event.key === 'ArrowLeft') { event.preventDefault(); dismiss(-1); }
              } : undefined}
              aria-hidden={buried || undefined}
              aria-label={isFront ? `精选动态：${item.authorName}，点赞 ${item.likeCount}` : undefined}
            >
              <div className="fx3-stack-card-top">
                <div className="fx3-stack-avatar" aria-hidden="true">
                  {item.avatarUrl
                    ? <BlurImg src={item.avatarUrl} alt="" draggable={false} />
                    : <span>{item.authorName.slice(0, 1) || '?'}</span>}
                </div>
                <div className="fx3-stack-who">
                  <div className="fx3-stack-name">
                    <span>{item.authorName}</span>
                    {item.isPinned && <span className="fx3-stack-chip">置顶</span>}
                    {item.isFeatured && <span className="fx3-stack-chip">精选</span>}
                  </div>
                  <div className="fx3-stack-time">{item.timeLabel}</div>
                </div>
              </div>
              <div className="fx3-stack-body">
                <p className="fx3-stack-text">{item.excerpt}</p>
                {item.imageUrl && (
                  <div className="fx3-stack-thumb" aria-hidden="true">
                    <BlurImg src={item.imageUrl} alt="" draggable={false} />
                  </div>
                )}
              </div>
              <div className="fx3-stack-foot">
                <span className="fx3-stack-likes">♥ {item.likeCount}</span>
                <span>{item.commentCount} 条评论</span>
                {isFront && (
                  <button
                    type="button"
                    className="fx3-stack-open"
                    onClick={event => { event.stopPropagation(); openFront(id); }}
                  >
                    查看这条
                  </button>
                )}
              </div>
              {/* fx5 403：镜面高光层（pointer-events: none，不挡点击与横滑） */}
              {isFront && <CardTiltProSheen tilt={tilt} />}
            </motion.article>
          );
        })}
      </div>
      <div className="fx3-stack-dots" aria-hidden="true">
        {items.map(item => (
          <span key={item.id} className={`fx3-stack-dot${item.id === frontId ? ' is-on' : ''}`} />
        ))}
      </div>
      <p className="fx3-stack-hint">左右滑动换一张 · 点卡片查看这条{title.replace('精选', '')}</p>
    </section>
  );
}
