import { useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import SplitText from './fx/SplitText';
import ShinyText from './fx/ShinyText';
import DiaTextReveal from './fx4/DiaTextReveal';
import { navMotion } from './fx4/fx4NavHelpers';
import ElectricLogo from './fx4/ElectricLogo';
import { useResizableNav } from './fx4/useResizableNav';
import LiquidGlassNavLayer from './fx5/LiquidGlassNavLayer';
import './LargeTitleBar.css';
import './fx4/fx4-nav.css';

/**
 * 大标题随滚动收起 + 毛玻璃吸顶细导航（首页 / 发现页共用）。
 * 做法沿用相册详情页 AlbumHero 的既有模式：大标题跟随滚动距离缩放上移、
 * 副标题淡出；滚到阈值时吸顶条背景与小标题淡入（毛玻璃）。
 * 只做视觉层：不改路由、不改数据、不碰 #621 的路由骨架与预热。
 * 吸顶条是 h1 的纯视觉复本（无交互），故整条 aria-hidden。
 *
 * 359 ResizableNavbar：吸顶条出现后再滚过阈值，毛玻璃层收缩为悬浮药丸、标题缩放，
 * 滚回顶部恢复；布局占位恒 44px（fx4/fx4NavHelpers），不影响粘性元素偏移。
 *
 * scrollContainerRef（可选）：页面在内层容器里滚动时传它（如私聊页 .im-inbox），
 * 跟容器的 scrollTop；不传则跟窗口滚动（首页 / 发现页）。framer-motion 的
 * useScroll 会等 ref 就位再挂监听，父容器 ref 晚于子组件 effect 就位也不影响。
 */

const COLLAPSE = 110;
const clamp01 = (v: number, a: number, b: number) => Math.min(1, Math.max(0, (v - a) / (b - a)));

export default function LargeTitleBar({ title, subtitle, eyebrow, eyebrowClassName, headerClassName, scrollContainerRef, action, splitTitle, subtitleShine, electricTitle, diaTitle }: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  eyebrowClassName?: string;
  headerClassName: string;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  action?: ReactNode;
  /** 大标题逐字入场（fx SplitText），默认关；吸顶小标题始终静态 */
  splitTitle?: boolean;
  /** 副标题银箔扫光（fx ShinyText），默认关 */
  subtitleShine?: boolean;
  /** 大标题电流描边扫过（fx4 302 ElectricLogo），默认关；吸顶小标题始终静态 */
  electricTitle?: boolean;
  /** 大标题斜切显字（fx4 324 DiaTextReveal），默认关；与 splitTitle 同开时本项优先 */
  diaTitle?: boolean;
}) {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll(scrollContainerRef ? { container: scrollContainerRef } : undefined);
  const bigTitleY = useTransform(scrollY, (v: number) => (reduce ? 0 : -10 * clamp01(v, 0, COLLAPSE)));
  const bigTitleScale = useTransform(scrollY, (v: number) => (reduce ? 1 : 1 - 0.24 * clamp01(v, 0, COLLAPSE)));
  const subtitleOpacity = useTransform(scrollY, (v: number) => (reduce ? 1 : 1 - clamp01(v, 0, COLLAPSE * 0.6)));
  const barBgOpacity = useTransform(scrollY, (v: number) => (reduce ? (v > 24 ? 1 : 0) : clamp01(v, COLLAPSE - 52, COLLAPSE)));
  const barTitleOpacity = useTransform(scrollY, (v: number) => (reduce ? (v > 24 ? 1 : 0) : clamp01(v, COLLAPSE - 34, COLLAPSE + 8)));
  const barTitleX = useTransform(scrollY, (v: number) => (reduce ? 0 : -10 + 10 * clamp01(v, COLLAPSE - 34, COLLAPSE + 8)));
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  // 只在跨阈值时 setState：滚动每帧都回调，同值直接跳过，不触发重渲染。
  useMotionValueEvent(scrollY, 'change', (v: number) => {
    const next = v > COLLAPSE - 30;
    if (next !== collapsedRef.current) {
      collapsedRef.current = next;
      setCollapsed(next);
    }
  });
  // 359 ResizableNavbar：滚过阈值吸顶条收缩为悬浮药丸（视觉高度减小、标题缩放），
  // 滚回顶部恢复。布局占位恒 44px，155 粘性偏移不受影响（见 fx4NavHelpers）。
  const compact = useResizableNav(scrollContainerRef);
  const nav = navMotion(Boolean(reduce));
  const stickyStyle = {
    '--ltb-nav-ms': `${nav.durationMs}ms`,
    '--ltb-pill-y': `${nav.pillInsetYPx}px`,
    '--ltb-pill-x': `${nav.pillInsetXPx}px`,
  } as CSSProperties;

  return (
    <>
      <div className={compact ? 'ltb-sticky is-compact' : 'ltb-sticky'} style={stickyStyle}>
        <motion.div className="ltb-sticky-bg" aria-hidden="true" style={{ opacity: barBgOpacity }}>
          {/* 404 LiquidGlassNav：药丸液态玻璃材质层（只加材质，不动收缩/占位/命中区） */}
          <LiquidGlassNavLayer compact={compact} reducedMotion={Boolean(reduce)} pillDurationMs={nav.durationMs} />
        </motion.div>
        <motion.span className="ltb-sticky-title" aria-hidden="true"
          style={{ opacity: barTitleOpacity, x: barTitleX }}
          animate={{ scale: compact ? nav.titleScale : 1 }}
          transition={{ duration: nav.durationMs / 1000, ease: [0.22, 1, 0.36, 1] }}>{title}</motion.span>
        {action && collapsed ? <span className="ltb-sticky-action">{action}</span> : null}
      </div>
      <header className={headerClassName}>
        <div className="ltb-row">
          <motion.div className="ltb-large" style={{ y: bigTitleY, scale: bigTitleScale }}>
            {eyebrow ? <span className={eyebrowClassName ?? 'ltb-eyebrow'}>{eyebrow}</span> : null}
            <h1 className={electricTitle ? 'fx4-electric-logo-host' : undefined}>{diaTitle ? <DiaTextReveal text={title} /> : splitTitle ? <SplitText text={title} /> : title}{electricTitle ? <ElectricLogo text={title} /> : null}</h1>
            {subtitle ? <motion.p style={{ opacity: subtitleOpacity }}>{subtitleShine ? <ShinyText text={subtitle} color="#8c96a4" shine="#eef1f6" /> : subtitle}</motion.p> : null}
          </motion.div>
          {action ? <span className="ltb-action">{action}</span> : null}
        </div>
      </header>
    </>
  );
}
