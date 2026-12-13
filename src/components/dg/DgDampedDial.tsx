import { useEffect, useRef } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { dgIsScrolling, dgShouldAdvance } from './dgLoop';
import {
  DG_DIAL_START_DEG,
  DG_DIAL_SWEEP_DEG,
  clamp,
  dialAngleForValue,
  dialDamp,
  dialPercent,
  dialValueFromPoint,
} from './dgDial';
import './dg.css';

/**
 * 精密阻尼旋钮（Dinggao 免费 MIT 成品 motion-damped-dial，dinggao.design）：
 * 270° 弧 + 60 根刻度 + 中心百分比读数，角度拖拽 + 指数阻尼。
 *
 * 落站改写（原版是全屏深底演示循环）：
 * - 真控件，不播原版 8 秒自动关键帧：值由调用方控制（0–1），阻尼只做
 *   显示值向目标值的平滑逼近；指针角度换算与阻尼系数照搬原版。
 * - 落在灵动岛展开卡的深色玻璃面上，原版深色配色照搬（画布透明、不填底），
 *   与岛面白字白轨一致；中心读数与原版一致是 0–100%。
 * - 旋钮外层带 data-qz-island-no-swipe（岛手势见该属性会放过拖拽），
 *   role="slider" + 方向键保证键盘可操作（原来 range 能键盘调，不能降级）。
 * - 2D canvas 不可用时调 onUnsupported，调用方回退到原生 range。
 */

const TWO_PI = Math.PI * 2;
const MONO_FONT = "'JetBrains Mono', 'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
const TICK_COUNT = 60;
/** 画布按原版 640×360 演示的表盘比例换算：外圈刻度半径 121 占半宽 126，取 252 作分母留边。 */
const DIAL_SPAN = 252;

export interface DgDampedDialProps {
  /** 0–1；null = 播放器未上报（禁用态，中心显示 --）。 */
  value: number | null;
  disabled?: boolean;
  /** 拖动/键盘每一步：父级写草稿 + 发命令（与原 range onChange 同义）。 */
  onChange: (value: number) => void;
  /** 松手/失焦/键盘抬起：父级清草稿（与原 range commit 同义）。 */
  onCommit: () => void;
  /** 岛的减动效状态：true 时不跑阻尼循环，显示值直接贴目标值。 */
  reduceMotion?: boolean;
  ariaLabel?: string;
  tabIndex?: number;
  /** 2D canvas 不可用时通知调用方回退到原生 range。 */
  onUnsupported?: () => void;
}

function renderDial(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  val: number,
  centerLabel: string,
): void {
  ctx.clearRect(0, 0, width, height);
  const sc = width / DIAL_SPAN;
  const cx = width * 0.5;
  const cy = height * 0.5;

  // 环境光晕（原版，强度随值走）
  const ambient = ctx.createRadialGradient(cx, cy, 20 * sc, cx, cy, 175 * sc);
  ambient.addColorStop(0, `rgba(56, 189, 248, ${(0.09 + val * 0.08).toFixed(3)})`);
  ambient.addColorStop(0.55, 'rgba(37, 99, 235, 0.035)');
  ambient.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = ambient;
  ctx.beginPath();
  ctx.arc(cx, cy, 175 * sc, 0, TWO_PI);
  ctx.fill();

  const startRad = (DG_DIAL_START_DEG * Math.PI) / 180;
  const sweepRad = (DG_DIAL_SWEEP_DEG * Math.PI) / 180;
  const activeRad = dialAngleForValue(val);

  // 60 根径向细刻度（原版）：已扫过的按与值的距离点亮
  const rInner = 98 * sc;
  const rOuterBase = 113 * sc;
  const rOuterMajor = 121 * sc;
  ctx.lineCap = 'round';
  for (let i = 0; i < TICK_COUNT; i++) {
    const frac = i / (TICK_COUNT - 1);
    const ang = startRad + frac * sweepRad;
    const isMajor = i % 5 === 0;
    const rOut = isMajor ? rOuterMajor : rOuterBase;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const x0 = cx + ca * rInner;
    const y0 = cy + sa * rInner;
    const x1 = cx + ca * rOut;
    const y1 = cy + sa * rOut;
    const lit = clamp((val - frac) * 28 + 1, 0, 1);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    if (lit > 0.02) {
      const hot = clamp(1 - Math.abs(frac - val) * 7, 0, 1);
      const rC = Math.round(56 + (186 - 56) * hot);
      const gC = Math.round(189 + (230 - 189) * hot);
      const bC = Math.round(248 + (253 - 248) * hot);
      const alpha = 0.14 + (0.55 + 0.45 * frac + hot * 0.25 - 0.14) * lit;
      if (hot > 0.25) {
        ctx.save();
        ctx.shadowColor = 'rgba(56, 189, 248, 0.75)';
        ctx.shadowBlur = 9 * sc * hot;
        ctx.lineWidth = Math.max(1, (isMajor ? 2.0 : 1.35) * sc);
        ctx.strokeStyle = `rgba(${rC},${gC},${bC},${Math.min(1, alpha).toFixed(3)})`;
        ctx.stroke();
        ctx.restore();
      } else {
        ctx.lineWidth = Math.max(1, (isMajor ? 1.85 : 1.25) * sc);
        ctx.strokeStyle = `rgba(${rC},${gC},${bC},${Math.min(1, alpha).toFixed(3)})`;
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = Math.max(1, (isMajor ? 1.55 : 1.1) * sc);
      ctx.strokeStyle = isMajor ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.14)';
      ctx.stroke();
    }
  }

  // 表盘本体：金属深色径向渐变 + 软阴影（原版）
  const dialR = 82 * sc;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = 28 * sc;
  ctx.shadowOffsetY = 12 * sc;
  const bodyGrad = ctx.createRadialGradient(
    cx - dialR * 0.25, cy - dialR * 0.35, dialR * 0.06,
    cx, cy, dialR,
  );
  bodyGrad.addColorStop(0, '#171b24');
  bodyGrad.addColorStop(0.62, '#0d1017');
  bodyGrad.addColorStop(1, '#07090d');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, dialR, 0, TWO_PI);
  ctx.fill();
  ctx.restore();

  // 1px 镜面内斜角（原版）
  const bevelGrad = ctx.createLinearGradient(cx - dialR, cy - dialR, cx + dialR, cy + dialR);
  bevelGrad.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
  bevelGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.05)');
  bevelGrad.addColorStop(1, 'rgba(56, 189, 248, 0.12)');
  ctx.strokeStyle = bevelGrad;
  ctx.lineWidth = Math.max(1, 1.2 * sc);
  ctx.beginPath();
  ctx.arc(cx, cy, dialR - 0.8 * sc, 0, TWO_PI);
  ctx.stroke();

  // 贴边轨道环 + 天青进度弧（原版）
  const arcR = dialR + 4.5 * sc;
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, startRad, startRad + sweepRad);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = Math.max(1, 2.4 * sc);
  ctx.stroke();
  if (val > 0.004) {
    ctx.save();
    ctx.shadowColor = 'rgba(56, 189, 248, 0.65)';
    ctx.shadowBlur = 12 * sc;
    const arcGrad = ctx.createLinearGradient(
      cx + Math.cos(startRad) * arcR, cy + Math.sin(startRad) * arcR,
      cx + Math.cos(activeRad) * arcR, cy + Math.sin(activeRad) * arcR,
    );
    arcGrad.addColorStop(0, '#2563eb');
    arcGrad.addColorStop(0.55, '#38bdf8');
    arcGrad.addColorStop(1, '#bae6fd');
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startRad, activeRad);
    ctx.strokeStyle = arcGrad;
    ctx.lineWidth = Math.max(1, 2.8 * sc);
    ctx.stroke();
    ctx.restore();
  }

  // 指示点（原版）：内缘亮点 + 光晕
  const dotR = dialR - 11 * sc;
  const dotX = cx + Math.cos(activeRad) * dotR;
  const dotY = cy + Math.sin(activeRad) * dotR;
  const dotGlow = ctx.createRadialGradient(dotX, dotY, 0, dotX, dotY, 16 * sc);
  dotGlow.addColorStop(0, 'rgba(186, 230, 253, 0.95)');
  dotGlow.addColorStop(0.32, 'rgba(56, 189, 248, 0.55)');
  dotGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = dotGlow;
  ctx.beginPath();
  ctx.arc(dotX, dotY, 16 * sc, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(dotX, dotY, Math.max(1, 3.6 * sc), 0, TWO_PI);
  ctx.fill();

  // 中心读数（原版 0–100%；小画布上副标 DAMPING 不可读，略去，文案由 aria 承担）
  ctx.font = `600 ${Math.round(30 * sc)}px ${MONO_FONT}`;
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(centerLabel, cx, cy);
}

export default function DgDampedDial({
  value,
  disabled = false,
  onChange,
  onCommit,
  reduceMotion = false,
  ariaLabel = '音量',
  tabIndex = 0,
  onUnsupported,
}: DgDampedDialProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const valueRef = useRef(value);
  valueRef.current = value;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const reduceMotionRef = useRef(reduceMotion);
  reduceMotionRef.current = reduceMotion;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onUnsupportedRef = useRef(onUnsupported);
  onUnsupportedRef.current = onUnsupported;

  const displayRef = useRef(value ?? 0);
  const targetRef = useRef(value ?? 0);
  const draggingRef = useRef(false);
  // 父级 value 变化时也要把阻尼循环踢起来，否则循环停稳后显示值会滞后。
  const kickRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    kickRef.current?.();
  }, [value]);

  useEffect(() => {
    ensureFxScrollPause();
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return undefined;
    const ctxMaybe = canvas.getContext('2d', { alpha: true });
    if (!ctxMaybe) {
      onUnsupportedRef.current?.();
      return undefined;
    }
    const ctx: CanvasRenderingContext2D = ctxMaybe;

    let width = 2;
    let height = 2;
    let visible = typeof IntersectionObserver === 'undefined';
    let raf = 0;
    let lastMs = performance.now();
    let disposed = false;
    let needsDraw = true;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(2, Math.round(rect.width * dpr));
      height = Math.max(2, Math.round(rect.height * dpr));
      canvas.width = width;
      canvas.height = height;
      needsDraw = true;
    };

    const draw = () => {
      const v = valueRef.current;
      renderDial(ctx, width, height, displayRef.current, v === null ? '--' : `${dialPercent(displayRef.current)}%`);
      needsDraw = false;
    };

    const frame = (now: number) => {
      raf = 0;
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) * 0.001));
      lastMs = now;
      const target = draggingRef.current
        ? targetRef.current
        : (valueRef.current ?? displayRef.current);
      if (dgShouldAdvance({ visible, hidden: document.hidden, scrolling: dgIsScrolling() })) {
        displayRef.current = reduceMotionRef.current
          ? target
          : dialDamp(displayRef.current, target, dt);
        draw();
      }
      const settled = Math.abs(displayRef.current - target) < 0.0005;
      if (!settled || draggingRef.current || needsDraw) {
        if (visible && !document.hidden) raf = window.requestAnimationFrame(frame);
      }
    };
    const kick = () => {
      if (!raf && !disposed) {
        lastMs = performance.now();
        raf = window.requestAnimationFrame(frame);
      }
    };
    kickRef.current = kick;

    resize();
    draw();
    const ro = new ResizeObserver(() => {
      resize();
      draw();
    });
    ro.observe(canvas);
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(entries => {
        visible = entries[0]?.isIntersecting ?? true;
        if (visible) kick();
      });
      io.observe(canvas);
    }
    const onVisibility = () => {
      if (!document.hidden) kick();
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
  }, [reduceMotion]);

  const valueFromEvent = (clientX: number, clientY: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return targetRef.current;
    const rect = canvas.getBoundingClientRect();
    return dialValueFromPoint(clientX, clientY, rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  const stepBy = (deltaPercent: number) => {
    if (disabledRef.current) return;
    const base = valueRef.current ?? displayRef.current;
    const next = clamp(base + deltaPercent / 100, 0, 1);
    targetRef.current = next;
    onChangeRef.current(next);
  };

  const percent = value === null ? 0 : dialPercent(value);

  return (
    <div
      ref={wrapRef}
      className={'dg-dial-wrap' + (disabled ? ' is-disabled' : '')}
      data-qz-island-no-swipe
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={value === null ? '音量未知' : `${percent}%`}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : tabIndex}
      onPointerDown={event => {
        if (disabledRef.current) return;
        draggingRef.current = true;
        const next = valueFromEvent(event.clientX, event.clientY);
        targetRef.current = next;
        onChangeRef.current(next);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (!draggingRef.current || disabledRef.current) return;
        const next = valueFromEvent(event.clientX, event.clientY);
        targetRef.current = next;
        onChangeRef.current(next);
      }}
      onPointerUp={() => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        onCommitRef.current();
      }}
      onPointerCancel={() => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        onCommitRef.current();
      }}
      onKeyDown={event => {
        if (disabledRef.current) return;
        if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
          event.preventDefault();
          stepBy(1);
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
          event.preventDefault();
          stepBy(-1);
        } else if (event.key === 'PageUp') {
          event.preventDefault();
          stepBy(10);
        } else if (event.key === 'PageDown') {
          event.preventDefault();
          stepBy(-10);
        } else if (event.key === 'Home') {
          event.preventDefault();
          targetRef.current = 0;
          onChangeRef.current(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          targetRef.current = 1;
          onChangeRef.current(1);
        }
      }}
      onKeyUp={() => {
        if (!disabledRef.current) onCommitRef.current();
      }}
      onBlur={() => {
        if (!disabledRef.current) onCommitRef.current();
      }}
    >
      <canvas ref={canvasRef} className="dg-dial-canvas" aria-hidden="true" />
    </div>
  );
}
