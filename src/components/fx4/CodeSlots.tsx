import { useEffect, useRef, useState } from 'react';
import {
  backspaceCode,
  codeDigits,
  distributeCodeText,
  isCodeComplete,
} from './fx4FormHelpers';
import './fx4-form.css';

/**
 * 268 CodeSlots 代码槽：分格验证码输入。逐格填入自动跳格、退格退回上一格、
 * 粘贴整串自动分发、填满时一道微光扫过整排。
 * 受控语义与原 CodeInput 完全一致（value 纯数字串、onChange 回传新值），
 * 登录校验与提交逻辑零改动；原 CodeInput 仍供 App 层 TOTP/兑换码使用。
 */
export default function CodeSlots({ value, onChange, onEnter, autoFocus = false, disabled = false, length = 6, error = false }: {
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  disabled?: boolean;
  length?: number;
  /** 验证码错误态：槽位亮红边，不被冷光盖住（纯视觉） */
  error?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [focused, setFocused] = useState<number | null>(null);
  const [popKeys, setPopKeys] = useState<Record<number, number>>({});
  const prevDigitsRef = useRef<string[]>(codeDigits(value, length));
  const digits = codeDigits(value, length);
  const complete = isCodeComplete(value, length);

  // 哪一格新落了数字，就让那一格的底光弹一下（装饰层重挂，输入框不重挂）
  useEffect(() => {
    const prev = prevDigitsRef.current;
    const changed: number[] = [];
    digits.forEach((d, i) => { if (d && d !== prev[i]) changed.push(i); });
    prevDigitsRef.current = digits;
    if (!changed.length) return;
    setPopKeys(old => {
      const next = { ...old };
      for (const i of changed) next[i] = (next[i] || 0) + 1;
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const focusBox = (i: number) => {
    const el = refs.current[Math.max(0, Math.min(i, length - 1))];
    el?.focus();
    el?.select();
  };

  const writeFrom = (start: number, text: string) => {
    const r = distributeCodeText(digits, start, text, length);
    onChange(r.value);
    if (text.replace(/\D/g, '')) focusBox(r.nextFocus);
  };

  return (
    <div
      className={`code-input fx4-slots${complete ? ' is-complete' : ''}${error ? ' is-error' : ''}${disabled ? ' is-disabled' : ''}`}
      role="group"
      aria-label="验证码"
      onPaste={e => {
        e.preventDefault();
        writeFrom(0, e.clipboardData.getData('text'));
      }}
    >
      {complete && <span key={value} className="fx4-slots-sweep" aria-hidden="true" />}
      {digits.map((digit, i) => (
        <span key={i} className={`fx4-slot${focused === i ? ' is-active' : ''}${digit ? ' is-filled' : ''}`}>
          <span className="fx4-slot-ring" aria-hidden="true" />
          <input
            ref={el => { refs.current[i] = el; }}
            className="fx4-slot-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            aria-label={`验证码第 ${i + 1} 位`}
            aria-invalid={error || undefined}
            maxLength={1}
            value={digit}
            disabled={disabled}
            autoFocus={autoFocus && i === 0}
            onChange={e => writeFrom(i, e.target.value)}
            onFocus={e => { setFocused(i); e.target.select(); }}
            onBlur={() => setFocused(old => (old === i ? null : old))}
            onKeyDown={e => {
              if (e.key === 'Enter') { onEnter?.(); return; }
              if (e.key === 'Backspace') {
                e.preventDefault();
                const r = backspaceCode(digits, i, length);
                onChange(r.value);
                if (r.nextFocus !== i) focusBox(r.nextFocus);
                return;
              }
              if (e.key === 'ArrowLeft') { e.preventDefault(); focusBox(i - 1); }
              if (e.key === 'ArrowRight') { e.preventDefault(); focusBox(i + 1); }
            }}
          />
          <span
            key={popKeys[i] || 0}
            className={`fx4-slot-pop${(popKeys[i] || 0) > 0 ? ' is-pop' : ''}`}
            aria-hidden="true"
          />
        </span>
      ))}
    </div>
  );
}
