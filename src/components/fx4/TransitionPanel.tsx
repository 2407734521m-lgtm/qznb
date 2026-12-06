import './fx4-panel.css';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { Variants } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { panelDirection, panelMotion, resolvePanelHeight } from './fx4PanelHelpers';
import type { PanelDirection } from './fx4PanelHelpers';

/**
 * TransitionPanel 过渡面板（第四轮 369）：按 activeKey 切换面板内容。
 * 旧面板淡出并反向位移、新面板淡入上浮（方向由 order 顺序表决定），
 * 外框高度在新旧面板间平滑插值、不跳动；落定后高度回 auto，内容自然流动。
 * 面板本体只动 transform/opacity；AnimatePresence mode="wait" 串行协调，
 * 快速连点只保留最新一次切换、不叠动画。减动效只减弱幅度与时长。
 */
export default function TransitionPanel({ activeKey, order = [], className, children }: {
  /** 当前面板键，变化即触发切换 */
  activeKey: string;
  /** 面板顺序表，用于判定翻页方向；不传则纯纵向浮动 */
  order?: readonly string[];
  className?: string;
  /** 当前 activeKey 对应的面板内容（调用方按 activeKey 渲染） */
  children: ReactNode;
}) {
  const reduce = Boolean(useReducedMotion());
  // 方向在键变化的那次渲染里同步算好并锁存（渲染期调整 state 模式），
  // 保证退场面板的位移方向在整个退场期间稳定、不中途改向。
  const [dirState, setDirState] = useState<{ key: string; dir: PanelDirection }>({ key: activeKey, dir: 0 });
  if (dirState.key !== activeKey) {
    setDirState({ key: activeKey, dir: panelDirection(dirState.key, activeKey, order) });
  }
  const motionParams = panelMotion(reduce, dirState.dir);

  const [height, setHeight] = useState<number | 'auto'>('auto');
  const [contentNode, setContentNode] = useState<HTMLDivElement | null>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<'idle' | 'exiting' | 'entering'>('idle');
  const lastHeightRef = useRef(0);
  const settleTimerRef = useRef(0);
  const firstKeyRef = useRef(true);

  // 键变化：先把外框高度冻在当前像素值（旧面板退场只动 transform/opacity，
  // 布局高度不变），等新面板挂载实测后再插值到新高度。
  useEffect(() => {
    if (firstKeyRef.current) {
      firstKeyRef.current = false;
      return undefined;
    }
    phaseRef.current = 'exiting';
    window.clearTimeout(settleTimerRef.current);
    const outer = outerRef.current;
    if (outer) setHeight(resolvePanelHeight(outer.offsetHeight, lastHeightRef.current));
    return undefined;
  }, [activeKey]);

  // 实测当前面板内容高度：只在入场阶段驱动外框高度插值；
  // 落定后高度回 auto，后续内容增高（数据到达、加载更多）自然流动不打扰。
  useEffect(() => {
    if (!contentNode || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(entries => {
      const measured = entries[0]?.contentRect.height ?? 0;
      lastHeightRef.current = resolvePanelHeight(measured, lastHeightRef.current);
      if (phaseRef.current === 'entering') {
        setHeight(prev => resolvePanelHeight(measured, typeof prev === 'number' ? prev : lastHeightRef.current));
      }
    });
    observer.observe(contentNode);
    return () => observer.disconnect();
  }, [contentNode]);

  useEffect(() => () => window.clearTimeout(settleTimerRef.current), []);

  const settle = () => {
    phaseRef.current = 'idle';
    setHeight('auto');
  };

  const variants: Variants = {
    enter: { opacity: 0, x: motionParams.enterX, y: motionParams.enterY },
    center: {
      opacity: 1,
      x: 0,
      y: 0,
      transition: { duration: motionParams.enterMs / 1000, ease: [0.22, 1, 0.36, 1] },
    },
    exit: {
      opacity: 0,
      x: motionParams.exitX,
      y: motionParams.exitY,
      transition: { duration: motionParams.exitMs / 1000, ease: [0.4, 0, 1, 1] },
    },
  };

  return (
    <motion.div
      ref={outerRef}
      className={['fx4-panel', className].filter(Boolean).join(' ')}
      animate={{ height }}
      transition={{ duration: motionParams.heightMs / 1000, ease: [0.22, 1, 0.36, 1] }}
      style={{ overflow: height === 'auto' ? 'visible' : 'hidden' }}
    >
      <AnimatePresence
        mode="wait"
        initial={false}
        onExitComplete={() => {
          phaseRef.current = 'entering';
          // 兜底：入场完成回调若因连点打断等原因没来，也要在时限后把高度放回 auto，
          // 避免外框冻在像素高、后续内容被裁。
          window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = window.setTimeout(() => {
            if (phaseRef.current === 'entering') settle();
          }, motionParams.enterMs + motionParams.heightMs + 200);
        }}
      >
        <motion.div
          key={activeKey}
          className="fx4-panel-inner"
          variants={variants}
          initial="enter"
          animate="center"
          exit="exit"
          onAnimationComplete={definition => {
            if (definition === 'center' && phaseRef.current === 'entering') settle();
          }}
        >
          <div ref={setContentNode} className="fx4-panel-content">
            {children}
          </div>
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
}
