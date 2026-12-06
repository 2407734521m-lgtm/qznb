import './fx4-bg.css';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { useFx4InView } from './useFx4InView';
import {
  crtCanvasSize,
  crtChromaOffset,
  crtFlicker,
  crtFrameIntervalMs,
  crtGridCounts,
  crtRollBandY,
  crtScanlineAlpha,
  crtTimeScale,
  crtVignette,
  crtWarpPoint,
} from './fx4BgHelpers';

/**
 * CRT 扭曲背景（292 CRTWarp）：登录页纸面背景层。
 * canvas 绘制桶形扭曲网格 + 细密扫描线 + 滚动亮带 + 边缘轻微色散 +
 * 管面暗角，读感是老显像管屏幕的信号面。低帧率绘制（常态约 24fps、
 * 减弱动效约 12fps），画布宽封顶 720、DPR 封顶 1.5；离屏 / 切后台 /
 * 滚动中暂停，滑回恢复。减弱动效时扭曲幅度、色散与漂移速度同步收小，
 * 网格仍缓缓呼吸，不整卡静止。
 * 宿主为登录卡（.fx4-electric-host）：本层 z0 垫在 203 电流边框（z1）
 * 与卡内容（z2）之下，卡片内容在其上不受影响；不捕获指针。
 * 与 Aurora/Beams 的区别：那两层是色晕与顶部光束，本层是带结构的
 * 扭曲网格与扫描线，三层同屏时本层强度压低作纸面纹理。
 */

const GRID_SEGMENTS = 26;

export default function CRTWarp({ className }: { className?: string }) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLSpanElement>({ rootMargin: '120px' });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inViewRef = useRef(false);

  useEffect(() => {
    inViewRef.current = inView;
  }, [inView]);

  useEffect(() => {
    ensureFxScrollPause();
    const wrap = ref.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let raf = 0;
    let lastDraw = 0;
    let elapsed = 0;
    let lastStamp = 0;
    const interval = crtFrameIntervalMs(reduce);
    const timeScale = crtTimeScale(reduce);

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      if (width <= 0 || height <= 0) return;
      const t = elapsed * timeScale;
      const flicker = crtFlicker(t, reduce);
      ctx.clearRect(0, 0, width, height);

      // 纸面冷色底晕：极淡蓝灰纵深，让网格有信号面可附着
      const wash = ctx.createLinearGradient(0, 0, 0, height);
      wash.addColorStop(0, 'rgba(238, 245, 252, 0.65)');
      wash.addColorStop(0.55, 'rgba(248, 251, 254, 0.28)');
      wash.addColorStop(1, 'rgba(240, 246, 252, 0.5)');
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, width, height);

      // 扭曲网格：竖线带红/蓝双色散通道，横线单通道
      const { cols, rows } = crtGridCounts(width, height);
      ctx.globalAlpha = flicker;
      ctx.lineWidth = 1;
      const traceVertical = (nx: number, chromaSign: number) => {
        ctx.beginPath();
        for (let s = 0; s <= GRID_SEGMENTS; s += 1) {
          const ny = s / GRID_SEGMENTS;
          const point = crtWarpPoint(nx, ny, t, reduce);
          const x = (point.x + chromaSign * crtChromaOffset(nx, ny, reduce)) * width;
          const y = point.y * height;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      ctx.strokeStyle = 'rgba(180, 67, 85, 0.13)';
      for (let i = 0; i <= cols; i += 1) traceVertical(i / cols, 1);
      ctx.strokeStyle = 'rgba(96, 145, 214, 0.16)';
      for (let i = 0; i <= cols; i += 1) traceVertical(i / cols, -1);
      ctx.strokeStyle = 'rgba(89, 116, 141, 0.2)';
      ctx.lineWidth = 1.1;
      for (let i = 0; i <= cols; i += 1) traceVertical(i / cols, 0);
      ctx.strokeStyle = 'rgba(89, 116, 141, 0.15)';
      ctx.lineWidth = 1;
      for (let j = 0; j <= rows; j += 1) {
        const ny = j / rows;
        ctx.beginPath();
        for (let s = 0; s <= GRID_SEGMENTS; s += 1) {
          const nx = s / GRID_SEGMENTS;
          const point = crtWarpPoint(nx, ny, t, reduce);
          const x = point.x * width;
          const y = point.y * height;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // 管面内框：内缩矩形经同一扭曲映射，成显像管弧边
      ctx.strokeStyle = 'rgba(89, 116, 141, 0.26)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const inset = 0.018;
      const perimeter: Array<[number, number]> = [];
      for (let s = 0; s <= GRID_SEGMENTS; s += 1) perimeter.push([inset + (s / GRID_SEGMENTS) * (1 - inset * 2), inset]);
      for (let s = 1; s <= GRID_SEGMENTS; s += 1) perimeter.push([1 - inset, inset + (s / GRID_SEGMENTS) * (1 - inset * 2)]);
      for (let s = 1; s <= GRID_SEGMENTS; s += 1) perimeter.push([1 - inset - (s / GRID_SEGMENTS) * (1 - inset * 2), 1 - inset]);
      for (let s = 1; s < GRID_SEGMENTS; s += 1) perimeter.push([inset, 1 - inset - (s / GRID_SEGMENTS) * (1 - inset * 2)]);
      perimeter.forEach(([nx, ny], index) => {
        const point = crtWarpPoint(nx, ny, t, reduce);
        const x = point.x * width;
        const y = point.y * height;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.globalAlpha = 1;

      // 扫描线：3px 周期细横纹，实际不透明度压到 0.055 以下
      for (let y = 0; y < height; y += 3) {
        const alpha = crtScanlineAlpha(y) * 0.055 * flicker;
        if (alpha <= 0.004) continue;
        ctx.fillStyle = `rgba(31, 42, 58, ${alpha.toFixed(3)})`;
        ctx.fillRect(0, y, width, 1);
      }

      // 滚动亮带：一道冷白亮带缓缓自上而下扫过
      const bandY = crtRollBandY(t, reduce) * height;
      const bandHalf = height * 0.09;
      const band = ctx.createLinearGradient(0, bandY - bandHalf, 0, bandY + bandHalf);
      band.addColorStop(0, 'rgba(210, 228, 248, 0)');
      band.addColorStop(0.5, 'rgba(210, 228, 248, 0.2)');
      band.addColorStop(1, 'rgba(210, 228, 248, 0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, bandY - bandHalf, width, bandHalf * 2);

      // 管面暗角：四角收暗（强度由 crtVignette 角点值缩放）
      const corner = crtVignette(0, 0);
      const radius = Math.max(width, height) * 0.72;
      const vignette = ctx.createRadialGradient(
        width / 2, height / 2, radius * 0.55,
        width / 2, height / 2, radius,
      );
      vignette.addColorStop(0, 'rgba(31, 42, 58, 0)');
      vignette.addColorStop(1, `rgba(31, 42, 58, ${(0.1 * corner).toFixed(3)})`);
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const size = crtCanvasSize(rect.width, rect.height, window.devicePixelRatio || 1);
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
        draw();
      }
    };

    const tick = (stamp: number) => {
      raf = window.requestAnimationFrame(tick);
      if (!inViewRef.current || document.hidden) { lastStamp = stamp; return; }
      if (document.documentElement.classList.contains('fx-scrolling')) { lastStamp = stamp; return; }
      if (stamp - lastDraw < interval) return;
      if (lastStamp > 0) elapsed += (stamp - lastStamp) / 1000;
      lastStamp = stamp;
      lastDraw = stamp;
      draw();
    };

    resize();
    draw();
    raf = window.requestAnimationFrame(tick);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(resize);
      observer.observe(wrap);
    } else {
      window.addEventListener('resize', resize);
    }
    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [reduce, ref]);

  return (
    <span
      ref={ref}
      aria-hidden="true"
      className={['fx4-crt-warp', className].filter(Boolean).join(' ')}
    >
      <canvas ref={canvasRef} className="fx4-crt-canvas" />
    </span>
  );
}
