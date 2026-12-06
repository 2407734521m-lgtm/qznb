import './fx2.css';
import { useEffect, useRef } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';

/**
 * 磁吸按钮（Magnet）：改编自 Motion Primitives Magnetic（MIT，见
 * THIRD_PARTY_NOTICES.md），自研实现，无新依赖。
 *
 * - 只做视觉包裹，不改子按钮本体与 onClick/语义/点按区。
 * - 桌面细指针：在外扩 range 范围内移动时，内层向指针偏移 strength 比例、
 *   钳制 ±maxOffset px，rAF 节流直写 transform，零重渲染；离开回弹。
 * - 触屏：pointerdown 轻压 scale，松手 overshoot 回弹（等价按压反馈）。
 * - IO 门控：离屏不响应指针；闲置零成本。
 * - prefers-reduced-motion：无磁吸跟随，保留更轻的按压反馈（弱动态）。
 */

export const MAGNET_MAX_OFFSET_PX = 6;
export const MAGNET_STRENGTH = 0.25;
export const MAGNET_RANGE_PX = 40;

/** 单轴钳制到 ±max；非法输入回退 0。 */
export function clampMagnet(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max < 0) return 0;
  return Math.min(max, Math.max(-max, value));
}

/** 指针相对中心偏移 → 磁吸位移（按 strength 缩放后钳制）。 */
export function magnetOffset(dx: number, dy: number, max: number = MAGNET_MAX_OFFSET_PX, strength: number = MAGNET_STRENGTH): { x: number; y: number } {
  const s = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : MAGNET_STRENGTH;
  return { x: clampMagnet(dx * s, max), y: clampMagnet(dy * s, max) };
}

export interface MagnetProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  maxOffset?: number;
  strength?: number;
  range?: number;
}

export default function Magnet({
  children,
  className,
  style,
  maxOffset = MAGNET_MAX_OFFSET_PX,
  strength = MAGNET_STRENGTH,
  range = MAGNET_RANGE_PX,
}: MagnetProps) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const visibleRef = useRef(false);
  const rafRef = useRef(0);
  const pendingRef = useRef<{ x: number; y: number; scale: number } | null>(null);
  const pressedRef = useRef(false);

  const paint = () => {
    rafRef.current = 0;
    const inner = innerRef.current;
    const pending = pendingRef.current;
    if (!inner || !pending) return;
    inner.style.transform = `translate(${pending.x.toFixed(2)}px, ${pending.y.toFixed(2)}px) scale(${pending.scale})`;
  };

  const schedule = (x: number, y: number, scale: number) => {
    pendingRef.current = { x, y, scale };
    if (!rafRef.current) rafRef.current = window.requestAnimationFrame(paint);
  };

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || typeof IntersectionObserver === 'undefined') {
      visibleRef.current = true;
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      visibleRef.current = !!entry?.isIntersecting;
      if (!visibleRef.current) schedule(0, 0, 1);
    }, { threshold: 0.05 });
    observer.observe(wrap);
    return () => observer.disconnect();
    // schedule 只写 ref/ DOM，依赖为空即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
  }, []);

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const handlePointerMove = (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
    if (!visibleRef.current || reducedMotion()) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const withinX = e.clientX >= rect.left - range && e.clientX <= rect.right + range;
    const withinY = e.clientY >= rect.top - range && e.clientY <= rect.bottom + range;
    wrap.classList.add('fx2-magnet-live');
    if (!withinX || !withinY) {
      schedule(0, 0, pressedRef.current ? 0.96 : 1);
      return;
    }
    const off = magnetOffset(e.clientX - cx, e.clientY - cy, maxOffset, strength);
    schedule(off.x, off.y, pressedRef.current ? 0.96 : 1);
  };

  const handlePointerDown = () => {
    pressedRef.current = true;
    const scale = reducedMotion() ? 0.98 : 0.96;
    const pending = pendingRef.current;
    schedule(pending?.x ?? 0, pending?.y ?? 0, scale);
  };

  const release = () => {
    pressedRef.current = false;
    wrapRef.current?.classList.remove('fx2-magnet-live');
    schedule(0, 0, 1);
  };

  return (
    <span
      ref={wrapRef}
      className={'fx2-magnet' + (className ? ' ' + className : '')}
      style={style}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
    >
      <span ref={innerRef} className="fx2-magnet-inner">{children}</span>
    </span>
  );
}
