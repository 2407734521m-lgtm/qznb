import './fx2.css';
import { Fragment, useEffect, useRef, useState } from 'react';
import { ensureFxScrollPause } from './scrollPause';

/**
 * 光束连接（AnimatedBeam）：思路借鉴 Magic UI Animated Beam（MIT，见
 * THIRD_PARTY_NOTICES.md），自研实现，无新依赖。
 *
 * - 三节点流程条（报名参加 → 现场签到 → 一起出发）：节点圆点+标签，
 *   节点间轨道线 + div 渐变光束段 transform translateX 循环（div 方案省成本）。
 * - 门控：IO 可见且文档可见时才跑（.fx2-beam-active）；html.fx-scrolling
 *   时 CSS 暂停，离屏/切后台暂停。只动 transform/opacity。
 * - 触屏：光束段变短、周期变慢；prefers-reduced-motion：低透明慢速流动
 *   （弱动态，不静止）。
 * - 节点纯信息条不可点，不改任何报名/点击逻辑。
 */

/** 光束段横向位移（px）：progress 钳制 0..1 后映射到轨道宽；CSS keyframes 同映射。 */
export function beamSegmentX(progress: number, trackWidth: number): number {
  if (!Number.isFinite(progress) || !Number.isFinite(trackWidth) || trackWidth <= 0) return 0;
  const p = Math.min(1, Math.max(0, progress));
  return p * trackWidth;
}

export interface BeamEventLike {
  event_at?: string | null;
}

/**
 * 最近一期未结束活动的日期文案：取 event_at >= now 中最早一期，
 * 按活动页已有格式化（toLocaleString）输出；无则 null。
 */
export function nextUpcomingLabel(events: BeamEventLike[], now: number): string | null {
  if (!Array.isArray(events) || !Number.isFinite(now)) return null;
  let best: number | null = null;
  for (const e of events) {
    if (!e?.event_at) continue;
    const t = new Date(e.event_at).getTime();
    if (!Number.isFinite(t) || t < now) continue;
    if (best === null || t < best) best = t;
  }
  return best === null ? null : new Date(best).toLocaleString();
}

export interface AnimatedBeamProps {
  /** 最近一期未结束活动的日期文案（第三节点下方小字）；无则不显示。 */
  upcomingLabel?: string | null;
}

const STEPS = ['报名参加', '现场签到', '一起出发'] as const;

export default function AnimatedBeam({ upcomingLabel }: AnimatedBeamProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    ensureFxScrollPause();
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') {
      setActive(!document.hidden);
      return;
    }
    let intersecting = false;
    const sync = () => setActive(intersecting && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = !!entry?.isIntersecting;
      sync();
    }, { threshold: 0.05 });
    observer.observe(root);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return (
    <div ref={rootRef} className={'fx2-beam' + (active ? ' fx2-beam-active' : '')}>
      <div className="fx2-beam-steps" role="list" aria-label="活动流程">
        {STEPS.map((label, i) => (
          <Fragment key={label}>
            <div
              role="listitem"
              className={'fx2-beam-step' + (i === 1 ? ' fx2-beam-step-mid' : i === 2 ? ' fx2-beam-step-last' : '')}
            >
              <span className="fx2-beam-dot" aria-hidden="true" />
              <span className="fx2-beam-label">{label}</span>
              {i === 2 && upcomingLabel ? <span className="fx2-beam-date">{upcomingLabel}</span> : null}
            </div>
            {i < STEPS.length - 1 && (
              <span className={'fx2-beam-track' + (i === 1 ? ' fx2-beam-track-b' : '')} aria-hidden="true">
                <span className="fx2-beam-seg" />
              </span>
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
