import { useEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import { dgIsScrolling, dgShouldAdvance } from './dgLoop';
import {
  DG_SCRUBBER_TICKS,
  DG_SCRUBBER_TICK_SPACING,
  clamp,
  scrubberDamp,
  scrubberDragValue,
  scrubberRatioToSeconds,
  scrubberSecondsToRatio,
  scrubberSnapValue,
  scrubberTapValue,
} from './dgScrubber';
import './dg.css';

/**
 * 磁力游标精密刻度尺（Dinggao 免费 MIT 成品 motion-vernier-scrubber，dinggao.design）：
 * 49 根刻度 + 高斯邻近物理 + 中央固定游标针，拖动/点按/键盘三路可调。
 *
 * 落站改写（原版是全屏深底演示循环，读数是焦距 16–85mm）：
 * - 真控件：值由调用方控制（秒），读数改成当前时间/总时长；不播原版
 *   5 秒自动正弦循环，阻尼只做显示值向目标值的平滑逼近。
 * - 拖动方向按进度条惯例取“值跟手”（右移前进）；原版是标尺跟手（反向），
 *   点按直接跳到所按位置（原版只拖动，点按无定义）。
 * - 契约与 ElasticSlider 一致：onPreview 只写草稿 ref 不重渲染、
 *   onCommit 发 seek、onCancel、labelRef 直写时间标签、disabled、
 *   ariaLabel/valueText；键盘每步即提交（与 ElasticSlider 同义）。
 * - 落在全屏播放器深色面板上，原版深色配色照搬（画布透明、不填底）；
 *   时间文案由两侧 span 与 labelRef 承担，画布上不重复画字。
 * - 2D canvas 不可用时调 onUnsupported，调用方回退到 ElasticSlider。
 */

const TWO_PI = Math.PI * 2;

export interface DgVernierScrubberProps {
  /** 当前位置（秒，受控值）。 */
  value: number;
  min?: number;
  /** 总时长（秒）。 */
  max: number;
  step?: number;
  disabled?: boolean;
  ariaLabel?: string;
  /** aria-valuetext 格式化；拖动中直写 DOM 属性，不等重渲染。 */
  valueText?: (value: number) => string;
  /** 外部数值标签元素；拖动中直写 textContent（配 formatLabel）。 */
  labelRef?: RefObject<HTMLElement | null>;
  formatLabel?: (value: number) => string;
  /** 拖动预览（rAF 节流）：只应写 ref / DOM，不要重渲染整树。 */
  onPreview?: (value: number) => void;
  /** 提交：松手 / 键盘每步 / 失焦时触发（同值去重由调用方做）。 */
  onCommit?: (value: number) => void;
  /** pointercancel 取消时触发（已回退到 value）。 */
  onCancel?: () => void;
  className?: string;
  style?: CSSProperties;
  /** 2D canvas 不可用时通知调用方回退到 ElasticSlider。 */
  onUnsupported?: () => void;
}

function renderScrubber(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  ratio: number,
): void {
  ctx.clearRect(0, 0, width, height);
  const sc = width / 640;
  const cx = width * 0.5;
  const rulerY = height * 0.62;

  // 针尖后的环境光晕（原版）
  const needleGlow = ctx.createRadialGradient(cx, rulerY - 8 * sc, 0, cx, rulerY - 8 * sc, 115 * sc);
  needleGlow.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
  needleGlow.addColorStop(0.55, 'rgba(37, 99, 235, 0.07)');
  needleGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = needleGlow;
  ctx.beginPath();
  ctx.arc(cx, rulerY - 8 * sc, 115 * sc, 0, TWO_PI);
  ctx.fill();

  // 49 根刻度：高斯邻近物理（原版）——近针处变高、变亮、变蓝，带磁吸排斥
  const totalTicks = DG_SCRUBBER_TICKS;
  const tickSpacing = DG_SCRUBBER_TICK_SPACING * sc;
  const centerTickIdx = ratio * (totalTicks - 1);
  const sigma = 46 * sc;
  ctx.lineCap = 'round';
  for (let i = 0; i < totalTicks; i++) {
    const rawDx = (i - centerTickIdx) * tickSpacing;
    if (Math.abs(rawDx) > width * 0.46) continue;
    const gauss = Math.exp(-(rawDx * rawDx) / (2 * sigma * sigma));
    const repel = Math.sign(rawDx) * gauss * (1 - gauss) * 7.5 * sc;
    const x = cx + rawDx + repel;
    const isMajor = i % 5 === 0;
    const baseH = (isMajor ? 26 : 14) * sc;
    const expandedH = baseH + gauss * (isMajor ? 22 : 16) * sc;
    const edgeFade = clamp(1 - Math.abs(rawDx) / (width * 0.44), 0, 1);
    const yTop = rulerY - expandedH * 0.5;
    const yBot = rulerY + expandedH * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, yTop);
    ctx.lineTo(x, yBot);
    ctx.lineWidth = Math.max(1, ((isMajor ? 1.8 : 1.2) + gauss * 0.7) * sc);
    if (gauss > 0.35) {
      const tBlue = clamp((gauss - 0.35) / 0.65, 0, 1);
      const rC = Math.round(226 + (56 - 226) * tBlue * 0.65);
      const gC = Math.round(232 + (189 - 232) * tBlue * 0.65);
      const bC = Math.round(240 + (248 - 240) * tBlue * 0.65);
      ctx.strokeStyle = `rgba(${rC},${gC},${bC},${((0.35 + 0.65 * gauss) * edgeFade).toFixed(3)})`;
    } else {
      const alpha = (isMajor ? 0.34 : 0.18) * edgeFade;
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
    }
    ctx.stroke();
    if (isMajor && edgeFade > 0.15) {
      ctx.fillStyle = gauss > 0.45
        ? `rgba(56, 189, 248, ${(gauss * edgeFade).toFixed(3)})`
        : `rgba(255, 255, 255, ${(0.28 * edgeFade).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, yTop - 4.5 * sc, Math.max(1, (1.3 + gauss * 0.7) * sc), 0, TWO_PI);
      ctx.fill();
    }
  }

  // 中央固定游标针 + 针尖亮点（原版）
  const needleH = 56 * sc;
  ctx.beginPath();
  ctx.moveTo(cx, rulerY - needleH * 0.52);
  ctx.lineTo(cx, rulerY + needleH * 0.52);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = Math.max(1, 2.4 * sc);
  ctx.stroke();
  ctx.fillStyle = '#e0f2fe';
  ctx.beginPath();
  ctx.arc(cx, rulerY - needleH * 0.52 - 5 * sc, Math.max(1, 2.8 * sc), 0, TWO_PI);
  ctx.fill();
}

export default function DgVernierScrubber({
  value,
  min = 0,
  max,
  step = 1,
  disabled = false,
  ariaLabel = '歌曲播放进度',
  valueText,
  labelRef,
  formatLabel,
  onPreview,
  onCommit,
  onCancel,
  className,
  style,
  onUnsupported,
}: DgVernierScrubberProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const minRef = useRef(min);
  minRef.current = min;
  const maxRef = useRef(max);
  maxRef.current = max;
  const stepRef = useRef(step);
  stepRef.current = step;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const valueTextRef = useRef(valueText);
  valueTextRef.current = valueText;
  const formatLabelRef = useRef(formatLabel);
  formatLabelRef.current = formatLabel;
  const labelRefProp = useRef(labelRef);
  labelRefProp.current = labelRef;
  const onUnsupportedRef = useRef(onUnsupported);
  onUnsupportedRef.current = onUnsupported;

  const ratioRef = useRef(scrubberSecondsToRatio(value, min, max));
  ratioRef.current = scrubberSecondsToRatio(value, min, max);
  const displayRef = useRef(ratioRef.current);
  const targetRef = useRef(ratioRef.current);
  const draggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragStartRatioRef = useRef(0);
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
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
      renderScrubber(ctx, width, height, displayRef.current);
      needsDraw = false;
    };

    const frame = (now: number) => {
      raf = 0;
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) * 0.001));
      lastMs = now;
      const target = draggingRef.current ? targetRef.current : ratioRef.current;
      if (dgShouldAdvance({ visible, hidden: document.hidden, scrolling: dgIsScrolling() })) {
        displayRef.current = reducedMotion
          ? target
          : scrubberDamp(displayRef.current, target, dt);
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
  }, []);

  const writeDom = (seconds: number) => {
    const wrap = wrapRef.current;
    if (wrap) {
      wrap.setAttribute('aria-valuenow', String(Math.round(seconds)));
      wrap.setAttribute(
        'aria-valuetext',
        valueTextRef.current
          ? valueTextRef.current(seconds)
          : formatLabelRef.current
            ? formatLabelRef.current(seconds)
            : `${Math.round(seconds)}`,
      );
    }
    const labelEl = labelRefProp.current?.current;
    if (labelEl && formatLabelRef.current) {
      labelEl.textContent = formatLabelRef.current(seconds);
    }
  };

  const secondsFromRatio = (ratio: number): number =>
    scrubberSnapValue(
      scrubberRatioToSeconds(ratio, minRef.current, maxRef.current),
      stepRef.current,
    );

  const previewRatio = (ratio: number) => {
    const seconds = secondsFromRatio(ratio);
    targetRef.current = scrubberSecondsToRatio(seconds, minRef.current, maxRef.current);
    writeDom(seconds);
    onPreviewRef.current?.(seconds);
  };

  const commitRatio = (ratio: number) => {
    const seconds = secondsFromRatio(ratio);
    onCommitRef.current?.(seconds);
  };

  const stepBy = (deltaSeconds: number) => {
    if (disabledRef.current) return;
    const base = scrubberRatioToSeconds(ratioRef.current, minRef.current, maxRef.current);
    const next = clamp(base + deltaSeconds, minRef.current, maxRef.current);
    const ratio = scrubberSecondsToRatio(next, minRef.current, maxRef.current);
    targetRef.current = ratio;
    writeDom(next);
    onPreviewRef.current?.(next);
    onCommitRef.current?.(next);
  };

  return (
    <div
      ref={wrapRef}
      className={'dg-scrubber-wrap' + (disabled ? ' is-disabled' : '') + (className ? ` ${className}` : '')}
      style={style}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      aria-valuetext={valueText ? valueText(value) : undefined}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={event => {
        if (disabledRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const sc = Math.max(2, rect.width) / 640;
        const tapRatio = scrubberTapValue(
          ratioRef.current,
          event.clientX,
          rect.left + rect.width / 2,
          sc,
        );
        draggingRef.current = true;
        dragStartXRef.current = event.clientX;
        dragStartRatioRef.current = tapRatio;
        previewRatio(tapRatio);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (!draggingRef.current || disabledRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const ratio = scrubberDragValue(
          dragStartRatioRef.current,
          event.clientX - dragStartXRef.current,
          rect.width,
        );
        previewRatio(ratio);
      }}
      onPointerUp={() => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        commitRatio(targetRef.current);
      }}
      onPointerCancel={() => {
        if (!draggingRef.current) return;
        draggingRef.current = false;
        onCancelRef.current?.();
      }}
      onKeyDown={event => {
        if (disabledRef.current) return;
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
          event.preventDefault();
          stepBy(stepRef.current);
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
          event.preventDefault();
          stepBy(-stepRef.current);
        } else if (event.key === 'PageUp') {
          event.preventDefault();
          stepBy(10 * stepRef.current);
        } else if (event.key === 'PageDown') {
          event.preventDefault();
          stepBy(-10 * stepRef.current);
        } else if (event.key === 'Home') {
          event.preventDefault();
          stepBy(minRef.current - scrubberRatioToSeconds(ratioRef.current, minRef.current, maxRef.current));
        } else if (event.key === 'End') {
          event.preventDefault();
          stepBy(maxRef.current - scrubberRatioToSeconds(ratioRef.current, minRef.current, maxRef.current));
        }
      }}
      onKeyUp={() => {
        if (draggingRef.current) return;
        if (!disabledRef.current) onCommitRef.current?.(secondsFromRatio(targetRef.current));
      }}
      onBlur={() => {
        if (!draggingRef.current && !disabledRef.current) {
          onCommitRef.current?.(secondsFromRatio(targetRef.current));
        }
      }}
    >
      <canvas ref={canvasRef} className="dg-scrubber-canvas" aria-hidden="true" />
    </div>
  );
}
