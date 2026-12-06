import './fx4-shred.css';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { gooeyMotion } from './fx4ShredHelpers';

/**
 * GooeyInput 果冻输入（fx4 355）：包住寄语输入框的弹性外壳。
 * 聚焦时弹性放大、输入时轻微果冻形变（横拉纵压）、提交成功后回弹一次。
 * 形变只动 transform（外壳缩放，输入框本体功能零改动）；
 * 发送校验与提交逻辑全在父级原路径，本组件只监听 focus/input 事件做呈现，
 * bounceKey 由父级在既有发送成功分支里递增触发回弹。
 * 减弱动效时形变幅度减半、回弹更快，但仍有弹性反馈。
 */
export default function GooeyInput({ bounceKey = 0, children }: {
  /** 父级发送成功时递增：触发一次回弹动画（0 为初始不播） */
  bounceKey?: number;
  children: ReactNode;
}) {
  const reduce = useReducedMotion() ?? false;
  const motion = gooeyMotion(reduce);
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useState(false);
  const [bouncing, setBouncing] = useState(false);
  const typingTimerRef = useRef<number | null>(null);
  const prevBounceRef = useRef(bounceKey);

  useEffect(() => {
    if (bounceKey === prevBounceRef.current) return undefined;
    prevBounceRef.current = bounceKey;
    setBouncing(true);
    const timer = window.setTimeout(() => setBouncing(false), motion.bounceMs + 40);
    return () => window.clearTimeout(timer);
  }, [bounceKey, motion.bounceMs]);

  useEffect(() => () => {
    if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
  }, []);

  const stops = motion.bounceStops;
  const style = {
    '--fx4-gooey-focus-scale': motion.focusScale,
    '--fx4-gooey-type-x': motion.typingScaleX,
    '--fx4-gooey-type-y': motion.typingScaleY,
    '--fx4-gooey-bounce-ms': `${motion.bounceMs}ms`,
    '--fx4-gooey-b1': stops[1] ?? 1,
    '--fx4-gooey-b2': stops[2] ?? 1,
    '--fx4-gooey-b3': stops[3] ?? 1,
  } as CSSProperties;

  return (
    <div
      className={`fx4-gooey${focused ? ' is-focused' : ''}${typing ? ' is-typing' : ''}${bouncing ? ' is-bouncing' : ''}`}
      style={style}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); setTyping(false); }}
      onInput={() => {
        setTyping(true);
        if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
        typingTimerRef.current = window.setTimeout(() => setTyping(false), 160);
      }}
    >
      {children}
    </div>
  );
}
