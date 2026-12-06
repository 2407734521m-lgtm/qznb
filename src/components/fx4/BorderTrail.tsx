import './fx4-number.css';
import { useEffect, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import {
  trailDurationMs,
  trailPhaseDelayMs,
  trailRectGeometry,
  trailSegments,
} from './fx4NumberHelpers';

/**
 * 边框拖尾（368 BorderTrail）：莓红光点沿卡片边框巡游，身后拖一条渐隐尾巴。
 * 实现选 SVG rect 描边动画（任务允许口径）：pathLength=100 归一，
 * 三段 rect（远尾/近尾/光点头）共用一条 dashoffset 线性动画、靠相位差缀成拖尾；
 * rect 几何按宿主实测宽高与圆角生成，圆角不被非均匀缩放拉歪。
 * 与 15 BorderBeam（conic 宽幅扫光）/ 81 MovingBorder 的区别：这里是点+彗尾，
 * 光点始终是一颗，拖尾两段渐隐。离屏与滚动中暂停；减弱动效时放慢巡游不静止。
 * 宿主须为定位元素（胶囊卡加 .fx4-trail-host），本组件绝对定位铺满宿主、不捕获指针。
 */

const TRAIL_STROKE_WIDTH = 2;

export default function BorderTrail({ className }: { className?: string }) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLSpanElement>();
  const [box, setBox] = useState<{ width: number; height: number; radius: number } | null>(null);

  // 实测宿主尺寸与圆角：ResizeObserver 跟随布局变化，圆角读宿主计算样式。
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const host = element.parentElement ?? element;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      const radius = Number.parseFloat(window.getComputedStyle(host).borderTopLeftRadius);
      setBox({ width: rect.width, height: rect.height, radius });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  const durationMs = trailDurationMs(reduce);
  const geometry = box
    ? trailRectGeometry(box.width, box.height, box.radius, TRAIL_STROKE_WIDTH)
    : null;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={['fx4-trail', inView && 'is-live', className].filter(Boolean).join(' ')}
      style={{ '--fx4-trail-duration': `${durationMs}ms` } as CSSProperties}
    >
      {box && geometry && geometry.width > 0 && geometry.height > 0 && (
        <svg
          className="fx4-trail-svg"
          viewBox={`0 0 ${box.width} ${box.height}`}
          width={box.width}
          height={box.height}
          focusable="false"
        >
          {trailSegments().map(segment => (
            <rect
              key={segment.key}
              className={`fx4-trail-rect fx4-trail-rect-${segment.key}`}
              x={geometry.x}
              y={geometry.y}
              width={geometry.width}
              height={geometry.height}
              rx={geometry.rx}
              pathLength={100}
              strokeDasharray={segment.dash}
              style={{ animationDelay: `${trailPhaseDelayMs(segment.lag, durationMs)}ms` }}
            />
          ))}
        </svg>
      )}
    </span>
  );
}
