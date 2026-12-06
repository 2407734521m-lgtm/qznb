import './fx3-controls.css';
import FxLoader from './FxLoader';
import { stepperState } from './fx3Helpers';
import { multiStepBarScale } from './fx3ControlsHelpers';

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 12.5 9.5 18 20 6.5" />
    </svg>
  );
}

function StepDotIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="3.4" />
    </svg>
  );
}

/**
 * MultiStepLoader 多步加载（第三轮 160）：步骤文案随阶段轮换（key 切换触发淡入上浮）、
 * 步骤点阵显示已完成/当前/待走、进度条按总进度 scaleX 填充。
 * 纯呈现组件：阶段与进度全部由外部按真实流程映射传入（见 fx3ControlsHelpers 的相册映射），
 * 组件自己不计时、不推进步骤，不会假装进度。
 */
export default function MultiStepLoader({
  steps,
  currentStep,
  progress,
  detail,
  label = '处理进度',
}: {
  steps: readonly string[];
  currentStep: number;
  /** 总进度 0–1 */
  progress: number;
  /** 步骤文案下方的补充说明，如“第 2/5 张 · 48%” */
  detail?: string;
  label?: string;
}) {
  const state = stepperState(steps.length, currentStep);
  const scale = multiStepBarScale(progress);
  const pct = Math.round(scale * 100);
  const currentLabel = steps[state.current] ?? '';
  return (
    <div className="fx3-msloader" aria-label={label}>
      <div className="fx3-msloader-head">
        <FxLoader variant="ring" size={16} decorative />
        <span className="fx3-msloader-current" key={`step-${state.current}`} aria-live="polite">
          {currentLabel}
        </span>
        <span className="fx3-msloader-pct">{pct}%</span>
      </div>
      <div
        className="fx3-msloader-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={`${currentLabel}，${pct}%`}
      >
        <div className="fx3-msloader-fill" style={{ transform: `scaleX(${scale})` }} />
      </div>
      <ol className="fx3-msloader-steps">
        {steps.map((step, index) => {
          const status = state.states[index] ?? 'upcoming';
          return (
            <li key={step} className={`fx3-msloader-step is-${status}`} aria-current={status === 'current' ? 'step' : undefined}>
              <span className="fx3-msloader-dot" aria-hidden="true">
                {status === 'done' ? <CheckIcon /> : <StepDotIcon />}
              </span>
              <span className="fx3-msloader-step-label">{step}</span>
            </li>
          );
        })}
      </ol>
      {detail && <div className="fx3-msloader-detail">{detail}</div>}
    </div>
  );
}
