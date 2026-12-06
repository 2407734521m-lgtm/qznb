import './fx5-tilt.css';
import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from 'framer-motion';
import {
  TILT_PRO_PERSPECTIVE,
  glareOpacity,
  sheenOffsetPct,
  tiltFromPointer,
  tiltMaxDeg,
  tiltSpring,
  tiltYielded,
} from './fx5ProHelpers';

/**
 * Card3DTiltPro 3D 倾斜卡 Pro（fx5 403）：首页精选动态卡（151 CardStack 最前卡）。
 * 指针 / 触摸位置映射 rotateX / rotateY（封顶 ±10°），镜面高光（径向光斑 + 斜向光带）
 * 随倾斜平移，松手弹簧回正。只加倾斜层：卡堆横滑切换与数据逻辑零改动——
 * 横向位移超过 TILT_YIELD_THRESHOLD_PX（指针位移或卡堆 dragX 任一）时倾斜冻结回正，
 * 把手势让给横滑切换，直到本次手势结束。
 * 与 fx TiltCard 的区别：旧钩子倾角 4°/6°、减弱动效整体关闭、无横滑让位，
 * 继续服务成员主页 hero；本钩子封顶 ±10°、减弱动效降 ±4° 仍倾斜、带让位与镜面光带。
 * 动画只动 transform / opacity（MotionValue 驱动，不触发 React 重渲染）；
 * 无 backdrop-blur。离屏 / 卡片飞出时由调用方经 enabled / frozen 冻结回正。
 */

export interface Card3DTiltProBinding {
  /** 弹簧平滑后的 rotateX（挂到卡片 motion 元素 style） */
  rotateX: MotionValue<number>;
  /** 弹簧平滑后的 rotateY（挂到卡片 motion 元素 style） */
  rotateY: MotionValue<number>;
  /** 透视距离（transformPerspective） */
  perspective: number;
  /** 镜面光带 transform（MotionTemplate，挂到光带元素） */
  sheenTransform: MotionValue<string>;
  /** 径向光斑 transform（MotionTemplate，挂到光斑元素） */
  glareTransform: MotionValue<string>;
  /** 镜面不透明度（随倾角增减，回正落 0） */
  sheenOpacity: MotionValue<number>;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
}

interface PointerTrack {
  id: number;
  startX: number;
  pressed: boolean;
  yielded: boolean;
}

export function useCard3DTiltPro(options?: {
  /** 卡堆横滑位移（151 dragX）；绝对值超阈值时倾斜让位 */
  dragX?: MotionValue<number>;
  /** 冻结（如卡片正在飞出）：倾斜回正且不响应指针 */
  frozen?: boolean;
  /** 启用开关（如离屏暂停）：false 时回正且不响应指针，默认 true */
  enabled?: boolean;
}): Card3DTiltProBinding {
  const reduce = Boolean(useReducedMotion());
  const maxDeg = tiltMaxDeg(reduce);
  const frozen = options?.frozen ?? false;
  const enabled = options?.enabled ?? true;
  const dragX = options?.dragX;

  const targetX = useMotionValue(0);
  const targetY = useMotionValue(0);
  const spring = tiltSpring(reduce);
  const rotateX = useSpring(targetX, spring);
  const rotateY = useSpring(targetY, spring);
  const glareXPx = useMotionValue(0);
  const glareYPx = useMotionValue(0);

  const sheenPct = useTransform(rotateY, value => sheenOffsetPct(value, maxDeg));
  const sheenTransform = useMotionTemplate`translateX(${sheenPct}%) rotate(14deg)`;
  const glareTransform = useMotionTemplate`translate(-50%, -50%) translate(${glareXPx}px, ${glareYPx}px)`;
  const sheenOpacity = useTransform(() => glareOpacity(rotateX.get(), rotateY.get(), maxDeg));

  const trackRef = useRef<PointerTrack | null>(null);
  const stateRef = useRef({ frozen, enabled, maxDeg });
  stateRef.current = { frozen, enabled, maxDeg };

  const resetTargets = () => {
    targetX.set(0);
    targetY.set(0);
    glareXPx.set(0);
    glareYPx.set(0);
  };

  const yieldTilt = () => {
    if (trackRef.current) trackRef.current.yielded = true;
    resetTargets();
  };

  // 横滑让位（卡堆 dragX 通道）：位移超阈值即冻结回正，本次手势内不再倾斜。
  useEffect(() => {
    if (!dragX) return undefined;
    const unsubscribe = dragX.on('change', value => {
      if (tiltYielded(value)) yieldTilt();
    });
    return unsubscribe;
    // yieldTilt 只写 MotionValue 与 ref，身份变化不需重订。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragX]);

  // 冻结 / 离屏：立即回正并清手势跟踪。
  useEffect(() => {
    if (frozen || !enabled) {
      trackRef.current = null;
      resetTargets();
    }
    // resetTargets 只写 MotionValue，身份变化不需重跑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frozen, enabled]);

  const applyFromEvent = (e: ReactPointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px01 = (e.clientX - rect.left) / rect.width;
    const py01 = (e.clientY - rect.top) / rect.height;
    const angles = tiltFromPointer(px01, py01, stateRef.current.maxDeg);
    targetX.set(angles.rotateX);
    targetY.set(angles.rotateY);
    glareXPx.set((px01 - 0.5) * rect.width);
    glareYPx.set((py01 - 0.5) * rect.height);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!stateRef.current.enabled || stateRef.current.frozen) return;
    trackRef.current = { id: e.pointerId, startX: e.clientX, pressed: true, yielded: false };
    applyFromEvent(e);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!stateRef.current.enabled || stateRef.current.frozen) return;
    const track = trackRef.current;
    if (e.pointerType === 'mouse') {
      // 鼠标：未按下时悬停跟随；按下拖动时横向超阈值让位给横滑。
      if (track?.pressed) {
        if (track.yielded) return;
        if (tiltYielded(e.clientX - track.startX)) {
          yieldTilt();
          return;
        }
      }
      applyFromEvent(e);
      return;
    }
    // 触屏 / 笔：仅按压中倾斜；横向超阈值让位，纵向滚动由浏览器接管（pointercancel 回正）。
    if (!track?.pressed || track.id !== e.pointerId || track.yielded) return;
    if (tiltYielded(e.clientX - track.startX)) {
      yieldTilt();
      return;
    }
    applyFromEvent(e);
  };

  const endGesture = () => {
    trackRef.current = null;
    resetTargets();
  };

  return {
    rotateX,
    rotateY,
    perspective: TILT_PRO_PERSPECTIVE,
    sheenTransform,
    glareTransform,
    sheenOpacity,
    onPointerDown,
    onPointerMove,
    onPointerUp: endGesture,
    onPointerCancel: endGesture,
    onPointerLeave: endGesture,
  };
}

/**
 * 镜面高光层：径向光斑跟随指针 + 斜向光带随 rotateY 平移，
 * 只动 transform / opacity，pointer-events: none 不挡点击与横滑。
 */
export function CardTiltProSheen({ tilt }: { tilt: Card3DTiltProBinding }) {
  return (
    <span className="fx5-tilt-sheen" aria-hidden="true">
      <motion.span
        className="fx5-tilt-glare"
        style={{ transform: tilt.glareTransform, opacity: tilt.sheenOpacity }}
      />
      <motion.span
        className="fx5-tilt-band"
        style={{ transform: tilt.sheenTransform, opacity: tilt.sheenOpacity }}
      />
    </span>
  );
}
