import { useEffect, useRef, useState } from 'react';
import type { ChangeEventHandler, CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import SettingIcon from '../SettingIcon';
import { bellSlashMs, bellSwingDeg, bellWaveDelayMs } from './fx4FormHelpers';
import './fx4-form.css';

/**
 * 266 BellToggle 铃铛开关：开关时铃铛摇摆、声波向外扩散；关时静音斜线画出、铃铛转灰。
 * 铃铛图形复用设置页同款 SettingIcon bell。底层仍是原生 checkbox，
 * checked/onChange 与原开关语义一致，键盘可达，触控区 64×44。
 * 减动效只压低摇摆角度与节奏，动画保留。
 */
export default function BellToggle({ checked, onChange, disabled = false, ariaLabel }: {
  checked: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const reduce = useReducedMotion();
  const [tick, setTick] = useState(0);
  const prevRef = useRef(checked);

  useEffect(() => {
    if (prevRef.current !== checked) {
      prevRef.current = checked;
      setTick(t => t + 1);
    }
  }, [checked]);

  const style = {
    '--fx4-bell-deg': `${bellSwingDeg(!!reduce)}deg`,
    '--fx4-bell-slash-ms': `${bellSlashMs(checked, !!reduce)}ms`,
  } as CSSProperties;

  return (
    <span className={`fx4-bell${checked ? ' is-on' : ''}${disabled ? ' is-disabled' : ''}`} style={style}>
      <input
        className="fx4-bell-input"
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-checked={checked}
      />
      <span className="fx4-bell-track" aria-hidden="true">
        <span className="fx4-bell-knob">
          {checked && tick > 0 && [0, 1].map(i => (
            <span
              key={`${tick}-${i}`}
              className="fx4-bell-wave"
              style={{ animationDelay: `${bellWaveDelayMs(i, !!reduce)}ms` }}
            />
          ))}
          <span key={tick} className={`fx4-bell-glyph${tick > 0 ? ' is-swinging' : ''}`}>
            <SettingIcon name="bell" size={15} />
          </span>
          <span className="fx4-bell-slash" />
        </span>
      </span>
    </span>
  );
}
