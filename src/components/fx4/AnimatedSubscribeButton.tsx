import './fx4.css';
import type { CSSProperties, MouseEventHandler } from 'react';
import { useReducedMotion } from 'framer-motion';
import FxLoader from '../fx3/FxLoader';
import {
  SUBSCRIBE_BELL_SWING_DEG,
  SUBSCRIBE_BELL_SWING_REDUCED_DEG,
  subscribeAriaLabel,
  subscribeLabel,
  subscribePhase,
  subscribePressScale,
} from './fx4CardHelpers';
import { useFx4InView } from './useFx4InView';

function BellIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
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

/**
 * AnimatedSubscribeButton 订阅按钮（第四轮 280）：报名按钮 morph 为订阅式动画按钮。
 * 未报名：莓红实心 + 铃铛在视口内轻摆；报名成功后色面交叉淡入为浅莓红「已报名」态，
 * 对勾弹入、铃铛阻尼摆动一次；点按已报名态走页面原有取消确认，取消后回退未报名态。
 * 状态完全由外部 joined/busy 驱动，组件自己不发请求；原有 onClick（报名/取消 RPC）零改动。
 * morph 只动 transform/opacity；减弱动效只收小摆幅与缩放。取代本按钮原 PulsatingButton 脉冲环。
 */
export default function AnimatedSubscribeButton({
  joined,
  busy,
  checkedIn = false,
  onClick,
  style,
}: {
  joined: boolean;
  busy: boolean;
  checkedIn?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
  style?: CSSProperties;
}) {
  const reduce = useReducedMotion();
  const { ref, inView } = useFx4InView<HTMLButtonElement>();
  const phase = subscribePhase(joined, busy);
  const vars = {
    '--fx4-sub-press': subscribePressScale(true, Boolean(reduce)),
    '--fx4-sub-swing': `${reduce ? SUBSCRIBE_BELL_SWING_REDUCED_DEG : SUBSCRIBE_BELL_SWING_DEG}deg`,
  } as CSSProperties;

  return (
    <button
      ref={ref}
      type="button"
      className={`fx4-sub is-${phase}`}
      style={{ ...vars, ...style }}
      disabled={busy}
      aria-pressed={joined}
      aria-busy={busy}
      aria-label={subscribeAriaLabel(phase, checkedIn)}
      onClick={onClick}
    >
      <span className="fx4-sub-tint fx4-sub-tint-idle" aria-hidden="true" />
      <span className="fx4-sub-tint fx4-sub-tint-joined" aria-hidden="true" />
      <span className="fx4-sub-content" key={phase}>
        {phase === 'busy' ? (
          <>
            <span className="fx4-sub-icon"><FxLoader variant="ring-dual" size={15} decorative /></span>
            <span aria-live="polite">{subscribeLabel(phase)}</span>
          </>
        ) : phase === 'joined' ? (
          <>
            <span className="fx4-sub-icon fx4-sub-check"><CheckIcon /></span>
            <span>{subscribeLabel(phase)}</span>
            <span className="fx4-sub-icon fx4-sub-bell-swing"><BellIcon filled /></span>
            <span className="fx4-sub-hint">点按取消</span>
          </>
        ) : (
          <>
            <span className={`fx4-sub-icon${inView ? ' fx4-sub-bell-live' : ''}`}><BellIcon /></span>
            <span>{subscribeLabel(phase)}</span>
          </>
        )}
      </span>
    </button>
  );
}
