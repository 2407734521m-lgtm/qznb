import './fx.css';
import type { CSSProperties } from 'react';

/**
 * 点阵底纹（DotGrid）：Magic UI DotPattern 思路的自研 CSS 版。
 * 纯 radial-gradient 平铺，不占布局、不捕获指针，适合给头部/横幅区垫一层极淡的质感。
 * 静态效果，无动画，prefers-reduced-motion 下同样可用。
 */
export interface DotGridProps {
  /** 点间距 px，默认 22 */
  gap?: number;
  /** 点半径 px，默认 1.4 */
  dotSize?: number;
  /** 点颜色，默认莓红 10% 透明 */
  color?: string;
  /** 边缘淡出（径向 mask），默认 true */
  fade?: boolean;
  className?: string;
}

export default function DotGrid({
  gap = 22,
  dotSize = 1.4,
  color = 'rgba(180, 67, 85, .10)',
  fade = true,
  className,
}: DotGridProps) {
  const style = {
    '--fx-dot-gap': `${Math.max(8, gap)}px`,
    '--fx-dot-size': `${Math.max(0.6, dotSize)}px`,
    '--fx-dot-color': color,
  } as CSSProperties;
  return (
    <span
      aria-hidden="true"
      className={['fx-dotgrid', fade && 'fx-dotgrid-fade', className].filter(Boolean).join(' ')}
      style={style}
    />
  );
}
