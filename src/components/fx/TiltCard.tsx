import './TiltCard.css';
import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  type MotionStyle,
  type MotionValue,
} from 'framer-motion';

/**
 * Aceternity UI 3D 倾斜卡：只借效果思路（透视 + 跟随指针的轻微倾斜 + 弱光晕），
 * 上游代码一行没抄，全部用站内已有的 framer-motion + 自研 CSS 自写；无 Tailwind、
 * 无 Aceternity 依赖。许可说明见 THIRD_PARTY_NOTICES.md。
 *
 * 与原版不同的改造（本站冷白纸面 + 手机优先）：
 * - 倾斜幅度小：鼠标悬停 ±4°、触屏按压拖动 ±6°（原版幅度大、深色大光晕，不适合本站）；
 * - 光晕是白色弱光晕（径向渐变最高 0.16 透明度），不改卡片底色；
 * - 桌面：细指针悬停跟随；触屏：按压/拖动倾斜、松手回弹（弹簧），
 *   宿主需 touch-action: pan-y，纵向滚动时浏览器接管并触发 pointercancel 回弹，
 *   不挡点击、不挡滚动（只改 transform / background，
 *   且 MotionValue 更新不触发 React 重渲染）。陀螺仪默认关（不申请权限）。
 * - 减弱动效：`prefers-reduced-motion` 时倾斜与光晕全关（`enabled` 为 false，
 *   调用方不渲染光晕层；CSS 里另有兜底规则）。
 *
 * 使用范围：成员主页 hero 卡（`src/pages/Member.tsx` 的 mp-hero）；
 * 其余卡片、Dock、点击/跳转行为一律不动。
 */

/** 鼠标悬停单轴最大倾斜角（度），刻意取小值。 */
export const TILT_MAX_DEG = 4;
/** 触屏按压拖动单轴最大倾斜角（度），≤6 避免文字抖动。 */
export const TILT_TOUCH_MAX_DEG = 6;
/** 透视距离（px），framer-motion 的 transformPerspective。 */
export const TILT_PERSPECTIVE = 900;

export interface TiltCardBinding {
  /** 本设备是否启用倾斜（未要求减弱动效）。 */
  enabled: boolean;
  /** 挂到卡片 motion 元素上的 style（含 rotateX / rotateY / transformPerspective）。 */
  tiltStyle: MotionStyle;
  /** 弱光晕背景（MotionValue，挂到 motion.span 的 background 上）。 */
  glare: MotionValue<string>;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
}

export function useTiltCard(): TiltCardBinding {
  const reduce = useReducedMotion();
  const enabled = !reduce;
  const pressedRef = useRef(false);

  const rotateX = useMotionValue(0);
  const rotateY = useMotionValue(0);
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(50);
  const tiltX = useSpring(rotateX, { stiffness: 240, damping: 22, mass: 0.55 });
  const tiltY = useSpring(rotateY, { stiffness: 240, damping: 22, mass: 0.55 });
  const glare = useMotionTemplate`radial-gradient(260px circle at ${glareX}% ${glareY}%, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0) 70%)`;

  const applyTilt = (e: ReactPointerEvent<HTMLElement>, maxDeg: number) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    rotateY.set(px * 2 * maxDeg);
    rotateX.set(-py * 2 * maxDeg);
    glareX.set((px + 0.5) * 100);
    glareY.set((py + 0.5) * 100);
  };

  const reset = () => {
    pressedRef.current = false;
    rotateX.set(0);
    rotateY.set(0);
    glareX.set(50);
    glareY.set(50);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!enabled) return;
    if (e.pointerType === 'mouse') {
      applyTilt(e, TILT_MAX_DEG);
    } else if (pressedRef.current) {
      applyTilt(e, TILT_TOUCH_MAX_DEG);
    }
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || e.pointerType === 'mouse') return;
    pressedRef.current = true;
    applyTilt(e, TILT_TOUCH_MAX_DEG);
  };

  return {
    enabled,
    tiltStyle: { rotateX: tiltX, rotateY: tiltY, transformPerspective: TILT_PERSPECTIVE },
    glare,
    onPointerMove,
    onPointerDown,
    onPointerUp: reset,
    onPointerCancel: reset,
    onPointerLeave: reset,
  };
}
