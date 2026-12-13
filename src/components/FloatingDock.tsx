import { animate, motion, motionValue, type MotionValue } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import './fx/glass.css';
import './dg/dg.css';
import {
  DOCK_DRAG_LIFT_PX,
  DOCK_DRAG_LIFT_SCALE,
  DOCK_DRAG_MOUSE_START_PX,
  DOCK_DRAG_TOUCH_CANCEL_PX,
  DOCK_DRAG_TOUCH_HOLD_MS,
  clampDragCenterX,
  dropIndexForX,
  jigglePhaseFor,
  moveDockTab,
} from './dg/dockJiggle';
import { DG_DOCK_LENS_PX, dockDamp, dockLensCenterX, dockMagFactor, isTouchSlide } from './dg/dockMagnify';
import FluidGlassLayer from './fx4/FluidGlassLayer';
import { fluidHighlightState, fluidPointerPosition } from './fx4/fx4StageHelpers';

// 悬浮 Dock：版式借 Aceternity Floating Dock（GitHub aceternity/ui，
// 居中悬浮胶囊、玻璃底、弹簧按压），按用户要求去掉图标放大：
// 本站四栏图标+文字不变，选中态用滑动底片表示；手机与桌面同一套。
// 不用 liquid-glass-react：它的行内 transform 自居中会跟悬浮定位打架
// （2026-11-08 曾因此把栏目推出屏幕），这里用 left/right + margin
// auto 居中，不写 transform。
export interface FloatingDockItem {
  id: string;
  label: string;
  icon: ReactNode;
}

const TAB_CLASS = 'qz-floating-dock-tab';
// :focus-visible 写不进内联样式，随组件带一小段 <style>。
// 红点样式也放这里：旧的 .qz26-dock-unread 只挂在已死的 .qz-ios26-liquid-dock
// 选择器下，现役 Dock 里看不见；这里按现役 class 重新给一份，带弹出动画。
const TAB_CSS = `
/* 材质走共享玻璃 token（fx/glass.css，效果 16）：胶囊几何与四栏布局不变。
   Dock 按用户 2026-12-12 指令固定之前的白色：不随壁纸/系统深色/外观变色，
   文字与选中底片恒为深色配浅底。 */
.${TAB_CLASS} { color: rgba(44, 62, 80, .94); }
.${TAB_CLASS}[aria-current="page"] { color: #263b4f; }
.qz-floating-dock-pill-bg {
  background: rgba(38, 59, 79, .10);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.9), inset 0 -1px 0 rgba(38,59,79,.06);
}
.${TAB_CLASS}:focus-visible {
  outline: none;
  border-radius: 22px;
  box-shadow: inset 0 0 0 1.5px rgba(38, 59, 79, 0.55), 0 0 0 3px rgba(255, 255, 255, 0.65);
}
.qz-floating-dock .qz26-dock-icon-wrap {
  position: relative;
  display: inline-flex;
}
.qz-floating-dock .qz26-dock-unread {
  position: absolute;
  top: -1px;
  right: -3px;
  width: 6px;
  height: 6px;
  border: 1.5px solid rgba(255,255,255,.94);
  border-radius: 50%;
  background: #e56b7a;
  box-shadow: 0 0 0 2px rgba(229,107,122,.12);
  animation: qz26-dock-unread-in 320ms cubic-bezier(.2,.78,.22,1) both;
}
@keyframes qz26-dock-unread-in {
  from { transform: scale(0); }
  60% { transform: scale(1.35); }
  to { transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .qz-floating-dock .qz26-dock-unread { animation: none; }
}
@media (forced-colors: active) {
  .${TAB_CLASS}:focus-visible {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
`;

export default function FloatingDock({ items, activeItem, onItemChange, editing, onOrderChange, reducedMotion = false }: {
  items: FloatingDockItem[];
  activeItem: string;
  onItemChange: (id: string) => void;
  /** 抖动编辑模式：长按 Dock 图标进来后为真（苹果做法）；点按仍切页，拖动换位走 domvybe 判定。 */
  editing: boolean;
  /** 编辑模式里落位时调一次（松手才提交顺序，不在每次 pointermove 时调）。 */
  onOrderChange: (ids: string[]) => void;
  reducedMotion?: boolean;
}) {
  // fx4 批次5（241 流体玻璃）：高光团位置写入 nav 的 CSS 变量供 FluidGlassLayer 读取。
  // 只写变量、不触发重渲染；rAF 节流封顶帧率。底色与文字色完全不动，
  // 高光层 pointer-events:none 且在按钮之下，结构/导航/命中区不变。
  const navRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef(0);
  const fadeTimerRef = useRef(0);
  const pendingRef = useRef<{ x: number; y: number; pointerType: string } | null>(null);
  // D1 Dinggao Dock：液态放大 + 透镜。放大只写各按钮的 --dg-mag（图标
  // span 做 transform: scale），透镜只写 --dg-lens-x（自身 transform 位移）
  // 与透明度；布局、居中、滑动底片一律不动。鼠标悬停与手指划过都驱动放大
  // （手指要先横移成“划过”才起效，见 touchSlideRef）；reduced-motion
  // 与编辑模式下不放大、不显示透镜。
  const lensRef = useRef<HTMLSpanElement | null>(null);
  /** 手指划过放大：按下点与是否已成划过（只走 ref，不经过 React state）。 */
  const touchSlideRef = useRef<{
    pointerId: number;
    x0: number;
    y0: number;
    sliding: boolean;
  } | null>(null);
  const clearTouchSlide = () => { touchSlideRef.current = null; };
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabCentersRef = useRef<Array<number | undefined>>([]);
  const navGeomRef = useRef<{ left: number; width: number } | null>(null);
  const lensXRef = useRef<number | null>(null);
  const lastLensMsRef = useRef(0);

  // ---- 抖动模式手动拖拽（domvybe 按压判定思路，见 dockJiggle.ts）----
  // 拖动中只走 motion value，不经过 React state（PR #1065 教训：每
  // pointermove 一次 setState 会让整个 Shell 重渲染）。唯一的状态是
  // draggingId（拖起/落下那两刻各一次），用来给被拖图标抬层与放大。
  const [draggingId, setDraggingId] = useState<string | null>(null);
  /** 每栏横向位移（motion value，拖动跟随与让位都走它）。 */
  const itemXRef = useRef(new Map<string, MotionValue<number>>());
  const getItemX = (id: string): MotionValue<number> => {
    let mv = itemXRef.current.get(id);
    if (!mv) {
      mv = motionValue(0);
      itemXRef.current.set(id, mv);
    }
    return mv;
  };
  /** 每栏正在跑的位移动画（set 之前必须先停掉它，不然弹簧会把值写回去）。 */
  const itemAnimRef = useRef(new Map<string, { stop: () => void }>());
  const stopItemAnim = (id: string) => { itemAnimRef.current.get(id)?.stop(); };
  const setItemX = (id: string, value: number) => {
    stopItemAnim(id);
    getItemX(id).set(value);
  };
  const springItemX = (id: string, target: number, stiffness: number, damping: number) => {
    const mv = getItemX(id);
    stopItemAnim(id);
    if (reducedMotion) { mv.set(target); return; }
    itemAnimRef.current.set(id, animate(mv, target, { type: 'spring', stiffness, damping }));
  };
  /** 按下未成拖的那一笔（鼠标等 6px、手指等 320ms）。 */
  const pressRef = useRef<{
    id: string;
    pointerId: number;
    pointerType: string;
    x0: number;
    y0: number;
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  /** 进行中的拖拽（只读快照，拖动中不改 React state）。 */
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    fromIndex: number;
    startCenter: number;
    grabOffset: number;
    centers: number[];
    slotWidth: number;
    target: number;
  } | null>(null);
  /** 拖完紧跟的那次 click 要吞掉（松手后 click 会补发，编辑模式里点按不切页）。 */
  const suppressClickRef = useRef(false);

  const clearPress = () => {
    const press = pressRef.current;
    if (press?.timer) window.clearTimeout(press.timer);
    pressRef.current = null;
  };
  /** 把所有栏的位移清零（落位/取消时用；落位那一刻先由调用方按连续性算好再清）。 */
  const resetSiblingShifts = (exceptId?: string) => {
    for (const [id] of itemXRef.current) {
      if (id !== exceptId) setItemX(id, 0);
    }
  };
  // ---- 抖动拖拽：开始 / 跟随 / 落位 / 取消（domvybe 按压判定）----
  const startDockDrag = (press: { id: string; pointerId: number; x0: number; y0: number }) => {
    const nav = navRef.current;
    if (!nav) return;
    const fromIndex = items.findIndex((item) => item.id === press.id);
    if (fromIndex < 0) return;
    // 静止位置一次性量好（domvybe 的 updateGap 思路：按静止位置算落点，
    // 不靠速度、不靠动画中的布局；透镜放大不参与计算）。
    const centers = tabRefs.current.map((btn) => {
      if (!btn) return 0;
      const r = btn.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    if (centers.some((c) => c === 0)) return;
    const diffs = centers.slice(1).map((c, i) => c - centers[i]);
    const slotWidth = diffs.length ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 0;
    if (slotWidth <= 0) return;
    dragRef.current = {
      id: press.id,
      pointerId: press.pointerId,
      fromIndex,
      startCenter: centers[fromIndex],
      grabOffset: press.x0 - centers[fromIndex],
      centers,
      slotWidth,
      target: fromIndex,
    };
    setItemX(press.id, 0);
    setDraggingId(press.id);
  };

  const moveDockDrag = (pointerId: number, clientX: number) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    // 只看横向：纵向不管，拖不出 Dock 边缘（夹在两端栏中心之间）。
    const desiredCenter = clampDragCenterX(clientX - drag.grabOffset, drag.centers[0], drag.centers[drag.centers.length - 1]);
    setItemX(drag.id, desiredCenter - drag.startCenter);
    const target = dropIndexForX(desiredCenter, drag.centers);
    if (target === drag.target) return;
    drag.target = target;
    // 其余图标弹簧让位：落在拖起图标新位置前后的栏各挪一格宽。
    const from = drag.fromIndex;
    items.forEach((item, i) => {
      if (item.id === drag.id) return;
      let shift = 0;
      if (target > from && i > from && i <= target) shift = -drag.slotWidth;
      else if (target < from && i >= target && i < from) shift = drag.slotWidth;
      springItemX(item.id, shift, 550, 34);
    });
  };

  /** 松手落位（commit=true 提交顺序）或取消（commit=false 回原位）。
      suppressClick 只在 pointerup 后置真——松手后会补发一次 click 要吞掉；
      pointercancel / Esc 后没有 click，不置真，不然会吞掉下一次正常点按。 */
  const endDockDrag = (commit: boolean, suppressClick = false) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDraggingId(null);
    if (!drag) return;
    const dragX = getItemX(drag.id);
    if (commit && drag.target !== drag.fromIndex) {
      const ids = items.map((item) => item.id);
      const next = moveDockTab(ids, drag.fromIndex, drag.target);
      // 连续性：提交后该栏的新槽位中心就是原来第 target 个槽的中心；
      // 先把位移拨到“视觉不动”的值，再弹簧回 0；其余栏的新布局位移
      // 正好与让位位移抵消，直接清零，不会跳。
      const newCenter = drag.centers[drag.target];
      stopItemAnim(drag.id);
      dragX.set(drag.startCenter + dragX.get() - newCenter);
      resetSiblingShifts(drag.id);
      springItemX(drag.id, 0, 500, 30);
      onOrderChange(next);
    } else {
      resetSiblingShifts(drag.id);
      springItemX(drag.id, 0, 500, 30);
    }
    if (suppressClick) suppressClickRef.current = true;
  };

  const onEditTabPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    clearPress();
    const press = {
      id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      x0: e.clientX,
      y0: e.clientY,
      timer: null as ReturnType<typeof setTimeout> | null,
    };
    pressRef.current = press;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 非活动指针时忽略 */ }
    if (e.pointerType !== 'mouse') {
      // 手指：按住不动 320ms 再拖（domvybe 的 hold 判定）。
      press.timer = window.setTimeout(() => {
        if (pressRef.current === press && !dragRef.current) {
          pressRef.current = null;
          startDockDrag(press);
        }
      }, DOCK_DRAG_TOUCH_HOLD_MS);
    }
  };

  const onEditTabPointerMove = (e: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    const press = pressRef.current;
    const drag = dragRef.current;
    if (drag) {
      if (drag.pointerId !== e.pointerId) return;
      moveDockDrag(e.pointerId, e.clientX);
      return;
    }
    if (!press || press.id !== id || press.pointerId !== e.pointerId) return;
    const dx = e.clientX - press.x0;
    const dy = e.clientY - press.y0;
    if (press.pointerType === 'mouse') {
      // 鼠标：移 6px 就算拖；这一笔移动也要算进去，不然拖起瞬间会跳 6px。
      if (Math.hypot(dx, dy) >= DOCK_DRAG_MOUSE_START_PX) {
        pressRef.current = null;
        startDockDrag(press);
        moveDockDrag(press.pointerId, e.clientX);
      }
    } else if (Math.abs(dx) > DOCK_DRAG_TOUCH_CANCEL_PX) {
      // 320ms 前横移超过 8px：那是划过放大/点按，取消待拖，不挡后面的手势。
      clearPress();
    }
  };

  const onEditTabPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const press = pressRef.current;
    if (press && press.pointerId === e.pointerId) clearPress();
    if (dragRef.current?.pointerId === e.pointerId) endDockDrag(true, true);
  };

  const onEditTabPointerCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (pressRef.current?.pointerId === e.pointerId) clearPress();
    if (dragRef.current?.pointerId === e.pointerId) endDockDrag(false);
  };

  // Esc 取消拖拽（不提交顺序，图标弹回原位）。
  useEffect(() => {
    if (!draggingId) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') endDockDrag(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // endDockDrag 每渲染都新建，这里只在拖起/落下时重绑；拖动中 items 不变。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draggingId]);

  const writeHighlight = (active: boolean, clientX = 0, clientY = 0) => {
    const nav = navRef.current;
    if (!nav) return;
    const rect = nav.getBoundingClientRect();
    const position = fluidPointerPosition(clientX, clientY, rect);
    const state = fluidHighlightState(position, active, rect.width, rect.height, reducedMotion);
    nav.style.setProperty('--fx4-fx', `${state.xPx}px`);
    nav.style.setProperty('--fx4-fy', `${state.yPx}px`);
    nav.style.setProperty('--fx4-fopacity', String(state.opacity));
    nav.style.setProperty('--fx4-fscale', String(state.scale));
  };
  const updateDockMagnification = (clientX: number, pointerType: string, nowMs: number) => {
    const nav = navRef.current;
    if (!nav) return;
    // 编辑模式下不放大、不显示透镜：拖动时图标大小要稳定，透镜会跟拖动抢视觉。
    // 鼠标/笔是悬停驱动；手指是划过驱动——只有横移成“划过”才放大，轻点
    // 与竖划（滚页面）不放大。sliding 在 rAF 执行时才读 ref，不读调度时的快照。
    const isHover =
      ((pointerType === 'mouse' || pointerType === 'pen') ||
        (pointerType === 'touch' && touchSlideRef.current?.sliding === true)) &&
      !reducedMotion &&
      !editing;
    // Dock 几何取缓存（ResizeObserver 刷新）：Dock 是 fixed 定位，滚动
    // 不改 left/width；每帧不再读 getBoundingClientRect。
    let geom = navGeomRef.current;
    if (!geom) {
      const rect = nav.getBoundingClientRect();
      geom = { left: rect.left, width: rect.width };
      navGeomRef.current = geom;
    }
    const centers = tabCentersRef.current;
    for (let i = 0; i < tabRefs.current.length; i++) {
      const btn = tabRefs.current[i];
      if (!btn) continue;
      let centerX = centers[i];
      if (centerX === undefined) {
        const r = btn.getBoundingClientRect();
        centerX = r.left + r.width / 2;
        centers[i] = centerX;
      }
      const target = isHover ? dockMagFactor(Math.abs(clientX - centerX)) : 0;
      btn.style.setProperty('--dg-mag', target.toFixed(3));
    }
    const lens = lensRef.current;
    if (!lens) return;
    const dt = lastLensMsRef.current ? nowMs - lastLensMsRef.current : 16.7;
    lastLensMsRef.current = nowMs;
    if (isHover) {
      const targetX = dockLensCenterX(clientX - geom.left, geom.width);
      const nextX = dockDamp(lensXRef.current ?? targetX, targetX, dt);
      lensXRef.current = nextX;
      // 透镜横向走 transform（合成器层，不触发布局）；见 dg.css 注释。
      lens.style.setProperty('--dg-lens-x', `${nextX - DG_DOCK_LENS_PX / 2}px`);
      lens.style.setProperty('--dg-lens-opacity', '1');
    } else {
      lens.style.setProperty('--dg-lens-opacity', '0');
    }
  };
  const resetDockMagnification = () => {
    for (const btn of tabRefs.current) {
      if (btn) btn.style.setProperty('--dg-mag', '0');
    }
    lensXRef.current = null;
    lastLensMsRef.current = 0;
    lensRef.current?.style.setProperty('--dg-lens-opacity', '0');
  };
  const scheduleHighlight = (clientX: number, clientY: number, pointerType = 'mouse') => {
    pendingRef.current = { x: clientX, y: clientY, pointerType };
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame((nowMs) => {
      rafRef.current = 0;
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (!pending) return;
      writeHighlight(true, pending.x, pending.y);
      updateDockMagnification(pending.x, pending.pointerType, nowMs);
    });
  };
  const clearFade = () => {
    if (fadeTimerRef.current) window.clearTimeout(fadeTimerRef.current);
    fadeTimerRef.current = 0;
  };
  const onDockPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    clearFade();
    // 手指划过判定：横移成划过才起放大；竖向主导是滚页面，取消本次划过
    // 跟踪（手指之后再横漂也不补放大）。轻点几乎不动，永远到不了这一步。
    // 长按 520ms 由 App.tsx 的 moveDockLongPress 另行取消（移 10px 即取消），
    // 两边不打架：划过取消长按、长按不触发划过放大。
    if (e.pointerType === 'touch') {
      const slide = touchSlideRef.current;
      if (slide && slide.pointerId === e.pointerId && !slide.sliding) {
        const dx = e.clientX - slide.x0;
        const dy = e.clientY - slide.y0;
        if (isTouchSlide(dx, dy)) slide.sliding = true;
        else if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) >= 6) clearTouchSlide();
      }
    }
    scheduleHighlight(e.clientX, e.clientY, e.pointerType);
  };
  const onDockPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    clearFade();
    // 手指按下只记起点、不立刻放大（按下不动是点按/长按，不是划过）。
    // 不调 setPointerCapture：松手的 click 必须正常落到栏目按钮上
    // （PR #1065 教训：抢捕获会把点按重定向走）。
    if (e.pointerType === 'touch') {
      touchSlideRef.current = { pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, sliding: false };
    }
    writeHighlight(true, e.clientX, e.clientY);
  };
  const onDockPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    // 触摸松手后没有后续 move：高光停留片刻再缓缓回中心；鼠标悬停则继续跟随。
    if (e.pointerType !== 'touch') return;
    clearTouchSlide();
    // 松手透镜收回：直接复位，160/180ms 的 CSS 过渡把它收得平滑。
    resetDockMagnification();
    clearFade();
    fadeTimerRef.current = window.setTimeout(() => writeHighlight(false), 600);
  };
  const onDockPointerCancel = () => {
    clearTouchSlide();
    clearFade();
    writeHighlight(false);
    resetDockMagnification();
  };
  const onDockPointerLeave = () => {
    clearTouchSlide();
    clearFade();
    writeHighlight(false);
    resetDockMagnification();
  };

  // 进抖动模式瞬间把透镜收回（手指按住 520ms 进编辑那一刻，划过放大即停）。
  useEffect(() => {
    if (!editing) return;
    clearTouchSlide();
    resetDockMagnification();
    // resetDockMagnification 每渲染都新建，这里只在进/出编辑时跑。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  useEffect(() => {
    writeHighlight(false);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      clearFade();
      clearPress();
    };
    // 挂载时把高光放到正中心；reducedMotion 变化时重写一遍强度口径。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion]);

  // 图标中心缓存：挂载、栏位变化、选中切换（字重 400→600 会改文字宽）、
  // Dock 尺寸变化时刷新；指针移动期间不再读布局。
  useEffect(() => {
    const refresh = () => {
      tabCentersRef.current = tabRefs.current.map((btn) => {
        if (!btn) return undefined;
        const r = btn.getBoundingClientRect();
        return r.left + r.width / 2;
      });
      const nav = navRef.current;
      if (nav) {
        const r = nav.getBoundingClientRect();
        navGeomRef.current = { left: r.left, width: r.width };
      }
    };
    refresh();
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(refresh);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [items, activeItem]);

  // 单栏按钮：平时是普通 motion.button；编辑模式是手动拖拽的 motion.button
  // （domvybe 按压判定：鼠标移 6px 起拖、手指静按 320ms 起拖、320ms 前横移
  // 超 8px 取消；落点按静止位置算，不靠速度；松手才提交一次顺序）。
  // 被拖图标抬到玻璃之上（zIndex + 放大 + 上抬），其余栏弹簧让位；
  // 拖动跟随与让位只走 motion value，不经过 React state（PR #1065 教训）。
  // 抖动动画挂在内层内容 span 上（只动它的 rotate），按钮本体的 transform
  // 留给拖拽与落位动画，两边不打架。
  const renderTabButton = (item: FloatingDockItem, index: number) => {
    const active = item.id === activeItem;
    const phase = editing ? jigglePhaseFor(item.id) : null;
    const buttonStyle: CSSProperties = {
      position: 'relative',
      // 241：按钮层压在流体高光层之上，高光永不盖住文字与选中底片。
      zIndex: 1,
      flex: '1 1 0',
      minWidth: 0,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      padding: '6px 8px',
      border: 'none',
      background: 'none',
      fontSize: 11,
      lineHeight: 1.1,
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
      fontWeight: active ? 600 : 400,
      cursor: 'pointer',
      WebkitTapHighlightColor: 'transparent',
    };
    const content = (
      <>
        {active && (
          <motion.span
            layoutId="qz-floating-dock-pill"
            className="qz-floating-dock-pill-bg"
            aria-hidden="true"
            transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 38 }}
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: 22,
            }}
          />
        )}
        <span
          className={editing ? 'dg-dock-jiggling' : undefined}
          style={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
            ...(phase ? {
              '--dg-jiggle-angle': `${phase.angleDeg}deg`,
              '--dg-jiggle-duration': `${phase.durationMs}ms`,
              '--dg-jiggle-delay': `${phase.delayMs}ms`,
            } as CSSProperties : {}),
          }}
        >
          {/* D1：放大只动图标 span（transform: scale），文字不动。 */}
          <span className="dg-dock-icon" aria-hidden="true">{item.icon}</span>
          <span>{item.label}</span>
        </span>
      </>
    );
    if (editing) {
      const isDragging = draggingId === item.id;
      return (
        <motion.button
          key={item.id}
          ref={(el: HTMLButtonElement | null) => { tabRefs.current[index] = el; }}
          type="button"
          className={TAB_CLASS}
          aria-current={active ? 'page' : undefined}
          aria-label={item.label}
          onClick={() => {
            if (suppressClickRef.current) { suppressClickRef.current = false; return; }
            onItemChange(item.id);
          }}
          onPointerDown={(e) => onEditTabPointerDown(e, item.id)}
          onPointerMove={(e) => onEditTabPointerMove(e, item.id)}
          onPointerUp={onEditTabPointerUp}
          onPointerCancel={onEditTabPointerCancel}
          animate={isDragging ? { scale: DOCK_DRAG_LIFT_SCALE, y: -DOCK_DRAG_LIFT_PX } : { scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
          style={{
            ...buttonStyle,
            x: getItemX(item.id),
            zIndex: isDragging ? 3 : 1,
            // 横向拖拽归我们，纵向留给浏览器滚动（与之前 Reorder 的 pan-y 一致）。
            touchAction: 'pan-y',
          }}
        >
          {content}
        </motion.button>
      );
    }
    return (
      <motion.button
        key={item.id}
        ref={(el) => { tabRefs.current[index] = el; }}
        type="button"
        className={TAB_CLASS}
        aria-current={active ? 'page' : undefined}
        aria-label={item.label}
        onClick={() => onItemChange(item.id)}
        whileTap={reducedMotion ? undefined : { scale: 0.92 }}
        transition={{ duration: 0.15 }}
        style={buttonStyle}
      >
        {content}
      </motion.button>
    );
  };

  return (
    <nav
      ref={navRef}
      className="qz-floating-dock fx-glass"
      aria-label="主导航"
      onPointerMove={onDockPointerMove}
      onPointerDown={onDockPointerDown}
      onPointerUp={onDockPointerUp}
      onPointerCancel={onDockPointerCancel}
      onPointerLeave={onDockPointerLeave}
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 'calc(16px + env(safe-area-inset-bottom))',
        margin: '0 auto',
        width: 'min(360px, calc(100vw - 24px))',
        height: 56,
        zIndex: 50,
        display: 'flex',
        alignItems: 'center',
        padding: '0 7px',
        borderRadius: 28,
        userSelect: 'none',
        WebkitUserSelect: 'none',
        // 横向划过走指针事件驱动放大，纵向仍交给浏览器滚页面
        // （与抖动模式按钮的 pan-y 一致；不写 pan-x，不拦横划）。
        touchAction: 'pan-y',
      }}
    >
      <style>{TAB_CSS}</style>
      <FluidGlassLayer reducedMotion={reducedMotion} />
      {/* D1 Dinggao 液态透镜：跟随指针的圆形高光（CSS 近似 SDF 透镜，
          无 backdrop-filter、不写 transform、不参与布局与命中）。 */}
      <span ref={lensRef} className="dg-dock-lens" aria-hidden="true" />
      {items.map((item, index) => renderTabButton(item, index))}
    </nav>
  );
}
