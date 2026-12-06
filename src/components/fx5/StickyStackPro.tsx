import './fx5-sticky-stack.css';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { isStickyEligible, stickyCoverProgress, stickyCoverStyle, stickyTopOffsetPx } from './fx5StackHelpers';

/**
 * StickyStackPro 时间线粘性叠卡（第五轮 452，时间线页专属）：
 * 事件卡逐张粘住顶部并叠放——后卡滚动顶上来盖住前卡时，前卡随被盖进度
 * 缩放（原点贴左上、保住时间线节点与竖线对齐）、上移、变淡并被压暗遮罩
 * 盖住（只动 transform / opacity），露出一条顶部 peek 形成层叠纵深。
 * - 被盖进度由「哨兵文档位置 + 卡高 + 窗口 scrollY」算出（哨兵是卡前高度为 0
 *   的流式标记；粘性卡自身 rect 粘住后会冻结，不能拿来测进度）；
 * - 超高卡（卡高 > 视口 70%）与展开态（编辑中）自动退出粘性，回到普通流式，
 *   长内容完整可读、不被后卡遮挡；
 * - 被盖过半的卡关掉点击，避免误点 peek 条带里露出的编辑/删除按钮；
 * - 滚动驱动、无持续动画，离屏零开销；prefers-reduced-motion 只减小
 *   peek / 缩放 / 压暗幅度，不整卡静止。
 * 与 249 日常页 ScrollStack 区分：本组件是时间线专属实现（年份标题粘性 +
 * 节点保位原点 + 压暗层），只复用其纯函数模式，不复用其组件本体。
 */

export function StickyStackProItem({ depth, expanded = false, children }: {
  /** 同一年内的序号（0 起）：决定粘性顶边的 peek 层级与 z 序 */
  depth: number;
  /** 展开态（编辑中）：退出粘性，避免编辑表单被后卡盖住 */
  expanded?: boolean;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [eligible, setEligible] = useState(true);
  const [covered, setCovered] = useState(false);
  // 哨兵文档绝对位置与卡高：布局变化时重测，滚动帧内只读缓存值、不读 DOM。
  const metricsRef = useRef({ docTop: 0, height: 0 });

  const topPx = stickyTopOffsetPx(depth, reduce);
  const { scrollY } = useScroll();
  const progress = useTransform(scrollY, value => stickyCoverProgress(
    value, metricsRef.current.docTop, metricsRef.current.height, topPx,
  ));
  const scale = useTransform(progress, p => stickyCoverStyle(p, reduce).scale);
  const y = useTransform(progress, p => stickyCoverStyle(p, reduce).y);
  const opacity = useTransform(progress, p => stickyCoverStyle(p, reduce).opacity);
  const dim = useTransform(progress, p => stickyCoverStyle(p, reduce).dim);

  // 被盖过半后关点击：只在跨过阈值时 setState，不逐帧重渲染。
  useMotionValueEvent(progress, 'change', value => {
    const next = value > 0.55;
    setCovered(prev => (prev === next ? prev : next));
  });

  // 卡高随图片加载 / 编辑展开变化、前序卡高变化会推移本卡文档位置：持续重测。
  useLayoutEffect(() => {
    const sentinel = sentinelRef.current;
    const inner = innerRef.current;
    if (!sentinel || !inner) return undefined;
    const measure = () => {
      const height = inner.offsetHeight;
      metricsRef.current = {
        docTop: sentinel.getBoundingClientRect().top + window.scrollY,
        height,
      };
      setEligible(isStickyEligible(height, window.innerHeight, topPx));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(inner);
    // 前序卡高度变化不改变本卡尺寸，但会推移哨兵位置：观察年份容器整体尺寸兜底重测。
    if (sentinel.parentElement) observer?.observe(sentinel.parentElement);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [topPx]);

  const stacking = eligible && !expanded;

  return (
    <>
      <div className="fx5-sticky-sentinel" ref={sentinelRef} aria-hidden="true" />
      <div
        className={`fx5-sticky-item${stacking ? '' : ' is-flow'}`}
        style={{ zIndex: depth + 1, '--fx5-stack-top': `${topPx}px` } as CSSProperties}
      >
        <motion.div
          ref={innerRef}
          className="fx5-sticky-card"
          style={stacking ? { scale, y, opacity, pointerEvents: covered ? 'none' : 'auto' } : undefined}
        >
          {children}
          {stacking && <motion.span className="fx5-sticky-dim" style={{ opacity: dim }} aria-hidden="true" />}
        </motion.div>
      </div>
    </>
  );
}
