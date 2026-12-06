import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

/**
 * 环形进度（AnimatedCircularProgressBar）：改编自 Magic UI AnimatedCircularProgressBar（MIT），
 * 自研 SVG 实现。进视口后 stroke-dashoffset 过渡到终值一次，带 progressbar aria 语义；
 * prefers-reduced-motion 直接到终值。
 */
export function progressFraction(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.min(1, value / max));
}

export function dashOffsetFor(fraction: number, circumference: number): number {
  const f = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return circumference * (1 - f);
}

export default function AnimatedCircularProgress({
  value,
  max = 100,
  size = 56,
  strokeWidth = 5,
  label,
  centerText,
  color = '#B44355',
  trackColor,
}: {
  value: number;
  max?: number;
  size?: number;
  strokeWidth?: number;
  label: string;
  centerText?: string;
  color?: string;
  trackColor?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStarted(true);
      return;
    }
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting) {
          observer?.disconnect();
          setStarted(true);
        }
      }, { threshold: 0.3 });
      observer.observe(el);
    } else {
      setStarted(true);
    }
    return () => observer?.disconnect();
  }, []);

  const fraction = progressFraction(value, max);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const vars = {
    '--fx2-ring-color': color,
    ...(trackColor ? { '--fx2-ring-track': trackColor } : {}),
  } as CSSProperties;
  return (
    <span
      ref={ref}
      className="fx2-ring-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(Math.max(0, Math.min(max, value)))}
      aria-valuetext={centerText ?? `${Math.round(fraction * 100)}%`}
      style={{ width: size, height: size, ...vars }}
    >
      <svg width={size} height={size} aria-hidden="true">
        <circle className="fx2-ring-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={strokeWidth} />
        <circle
          className="fx2-ring-bar"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={started ? dashOffsetFor(fraction, circumference) : circumference}
        />
      </svg>
      <span className="fx2-ring-center" aria-hidden="true" style={{ fontSize: Math.max(10, size * 0.24) }}>
        {centerText ?? `${Math.round(fraction * 100)}%`}
      </span>
    </span>
  );
}
