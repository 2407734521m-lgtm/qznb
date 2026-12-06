import './fx5-liquid-nav.css';
import { useEffect, useRef, type CSSProperties } from 'react';
import { useFx4InView } from '../fx4/useFx4InView';
import { ensureFxScrollPause } from '../fx/scrollPause';
import {
  navBlobWidthPx,
  navFollowMs,
  navHighlightGeometry,
  navIdleDrift,
  navPointerFromClient,
  navStretchMs,
  type NavPointer,
} from './fx5GlassHelpers';

/**
 * LiquidGlassNavLayer 液态玻璃材质层（fx5 404）：359 收缩悬浮药丸的材质装饰层。
 * 挂在 LargeTitleBar 的 .ltb-sticky-bg 内部，随药丸内缩几何一起变形；
 * 只加材质（折射高光团随滚动/指针流动、收缩时高光横拉纵压、顶部 sheen、底部边缘光），
 * 不动 359 的收缩逻辑、44px 布局占位与 44px 命中区，顶栏保持浅色清透不转深色玻璃。
 * 折射复用 241 FluidGlassLayer 的模式：SVG feTurbulence+feDisplacementMap 只作用于
 * 高光团本身（独立滤镜 id fx5-nav-refract，与 Dock 的 fx4-fluid-refract 同页不冲突），
 * 不扭曲底色与标题文字；不新增 backdrop-filter，不嵌套模糊。
 * 指针/滚动驱动走 rAF 节流 + 直接写 CSS 变量（不触发 React 重渲染），
 * 动画只动 transform/opacity；离屏/切后台暂停漂移与跟随，滑回恢复。
 * 减弱动效只收小光团、减弱拉伸与漂移、放慢跟随，不静止。
 */
export default function LiquidGlassNavLayer({
  compact,
  reducedMotion = false,
  pillDurationMs,
}: {
  /** 359 收缩态（驱动高光拉伸目标） */
  compact: boolean;
  reducedMotion?: boolean;
  /** 359 药丸变形时长（nav.durationMs），拉伸过渡与之对齐 */
  pillDurationMs?: number;
}) {
  const { ref, inView } = useFx4InView<HTMLSpanElement>({ rootMargin: '40px' });
  const pointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const scrollYRef = useRef(0);
  const rafRef = useRef(0);
  const stateRef = useRef({ compact, reducedMotion, inView });
  stateRef.current = { compact, reducedMotion, inView };

  const applyGeometry = () => {
    rafRef.current = 0;
    const layer = ref.current;
    if (!layer || !stateRef.current.inView) return;
    const rect = layer.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pointer: NavPointer = pointerRef.current
      ? navPointerFromClient(pointerRef.current.clientX, pointerRef.current.clientY, rect)
      : { x01: 0.5, y01: 0.5, proximity01: 0 };
    const geometry = navHighlightGeometry({
      pointer,
      scrollY: scrollYRef.current,
      compact: stateRef.current.compact,
      reduced: stateRef.current.reducedMotion,
    });
    // 百分比几何转成相对药丸中心的像素位移，只用 transform 平移（不动 left/top）。
    const offsetXPx = ((geometry.xPct - 50) / 100) * rect.width;
    const offsetYPx = ((geometry.yPct - 50) / 100) * rect.height;
    layer.style.setProperty('--fx5-nox', `${offsetXPx.toFixed(1)}px`);
    layer.style.setProperty('--fx5-noy', `${offsetYPx.toFixed(1)}px`);
    layer.style.setProperty('--fx5-nsx', String(geometry.scaleX));
    layer.style.setProperty('--fx5-nsy', String(geometry.scaleY));
    layer.style.setProperty('--fx5-nopacity', String(geometry.opacity));
    layer.style.setProperty('--fx5-nblob', `${navBlobWidthPx(rect.width, stateRef.current.reducedMotion).toFixed(0)}px`);
  };

  const scheduleApply = () => {
    if (!rafRef.current) rafRef.current = window.requestAnimationFrame(applyGeometry);
  };

  // 指针跟随 + 滚动流动：窗口级被动监听，rAF 合并到一帧；滚动用捕获阶段，
  // 内层容器滚动（scrollContainerRef 场景）也能驱动高光流动。
  useEffect(() => {
    ensureFxScrollPause();
    const onPointerMove = (event: PointerEvent) => {
      pointerRef.current = { clientX: event.clientX, clientY: event.clientY };
      scheduleApply();
    };
    const onPointerLeave = () => {
      pointerRef.current = null;
      scheduleApply();
    };
    const onScroll = (event: Event) => {
      const target = event.target;
      scrollYRef.current = target instanceof HTMLElement && target !== document.documentElement && target !== document.body
        ? target.scrollTop
        : window.scrollY;
      scheduleApply();
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', scheduleApply);
    scheduleApply();
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', scheduleApply);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
    // scheduleApply/applyGeometry 只读 ref 与 DOM，身份变化不需重订。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 收缩态切换 / 减弱动效切换 / 滑回视口：立即重算几何，
  // 拉伸由 CSS transform 过渡完成（时长与药丸变形对齐）。
  useEffect(() => {
    scheduleApply();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, reducedMotion, inView]);

  const drift = navIdleDrift(reducedMotion);
  const layerStyle = {
    '--fx5-ntrans': `${navFollowMs(reducedMotion)}ms`,
    '--fx5-nstretch-ms': `${navStretchMs(reducedMotion, pillDurationMs)}ms`,
    '--fx5-nidle': `${drift.durationMs}ms`,
    '--fx5-namp': `${drift.amplitudePx}px`,
  } as CSSProperties;
  const className = [
    'fx5-liquid-nav',
    compact ? 'is-compact' : '',
    inView ? '' : 'is-paused',
  ].filter(Boolean).join(' ');

  return (
    <span ref={ref} className={className} style={layerStyle} aria-hidden="true">
      {/* 折射滤镜定义：只作用于高光团本身，不扭曲药丸底色与标题（复用 241 模式）。 */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <defs>
          <filter id="fx5-nav-refract" x="-20%" y="-20%" width="140%" height="140%">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="2" seed="11" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="8" />
          </filter>
        </defs>
      </svg>
      <span className="fx5-nav-blob">
        <span className="fx5-nav-blob-stretch">
          <span className="fx5-nav-blob-inner" />
        </span>
      </span>
      <span className="fx5-nav-sheen" />
      <span className="fx5-nav-edge" />
      <span className="fx5-nav-bottom-light" />
    </span>
  );
}
