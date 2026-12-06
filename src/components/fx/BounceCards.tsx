import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';

/**
 * 弹跳卡堆（BounceCards）：改编自 React Bits BounceCards（MIT + Commons Clause），自研 CSS 版。
 * 精选动态迷你卡扇形叠放，IntersectionObserver 入场弹跳落定一次（只动 transform/opacity）；
 * 整堆是一个链接，点按进动态页；卡面仅作预览（aria-hidden，全文在下方帖子墙）。
 * prefers-reduced-motion 或无 IntersectionObserver 时静态落位，不留隐形内容。
 * 样式在 Home.vibe.css 的 fx2-bounce 小节。
 */

export interface BouncePostLike {
  id: number | string;
  is_featured?: boolean;
  pinned_at?: string | null;
  moderation_status?: string;
}

export type BounceTag = '精选' | '置顶' | '最新';

/**
 * 卡堆取数：已隐藏的帖子不入堆；以精选为门槛（无精选不渲染），
 * 精选不足上限时依次用置顶、最新补足；同层保持入参顺序（首页查询已按置顶/时间排好）。
 */
export function pickBouncePosts<T extends BouncePostLike>(posts: T[], max = 4): T[] {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (!limit) return [];
  const eligible = posts.filter(post => post.moderation_status !== 'hidden');
  const featured = eligible.filter(post => post.is_featured);
  if (!featured.length) return [];
  const pinned = eligible.filter(post => !post.is_featured && !!post.pinned_at);
  const rest = eligible.filter(post => !post.is_featured && !post.pinned_at);
  const seen = new Set<string>();
  const picked: T[] = [];
  for (const post of [...featured, ...pinned, ...rest]) {
    const key = String(post.id);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(post);
    if (picked.length >= limit) break;
  }
  return picked;
}

export function bounceTagOf(post: BouncePostLike): BounceTag {
  if (post.is_featured) return '精选';
  if (post.pinned_at) return '置顶';
  return '最新';
}

const TAG_CLASS: Record<BounceTag, string> = {
  '精选': 'fx2-bounce-tag-featured',
  '置顶': 'fx2-bounce-tag-pinned',
  '最新': 'fx2-bounce-tag-latest',
};

/** 扇形落位变量：横向展开量由 CSS 的 --fx2-bounce-spread 控制（窄屏自动收窄）。 */
export function bounceCardStyle(index: number, total: number): CSSProperties {
  const safeTotal = Math.max(1, total);
  const offset = index - (safeTotal - 1) / 2;
  return {
    '--fx2-bounce-d': String(offset),
    '--fx2-bounce-y': `${Math.abs(offset) * 5}px`,
    '--fx2-bounce-r': `${offset * 4.5}deg`,
    '--fx2-bounce-delay': `${index * 90}ms`,
    zIndex: index + 1,
  } as CSSProperties;
}

export interface BounceCardItem {
  id: number | string;
  author: string;
  excerpt: string;
  tag: BounceTag;
  avatarUrl?: string | null;
  timeLabel?: string;
}

export default function BounceCards({ items, to = '/feed', onNavigate }: {
  items: BounceCardItem[];
  /** 点卡堆去向，默认动态页 */
  to?: string;
  onNavigate?: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    // 数据异步到达：items 为空时不挂观察，填入后再挂，避免卡堆永远停在入场前状态。
    if (!items.length) return undefined;
    if (reduceMotion) {
      setShown(true);
      return undefined;
    }
    const element = wrapRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return undefined;
    }
    // 滚动恢复时挂载在视口上方：直接落位，避免回滚时才冒出来。
    if (element.getBoundingClientRect().bottom < 0) {
      setShown(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setShown(true);
        observer.disconnect();
      }
    }, { threshold: 0.2, rootMargin: '0px 0px -4% 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [reduceMotion, items.length]);

  if (!items.length) return null;

  return (
    <div className="fx2-bounce-wrap" ref={wrapRef}>
      <div className="fx2-bounce-head">
        <span className="fx2-bounce-title">精选动态</span>
        <span className="fx2-bounce-hint">点卡堆去动态页看看</span>
      </div>
      <Link
        className={`fx2-bounce${shown ? ' fx2-bounce-in' : ''}`}
        to={to}
        aria-label="精选动态卡堆，去动态页查看全部动态"
        onClick={onNavigate}
      >
        <span className="fx2-bounce-stack" aria-hidden="true">
          {/* 倒序渲染：精选排在数组前，倒序后落在扇面最前（右上层），不被最新卡盖住 */}
          {[...items].reverse().map((item, index) => (
            <span className="fx2-bounce-card" key={item.id} style={bounceCardStyle(index, items.length)}>
              <span className="fx2-bounce-card-top">
                {item.avatarUrl
                  ? <img className="fx2-bounce-avatar" src={item.avatarUrl} alt="" loading="lazy" />
                  : <span className="fx2-bounce-avatar fx2-bounce-avatar-fallback">{Array.from(item.author.trim())[0] ?? '成'}</span>}
                <span className="fx2-bounce-author">{item.author}</span>
                <span className={`fx2-bounce-tag ${TAG_CLASS[item.tag]}`}>{item.tag}</span>
              </span>
              <span className="fx2-bounce-excerpt">{item.excerpt}</span>
              {item.timeLabel && <span className="fx2-bounce-time">{item.timeLabel}</span>}
            </span>
          ))}
        </span>
      </Link>
    </div>
  );
}
