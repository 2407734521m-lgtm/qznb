import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { REFRACTION_PILOT_ENABLED } from './helpers';
import './glass.css';

export type GlassButtonSize = 'sm' | 'md' | 'lg' | 'xl';
export type GlassButtonVariant = 'primary' | 'ghost' | 'mini' | 'warm' | 'clear';

/** 与 framer-motion 的 motion.button 签名冲突的 DOM handler 不透传
    （onDrag 与 onAnimation 系列由 framer 接管；本批调用方均未用到）。 */
export type GlassButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>,
  | 'children'
  | 'onAnimationStart' | 'onAnimationEnd' | 'onAnimationIteration'
  | 'onDrag' | 'onDragEnd' | 'onDragEnter' | 'onDragExit' | 'onDragLeave' | 'onDragOver' | 'onDragStart' | 'onDrop'
> & {
  /** 尺寸（原库 sizes 字面值）：sm h-8 / md h-10 / lg h-12 / xl h-16。 */
  size?: GlassButtonSize;
  /** primary/ghost/mini 复用站内 .pri/.ghost/.mini；warm 走共享 .qz-btn-warm；
      clear 走纯玻璃底 .glass-piece。 */
  variant?: GlassButtonVariant;
  icon?: ReactNode;
  iconPosition?: 'start' | 'end';
  children?: ReactNode;
  /** 真折射试点口子：只在宿主写 data-glass-refraction-pilot 属性，不接线、不开 WebGL。 */
  refractionPilot?: boolean;
  /** 原库 material/variant 别名兜底：material ?? variant 语义由 variant 承担，
      这里仅保留 material 作兼容入口（'tinted' 时不叠加玻璃底）。 */
  material?: 'clear' | 'tinted';
};

/**
 * GlassButton（原库 GlassButton.vue 的 React 版）。
 * 悬停 1.04 / 按压 0.97（原库 PRESS_SCALE 1.08 / HOVER_SCALE 1.04 为玻璃层缩放，
 * 按钮本体用 framer-motion 做轻量缩放；reduced-motion 时只淡入不缩放）。
 * 焦点环 #3291FF；禁用 opacity .4。无新依赖，不装 @thegw/liquidglass-vue。
 */
export default function GlassButton({
  size = 'md',
  variant = 'primary',
  icon,
  iconPosition = 'end',
  children,
  refractionPilot = false,
  material,
  type = 'button',
  disabled,
  className,
  ...rest
}: GlassButtonProps) {
  const reduce = useReducedMotion();
  const variantClass =
    variant === 'primary' ? 'pri'
    : variant === 'ghost' ? 'ghost'
    : variant === 'mini' ? 'mini'
    : variant === 'warm' ? 'qz-btn-warm'
    : material === 'tinted' ? '' : 'glass-piece';
  const classes = [
    'glass-btn',
    `glass-btn--${size}`,
    `glass-btn--${variant}`,
    variantClass,
    className ?? '',
  ].filter(Boolean).join(' ');
  const label = (
    <span className="glass-btn__label">
      {iconPosition === 'start' && icon}
      {children}
      {iconPosition === 'end' && icon}
    </span>
  );
  return (
    <motion.button
      type={type}
      disabled={disabled}
      className={classes}
      data-glass-refraction-pilot={refractionPilot && REFRACTION_PILOT_ENABLED ? 'true' : undefined}
      whileHover={reduce || disabled ? undefined : { scale: 1.04 }}
      whileTap={reduce || disabled ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28, mass: 0.8 }}
      {...rest}
    >
      {label}
    </motion.button>
  );
}
