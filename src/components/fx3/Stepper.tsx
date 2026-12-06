import './fx3-base.css';
import type { CSSProperties } from 'react';
import { stepperState } from './fx3Helpers';

export interface StepperStep {
  label: string;
}

/**
 * Stepper 步骤条（第三轮 162）：当前步高亮（呼吸光环）、完成步勾选、连接线填充动画。
 * 纯呈现组件：当前步由外部按已有表单状态算好传入（见 fx3Helpers 的 capsuleCreateStep 等），
 * 不持有流程状态、不改任何提交逻辑。连接线只动 transform scaleX。
 */
export default function Stepper({ steps, current, ariaLabel = '进度', className, style }: {
  steps: readonly StepperStep[];
  /** 当前步下标（0 起），越界自动夹紧 */
  current: number;
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const state = stepperState(steps.length, current);
  if (steps.length === 0) return null;
  return (
    <ol
      className={['fx3-stepper', className].filter(Boolean).join(' ')}
      style={style}
      aria-label={ariaLabel}
    >
      {steps.map((step, i) => {
        const status = state.states[i];
        return (
          <li
            key={`${step.label}-${i}`}
            className={`fx3-stepper-step is-${status}`}
            aria-current={status === 'current' ? 'step' : undefined}
          >
            <span className="fx3-stepper-node" aria-hidden="true">
              {status === 'current' && <span className="fx3-stepper-pulse" />}
              {status === 'done' ? (
                <svg className="fx3-stepper-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 12.5 9.5 18 20 6.5" />
                </svg>
              ) : (
                i + 1
              )}
            </span>
            <span className="fx3-stepper-label">{step.label}</span>
            {i < steps.length - 1 && (
              <span className="fx3-stepper-line" aria-hidden="true">
                <span className={`fx3-stepper-line-fill${state.segments[i] ? ' is-filled' : ''}`} />
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
