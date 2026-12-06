import './fx4-electric.css';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from './useFx4InView';
import {
  LOGO_SLICES,
  logoSliceClip,
  logoSliceDelayMs,
  logoSparkDelayMs,
  logoSparks,
  logoSweepPeriodMs,
} from './fx4ElectricHelpers';

/**
 * 电流标志（302 ElectricLogo）：标题文字上一道电流光描边扫过 + 微火花。
 * 做法：8 片与标题同文案的渐变字叠在原字正上方，每片只裁出自己那一段
 * 字形（clip-path 静态分片），逐片接力点亮（只动 opacity），合起来是
 * 电流自左向右扫过整行字；入场即播第一遍，之后按周期低频循环。
 * 宿主须为标题元素本身（挂 .fx4-electric-logo-host，position:relative），
 * 本组件 absolute inset:0 与字形严丝合缝、字体直接继承标题，不测不猜。
 * 离屏 / 切后台 / 滚动中暂停；减弱动效时拉长周期与接力步距。
 */
export default function ElectricLogo({ text, className }: { text: string; className?: string }) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLSpanElement>();

  if (!text) return null;

  const slices = Array.from({ length: LOGO_SLICES }, (_, index) => index);
  const style = { '--fx4-logo-period': `${logoSweepPeriodMs(reduce)}ms` } as CSSProperties;

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={['fx4-electric-logo', inView && 'is-live', className].filter(Boolean).join(' ')}
      style={style}
    >
      {slices.map(index => (
        <span
          key={index}
          className="fx4-electric-logo-slice"
          style={{
            clipPath: logoSliceClip(index),
            // 首遍等逐字入场（SplitText 约 0.5s）播完再扫；animation-delay 只影响首遍，循环节奏不变
            animationDelay: `${(reduce ? 250 : 450) + logoSliceDelayMs(index, reduce)}ms`,
          }}
        >
          {text}
        </span>
      ))}
      {logoSparks().map((spark, index) => (
        <span
          key={index}
          className="fx4-electric-logo-spark"
          style={{
            left: `${spark.leftPct}%`,
            top: `${spark.topPct}%`,
            animationDelay: `${logoSparkDelayMs(index, reduce)}ms`,
          }}
        />
      ))}
    </span>
  );
}
