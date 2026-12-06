import './fx4-scrollstack.css';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { isStackableHeight, stackCoverProgress, stackCoverStyle, stackTopOffsetPx } from './fx4MenuHelpers';

/**
 * ScrollStack 滚动叠卡（第四轮 249，日常页卡片区）：
 * 卡片是容器的直接粘性子层，逐张粘住顶部（顶边逐张下移一条 peek），
 * 后卡滚动顶上来盖住前卡，前卡随被盖进度缩小、上移、变淡（只动 transform / opacity）。
 * 被盖进度由「哨兵的文档位置 + 卡高 + 窗口 scrollY」算出：哨兵是卡前一个高度为 0 的
 * 普通流式标记，文档位置稳定（粘性卡自身的 rect 粘住后会冻结，不能拿来测进度）。
 * 展开态（评论打开/编辑中）与超高卡自动退出粘性，回到普通流式排布，保证长内容完整可读。
 * 滚动驱动、无持续动画，离屏零开销；prefers-reduced-motion 只减小 peek 与被盖幅度，不整卡静止。
 */

export function ScrollStackItem({ index, expanded = false, children }: {
  index: number;
  /** 展开态（评论打开、编辑中）：退出粘性，避免内容被后卡盖住。 */
  expanded?: boolean;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [fitsViewport, setFitsViewport] = useState(true);
  // 哨兵文档绝对位置与卡高：布局变化时重测，滚动帧内只读缓存值、不读 DOM。
  const metricsRef = useRef({ docTop: 0, height: 0 });

  const topPx = stackTopOffsetPx(index, reduce);
  const { scrollY } = useScroll();
  const scale = useTransform(scrollY, value => stackCoverStyle(
    stackCoverProgress(value, metricsRef.current.docTop, metricsRef.current.height, topPx), reduce,
  ).scale);
  const y = useTransform(scrollY, value => stackCoverStyle(
    stackCoverProgress(value, metricsRef.current.docTop, metricsRef.current.height, topPx), reduce,
  ).y);
  const opacity = useTransform(scrollY, value => stackCoverStyle(
    stackCoverProgress(value, metricsRef.current.docTop, metricsRef.current.height, topPx), reduce,
  ).opacity);

  // 卡高随图片加载/评论展开变化、前序卡高变化会推移本卡文档位置：持续重测。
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
      setFitsViewport(isStackableHeight(height, window.innerHeight, topPx));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(inner);
    // 前序卡高度变化不改变本卡尺寸，但会推移哨兵位置：观察容器整体尺寸兜底重测。
    if (sentinel.parentElement) observer?.observe(sentinel.parentElement);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [topPx]);

  const stacking = fitsViewport && !expanded;

  return (
    <>
      <div className="fx4-scrollstack-sentinel" ref={sentinelRef} aria-hidden="true" />
      <div
        className={`fx4-scrollstack-item${stacking ? '' : ' is-flow'}`}
        style={{ zIndex: index + 1, '--fx4-stack-top': `${topPx}px` } as CSSProperties}
      >
        <motion.div
          ref={innerRef}
          className="fx4-scrollstack-card"
          style={stacking ? { scale, y, opacity } : undefined}
        >
          {children}
        </motion.div>
      </div>
    </>
  );
}

export default function ScrollStack({ children, tail = true }: {
  children: ReactNode;
  /** 尾部滚动余量：让最后几张卡也能完成粘住与被盖行程。 */
  tail?: boolean;
}) {
  return (
    <div className="fx4-scrollstack">
      {children}
      {tail && <div className="fx4-scrollstack-tail" aria-hidden="true" />}
    </div>
  );
}
