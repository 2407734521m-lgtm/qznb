import './fx3-base.css';
import type { CSSProperties } from 'react';
import { loaderSizePx } from './fx3Helpers';
import type { FxLoaderSize } from './fx3Helpers';

/**
 * FxLoader 加载合集（第三轮 161）：纯 CSS 三种加载动画统一组件。
 * - dots 点阵：三点依次放大呼吸（列表尾部、按钮内小加载）
 * - ring 环：整环旋转（按钮忙碌、局部等待）
 * - bars 条：四条竖条依次起伏（整块区域加载）
 * 免费动效站第 1 批新增：
 * - ring-dual 双环：内外两环反向旋转（与单环 ring 视觉不同，报名按钮忙碌态用）
 * - dots-bounce 三点弹跳：三点上下位移跳动（与 dots 的缩放呼吸不同，加载更多按钮用）
 * 颜色跟随 currentColor，放在主按钮上自动变白、放在页面上跟随文字色。
 * 只动 transform/opacity；prefers-reduced-motion 只减弱幅度与速度，不停动画。
 */
export type FxLoaderVariant = 'dots' | 'ring' | 'bars' | 'ring-dual' | 'dots-bounce';

export default function FxLoader({ variant = 'dots', size = 'md', label = '加载中', decorative = false, className, style }: {
  variant?: FxLoaderVariant;
  /** 尺寸档位或像素数，默认 md（22px） */
  size?: FxLoaderSize;
  /** 无障碍读屏文案；decorative 时忽略 */
  label?: string;
  /** 旁边已有可见文字时传 true，只做装饰不重复播报 */
  decorative?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const px = loaderSizePx(size);
  const vars = { '--fx3-loader-size': `${px}px` } as CSSProperties;
  const a11y = decorative
    ? { 'aria-hidden': true as const }
    : { role: 'status' as const, 'aria-label': label };
  return (
    <span
      className={['fx3-loader', `fx3-loader--${variant}`, className].filter(Boolean).join(' ')}
      style={{ ...vars, ...style }}
      {...a11y}
    >
      {variant === 'ring' && <span className="fx3-loader-ring" aria-hidden="true" />}
      {variant === 'ring-dual' && (
        <span className="fx3-loader-ring-dual" aria-hidden="true">
          <span className="fx3-loader-ring-dual-outer" />
          <span className="fx3-loader-ring-dual-inner" />
        </span>
      )}
      {variant === 'dots' && (<>
        <span className="fx3-loader-dot" aria-hidden="true" />
        <span className="fx3-loader-dot" aria-hidden="true" />
        <span className="fx3-loader-dot" aria-hidden="true" />
      </>)}
      {variant === 'dots-bounce' && (<>
        <span className="fx3-loader-dot-bounce" aria-hidden="true" />
        <span className="fx3-loader-dot-bounce" aria-hidden="true" />
        <span className="fx3-loader-dot-bounce" aria-hidden="true" />
      </>)}
      {variant === 'bars' && (<>
        <span className="fx3-loader-bar" aria-hidden="true" />
        <span className="fx3-loader-bar" aria-hidden="true" />
        <span className="fx3-loader-bar" aria-hidden="true" />
        <span className="fx3-loader-bar" aria-hidden="true" />
      </>)}
    </span>
  );
}
