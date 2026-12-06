import './fx4-bg.css';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import {
  BG_LINE_COUNT,
  BG_VIEW_HEIGHT,
  BG_VIEW_WIDTH,
  bgLineDashArray,
  bgLineDashOffsetEnd,
  bgLineDelayMs,
  bgLineDurationMs,
  bgLineOpacity,
  bgLinePath,
  bgLineStroke,
  bgLineWidth,
} from './fx4BgHelpers';

/**
 * 背景线条（350 BackgroundLines）：时间线页页面背景。
 * 7 条 SVG 长线横贯页面，以虚线沿线条本体缓慢流动
 * （stroke-dashoffset 动画属线条本体，批次5 注明可接受），
 * 每条走完一个「段+间隔」周期无缝循环；冷蓝灰为主、
 * 中段一条莓红 #B44355 点缀。整层置于内容之下、
 * pointer-events none，不挡点击与阅读。
 * 离屏 / 切后台经 useFx4InView 暂停（animation-play-state），
 * 滚动中经 fx scrollPause 一并停（useFx4InView 内部已装）；
 * 减弱动效时流速放慢 1.8 倍仍流动，不整卡静止。
 * 与 LaserFlow 的区别：那是斜向光束横穿 hero，本层是贴着
 * 页面纵深的长线条虚线流，服务长列表的阅读节奏。
 * 宿主须挂 .fx4-bg-lines-host（position:relative），
 * 其余子元素由 CSS 抬到线条层之上。
 */
export default function BackgroundLines({ className }: { className?: string }) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '100px' });

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={[
        'fx4-bg-lines',
        !inView && 'is-paused',
        reduce && 'is-reduced',
        className,
      ].filter(Boolean).join(' ')}
    >
      <svg
        className="fx4-bg-lines-svg"
        viewBox={`0 0 ${BG_VIEW_WIDTH} ${BG_VIEW_HEIGHT}`}
        preserveAspectRatio="none"
        focusable="false"
      >
        {Array.from({ length: BG_LINE_COUNT }, (_, index) => (
          <path
            key={index}
            className="fx4-bg-line"
            d={bgLinePath(index)}
            stroke={bgLineStroke(index)}
            strokeWidth={bgLineWidth(index)}
            strokeDasharray={bgLineDashArray(index)}
            opacity={bgLineOpacity(index)}
            vectorEffect="non-scaling-stroke"
            style={{
              animationDuration: `${bgLineDurationMs(index, reduce)}ms`,
              animationDelay: `${bgLineDelayMs(index, reduce)}ms`,
              '--fx4-line-dash-end': bgLineDashOffsetEnd(index),
            } as CSSProperties}
          />
        ))}
      </svg>
    </div>
  );
}
