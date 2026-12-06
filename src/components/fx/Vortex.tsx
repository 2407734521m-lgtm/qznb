import './fx2.css';
import { ensureFxScrollPause } from './scrollPause';
import { useEffect, useRef } from 'react';

/**
 * 漩涡星云（Vortex）：思路借鉴 Aceternity Vortex（免费层），自研 canvas 实现。
 * Login 首屏唯一重效果：粒子绕中心螺旋流动成星云漩涡，真动态实现（不切静态版）。
 * 与 Login 原 Aurora+Beams 二选一：漩涡为主，login-flow 静态底色保留；
 * 登录卡为全屏纸面（固定背景层会被纸面盖住，fx4 CRTWarp 同因嵌卡内），
 * 本层嵌在卡内 z0：CRT 纸面纹理之上、电流边框与表单之下。
 * 有自定义壁纸时页面不挂本组件（壁纸优先）。性能预算：DPR 上限 1.25、
 * 粒子上限（桌面 ≤260 / 触屏 ≤160）、30fps 上限、切后台暂停、
 * 输入聚焦时降至 15fps 保表单流畅。粒子层 fixed 全屏、pointer-events none。
 * reduced-motion：慢速低粒子（弱动态）。
 */

export const VORTEX_MAX_DPR = 1.25;
export const VORTEX_FPS = 30;
export const VORTEX_FPS_FOCUSED = 15;
export const VORTEX_MAX_PARTICLES = 260;
export const VORTEX_MAX_PARTICLES_COARSE = 160;

export function capDprVortex(dpr: number): number {
  if (!Number.isFinite(dpr) || dpr <= 0) return 1;
  return Math.min(dpr, VORTEX_MAX_DPR);
}

/** 粒子数：按面积估算后钳制上限；reduced 再减半。 */
export function vortexParticleCount(width: number, height: number, coarsePointer: boolean, reducedMotion: boolean): number {
  const area = Math.max(0, width) * Math.max(0, height);
  const byArea = Math.round(area / 2400);
  const cap = coarsePointer ? VORTEX_MAX_PARTICLES_COARSE : VORTEX_MAX_PARTICLES;
  const count = Math.min(cap, Math.max(40, byArea));
  return reducedMotion ? Math.round(count / 2) : count;
}

export type VortexParticle = { angle: number; radius: number; speed: number; size: number; hue: number };

export const VORTEX_HUES = [348, 322, 214, 36, 196, 268] as const;

/** 粒子步进：角速度随半径减小（内圈快）、半径缓慢呼吸；纯函数返回新粒子。 */
export function vortexStep(particle: VortexParticle, dtSec: number, tSec: number, speedScale: number): VortexParticle {
  if (!Number.isFinite(dtSec) || dtSec <= 0) return particle;
  const angular = particle.speed * (140 / (particle.radius + 60)) * speedScale;
  const radius = particle.radius + Math.sin(tSec * 0.4 + particle.angle * 2) * 6 * dtSec * speedScale;
  return {
    ...particle,
    angle: particle.angle + angular * dtSec,
    radius: Math.min(620, Math.max(14, radius)),
  };
}

export type VortexGateState = { hidden: boolean; scrolling: boolean };

export function vortexShouldAnimate(state: VortexGateState): boolean {
  return !state.hidden && !state.scrolling;
}

/** 登录背景二选一：无自定义壁纸才挂漩涡（壁纸优先）。 */
export function vortexActiveFor(hasCustomBackground: boolean): boolean {
  return !hasCustomBackground;
}

export function vortexPace(reducedMotion: boolean, inputFocused: boolean): { fps: number; speedScale: number } {
  return {
    fps: inputFocused ? VORTEX_FPS_FOCUSED : VORTEX_FPS,
    speedScale: reducedMotion ? 0.3 : 1,
  };
}

function makeParticles(count: number, maxRadius: number): VortexParticle[] {
  const particles: VortexParticle[] = [];
  for (let i = 0; i < count; i += 1) {
    const seed = (i * 2654435761) % 1000 / 1000;
    const seed2 = (i * 40503) % 1000 / 1000;
    particles.push({
      angle: seed * Math.PI * 2,
      radius: 20 + seed2 * maxRadius,
      speed: 0.5 + seed * 0.9,
      size: 1.3 + seed2 * 2.4,
      hue: VORTEX_HUES[i % VORTEX_HUES.length],
    });
  }
  return particles;
}

export default function Vortex() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    ensureFxScrollPause();
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;

    let raf = 0;
    let lastDraw = 0;
    let startAt = 0;
    let width = 0;
    let height = 0;
    let inputFocused = false;
    let particles: VortexParticle[] = [];
    // 中心柔光离屏缓存：resize 时画一次，每帧 drawImage 贴回，省逐帧渐变填充
    let coreCache: HTMLCanvasElement | null = null;

    const resize = () => {
      const dpr = capDprVortex(window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const maxRadius = Math.hypot(width, height) / 2;
      particles = makeParticles(vortexParticleCount(width, height, coarsePointer, reducedMotion), maxRadius);
      coreCache = document.createElement('canvas');
      coreCache.width = canvas.width;
      coreCache.height = canvas.height;
      const coreCtx = coreCache.getContext('2d');
      if (coreCtx) {
        coreCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const core = coreCtx.createRadialGradient(width / 2, height * 0.42, 0, width / 2, height * 0.42, Math.min(width, height) * 0.42);
        core.addColorStop(0, 'hsla(348, 52%, 82%, 0.20)');
        core.addColorStop(0.6, 'hsla(214, 48%, 86%, 0.10)');
        core.addColorStop(1, 'hsla(214, 48%, 88%, 0)');
        coreCtx.fillStyle = core;
        coreCtx.fillRect(0, 0, width, height);
      }
    };

    const draw = (now: number) => {
      raf = window.requestAnimationFrame(draw);
      if (!vortexShouldAnimate({
        hidden: document.hidden,
        scrolling: document.documentElement.classList.contains('fx-scrolling'),
      })) { lastDraw = now; return; }
      const pace = vortexPace(reducedMotion, inputFocused);
      if (now - lastDraw < 1000 / pace.fps) return;
      const dt = Math.min(0.05, (now - lastDraw) / 1000 || 0.016);
      lastDraw = now;
      if (!startAt) startAt = now;
      const t = (now - startAt) / 1000;
      const cx = width / 2;
      const cy = height * 0.42;
      ctx.clearRect(0, 0, width, height);
      // 中心柔光：给漩涡一个可读的核（极淡，不抢表单）；离屏缓存贴回
      if (coreCache) ctx.drawImage(coreCache, 0, 0, width, height);
      particles = particles.map(particle => vortexStep(particle, dt, t, pace.speedScale));
      const maxR = Math.hypot(width, height) / 2 + 1;
      // 按色相批处理：每色一笔拖尾 + 一笔粒子头，省逐粒子状态切换
      VORTEX_HUES.forEach(hue => {
        ctx.beginPath();
        particles.forEach(particle => {
          if (particle.hue !== hue) return;
          const x = cx + Math.cos(particle.angle) * particle.radius;
          const y = cy + Math.sin(particle.angle) * particle.radius * 0.62;
          const trailAngle = particle.angle - 0.16 * pace.speedScale;
          const tx = cx + Math.cos(trailAngle) * particle.radius;
          const ty = cy + Math.sin(trailAngle) * particle.radius * 0.62;
          ctx.moveTo(tx, ty);
          ctx.lineTo(x, y);
        });
        ctx.strokeStyle = `hsla(${hue}, 52%, 58%, 0.34)`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.beginPath();
        particles.forEach(particle => {
          if (particle.hue !== hue) return;
          const x = cx + Math.cos(particle.angle) * particle.radius;
          const y = cy + Math.sin(particle.angle) * particle.radius * 0.62;
          const depth = 1 - particle.radius / maxR;
          ctx.moveTo(x + particle.size * (0.85 + depth * 0.9), y);
          ctx.arc(x, y, particle.size * (0.85 + depth * 0.9), 0, Math.PI * 2);
        });
        ctx.fillStyle = `hsla(${hue}, 54%, 56%, 0.55)`;
        ctx.fill();
      });
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      inputFocused = Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'));
    };
    const onFocusOut = () => { inputFocused = false; };

    resize();
    raf = window.requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      window.removeEventListener('resize', resize);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return <canvas ref={canvasRef} className="fx2-vortex" aria-hidden="true" />;
}
