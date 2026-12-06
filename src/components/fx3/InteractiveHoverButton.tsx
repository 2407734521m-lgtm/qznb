import './fx3-finale.css';
import { useReducedMotion } from 'framer-motion';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import { interactiveButtonMotion } from './fx3FinaleHelpers';

/**
 * InteractiveHoverButton 互动按钮（第三轮 173）：实现思路来自 Magic UI 的
 * InteractiveHoverButton（MIT），用站内自研 CSS 重写——白底药丸 + 莓红圆点，
 * hover / 聚焦 / 按压时圆点展开盖满、文字左移变白、箭头滑入；无 Tailwind、无新依赖。
 * Copyright (c) Magic UI. 许可全文见 THIRD_PARTY_NOTICES.md。
 *
 * - 只动 transform / opacity：文字变色用双层标签交叉淡化，不动颜色属性。
 * - 触屏没有 hover：按压（:active）触发同一套展开 + 整颗轻微缩放作反馈。
 * - reduced-motion：位移与缩放幅度减弱、时长缩短，但展开与滑入照常。
 * - 按钮语义与 onClick 与原生 button 完全一致，调用方导航逻辑零改动。
 */
export interface InteractiveHoverButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children?: ReactNode;
}

export default function InteractiveHoverButton({
  className,
  style,
  children,
  disabled,
  type = 'button',
  ...props
}: InteractiveHoverButtonProps) {
  const reduce = useReducedMotion();
  const motion = interactiveButtonMotion(Boolean(reduce));
  const vars = {
    '--fx3-ihb-duration': `${motion.durationMs}ms`,
    '--fx3-ihb-label-shift': `${-motion.labelShiftPx}px`,
    '--fx3-ihb-arrow-shift': `${motion.arrowShiftPx}px`,
    '--fx3-ihb-active-scale': motion.activeScale,
    '--fx3-ihb-fill-scale': motion.fillScale,
  } as CSSProperties;

  return (
    <button
      type={type}
      className={['fx3-ihb', className].filter(Boolean).join(' ')}
      style={{ ...vars, ...style }}
      disabled={disabled}
      {...props}
    >
      <span className="fx3-ihb-dot" aria-hidden="true" />
      <span className="fx3-ihb-labels">
        <span className="fx3-ihb-label">{children}</span>
        <span className="fx3-ihb-label fx3-ihb-label-light" aria-hidden="true">{children}</span>
      </span>
      <span className="fx3-ihb-arrow" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h15" />
          <path d="m13 6 6 6-6 6" />
        </svg>
      </span>
    </button>
  );
}
