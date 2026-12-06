import './fx2.css';
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';

/**
 * 像素显影（PixelReveal）：思路借鉴 React Bits 的像素转场概念
 * （MIT + Commons Clause，可用在产品里、不可转售组件本身），
 * 本文件为自研 canvas 实现，零新依赖。
 *
 * 一次性覆盖层：暖白/浅灰像素格按可复现随机阈值逐个消散，露出下方内容；
 * 播完 cancel rAF 并卸载。点按覆盖层立即跳过：先切到透明的点击盾，
 * 吞掉随后的 click，再卸载，避免宿主（如图片查看器）被同一次点按关闭。
 * prefers-reduced-motion 或 canvas 不可用时改为 240ms 透明度淡出。
 */

export const PIXEL_CELL_SIZE = 14;
export const PIXEL_MAX_DPR = 1.5;
export const PIXEL_FADE_MS = 240;

const PIXEL_PALETTE = ['#f8f3ea', '#efe7d8', '#e3e8ef', '#d7dde8'];
const SKIP_SHIELD_MS = 400;

/** 可复现伪随机阈值：同一 seed 永远得到同一组 [0, 1) 阈值。 */
export function cellThresholds(count: number, seed: number): number[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  const total = Math.floor(count);
  let state = (Number.isFinite(seed) ? Math.floor(seed) : 1) >>> 0;
  const values: number[] = [];
  for (let i = 0; i < total; i += 1) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    values.push(((t ^ (t >>> 14)) >>> 0) / 4294967296);
  }
  return values;
}

/** 显影比例：进度钳制到 [0, 1] 后做 ease-out cubic，单调递增。 */
export function revealedRatio(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  const p = Math.min(1, Math.max(0, progress));
  return 1 - (1 - p) ** 3;
}

/** 已流逝时间 → 线性进度；时长非法时直接视为完成，避免覆盖层卡住。 */
export function revealProgress(elapsed: number, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 1;
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  if (elapsed >= duration) return 1;
  return elapsed / duration;
}

/** 只有有限且达到 1 的进度才算显影完成。 */
export function isRevealDone(progress: number): boolean {
  return Number.isFinite(progress) && progress >= 1;
}

/** 按容器尺寸与格子边长计算像素网格；非法尺寸回空网格。 */
export function pixelGridSize(
  width: number,
  height: number,
  cellSize: number = PIXEL_CELL_SIZE,
): { cols: number; rows: number; count: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(cellSize)
    || width <= 0 || height <= 0 || cellSize <= 0) {
    return { cols: 0, rows: 0, count: 0 };
  }
  const cols = Math.ceil(width / cellSize);
  const rows = Math.ceil(height / cellSize);
  return { cols, rows, count: cols * rows };
}

export interface PixelRevealProps {
  /** 开始显影前的延迟（ms），用于与宿主入场动画同步。 */
  delayMs?: number;
  /** 显影时长（ms）。 */
  durationMs?: number;
  /** 随机阈值种子；同一 seed 的消散顺序可复现。 */
  seed?: number;
  className?: string;
}

type RevealPhase = 'active' | 'skipping' | 'done';

export default function PixelReveal({
  delayMs = 0,
  durationMs = 900,
  seed = 1,
  className = '',
}: PixelRevealProps) {
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<RevealPhase>('active');
  const [fallback, setFallback] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<RevealPhase>('active');
  const rafRef = useRef(0);
  const shieldTimerRef = useRef<number | null>(null);

  const finish = () => {
    phaseRef.current = 'done';
    setPhase('done');
  };

  // 减动效 / canvas 兜底：240ms 淡出后卸载。
  useEffect(() => {
    if (phase !== 'active' || (!reduce && !fallback)) return;
    const timer = window.setTimeout(finish, PIXEL_FADE_MS);
    return () => window.clearTimeout(timer);
    // finish 只写 ref/state，依赖以 phase/reduce/fallback 为准。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, reduce, fallback]);

  // Canvas 显影：尺寸实测后才起算时钟（图片未加载时容器可能暂为 0 高）。
  useEffect(() => {
    if (phase !== 'active' || reduce || fallback) return;
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const mountedAt = performance.now();
    let startAt: number | null = null;
    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let thresholds: number[] = [];
    let colorIndexes: number[] = [];
    let observer: ResizeObserver | null = null;
    let stopped = false;

    const draw = (now: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setFallback(true);
        return;
      }
      if (width <= 0 || height <= 0 || cols <= 0 || rows <= 0) return;
      const dpr = Math.min(PIXEL_MAX_DPR, window.devicePixelRatio || 1);
      const progress = startAt === null ? 0 : revealProgress(now - startAt, durationMs);
      const ratio = revealedRatio(progress);
      const cellW = width / cols;
      const cellH = height / rows;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          const index = row * cols + col;
          if ((thresholds[index] ?? 0) <= ratio) continue;
          ctx.fillStyle = PIXEL_PALETTE[colorIndexes[index] ?? 0];
          ctx.fillRect(col * cellW, row * cellH, cellW + 0.5, cellH + 0.5);
        }
      }
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(0, rect.width);
      height = Math.max(0, rect.height);
      if (width <= 0 || height <= 0) return;
      const dpr = Math.min(PIXEL_MAX_DPR, window.devicePixelRatio || 1);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      const grid = pixelGridSize(width, height);
      if (grid.cols !== cols || grid.rows !== rows) {
        cols = grid.cols;
        rows = grid.rows;
        thresholds = cellThresholds(grid.count, seed);
        colorIndexes = cellThresholds(grid.count, seed + 7919)
          .map(value => Math.min(PIXEL_PALETTE.length - 1, Math.floor(value * PIXEL_PALETTE.length)));
      }
      if (startAt === null) startAt = performance.now() + Math.max(0, delayMs);
      draw(performance.now());
    };

    const frame = (now: number) => {
      if (stopped || phaseRef.current !== 'active') return;
      if (startAt === null) {
        resize();
        // 容器始终量不到尺寸时兜底卸载，绝不让覆盖层无限挂着。
        if (startAt === null && now - mountedAt > Math.max(0, delayMs) + durationMs + 1000) {
          finish();
          return;
        }
      } else {
        draw(now);
        if (isRevealDone(revealProgress(now - startAt, durationMs))) {
          finish();
          return;
        }
      }
      rafRef.current = window.requestAnimationFrame(frame);
    };

    resize();
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(wrap);
    }
    rafRef.current = window.requestAnimationFrame(frame);

    return () => {
      stopped = true;
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      observer?.disconnect();
    };
    // finish 只写 ref/state；seed/delay/duration 变化时重播。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, reduce, fallback, delayMs, durationMs, seed]);

  useEffect(() => () => {
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
  }, []);

  const finishFromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (phaseRef.current === 'done') return;
    // 先变透明点击盾吞掉随后的 click，再卸载，避免宿主被同一次点按关闭。
    phaseRef.current = 'skipping';
    setPhase('skipping');
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
    shieldTimerRef.current = window.setTimeout(finish, SKIP_SHIELD_MS);
  };

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (shieldTimerRef.current !== null) window.clearTimeout(shieldTimerRef.current);
    finish();
  };

  if (phase === 'done') return null;

  const modeClass = phase === 'skipping'
    ? ' fx2-pixel-reveal-skipping'
    : (reduce || fallback ? ' fx2-pixel-reveal-fade' : '');

  return (
    <div
      ref={wrapRef}
      className={`fx2-pixel-reveal${modeClass}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      onPointerDown={finishFromPointer}
      onPointerUp={e => e.stopPropagation()}
      onClick={handleClick}
    >
      {!reduce && !fallback && phase === 'active' && <canvas ref={canvasRef} />}
    </div>
  );
}
