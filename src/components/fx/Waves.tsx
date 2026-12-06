import './fx2.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';

/**
 * 波浪线场（Waves）：思路借鉴 React Bits Waves（MIT + Commons Clause），自研实现。
 * SongWall 页眉带背景：等距正弦线条场缓流，颜色走方向 A 低饱和（灰蓝/莓红交错淡线）。
 * 桌面指针邻近时线条局部弯向指针，触屏点按产生一处局部隆起（等价动态反馈）；
 * 隆起随时间衰减。DPR 上限 1.5、30fps 上限（触屏 20fps），IO 离屏/切后台/滚动中暂停。
 * reduced-motion：慢速小幅流动（弱动态）。宿主需 position:relative + overflow:hidden，
 * canvas pointer-events none，指针监听走 window + 矩形命中，不挡表单操作。
 */

export const WAVES_MAX_DPR = 1.5;
export const WAVES_LINE_GAP = 15;
export const WAVES_BUMP_LIFE_MS = 900;

export function capDprWaves(dpr: number): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(dpr, WAVES_MAX_DPR);
}

/** 第 line 条线在横坐标 x、时刻 t 的纵向偏移（正弦叠加，确定性纯函数）。 */
export function waveOffset(x: number, tSec: number, line: number, speedScale: number, ampScale: number): number {
  const t = tSec * speedScale;
  return (
    Math.sin(x * 0.018 + t * 0.9 + line * 0.55) * 5 +
    Math.sin(x * 0.007 - t * 0.5 + line * 0.3) * 7
  ) * ampScale;
}

/** 点按隆起的影响权重：距离高斯衰减 × 年龄线性衰减；超寿命或负年龄回 0。 */
export function bumpInfluence(dist: number, ageMs: number): number {
  if (!Number.isFinite(dist) || ageMs < 0 || ageMs >= WAVES_BUMP_LIFE_MS) return 0;
  const spatial = Math.exp(-(dist * dist) / (2 * 70 * 70));
  return spatial * (1 - ageMs / WAVES_BUMP_LIFE_MS);
}

export type WavesGateState = { visible: boolean; hidden: boolean; scrolling: boolean };

export function wavesShouldAnimate(state: WavesGateState): boolean {
  return state.visible && !state.hidden && !state.scrolling;
}

export function wavesPace(reducedMotion: boolean, coarsePointer: boolean): { fps: number; speedScale: number; ampScale: number } {
  return {
    fps: coarsePointer ? 20 : 30,
    speedScale: reducedMotion ? 0.3 : 1,
    ampScale: reducedMotion ? 0.45 : 1,
  };
}

type Bump = { x: number; y: number; bornAt: number };

export default function Waves() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const pace = wavesPace(reducedMotion, coarsePointer);
    const frameMs = 1000 / pace.fps;

    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let lastDraw = 0;
    let startAt = 0;
    let width = 0;
    let height = 0;
    let pointer: { x: number; y: number } | null = null;
    const bumps: Bump[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = capDprWaves(window.devicePixelRatio || 1);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      raf = window.requestAnimationFrame(draw);
      if (!wavesShouldAnimate({
        visible,
        hidden: document.hidden,
        scrolling: document.documentElement.classList.contains('fx-scrolling'),
      })) return;
      if (now - lastDraw < frameMs) return;
      lastDraw = now;
      if (!startAt) startAt = now;
      const t = (now - startAt) / 1000;
      for (let i = bumps.length - 1; i >= 0; i -= 1) {
        if (now - bumps[i].bornAt >= WAVES_BUMP_LIFE_MS) bumps.splice(i, 1);
      }
      ctx.clearRect(0, 0, width, height);
      const lines = Math.ceil(height / WAVES_LINE_GAP) + 1;
      for (let line = 0; line < lines; line += 1) {
        const baseY = line * WAVES_LINE_GAP + 4;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 8) {
          let y = baseY + waveOffset(x, t, line, pace.speedScale, pace.ampScale);
          if (pointer && !coarsePointer) {
            const d = Math.hypot(x - pointer.x, baseY - pointer.y);
            y += bumpInfluence(d, 0) * 10 * Math.sign(baseY - pointer.y || 1);
          }
          bumps.forEach(bump => {
            const d = Math.hypot(x - bump.x, baseY - bump.y);
            y -= bumpInfluence(d, now - bump.bornAt) * 14;
          });
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = line % 4 === 3 ? 'rgba(180, 67, 85, 0.16)' : 'rgba(96, 118, 152, 0.18)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };

    const localPoint = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null;
      return { x, y };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (coarsePointer) return;
      pointer = localPoint(event.clientX, event.clientY);
    };
    const onPointerDown = (event: PointerEvent) => {
      const point = localPoint(event.clientX, event.clientY);
      if (point) bumps.push({ ...point, bornAt: performance.now() });
    };

    resize();
    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => resize());
      resizeObserver.observe(canvas);
    }
    raf = window.requestAnimationFrame(draw);
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        visible = Boolean(entry?.isIntersecting);
      }, { rootMargin: '40px' });
      observer.observe(canvas);
    }
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={canvasRef} className="fx2-waves" aria-hidden="true" />;
}
