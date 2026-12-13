import './fx6-micro.css';
import { useEffect, useRef, useState } from 'react';

/**
 * 免费动效站第 3 批 · 微交互（freefx-micro）。
 *
 * 先审计再落地：7 项里 4 项站内已有等价实现，直接跳过（见 PR 说明）——
 * switch-toggle（Konsta iOS 开关，styles-konsta-me.css 51×31 滑钮 + 弹簧位移）、
 * heart-burst（fx/LikeBurst 8 粒子 + TweetLikeButton 爱心回弹）、
 * copy-check（fx4/ScriptCopyBtn 复制图标变对勾 + 2 秒复位）、
 * pull-refresh（PullToRefresh 箭头随下拉旋转、刷新时转圈 + 状态文案）。
 * 本文件只补真正缺的三件，全部纯 CSS/SVG 自研，只动 transform/opacity，
 * 颜色跟随 currentColor，方向 A 清透冷色；零 SQL、纯前端。
 */

/** 播放/暂停图标：播放态与暂停态的类名（触发态切换，点一下变形）。 */
export function playPauseIconClass(playing: boolean): string {
  return playing ? 'fx6-playpause-svg is-playing' : 'fx6-playpause-svg is-paused';
}

/** 汉堡变叉图标：菜单开合态的类名（三条线变叉）。 */
export function burgerXClass(open: boolean): string {
  return open ? 'fx6-burgerx is-open' : 'fx6-burgerx';
}

/** 顶部提示条：滑入时长（停留）与收回时长（毫秒）。 */
export const FREEFX_TOP_TOAST_MS = 2200;
export const FREEFX_TOP_TOAST_LEAVE_MS = 280;

export type FreeFxTopToastPhase = 'hidden' | 'entering' | 'visible' | 'leaving';

/** 顶部提示条各阶段对应的类名：entering 在顶外、visible 落定、leaving 收回。 */
export function freeFxTopToastClass(phase: FreeFxTopToastPhase): string {
  if (phase === 'hidden') return 'fx6-top-toast is-hidden';
  if (phase === 'entering') return 'fx6-top-toast is-entering';
  if (phase === 'leaving') return 'fx6-top-toast is-leaving';
  return 'fx6-top-toast is-visible';
}

/**
 * 播放/暂停变形图标（play-pause）：点一下在播放三角与暂停双杠间变形。
 * 三角与双杠交叉淡化 + 各自缩放（transform-box: fill-box），无路径变形、无 JS 动画；
 * 装饰性图标，按钮自身的 aria-label 说明当前动作。
 */
export function PlayPauseIcon({ playing }: { playing: boolean }) {
  return (
    <span className="fx6-playpause" aria-hidden="true">
      <svg className={playPauseIconClass(playing)} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path className="fx6-playpause-play" d="M8 5.4v13.2c0 .8.9 1.3 1.6.9l10.2-6.6c.6-.4.6-1.4 0-1.8L9.6 4.5c-.7-.4-1.6.1-1.6.9Z" />
        <rect className="fx6-playpause-bar fx6-playpause-bar-left" x="6.4" y="5.4" width="3.4" height="13.2" rx="1.2" />
        <rect className="fx6-playpause-bar fx6-playpause-bar-right" x="14.2" y="5.4" width="3.4" height="13.2" rx="1.2" />
      </svg>
    </span>
  );
}

/**
 * 汉堡变叉图标（burger-x）：三条线，展开态上/下两条旋转拼成叉、中线淡出收拢。
 * 装饰性图标，按钮自身的 aria-expanded 说明菜单开合。
 */
export function BurgerXIcon({ open }: { open: boolean }) {
  return (
    <span className={burgerXClass(open)} aria-hidden="true">
      <span className="fx6-burgerx-line fx6-burgerx-line-1" />
      <span className="fx6-burgerx-line fx6-burgerx-line-2" />
      <span className="fx6-burgerx-line fx6-burgerx-line-3" />
    </span>
  );
}

/**
 * 顶部提示条（toast-in）：从顶部滑下来、停留后收回去。
 * toastKey 变化即播一次（key 变化重挂载，入场动画重播）；toastKey <= 0 不渲染。
 * role=status + aria-live，读屏可收到；减动效只做淡入淡出，不滑移。
 */
export default function FreeFxTopToast({ toastKey, message, durationMs = FREEFX_TOP_TOAST_MS }: {
  /** 变化即触发一次提示；<= 0 不显示 */
  toastKey: number;
  message: string;
  /** 停留时长（毫秒），默认 2200 */
  durationMs?: number;
}) {
  const [phase, setPhase] = useState<FreeFxTopToastPhase>('hidden');
  const [shownMessage, setShownMessage] = useState('');
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    if (toastKey <= 0) return undefined;
    setShownMessage(message);
    setPhase('entering');
    timersRef.current.forEach(timer => window.clearTimeout(timer));
    timersRef.current = [];
    // 下一帧落定（触发滑入过渡），停留后收回、再卸载。
    timersRef.current.push(window.setTimeout(() => setPhase('visible'), 30));
    timersRef.current.push(window.setTimeout(() => setPhase('leaving'), Math.max(0, durationMs) + 30));
    timersRef.current.push(window.setTimeout(() => setPhase('hidden'), Math.max(0, durationMs) + 30 + FREEFX_TOP_TOAST_LEAVE_MS));
    return () => {
      timersRef.current.forEach(timer => window.clearTimeout(timer));
      timersRef.current = [];
    };
  }, [toastKey, message, durationMs]);

  useEffect(() => () => {
    timersRef.current.forEach(timer => window.clearTimeout(timer));
    timersRef.current = [];
  }, []);

  if (phase === 'hidden') return null;
  return (
    <div key={toastKey} className={freeFxTopToastClass(phase)} role="status" aria-live="polite">
      <span className="fx6-top-toast-dot" aria-hidden="true" />
      <span>{shownMessage}</span>
    </div>
  );
}
