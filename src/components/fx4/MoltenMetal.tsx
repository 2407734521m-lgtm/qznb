import './fx4-metal.css';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  FX4_MOLTEN_MAX_FPS,
  cappedCanvasSize,
  moltenBaseStops,
  moltenBlobs,
  moltenWaveY,
  shouldRenderFrame,
} from './fx4MetalHelpers';
import { useFx4InView } from './useFx4InView';

/**
 * MoltenMetal 熔融金属（fx4 批次5 · 293）：我的页顶部背景带——
 * 约 140px 高的熔融金属流光 canvas：底色金渐变缓慢呼吸、五团
 * 金属液正弦游走融合、底部波浪边流动，内容在其上正常排布。
 * canvas 宽封顶 720、DPR ≤1.5、≤24fps；离屏/切后台经
 * useFx4InView 暂停。reduced-motion 时流速减半、波幅收小，
 * 仍流动不静止。纯装饰：pointer-events none，不遮挡操作。
 * 宿主 .me-hub-hero 已是 relative + overflow hidden，本带贴其顶部。
 */
export default function MoltenMetal() {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '60px' });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const host = ref.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || !inView) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let raf = 0;
    let lastRender = 0;
    let cssW = 1;
    let cssH = 1;
    let scale = 1;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      const size = cappedCanvasSize(cssW, cssH, window.devicePixelRatio || 1);
      canvas.width = size.width;
      canvas.height = size.height;
      scale = size.scale;
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(host);

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!shouldRenderFrame(lastRender, now, FX4_MOLTEN_MAX_FPS)) return;
      lastRender = now;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // 波浪边裁剪：熔融带底部呈流动液面
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(cssW, 0);
      const steps = 36;
      for (let i = steps; i >= 0; i -= 1) {
        const xRatio = i / steps;
        ctx.lineTo(xRatio * cssW, moltenWaveY(xRatio, now, reduce) * cssH);
      }
      ctx.closePath();
      ctx.clip();

      const base = ctx.createLinearGradient(0, 0, cssW, cssH);
      for (const stop of moltenBaseStops(now, reduce)) base.addColorStop(stop.offset, stop.color);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.globalAlpha = 1;

      for (const blob of moltenBlobs(now, reduce)) {
        const bx = blob.x * cssW;
        const by = blob.y * cssH;
        const br = blob.r * cssW * 0.42;
        const grad = ctx.createRadialGradient(bx, by, br * 0.06, bx, by, br);
        grad.addColorStop(0, `hsla(${blob.hue}, 92%, 78%, 0.75)`);
        grad.addColorStop(0.45, `hsla(${blob.hue}, 84%, 58%, 0.5)`);
        grad.addColorStop(1, `hsla(${blob.hue}, 76%, 44%, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }

      // 液面高光线：沿波浪边一条亮金描边
      ctx.beginPath();
      for (let i = 0; i <= steps; i += 1) {
        const xRatio = i / steps;
        const y = moltenWaveY(xRatio, now, reduce) * cssH;
        if (i === 0) ctx.moveTo(0, y);
        else ctx.lineTo(xRatio * cssW, y);
      }
      ctx.strokeStyle = 'rgba(255, 232, 168, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [inView, reduce, ref]);

  return (
    <div ref={ref} className="fx4-molten" aria-hidden="true">
      <canvas ref={canvasRef} className="fx4-molten-canvas" />
    </div>
  );
}
