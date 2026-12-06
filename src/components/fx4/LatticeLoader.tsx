import './fx4-lattice.css';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { latticeDelayMs, latticeGrid, latticeMotion } from './fx4HomeHelpers';

/**
 * LatticeLoader 点阵加载（第四轮 274）：点阵波纹呼吸加载——以中心为波源，
 * 点阵按距离错峰缩放/明暗，像水波一圈圈扩散。与 161 FxLoader 分页面：
 * 161 在活动/动态页，本组件落时间线页整块加载态。
 *
 * - 只动 transform/opacity（纯 CSS 动画，零 JS 逐帧开销）。
 * - 减动效只收小呼吸幅度、放慢波纹，动画不停。
 * - role=status 播报加载文案；点阵本身 aria-hidden。
 */
export default function LatticeLoader({ rows = 5, cols = 7, label = '加载中…', className }: {
  rows?: number;
  cols?: number;
  /** 读屏与可见加载文案 */
  label?: string;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const reduced = Boolean(reduce);
  const grid = latticeGrid(rows, cols);
  const motion = latticeMotion(reduced);
  const vars = {
    '--fx4-lat-duration': `${motion.durationMs}ms`,
    '--fx4-lat-min-scale': motion.minScale,
    '--fx4-lat-max-scale': motion.maxScale,
    '--fx4-lat-min-opacity': motion.minOpacity,
    '--fx4-lat-cols': grid.cols,
  } as CSSProperties;

  return (
    <div className={['fx4-lattice', className].filter(Boolean).join(' ')} style={vars} role="status" aria-label={label}>
      <div className="fx4-lattice-grid" aria-hidden="true">
        {Array.from({ length: grid.rows * grid.cols }, (_, index) => {
          const row = Math.floor(index / grid.cols);
          const col = index % grid.cols;
          return (
            <span
              key={index}
              className="fx4-lattice-dot"
              style={{ '--fx4-lat-delay': `${latticeDelayMs(row, col, grid.rows, grid.cols, reduced)}ms` } as CSSProperties}
            />
          );
        })}
      </div>
      <p className="fx4-lattice-label">{label}</p>
    </div>
  );
}
