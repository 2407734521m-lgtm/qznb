import './fx6-loaders.css';
import type { CSSProperties } from 'react';

/**
 * FreeFxLoaders 免费动效站加载动画（第 1 批：加载动画）。
 * 纯 CSS/SVG 自研实现，自动循环，点一下重播不在组件内做（由调用方
 * key 切换触发重挂载）；颜色跟随 currentColor，只动 transform/opacity
 *（ecg 的 stroke-dashoffset 除外，那是 SVG 描边位移，不触发布局）。
 *
 * 与站内已有加载器的分工（逐项审计结论）：
 * - pulse 脉冲扩散：无等价（PulsatingButton 是按钮，不是加载器）。
 * - orbit 小球轨道：无等价（OrbitingCircles 是头像装饰环绕，不是加载器）。
 * - wave-dots 波浪点阵：与 LatticeLoader 的 5×7 二维中心波纹不同，
 *   这是一排点依次上下起伏的一维波浪。
 * - square-flip 方块翻转：无等价。
 * - progress 进度流光：不确定进度（无真实百分比时流动高光）；
 *   SmoothProgress / AnimatedCircularProgress 都是确定性真实进度，
 *   绝不互相替代——真实进度仍用那两个组件。
 * - ecg 心电图线：无等价。
 * - clock 时钟扫秒：无等价。
 * 跳过：bars 音柱跳动——与 FxLoader bars（四条竖条起伏）视觉等价。
 *
 * prefers-reduced-motion：CSS 媒体查询减弱幅度与速度、不停动画；
 * 组件同时在 matchMedia 命中时加 .fx6-loader--reduced 类（可单测）。
 */
export type FreeFxLoaderVariant =
  | 'pulse'
  | 'orbit'
  | 'wave-dots'
  | 'square-flip'
  | 'progress'
  | 'ecg'
  | 'clock';

export type FreeFxLoaderSize = 'sm' | 'md' | 'lg' | number;

/** 尺寸档位换算（与 FxLoader 保持同一档位刻度：sm 16 / md 22 / lg 30）。 */
export function freeFxLoaderSizePx(size: FreeFxLoaderSize = 'md'): number {
  if (typeof size === 'number') return Number.isFinite(size) ? Math.max(10, size) : 22;
  return size === 'sm' ? 16 : size === 'lg' ? 30 : 22;
}

/** 是否开了减少动态效果；无 window / 无 matchMedia 时返回 false。 */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const WAVE_DOT_COUNT = 7;
const ORBIT_DOT_COUNT = 3;
const PULSE_RING_COUNT = 3;

/** 心电图折线：平线—小波—大尖峰—回落—平线。 */
export const ECG_PATH = 'M0 15 H28 L33 15 L38 6 L44 25 L50 11 L54 15 H120';

export default function FreeFxLoader({ variant, size = 'md', label = '加载中', decorative = false, className, style }: {
  variant: FreeFxLoaderVariant;
  /** 尺寸档位或像素数，默认 md（22px）；progress 变体用它定轨道粗细 */
  size?: FreeFxLoaderSize;
  /** 无障碍读屏文案；decorative 时忽略 */
  label?: string;
  /** 旁边已有可见文字时传 true，只做装饰不重复播报 */
  decorative?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const px = freeFxLoaderSizePx(size);
  const reduced = prefersReducedMotion();
  const vars = { '--fx6-loader-size': `${px}px` } as CSSProperties;
  const a11y = decorative
    ? { 'aria-hidden': true as const }
    : { role: 'status' as const, 'aria-label': label };
  const cls = [
    'fx6-loader',
    `fx6-loader--${variant}`,
    reduced ? 'fx6-loader--reduced' : '',
    className,
  ].filter(Boolean).join(' ');
  return (
    <span className={cls} style={{ ...vars, ...style }} {...a11y}>
      {variant === 'pulse' && (<>
        <span className="fx6-pulse-dot" aria-hidden="true" />
        {Array.from({ length: PULSE_RING_COUNT }, (_, i) => (
          <span key={i} className="fx6-pulse-ring" aria-hidden="true" />
        ))}
      </>)}
      {variant === 'orbit' && (
        <span className="fx6-orbit-spin" aria-hidden="true">
          {Array.from({ length: ORBIT_DOT_COUNT }, (_, i) => (
            <span key={i} className="fx6-orbit-arm">
              <span className="fx6-orbit-dot" />
            </span>
          ))}
        </span>
      )}
      {variant === 'wave-dots' && (<>
        {Array.from({ length: WAVE_DOT_COUNT }, (_, i) => (
          <span key={i} className="fx6-wave-dot" aria-hidden="true" />
        ))}
      </>)}
      {variant === 'square-flip' && (
        <span className="fx6-square" aria-hidden="true" />
      )}
      {variant === 'progress' && (
        <span className="fx6-progress-fill" aria-hidden="true" />
      )}
      {variant === 'ecg' && (
        <svg className="fx6-ecg-svg" viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true">
          <path d={ECG_PATH} pathLength={100} />
        </svg>
      )}
      {variant === 'clock' && (<>
        <span className="fx6-clock-face" aria-hidden="true" />
        <span className="fx6-clock-hand fx6-clock-hand--minute" aria-hidden="true" />
        <span className="fx6-clock-hand fx6-clock-hand--hour" aria-hidden="true" />
      </>)}
    </span>
  );
}
