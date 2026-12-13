import { useEffect, useState } from 'react';
import SettingIcon from '../../SettingIcon';
import './fx6-icons.css';

/**
 * fx6 动效图标（免费动效资源站第 2 批，Animated Icons 来源、按描述自研）：
 * 铃铛摇晃 / 齿轮转动 / 下载箭头 / 对勾描画 / 垃圾桶盖 / 锁扣开合。
 * 气泡打字未做：Chat.tsx 已有 chatscope TypingIndicator（对方正在输入中），等价，跳过。
 *
 * 规矩：纯 CSS/SVG、只动 transform/opacity、颜色跟随 currentColor；
 * 挂载时播一次，循环态自动循环，点一下重播（key 换挂载重启 CSS 动画）；
 * prefers-reduced-motion 只减弱幅度（CSS 媒体查询里压成淡入淡出/静态描画）。
 * 全部 hooks 在组件顶部、任何提前返回之前。
 */

export type Fx6IconProps = {
  size?: number;
  /** 语义文案：给了就 role="img" + aria-label，否则装饰性 aria-hidden。 */
  label?: string;
  className?: string;
};

function useReplay() {
  const [tick, setTick] = useState(0);
  return { tick, replay: () => setTick(t => t + 1) };
}

function ariaProps(label?: string) {
  return label
    ? { role: 'img' as const, 'aria-label': label }
    : { 'aria-hidden': true as const };
}

/** 铃铛摇晃：新通知来了铃铛晃一晃；ring 为真时自动循环摇摆。 */
export function BellRingIcon({ size = 20, label, className, ring = false }: Fx6IconProps & { ring?: boolean }) {
  const { tick, replay } = useReplay();
  return (
    <span
      className={['fx6-icon', 'fx6-bell', ring ? 'is-ringing' : '', className].filter(Boolean).join(' ')}
      onClick={replay}
      {...ariaProps(label)}
    >
      <span key={tick} className="fx6-anim">
        <SettingIcon name="bell" size={size} />
      </span>
    </span>
  );
}

/** 齿轮转动：设置、处理中、机械感；spin 为真时持续慢转，否则挂载转一圈、点一下再转一圈。 */
export function GearSpinIcon({ size = 20, label, className, spin = false }: Fx6IconProps & { spin?: boolean }) {
  const { tick, replay } = useReplay();
  return (
    <span
      className={['fx6-icon', 'fx6-gear', spin ? 'is-spinning' : '', className].filter(Boolean).join(' ')}
      onClick={replay}
      {...ariaProps(label)}
    >
      <span key={tick} className="fx6-anim">
        <SettingIcon name="settings" size={size} />
      </span>
    </span>
  );
}

/** 下载箭头：箭头往下沉，暗示下载中；downloading 为真时自动循环下沉。 */
export function DownloadArrowIcon({ size = 20, label, className, downloading = false }: Fx6IconProps & { downloading?: boolean }) {
  const { tick, replay } = useReplay();
  return (
    <span
      className={['fx6-icon', 'fx6-download', downloading ? 'is-downloading' : '', className].filter(Boolean).join(' ')}
      onClick={replay}
      {...ariaProps(label)}
    >
      <span key={tick} className="fx6-anim">
        <SettingIcon name="download" size={size} />
      </span>
    </span>
  );
}

const ICON_STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

/**
 * 对勾描画：一笔勾出对勾，成功反馈；描画后停留、淡出、再描画，自动循环。
 * 注意：描画动画已有两处内嵌实现（BroadcastPopup.css、QianzhiIslandDownloadActivity.css），
 * 这里是首个可复用的通用组件；StatefulButton 成功态改用它，旧静态 CheckIcon 随之删除。
 */
export function CheckDrawIcon({ size = 20, label, className, strokeWidth = 2.4 }: Fx6IconProps & { strokeWidth?: number }) {
  const { tick, replay } = useReplay();
  return (
    <span
      className={['fx6-icon', 'fx6-check', className].filter(Boolean).join(' ')}
      onClick={replay}
      {...ariaProps(label)}
    >
      <svg key={tick} viewBox="0 0 24 24" width={size} height={size} {...ICON_STROKE} strokeWidth={strokeWidth} aria-hidden="true">
        <path className="fx6-check-path" d="M4 12.5 9.5 18 20 6.5" pathLength={1} />
      </svg>
    </span>
  );
}

/** 垃圾桶盖：删除时盖子弹开；盖子弹开合上，自动循环。 */
export function TrashLidIcon({ size = 20, label, className }: Fx6IconProps) {
  const { tick, replay } = useReplay();
  return (
    <span
      className={['fx6-icon', 'fx6-trash', className].filter(Boolean).join(' ')}
      onClick={replay}
      {...ariaProps(label)}
    >
      <svg key={tick} viewBox="0 0 24 24" width={size} height={size} {...ICON_STROKE} aria-hidden="true">
        <g className="fx6-trash-lid">
          <path d="M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6" />
          <path d="M3.5 6h17" />
        </g>
        <path d="M6 6.5h12l-1.1 11.2a2 2 0 0 1-2 1.8H9.1a2 2 0 0 1-2-1.8L6 6.5Z" />
        <path d="M10 10.5v5M14 10.5v5" />
      </svg>
    </span>
  );
}

/**
 * 锁扣开合：解锁、隐私、安全；open 为真时锁扣弹开、为假时扣回。
 * wasOpen 只记“曾经开过”，首挂未开过时不播合上动画，避免进页闪一下。
 */
export function LockShackleIcon({ size = 20, label, className, open = false }: Fx6IconProps & { open?: boolean }) {
  const { tick, replay } = useReplay();
  const [wasOpen, setWasOpen] = useState(open);
  useEffect(() => {
    if (open) setWasOpen(true);
  }, [open]);
  return (
    <span
      className={['fx6-icon', 'fx6-lock', open ? 'is-open' : '', !open && wasOpen ? 'is-closing' : '', className].filter(Boolean).join(' ')}
      onClick={replay}
      {...ariaProps(label)}
    >
      <svg key={tick} viewBox="0 0 24 24" width={size} height={size} {...ICON_STROKE} aria-hidden="true">
        <rect x="4.5" y="10" width="15" height="11" rx="2" />
        <path className="fx6-lock-shackle" d="M8 10V7a4 4 0 0 1 8 0v3" />
      </svg>
    </span>
  );
}
