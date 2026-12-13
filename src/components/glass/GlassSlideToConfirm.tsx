import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import './glass.css';

/**
 * 样式说明：`.glass-slide-*` 在 glass.css 里不存在（glass.css 只到第一批
 * + Carousel 段），且任务要求不动 glass.css，所以本文件把轨道/床/填充/
 * 文案/拇指/状态的 CSS 就地写在文件内、挂载时一次性注入
 * `<style id="glass-slide-inline-style">`（原库本件就有
 * onMounted(installGlassStyles) 的同款做法）。数值逐字抄原库模板
 * （见规格 §3.5）：拇指白圆盘 + 双层阴影、床黑 6% 底、REST 裁剪
 * inset(8px 0 round 999px)、焦点 ring-2 #3291FF、禁用 opacity .4。
 * 注意：fillClassName 默认 'bg-[#3291FF] text-white' 是原库的 Tailwind
 * 写法，本站无 Tailwind、这两个 class 在此不生效；填充蓝 #3291FF 与
 * 成功白字由下面的 .glass-slide-fill CSS 直接给，调用方传自定义
 * fillClassName 时须是本站真实存在的 class。
 */
const GLASS_SLIDE_STYLE_ID = 'glass-slide-inline-style';
const GLASS_SLIDE_CSS = `
.glass-slide { position: relative; display: block; width: 100%; border-radius: 999px; font-weight: 500; white-space: nowrap; color: #525252; outline: none; user-select: none; cursor: grab; touch-action: pan-y; -webkit-tap-highlight-color: transparent; }
.glass-slide:focus-visible { outline: 2px solid #3291ff; outline-offset: 2px; }
.glass-slide.is-disabled { opacity: .4; cursor: not-allowed; }
.glass-slide-track { position: relative; width: 100%; border-radius: 999px; }
.glass-slide-bed { position: absolute; left: 0; right: 0; top: -8px; bottom: -8px; border-radius: 999px; background: rgb(0 0 0 / .06); clip-path: inset(8px 0 round 999px); }
.glass-slide-fill { position: absolute; left: 0; top: 0; bottom: 0; overflow: hidden; border-radius: 999px; background: #3291ff; color: #fff; }
.glass-slide-fill-copy { position: absolute; top: 0; bottom: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; white-space: nowrap; color: #fff; pointer-events: none; }
.glass-slide-label { position: absolute; top: 0; bottom: 0; right: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; padding: 0 8px; pointer-events: none; }
.glass-slide.is-failed .glass-slide-label { color: #dc2626; }
.glass-slide-label.is-shimmer { color: transparent; background: linear-gradient(90deg, #a3a3a3 0%, #a3a3a3 40%, #000 50%, #a3a3a3 60%, #a3a3a3 100%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; animation: glass-slide-shimmer 2s linear infinite; }
@keyframes glass-slide-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.glass-slide-thumb { position: absolute; top: 4px; left: 4px; z-index: 2; display: flex; align-items: center; justify-content: center; border: 0; border-radius: 50%; padding: 0; background: #fff; color: #171717; box-shadow: 0 1px 2px rgb(0 0 0 / .14), 0 3px 8px rgb(0 0 0 / .12); cursor: grab; transition: transform .18s ease, background-color .15s; }
.glass-slide-thumb svg { width: var(--glass-slide-icon, 18px); height: var(--glass-slide-icon, 18px); flex-shrink: 0; }
.glass-slide-thumb:active { cursor: grabbing; }
.glass-slide-thumb.is-dragging { -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px); cursor: grabbing; }
.glass-slide-thumb:focus-visible { outline: 2px solid #3291ff; outline-offset: 2px; }
.glass-slide-thumb:disabled { cursor: not-allowed; }
.glass-slide-spin { animation: glass-slide-spin .8s linear infinite; }
@keyframes glass-slide-spin { to { transform: rotate(360deg); } }
.glass-slide-status { position: absolute; top: 0; right: 100%; height: 100%; display: flex; align-items: center; padding-right: 12px; color: #171717; pointer-events: none; }
.glass-slide.is-idle:not(.is-failed) .glass-slide-status { display: none; }
.glass-slide-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (prefers-color-scheme: dark) {
  .glass-slide { color: #d4d4d4; }
  .glass-slide-bed { background: rgb(255 255 255 / .1); }
  .glass-slide-status { color: #fff; }
  .glass-slide.is-failed .glass-slide-label { color: #f87171; }
  .glass-slide-label.is-shimmer { background: linear-gradient(90deg, #737373 0%, #737373 40%, #fff 50%, #737373 60%, #737373 100%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; }
}
@media (prefers-reduced-motion: reduce) {
  .glass-slide-label.is-shimmer { animation: none; color: #a3a3a3; background: none; -webkit-background-clip: unset; background-clip: unset; }
  .glass-slide-spin { animation-duration: 1.6s; }
}
`;

function ensureGlassSlideStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(GLASS_SLIDE_STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = GLASS_SLIDE_STYLE_ID;
  el.textContent = GLASS_SLIDE_CSS;
  document.head.appendChild(el);
}

/**
 * GlassSlideToConfirm（原库 GlassSlideToConfirm.vue 的 React 版）。
 *
 * 原库逐字参数：threshold 默认 0.9；尺寸 sm/md/lg/xl（拇指 32/40/48/88，
 * 轨高 40/48/56/96）；FLICK（松手时最近 80ms 平均前向速度 ≥0.6 px/ms
 * 且 way ≥ 0.5 即确认）；键盘 Arrow ±0.1、PageUp/Down ±0.25、Home 0 /
 * End 1、Space/Enter 按住 0.9s 匀速滑到终点；hint 每 4200ms 轻推；
 * 状态 idle → pending → success；pending 中 onConfirm 抛错/拒绝 →
 * 回 idle 且 failed（label 换 errorLabel，红色）；success 且
 * resetAfter > 0 → 计时后回 idle；reset() 由 ref 暴露。
 *
 * CSS 近似降档：真 WebGL 透镜（折射/色散/放大/霜化/rim 镜像）不做，
 * 拇指保持白圆盘 + 阴影，拖动时给拇指一个轻霜 backdrop-filter: blur(4px)；
 * 填充尾巴液滴桥与轨道膜 path 裁剪改为普通圆角色块跟随；shimmer 改为
 * 纯 CSS 文字渐变扫过（2s 周期）；拇指速度拉伸与落地压扁缺省不做；
 * `mirror` prop 保留签名、视觉无操作（只留 MARK_GLOW 白光晕）。
 *
 * ⚠️ 与站内现有 SlideToConfirm 的语义差（回报里单列）：
 * 旧件阈值 0.92（SLIDE_CONFIRM_THRESHOLD）、键盘每步 0.25、无甩动确认、
 * 无 hint 轻推、无 pending/success 状态（只执行一次靠 createSlideConfirmOnce）。
 * 本组件默认阈值 0.9、键盘步 0.1、带 FLICK 与 hint；dialog.tsx 的
 * slide-confirm 入口传 threshold={0.92}，保留旧件 92% 的确认门；
 * 只执行一次由内部 fired 守门承担（与 createSlideConfirmOnce 同语义）。
 */

export type GlassSlideState = 'idle' | 'pending' | 'success';
export type GlassSlideSize = 'sm' | 'md' | 'lg' | 'xl';

export const SLIDE_FLICK_SPEED_PX_PER_MS = 0.6;
export const SLIDE_FLICK_FROM = 0.5;
export const SLIDE_FLICK_WINDOW_MS = 80;
export const SLIDE_HINT_EVERY_MS = 4200;
export const SLIDE_HOLD_SECONDS = 0.9;

/** 甩动确认：最近 80ms 平均前向速度 ≥0.6 px/ms 且 way ≥ 0.5。 */
export function slideFlickConfirmed(
  samples: readonly (readonly [number, number])[],
  way: number,
): boolean {
  if (samples.length < 2 || way < SLIDE_FLICK_FROM) return false;
  const [endT, endX] = samples[samples.length - 1];
  const windowStart = endT - SLIDE_FLICK_WINDOW_MS;
  let startX = endX;
  let startT = endT;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    if (samples[i][0] >= windowStart) { startX = samples[i][1]; startT = samples[i][0]; }
    else break;
  }
  const dt = endT - startT;
  if (dt <= 0) return false;
  return (endX - startX) / dt >= SLIDE_FLICK_SPEED_PX_PER_MS;
}

export interface GlassSlideToConfirmProps {
  label?: string;
  onConfirm?: () => unknown;
  onConfirmError?: (error: unknown) => void;
  pendingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  confirmedLabel?: string;
  threshold?: number;
  resetAfter?: number;
  hint?: boolean;
  shimmer?: boolean;
  size?: GlassSlideSize;
  fillClassName?: string;
  fill?: boolean;
  /** rim 镜像轨道周围页面：CSS 下视觉无操作，保留签名。 */
  mirror?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
}

export interface GlassSlideToConfirmHandle {
  reset: () => void;
}

const SIZE_MAP: Record<GlassSlideSize, { track: number; thumb: number; font: number; icon: number; labelOffset: number }> = {
  // labelOffset：文案左偏移（原库 sizes 的 label 列：sm left-10 / md left-12 / lg left-14 / xl left-24）。
  sm: { track: 40, thumb: 32, font: 13, icon: 16, labelOffset: 40 },
  md: { track: 48, thumb: 40, font: 14, icon: 18, labelOffset: 48 },
  lg: { track: 56, thumb: 48, font: 15, icon: 20, labelOffset: 56 },
  xl: { track: 96, thumb: 88, font: 20, icon: 32, labelOffset: 96 },
};

const GlassSlideToConfirm = forwardRef<GlassSlideToConfirmHandle, GlassSlideToConfirmProps>(function GlassSlideToConfirm(
  {
    label = '滑动确认',
    onConfirm,
    onConfirmError,
    pendingLabel,
    successLabel,
    errorLabel,
    confirmedLabel,
    threshold = 0.9,
    resetAfter = 0,
    hint = true,
    shimmer = true,
    size = 'md',
    fillClassName = 'bg-[#3291FF] text-white',
    fill = true,
    mirror = false,
    disabled = false,
    icon,
  }: GlassSlideToConfirmProps,
  ref,
) {
  const reduce = useReducedMotion();
  const dims = SIZE_MAP[size];
  const [state, setState] = useState<GlassSlideState>('idle');
  const [failed, setFailed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [nudging, setNudging] = useState(false);
  // 轨道实宽（px）：填充里的 copy 文案靠它与文案对齐，resize 时重测。
  const [trackWidth, setTrackWidth] = useState(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLButtonElement | null>(null);
  const travelRef = useRef(0);
  const grabRef = useRef(0);
  const trailRef = useRef<readonly (readonly [number, number])[]>([]);
  const firedRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef(0);
  const resetTimerRef = useRef<number | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const locked = state !== 'idle';
  const usable = !locked && !disabled;

  useEffect(() => {
    ensureGlassSlideStyle();
  }, []);

  useImperativeHandle(ref, () => ({
    reset() {
      if (stateRef.current === 'pending') return;
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
      setState('idle');
      setFailed(false);
      setProgress(0);
      firedRef.current = false;
    },
  }), []);

  useEffect(() => () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
  }, []);

  function measureTravel(): number {
    const track = trackRef.current;
    if (!track) return 0;
    // 原库 travel = W - h（轨道宽 − 轨道高）：拇指左右各留 4px 内嵌，
    // 终点时拇指右缘距轨道右缘也是 4px。旧代码 W - d - 4 多算 4px，
    // 拇指到终点会贴住轨道右缘、超出内嵌。
    const travel = Math.max(0, track.clientWidth - dims.track);
    setTrackWidth(track.clientWidth);
    travelRef.current = travel;
    return travel;
  }

  useEffect(() => {
    measureTravel();
    window.addEventListener('resize', measureTravel);
    return () => window.removeEventListener('resize', measureTravel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  // 闲置轻推 hint：每 4200ms 检查一次，未触摸、可用、未拖动、可见、
  // 非 reduced-motion、页面未隐藏时，给拇指一个轻推（CSS 过渡推回）。
  useEffect(() => {
    if (!hint || reduce) return undefined;
    const timer = window.setInterval(() => {
      if (touched || !usable || dragging) return;
      if (document.hidden) return;
      setNudging(true);
      setProgress(0.12);
      window.setTimeout(() => {
        setProgress(0);
        setNudging(false);
      }, 420);
    }, SLIDE_HINT_EVERY_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint, reduce, touched, usable, dragging]);

  async function run() {
    if (firedRef.current) return;
    firedRef.current = true;
    setTouched(true);
    setFailed(false);
    setState('pending');
    setProgress(1);
    try {
      await onConfirm?.();
      setState('success');
      if (resetAfter > 0) {
        resetTimerRef.current = window.setTimeout(() => {
          setState('idle');
          setFailed(false);
          setProgress(0);
          firedRef.current = false;
        }, resetAfter);
      }
    } catch (error) {
      firedRef.current = false;
      setState('idle');
      setFailed(true);
      setProgress(0);
      onConfirmError?.(error);
    }
  }

  function commitIfNeeded(way: number) {
    if (way >= threshold || slideFlickConfirmed(trailRef.current, way)) {
      void run();
    } else {
      setProgress(0);
    }
  }

  function handleThumbPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!usable) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const travel = measureTravel();
    if (travel <= 0) return;
    // 只拇指能启动滑动：落点须在拇指左右各 ±10px 内。
    const thumbRect = thumbRef.current!.getBoundingClientRect();
    if (event.clientX < thumbRect.left - 10 || event.clientX > thumbRect.right + 10) return;
    setTouched(true);
    grabRef.current = event.clientX - thumbRect.left;
    trailRef.current = [[performance.now(), event.clientX]];
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 抓不住时忽略。
    }
  }

  function handleThumbPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!dragging) return;
    const travel = travelRef.current;
    if (travel <= 0) return;
    const trackRect = trackRef.current!.getBoundingClientRect();
    const pad = (dims.track - dims.thumb) / 2;
    let dragGoal = event.clientX - trackRect.left - grabRef.current - pad;
    // 橡皮筋：越过起点后越推越不动；终点硬停（确认由 commit 处理）。
    if (dragGoal < 0) {
      dragGoal = (pad * dragGoal) / (dims.thumb / 2 - dragGoal);
    } else if (dragGoal > travel) {
      dragGoal = travel;
    }
    const now = performance.now();
    trailRef.current = [...trailRef.current.filter(([t]) => now - t <= SLIDE_FLICK_WINDOW_MS * 2), [now, event.clientX] as const];
    const way = Math.min(1, Math.max(0, dragGoal / travel));
    setProgress(way);
    // 拖到终点不等松手立即确认（防 pointerup 丢在系统手势/窗外）。
    if (dragGoal >= travel) {
      setDragging(false);
      void run();
    }
  }

  function handleThumbPointerUp() {
    if (!dragging) return;
    setDragging(false);
    // 松手那一下 state 未必已刷新，直接从 DOM 量拇指位置再算一次。
    const track = trackRef.current;
    const thumb = thumbRef.current;
    let way = progress;
    if (track && thumb) {
      const trackRect = track.getBoundingClientRect();
      const thumbRect = thumb.getBoundingClientRect();
      // 拇指静止左缘 = pad（(h - d) / 2 = 4px），行程 = W - h。
      const pad = (dims.track - dims.thumb) / 2;
      const max = Math.max(1, trackRect.width - dims.track);
      way = Math.min(1, Math.max(0, (thumbRect.left - trackRect.left - pad) / max));
    }
    commitIfNeeded(way);
  }

  function handleThumbPointerCancel() {
    if (!dragging) return;
    setDragging(false);
    setProgress(0);
  }

  function cancelHold() {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }

  function handleThumbKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (!usable) return;
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(1, progress + 0.1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(0, progress - 0.1);
    else if (event.key === 'PageUp') next = Math.min(1, progress + 0.25);
    else if (event.key === 'PageDown') next = Math.max(0, progress - 0.25);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = 1;
    else if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      // Space/Enter 按住 0.9s 匀速滑到终点，松开即停。
      event.preventDefault();
      setTouched(true);
      holdStartRef.current = performance.now();
      const from = progress;
      const step = () => {
        const elapsed = (performance.now() - holdStartRef.current) / 1000;
        const p = Math.min(1, from + (elapsed / SLIDE_HOLD_SECONDS) * (1 - from));
        setProgress(p);
        if (p >= 1) {
          holdTimerRef.current = null;
          void run();
          return;
        }
        holdTimerRef.current = window.setTimeout(step, 16);
      };
      holdTimerRef.current = window.setTimeout(step, 16);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    setTouched(true);
    setProgress(next);
    // 原库键盘口径：只有到 1（keyValue ≥ 0.999）才确认；方向键走到
    // threshold（0.9）不确认。旧代码 next ≥ threshold 就跑，方向键
    // 按到 0.9 会提前确认，与原库不符。
    if (next >= 0.999) void run();
  }

  function handleThumbKeyUp(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === ' ' || event.key === 'Enter') cancelHold();
  }

  function handleThumbBlur() {
    cancelHold();
  }

  // 原库 text / statusText：失败时文案位显示 errorLabel（红色）；播报用的
  // statusText 只在 pending/success 有值，idle/failed 为 ''（aria-valuetext
  // 与 sr-only 播报都以它为准，idle 不播报 label）。
  const labelText = failed ? (errorLabel ?? label) : label;
  const statusText = state === 'pending'
    ? (pendingLabel ?? '确认中…')
    : state === 'success'
      ? (successLabel ?? confirmedLabel ?? '已确认')
      : failed
        ? (errorLabel ?? '')
        : '';
  const thumbX = progress * travelRef.current;
  const showFill = fill && progress > 0;
  const fillWidth = showFill ? `${Math.round(progress * 100)}%` : '0%';
  const labelFade = (1 - 0.7 * progress);

  return (
    <div
      className={`glass-slide${state === 'idle' ? ' is-idle' : ` is-${state}`}${failed ? ' is-failed' : ''}${disabled ? ' is-disabled' : ''}`}
      data-glass-mirror={mirror ? 'true' : undefined}
    >
      <div
        ref={trackRef}
        className="glass-slide-track"
        style={{ height: dims.track, fontSize: dims.font }}
        aria-hidden="true"
      >
        <div className="glass-slide-bed" aria-hidden="true" />
        {showFill && (
          <div
            className={`glass-slide-fill ${fillClassName}`}
            style={{ width: fillWidth }}
            aria-hidden="true"
          >
            {/* 填充上的 copy 与文案严格对齐（原库 §3.4）：白字只在填充前方显，
                位置与轨道文案同 shift，宽按实测轨道宽算。 */}
            <span
              className="glass-slide-fill-copy"
              style={{
                left: dims.labelOffset,
                width: Math.max(0, trackWidth - dims.labelOffset),
                transform: `translateX(${12 * progress}px)`,
              }}
              aria-hidden="true"
            >
              {labelText}
            </span>
          </div>
        )}
        <span
          className={`glass-slide-label${shimmer && !reduce && state === 'idle' && !touched ? ' is-shimmer' : ''}`}
          style={{ left: dims.labelOffset, opacity: labelFade, transform: `translateX(${12 * progress}px)` }}
          aria-hidden="true"
        >
          {labelText}
        </span>
      </div>
      {/* 拇指是焦点元素（role="slider"），不能放在 aria-hidden 的轨道里：
          原库拇指本就是轨道的兄弟节点，旧代码把它嵌进轨道导致读屏器看不见滑块。 */}
      <button
        ref={thumbRef}
        type="button"
        className={`glass-slide-thumb${dragging ? ' is-dragging' : ''}`}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={state === 'idle' ? 0 : 100}
        aria-valuetext={statusText || undefined}
        aria-busy={state === 'pending'}
        aria-disabled={disabled || state !== 'idle'}
        disabled={disabled}
        style={{
          width: dims.thumb,
          height: dims.thumb,
          '--glass-slide-icon': `${dims.icon}px`,
          transform: `translateX(${thumbX}px)`,
          transitionDuration: reduce || dragging || nudging ? '0ms' : '180ms',
        } as React.CSSProperties}
        onPointerDown={handleThumbPointerDown}
        onPointerMove={handleThumbPointerMove}
        onPointerUp={handleThumbPointerUp}
        onPointerCancel={handleThumbPointerCancel}
        onKeyDown={handleThumbKeyDown}
        onKeyUp={handleThumbKeyUp}
        onBlur={handleThumbBlur}
      >
        {state === 'pending' ? (
          <svg className="glass-slide-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.22-8.56" /></svg>
        ) : state === 'success' ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 12.75 10.5 18.75 19.5 5.25" /></svg>
        ) : icon ?? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5" /></svg>
        )}
      </button>
      {/* 可见状态文案在轨道右外（原库 right-full pr-3），只在非 idle/失败时显；
          播报另走下面的 sr-only role="status"（原库同款双区）。 */}
      <span className="glass-slide-status" aria-hidden="true">{statusText}</span>
      <span className="glass-slide-sr-only" role="status">{statusText}</span>
    </div>
  );
});

export default GlassSlideToConfirm;
