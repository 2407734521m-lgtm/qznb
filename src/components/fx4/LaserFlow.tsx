import './fx4-flow.css';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { laserBeams, laserIntroMs } from './fx4FlowHelpers';
import { useFx4InView } from './useFx4InView';

/**
 * LaserFlow 激光流（fx4 批次4 · 208）：探索页 hero 背景四道斜向激光束
 * 横穿流动 + 渐变软边辉光，只动 transform / opacity；冷蓝三道、莓红
 * #B44355 一道克制点缀，垫在清透冷色浅底上。一屏一处（仅 hero 顶部带）。
 * 离屏 / 切后台经 useFx4InView 暂停（animation-play-state），滚动中经
 * fx scrollPause 一并停（useFx4InView 内部已装）；reduced-motion 时
 * 流速放慢、行程收短、束更淡，仍流动不静止。
 * 与 fx Beams 的区别：Beams 是登录页静态 SVG 顶部束，本效果是横穿流光带，
 * 故新写；暂停底座复用 useFx4InView，不重复造。
 * 宿主需 position:relative（探索页 .fx4-laser-hero），标题层 z-index 抬起。
 */
export default function LaserFlow() {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '60px' });
  const beams = laserBeams(reduce);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={[
        'fx4-laserflow',
        inView && 'is-in',
        !inView && 'is-paused',
        reduce && 'is-reduced',
      ].filter(Boolean).join(' ')}
      style={{ '--fx4-laser-intro-ms': `${laserIntroMs(reduce)}ms` } as CSSProperties}
    >
      {beams.map((beam, i) => (
        <span
          key={i}
          className="fx4-laser-beam"
          style={{
            top: `${beam.topPct}%`,
            height: beam.widthPx,
            '--fx4-beam-color': beam.color,
            '--fx4-beam-rotate': `${beam.rotateDeg}deg`,
            '--fx4-beam-duration': `${beam.durationS}s`,
            '--fx4-beam-delay': `${beam.delayS}s`,
            '--fx4-beam-opacity': beam.opacity,
          } as CSSProperties}
        />
      ))}
    </div>
  );
}
