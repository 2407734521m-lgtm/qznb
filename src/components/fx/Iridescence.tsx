import './fx2.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';

/**
 * 虹彩薄膜（Iridescence）：思路借鉴 React Bits Iridescence（MIT + Commons Clause），自研实现。
 * Home 首屏横幅背景：多团低饱和柔光沿 Lissajous 路径慢漂移、色相缓转，
 * 形成薄膜虹彩的流动感；只在 canvas 内绘制，不动布局。
 * 与 Home 原 Aurora faint 静态色晕二选一（本组件替换它，不叠两层动态背景）；
 * DotGrid/Meteors 为轻效果保留。DPR 上限 1.5、30fps 上限（触屏 20fps），
 * IO 离屏/切后台/滚动中暂停，滑回恢复。reduced-motion：慢速小幅流动（弱动态）。
 * 宿主需 position:relative + overflow:hidden（.vh-head-wrap 已满足）。
 */

export const IRIDESCENCE_MAX_DPR = 1.5;
export const IRIDESCENCE_FPS = 30;
export const IRIDESCENCE_FPS_COARSE = 20;

/** DPR 钳制：非法值回 1，超上限截断。 */
export function capDpr(dpr: number, max: number): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(dpr, max);
}

/** 方向 A 低饱和色相带（莓红/玫瑰/灰蓝/琥珀/青灰），色相随时间在带内缓转。 */
export const IRIDESCENCE_HUES = [348, 322, 214, 36, 196] as const;

export function iridescenceHue(baseHue: number, tSec: number, speedScale: number): number {
  const raw = baseHue + Math.sin(tSec * 0.11 * speedScale) * 14;
  return ((raw % 360) + 360) % 360;
}

/** 第 i 团柔光的中心（Lissajous 路径，确定性纯函数）。 */
export function blobCenter(
  index: number,
  tSec: number,
  width: number,
  height: number,
  speedScale: number,
): { x: number; y: number } {
  const phase = index * 1.7;
  const fx = 0.13 + index * 0.021;
  const fy = 0.17 + index * 0.017;
  const t = tSec * speedScale;
  return {
    x: width * (0.5 + 0.36 * Math.sin(t * fx + phase)),
    y: height * (0.5 + 0.34 * Math.sin(t * fy + phase * 1.3)),
  };
}

export type IridescenceGateState = { visible: boolean; hidden: boolean; scrolling: boolean };

export function iridescenceShouldAnimate(state: IridescenceGateState): boolean {
  return state.visible && !state.hidden && !state.scrolling;
}

/** 帧率与速度档位：reduced-motion 慢速（弱动态），触屏降帧率不降为静态。 */
export function iridescencePace(reducedMotion: boolean, coarsePointer: boolean): { fps: number; speedScale: number } {
  return {
    fps: coarsePointer ? IRIDESCENCE_FPS_COARSE : IRIDESCENCE_FPS,
    speedScale: reducedMotion ? 0.3 : 1,
  };
}

export default function Iridescence() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const pace = iridescencePace(reducedMotion, coarsePointer);
    const frameMs = 1000 / pace.fps;

    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let lastDraw = 0;
    let startAt = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = capDpr(window.devicePixelRatio || 1, IRIDESCENCE_MAX_DPR);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      raf = window.requestAnimationFrame(draw);
      if (!iridescenceShouldAnimate({
        visible,
        hidden: document.hidden,
        scrolling: document.documentElement.classList.contains('fx-scrolling'),
      })) return;
      if (now - lastDraw < frameMs) return;
      lastDraw = now;
      if (!startAt) startAt = now;
      const t = (now - startAt) / 1000;
      ctx.clearRect(0, 0, width, height);
      const radius = Math.max(width, height) * 0.55;
      IRIDESCENCE_HUES.forEach((baseHue, i) => {
        const c = blobCenter(i, t, width, height, pace.speedScale);
        const hue = iridescenceHue(baseHue, t + i * 2.3, pace.speedScale);
        const grad = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, radius);
        grad.addColorStop(0, `hsla(${hue}, 52%, 78%, 0.20)`);
        grad.addColorStop(0.55, `hsla(${hue}, 48%, 84%, 0.10)`);
        grad.addColorStop(1, `hsla(${hue}, 48%, 88%, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      });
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
    return () => {
      observer?.disconnect();
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={canvasRef} className="fx2-iridescence" aria-hidden="true" />;
}
