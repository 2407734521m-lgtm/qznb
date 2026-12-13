import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import './glass.css';

export type GlassActionState = 'idle' | 'pending' | 'success';

export type GlassActionButtonProps = {
  /** onAction 与 action 二选一（onAction ?? action），可返回 Promise。 */
  onAction?: () => unknown;
  action?: () => unknown;
  label?: string;
  pendingLabel?: string;
  successLabel?: string;
  /** 失败后显示；不设则用 retryLabel。 */
  errorLabel?: string;
  retryLabel?: string;
  /** success 后延迟复位毫秒；0=不自动复位。 */
  resetAfter?: number;
  /** 变化即复位 idle。 */
  resetKey?: unknown;
  /** sweep 占位：本批只接状态机，整页色带 sweep 随 glass-sweep.ts 第二批再接。 */
  sweep?: boolean | unknown;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'warm';
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
  children?: ReactNode;
  onSuccess?: () => void;
  /** 原库 success/error 两个 emit 与 actionError 同发；React 侧合并为 onError 一个回调。 */
  onError?: (error: unknown) => void;
};

export type GlassActionButtonHandle = { reset: () => void };

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12h14" />
      <path d="m11 5 7 7-7 7" />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg className="glass-action__spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M21 12a9 9 0 1 1-6.22-8.56" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path className="glass-action__check" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}

/**
 * GlassActionButton（原库 GlassActionButton.vue 的 React 版）。
 * 状态机 idle → pending → success（失败回 idle + failed 文案），runId 守卫
 * 让重复点击/复位使旧异步结果失效；逐字标签 LETTER（每字 0.25s、间隔 0.01s，
 * Array.from 拆字不断 emoji）；对勾绘制 CHECK 0.54s。
 * 内部复用 StatefulButton 的“状态只做呈现”口径，但状态机在本组件内闭环，
 * 调用方只传 onAction 并按 Promise 结果走 success/error，不再另持状态机。
 */
const GlassActionButton = forwardRef<GlassActionButtonHandle, GlassActionButtonProps>(function GlassActionButton(
  {
    onAction,
    action,
    label = '继续',
    pendingLabel,
    successLabel,
    errorLabel,
    retryLabel,
    resetAfter = 0,
    resetKey,
    sweep: _sweep,
    size = 'md',
    variant = 'primary',
    disabled = false,
    type = 'button',
    className,
    children,
    onSuccess,
    onError,
  },
  ref,
) {
  const reduce = useReducedMotion();
  const [state, setState] = useState<GlassActionState>('idle');
  const [failed, setFailed] = useState(false);
  const runIdRef = useRef(0);

  function reset() {
    runIdRef.current += 1;
    setState('idle');
    setFailed(false);
  }

  useImperativeHandle(ref, () => ({ reset }), []);
  useEffect(() => { reset(); }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (state !== 'success' || !resetAfter) return undefined;
    const timer = window.setTimeout(() => reset(), resetAfter);
    return () => window.clearTimeout(timer);
  }, [state, resetAfter]);

  const visibleLabel = state === 'pending'
    ? (pendingLabel ?? label)
    : state === 'success'
      ? (successLabel ?? label)
      : failed
        ? (errorLabel ?? retryLabel ?? label)
        : (children ? '' : label);
  const letters = Array.from(visibleLabel);

  async function run() {
    const fn = onAction ?? action;
    if (state !== 'idle' || disabled || !fn) return;
    const id = ++runIdRef.current;
    setFailed(false);
    setState('pending');
    try {
      await fn();
      if (runIdRef.current !== id) return;
      setState('success');
      onSuccess?.();
    } catch (error) {
      if (runIdRef.current !== id) return;
      setState('idle');
      setFailed(true);
      onError?.(error);
    }
  }

  const busy = state === 'pending';
  return (
    <motion.button
      type={type}
      className={[
        'glass-btn',
        `glass-btn--${size}`,
        'glass-piece',
        'glass-action',
        variant === 'warm' ? 'qz-btn-warm' : 'pri',
        className ?? '',
      ].filter(Boolean).join(' ')}
      disabled={disabled}
      aria-busy={busy}
      aria-disabled={busy || state !== 'idle'}
      data-glass-tempo="quick"
      onClick={() => void run()}
      whileHover={reduce || disabled || busy ? undefined : { scale: 1.04 }}
      whileTap={reduce || disabled || busy ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28, mass: 0.8 }}
    >
      <span className="glass-action__icon" aria-hidden="true">
        {state === 'pending' ? <SpinnerIcon />
          : state === 'success' ? <CheckIcon />
          : <ArrowIcon />}
      </span>
      <span className="glass-action__letters" aria-hidden="true">
        {children && state === 'idle' && !failed ? children : letters.map((ch, i) => (
          <span key={`${ch}-${i}`} className="glass-action__letter" style={{ '--glass-c': i } as React.CSSProperties}>
            {ch === ' ' ? ' ' : ch}
          </span>
        ))}
      </span>
      <span role="status" className="glass-input__sr-error">{visibleLabel}</span>
    </motion.button>
  );
});

export default GlassActionButton;
