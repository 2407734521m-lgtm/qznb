import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { glassTabIndex } from './helpers';
import '../dg/dg.css';
import './glass.css';

export type GlassTabOption<T extends string = string> = {
  value: T;
  label: string;
  /** 未读角标等小徽标（私聊「消息」未读红点即走这里，数据逻辑不动）。 */
  badge?: ReactNode;
  'aria-label'?: string;
};

export type GlassTabsProps<T extends string = string> = {
  options: readonly GlassTabOption<T>[];
  /** 受控选中值（原库 defineModel<string | null>）。不在选项里时回落第 0 段。 */
  value: T | null;
  onChange: (value: T) => void;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
};

/**
 * GlassTabs（原库 GlassTabs.vue 的 React 版）。
 * 表现层复用 DgSegmentedCapsule 的 dg-seg 灰槽 + 玻璃滑块（滑动、途中拉伸、
 * 落点回弹、RGB 色散边缘），签名保持 value/onChange；滑块位置只用 transform。
 * 原库的 GlassTravelLens 透镜滑向选中项由 dg-seg-pill 承担（弹簧由 dg.css 的
 * .45s cubic-bezier(0.3,1.2,0.4,1) 拉伸动画近似，拖动跟随不在本批）。
 * 外框圆角：sm 18px / md 20px / lg 24px（与 pill 项同心）；水平默认 rounded-full。
 */
export default function GlassTabs<T extends string>({
  options,
  value,
  onChange,
  label = '切换选项',
  size = 'md',
  className,
}: GlassTabsProps<T>) {
  const index = glassTabIndex(options, value);
  const [tick, setTick] = useState(0);
  const prevRef = useRef(index);

  useEffect(() => { ensureFxScrollPause(); }, []);
  useEffect(() => {
    if (prevRef.current !== index) {
      prevRef.current = index;
      setTick(t => t + 1);
    }
  }, [index]);

  const radius = size === 'sm' ? 18 : size === 'lg' ? 24 : 20;
  const pillStyle = {
    '--dg-seg-index': index,
    '--dg-seg-count': options.length,
  } as CSSProperties;
  return (
    <div
      className={`glass-piece glass-tabs${className ? ` ${className}` : ''}`}
      style={{ borderRadius: radius }}
    >
      <div className="dg-seg" role="radiogroup" aria-label={label}>
        <span className="dg-seg-pill" style={pillStyle} aria-hidden="true">
          <span key={tick} className={`dg-seg-pill-glass${tick > 0 ? ' is-stretching' : ''}`} />
        </span>
        {options.map(option => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={value === option.value}
            aria-label={option['aria-label']}
            className={value === option.value ? 'is-active' : undefined}
            onClick={() => { if (value !== option.value) onChange(option.value); }}
          >
            {option.label}
            {option.badge}
          </button>
        ))}
      </div>
    </div>
  );
}
