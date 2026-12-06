import './fx4-metal.css';
import { useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  FX4_PAINT_MAX_FPS,
  autoSheenPosition,
  cappedCanvasSize,
  interpolatePaintPoints,
  isPaintDrag,
  metallicStops,
  paintBrushRadius,
  paintPointStrength,
  prunePaintPoints,
  shouldRenderFrame,
  type PaintPoint,
} from './fx4MetalHelpers';
import { useFx4InView } from './useFx4InView';

/**
 * MetallicPaint 金属漆涂抹（fx4 批次5 · 211）：成员资料卡翻面背面的
 * 金属漆画布层。手指/指针在背面拖动涂抹处显现金色金属光泽并缓慢
 * 流动、数秒后渐隐；无涂抹时一条自动光泽带沿对角缓慢往返流动
 * （全动态，不静止）。canvas 宽封顶 720、DPR ≤1.5、≤30fps；
 * 仅背面朝上（active）且在视口内时绘制，离屏/翻回正面即暂停。
 * 只加背面装饰层：不改翻面与数据逻辑。涂抹拖动（位移过阈值）后
 * 松手不触发翻面点按，轻点仍翻回正面。文字层在画布之上保持可读。
 */
export default function MetallicPaint({ active }: { active: boolean }) {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '40px' });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointsRef = useRef<PaintPoint[]>([]);
  const paintingRef = useRef(false);
  const lastPointRef = useRef<PaintPoint | null>(null);
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);
  const maxDistRef = useRef(0);

  useEffect(() => {
    const host = ref.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || !active || !inView) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let raf = 0;
    let lastRender = 0;
    let cssW = 1;
    let cssH = 1;
    let scale = 1;
    const radius = paintBrushRadius(reduce);

    const resize = () => {
      const rect = host.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      const size = cappedCanvasSize(cssW, cssH, window.devicePixelRatio || 1);
      canvas.width = size.width;
      canvas.height = size.height;
      scale = size.scale;
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(host);

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!shouldRenderFrame(lastRender, now, FX4_PAINT_MAX_FPS)) return;
      lastRender = now;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // 自动光泽带：沿对角往返，涂抹时减弱让位给笔迹
      const sheen = autoSheenPosition(now, reduce);
      const diag = cssW + cssH;
      const cx = -cssH + sheen * diag;
      const band = ctx.createLinearGradient(cx - 70, 0, cx + 70, cssH);
      const stops = metallicStops(0.55);
      for (const stop of stops) band.addColorStop(stop.offset, stop.color);
      ctx.globalAlpha = pointsRef.current.length > 0 ? 0.16 : 0.34;
      ctx.fillStyle = band;
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.globalAlpha = 1;

      // 涂抹笔迹：每点径向金属渐变，高光中心随时间微漂移呈流动感
      pointsRef.current = prunePaintPoints(pointsRef.current, now);
      for (const point of pointsRef.current) {
        const strength = paintPointStrength(point.t, now);
        if (strength <= 0) continue;
        const drift = Math.sin(now * 0.0016 + point.x * 0.02) * radius * 0.22;
        const grad = ctx.createRadialGradient(
          point.x + drift, point.y - radius * 0.18, radius * 0.08,
          point.x, point.y, radius,
        );
        for (const stop of metallicStops(strength)) grad.addColorStop(stop.offset, stop.color);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [active, inView, reduce, ref]);

  function localPoint(event: ReactPointerEvent<HTMLCanvasElement>): PaintPoint {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, t: performance.now() };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!active) return;
    const point = localPoint(event);
    paintingRef.current = true;
    pressStartRef.current = { x: point.x, y: point.y };
    maxDistRef.current = 0;
    lastPointRef.current = point;
    pointsRef.current = [...pointsRef.current, point];
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!active || !paintingRef.current) return;
    const point = localPoint(event);
    const start = pressStartRef.current;
    if (start) {
      maxDistRef.current = Math.max(maxDistRef.current, Math.hypot(point.x - start.x, point.y - start.y));
    }
    const last = lastPointRef.current;
    const added = last ? interpolatePaintPoints(last, point, paintBrushRadius(reduce)) : [point];
    if (added.length > 0) pointsRef.current = [...pointsRef.current, ...added];
    lastPointRef.current = point;
  }

  function endPaint() {
    paintingRef.current = false;
    lastPointRef.current = null;
  }

  function onClick(event: ReactPointerEvent<HTMLCanvasElement>) {
    // 涂抹拖动后的松手不翻面；轻点（位移未过阈值）照常冒泡翻回正面
    if (isPaintDrag(maxDistRef.current)) event.stopPropagation();
    maxDistRef.current = 0;
  }

  return (
    <div ref={ref} className="fx4-metal-paint" aria-hidden="true">
      <canvas
        ref={canvasRef}
        className="fx4-metal-paint-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPaint}
        onPointerCancel={endPaint}
        onClick={onClick}
      />
    </div>
  );
}
