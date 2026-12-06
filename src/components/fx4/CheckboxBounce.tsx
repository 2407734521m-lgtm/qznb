import { useEffect, useRef, useState } from 'react';
import type { ChangeEventHandler, CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { checkboxBouncePeak, checkboxDrawMs } from './fx4FormHelpers';
import './fx4-form.css';

/**
 * 381 CheckboxBounce 弹跳复选：勾选时方框弹性缩放、对勾描画而出，取消时小幅回弹收回。
 * 底层仍是原生 checkbox（键盘空格可达、表单语义不变），checked/onChange 与原样一致；
 * 触控区 44px，视觉框 22px。减动效只压低峰值与描画时长，动画保留。
 */
export default function CheckboxBounce({ checked, onChange, disabled = false, ariaLabel, className }: {
  checked: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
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
    '--fx4-check-peak': checkboxBouncePeak(!!reduce),
    '--fx4-check-draw': `${checkboxDrawMs(checked, !!reduce)}ms`,
  } as CSSProperties;

  return (
    <span className={`fx4-check${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`} style={style}>
      <input
        className="fx4-check-input"
        type="checkbox"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel}
      />
      <span
        key={tick}
        className={`fx4-check-box${checked ? ' is-on' : ''}${tick > 0 ? ' is-bouncing' : ''}`}
        aria-hidden="true"
      >
        <svg className="fx4-check-mark" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4.5 12.5 9.8 17.8 19.5 6.5" />
        </svg>
      </span>
    </span>
  );
}
