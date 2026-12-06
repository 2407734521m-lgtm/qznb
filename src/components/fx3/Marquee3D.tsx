import './fx3-finale.css';
import { useEffect, useRef, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { fallbackColorFor, initialOf } from '../fx/AvatarCircles';
import {
  buildMarqueeColumns,
  marqueeColumnDuration,
  marqueeTilt,
  type MarqueeMember,
} from './fx3FinaleHelpers';

export type { MarqueeMember };

/**
 * Marquee3D 三维成员跑马灯（第三轮 157）：实现思路来自 Aceternity UI 的 3DMarquee，
 * 用站内自研 CSS 重写——成员卡排成三列，整块平面以 rotateX/rotateZ 透视倾斜，
 * 每列以纯 CSS translate 循环滚动（中列反向），无 Tailwind、无新依赖。
 * 许可说明见 THIRD_PARTY_NOTICES.md（Aceternity 免费组件仅作效果思路参考，未复制源码）。
 *
 * - 只许首屏一处：中偏重成本，靠克制卡数（不重复成员 ≤12、渲染 ≤24 张）守帧率预算。
 * - 动画只动 transform：暂停靠直接切换根节点 class，不触发 React 重渲染；
 *   离屏（IntersectionObserver）、页面滚动中（.fx-scrolling）、手指按住时都暂停。
 * - reduced-motion：倾角减小、滚动放慢 1.8 倍，但不停摆。
 * - 整块为装饰性成员墙（role="img" + aria-label），成员名单在头像叠圈与成员页可达。
 */
export default function Marquee3D({ members, className, label = '班级成员头像墙' }: {
  members: MarqueeMember[];
  className?: string;
  label?: string;
}) {
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);

  // 离屏暂停：直接写 class，不走 state，滚动循环本身零重渲染。
  useEffect(() => {
    ensureFxScrollPause();
    const element = rootRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      element.classList.toggle('is-paused', !entry?.isIntersecting);
    }, { rootMargin: '80px 0px', threshold: 0 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const columns = buildMarqueeColumns(members);
  if (columns.length === 0) return null;

  const tilt = marqueeTilt(Boolean(reduce));
  const planeStyle = {
    '--fx3-m3d-rx': `${tilt.rotateX}deg`,
    '--fx3-m3d-rz': `${tilt.rotateZ}deg`,
    '--fx3-m3d-scale': tilt.scale,
  } as CSSProperties;

  const setTouchPaused = (paused: boolean) => {
    rootRef.current?.classList.toggle('is-touch-paused', paused);
  };

  return (
    <div
      ref={rootRef}
      className={['fx3-m3d', className].filter(Boolean).join(' ')}
      role="img"
      aria-label={label}
      onTouchStart={() => setTouchPaused(true)}
      onTouchEnd={() => setTouchPaused(false)}
      onTouchCancel={() => setTouchPaused(false)}
    >
      <div className="fx3-m3d-stage" aria-hidden="true">
        <div className="fx3-m3d-plane" style={planeStyle}>
          {columns.map((column, columnIndex) => (
            <div className="fx3-m3d-col" key={columnIndex}>
              <div
                className={`fx3-m3d-track${columnIndex % 2 === 1 ? ' fx3-m3d-track-reverse' : ''}`}
                style={{ '--fx3-m3d-duration': `${marqueeColumnDuration(columnIndex, Boolean(reduce))}s` } as CSSProperties}
              >
                {[0, 1].map(copyIndex => (
                  <div className="fx3-m3d-copy" key={copyIndex} aria-hidden={copyIndex > 0 || undefined}>
                    {column.map((member, cardIndex) => (
                      <div className="fx3-m3d-card" key={`${member.id}-${cardIndex}`}>
                        <span
                          className="fx3-m3d-avatar"
                          style={member.avatarUrl ? undefined : { background: fallbackColorFor(member.id) }}
                        >
                          {member.avatarUrl
                            ? <img src={member.avatarUrl} alt="" loading="lazy" />
                            : initialOf(member.name)}
                        </span>
                        <span className="fx3-m3d-name">{member.name}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
