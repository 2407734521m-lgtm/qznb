import './fx3-base.css';
import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties, MouseEventHandler, ReactNode } from 'react';
import FreeFxLoader from '../fx6/loaders/FreeFxLoaders';
import { buttonStateIsBusy, buttonStateResetDelay, nextButtonState } from './fx3Helpers';
import type { ButtonState } from './fx3Helpers';

export type { ButtonState };

/**
 * StatefulButton 状态机 hook：页面持有状态、按请求结果 dispatch，
 * success/error 停留片刻后自动回 idle（时长见 buttonStateResetDelay），卸载自动清计时。
 * 用法：const btn = useButtonStateMachine(); 提交前 btn.submit()，成功 btn.resolve()，失败 btn.reject()。
 */
export function useButtonStateMachine() {
  const [state, setState] = useState<ButtonState>('idle');
  const submit = useCallback(() => setState(cur => nextButtonState(cur, 'submit')), []);
  const resolve = useCallback(() => setState(cur => nextButtonState(cur, 'resolve')), []);
  const reject = useCallback(() => setState(cur => nextButtonState(cur, 'reject')), []);
  const reset = useCallback(() => setState(cur => nextButtonState(cur, 'reset')), []);
  useEffect(() => {
    const delay = buttonStateResetDelay(state);
    if (delay == null) return undefined;
    const timer = window.setTimeout(() => setState(cur => nextButtonState(cur, 'timeout')), delay);
    return () => window.clearTimeout(timer);
  }, [state]);
  return { state, submit, resolve, reject, reset };
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 3 10.5 13.5" />
      <path d="M21 3 14 21l-3.5-7.5L3 10z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12.5 9.5 18 20 6.5" />
    </svg>
  );
}

function ErrorIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v9" />
      <path d="M12 18.2v.3" />
    </svg>
  );
}

/**
 * StatefulButton 状态按钮（第三轮 171）：idle→loading→success/error 状态机呈现。
 * 状态完全由外部 props 驱动（配合 useButtonStateMachine），组件自己不发请求；
 * 原有 onClick 与 disabled 逻辑由页面照旧传入，loading 时在外部 disabled 之外再自锁防连点。
 * 图标与文案按状态切换（key 换挂载触发 pop 动画），成功/失败色面只动 opacity。
 */
export default function StatefulButton({
  state,
  onClick,
  disabled = false,
  children,
  loadingLabel = '处理中…',
  successLabel = '已完成',
  errorLabel = '失败，请重试',
  idleIcon,
  type = 'button',
  className,
  style,
}: {
  state: ButtonState;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  /** idle 态文案 */
  children?: ReactNode;
  loadingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  /** idle 态图标，默认发送箭头 */
  idleIcon?: ReactNode;
  type?: 'button' | 'submit';
  className?: string;
  style?: CSSProperties;
}) {
  const busy = buttonStateIsBusy(state);
  const label = state === 'loading' ? loadingLabel
    : state === 'success' ? successLabel
      : state === 'error' ? errorLabel
        : children;
  return (
    <button
      type={type}
      className={['fx3-stateful-btn', `is-${state}`, className].filter(Boolean).join(' ')}
      style={style}
      disabled={disabled || busy}
      aria-busy={busy}
      onClick={onClick}
    >
      <span className="fx3-stateful-tint fx3-stateful-tint-success" aria-hidden="true" />
      <span className="fx3-stateful-tint fx3-stateful-tint-error" aria-hidden="true" />
      <span className="fx3-stateful-icon" key={`icon-${state}`} aria-hidden="true">
        {state === 'loading' ? <FreeFxLoader variant="clock" size={15} decorative />
          : state === 'success' ? <CheckIcon />
            : state === 'error' ? <ErrorIcon />
              : (idleIcon ?? <SendIcon />)}
      </span>
      <span className="fx3-stateful-label" key={`label-${state}`} aria-live="polite">
        {label}
      </span>
    </button>
  );
}
