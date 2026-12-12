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
 * 管面暗角，读感是老显像管屏幕的信号面。低帧率绘制（常态约 15fps、
 * 减弱动效约 8fps），画布宽封顶 480、DPR 封顶 1；离屏 / 切后台 /
 * 滚动中 / 输入聚焦时暂停，滑回或失焦恢复（2026-12-12 真机卡顿后下调，
 * 扫描线改图案填充、渐变按尺寸缓存，不再逐帧建渐变与逐行 fillRect）。减弱动效时扭曲幅度、色散与漂移速度同步收小，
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
    const mainCtx = canvas.getContext('2d');
    if (!mainCtx) return undefined;
    let ctx: CanvasRenderingContext2D = mainCtx;

    let raf = 0;
    let lastDraw = 0;
    let inputFocused = false;
    // 按尺寸缓存：底晕/暗角渐变与扫描线图案，逐帧只贴不重建
    let cacheKey = '';
    let washCache: CanvasGradient | null = null;
    let vignetteCache: CanvasGradient | null = null;
    let scanPattern: CanvasPattern | null = null;
    // 静态层缓存：底晕+网格+扫描线+暗角预渲染离屏，网格呼吸靠低频刷新缓存，
    // 每帧只贴图 + 滚动亮带（真机卡顿后由逐帧全量重绘改为缓存合成）
    let staticCache: HTMLCanvasElement | null = null;
    let staticAt = -Infinity;
    const ensureCache = (width: number, height: number) => {
      const key = `${width}x${height}`;
      if (key === cacheKey) return;
      cacheKey = key;
      washCache = ctx.createLinearGradient(0, 0, 0, height);
      washCache.addColorStop(0, 'rgba(238, 245, 252, 0.65)');
      washCache.addColorStop(0.55, 'rgba(248, 251, 254, 0.28)');
      washCache.addColorStop(1, 'rgba(240, 246, 252, 0.5)');
      const corner = crtVignette(0, 0);
      const radius = Math.max(width, height) * 0.72;
      vignetteCache = ctx.createRadialGradient(width / 2, height / 2, radius * 0.55, width / 2, height / 2, radius);
      vignetteCache.addColorStop(0, 'rgba(31, 42, 58, 0)');
      vignetteCache.addColorStop(1, `rgba(31, 42, 58, ${(0.1 * corner).toFixed(3)})`);
      const tile = document.createElement('canvas');
      tile.width = 1;
      tile.height = 3;
      const tileCtx = tile.getContext('2d');
      if (tileCtx) {
        for (let y = 0; y < 3; y += 1) {
          tileCtx.fillStyle = `rgba(31, 42, 58, ${(crtScanlineAlpha(y) * 0.055).toFixed(4)})`;
          tileCtx.fillRect(0, y, 1, 1);
        }
        scanPattern = ctx.createPattern(tile, 'repeat');
      }
    };
    let elapsed = 0;
    let lastStamp = 0;
    const interval = crtFrameIntervalMs(reduce);
    const timeScale = crtTimeScale(reduce);

    const drawStatic = () => {
      const width = canvas.width;
      const height = canvas.height;
      if (width <= 0 || height <= 0) return;
      const t = elapsed * timeScale;
      ctx.clearRect(0, 0, width, height);

      ensureCache(width, height);
      // 纸面冷色底晕：极淡蓝灰纵深，让网格有信号面可附着（渐变缓存）
      if (washCache) {
        ctx.fillStyle = washCache;
        ctx.fillRect(0, 0, width, height);
      }

      // 扭曲网格：竖线带红/蓝双色散通道，横线单通道
      const { cols, rows } = crtGridCounts(width, height);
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

      // 扫描线：3px 周期细横纹（图案一次填充，flicker 走 globalAlpha）
      if (scanPattern) {
        ctx.fillStyle = scanPattern;
        ctx.fillRect(0, 0, width, height);
      }

      // 管面暗角：四角收暗（渐变缓存）
      if (vignetteCache) {
        ctx.fillStyle = vignetteCache;
        ctx.fillRect(0, 0, width, height);
      }
    };

    // 每帧合成：静态缓存贴图（flicker 走 globalAlpha）+ 滚动亮带；
    // 静态层每 1400ms 刷新一次让网格继续呼吸（真动态，非静态版）
    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      if (width <= 0 || height <= 0) return;
      const nowMs = performance.now();
      if (!staticCache || staticCache.width !== width || staticCache.height !== height || nowMs - staticAt > 1400) {
        if (!staticCache) staticCache = document.createElement('canvas');
        staticCache.width = width;
        staticCache.height = height;
        const staticCtx = staticCache.getContext('2d');
        if (!staticCtx) return;
        ctx = staticCtx;
        cacheKey = ''; // 渐变/图案绑定旧 ctx，强制按新 ctx 重建
        drawStatic();
        ctx = mainCtx;
        cacheKey = '';
        staticAt = nowMs;
      }
      const t = elapsed * timeScale;
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = crtFlicker(t, reduce);
      ctx.drawImage(staticCache, 0, 0);
      ctx.globalAlpha = 1;
      const bandY = crtRollBandY(t, reduce) * height;
      const bandHalf = height * 0.09;
      const band = ctx.createLinearGradient(0, bandY - bandHalf, 0, bandY + bandHalf);
      band.addColorStop(0, 'rgba(210, 228, 248, 0)');
      band.addColorStop(0.5, 'rgba(210, 228, 248, 0.2)');
      band.addColorStop(1, 'rgba(210, 228, 248, 0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, bandY - bandHalf, width, bandHalf * 2);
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
      if (!inViewRef.current || document.hidden || inputFocused) { lastStamp = stamp; return; }
      if (document.documentElement.classList.contains('fx-scrolling')) { lastStamp = stamp; return; }
      if (stamp - lastDraw < interval) return;
      if (lastStamp > 0) elapsed += (stamp - lastStamp) / 1000;
      lastStamp = stamp;
      lastDraw = stamp;
      draw();
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      inputFocused = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'));
    };
    const onFocusOut = () => { inputFocused = false; };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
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
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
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
