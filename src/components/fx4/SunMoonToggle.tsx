import './fx4-sunmoon.css';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ambienceLabel, starTwinkleDelayMs, sunMoonMotion, toggleAmbience } from './fx4HomeHelpers';
import type { FateAmbience } from './fx4HomeHelpers';

/**
 * SunMoonToggle 日月开关（第四轮 284）：滑钮在轨道上滑动，月亮与太阳形变互换——
 * 夜晚：弯月 + 星星错峰闪烁；白昼：太阳光芒缓转、星星淡出。
 * 只切换命运笔记页自身氛围（data-fate-ambience），不动全站浅色主题与 Dock。
 *
 * - 轨道昼夜两层以 opacity 交叉淡化，滑钮/光芒/星星只动 transform/opacity。
 * - 减动效只缩短形变时长、放慢闪烁，切换照常。
 * - role=switch，aria-checked 表示白昼氛围是否开启。
 */
const STAR_COUNT = 5;

export default function SunMoonToggle({ value, onChange, className }: {
  value: FateAmbience;
  onChange: (next: FateAmbience) => void;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const motion = sunMoonMotion(Boolean(reduce));
  const isDay = value === 'day';
  const vars = {
    '--fx4-sm-duration': `${motion.durationMs}ms`,
    '--fx4-sm-shift': `${motion.knobShiftPx}px`,
    '--fx4-sm-twinkle': `${motion.twinkleMs}ms`,
  } as CSSProperties;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDay}
      aria-label={`氛围切换，当前${ambienceLabel(value)}，点按切到${ambienceLabel(toggleAmbience(value))}`}
      className={['fx4-sunmoon', isDay ? 'is-day' : 'is-night', className].filter(Boolean).join(' ')}
      style={vars}
      onClick={() => onChange(toggleAmbience(value))}
    >
      <span className="fx4-sunmoon-track fx4-sunmoon-track-night" aria-hidden="true" />
      <span className="fx4-sunmoon-track fx4-sunmoon-track-day" aria-hidden="true" />
      <span className="fx4-sunmoon-stars" aria-hidden="true">
        {Array.from({ length: STAR_COUNT }, (_, index) => (
          <span
            key={index}
            className={`fx4-sunmoon-star fx4-sunmoon-star-${index}`}
            style={{ '--fx4-sm-star-delay': `${starTwinkleDelayMs(index)}ms` } as CSSProperties}
          />
        ))}
      </span>
      <span className="fx4-sunmoon-knob" aria-hidden="true">
        <span className="fx4-sunmoon-moon" />
        <span className="fx4-sunmoon-sun">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
            <path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.2 5.2l1.8 1.8M17 17l1.8 1.8M18.8 5.2 17 7M7 17l-1.8 1.8" />
          </svg>
        </span>
      </span>
    </button>
  );
}
