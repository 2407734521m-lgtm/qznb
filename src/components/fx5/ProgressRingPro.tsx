import './fx5-ring.css';
import { useEffect, useId, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from '../fx4/useFx4InView';
import {
  normalizeCapacity,
  ringAriaText,
  ringDashOffset,
  ringDisplayCount,
  ringEasedProgress,
  ringEndpoint,
  ringFraction,
  ringFrameMs,
  ringGeometry,
  ringPercentText,
  ringState,
  ringStatusText,
  ringSweepMs,
} from './fx5ProHelpers';

/**
 * ProgressRingPro 高级进度环（fx5 456）：活动卡报名进度。
 * 渐变描边（冷蓝 → 莓红）+ 端点光点（随进度扫到弧端、呼吸光晕）+ 中心百分比与
 * 侧边人数同源滚动 + 满员变色（渐变转暖金、状态文案转莓红加粗）。
 * 与 fx AnimatedCircularProgress 的区别：旧环单色、一次过渡、静态中心字；
 * 本环渐变三态、光点定位、环与数字由同一条 rAF 进度驱动、值变化时从当前进度续滚。
 * 动画只动 transform / opacity；描边进度走 stroke-dashoffset（环本体，任务注明可接受）。
 * 离屏经 useFx4InView 暂停 rAF、滑回从当前进度续扫；帧率节流 ≤30fps。
 * prefers-reduced-motion 只缩短扫过时长、收小光点呼吸幅度，不整卡静止。
 * capacity 为空 / 0 / 非法时本组件不渲染（调用方回退原纯数字展示），零新增请求：
 * 人数与名额都来自活动列表已有字段。
 */

interface ShownProgress {
  fraction: number;
  count: number;
}

export default function ProgressRingPro({
  value,
  capacity,
  size = 64,
  strokeWidth = 6,
}: {
  /** 已报名人数（活动已有 signup_count） */
  value: number;
  /** 名额（活动已有 capacity；为空/0 时不渲染环） */
  capacity: number | null | undefined;
  size?: number;
  strokeWidth?: number;
}) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLSpanElement>({ rootMargin: '40px' });
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [shown, setShown] = useState<ShownProgress>({ fraction: 0, count: 0 });
  const [settled, setSettled] = useState(false);
  const shownRef = useRef<ShownProgress>({ fraction: 0, count: 0 });

  const cap = normalizeCapacity(capacity);
  const targetFraction = ringFraction(value, cap);
  const targetCount = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;

  // 环与数字同源滚动：一条 rAF 从当前显示进度扫到目标，节流到 ringFrameMs 一帧；
  // 离屏时 effect 清理停掉 rAF、保留当前进度，滑回视口从当前进度续扫。
  useEffect(() => {
    if (cap == null || !inView) return undefined;
    const from = shownRef.current;
    if (from.fraction === targetFraction && from.count === targetCount) {
      setSettled(true);
      return undefined;
    }
    setSettled(false);
    const duration = ringSweepMs(reduce);
    const frameMs = ringFrameMs(reduce);
    let raf = 0;
    let startTs = 0;
    let lastTs = 0;
    const step = (ts: number) => {
      if (!startTs) startTs = ts;
      if (ts - lastTs >= frameMs || ts - startTs >= duration) {
        lastTs = ts;
        const eased = ringEasedProgress((ts - startTs) / duration);
        const next: ShownProgress = {
          fraction: from.fraction + (targetFraction - from.fraction) * eased,
          count: ringDisplayCount(eased, from.count, targetCount),
        };
        shownRef.current = next;
        setShown(next);
        if (eased >= 1) {
          setSettled(true);
          return;
        }
      }
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [cap, inView, reduce, targetCount, targetFraction]);

  if (cap == null) return null;

  const geometry = ringGeometry(size, strokeWidth);
  const state = ringState(targetCount, cap);
  const endpoint = ringEndpoint(shown.fraction, geometry);
  const dotVisible = shown.fraction > 0.004;
  const gradientUrl = `url(#${gradientId}-${state})`;

  return (
    <span
      ref={ref}
      className={`fx5-ring fx5-ring-${state}${settled ? ' is-settled' : ''}${reduce ? ' is-reduced' : ''}`}
      role="progressbar"
      aria-label={ringAriaText(targetCount, cap)}
      aria-valuemin={0}
      aria-valuemax={cap}
      aria-valuenow={Math.min(targetCount, cap)}
      aria-valuetext={ringAriaText(targetCount, cap)}
    >
      <span className="fx5-ring-visual" style={{ width: size, height: size }} aria-hidden="true">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <defs>
            <linearGradient id={`${gradientId}-open`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#7ea6cf" />
              <stop offset="55%" stopColor="#b44355" />
              <stop offset="100%" stopColor="#d4707f" />
            </linearGradient>
            <linearGradient id={`${gradientId}-nearly`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#b44355" />
              <stop offset="60%" stopColor="#cf5f6d" />
              <stop offset="100%" stopColor="#e08a5f" />
            </linearGradient>
            <linearGradient id={`${gradientId}-full`} x1="0" y1="1" x2="1" y2="0">
              <stop offset="0%" stopColor="#e8a33d" />
              <stop offset="55%" stopColor="#c9563c" />
              <stop offset="100%" stopColor="#9e2b3f" />
            </linearGradient>
          </defs>
          <circle
            className="fx5-ring-track"
            cx={geometry.center}
            cy={geometry.center}
            r={geometry.radius}
            strokeWidth={strokeWidth}
          />
          <circle
            className="fx5-ring-bar"
            cx={geometry.center}
            cy={geometry.center}
            r={geometry.radius}
            strokeWidth={strokeWidth}
            stroke={gradientUrl}
            strokeDasharray={geometry.circumference}
            strokeDashoffset={ringDashOffset(shown.fraction, geometry.circumference)}
            transform={`rotate(-90 ${geometry.center} ${geometry.center})`}
          />
          <circle
            className={`fx5-ring-dot-halo${dotVisible ? '' : ' is-hidden'}`}
            cx={endpoint.x}
            cy={endpoint.y}
            r={strokeWidth * 0.95}
          />
          <circle
            className="fx5-ring-dot"
            cx={endpoint.x}
            cy={endpoint.y}
            r={strokeWidth * 0.52}
            style={{ opacity: dotVisible ? 1 : 0 }}
          />
        </svg>
        <span className="fx5-ring-center">{ringPercentText(shown.fraction)}</span>
      </span>
      <span className="fx5-ring-meta" aria-hidden="true">
        <span className="fx5-ring-count">
          已报名 <strong>{shown.count}</strong> / {cap} 人
        </span>
        <span className="fx5-ring-status">{ringStatusText(targetCount, cap)}</span>
      </span>
    </span>
  );
}
