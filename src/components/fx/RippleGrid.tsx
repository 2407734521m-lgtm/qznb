import './fx2.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';

/**
 * 涟漪网格（RippleGrid）：思路借鉴 React Bits RippleGrid（MIT + Commons Clause），自研实现。
 * Discover 顶部成员墙区：点阵网格静态绘制一次，涟漪仅在点按（触屏+桌面）与
 * 桌面指针移动（节流+并发上限）时短暂活跃——涟漪环扩散时沿途点放大变亮，
 * 全部衰减完即停 rAF 回到静态点阵。与同区 fx4 碰撞光束共存口径：光束常驻时
 * 涟漪不常驻活跃，同屏中成本活跃 ≤1。canvas pointer-events none，
 * 监听走 window 指针事件 + 矩形命中，不挡成员墙点按。
 * reduced-motion：弱涟漪（幅度减半、扩散更慢，保留动态反馈）。
 */

export const RIPPLE_GRID_GAP = 22;
export const RIPPLE_LIFE_MS = 1100;
export const RIPPLE_MAX_ACTIVE = 6;
export const RIPPLE_MOVE_THROTTLE_MS = 90;

/** 涟漪环半径随年龄扩散（px）；负年龄回 0。 */
export function rippleRadius(ageMs: number, speedScale = 1): number {
  if (!Number.isFinite(ageMs) || ageMs <= 0) return 0;
  return ageMs * 0.16 * speedScale;
}

/** 涟漪强度随年龄线性衰减到 0；超寿命回 0。 */
export function rippleStrength(ageMs: number): number {
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs >= RIPPLE_LIFE_MS) return 0;
  return 1 - ageMs / RIPPLE_LIFE_MS;
}

export function isRippleAlive(ageMs: number): boolean {
  return rippleStrength(ageMs) > 0;
}

/** 点到涟漪环的受影响权重：环带高斯 × 强度衰减。 */
export function rippleInfluence(dist: number, ageMs: number, speedScale = 1): number {
  const strength = rippleStrength(ageMs);
  if (strength <= 0 || !Number.isFinite(dist)) return 0;
  const ring = rippleRadius(ageMs, speedScale);
  const band = Math.exp(-((dist - ring) * (dist - ring)) / (2 * 26 * 26));
  return band * strength;
}

/** 并发上限：超出时丢最旧的（保持最近 max 条）。 */
export function capRipples<T>(ripples: readonly T[], max: number): T[] {
  if (max <= 0) return [];
  return ripples.length <= max ? [...ripples] : ripples.slice(ripples.length - max);
}

export type RippleGateState = { visible: boolean; hidden: boolean; activeCount: number };

/** rAF 只在有存活涟漪且可见时跑（静态点阵零帧成本）。 */
export function rippleShouldAnimate(state: RippleGateState): boolean {
  return state.visible && !state.hidden && state.activeCount > 0;
}

export function ripplePace(reducedMotion: boolean): { speedScale: number; ampScale: number } {
  return reducedMotion ? { speedScale: 0.55, ampScale: 0.5 } : { speedScale: 1, ampScale: 1 };
}

type Ripple = { x: number; y: number; bornAt: number };

export default function RippleGrid() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const pace = ripplePace(reducedMotion);

    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let width = 0;
    let height = 0;
    let lastMoveSpawn = 0;
    let ripples: Ripple[] = [];

    const drawGrid = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      for (let gy = RIPPLE_GRID_GAP / 2; gy < height; gy += RIPPLE_GRID_GAP) {
        for (let gx = RIPPLE_GRID_GAP / 2; gx < width; gx += RIPPLE_GRID_GAP) {
          let influence = 0;
          ripples.forEach(ripple => {
            const d = Math.hypot(gx - ripple.x, gy - ripple.y);
            influence = Math.max(influence, rippleInfluence(d, now - ripple.bornAt, pace.speedScale));
          });
          const r = 1.3 + influence * 3.2 * pace.ampScale;
          const alpha = 0.2 + influence * 0.55 * pace.ampScale;
          ctx.beginPath();
          ctx.arc(gx, gy, r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(122, 140, 175, ${alpha.toFixed(3)})`;
          ctx.fill();
        }
      }
    };

    const frame = (now: number) => {
      raf = 0;
      ripples = ripples.filter(ripple => isRippleAlive(now - ripple.bornAt));
      drawGrid(now);
      if (rippleShouldAnimate({ visible, hidden: document.hidden, activeCount: ripples.length })) {
        raf = window.requestAnimationFrame(frame);
      }
    };
    const kick = () => {
      if (!raf) raf = window.requestAnimationFrame(frame);
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawGrid(performance.now());
    };

    const spawn = (clientX: number, clientY: number) => {
      if (!visible || document.hidden) return;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      ripples = capRipples([...ripples, { x, y, bornAt: performance.now() }], RIPPLE_MAX_ACTIVE);
      kick();
    };
    const onPointerDown = (event: PointerEvent) => spawn(event.clientX, event.clientY);
    const onPointerMove = (event: PointerEvent) => {
      if (coarsePointer) return;
      const now = performance.now();
      if (now - lastMoveSpawn < RIPPLE_MOVE_THROTTLE_MS) return;
      lastMoveSpawn = now;
      spawn(event.clientX, event.clientY);
    };

    resize();
    // 宿主高度随成员墙数据到达才撑开：ResizeObserver 跟随尺寸变化重绘点阵
    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => resize());
      resizeObserver.observe(canvas);
    }
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        if (visible) drawGrid(performance.now());
      }, { rootMargin: '40px' });
      observer.observe(canvas);
    }
    window.addEventListener('resize', resize);
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={canvasRef} className="fx2-ripple-grid" aria-hidden="true" />;
}
