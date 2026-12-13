import { useEffect, useRef } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { dgIsScrolling, dgShouldAdvance } from './dgLoop';
import './dg.css';

/**
 * 3D 陀螺仪光学谐振器（Dinggao 免费 MIT 成品 motion-gyro-resonator，dinggao.design）：
 * 纯 Canvas 三轴陀螺环，真实景深遮挡（先画环的后半、再画核心球、最后画环的前半）
 * + 脉冲光流沿轨道跑。只做 ThinkingOrb 的思考态视觉升级，不改状态语义。
 *
 * 浅色站适配（原版是 #040507 深底全屏）：canvas 透明、环线改深蓝/ slate、
 * 脉冲光流改深天蓝、核心球保持蓝渐变（浅底上可读）、光晕淡出到透明。
 * 不跟随指针（思考态小球不需要指针倾斜）；reduced-motion 时只绘一帧静态态。
 * 2D canvas 不可用时由调用方（ThinkingOrb）回退到三颗小球。
 */

const TWO_PI = Math.PI * 2;
const RING_SEGS = 96;
const DURATION_S = 5;

// 浅色适配调色板（原版深底色值见 motion-gyro-resonator.html）。
const PALETTE = {
  ringPrimaryRgb: '37, 99, 235',
  ringSecondaryRgb: '100, 116, 139',
  tickRgb: '2, 132, 199',
  cometFrom: [2, 132, 199] as const,
  cometTo: [147, 197, 253] as const,
  headGlowCore: 'rgba(219, 234, 254, 0.95)',
  headGlowMid: 'rgba(59, 130, 246, 0.45)',
  headGlowEnd: 'rgba(59, 130, 246, 0)',
  haloInner: 'rgba(56, 189, 248, 0.36)',
  haloMid: 'rgba(37, 99, 235, 0.15)',
  coreRim: 'rgba(37, 99, 235, 0.45)',
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface GyroOrbProps {
  /** false = reduced-motion 静态回退：只绘一帧，不跑循环。 */
  animate: boolean;
  /** 2D canvas 不可用时通知调用方回退（ThinkingOrb 回退到三颗小球）。 */
  onUnsupported?: () => void;
}

export default function GyroOrb({ animate, onUnsupported }: GyroOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onUnsupportedRef = useRef(onUnsupported);
  onUnsupportedRef.current = onUnsupported;

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctxMaybe = canvas.getContext('2d', { alpha: true });
    if (!ctxMaybe) {
      onUnsupportedRef.current?.();
      return undefined;
    }
    // 收窄到非空后闭包内直接用（TS 的 narrowing 进不了嵌套函数声明）。
    const ctx: CanvasRenderingContext2D = ctxMaybe;

    const unitCos = new Float32Array(RING_SEGS);
    const unitSin = new Float32Array(RING_SEGS);
    for (let i = 0; i < RING_SEGS; i++) {
      const a = (i / RING_SEGS) * TWO_PI;
      unitCos[i] = Math.cos(a);
      unitSin[i] = Math.sin(a);
    }
    const projX = new Float32Array(RING_SEGS);
    const projY = new Float32Array(RING_SEGS);
    const projZ = new Float32Array(RING_SEGS);

    let width = 2;
    let height = 2;
    let phase = 0.12;
    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let lastMs = performance.now();
    let disposed = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(2, Math.round(rect.width * dpr));
      height = Math.max(2, Math.round(rect.height * dpr));
      canvas.width = width;
      canvas.height = height;
    };

    type Pt = { x: number; y: number; z: number; p: number };
    const tmpPt: Pt = { x: 0, y: 0, z: 0, p: 1 };

    function projectPoint(
      x: number, y: number, z: number,
      rx: number, ry: number, rz: number,
      focal: number, camZ: number, cx: number, cy: number, out: Pt,
    ) {
      const cz = Math.cos(rz);
      const sz = Math.sin(rz);
      const x1 = x * cz - y * sz;
      const y1 = x * sz + y * cz;
      const z1 = z;
      const cxr = Math.cos(rx);
      const sxr = Math.sin(rx);
      const y2 = y1 * cxr - z1 * sxr;
      const z2 = y1 * sxr + z1 * cxr;
      const cyr = Math.cos(ry);
      const syr = Math.sin(ry);
      const x3 = x1 * cyr + z2 * syr;
      const z3 = -x1 * syr + z2 * cyr;
      const persp = focal / Math.max(z3 + camZ, 60);
      out.x = cx + x3 * persp;
      out.y = cy + y2 * persp;
      out.z = z3;
      out.p = persp;
    }

    function drawRingPass(
      passFront: boolean, radius: number,
      rx: number, ry: number, rz: number,
      focal: number, camZ: number, cx: number, cy: number,
      sc: number, pulseAngle: number, isPrimary: boolean,
    ) {
      for (let i = 0; i < RING_SEGS; i++) {
        projectPoint(unitCos[i] * radius, unitSin[i] * radius, 0, rx, ry, rz, focal, camZ, cx, cy, tmpPt);
        projX[i] = tmpPt.x;
        projY[i] = tmpPt.y;
        projZ[i] = tmpPt.z;
      }

      for (let i = 0; i < RING_SEGS; i++) {
        const ni = (i + 1) % RING_SEGS;
        const zMid = (projZ[i] + projZ[ni]) * 0.5;
        if (passFront ? zMid > 0 : zMid <= 0) continue;

        const depthAlpha = clamp(0.45 - (zMid / (radius * 2.2)) * 0.35, 0.1, 0.78);
        ctx.beginPath();
        ctx.moveTo(projX[i], projY[i]);
        ctx.lineTo(projX[ni], projY[ni]);
        // 小画布线宽下限 1 设备 px：56px 画布上 sc≈0.175，原版 1.35*sc≈0.24px 的线会淡到看不见。
        ctx.lineWidth = Math.max(1, (isPrimary ? 1.35 : 1.05) * sc);
        ctx.strokeStyle = isPrimary
          ? `rgba(${PALETTE.ringPrimaryRgb}, ${(depthAlpha * 0.85).toFixed(3)})`
          : `rgba(${PALETTE.ringSecondaryRgb}, ${(depthAlpha * 0.8).toFixed(3)})`;
        ctx.stroke();

        if (isPrimary && i % 4 === 0) {
          const tx = projX[i] - cx;
          const ty = projY[i] - cy;
          const tl = Math.hypot(tx, ty) || 1;
          const tickLen = (i % 12 === 0 ? 7.5 : 4.0) * sc;
          ctx.beginPath();
          ctx.moveTo(projX[i], projY[i]);
          ctx.lineTo(projX[i] + (tx / tl) * tickLen, projY[i] + (ty / tl) * tickLen);
          ctx.lineWidth = Math.max(1, 1.0 * sc);
          ctx.strokeStyle = `rgba(${PALETTE.tickRgb}, ${(depthAlpha * 0.9).toFixed(3)})`;
          ctx.stroke();
        }
      }

      // 脉冲光流：18 段拖尾彗星沿轨道跑，头亮尾暗。
      const trailCount = 18;
      const trailArc = 0.72;
      ctx.lineCap = 'round';
      for (let k = 0; k < trailCount; k++) {
        const f0 = k / trailCount;
        const f1 = (k + 1) / trailCount;
        const a0 = pulseAngle - f0 * trailArc;
        const a1 = pulseAngle - f1 * trailArc;

        projectPoint(Math.cos(a0) * radius, Math.sin(a0) * radius, 0, rx, ry, rz, focal, camZ, cx, cy, tmpPt);
        const x0 = tmpPt.x;
        const y0 = tmpPt.y;
        const z0 = tmpPt.z;
        projectPoint(Math.cos(a1) * radius, Math.sin(a1) * radius, 0, rx, ry, rz, focal, camZ, cx, cy, tmpPt);
        const x1 = tmpPt.x;
        const y1 = tmpPt.y;
        const z1 = tmpPt.z;

        const zMid = (z0 + z1) * 0.5;
        if (passFront ? zMid > 0 : zMid <= 0) continue;

        const intensity = Math.pow(1 - f0, 2.0);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.lineWidth = Math.max(1, (1.2 + 2.4 * intensity) * sc);
        const rC = Math.round(lerp(PALETTE.cometFrom[0], PALETTE.cometTo[0], intensity * intensity));
        const gC = Math.round(lerp(PALETTE.cometFrom[1], PALETTE.cometTo[1], intensity * intensity));
        const bC = Math.round(lerp(PALETTE.cometFrom[2], PALETTE.cometTo[2], intensity * intensity));
        ctx.strokeStyle = `rgba(${rC},${gC},${bC},${(intensity * 0.95).toFixed(3)})`;
        ctx.stroke();

        if (k === 0) {
          const headGlow = ctx.createRadialGradient(x0, y0, 0, x0, y0, 12 * sc);
          headGlow.addColorStop(0, PALETTE.headGlowCore);
          headGlow.addColorStop(0.4, PALETTE.headGlowMid);
          headGlow.addColorStop(1, PALETTE.headGlowEnd);
          ctx.fillStyle = headGlow;
          ctx.beginPath();
          ctx.arc(x0, y0, 12 * sc, 0, TWO_PI);
          ctx.fill();
        }
      }
    }

    function renderAt() {
      ctx.clearRect(0, 0, width, height);
      const sc = width / 640;
      const cx = width * 0.5;
      const cy = height * 0.5;
      const focal = 520 * sc;
      const camZ = 440 * sc;
      const a = phase * TWO_PI;

      const r1 = 126 * sc;
      const r2 = 104 * sc;
      const r3 = 82 * sc;

      const rings = [
        { r: r1, rx: 1.12, ry: 0.25 + a * 1.0, rz: 0.18, pulse: a * 2.0, primary: true },
        { r: r2, rx: -0.78 + a * 1.0, ry: 0.92, rz: -0.45, pulse: -a * 2.0 + 1.2, primary: false },
        { r: r3, rx: 0.52, ry: -0.65 + a * 1.0, rz: 1.05, pulse: a * 3.0 + 2.4, primary: false },
      ];

      for (let i = 0; i < 3; i++) {
        const rg = rings[i];
        drawRingPass(false, rg.r, rg.rx, rg.ry, rg.rz, focal, camZ, cx, cy, sc, rg.pulse, rg.primary);
      }

      const coreR = 26 * sc;
      const coreHalo = ctx.createRadialGradient(cx, cy, coreR * 0.2, cx, cy, coreR * 3.4);
      coreHalo.addColorStop(0, PALETTE.haloInner);
      coreHalo.addColorStop(0.45, PALETTE.haloMid);
      coreHalo.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = coreHalo;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 3.4, 0, TWO_PI);
      ctx.fill();

      const sphereGrad = ctx.createRadialGradient(
        cx - coreR * 0.34, cy - coreR * 0.34, coreR * 0.08,
        cx, cy, coreR,
      );
      sphereGrad.addColorStop(0, '#e0f2fe');
      sphereGrad.addColorStop(0.32, '#38bdf8');
      sphereGrad.addColorStop(0.75, '#2563eb');
      sphereGrad.addColorStop(1, '#0c1836');
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, TWO_PI);
      ctx.fill();

      ctx.strokeStyle = PALETTE.coreRim;
      ctx.lineWidth = Math.max(1, 1.0 * sc);
      ctx.stroke();

      for (let i = 0; i < 3; i++) {
        const rg = rings[i];
        drawRingPass(true, rg.r, rg.rx, rg.ry, rg.rz, focal, camZ, cx, cy, sc, rg.pulse, rg.primary);
      }
    }

    const frame = (now: number) => {
      raf = 0;
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) * 0.001));
      lastMs = now;
      if (dgShouldAdvance({ visible, hidden: document.hidden, scrolling: dgIsScrolling() })) {
        phase = (phase + dt / DURATION_S) % 1;
        renderAt();
      }
      if (visible && !document.hidden) raf = window.requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf) {
        lastMs = performance.now();
        raf = window.requestAnimationFrame(frame);
      }
    };

    resize();
    if (animate) {
      kick();
    } else {
      renderAt();
    }

    const ro = new ResizeObserver(() => {
      resize();
      renderAt();
    });
    ro.observe(canvas);
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(entries => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible && animate) kick();
      });
      io.observe(canvas);
    }
    const onVisibility = () => {
      if (!document.hidden && visible && animate) kick();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      if (raf) window.cancelAnimationFrame(raf);
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animate]);

  return <canvas ref={canvasRef} className="dg-gyro-canvas" aria-hidden="true" />;
}
