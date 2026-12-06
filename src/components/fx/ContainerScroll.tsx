import './fx2.css';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

/**
 * 展开滚动（ContainerScroll）：思路借鉴 Aceternity UI Container Scroll
 * Animation（免费层口径，见 THIRD_PARTY_NOTICES.md），自研实现，无新依赖。
 *
 * - 外层 wrapper 包住内容：perspective 放在 wrapper 父级，滚动驱动
 *   rotateX(12deg→0) scale(.94→1)，transform-origin: top center；
 *   rAF 节流直写 wrapper style，零重渲染，只动 transform。
 * - 分层约定（批次 2）：倾斜仍只作用内层 .mp-hero-inner，本组件只写
 *   外层 wrapper 的 transform，互不冲突；轨道层留在 wrapper 外。
 * - 飞入期保护：enabled=false 时 progress 强制 1（恒等变换），避免
 *   FLIP 测量被外层 scale 扭曲；enabled 后启用滚动映射。
 * - prefers-reduced-motion：幅度减弱（rotateX 4deg→0、scale .98→1）
 *   仍随滚动展开（弱动态）。展开不改布局尺寸、不遮挡点按。
 */

export const CONTAINER_SCROLL_SPAN_PX = 240;

/** 滚动展开进度：clamp(scrollY / span) 到 0..1；非法输入回退 0。 */
export function containerScrollProgress(scrollY: number, span: number = CONTAINER_SCROLL_SPAN_PX): number {
  if (!Number.isFinite(scrollY) || !Number.isFinite(span) || span <= 0) return 0;
  return Math.min(1, Math.max(0, scrollY / span));
}

/** 进度 → wrapper transform：progress=1 时恒等（rotateX(0deg) scale(1)）。 */
export function containerScrollTransform(progress: number, reduced: boolean): string {
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 1;
  const maxRotate = reduced ? 4 : 12;
  const minScale = reduced ? 0.98 : 0.94;
  const rotate = (1 - p) * maxRotate;
  const scale = minScale + p * (1 - minScale);
  const fmt = (v: number) => String(Math.round(v * 1000) / 1000);
  return `rotateX(${fmt(rotate)}deg) scale(${fmt(scale)})`;
}

export interface ContainerScrollProps {
  /** false（飞入期）时恒等变换；true 后启用滚动映射。 */
  enabled: boolean;
  children: ReactNode;
  span?: number;
}

export default function ContainerScroll({ enabled, children, span = CONTAINER_SCROLL_SPAN_PX }: ContainerScrollProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const paint = () => {
      rafRef.current = 0;
      if (!enabled) {
        wrap.style.transform = containerScrollTransform(1, false);
        return;
      }
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      wrap.style.transform = containerScrollTransform(containerScrollProgress(window.scrollY, span), reduced);
    };
    if (!enabled) {
      paint();
      return;
    }
    const schedule = () => {
      if (!rafRef.current) rafRef.current = window.requestAnimationFrame(paint);
    };
    paint();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
  }, [enabled, span]);

  return (
    <div className="fx2-cscroll-perspective">
      <div ref={wrapRef} className="fx2-cscroll">{children}</div>
    </div>
  );
}
