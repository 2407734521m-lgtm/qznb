import './fx5-morph-modal.css';
import { motion, useAnimationControls } from 'framer-motion';
import type { TargetAndTransition, Variants } from 'framer-motion';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  MODAL_SPRING, MODAL_SPRING_REDUCED, springOffset, springOrigin,
  type TriggerPoint,
} from '../fx3/fx3Dialog2';
import {
  MORPH_CARD_RADIUS, centeredTargetRect, estimateDialogSize, isUsableTriggerRect,
  morphContentTransition, morphEligible, morphStartRadius, morphTransform,
  morphTransition, parseRadiusPx, reducedMorphFrom, resolveMorphExit,
  type MorphRect, type MorphSize,
} from './fx5MorphHelpers';

/**
 * MorphModalPro 变形弹窗 Pro（fx5 419）：全站弹窗（dialog.tsx DialogHost）的
 * 共享元素变形呈现层。打开时弹窗从触发元素的 rect（位置/尺寸/圆角）弹簧
 * 变形展开到居中卡片，内容在变形后段淡入；关闭时反向收回触发元素。
 *
 * 触发元素定位方式（自选说明）：入队瞬间量取——优先取 1.5 秒内最近一次
 * pointerdown 的目标元素（DialogHost 常驻监听经 noteMorphPointerDown 记录，
 * 取 closest 交互祖先；鼠标/触摸触发最准，非可聚焦元素点击也覆盖），
 * 其次取 document.activeElement（键盘回车触发时焦点在触发按钮上）。
 * 两者都量不到可用 rect（程序化打开）时 snapshot 为 null，走既有 138 入场。
 *
 * 硬规矩：本层只管呈现——dialog.tsx 的队列、resolve、Esc、焦点管理、
 * 确认/取消语义零改动；主按钮暖橙渐变与危险按钮样式不变（仍走 fx3-dialog.css）。
 * 触发元素在关闭瞬间已卸载/不可见时（退出变体函数实时实测），回退 138 弹簧收起。
 * 变形时长 ≤420ms（fx5MorphHelpers 封顶）；reduced-motion 只减弱幅度/速度。
 */

export interface MorphTriggerSnapshot {
  /** 入队瞬间量到的触发 rect（打开变形起点） */
  rect: MorphRect;
  /** 触发元素圆角（px，已按短边钳制） */
  radius: number;
  /** 触发元素引用（关闭时实测是否仍在；入队时已卸载则为 null） */
  el: Element | null;
  capturedAt: number;
}

interface PointerTrigger {
  el: Element;
  rect: MorphRect;
  radius: number;
  t: number;
}

let lastPointerTrigger: PointerTrigger | null = null;

function viewportSize(): MorphSize {
  return { width: window.innerWidth, height: window.innerHeight };
}

function rectOf(el: Element): MorphRect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function radiusOf(el: Element, rect: MorphRect): number {
  try {
    return parseRadiusPx(window.getComputedStyle(el).borderTopLeftRadius, rect);
  } catch {
    return MORPH_CARD_RADIUS;
  }
}

/**
 * 记录最近一次按下命中的交互元素（DialogHost 的常驻 pointerdown 监听调用）。
 * 只读坐标与样式，不拦截事件、不改焦点。
 */
export function noteMorphPointerDown(e: PointerEvent): void {
  const target = e.target;
  if (!(target instanceof Element)) return;
  const el = target.closest('button, a, [role="button"], input, textarea, select, [tabindex], label') ?? target;
  if (el === document.body || el === document.documentElement) return;
  const rect = rectOf(el);
  if (!isUsableTriggerRect(rect, viewportSize())) return;
  lastPointerTrigger = { el, rect, radius: radiusOf(el, rect), t: Date.now() };
}

/**
 * 入队瞬间捕获触发元素快照：新鲜 pointer 目标优先，其次 activeElement；
 * 都不可用返回 null（程序化打开 → 138 入场，不报错）。
 */
export function captureMorphTrigger(): MorphTriggerSnapshot | null {
  const vp = viewportSize();
  const now = Date.now();
  if (lastPointerTrigger && now - lastPointerTrigger.t < 1500) {
    const p = lastPointerTrigger;
    if (p.el.isConnected) {
      const rect = rectOf(p.el);
      if (isUsableTriggerRect(rect, vp)) {
        return { rect, radius: radiusOf(p.el, rect), el: p.el, capturedAt: now };
      }
    } else if (isUsableTriggerRect(p.rect, vp)) {
      // 点击后触发元素已被卸载（如菜单项点后菜单关闭）：打开仍从按下处变形，
      // 但 el 置 null，关闭时按规矩回退 138。
      return { rect: p.rect, radius: p.radius, el: null, capturedAt: now };
    }
  }
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body) {
    const rect = rectOf(el);
    if (isUsableTriggerRect(rect, vp)) {
      return { rect, radius: radiusOf(el, rect), el, capturedAt: now };
    }
  }
  return null;
}

/** 关闭瞬间实测触发元素 rect：已卸载 / 无布局盒 / display:none / visibility:hidden / 全透明 → null。 */
export function measureLiveTriggerRect(el: Element | null): MorphRect | null {
  if (!el || !el.isConnected) return null;
  if (el.getClientRects().length === 0) return null;
  try {
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
  } catch {
    return null;
  }
  const rect = rectOf(el);
  return isUsableTriggerRect(rect, viewportSize()) ? rect : null;
}

/* ---------- 138 回退帧（与升级前 DialogHost 的入场/退场数值逐项一致） ---------- */

function fallbackInitial(offset: { x: number; y: number }, reduced: boolean): TargetAndTransition {
  return reduced
    ? { opacity: 0, x: Math.round(offset.x * 0.3), y: Math.round(offset.y * 0.3) + 2, scaleX: 0.985, scaleY: 0.985, filter: 'blur(2px)' }
    : { opacity: 0, x: offset.x, y: offset.y + 8, scaleX: 0.9, scaleY: 0.9, filter: 'blur(6px)' };
}
function fallbackExit(offset: { x: number; y: number }, reduced: boolean): TargetAndTransition {
  return reduced
    ? { opacity: 0, x: Math.round(offset.x * 0.2), y: Math.round(offset.y * 0.2) + 1, scaleX: 0.99, scaleY: 0.99, filter: 'blur(1px)' }
    : { opacity: 0, x: Math.round(offset.x * 0.6), y: Math.round(offset.y * 0.6) + 4, scaleX: 0.95, scaleY: 0.95, filter: 'blur(4px)' };
}
const SETTLED: TargetAndTransition = {
  opacity: 1, x: 0, y: 0, scaleX: 1, scaleY: 1, borderRadius: MORPH_CARD_RADIUS, filter: 'blur(0px)',
};

export interface MorphCardProps {
  snapshot: MorphTriggerSnapshot | null;
  /** 138 回退用的触发点（dialog.tsx 既有 captureTriggerPoint 结果） */
  originPoint: TriggerPoint | null;
  reduceMotion: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: (e: React.MouseEvent) => void;
  children: ReactNode;
}

/**
 * 弹窗卡片呈现层：每张卡一个实例（队列推进时新卡新实例、旧卡独立退场，
 * 动画控制互不串扰）。挂载后在布局阶段（绘制前）量真实卡片尺寸，
 * 定变形/回退路径并启动入场；退出走动态变体，关闭瞬间实测触发元素。
 */
export function MorphCard({ snapshot, originPoint, reduceMotion, className, style, onClick, children }: MorphCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const controls = useAnimationControls();

  const vp = viewportSize();
  const estimate = estimateDialogSize(vp);
  const estimateTarget = centeredTargetRect(estimate, vp);
  const estimateMorph = Boolean(snapshot && morphEligible(snapshot.rect, estimateTarget, vp));
  const offset = springOffset(originPoint, vp);

  const [mode, setMode] = useState<'morph' | 'fallback'>(estimateMorph ? 'morph' : 'fallback');
  const [transformOrigin, setTransformOrigin] = useState(
    estimateMorph ? '50% 50%' : springOrigin(originPoint, estimate, vp).css,
  );

  // 退出变体在关闭瞬间求值，读最新引用（触发元素存活状态以那一刻为准）。
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;
  const offsetRef = useRef(offset);
  offsetRef.current = offset;
  const measuredSizeRef = useRef<MorphSize>(estimate);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const size: MorphSize = { width: card.offsetWidth, height: card.offsetHeight };
    measuredSizeRef.current = size;
    const liveVp = viewportSize();
    const target = centeredTargetRect(size, liveVp);
    const snap = snapshotRef.current;
    const reduced = reduceRef.current;
    if (snap && morphEligible(snap.rect, target, liveVp)) {
      const from = reduced ? reducedMorphFrom(snap.rect, target) : snap.rect;
      const t = morphTransform(from, target);
      setMode('morph');
      setTransformOrigin('50% 50%');
      controls.set({
        opacity: 0, x: t.x, y: t.y, scaleX: t.scaleX, scaleY: t.scaleY,
        borderRadius: morphStartRadius(snap.radius, t),
        filter: reduced ? 'blur(2px)' : 'blur(4px)',
      });
      void controls.start({ ...SETTLED, transition: morphTransition('open', reduced) });
    } else {
      setMode('fallback');
      setTransformOrigin(springOrigin(originPoint, size, liveVp).css);
      controls.set(fallbackInitial(springOffset(originPoint, liveVp), reduced));
      void controls.start({
        ...SETTLED,
        transition: reduced ? MODAL_SPRING_REDUCED : MODAL_SPRING,
      });
    }
    // 只在挂载时启动入场：originPoint/snapshot 均为入队快照，实例生命周期内不变。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const variants: Variants = {
    initial: estimateMorph && snapshot
      ? (() => {
          const from = reduceMotion ? reducedMorphFrom(snapshot.rect, estimateTarget) : snapshot.rect;
          const t = morphTransform(from, estimateTarget);
          return {
            opacity: 0, x: t.x, y: t.y, scaleX: t.scaleX, scaleY: t.scaleY,
            borderRadius: morphStartRadius(snapshot.radius, t),
            filter: reduceMotion ? 'blur(2px)' : 'blur(4px)',
          } satisfies TargetAndTransition;
        })()
      : fallbackInitial(offset, reduceMotion),
    animate: SETTLED,
    // 动态退出变体：framer 在退场启动时求值，此时实测触发元素是否仍在。
    exit: () => {
      const reduced = reduceRef.current;
      const snap = snapshotRef.current;
      const card = cardRef.current;
      const size: MorphSize = card && card.offsetWidth > 0
        ? { width: card.offsetWidth, height: card.offsetHeight }
        : measuredSizeRef.current;
      const liveVp = viewportSize();
      const target = centeredTargetRect(size, liveVp);
      const live = snap ? measureLiveTriggerRect(snap.el) : null;
      const decision = resolveMorphExit(live, target, liveVp);
      if (decision.mode === 'morph' && snap) {
        const from = reduced ? reducedMorphFrom(decision.from, target, 0.45) : decision.from;
        const t = morphTransform(from, target);
        return {
          opacity: 0, x: t.x, y: t.y, scaleX: t.scaleX, scaleY: t.scaleY,
          borderRadius: morphStartRadius(snap.radius, t),
          filter: reduced ? 'blur(2px)' : 'blur(4px)',
          transition: morphTransition('exit', reduced),
        } satisfies TargetAndTransition;
      }
      return {
        ...fallbackExit(offsetRef.current, reduced),
        transition: reduced ? MODAL_SPRING_REDUCED : MODAL_SPRING,
      } satisfies TargetAndTransition;
    },
  };

  const morphing = mode === 'morph';
  return (
    <motion.div
      ref={cardRef}
      className={[className, morphing ? 'fx5-morph-card' : ''].filter(Boolean).join(' ')}
      style={{ ...style, transformOrigin }}
      onClick={onClick}
      role="dialog"
      aria-modal="true"
      variants={variants}
      initial="initial"
      animate={controls}
      exit="exit"
    >
      <motion.div
        className="fx5-morph-content"
        // 有触发快照时内容先藏起（路径由布局量测定夺，定夺在绘制前完成）；
        // 定为回退路径则无延迟淡入，与 138 入场同节奏。
        initial={snapshot ? { opacity: 0, y: reduceMotion ? 3 : 8 } : { opacity: 1, y: 0 }}
        animate={{ opacity: 1, y: 0 }}
        exit={morphing
          ? { opacity: 0, y: reduceMotion ? 2 : 4, transition: morphContentTransition('exit', reduceMotion) }
          : { opacity: 1, y: 0 }}
        transition={morphing
          ? morphContentTransition('open', reduceMotion)
          : { duration: 0.12, delay: 0, ease: [0.22, 1, 0.36, 1] as const }}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}
