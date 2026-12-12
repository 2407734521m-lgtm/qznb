import './fx4-tweet.css';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import BorderBeam from '../fx/BorderBeam';
import { SpotlightLayer } from '../fx/Spotlight';
import type { SpotlightBinding } from '../fx/Spotlight';
import { GlowingBorderLayer } from '../fx/GlowingEffect';
import {
  commentCountLabel,
  likeCountLabel,
  likePopMotion,
  tweetHandle,
  tweetMetaParts,
} from './fx4TweetHelpers';

/**
 * TweetCard 动态卡推文风外壳（fx4 259）：在原 .post 卡片结构上升级为推文风排版。
 * 只做呈现封装：光晕（Spotlight）/边框光（GlowingEffect）/置顶精选光束（BorderBeam）
 * 与原 PostList 内联写法逐项一致；入场仍由外层 fx3 BlurFade 承担；
 * 虚拟列表的 measureElement 测量挂在行容器上，本组件不改变行高测量方式，
 * 卡内排版高度变化由 TanStack 动态测量跟随（评论展开变高走的也是这条路）。
 */
export function TweetCard({ id, focused, posInSet, setSize, featured, spotlight, children }: {
  id: string;
  focused: boolean;
  posInSet: number;
  setSize: number;
  /** 置顶或精选：莓红光晕 + 边框光束（与原判定一致） */
  featured: boolean;
  spotlight: SpotlightBinding;
  children: ReactNode;
}) {
  const tone = featured ? 'berry' : 'warm';
  return (
    <motion.article
      id={id}
      className={`post fx4-tweet${focused ? ' post--focused' : ''}`}
      tabIndex={-1}
      initial={false}
      aria-posinset={posInSet}
      aria-setsize={setSize}
      onPointerMove={spotlight.onPointerMove}
      onPointerDown={spotlight.onPointerDown}
      onPointerUp={spotlight.onPointerUp}
      onPointerCancel={spotlight.onPointerCancel}
      onPointerLeave={spotlight.onPointerLeave}
    >
      <SpotlightLayer tone={tone} />
      <GlowingBorderLayer tone={tone} />
      {featured && <BorderBeam duration={9} color="rgba(180, 67, 85, .5)" />}
      {children}
    </motion.article>
  );
}

/**
 * 推文风卡头：头像 + 名字行（名字 @用户名 · 时间，置顶/精选徽章靠右）。
 * 保留 .hd/.nm/.tm 类名让主题层继续生效，推文排版由 fx4-tweet.css 叠加；
 * 资料未加载（name 为「…」且无 username）时不显示 @用户名，不编造。
 */
export function TweetHeader({ avatar, name, username, timeLabel, badges, profileTo }: {
  avatar: ReactNode;
  name: string;
  username?: string | null;
  timeLabel: string;
  badges?: ReactNode;
  /** 有值时头像与名字链到成员主页（A1 审计：动态卡 previously 不可点，首页墙已通、动态列表未通）。 */
  profileTo?: string | null;
}) {
  const handle = tweetHandle(username, name === '…' ? null : name);
  const parts = tweetMetaParts(handle, timeLabel);
  const avatarNode = profileTo
    ? <Link to={profileTo} className="fx4-tweet__profilelink" aria-label={`查看${name}的主页`}>{avatar}</Link>
    : avatar;
  const nameNode = profileTo
    ? <Link to={profileTo} className="fx4-tweet__profilelink"><span className="nm fx4-tweet__name" title={name}>{name}</span></Link>
    : <span className="nm fx4-tweet__name" title={name}>{name}</span>;
  return (
    <div className="hd fx4-tweet__hd">
      {avatarNode}
      <div className="fx4-tweet__id">
        <div className="fx4-tweet__nameline">
          {nameNode}
          {parts.map((part, index) => (
            <Fragment key={`${part}-${index}`}>
              {index > 0 && <span className="fx4-tweet__dot" aria-hidden="true">·</span>}
              <span className={handle && part === handle ? 'fx4-tweet__handle' : 'tm fx4-tweet__time'}>{part}</span>
            </Fragment>
          ))}
          {badges && <span className="fx4-tweet__badges">{badges}</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * 推文风点赞按钮：爱心 + 计数，点赞成功（liked 由假变真）时爱心弹出一次，
 * 与父级传入的 LikeBurst 粒子叠加；计数变化时新数字轻微上浮淡入。
 * 点赞数据逻辑仍在父级 toggleLike，本组件只做呈现与微动效。
 */
export function TweetLikeButton({ liked, count, onToggle, burst }: {
  liked: boolean;
  count: number;
  onToggle: () => void;
  burst?: ReactNode;
}) {
  const reduce = useReducedMotion();
  const pop = likePopMotion(!!reduce);
  const [popping, setPopping] = useState(false);
  const [countChanged, setCountChanged] = useState(false);
  const prevLikedRef = useRef(liked);
  const prevCountRef = useRef(count);

  useEffect(() => {
    const becameLiked = liked && !prevLikedRef.current;
    prevLikedRef.current = liked;
    if (!becameLiked) return undefined;
    setPopping(true);
    const timer = window.setTimeout(() => setPopping(false), pop.durationMs);
    return () => window.clearTimeout(timer);
  }, [liked, pop.durationMs]);

  useEffect(() => {
    if (count !== prevCountRef.current) {
      prevCountRef.current = count;
      setCountChanged(true);
    }
  }, [count]);

  const label = likeCountLabel(count);
  return (
    <button
      type="button"
      className={`fx4-tweet__act fx4-tweet__like${liked ? ' liked' : ''}${popping ? ' is-popping' : ''}`}
      style={{
        '--fx4-like-peak': pop.peakScale,
        '--fx4-like-dur': `${pop.durationMs}ms`,
      } as CSSProperties}
      onClick={onToggle}
      aria-pressed={liked}
      aria-label={liked ? '取消点赞' : '点赞'}
    >
      <span className="like-wrap fx4-tweet__act-icon">
        <svg className="like-ico" viewBox="0 0 24 24" aria-hidden="true" fill={liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z" /></svg>
        {burst}
      </span>
      {label && (
        <span
          key={count}
          className={`fx4-tweet__count${countChanged ? ' is-changed' : ''}`}
          onAnimationEnd={() => setCountChanged(false)}
        >
          {label}
        </span>
      )}
    </button>
  );
}

/**
 * 推文风评论按钮：气泡图标 + 计数；展开态气泡填充浅色并转强调色。
 * 展开/收起逻辑与 aria-expanded/aria-controls 与原按钮一致，
 * 无障碍名保持「N 条评论」。
 */
export function TweetCommentButton({ count, open, controlsId, onToggle }: {
  count: number;
  open: boolean;
  controlsId: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className={`fx4-tweet__act fx4-tweet__comment${open ? ' is-open' : ''}`}
      aria-expanded={open}
      aria-controls={controlsId}
      aria-label={`${count} 条评论`}
      onClick={onToggle}
    >
      <span className="fx4-tweet__act-icon">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill={open ? 'currentColor' : 'none'} fillOpacity={open ? 0.16 : undefined} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
      </span>
      <span className="fx4-tweet__count">{commentCountLabel(count)}</span>
    </button>
  );
}
