import './fx5-glass-panel.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from '../fx4/useFx4InView';
import { ensureFxScrollPause } from '../fx/scrollPause';
import {
  panelEdgeBreathMs,
  panelEchoDelayMs,
  panelSheenAngleDeg,
  panelSweepMs,
  panelTintXPct,
} from './fx5GlassHelpers';

/**
 * GlassPanelPro 玻璃面板 Pro（fx5 392）：设置页 Disclosure 面板的材质升级层。
 * 包裹既有 .qz-settings-panel 内容，只换材质：清透玻璃底（渐变模拟，不加 backdrop-filter）
 * + 边缘高光呼吸 + 展开时高光扫过 + 面板间光泽呼应（序号驱动扫光延迟/角度/色泽位置）。
 * 展开/收起逻辑与面板内容零改动：132 Disclosure 的高度插值在外层照常驱动，
 * 本层只动 transform/opacity，与高度动画共存；内容层 z-index 高于扫光，
 * 深字浅底对比保持（玻璃底每档 alpha ≥ 0.62，见 fx5GlassHelpers.panelGlassStops）。
 * 离屏/切后台暂停边缘呼吸，滑回恢复；减弱动效只放慢扫光与呼吸、减弱光带亮度，不静止。
 */
export default function GlassPanelPro({
  open,
  index = 0,
  children,
}: {
  /** 面板展开态（与 Disclosure 的 open 同源，驱动扫光重播） */
  open: boolean;
  /** 面板序号（光泽呼应相位：延迟/角度/色泽位置随序号微调） */
  index?: number;
  children?: ReactNode;
}) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '80px' });
  const [sweepKey, setSweepKey] = useState(0);
  const wasOpenRef = useRef(open);

  useEffect(() => {
    ensureFxScrollPause();
  }, []);

  // 展开时高光扫过：false→true 时重播扫光（首次挂载即展开时由 CSS 动画首播，
  // 不重复触发，避免同一帧播两遍）。
  useEffect(() => {
    if (open && !wasOpenRef.current) setSweepKey(key => key + 1);
    wasOpenRef.current = open;
  }, [open]);

  const panelStyle = {
    '--fx5-gp-sweep-ms': `${panelSweepMs(reduce)}ms`,
    '--fx5-gp-delay': `${panelEchoDelayMs(index, reduce)}ms`,
    '--fx5-gp-angle': `${panelSheenAngleDeg(index)}deg`,
    '--fx5-gp-tint-x': `${panelTintXPct(index)}%`,
    '--fx5-gp-breath-ms': `${panelEdgeBreathMs(reduce)}ms`,
  } as CSSProperties;
  const className = [
    'fx5-glass-panel-pro',
    open ? 'is-open' : '',
    inView ? '' : 'is-paused',
    reduce ? 'is-reduced' : '',
  ].filter(Boolean).join(' ');

  return (
    <div ref={ref} className={className} style={panelStyle}>
      <span className="fx5-gp-base" aria-hidden="true" />
      <span key={sweepKey} className="fx5-gp-sweep" aria-hidden="true" />
      <span className="fx5-gp-edge" aria-hidden="true" />
      <div className="fx5-gp-content">{children}</div>
    </div>
  );
}
