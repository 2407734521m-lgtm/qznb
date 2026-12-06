import './fx4-metal.css';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  FX4_BEAMS_MAX_FPS,
  beamHeadPoint,
  beamProgress,
  beamSpecs,
  beamVisible,
  burstParticleState,
  burstParticleVelocity,
  cappedCanvasSize,
  shouldRenderFrame,
  type BeamSpec,
} from './fx4MetalHelpers';
import { useFx4InView } from './useFx4InView';

type Burst = { x: number; y: number; startMs: number; seed: number; berry: boolean };

/**
 * BackgroundBeamsWithCollision 碰撞光束背景（fx4 批次5 · 352）：
 * 成员列表页（发现页成员墙）页眉背景层——六道光束自顶部斜射而下，
 * 触底瞬间溅开一圈小光点（重力下坠、渐隐），循环往复。
 * canvas 绘制：宽封顶 720、DPR ≤1.5、≤30fps；离屏/切后台经
 * useFx4InView 暂停，滑回恢复。reduced-motion 时束更少更慢更淡，
 * 粒子更少，仍下落碰撞（全动态，不静止）。
 * 纯装饰层：absolute 垫在内容之下、pointer-events none，不遮挡操作。
 * 宿主需 position:relative 且内容层 z-index 抬起（.fx4-beams-host）。
 */
export default function BackgroundBeamsWithCollision() {
  const reduce = useReducedMotion() === true;
  const { ref, inView } = useFx4InView<HTMLDivElement>({ rootMargin: '60px' });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const host = ref.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || !inView) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const specs: BeamSpec[] = beamSpecs(reduce);
    const prevProgress = specs.map(() => 0);
    let bursts: Burst[] = [];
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
      if (!shouldRenderFrame(lastRender, now, FX4_BEAMS_MAX_FPS)) return;
      lastRender = now;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.lineCap = 'round';

      specs.forEach((spec, i) => {
        const progress = beamProgress(spec, now);
        const head = beamHeadPoint(spec, progress, cssW, cssH);
        if (prevProgress[i] < 1 && progress >= 1) {
          bursts.push({ x: head.x, y: cssH - 2, startMs: now, seed: i * 31 + Math.floor(now / 1000), berry: spec.tone === 'berry' });
        }
        prevProgress[i] = progress;
        if (progress <= 0 || !beamVisible(spec, now)) return;
        const tailLen = cssH * 0.34;
        const rad = (spec.angleDeg * Math.PI) / 180;
        const tailX = head.x - Math.sin(rad) * tailLen;
        const tailY = head.y - Math.cos(rad) * tailLen;
        const rgb = spec.tone === 'berry' ? '180, 67, 85' : '92, 148, 196';
        const grad = ctx.createLinearGradient(tailX, tailY, head.x, head.y);
        grad.addColorStop(0, `rgba(${rgb}, 0)`);
        grad.addColorStop(0.75, `rgba(${rgb}, ${spec.opacity * 0.45})`);
        grad.addColorStop(1, `rgba(${rgb}, ${spec.opacity})`);
        ctx.strokeStyle = grad;
        ctx.lineWidth = spec.widthPx;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(head.x, head.y);
        ctx.stroke();
        ctx.fillStyle = `rgba(${rgb}, ${spec.opacity})`;
        ctx.beginPath();
        ctx.arc(head.x, head.y, spec.widthPx * 0.9, 0, Math.PI * 2);
        ctx.fill();
      });

      bursts = bursts.filter(burst => now - burst.startMs <= 760);
      for (const burst of bursts) {
        const age = now - burst.startMs;
        const count = reduce ? 6 : 10;
        const rgb = burst.berry ? '180, 67, 85' : '120, 172, 220';
        for (let i = 0; i < count; i += 1) {
          const state = burstParticleState(
            { x: burst.x, y: burst.y },
            burstParticleVelocity(i, burst.seed, reduce),
            age,
            reduce,
          );
          if (!state) continue;
          ctx.fillStyle = `rgba(${rgb}, ${state.opacity * 0.85})`;
          ctx.beginPath();
          ctx.arc(state.x, state.y, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [inView, reduce, ref]);

  return (
    <div ref={ref} className="fx4-beams" aria-hidden="true">
      <canvas ref={canvasRef} className="fx4-beams-canvas" />
    </div>
  );
}
