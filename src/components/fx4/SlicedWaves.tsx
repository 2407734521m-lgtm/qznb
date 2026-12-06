import './fx4-bg.css';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { useFx4InView } from './useFx4InView';
import {
  sliceBands,
  sliceMaxOffsetPx,
  sliceOffsetNorm,
  slicedCanvasSize,
  slicedFrameIntervalMs,
  slicedTimeScale,
  slicedWaveY,
} from './fx4BgHelpers';

/**
 * 切片波浪（298 SlicedWaves）：寄语页标题区背景带（约 120px）。
 * 三层波浪被水平切成 9 片，每片按各自相位横向错位滑移，切口处
 * 波形断开错位，切片间留 1px 亮缝强化「切开」读感；前层脊线
 * 一道莓红细线点缀。canvas 绘制（常态约 29fps、减弱动效约 15fps），
 * 画布宽封顶 720、DPR 封顶 1.5；离屏 / 切后台 / 滚动中暂停，
 * 滑回恢复。减弱动效时错位幅度与流动速度同步收小，仍错位流动。
 * 宿主 .fx4-sliced-host 相对定位 + 圆角裁切，标题层 z1 在带上，
 * 本层 pointer-events none 不遮挡内容与点击。
 */

const LAYERS = [
  { layer: 2, fill: 'rgba(126, 168, 220, 0.34)' },
  { layer: 1, fill: 'rgba(94, 140, 205, 0.3)' },
  { layer: 0, fill: 'rgba(180, 67, 85, 0.14)' },
] as const;
const WAVE_STEP_PX = 8;

export default function SlicedWaves({ className }: { className?: string }) {
  const reduce = Boolean(useReducedMotion());
  const { ref, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '80px' });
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
    const interval = slicedFrameIntervalMs(reduce);
    const timeScale = slicedTimeScale(reduce);

    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      if (width <= 0 || height <= 0) return;
      const t = elapsed * timeScale;
      ctx.clearRect(0, 0, width, height);

      // 带底：清透冷色纵深，底部淡出接回页面纸面
      const base = ctx.createLinearGradient(0, 0, 0, height);
      base.addColorStop(0, '#eef3fa');
      base.addColorStop(0.7, '#f4f8fd');
      base.addColorStop(1, '#fbfcfe');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      const bands = sliceBands(height);
      const maxOffset = sliceMaxOffsetPx(width, reduce);
      const margin = maxOffset + 24;

      const traceCrest = (layer: number) => {
        ctx.beginPath();
        for (let x = -margin; x <= width + margin; x += WAVE_STEP_PX) {
          const y = slicedWaveY(x / width, t, reduce, layer) * height;
          if (x === -margin) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      };

      // 逐层逐片：裁到本片横带后整体横移绘制波浪，切口自然错位
      for (const { layer, fill } of LAYERS) {
        ctx.fillStyle = fill;
        for (const band of bands) {
          const offsetPx = sliceOffsetNorm(band.index, t, reduce) * maxOffset;
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, band.y0, width, band.y1 - band.y0);
          ctx.clip();
          ctx.translate(offsetPx, 0);
          traceCrest(layer);
          ctx.lineTo(width + margin, height);
          ctx.lineTo(-margin, height);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }

      // 前层脊线：莓红细线同样逐片错位，与波面切口对齐
      ctx.strokeStyle = 'rgba(180, 67, 85, 0.55)';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      for (const band of bands) {
        const offsetPx = sliceOffsetNorm(band.index, t, reduce) * maxOffset;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, band.y0, width, band.y1 - band.y0);
        ctx.clip();
        ctx.translate(offsetPx, 0);
        traceCrest(0);
        ctx.stroke();
        ctx.restore();
      }

      // 切口亮缝：每片下沿 1px 白线，强化切片读感
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      for (const band of bands.slice(0, -1)) {
        ctx.fillRect(0, band.y1 - 0.5, width, 1);
      }

      // 顶部高光：让带顶与标题区衔接柔和
      const highlight = ctx.createLinearGradient(0, 0, 0, height * 0.32);
      highlight.addColorStop(0, 'rgba(255, 255, 255, 0.4)');
      highlight.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = highlight;
      ctx.fillRect(0, 0, width, height * 0.32);
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const size = slicedCanvasSize(rect.width, rect.height, window.devicePixelRatio || 1);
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
    <div
      ref={ref}
      aria-hidden="true"
      className={['fx4-sliced-waves', className].filter(Boolean).join(' ')}
    >
      <canvas ref={canvasRef} className="fx4-sliced-canvas" />
    </div>
  );
}
