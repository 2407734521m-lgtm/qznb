import './fx3-controls.css';
import { useState } from 'react';
import type { CSSProperties, MouseEventHandler, ReactNode } from 'react';
import { hoverBorderGlowIntensity } from './fx3ControlsHelpers';

/**
 * HoverBorderGradient 渐变边框按钮（第三轮 172）：conic 渐变层旋转流动出边框光晕。
 * 触屏没有 hover：静息强度 0.35 常驻微光，按压（pointerdown）升到 1 并带 scale 回弹，
 * 与桌面 hover/键盘聚焦（0.75）等价反馈；强度由 hoverBorderGlowIntensity 纯函数算。
 * 旋转只动 transform、强度只动 opacity，单个小元素常驻动画成本低。
 * 纯呈现：onClick / disabled 原样透传，调用方业务逻辑不变。
 */
export default function HoverBorderGradient({
  children,
  onClick,
  disabled = false,
  type = 'button',
  className,
  style,
  ariaLabel,
}: {
  children?: ReactNode;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
  style?: CSSProperties;
  ariaLabel?: string;
}) {
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [focused, setFocused] = useState(false);
  const glow = hoverBorderGlowIntensity({ hovered, pressed, focused });
  return (
    <button
      type={type}
      className={['fx3-hbg', className].filter(Boolean).join(' ')}
      style={{ ...style, ['--fx3-hbg-glow' as string]: glow }}
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => { setHovered(false); setPressed(false); }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); setPressed(false); }}
    >
      <span className="fx3-hbg-spin" aria-hidden="true" />
      <span className="fx3-hbg-face">{children}</span>
    </button>
  );
}
