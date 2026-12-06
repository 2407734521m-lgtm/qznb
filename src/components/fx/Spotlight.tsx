import './fx.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

/**
 * 光晕跟随卡（Spotlight）：React Bits SpotlightCard 思路的自研版。
 * 桌面：pointermove 以 rAF 节流直写 CSS 变量（不触发 React 重渲染），光晕跟随；
 * 触屏：pointerdown 在触点亮一下光晕、松手淡出（不跟随拖动，避免与滚动冲突）；
 * 滚动中不更新光晕位置；reduced-motion 时全部 no-op。
 * 用法：宿主元素加 handlers + 内放 <SpotlightLayer/>（宿主需 position:relative）。
 */
export function clampSpot(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  if (!Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.min(max, value));
}

export interface SpotlightBinding {
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => void;
}

export function useSpotlight(): SpotlightBinding {
  const rafRef = useRef(0);
  const pendingRef = useRef<{ el: HTMLElement; x: number; y: number } | null>(null);
  const fadeTimerRef = useRef(0);
  const reducedRef = useRef(false);

  useEffect(() => {
    ensureFxScrollPause();
    reducedRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return () => {
      window.cancelAnimationFrame(rafRef.current);
      window.clearTimeout(fadeTimerRef.current);
    };
  }, []);

  const writeSpot = (el: HTMLElement, clientX: number, clientY: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    pendingRef.current = {
      el,
      x: clampSpot(clientX - rect.left, rect.width),
      y: clampSpot(clientY - rect.top, rect.height),
    };
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (!pending) return;
      pending.el.style.setProperty('--fx-spot-x', `${pending.x}px`);
      pending.el.style.setProperty('--fx-spot-y', `${pending.y}px`);
    });
  };

  const isScrolling = () => document.documentElement.classList.contains('fx-scrolling');

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (reducedRef.current || e.pointerType !== 'mouse' || isScrolling()) return;
    e.currentTarget.classList.add('fx-spot-on');
    writeSpot(e.currentTarget, e.clientX, e.clientY);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (reducedRef.current || e.pointerType === 'mouse') return;
    window.clearTimeout(fadeTimerRef.current);
    writeSpot(e.currentTarget, e.clientX, e.clientY);
    e.currentTarget.classList.add('fx-spot-on');
  };

  const fadeOut = (el: HTMLElement) => {
    window.clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = window.setTimeout(() => el.classList.remove('fx-spot-on'), 320);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') fadeOut(e.currentTarget);
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') fadeOut(e.currentTarget);
  };

  const onPointerLeave = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse') e.currentTarget.classList.remove('fx-spot-on');
  };

  return { onPointerMove, onPointerDown, onPointerUp, onPointerCancel, onPointerLeave };
}

export function SpotlightLayer({ tone = 'warm' }: { tone?: 'warm' | 'berry' }) {
  return <span aria-hidden="true" className={`fx-spotlight fx-spotlight-${tone}`} />;
}
