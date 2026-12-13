import './fx3-dialog2.css';
import '../fx5/toast-physics.css';
import { useEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Toaster } from 'sonner';
import { clampVisibleToasts, toastDotClass, toastOffsets, TOAST_VISIBLE_MAX } from './fx3Dialog2';
import {
  squashScale,
  squashSettled,
  stepSpring,
  toastExitTiming,
  toastSpringEasing,
  toastSpringParams,
} from '../fx5/fx5StackHelpers';
import type { SpringState } from '../fx5/fx5StackHelpers';

/**
 * 通知堆叠（ToastStack，动效图鉴 139）：sonner 的呈现升级层。
 * - 最多同时露 3 条（visibleToasts），堆叠收拢/展开动画复用 sonner 内置
 *   （收拢时后层缩小错位，悬停/点按展开），不自造第二套堆叠引擎；
 * - 方向 A 样式：白卡细边框（fx3-dialog2.css）+ 状态色点（icons 注入色点，
 *   loading 保持 sonner 默认转圈）；
 * - 底部居中，手机端抬到 Dock 之上并叠加安全区（toastOffsets）。
 * 只改 Toaster 配置与样式：各处 toast.success/error 调用语义、时长与撤销 action 不变；
 * 个别调用自带 position（如撤销条的 bottom-center）仍按其自身配置走。
 *
 * fx5 批次1（421 ToastPhysics）：物理弹性只叠在呈现层，不动 sonner 的
 * 队列/时长/滑动/关闭逻辑——
 * - 入场过冲回弹与旧 toast 弹性让位：真实弹簧积分烘焙的 linear() 缓动
 *   （fx5StackHelpers.toastSpringEasing）注入 CSS 变量，重定时 sonner 的
 *   transform 过渡（toast-physics.css）；不支持 linear() 的浏览器注入贝塞尔兜底；
 * - 离场加速坠落：data-removed 态切重力 ease-in；
 * - 入场挤压形变：MutationObserver 盯住新 toast 的 data-mounted，
 *   用同一套弹簧积分驱动独立 scale 属性（纵向压扁→回弹拉伸→落定），
 *   不碰 sonner 的 transform，滑动/关闭手势零干扰；
 * - rAF 驱动，页面切后台自动暂停、回来继续（步长封顶不跳飞）；
 * - reduced-motion 换低过冲弹簧、形变幅度减半，动画保留。
 */

function Dot({ kind }: { kind: string }) {
  return <span className={toastDotClass(kind)} aria-hidden="true" />;
}

function supportsLinearEasing(): boolean {
  try {
    return typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 1)');
  } catch {
    return false;
  }
}

export default function FxToaster() {
  const offsets = toastOffsets();
  const reduce = useReducedMotion() ?? false;
  const hostRef = useRef<HTMLDivElement | null>(null);

  // 物理缓动变量：弹簧曲线按 reduced-motion 切换，注入 Toaster 根节点供 CSS 消费。
  const physicsVars = useMemo(() => {
    const linear = supportsLinearEasing();
    return {
      '--fx5-toast-spring': toastSpringEasing('enter', reduce, linear),
      '--fx5-toast-spring-soft': toastSpringEasing('yield', reduce, linear),
      '--fx5-toast-exit': toastExitTiming(reduce).easing,
    } as CSSProperties;
  }, [reduce]);

  // 入场挤压形变：盯住 sonner 容器的 data-mounted 变化，新 toast 一挂载就跑弹簧。
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const section = host.querySelector<HTMLElement>('[data-sonner-toaster]');
    if (!section || typeof MutationObserver === 'undefined') return undefined;

    const params = toastSpringParams('squash', reduce);
    const running = new Map<HTMLElement, number>();

    const clearSquash = (el: HTMLElement) => {
      el.style.removeProperty('scale');
      el.style.removeProperty('transform-origin');
    };

    const startSquash = (el: HTMLElement) => {
      if (el.dataset.fx5Squashed === '1') return;
      el.dataset.fx5Squashed = '1';
      let state: SpringState = { x: 0, v: 0 };
      let lastTs = 0;
      let elapsedMs = 0;
      el.style.transformOrigin = '50% 100%';
      const frame = (ts: number) => {
        // rAF 在页面隐藏时自动停帧；回来后 dt 封顶，弹簧不跳飞。
        const dt = lastTs === 0 ? 1 / 60 : Math.min((ts - lastTs) / 1000, 0.05);
        lastTs = ts;
        elapsedMs += dt * 1000;
        // 4 个子步积分保证刚性弹簧稳定（与 fx5StackHelpers 模拟口径一致）。
        for (let i = 0; i < 4; i += 1) state = stepSpring(state, 1, params, dt / 4);
        const { sx, sy } = squashScale(state.x, reduce);
        el.style.scale = `${sx.toFixed(4)} ${sy.toFixed(4)}`;
        if (squashSettled(state) || elapsedMs > 900 || el.dataset.removed === 'true') {
          running.delete(el);
          clearSquash(el);
          return;
        }
        running.set(el, window.requestAnimationFrame(frame));
      };
      running.set(el, window.requestAnimationFrame(frame));
    };

    const scanMounted = () => {
      section.querySelectorAll<HTMLElement>('[data-sonner-toast][data-mounted="true"]').forEach(startSquash);
    };

    const observer = new MutationObserver(mutations => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && mutation.target instanceof HTMLElement) {
          if (mutation.target.dataset.mounted === 'true') startSquash(mutation.target);
        } else if (mutation.type === 'childList') {
          scanMounted();
        }
      }
    });
    observer.observe(section, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-mounted'] });
    scanMounted();

    return () => {
      observer.disconnect();
      running.forEach(raf => window.cancelAnimationFrame(raf));
      running.forEach((_, el) => clearSquash(el));
      running.clear();
    };
  }, [reduce]);

  return (
    <div ref={hostRef}>
      <Toaster
        theme="light"
        position="bottom-center"
        duration={3000}
        gap={8}
        visibleToasts={clampVisibleToasts(TOAST_VISIBLE_MAX)}
        offset={offsets.offset}
        mobileOffset={offsets.mobileOffset}
        style={physicsVars}
        icons={{
          success: <Dot kind="success" />,
          error: <Dot kind="error" />,
          info: <Dot kind="info" />,
          warning: <Dot kind="warning" />,
        }}
        toastOptions={{
          style: {
            background: 'linear-gradient(145deg, rgba(255,255,255,.72), rgba(244,248,254,.72))',
            color: '#1f2a3a',
            border: '1px solid rgba(255,255,255,.96)',
            backdropFilter: 'blur(16px) saturate(1.48)',
            WebkitBackdropFilter: 'blur(16px) saturate(1.48)',
            borderRadius: 16,
            boxShadow: '0 12px 34px rgba(25,43,66,.16), inset 0 1px 0 #ffffff',
          },
        }}
      />
    </div>
  );
}
