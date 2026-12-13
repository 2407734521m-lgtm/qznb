import { useEffect, useRef } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { dgIsScrolling, dgShouldAdvance } from './dgLoop';
import './dg.css';

/**
 * 3D 谐振微点波场（Dinggao 免费 MIT 成品 motion-harmonic-wave，dinggao.design）：
 * 22×18 点阵波浪（同心谐波 + 次谐波）随指针激起涟漪：指针处形成磁吸光井，
 * 波峰提亮、带冷蓝景深明暗。只落发现页视觉中心一处。
 *
 * 浅色站适配（原版是 #050608 深底全屏）：canvas 透明、雾效淡出到透明
 * （不再淡入深色）、波谷钢蓝 → 波峰天蓝 → 冰色亮点，垫在浅蓝渐变带上。
 * 首页首屏已有 Iridescence，不叠加、不替换、不碰 Home 首屏背景。
 * 性能：DPR 上限 1.5；窄屏（<480px CSS 宽）跳过每点光晕渐变，只留亮点；
 * 离屏 / 隐藏 / 滚动中暂停绘制。
 * 触屏：点按立即把光井拉到落点（与指针移动等价）；不设 touch-action:none，
 * 滑动仍可滚动页面。
 */

const TWO_PI = Math.PI * 2;
const COLS = 22;
const ROWS = 18;
const TOTAL = COLS * ROWS;
const DURATION_S = 8;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function dampFactor(k: number, dt: number): number {
  return 1 - Math.exp(-k * Math.min(dt, 0.05));
}

export default function HarmonicWaveField() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const baseX = new Float32Array(TOTAL);
    const baseZ = new Float32Array(TOTAL);
    const baseDist = new Float32Array(TOTAL);
    for (let r = 0; r < ROWS; r++) {
      const nz = (r / (ROWS - 1)) * 2 - 1;
      for (let c = 0; c < COLS; c++) {
        const nx = (c / (COLS - 1)) * 2 - 1;
        const idx = r * COLS + c;
        baseX[idx] = nx * 285;
        baseZ[idx] = nz * 230;
        baseDist[idx] = Math.hypot(nx * 1.15, nz * 1.05);
      }
    }

    let width = 2;
    let height = 2;
    let allowHalo = false;
    let phase = 0.2;
    let pointerActive = false;
    let ptrNX = 0;
    let ptrNZ = 0;
    let curPtrNX = 0;
    let curPtrNZ = 0;
    let hoverBlend = 0;
    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let lastMs = performance.now();
    let disposed = false;

    const resize = () => {
      const rect = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(2, Math.round(rect.width * dpr));
      height = Math.max(2, Math.round(rect.height * dpr));
      canvas.width = width;
      canvas.height = height;
      // 窄屏跳过光晕渐变（每帧少几十个 createRadialGradient，保 6 倍节流帧率）。
      allowHalo = rect.width >= 480;
    };

    const renderAt = (dt: number, deterministic: boolean) => {
      if (!deterministic) {
        hoverBlend = lerp(hoverBlend, pointerActive ? 1 : 0, dampFactor(7.0, dt));
        curPtrNX = lerp(curPtrNX, ptrNX, dampFactor(10.0, dt));
        curPtrNZ = lerp(curPtrNZ, ptrNZ, dampFactor(10.0, dt));
      }
      const hAmt = deterministic ? 0 : hoverBlend;

      ctx.clearRect(0, 0, width, height);

      const sc = Math.min(width / 640, height / 360);
      const cx = width * 0.5;
      const cy = height * 0.57;

      const fov = 470 * sc;
      const camDist = 370 * sc;
      const pitch = 0.64 + hAmt * curPtrNZ * 0.08;
      const yaw = hAmt * curPtrNX * 0.14;
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);

      const aLoop = phase * TWO_PI;
      const wellX = curPtrNX * 260;
      const wellZ = curPtrNZ * 200;

      // 由远及近渲染（第 0 行最远），天然景深分层。
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const idx = r * COLS + c;
          const x0 = baseX[idx];
          const z0 = baseZ[idx];
          const dist = baseDist[idx];

          const wPrimary = Math.sin(dist * 4.4 - aLoop * 2.0);
          const wSecondary = 0.32 * Math.cos(x0 * 0.011 + z0 * 0.009 + aLoop * 1.0);
          let y0 = -(wPrimary * 34.0 + wSecondary * 18.0);

          let wellLift = 0;
          if (hAmt > 0.01) {
            const md = Math.hypot(x0 - wellX, z0 - wellZ) / 115;
            wellLift = Math.exp(-md * md * 1.5) * hAmt;
            y0 -= wellLift * 36.0;
          }

          const rx = x0 * cosY + z0 * sinY;
          const rz1 = -x0 * sinY + z0 * cosY;

          const ry = y0 * cosP - rz1 * sinP;
          const rz = y0 * sinP + rz1 * cosP;

          const zDepth = rz * sc + camDist;
          if (zDepth < 40 * sc) continue;

          const persp = fov / zDepth;
          const sx = cx + rx * sc * persp;
          const sy = cy + ry * sc * persp;

          // 雾效：远处点淡出到透明（原版淡入 #050608，浅底上改为淡出）。
          const depthNorm = clamp(1.0 - (zDepth - 140 * sc) / (460 * sc), 0.05, 1.0);
          const fog = Math.pow(depthNorm, 1.45);

          const crest = clamp((-y0 + 36.0) / 80.0 + wellLift * 0.45, 0, 1);
          const dotR = (1.35 + crest * 2.3) * persp * sc;

          if (allowHalo && crest > 0.56 && fog > 0.22) {
            const glowStrength = (crest - 0.56) / 0.44;
            const haloR = dotR * 3.4;
            const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, haloR);
            halo.addColorStop(0, `rgba(56, 189, 248, ${(glowStrength * fog * 0.42).toFixed(3)})`);
            halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(sx, sy, haloR, 0, TWO_PI);
            ctx.fill();
          }

          // 波谷钢蓝 → 波峰天蓝 → 冰色亮点（浅底可读版，原版冰色 #e0f2fe 在浅底上过淡；
          // 基础不透明度 0.20→0.30，波谷色略加深，远处仍由雾效淡出）。
          const rCol = Math.round(lerp(48, 125, Math.pow(crest, 2.2)));
          const gCol = Math.round(lerp(118, 211, Math.pow(crest, 1.3)));
          const bCol = Math.round(lerp(185, 252, crest));
          const alpha = clamp((0.3 + crest * 0.7) * fog, 0.06, 1.0);

          ctx.fillStyle = `rgba(${rCol},${gCol},${bCol},${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(0.7, dotR), 0, TWO_PI);
          ctx.fill();
        }
      }
    };

    const frame = (now: number) => {
      raf = 0;
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) * 0.001));
      lastMs = now;
      if (dgShouldAdvance({ visible, hidden: document.hidden, scrolling: dgIsScrolling() })) {
        phase = (phase + dt / DURATION_S) % 1;
        renderAt(dt, false);
      }
      if (visible && !document.hidden) raf = window.requestAnimationFrame(frame);
    };
    const kick = () => {
      if (!raf) {
        lastMs = performance.now();
        raf = window.requestAnimationFrame(frame);
      }
    };

    const updatePointer = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      ptrNX = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      ptrNZ = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
    };
    const onPointerEnter = (e: PointerEvent) => {
      pointerActive = true;
      updatePointer(e);
    };
    const onPointerMove = (e: PointerEvent) => {
      pointerActive = true;
      updatePointer(e);
    };
    const onPointerDown = (e: PointerEvent) => {
      pointerActive = true;
      updatePointer(e);
    };
    const onPointerLeave = () => {
      pointerActive = false;
    };
    const onPointerUp = () => {
      pointerActive = false;
    };

    resize();
    if (reducedMotion) {
      renderAt(0.016, true);
    } else {
      host.addEventListener('pointerenter', onPointerEnter);
      host.addEventListener('pointermove', onPointerMove);
      host.addEventListener('pointerdown', onPointerDown);
      host.addEventListener('pointerleave', onPointerLeave);
      host.addEventListener('pointerup', onPointerUp);
      kick();
    }

    const ro = new ResizeObserver(() => {
      resize();
      if (reducedMotion) renderAt(0.016, true);
    });
    ro.observe(host);
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(entries => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible && !reducedMotion) kick();
      });
      io.observe(host);
    }
    const onVisibility = () => {
      if (!document.hidden && visible && !reducedMotion) kick();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      if (raf) window.cancelAnimationFrame(raf);
      ro.disconnect();
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      host.removeEventListener('pointerenter', onPointerEnter);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointerleave', onPointerLeave);
      host.removeEventListener('pointerup', onPointerUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="dg-wave-band"
      ref={hostRef}
      role="img"
      aria-label="谐振微点波场：移动指针或点按，波面会泛起涟漪"
    >
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
