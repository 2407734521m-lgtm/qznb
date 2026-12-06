import './fx2.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';

/**
 * 时空隧道（WarpBackground）：思路借鉴 Magic UI WarpBackground（MIT），自研实现。
 * Capsule 页眉背景：星点自中心径向外射、带短拖尾，形成穿越隧道的纵深感；
 * 颜色走方向 A 低饱和（莓红/灰蓝/琥珀），浅底下保持淡雅不抢标题。
 * 只在 canvas 内绘制；DPR 上限 1.5、30fps 上限（触屏 20fps），
 * IO 离屏/切后台/滚动中暂停。reduced-motion：慢速少星（弱动态）。
 * 宿主需 position:relative + overflow:hidden，canvas pointer-events none。
 */

export const WARP_MAX_DPR = 1.5;
export const WARP_STAR_COUNT = 90;
export const WARP_STAR_COUNT_REDUCED = 45;

export type WarpStar = { angle: number; dist: number; speed: number; hue: number };

export const WARP_HUES = [348, 214, 36, 196] as const;

/** 星点步进：dist 按速度外扩；超出 maxDist 时回中心重生（确定性纯函数）。 */
export function warpStarStep(star: WarpStar, dtSec: number, maxDist: number, speedScale: number): WarpStar {
  if (!Number.isFinite(dtSec) || dtSec <= 0 || maxDist <= 0) return star;
  const dist = star.dist + star.speed * dtSec * speedScale * (0.25 + star.dist / maxDist);
  if (dist >= maxDist) return { ...star, dist: 2 + (star.angle * 7) % 12 };
  return { ...star, dist };
}

/** 星点透明度：近中心淡、远端亮（纵深感），钳制 0..0.75。 */
export function warpStarAlpha(dist: number, maxDist: number): number {
  if (maxDist <= 0 || !Number.isFinite(dist)) return 0;
  const ratio = Math.min(1, Math.max(0, dist / maxDist));
  return Math.min(0.75, 0.08 + ratio * 0.67);
}

/** 星点拖尾长度：越远越长（px），钳制 2..26。 */
export function warpTrailLength(dist: number, maxDist: number): number {
  if (maxDist <= 0 || !Number.isFinite(dist)) return 2;
  const ratio = Math.min(1, Math.max(0, dist / maxDist));
  return 2 + ratio * 24;
}

export type WarpGateState = { visible: boolean; hidden: boolean; scrolling: boolean };

export function warpShouldAnimate(state: WarpGateState): boolean {
  return state.visible && !state.hidden && !state.scrolling;
}

export function warpPace(reducedMotion: boolean, coarsePointer: boolean): { fps: number; speedScale: number; starCount: number } {
  return {
    fps: coarsePointer ? 20 : 30,
    speedScale: reducedMotion ? 0.3 : 1,
    starCount: reducedMotion ? WARP_STAR_COUNT_REDUCED : WARP_STAR_COUNT,
  };
}

function makeStars(count: number): WarpStar[] {
  const stars: WarpStar[] = [];
  for (let i = 0; i < count; i += 1) {
    // 确定性伪随机（黄金角散布），避免 Math.random 让首帧跳变
    const seed = (i * 2654435761) % 1000 / 1000;
    stars.push({
      angle: seed * Math.PI * 2 + i * 0.618,
      dist: 4 + seed * 140,
      speed: 60 + seed * 90,
      hue: WARP_HUES[i % WARP_HUES.length],
    });
  }
  return stars;
}

export default function WarpBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    const pace = warpPace(reducedMotion, coarsePointer);
    const frameMs = 1000 / pace.fps;

    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let lastDraw = 0;
    let width = 0;
    let height = 0;
    let stars = makeStars(pace.starCount);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, WARP_MAX_DPR);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      raf = window.requestAnimationFrame(draw);
      if (!warpShouldAnimate({
        visible,
        hidden: document.hidden,
        scrolling: document.documentElement.classList.contains('fx-scrolling'),
      })) { lastDraw = now; return; }
      if (now - lastDraw < frameMs) return;
      const dt = Math.min(0.05, (now - lastDraw) / 1000 || 0.016);
      lastDraw = now;
      const cx = width / 2;
      const cy = height / 2;
      const maxDist = Math.hypot(cx, cy) + 20;
      ctx.clearRect(0, 0, width, height);
      stars = stars.map(star => warpStarStep(star, dt, maxDist, pace.speedScale));
      stars.forEach(star => {
        const x = cx + Math.cos(star.angle) * star.dist;
        const y = cy + Math.sin(star.angle) * star.dist * 0.72;
        const trail = warpTrailLength(star.dist, maxDist);
        const tx = cx + Math.cos(star.angle) * Math.max(0, star.dist - trail);
        const ty = cy + Math.sin(star.angle) * Math.max(0, star.dist - trail) * 0.72;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.strokeStyle = `hsla(${star.hue}, 46%, 62%, ${warpStarAlpha(star.dist, maxDist).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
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

  return <canvas ref={canvasRef} className="fx2-warp" aria-hidden="true" />;
}
