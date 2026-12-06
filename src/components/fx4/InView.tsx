import './fx4-inview.css';
import { useReducedMotion } from 'framer-motion';
import { Children, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { clampInViewThreshold, inViewMotion, inViewSettleMs } from './fx4PanelHelpers';

/**
 * InView 入视触发底座（第四轮 371）：通用「进视口」触发器。
 * 元素进视口触发入场（淡入上浮），离屏暂停后代持续动画；支持一次性入场、
 * 进出视口回调、stagger 子项错峰、render-prop 暴露状态。
 * 与 BlurFade（127）的区别：BlurFade 是具体入场样式（模糊→清晰、一次后断开观察），
 * InView 是触发底座——持续观察、暴露 inView/entered 状态与回调，入场样式更轻
 * （只动 opacity/transform），可驱动任意子内容与持续动画的启停。
 * 复用站内 scrollPause（滚动暂停）与 BlurFade 的视口上方立即显示口径；
 * 减动效只减弱幅度与时长，不取消动画。
 */

export interface InViewState {
  /** 当前是否在视口内且页面可见（离屏/切后台为 false） */
  inView: boolean;
  /** 入场是否已触发（once 时锁存为 true；非 once 时随 inView 进出） */
  entered: boolean;
}

export default function InView({
  children,
  once = true,
  threshold = 0.12,
  rootMargin = '0px 0px -4% 0px',
  delay = 0,
  stagger = false,
  pauseOffscreen = true,
  onEnter,
  onLeave,
  className,
  style,
}: {
  children: ReactNode | ((state: InViewState) => ReactNode);
  /** 一次性入场：触发后保持显示，默认 true；false 时离屏淡出、再进视口重播 */
  once?: boolean;
  /** 触发阈值 0–1，默认 0.12 */
  threshold?: number;
  /** 观察边距，默认与 BlurFade 同口径 */
  rootMargin?: string;
  /** 入场延迟秒，默认 0 */
  delay?: number;
  /** 子项错峰入场：直接子元素依次淡入上浮，默认 false */
  stagger?: boolean;
  /** 离屏时暂停后代持续动画，默认 true */
  pauseOffscreen?: boolean;
  /** 进视口回调（每次进视口触发；挂载时已在视口上方按一次进视口计） */
  onEnter?: () => void;
  /** 离视口回调（每次离视口触发，含切后台） */
  onLeave?: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  const reduce = Boolean(useReducedMotion());
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [entered, setEntered] = useState(false);
  const [done, setDone] = useState(false);
  const onEnterRef = useRef(onEnter);
  const onLeaveRef = useRef(onLeave);
  onEnterRef.current = onEnter;
  onLeaveRef.current = onLeave;
  const childCount = stagger && typeof children !== 'function' ? Children.count(children) : 1;
  const delayMs = Math.max(0, delay) * 1000;

  useEffect(() => {
    ensureFxScrollPause();
    const element = ref.current;
    if (!element) return undefined;
    let intersecting = false;
    let prevInView = false;
    let enteredLatched = false;
    // 挂载时元素已在视口上方（滚动恢复）：once 模式立即入场并计一次 onEnter，
    // 之后首次真进视口不再重复触发（suppressNextEnter 吞掉那一次）；非 once 模式等真进视口再入场。
    let suppressNextEnter = false;

    const applyInView = (next: boolean) => {
      if (next === prevInView) return;
      prevInView = next;
      setInView(next);
      if (next) {
        if (suppressNextEnter) suppressNextEnter = false;
        else onEnterRef.current?.();
        if (!once || !enteredLatched) {
          enteredLatched = true;
          setEntered(true);
        }
      } else {
        onLeaveRef.current?.();
        if (!once) {
          enteredLatched = false;
          setEntered(false);
        }
      }
    };
    const sync = () => applyInView(intersecting && !document.hidden);

    if (typeof IntersectionObserver === 'undefined') {
      enteredLatched = true;
      setEntered(true);
      applyInView(true);
      return undefined;
    }
    if (once && element.getBoundingClientRect().bottom < 0) {
      suppressNextEnter = true;
      enteredLatched = true;
      setEntered(true);
      onEnterRef.current?.();
    }
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = Boolean(entry?.isIntersecting);
      sync();
    }, { threshold: clampInViewThreshold(threshold), rootMargin });
    observer.observe(element);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [once, threshold, rootMargin]);

  // 入场落定后卸掉 will-change，避免长列表每块都留合成层（BlurFade 同口径）。
  useEffect(() => {
    if (!entered) {
      setDone(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setDone(true), inViewSettleMs(childCount, reduce, delayMs));
    return () => window.clearTimeout(timer);
  }, [entered, childCount, reduce, delayMs]);

  const motionParams = inViewMotion(reduce);

  return (
    <div
      ref={ref}
      className={[
        'fx4-inview',
        stagger && 'fx4-inview-stagger',
        entered && 'is-in',
        done && 'is-done',
        pauseOffscreen && !inView && 'is-offscreen',
        className,
      ].filter(Boolean).join(' ')}
      style={{
        '--fx4-iv-y': `${motionParams.risePx}px`,
        '--fx4-iv-duration': `${motionParams.durationMs}ms`,
        '--fx4-iv-step': `${motionParams.stepMs}ms`,
        '--fx4-iv-delay': `${delayMs}ms`,
        ...style,
      } as CSSProperties}
    >
      {typeof children === 'function' ? children({ inView, entered }) : children}
    </div>
  );
}
