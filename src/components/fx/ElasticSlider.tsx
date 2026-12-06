import './fx2.css';
import { useEffect, useRef } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react';

/**
 * 弹性滑杆（ElasticSlider）：改编自 React Bits ElasticSlider（MIT + Commons
 * Clause，见 THIRD_PARTY_NOTICES.md），自研实现，无新依赖。
 *
 * 与原版不同的改造（本站手机优先 + 高频交互零重渲染红线）：
 * - 本体仍是原生 input[type=range]，role/aria/键盘/表单语义全保留；
 *   装饰轨道/填充/拇指是 pointer-events:none 的同级元素，原生拇指透明但
 *   保留命中区，拖动仍走浏览器原生行为。
 * - 拖动中 input 事件只写 DOM（CSS 变量 --fx2-slider-pct / --fx2-slider-stretch、
 *   数值标签 textContent、aria-valuetext），不触发 React 重渲染；
 *   onPreview 经 rAF 节流（每帧至多一次），onCommit 在
 *   change / pointerup / keyup / blur 时触发（同值去重，键盘方向键每步提交）。
 * - pointercancel 视为取消：回退到 value  prop 并回调 onCancel，不提交。
 * - 弹性感：拖动速度映射为拇指横向拉伸（--fx2-slider-stretch，transform
 *   scaleX），松手后由 CSS 过渡弹回；只动 transform / opacity。
 * - value 是受控真值：非交互时同步到 DOM；交互中忽略 prop 变化，
 *   避免播放进度类外部更新把拖动中的拇指拽回去。
 *
 * 样式类（fx2.css 批次 2 小节）：.fx2-slider（包裹层）、.fx2-slider-track、
 * .fx2-slider-fill、.fx2-slider-thumb、.fx2-slider-input、.fx2-slider-active
 * （交互中状态类，由本组件直写 classList）。
 */

/** 值钳制到 [min, max]；非法输入回退到 min。 */
export function clampSliderValue(value: number, min: number, max: number): number {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

/** 按 step 网格吸附（网格锚定 min），再钳制；step 非法时只钳制。 */
export function snapSliderValue(value: number, min: number, max: number, step: number): number {
  const clamped = clampSliderValue(value, min, max);
  if (!Number.isFinite(step) || step <= 0) return clamped;
  const snapped = min + Math.round((clamped - min) / step) * step;
  // 去掉浮点尘（如 0.30000000000000004），精度跟随 step 小数位（至多 6 位）。
  const decimals = Math.min(6, Math.max(0, Math.ceil(-Math.log10(step))));
  const cleaned = Number(snapped.toFixed(decimals));
  return clampSliderValue(cleaned, min, max);
}

/** 值在区间中的百分比 0–100；区间退化时返回 0。 */
export function sliderPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return 0;
  return clampSliderValue(((value - min) / (max - min)) * 100, 0, 100);
}

/** 拖动速度（值/秒）映射为拇指拉伸量 0–0.35（scaleX 增量）。 */
export function elasticStretch(velocityPerSecond: number, range: number): number {
  if (!Number.isFinite(velocityPerSecond) || !Number.isFinite(range) || range <= 0) return 0;
  return Math.min(0.35, (Math.abs(velocityPerSecond) / range) * 0.5);
}

/** 键盘上会改变滑杆值的键（每步提交，保持可达性）。 */
export function isSliderCommitKey(key: string): boolean {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown'
    || key === 'Home' || key === 'End' || key === 'PageUp' || key === 'PageDown';
}

export interface ElasticSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  id?: string;
  name?: string;
  ariaLabel?: string;
  /** aria-valuetext 格式化；拖动中直写 DOM 属性，不等重渲染。 */
  valueText?: (value: number) => string;
  /** 外部数值标签元素；拖动中直写 textContent（配 formatLabel）。 */
  labelRef?: RefObject<HTMLElement | null>;
  formatLabel?: (value: number) => string;
  /** 拖动预览（rAF 节流）：只应写 ref / DOM，不要重渲染整树。 */
  onPreview?: (value: number) => void;
  /** 提交：松手 / 键盘每步 / 失焦时触发（同值去重）。 */
  onCommit?: (value: number) => void;
  /** pointercancel 取消时触发（已回退到 value）。 */
  onCancel?: () => void;
  className?: string;
  style?: CSSProperties;
}

export default function ElasticSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  id,
  name,
  ariaLabel,
  valueText,
  labelRef,
  formatLabel,
  onPreview,
  onCommit,
  onCancel,
  className,
  style,
}: ElasticSliderProps) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const interactingRef = useRef(false);
  const keyboardRef = useRef(false);
  const cancelledRef = useRef(false);
  const lastCommittedRef = useRef<number | null>(null);
  const lastValueRef = useRef(value);
  const lastTimeRef = useRef(0);
  const pendingPreviewRef = useRef<number | null>(null);
  const rafRef = useRef(0);

  // 回调与配置走 ref，事件处理永远拿到最新闭包，不因父级重渲染换绑。
  const cbRef = useRef({ onPreview, onCommit, onCancel, valueText, formatLabel, labelRef });
  cbRef.current = { onPreview, onCommit, onCancel, valueText, formatLabel, labelRef };
  const cfgRef = useRef({ min, max, step, value });
  cfgRef.current = { min, max, step, value };

  const paint = (next: number) => {
    const wrap = wrapRef.current;
    const input = inputRef.current;
    if (!wrap || !input) return;
    const { min: lo, max: hi } = cfgRef.current;
    wrap.style.setProperty('--fx2-slider-pct', String(sliderPercent(next, lo, hi)));
    const { valueText: vt, formatLabel: fmt, labelRef: lr } = cbRef.current;
    if (vt) input.setAttribute('aria-valuetext', vt(next));
    if (fmt && lr?.current) {
      const el = lr.current;
      const text = fmt(next);
      // 标签是 React 渲染的单文本节点时只改 nodeValue，保住节点身份；
      // 直接写 textContent 会换掉 React 持有的文本节点，提交重渲染时
      // React 对旧节点 insertBefore 会抛 NotFoundError 整页崩。
      if (el.childNodes.length === 1 && el.firstChild?.nodeType === 3) {
        el.firstChild.nodeValue = text;
      } else {
        el.textContent = text;
      }
    }
  };

  const setStretch = (amount: number) => {
    wrapRef.current?.style.setProperty('--fx2-slider-stretch', String(amount));
  };

  const schedulePreview = (next: number) => {
    pendingPreviewRef.current = next;
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const pending = pendingPreviewRef.current;
      pendingPreviewRef.current = null;
      if (pending !== null) cbRef.current.onPreview?.(pending);
    });
  };

  const flushPreview = () => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const pending = pendingPreviewRef.current;
    pendingPreviewRef.current = null;
    if (pending !== null) cbRef.current.onPreview?.(pending);
  };

  const commit = (next: number) => {
    if (cancelledRef.current) return;
    if (lastCommittedRef.current === next) return;
    lastCommittedRef.current = next;
    flushPreview();
    cbRef.current.onCommit?.(next);
  };

  const readValue = (): number => {
    const raw = inputRef.current?.valueAsNumber;
    const { min: lo, max: hi, step: st } = cfgRef.current;
    return snapSliderValue(Number.isFinite(raw) ? (raw as number) : cfgRef.current.value, lo, hi, st);
  };

  const setActive = (active: boolean) => {
    wrapRef.current?.classList.toggle('fx2-slider-active', active);
    if (!active) setStretch(0);
  };

  const handleInput = () => {
    const next = readValue();
    paint(next);
    const now = performance.now();
    const dt = (now - lastTimeRef.current) / 1000;
    if (dt > 0) {
      const { min: lo, max: hi } = cfgRef.current;
      setStretch(elasticStretch((next - lastValueRef.current) / dt, hi - lo));
    }
    lastValueRef.current = next;
    lastTimeRef.current = now;
    if (keyboardRef.current) {
      commit(next);
    } else {
      schedulePreview(next);
    }
  };

  const handlePointerDown = (_e: ReactPointerEvent<HTMLInputElement>) => {
    interactingRef.current = true;
    cancelledRef.current = false;
    lastCommittedRef.current = null;
    lastTimeRef.current = performance.now();
    setActive(true);
  };

  const handlePointerUp = () => {
    commit(readValue());
    interactingRef.current = false;
    setActive(false);
  };

  const handlePointerCancel = () => {
    cancelledRef.current = true;
    interactingRef.current = false;
    setActive(false);
    const committed = cfgRef.current.value;
    if (inputRef.current) inputRef.current.value = String(committed);
    lastValueRef.current = committed;
    paint(committed);
    cbRef.current.onCancel?.();
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!isSliderCommitKey(e.key)) return;
    keyboardRef.current = true;
    cancelledRef.current = false;
    interactingRef.current = true;
    setActive(true);
  };

  const handleKeyUp = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!isSliderCommitKey(e.key)) return;
    commit(readValue());
    keyboardRef.current = false;
    interactingRef.current = false;
    setActive(false);
  };

  const handleChange = () => {
    commit(readValue());
  };

  const handleBlur = () => {
    commit(readValue());
    interactingRef.current = false;
    keyboardRef.current = false;
    setActive(false);
  };

  // 非交互时把受控 value 同步到 DOM（播放进度推进、外部重置等）。
  useEffect(() => {
    if (interactingRef.current) return;
    if (inputRef.current) inputRef.current.value = String(value);
    lastValueRef.current = value;
    paint(value);
    // paint 只读 ref，依赖 value/min/max 即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, min, max]);

  useEffect(() => () => {
    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
  }, []);

  return (
    <span ref={wrapRef} className={'fx2-slider' + (className ? ' ' + className : '')} style={style}>
      <span className="fx2-slider-track" aria-hidden="true" />
      <span className="fx2-slider-fill" aria-hidden="true" />
      <span className="fx2-slider-thumb" aria-hidden="true" />
      <input
        ref={inputRef}
        className="fx2-slider-input"
        type="range"
        id={id}
        name={name}
        min={min}
        max={max}
        step={step}
        defaultValue={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-valuetext={valueText ? valueText(value) : undefined}
        onInput={handleInput}
        onChange={handleChange}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onBlur={handleBlur}
      />
    </span>
  );
}
