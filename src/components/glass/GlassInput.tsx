import { useEffect, useRef, useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import InputGlow from '../fx4/InputGlow';
import { shouldReplaceErrorPill, shouldShake } from './helpers';
import './glass.css';

export type GlassInputSize = 'sm' | 'md' | 'lg';

export type GlassInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'onChange' | 'value' | 'size'
> & {
  /** 受控值（原库 defineModel<string>）。 */
  value: string;
  onChange: (value: string) => void;
  label?: string;
  error?: string;
  size?: GlassInputSize;
  /** 清空液滴按钮（默认 true；有值且非禁用/只读时出现，点后清空并聚焦）。 */
  clearable?: boolean;
  clearLabel?: string;
  /** 校验失败时抖动（默认 true；60ms 内重复触发忽略）。 */
  shake?: boolean;
  /** 多行：渲染 textarea（编辑资料 bio 字段）。 */
  multiline?: boolean;
  rows?: number;
  start?: ReactNode;
  end?: ReactNode;
};

function ClearIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true">
      <path d="M7 7l10 10M17 7 7 17" />
    </svg>
  );
}

/**
 * GlassInput（原库 GlassInput.vue 的 React 版）。
 * 沿用 InputGlow 的 error 包装模式（error?: boolean + children），不改字段的
 * 受控逻辑、校验与自动保存。玻璃参数与 Search 同套（tint 0.74 / blur 3.5
 * 折成 .glass-piece--soft）；小屏字号强制 16px 防 iOS 聚焦自动缩放。
 * 可见错误是悬浮 pill（2000ms 后自动收起），同时在 sr-only 的 FieldError
 * 文本里出现一次（pill 本身 aria-hidden，避免重复朗读）。
 * 抖动监听 error prop 变化（150ms/100ms 两档防抖阈值见 helpers），
 * 原生 invalid 事件由调用方 onInvalid 透传（本组件不拦截）。
 */
export default function GlassInput({
  value,
  onChange,
  label,
  error,
  size = 'md',
  clearable = true,
  clearLabel = '清空',
  shake = true,
  multiline = false,
  rows = 3,
  start,
  end,
  disabled,
  readOnly,
  type = 'text',
  className,
  id,
  ...rest
}: GlassInputProps) {
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const [shaking, setShaking] = useState(false);
  const [pillVisible, setPillVisible] = useState(false);
  const bornRef = useRef(0);
  const lastShakeRef = useRef(0);
  const prevErrorRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const prev = prevErrorRef.current;
    prevErrorRef.current = error;
    if (!error) { setPillVisible(false); return; }
    const now = Date.now();
    if (!prev || shouldReplaceErrorPill(now, bornRef.current)) {
      bornRef.current = now;
      setPillVisible(true);
    }
    if (shake && shouldShake(now, lastShakeRef.current)) {
      lastShakeRef.current = now;
      setShaking(false);
      const on = window.setTimeout(() => setShaking(true), 30);
      const off = window.setTimeout(() => setShaking(false), 260);
      return () => { window.clearTimeout(on); window.clearTimeout(off); };
    }
    return undefined;
  }, [error, shake]);

  useEffect(() => {
    if (!pillVisible) return undefined;
    const timer = window.setTimeout(() => setPillVisible(false), 2000);
    return () => window.clearTimeout(timer);
  }, [pillVisible]);

  const showClear = clearable && value !== '' && !disabled && !readOnly;
  const field = multiline ? (
    <textarea
      ref={inputRef as React.RefObject<HTMLTextAreaElement>}
      id={id}
      value={value}
      rows={rows}
      disabled={disabled}
      readOnly={readOnly}
      aria-invalid={Boolean(error)}
      onChange={e => onChange(e.target.value)}
      {...(rest as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
    />
  ) : (
    <input
      ref={inputRef as React.RefObject<HTMLInputElement>}
      id={id}
      value={value}
      type={type}
      disabled={disabled}
      readOnly={readOnly}
      aria-invalid={Boolean(error)}
      onChange={e => onChange(e.target.value)}
      {...rest}
    />
  );

  return (
    <span style={{ display: 'block', maxWidth: '100%' }}>
      {label ? <label className="glass-input__label" htmlFor={id}>{label}</label> : null}
      <InputGlow error={Boolean(error)}>
        <span
          className={[
            'glass-piece',
            'glass-piece--soft',
            'glass-input',
            `glass-input--${size}`,
            multiline ? 'glass-input--multiline' : '',
            shaking ? 'glass-input--shake' : '',
            disabled ? 'is-disabled' : '',
            className ?? '',
          ].filter(Boolean).join(' ')}
        >
          {start ? <span className="glass-input__slot glass-input__slot--start">{start}</span> : null}
          {field}
          {end ? <span className="glass-input__slot glass-input__slot--end">{end}</span> : null}
          {showClear && (
            <button
              type="button"
              className="glass-input__clear"
              aria-label={clearLabel}
              tabIndex={-1}
              onMouseDown={e => e.preventDefault()}
              onClick={() => { onChange(''); inputRef.current?.focus(); }}
            >
              <ClearIcon />
            </button>
          )}
          {error ? <span className="glass-input__sr-error" role="alert">{error}</span> : null}
          {error && pillVisible ? (
            <span className="glass-input__error-pill" aria-hidden="true">{error}</span>
          ) : null}
        </span>
      </InputGlow>
    </span>
  );
}
