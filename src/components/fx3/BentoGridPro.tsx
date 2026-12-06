import './fx3-discover.css';
import { useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ensureFxScrollPause } from '../fx/scrollPause';
import {
  bentoEntryIsActive,
  bentoStaggerDelayMs,
  normalizeBentoSize,
  resolveBentoAction,
} from './fx3DiscoverHelpers';
import type { BentoAction, BentoSize } from './fx3DiscoverHelpers';
import AnimatedNumber from '../fx4/AnimatedNumber';

/**
 * 发现页入口便当格（BentoGridPro，动效图鉴 170）：入口卡大小错落排布，
 * 带微光扫过、渐变底与图标动效；入口计数与导航由调用方传入，本组件不发请求。
 * 只动 transform/opacity，无 backdrop-blur；微光与图标浮动在离屏/滚动时暂停。
 * 与首页 51 MagicBento 相互独立，本组件只服务发现页入口区。
 */

export interface BentoEntry {
  id: string;
  title: string;
  subtitle: string;
  /** 右上角计数/状态小签，如「9 位成员」；不传则不显示 */
  meta?: string;
  /**
   * fx4 366：meta 为计数时可传数值与后缀，小签数字走逐位滚动呈现；
   * meta 文本仍作无障碍名与回落，计数口径由调用方原样传入。
   */
  metaValue?: number;
  metaSuffix?: string;
  icon: ReactNode;
  size: BentoSize;
}

export default function BentoGridPro({ entries, activeTab, onAction }: {
  entries: BentoEntry[];
  activeTab: 'feed' | 'albums';
  onAction: (action: BentoAction) => void;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const [inView, setInView] = useState(false);
  const [entered, setEntered] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // 进视口后播一次 stagger 入场；离屏暂停微光与图标浮动，回来继续。
  useEffect(() => {
    ensureFxScrollPause();
    const element = rootRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      setEntered(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      const visible = Boolean(entry?.isIntersecting);
      setInView(visible);
      if (visible) setEntered(true);
    }, { rootMargin: '80px 0px', threshold: 0 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (entries.length === 0) return null;

  return (
    <div
      ref={rootRef}
      className={['fx3-bento', entered && 'is-in', !inView && 'is-offscreen'].filter(Boolean).join(' ')}
      role="group"
      aria-label="发现页入口"
      style={{
        '--bento-rise': reduceMotion ? '4px' : '10px',
        '--bento-float': reduceMotion ? '1px' : '2px',
      } as CSSProperties}
    >
      {entries.map((entry, index) => {
        const active = bentoEntryIsActive(entry.id, activeTab);
        const action = resolveBentoAction(entry.id);
        return (
          <button
            key={entry.id}
            type="button"
            className={['fx3-bento-tile', `size-${normalizeBentoSize(entry.size)}`, active && 'is-active'].filter(Boolean).join(' ')}
            style={{ '--bento-delay': `${bentoStaggerDelayMs(index, reduceMotion)}ms` } as CSSProperties}
            aria-pressed={action.type === 'tab' ? active : undefined}
            aria-label={entry.meta ? `${entry.title}，${entry.meta}` : entry.title}
            onClick={() => onAction(action)}
          >
            <span className="fx3-bento-sheen" aria-hidden="true" />
            <span className="fx3-bento-icon" aria-hidden="true">{entry.icon}</span>
            {entry.meta && (
              <span className="fx3-bento-meta">
                {typeof entry.metaValue === 'number'
                  ? <AnimatedNumber value={entry.metaValue} suffix={entry.metaSuffix ?? ''} />
                  : entry.meta}
              </span>
            )}
            <span className="fx3-bento-texts">
              <span className="fx3-bento-title">{entry.title}</span>
              <span className="fx3-bento-subtitle">{entry.subtitle}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
