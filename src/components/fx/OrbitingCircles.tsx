import './fx2.css';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useReducedMotion } from 'framer-motion';
import { fallbackColorFor, initialOf } from './AvatarCircles';
import { ensureFxScrollPause } from './scrollPause';

/**
 * 轨道环绕（OrbitingCircles）：改编自 Magic UI OrbitingCircles（MIT），
 * 自研实现，无新依赖。两条轨道环绕中心头像缓慢旋转，头像小圆保持正向。
 *
 * 与原版不同的改造（本站手机优先）：
 * - 旋转走 WAAPI（element.animate，只动 transform），不依赖 CSS 关键帧；
 *   头像经 renderAvatar 注入（Member 传 Photo，失败自带首字兜底），
 *   缺省渲染首字+底色兜底（.fx2-orbit-fallback）。
 * - 暂停条件齐全：离屏（IntersectionObserver）、切后台
 *   （visibilitychange）、滚动中（.fx-scrolling，复用 scrollPause.ts）
 *   任一成立即暂停全部轨道动画，停稳恢复。
 * - prefers-reduced-motion：不创建动画，头像静止排布在轨道上。
 * - 轨道层 pointer-events:none，绝不挡中心头像与卡片点按。
 * - 目录为空（people 为空）不渲染。
 *
 * 样式类（fx2.css 批次 2 小节）：.fx2-orbit（层）、.fx2-orbit-ring /
 * .fx2-orbit-ring-1 / .fx2-orbit-ring-2（轨道环，--fx2-orbit-r 定半径、
 * --fx2-orbit-chip 定头像尺寸）、.fx2-orbit-item（定位槽）、
 * .fx2-orbit-item-inner（反向旋转保持正向）、.fx2-orbit-paused（暂停态）。
 */

export interface OrbitPerson {
  id: string;
  name: string;
  avatarPath?: string | null;
}

/** 轨道头像上限（两条轨道合计）。 */
export const ORBIT_MAX_PEOPLE = 8;

export interface OrbitSlot {
  ring: 0 | 1;
  /** 槽位角度（度，0 = 正上方，顺时针）。 */
  angle: number;
}

/** 取除本人外的前 max 位同学（保持目录原序）。 */
export function selectOrbitPeople<T extends { id: string }>(people: readonly T[], selfId: string, max: number = ORBIT_MAX_PEOPLE): T[] {
  if (!Array.isArray(people) || max <= 0) return [];
  return people.filter(person => person && person.id !== selfId).slice(0, Math.floor(max));
}

/**
 * 把 count 个头像分到两条轨道：内圈 floor(count/2) 个、外圈其余；
 * 每圈角度均布，外圈错开半个步距。count<=0 返回空。
 */
export function orbitSlots(count: number): OrbitSlot[] {
  if (!Number.isFinite(count) || count <= 0) return [];
  const total = Math.floor(count);
  const innerCount = Math.floor(total / 2);
  const outerCount = total - innerCount;
  const slots: OrbitSlot[] = [];
  for (let i = 0; i < innerCount; i++) {
    slots.push({ ring: 0, angle: (360 / innerCount) * i });
  }
  const outerOffset = outerCount > 0 ? 180 / outerCount : 0;
  for (let i = 0; i < outerCount; i++) {
    slots.push({ ring: 1, angle: outerOffset + (360 / outerCount) * i });
  }
  return slots;
}

export interface OrbitPauseInput {
  reducedMotion: boolean;
  inViewport: boolean;
  documentHidden: boolean;
  scrolling: boolean;
}

/** 任一暂停条件成立即暂停轨道旋转。 */
export function orbitIsPaused(input: OrbitPauseInput): boolean {
  return input.reducedMotion || !input.inViewport || input.documentHidden || input.scrolling;
}

/** 内圈一圈时长（ms）。 */
export const ORBIT_INNER_DURATION_MS = 26000;
/** 外圈一圈时长（ms，反向旋转）。 */
export const ORBIT_OUTER_DURATION_MS = 38000;

export default function OrbitingCircles({ people, className, renderAvatar }: {
  people: OrbitPerson[];
  className?: string;
  /**
   * 头像渲染注入（调用方传 Photo 等带签名链接的组件）；
   * 本组件不直接依赖 Photo/supabase 链，纯函数可在 node 环境单测。
   * 缺省时用首字+底色兜底。
   */
  renderAvatar?: (person: OrbitPerson) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const ringRefs = useRef<Array<HTMLDivElement | null>>([]);
  const innerRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const shown = people.slice(0, ORBIT_MAX_PEOPLE);
  const slots = orbitSlots(shown.length);
  const peopleKey = shown.map(person => person.id).join(',');

  useEffect(() => {
    ensureFxScrollPause();
    const root = rootRef.current;
    if (!root || reduce || shown.length === 0) return;

    const animations: Animation[] = [];
    ringRefs.current.forEach((ringEl, ringIndex) => {
      if (!ringEl || typeof ringEl.animate !== 'function') return;
      const duration = ringIndex === 0 ? ORBIT_INNER_DURATION_MS : ORBIT_OUTER_DURATION_MS;
      animations.push(ringEl.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
        { duration, iterations: Infinity, easing: 'linear', direction: ringIndex === 0 ? 'normal' : 'reverse' },
      ));
    });
    innerRefs.current.forEach((innerEl, itemIndex) => {
      if (!innerEl || typeof innerEl.animate !== 'function') return;
      const ring = slots[itemIndex]?.ring ?? 0;
      const duration = ring === 0 ? ORBIT_INNER_DURATION_MS : ORBIT_OUTER_DURATION_MS;
      // 头像反向旋转抵消轨道旋转，保持正向不倒转。
      animations.push(innerEl.animate(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-360deg)' }],
        { duration, iterations: Infinity, easing: 'linear', direction: ring === 0 ? 'normal' : 'reverse' },
      ));
    });
    if (animations.length === 0) return;

    let inViewport = true;
    const sync = () => {
      const paused = orbitIsPaused({
        reducedMotion: false,
        inViewport,
        documentHidden: document.hidden,
        scrolling: document.documentElement.classList.contains('fx-scrolling'),
      });
      animations.forEach(animation => { if (paused) animation.pause(); else animation.play(); });
      root.classList.toggle('fx2-orbit-paused', paused);
    };

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        inViewport = entry.isIntersecting;
        sync();
      }, { threshold: 0.05 });
      observer.observe(root);
    }
    const classObserver = new MutationObserver(sync);
    classObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('visibilitychange', sync);
    sync();

    return () => {
      animations.forEach(animation => animation.cancel());
      observer?.disconnect();
      classObserver.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
    // slots 由 peopleKey 决定，依赖 peopleKey 即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, peopleKey]);

  if (shown.length === 0) return null;

  const ringPeople: Array<Array<{ person: OrbitPerson; angle: number; index: number }>> = [[], []];
  shown.forEach((person, index) => {
    const slot = slots[index];
    if (slot) ringPeople[slot.ring].push({ person, angle: slot.angle, index });
  });

  return (
    <div ref={rootRef} className={'fx2-orbit' + (className ? ' ' + className : '')} aria-hidden="true">
      {ringPeople.map((items, ringIndex) => (
        <div
          key={ringIndex}
          ref={el => { ringRefs.current[ringIndex] = el; }}
          className={`fx2-orbit-ring fx2-orbit-ring-${ringIndex + 1}`}
        >
          {items.map(({ person, angle, index }) => (
            <span
              key={person.id}
              className="fx2-orbit-item"
              style={{ transform: `rotate(${angle}deg) translateY(calc(var(--fx2-orbit-r, 88px) * -1)) rotate(${-angle}deg)` }}
            >
              <span ref={el => { innerRefs.current[index] = el; }} className="fx2-orbit-item-inner">
                {renderAvatar ? renderAvatar(person) : (
                  <span className="fx2-orbit-fallback" style={{ background: fallbackColorFor(person.id) }}>
                    {initialOf(person.name || '同学')}
                  </span>
                )}
              </span>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
