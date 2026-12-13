import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import './dg.css';

export type DgSegmentOption<T extends string = string> = { value: T; label: string };

/** 选中值在选项里的下标；值不在选项里时回落到第 0 段，避免滑块飞出。 */
export function dgSegmentIndex<T extends string>(
  options: readonly DgSegmentOption<T>[],
  value: T,
): number {
  const index = options.findIndex(option => option.value === value);
  return index < 0 ? 0 : index;
}

/**
 * Dinggao 液态玻璃分段胶囊（motion-segmented-capsule，MIT，原版见
 * ~/workspace/dinggao-free/motion-segmented-capsule.html）。
 * 原版是 WebGL2 全屏演示；落站用纯 CSS 复现动效签名：玻璃滑块在
 * 标签间滑动、途中横向拉伸、落点微回弹、边缘 RGB 色散。
 * 形态沿用 Konsta 分段（灰槽 + 浮起钮，同一尺寸），只换滑块动效；
 * 标签仍是真实按钮（radiogroup + radio），不改分段的数据逻辑。
 * 滑块位置只用 transform（translateX 百分比相对自身宽，一段正好
 * 100%）；首次挂载不播拉伸动画，只在选中下标变化时播一次。
 */
export default function DgSegmentedCapsule<T extends string>({ options, value, onChange, ariaLabel, className }: {
  options: readonly DgSegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  /** 行内使用（如灵动岛动画性能行）传 'dg-seg--in-row' 去掉顶间距 */
  className?: string;
}) {
  const index = dgSegmentIndex(options, value);
  const [tick, setTick] = useState(0);
  const prevRef = useRef(index);

  useEffect(() => { ensureFxScrollPause(); }, []);
  useEffect(() => {
    if (prevRef.current !== index) {
      prevRef.current = index;
      setTick(t => t + 1);
    }
  }, [index]);

  const pillStyle = {
    '--dg-seg-index': index,
    '--dg-seg-count': options.length,
  } as CSSProperties;

  return (
    <div className={`dg-seg${className ? ` ${className}` : ''}`} role="radiogroup" aria-label={ariaLabel}>
      <span className="dg-seg-pill" style={pillStyle} aria-hidden="true">
        <span key={tick} className={`dg-seg-pill-glass${tick > 0 ? ' is-stretching' : ''}`} />
      </span>
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={value === option.value ? 'is-active' : undefined}
          onClick={() => { if (value !== option.value) onChange(option.value); }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
