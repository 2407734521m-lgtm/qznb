import './fx4-fluid.css';
import type { CSSProperties } from 'react';
import { fluidBlobPx, fluidIdleDrift, fluidTransitionMs } from './fx4StageHelpers';

/**
 * FluidGlassLayer 流体玻璃高光层（fx4 批次5 · 241）：Dock 材质装饰层。
 * 一团柔光高光随指针/触摸位置在 Dock 表面流动（位置由 FloatingDock
 * 写入 CSS 变量 --fx4-fx/--fx4-fy/--fx4-fopacity/--fx4-fscale），
 * 高光团经 SVG 湍流位移滤镜做轻微折射扭曲，边缘带一圈玻璃高光线；
 * 无指针时高光团以 CSS 动画缓慢漂移（滚动中暂停，见 fx/scrollPause）。
 * 硬规矩：本层 pointer-events:none、位于 Dock 文字层之下，
 * 只加高光/折射装饰，绝不改变 Dock 底色与文字颜色，不改 Dock
 * 结构、导航与命中区（命中区仍是四个原按钮）。
 * 减弱动效只收小高光团、放慢跟随与漂移，不静止。
 */
export default function FluidGlassLayer({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const drift = fluidIdleDrift(reducedMotion);
  const layerStyle = {
    '--fx4-fblob': `${fluidBlobPx(reducedMotion)}px`,
    '--fx4-ftrans': `${fluidTransitionMs(reducedMotion)}ms`,
    '--fx4-fidle': `${drift.durationMs}ms`,
    '--fx4-famp': `${drift.amplitudePx}px`,
  } as CSSProperties;
  return (
    <span className="fx4-fluid-glass" style={layerStyle} aria-hidden="true">
      {/* 折射滤镜定义：只作用于高光团本身，不扭曲 Dock 底色与文字。 */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <filter id="fx4-fluid-refract" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="2" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="9" />
          </filter>
        </defs>
      </svg>
      <span className="fx4-fluid-blob">
        <span className="fx4-fluid-blob-inner" />
      </span>
      <span className="fx4-fluid-sheen" />
      <span className="fx4-fluid-edge" />
    </span>
  );
}
