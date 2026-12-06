import './fx5-letter-physics.css';
import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useFx4InView } from '../fx4/useFx4InView';
import {
  chunkLetters,
  createBodies,
  entranceDone,
  entranceOffsetPx,
  entranceOpacity,
  groupLetterCount,
  letterFilter,
  letterTransform,
  physicsParams,
  stepPhysics,
} from './fx5PhysicsHelpers';
import type { LetterBody, LetterHome, LetterPhysicsVariant, PointerState } from './fx5PhysicsHelpers';

/**
 * LetterPhysics 字母物理（第五轮 462）：每个字是一个物理体——弹簧锚定原位 +
 * 重力微扰 + 指针/触摸推挤排斥 + 字间软碰撞，松手后弹性回位带过冲；
 * 静止时锚点带极轻微呼吸漂移（全动态）。位移 ≤18px、旋转 ≤8° 封顶
 * （英文小字行按字号缩放），单个模拟组 ≤16 个字母体、超长按词分组。
 *
 * 语义：容器保留全文 aria-label，逐字 span aria-hidden。
 * 性能：rAF 逐帧直写逐字 transform/filter，不触发 React 重渲染；
 * 离屏（useFx4InView）暂停模拟、滑回恢复；步长夹紧防掉帧跳变。
 * 减弱动效只减弱幅度/速度（封顶、推力、呼吸、刚度收小），不整卡静止。
 * 只动 transform/opacity/filter，无嵌套 backdrop-blur。
 *
 * 与既有效果的区别（重复处理）：fx4 LetterPullup 是入视一次的遮罩上拉落定，
 * 之后静止、无交互；本组件是持续物理模拟（可推挤、回弹、呼吸），
 * 入场也由弹簧释放完成。两者场景不同（一次性标题入场 vs 可玩的命运标题），并存不互替。
 */
function LetterPhysics({ text, as = 'span', id, className, variant = 'title' }: {
  text: string;
  as?: 'h1' | 'span';
  id?: string;
  className?: string;
  variant?: LetterPhysicsVariant;
}) {
  const reduce = Boolean(useReducedMotion());
  const { ref: inViewRef, inView } = useFx4InView<HTMLElement>({ rootMargin: '60px' });
  const rootRef = useRef<HTMLElement | null>(null);
  const groups = useMemo(() => chunkLetters(text), [text]);
  const params = useMemo(() => physicsParams(variant, reduce), [variant, reduce]);
  const entranceDy = entranceOffsetPx(variant, reduce);

  // 模拟状态：按组持有 bodies / homes / 逐字元素，全部走 ref 不进 React 状态
  const sim = useMemo(() => ({
    bodies: groups.map(group => createBodies(groupLetterCount(group))),
    homes: groups.map(group => Array.from({ length: groupLetterCount(group) }, () => ({ cx: 0, cy: 0 }) as LetterHome)),
    els: groups.map(group => Array.from({ length: groupLetterCount(group) }, () => null as HTMLSpanElement | null)),
  }), [groups]);
  const pointerRef = useRef<PointerState>({ x: 0, y: 0, active: false });
  const entranceStartRef = useRef<number | null>(null);
  const totalLetters = useMemo(() => groups.reduce((sum, g) => sum + groupLetterCount(g), 0), [groups]);

  const setRoot = useCallback((el: HTMLElement | null) => {
    rootRef.current = el;
    (inViewRef as { current: HTMLElement | null }).current = el;
  }, [inViewRef]);

  // 量字心原位：transform 不影响 offset 布局量，动画中原位稳定
  const measure = useCallback(() => {
    for (let g = 0; g < sim.els.length; g += 1) {
      for (let i = 0; i < sim.els[g].length; i += 1) {
        const el = sim.els[g][i];
        if (!el) continue;
        sim.homes[g][i] = {
          cx: el.offsetLeft + el.offsetWidth / 2,
          cy: el.offsetTop + el.offsetHeight / 2,
        };
      }
    }
  }, [sim]);

  // 尺寸变化 / 字体加载后重量原位
  useEffect(() => {
    measure();
    const root = rootRef.current;
    let observer: ResizeObserver | null = null;
    if (root && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => measure());
      observer.observe(root);
    }
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measure();
      }).catch(() => undefined);
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [measure]);

  // 主模拟循环：仅在视口内运行，离屏暂停、滑回恢复（入场只播一次）
  useEffect(() => {
    if (!inView) return undefined;
    measure();
    if (entranceStartRef.current === null) {
      entranceStartRef.current = performance.now();
      for (const bodies of sim.bodies) {
        for (const body of bodies) {
          body.dx = 0;
          body.dy = entranceDy;
          body.vx = 0;
          body.vy = 0;
          body.rot = 0;
          body.vrot = 0;
        }
      }
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dtMs = now - last;
      last = now;
      const entranceElapsed = now - (entranceStartRef.current ?? now);
      const fading = !entranceDone(entranceElapsed, totalLetters, reduce);
      let flatIndex = 0;
      for (let g = 0; g < sim.bodies.length; g += 1) {
        const bodies = sim.bodies[g];
        stepPhysics(bodies, sim.homes[g], dtMs, { tMs: now, pointer: pointerRef.current, params });
        for (let i = 0; i < bodies.length; i += 1) {
          const body: LetterBody = bodies[i];
          const el = sim.els[g][i];
          const opacity = entranceOpacity(entranceElapsed, flatIndex, reduce);
          if (opacity <= 0) {
            // 未释放：钉在入场偏移处，等逐字延迟到点再交给弹簧
            body.dx = 0;
            body.dy = entranceDy;
            body.vx = 0;
            body.vy = 0;
            body.rot = 0;
            body.vrot = 0;
          }
          if (el) {
            el.style.transform = letterTransform(body);
            el.style.filter = letterFilter(body, params);
            if (fading) el.style.opacity = String(opacity);
            else if (el.style.opacity !== '1') el.style.opacity = '1';
          }
          flatIndex += 1;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, measure, sim, params, entranceDy, reduce, totalLetters]);

  const updatePointer = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    pointerRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      active: true,
    };
  }, []);

  const clearPointer = useCallback(() => {
    pointerRef.current = { ...pointerRef.current, active: false };
  }, []);

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    // 触摸抬起即结束推挤；鼠标悬停继续生效直到移出
    if (event.pointerType !== 'mouse') clearPointer();
  }, [clearPointer]);

  const initialLetterStyle = useMemo<CSSProperties>(() => ({
    transform: `translate3d(0px, ${entranceDy}px, 0)`,
    opacity: 0,
  }), [entranceDy]);

  const Tag = as;
  return (
    <Tag
      ref={setRoot}
      id={id}
      className={['fx5-letter-physics', `fx5-letter-physics--${variant}`, className].filter(Boolean).join(' ')}
      aria-label={text}
      onPointerMove={updatePointer}
      onPointerDown={updatePointer}
      onPointerUp={handlePointerUp}
      onPointerCancel={clearPointer}
      onPointerLeave={clearPointer}
    >
      {groups.map((group, g) => {
        let letterIndex = -1;
        return group.map((token, t) => {
          if (token.isSpace) {
            return (
              <span key={`${g}-${t}`} className="fx5-letter-physics__space" aria-hidden="true">
                {' '}
              </span>
            );
          }
          letterIndex += 1;
          const li = letterIndex;
          return (
            <span
              key={`${g}-${t}`}
              ref={el => { sim.els[g][li] = el; }}
              className="fx5-letter-physics__letter"
              style={initialLetterStyle}
              aria-hidden="true"
            >
              {token.char}
            </span>
          );
        });
      })}
    </Tag>
  );
}

export default memo(LetterPhysics);
