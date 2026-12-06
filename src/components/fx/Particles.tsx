import './fx.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';

/**
 * 粒子星尘（Particles）：Magic UI Particles 思路的自研 canvas 2d 版。
 * 粒子 ≤45、DPR 上限 1.5；离屏、切后台、滚动中暂停（停 rAF），
 * resize 节流，卸载全清理；prefers-reduced-motion 时不渲染。
 * 色走方向 A：玫瑰/琥珀微光 + 少量灰蓝，低透明度不挡文字。
 * 宿主需 position:relative；canvas 绝对铺满宿主、pointer-events:none。
 */
export function particleCountFor(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return 14;
  return Math.max(14, Math.min(28, Math.round(width / 20)));
}

const COLORS = [
  'rgba(180, 67, 85, A)', // 莓红
  'rgba(222, 143, 62, A)', // 琥珀
  'rgba(89, 116, 141, A)', // 灰蓝
  'rgba(217, 120, 145, A)', // 浅玫瑰
];

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  sway: number;
  phase: number;
  color: string;
  alpha: number;
}

export default function Particles({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let running = false;
    let inViewport = false;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    let resizeTimer = 0;
    let last = 0;

    const seed = () => {
      const count = particleCountFor(width);
      particles = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 0.8 + Math.random() * 1.4,
        vy: 4 + Math.random() * 7, // px/s 缓慢上飘
        sway: 3 + Math.random() * 6,
        phase: Math.random() * Math.PI * 2,
        color: COLORS[i % COLORS.length],
        alpha: 0.22 + Math.random() * 0.3,
      }));
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(0, rect.width);
      height = Math.max(0, rect.height);
      // 星尘是柔光小点，DPR 1 足够，省纹理上传与合成成本
      const dpr = 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };

    const frame = (now: number) => {
      if (!running) return;
      // 滚动中彻底停 rAF（scrollPause 给 <html> 加 .fx-scrolling），停稳后由定时器重启，
      // 避免滚动期间每帧唤醒主线程 + canvas 图层反复合成
      if (document.documentElement.classList.contains('fx-scrolling')) {
        raf = window.setTimeout(() => {
          last = 0;
          raf = window.requestAnimationFrame(frame);
        }, 350);
        return;
      }
      raf = window.requestAnimationFrame(frame);
      // 限帧 ~10fps：星尘慢飘不需要高帧率，每帧光栅成本压到最低
      if (last && now - last < 100) return;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      ctx.clearRect(0, 0, width, height);
      const t = now / 1000;
      for (const p of particles) {
        p.y -= p.vy * dt;
        if (p.y < -4) {
          p.y = height + 4;
          p.x = Math.random() * width;
        }
        const x = p.x + Math.sin(t * 0.6 + p.phase) * p.sway;
        const twinkle = 0.75 + 0.25 * Math.sin(t * 1.4 + p.phase * 2);
        ctx.beginPath();
        ctx.arc(x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color.replace('A', String((p.alpha * twinkle).toFixed(3)));
        ctx.fill();
      }
    };

    const syncRunning = () => {
      const shouldRun = inViewport && !document.hidden && width > 0 && height > 0;
      if (shouldRun && !running) {
        running = true;
        last = 0;
        raf = window.requestAnimationFrame(frame);
      } else if (!shouldRun && running) {
        running = false;
        window.cancelAnimationFrame(raf);
        window.clearTimeout(raf);
      }
    };

    resize();
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inViewport = Boolean(entry?.isIntersecting);
        syncRunning();
      }, { rootMargin: '40px' });
      observer.observe(canvas);
    } else {
      inViewport = true;
      syncRunning();
    }
    const onVisibility = () => syncRunning();
    document.addEventListener('visibilitychange', onVisibility);
    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        window.clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(() => {
          resize();
          syncRunning();
        }, 150);
      });
      resizeObserver.observe(canvas);
    }

    return () => {
      running = false;
      window.cancelAnimationFrame(raf);
      window.clearTimeout(raf);
      window.clearTimeout(resizeTimer);
      observer?.disconnect();
      resizeObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={['fx-particles', className].filter(Boolean).join(' ')} />;
}
