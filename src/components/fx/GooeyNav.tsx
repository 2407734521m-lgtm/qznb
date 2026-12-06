import './fx2.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * 果冻导航（GooeyNav）：思路借鉴 React Bits GooeyNav（MIT + Commons Clause），
 * 自研实现。替换 .seg 两按钮的选中态渲染：指示器层实测按钮位置后 transform 滑动；
 * 桌面细指针在切换动画 350ms 内给指示器层挂 SVG goo 滤镜（主丸+拖尾丸粘连），
 * 动画结束移除 filter，闲置零成本；触屏无滤镜，指示器弹性 overshoot 滑动。
 * 切换时派发 window CustomEvent('fx2-gooey-switch')，供 IconCloud 门控暂停。
 * reduced-motion：滑动时长减半、无 overshoot（保留位移动态）。
 * 按钮文案/.on 选中态沿用 styles.css 的 .seg 视觉，指示器为新增层。
 */

/** 切换动画时长（ms）：桌面 goo 滤镜与 P6 门控共用同一窗口。 */
export const GOOEY_SWITCH_MS = 350;

/** 由实测的按钮左偏移数组取第 index 个指示器位置（越界钳制，空数组回 0）。 */
export function indicatorLeftFor(index: number, offsets: readonly number[]): number {
  if (offsets.length === 0) return 0;
  const clamped = Math.max(0, Math.min(offsets.length - 1, Math.trunc(index) || 0));
  const value = offsets[clamped];
  return Number.isFinite(value) ? value : 0;
}

/** goo 滤镜只在细指针且切换动画进行中挂载，闲置/触屏一律不挂。 */
export function gooeyShouldFilter(pointerFine: boolean, switching: boolean): boolean {
  return pointerFine && switching;
}

export type GooeyTab = { value: string; label: string };

export default function GooeyNav({ tabs, value, onChange, className, style }: {
  tabs: readonly GooeyTab[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevValueRef = useRef(value);
  const [offsets, setOffsets] = useState<number[]>([]);
  const [widths, setWidths] = useState<number[]>([]);
  const [ready, setReady] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [pointerFine, setPointerFine] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const activeIndex = Math.max(0, tabs.findIndex(tab => tab.value === value));
  const switchMs = reducedMotion ? Math.round(GOOEY_SWITCH_MS / 2) : GOOEY_SWITCH_MS;

  // 指针类型与 reduced-motion：监听变化（外接鼠标/系统设置切换时跟随）。
  useEffect(() => {
    const fineQuery = window.matchMedia('(pointer: fine)');
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setPointerFine(fineQuery.matches);
      setReducedMotion(reducedQuery.matches);
    };
    sync();
    fineQuery.addEventListener('change', sync);
    reducedQuery.addEventListener('change', sync);
    return () => {
      fineQuery.removeEventListener('change', sync);
      reducedQuery.removeEventListener('change', sync);
    };
  }, []);

  // 实测每个按钮的 offsetLeft/offsetWidth；容器尺寸变化（resize/转屏/字体加载）重测。
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const nextOffsets: number[] = [];
      const nextWidths: number[] = [];
      for (let i = 0; i < tabs.length; i += 1) {
        const button = buttonRefs.current[i];
        nextOffsets.push(button ? button.offsetLeft : 0);
        nextWidths.push(button ? button.offsetWidth : 0);
      }
      setOffsets(nextOffsets);
      setWidths(nextWidths);
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(root);
    window.addEventListener('resize', measure);
    // 首帧定位不带过渡，下一帧再启用滑动，避免挂载时从左上角滑入。
    const raf = window.requestAnimationFrame(() => setReady(true));
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.cancelAnimationFrame(raf);
    };
  }, [tabs.length]);

  // value 真变化时：进入切换窗口（挂 goo 滤镜）并通知 P6 门控；窗口结束移除滤镜。
  useEffect(() => {
    if (prevValueRef.current === value) return;
    prevValueRef.current = value;
    setSwitching(true);
    window.dispatchEvent(new CustomEvent('fx2-gooey-switch'));
    const timer = window.setTimeout(() => setSwitching(false), switchMs);
    return () => window.clearTimeout(timer);
  }, [value, switchMs]);

  const left = indicatorLeftFor(activeIndex, offsets);
  const width = widths[activeIndex] ?? 0;
  const showFilter = gooeyShouldFilter(pointerFine, switching);
  const rootClass = [
    'seg',
    'fx2b3-gooey',
    ready ? 'fx2b3-gooey-ready' : '',
    reducedMotion ? 'fx2b3-gooey-reduced' : '',
    className ?? '',
  ].filter(Boolean).join(' ');

  return (
    <div ref={rootRef} className={rootClass} style={style} role="tablist">
      <svg className="fx2b3-gooey-defs" aria-hidden="true" focusable="false">
        <defs>
          <filter id="fx2b3-goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
            <feColorMatrix
              in="blur"
              mode="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10"
              result="goo"
            />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>
      <div
        className="fx2b3-gooey-layer"
        aria-hidden="true"
        style={showFilter ? { filter: 'url(#fx2b3-goo)' } : undefined}
      >
        <span
          className="fx2b3-gooey-pill fx2b3-gooey-pill-tail"
          style={{ width, transform: `translateX(${left}px)` }}
        />
        <span
          className="fx2b3-gooey-pill"
          style={{ width, transform: `translateX(${left}px)` }}
        />
      </div>
      {tabs.map((tab, index) => (
        <button
          key={tab.value}
          ref={node => { buttonRefs.current[index] = node; }}
          type="button"
          role="tab"
          aria-selected={tab.value === value}
          className={tab.value === value ? 'on' : ''}
          onClick={() => { if (tab.value !== value) onChange(tab.value); }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
