import './fx4-electric.css';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ensureFxScrollPause } from '../fx/scrollPause';
import {
  ditherShade,
  veilCanvasSize,
  veilFrameIntervalMs,
  veilSample,
  veilTimeScale,
} from './fx4ElectricHelpers';

/**
 * 抖动幕（303 DitherVeil）：点阵抖动渐变缓缓流动的背景层。
 * 低分辨率 canvas（宽封顶 360、DPR 封顶 1.5）逐像素算两团色晕的
 * 连续场，再用 Bayer 有序抖动量化成 5 个色阶，CSS 放大 + pixelated
 * 即是点阵颗粒；方向 A 配色（近白底、浅灰蓝晕、极淡莓红晕），
 * 强度压得很低，不与正文抢对比。正常 20fps 节流绘制，减弱动效时不启动
 * rAF、只画一帧静态底（P2-15），切后台与滚动中暂停；fixed 铺满视口、
 * 宿主容器挂 .fx4-dither-host，让其余子元素抬到幕布之上。
 * P2-15：prefers-reduced-motion 时不启动 rAF，只画一帧静态底（t=0，
 * 与正常首帧同色），窗口变化时重画一帧——零持续 CPU 开销，不只放慢。
 */

const BASE = { r: 252, g: 253, b: 254 };
const BLUE = { r: 205, g: 220, b: 240 };
const BERRY = { r: 240, g: 214, b: 219 };

export default function DitherVeil({ className }: { className?: string }) {
  const reduce = Boolean(useReducedMotion());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let raf = 0;
    let lastDraw = 0;
    let elapsed = 0;
    let lastStamp = 0;
    const interval = veilFrameIntervalMs(false);
    const timeScale = veilTimeScale(false);

    const resize = () => {
      const size = veilCanvasSize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
      }
    };

    const draw = () => {
      const { width, height } = canvas;
      if (width <= 0 || height <= 0) return;
      const image = ctx.createImageData(width, height);
      const data = image.data;
      const t = elapsed * timeScale;
      for (let y = 0; y < height; y += 1) {
        const ny = height > 1 ? y / (height - 1) : 0;
        for (let x = 0; x < width; x += 1) {
          const nx = width > 1 ? x / (width - 1) : 0;
          const sample = veilSample(nx, ny, t);
          const blue = ditherShade(sample.blue, x, y);
          const berry = ditherShade(sample.berry, x + 2, y + 1);
          const offset = (y * width + x) * 4;
          data[offset] = Math.round(BASE.r + (BLUE.r - BASE.r) * blue + (BERRY.r - BASE.r) * berry * 0.7);
          data[offset + 1] = Math.round(BASE.g + (BLUE.g - BASE.g) * blue + (BERRY.g - BASE.g) * berry * 0.7);
          data[offset + 2] = Math.round(BASE.b + (BLUE.b - BASE.b) * blue + (BERRY.b - BASE.b) * berry * 0.7);
          data[offset + 3] = 255;
        }
      }
      ctx.putImageData(image, 0, 0);
    };

    const tick = (stamp: number) => {
      raf = window.requestAnimationFrame(tick);
      if (document.hidden) { lastStamp = stamp; return; }
      if (document.documentElement.classList.contains('fx-scrolling')) { lastStamp = stamp; return; }
      if (stamp - lastDraw < interval) return;
      if (lastStamp > 0) elapsed += (stamp - lastStamp) / 1000;
      lastStamp = stamp;
      lastDraw = stamp;
      draw();
    };

    // P2-15：减弱动效时直接停 rAF——只画一帧静态底（elapsed 恒为 0，
    // 与正常首帧同色），窗口尺寸变化时重画一帧即可；不启动 tick 循环，
    // 不再每秒 10 帧逐像素重算。
    if (reduce) {
      const redrawStatic = () => { resize(); draw(); };
      redrawStatic();
      window.addEventListener('resize', redrawStatic);
      return () => {
        window.removeEventListener('resize', redrawStatic);
      };
    }

    resize();
    draw();
    raf = window.requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [reduce]);

  return (
    <span aria-hidden="true" className={['fx4-dither-veil', className].filter(Boolean).join(' ')}>
      <canvas ref={canvasRef} className="fx4-dither-canvas" />
    </span>
  );
}
