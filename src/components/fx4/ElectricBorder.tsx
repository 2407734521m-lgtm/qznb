import './fx4-electric.css';
import { useEffect, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import {
  electricDurationMs,
  electricPhaseDelayMs,
  electricSegments,
  pointOnRectPerimeter,
  sparkCycleMs,
  sparkDelayMs,
  sparkFractions,
} from './fx4ElectricHelpers';
import { trailRectGeometry } from './fx4NumberHelpers';

/**
 * 电流边框（203 ElectricBorder）：多段冷蓝电荷沿宿主边框同向流动，
 * 一段莓红电荷点缀，周界偶发火花点闪现，整圈带极轻微的电流闪烁。
 * 实现沿 368 BorderTrail 的 SVG rect 描边模式（pathLength=100 归一、
 * 实测宿主宽高与圆角生成几何），区别在电荷是多段短促电流 + 火花，
 * 不是 15 BorderBeam 的 conic 宽幅扫光、也不是 368 的单点彗尾。
 * 宿主须挂 .fx4-electric-host（position:relative）；本组件绝对定位铺满、
 * 不捕获指针。离屏 / 切后台 / 滚动中暂停；减弱动效时放慢流速与火花周期。
 */

const ELECTRIC_INSET = 5;
const ELECTRIC_STROKE_WIDTH = 2;

export default function ElectricBorder({ className }: { className?: string }) {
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

  const durationMs = electricDurationMs(reduce);
  const geometry = box
    ? trailRectGeometry(box.width, box.height, box.radius, ELECTRIC_STROKE_WIDTH)
    : null;
  const style = {
    '--fx4-electric-duration': `${durationMs}ms`,
    '--fx4-spark-cycle': `${sparkCycleMs(reduce)}ms`,
  } as CSSProperties;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={['fx4-electric-border', inView && 'is-live', className].filter(Boolean).join(' ')}
      style={style}
    >
      {box && geometry && geometry.width > 0 && geometry.height > 0 && (
        <svg
          className="fx4-electric-svg"
          viewBox={`0 0 ${box.width} ${box.height}`}
          width={box.width}
          height={box.height}
          focusable="false"
        >
          <rect
            className="fx4-electric-rect fx4-electric-rect-glow"
            x={geometry.x}
            y={geometry.y}
            width={geometry.width}
            height={geometry.height}
            rx={geometry.rx}
            pathLength={100}
            strokeDasharray={electricSegments()[0].dash}
          />
          {electricSegments().slice(1).map(segment => (
            <rect
              key={segment.key}
              className={`fx4-electric-rect fx4-electric-rect-${segment.key}`}
              x={geometry.x}
              y={geometry.y}
              width={geometry.width}
              height={geometry.height}
              rx={geometry.rx}
              pathLength={100}
              strokeDasharray={segment.dash}
              style={{ animationDelay: `${electricPhaseDelayMs(segment.lag, durationMs)}ms` }}
            />
          ))}
          {sparkFractions().map((fraction, index) => {
            const point = pointOnRectPerimeter(box.width, box.height, ELECTRIC_INSET, fraction);
            return (
              <circle
                key={fraction}
                className={`fx4-electric-spark${index === 3 ? ' is-berry' : ''}`}
                cx={point.x}
                cy={point.y}
                r={2.2}
                style={{ animationDelay: `${sparkDelayMs(index, reduce)}ms` }}
              />
            );
          })}
        </svg>
      )}
    </span>
  );
}
