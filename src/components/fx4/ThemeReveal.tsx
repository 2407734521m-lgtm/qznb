import './fx4-theme-reveal.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { FateAmbience } from './fx4HomeHelpers';
import { clipCircleCss, themeRevealTiming, themeRevealTotalMs } from './fx4DialHelpers';

/**
 * ThemeReveal 主题切换过渡层（第四轮 334 AnimatedThemeToggler）：
 * 点 284 日月开关时，新氛围以圆形遮罩从开关位置扩散覆盖全页
 * （clip-path: circle 扩散 ≤600ms），圆基本盖满后翻转氛围、遮罩淡出。
 *
 * 与 284 的分工：284 SunMoonToggle 是开关本体（滑钮/日月形变/氛围状态与
 * 白昼覆盖样式，零改动）；334 只加这一层过渡——开关的 onChange 改走
 * useThemeReveal 编排：先扩散、后翻转，开关本体与氛围状态逻辑保留。
 * 只切换本页氛围（data-fate-ambience），不动全站主题变量与 Dock。
 * 动画只动 clip-path/opacity；减动效只加快扩散与淡出，仍是圆形扩散。
 */

export interface ThemeRevealOrigin {
  /** 开关中心在页面容器内的坐标（px） */
  x: number;
  y: number;
  /** 扩散终点半径（px），由 themeRevealRadiusPx 算到最远角 */
  r: number;
}

interface RevealState extends ThemeRevealOrigin {
  to: FateAmbience;
  expanded: boolean;
  fading: boolean;
}

/**
 * 334 编排钩子：start(next, origin) 启动一次扩散过渡；
 * displayValue 让开关本体立即呈现目标氛围（滑钮先动），
 * 真正的氛围翻转在圆盖满后由 apply 执行，藏在遮罩下。
 */
export function useThemeReveal(current: FateAmbience, apply: (next: FateAmbience) => void, reduceMotion: boolean) {
  const [reveal, setReveal] = useState<RevealState | null>(null);
  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number[]>([]);
  const activeRef = useRef(false);
  const applyRef = useRef(apply);
  applyRef.current = apply;

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(timer => window.clearTimeout(timer));
    timersRef.current = [];
    rafRef.current.forEach(raf => cancelAnimationFrame(raf));
    rafRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const start = useCallback((next: FateAmbience, origin: ThemeRevealOrigin) => {
    if (activeRef.current) return; // 过渡进行中忽略连点，≤700ms 后恢复
    activeRef.current = true;
    setReveal({ ...origin, to: next, expanded: false, fading: false });
    // 双 rAF 后再扩散，保证初始小圆先上屏、过渡能被浏览器捕获。
    rafRef.current.push(requestAnimationFrame(() => {
      rafRef.current.push(requestAnimationFrame(() => {
        setReveal(prev => (prev && prev.to === next ? { ...prev, expanded: true } : prev));
      }));
    }));
    const timing = themeRevealTiming(reduceMotion);
    clearTimers();
    timersRef.current.push(window.setTimeout(() => applyRef.current(next), timing.flipAtMs));
    timersRef.current.push(window.setTimeout(() => {
      setReveal(prev => (prev ? { ...prev, fading: true } : prev));
    }, timing.expandMs));
    timersRef.current.push(window.setTimeout(() => {
      activeRef.current = false;
      setReveal(null);
    }, themeRevealTotalMs(reduceMotion)));
  }, [clearTimers, reduceMotion]);

  return {
    reveal,
    start,
    /** 开关本体应呈现的氛围：过渡中先呈现目标值，滑钮与扩散同步 */
    displayValue: reveal?.to ?? current,
    transitioning: reveal !== null,
  };
}

/** 过渡遮罩：新氛围的底色面，clip-path 圆形从开关位置扩散。 */
export default function ThemeRevealOverlay({ reveal, reduceMotion }: {
  reveal: RevealState | null;
  reduceMotion: boolean;
}) {
  if (!reveal) return null;
  const timing = themeRevealTiming(reduceMotion);
  const style = {
    clipPath: clipCircleCss(reveal.expanded ? reveal.r : 0, reveal.x, reveal.y),
    opacity: reveal.fading ? 0 : 1,
    transition: `clip-path ${timing.expandMs}ms cubic-bezier(.22, 1, .36, 1), opacity ${timing.fadeMs}ms ease`,
    '--fx4-tr-x': `${Math.round(reveal.x)}px`,
    '--fx4-tr-y': `${Math.round(reveal.y)}px`,
  } as CSSProperties;
  return (
    <div
      className={`fx4-tr-veil ${reveal.to === 'day' ? 'is-day' : 'is-night'}`}
      style={style}
      aria-hidden="true"
    />
  );
}
