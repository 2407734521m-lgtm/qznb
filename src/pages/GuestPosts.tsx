import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useThumbSignedUrlsWithStatus } from '../lib/media';
import { timeAgo } from '../lib/time';
import { dedupeById, needsExpand, parsePostParam } from '../lib/guestPaging';
import { FeedSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import PostMedia from '../components/PostMedia';
import './GuestPosts.css';
import './Guest.cruip.css';

type GuestPost = {
  id: number;
  author_name: string;
  content: string;
  image_url: string | null;
  created_at: string;
  section: 'feed' | 'daily';
  like_count: number | string;
  comment_count: number | string;
};

type Props = {
  section: 'all' | 'feed' | 'daily';
  onLoginRequired: () => void;
};

const PAGE_SIZE = 20;

// P2-4：?post= 定位不到时的小提示。
const POST_NOT_FOUND_HINT = '这条内容不在当前已加载的列表里，可点加载更多继续找';


function GuestPostCard({ post, imageUrl, imageFallbackUrl, imageSignFailed, onRetryImageSign, onLoginRequired, index, highlighted, autoExpand }: {
  post: GuestPost;
  imageUrl?: string;
  imageFallbackUrl?: string;
  imageSignFailed: boolean;
  onRetryImageSign: () => void;
  onLoginRequired: () => void;
  index: number;
  highlighted: boolean;
  autoExpand: boolean;
}) {
  const reduce = useReducedMotion();
  const name = post.author_name || '用户';
  // P2-7：正文 6 行折叠。?post= 定位到的卡片自动展开（P2-4 联动）。
  const [expanded, setExpanded] = useState(autoExpand);
  useEffect(() => {
    if (autoExpand) setExpanded(true);
  }, [autoExpand]);
  const collapsible = needsExpand(post.content);
  const clamped = collapsible && !expanded;
  return (
    <motion.article
      id={`guest-post-${post.id}`}
      className={`guest-post-card${highlighted ? ' guest-post-highlight' : ''}`}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: Math.min(index % 8 * 0.025, 0.16) }}
    >
      <div className="guest-post-author">
        <div className="guest-post-avatar">{name.slice(0, 1)}</div>
        <div className="guest-post-author-copy">
          <strong>{name}</strong>
          <span>{post.section === 'daily' ? '日常' : '动态'} · {timeAgo(post.created_at)}</span>
        </div>
        <span className="guest-post-visibility">公开</span>
      </div>

      <p className={`guest-post-content${clamped ? ' guest-post-content--clamped' : ''}`}>{post.content}</p>
      {collapsible && (
        <button
          type="button"
          className="guest-post-expand"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起' : '展开全文'}
        </button>
      )}

      {post.image_url && (
        imageUrl
          ? <PostMedia url={imageUrl} fallbackUrl={imageFallbackUrl} className="guest-post-image" autoPlayVideo={false} />
          : imageSignFailed
            ? <div className="guest-post-state" role="alert"><button type="button" className="guest-retry-button" onClick={onRetryImageSign}>图片加载失败，点击重试</button></div>
            : <div className="fx-skel-wrap" role="status" aria-label="图片加载中"><div className="fx-skel" style={{ width: '100%', height: 180 }} /></div>
      )}

      <div className="guest-post-actions">
        <button type="button" className="guest-post-login-cta" onClick={onLoginRequired}
          aria-label={`登录后点赞，当前有 ${Number(post.like_count) || 0} 个赞`}>
          <span className="guest-post-login-cta__heart" aria-hidden="true">♡</span>
          <span>{Number(post.like_count) || 0}</span>
          <span className="guest-post-login-cta__label">登录后点赞</span>
        </button>
        <button type="button" onClick={onLoginRequired}>评论 <span>{Number(post.comment_count) || 0}</span></button>
        {/* P3-3：游客举报入口，点后走登录引导再举报（不新造举报后端）。 */}
        <button type="button" onClick={onLoginRequired}>举报</button>
      </div>
    </motion.article>
  );
}

export default function GuestPosts({ section, onLoginRequired }: Props) {
  const [posts, setPosts] = useState<GuestPost[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const { urls: imageUrls, error: imageSignError, retry: retryImageSign } = useThumbSignedUrlsWithStatus('media', posts.map(post => post.image_url), '480');
  // P2-4：?post= 定位高亮。
  const [searchParams] = useSearchParams();
  const targetPostId = parsePostParam(searchParams.toString());
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [postNotFound, setPostNotFound] = useState(false);
  const focusDoneRef = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setPosts([]);
    setHasMore(false);
    setHighlightedId(null);
    setPostNotFound(false);
    focusDoneRef.current = null;
    void (async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc('guest_public_posts' as any, {
          p_section: section,
          p_limit: PAGE_SIZE,
          p_offset: 0,
        });
        if (!alive) return;
        if (rpcError) {
          setError('加载失败，请稍后重试。');
          setPosts([]);
          return;
        }
        const rows = (Array.isArray(data) ? data : []) as GuestPost[];
        setPosts(rows);
        setHasMore(rows.length === PAGE_SIZE);
      } catch {
        if (alive) setError('加载失败，请稍后重试。');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [section, reloadKey]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const { data, error: rpcError } = await supabase.rpc('guest_public_posts' as any, {
      p_section: section,
      p_limit: PAGE_SIZE,
      p_offset: posts.length,
    });
    setLoadingMore(false);
    if (rpcError) {
      setError('加载更多内容失败，请重试。');
      return;
    }
    const rows = (Array.isArray(data) ? data : []) as GuestPost[];
    // P2-1：按 id 去重，翻页期间有新帖插入也不重复展示。
    setPosts(current => dedupeById(current, rows));
    setHasMore(rows.length === PAGE_SIZE);
  }, [loadingMore, hasMore, posts.length, section]);

  // P2-1：哨兵无限滚动（仿 Home.tsx:414-430）：进入视口前 240px 即触发，
  // 触发后立即 disconnect，只加一页；无 IntersectionObserver 时保留手动按钮。
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const ioSupported = typeof window !== 'undefined' && 'IntersectionObserver' in window;
  useEffect(() => {
    if (!hasMore || loading || loadingMore || !ioSupported) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        void loadMore();
      }
    }, { rootMargin: '0px 0px 240px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, loadMore, ioSupported, posts.length]);

  // P2-4：?post= 定位。找到对应卡片时滚动定位 + 高亮 2 秒淡出（CSS 动画），
  // 并自动展开折叠正文；找不到时显示小提示，不报错、不跳登录。
  useEffect(() => {
    if (!targetPostId || loading) return;
    const targetId = Number(targetPostId);
    if (!Number.isFinite(targetId) || focusDoneRef.current === targetPostId) return;
    if (!posts.some(post => post.id === targetId)) {
      setPostNotFound(true);
      return;
    }
    focusDoneRef.current = targetPostId;
    setPostNotFound(false);
    setHighlightedId(targetId);
    const timer = window.setTimeout(() => {
      document.getElementById(`guest-post-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    const clear = window.setTimeout(() => setHighlightedId(null), 2600);
    return () => { window.clearTimeout(timer); window.clearTimeout(clear); };
  }, [targetPostId, loading, posts]);

  const title = section === 'daily' ? '日常' : section === 'feed' ? '动态' : '最新动态';
  return (
    <section className={`guest-posts${section === 'all' ? ' guest-posts-home' : ''}`}>
      {section !== 'all' && (
        <header className="guest-posts-heading guest-cruip-section-head">
          <span className="guest-eyebrow">PUBLIC COMMUNITY</span>
          <h1>{title}</h1>
          <p>
            可以自由浏览。登录后点赞、评论与发布。
          </p>
        </header>
      )}
      {section === 'all' && (
        <header className="guest-posts-heading guest-cruip-section-head">
          <span className="guest-eyebrow">LATEST POSTS</span>
          <h2>最新动态</h2>
          <p>所有公开动态与日常，按发布时间排列</p>
        </header>
      )}

      {showSkeleton && <FeedSkeleton count={2} />}
      {!loading && !error && postNotFound && (
        <div role="status" className="guest-post-state">{POST_NOT_FOUND_HINT}</div>
      )}
      {!loading && error && (
        <div role="alert" className="guest-post-state guest-post-error">
          <p style={{ margin: '0 0 12px' }}>{error}</p>
          <button type="button" className="guest-retry-button" onClick={() => setReloadKey(value => value + 1)}>重新加载</button>
        </div>
      )}
      {!loading && !error && posts.length === 0 && (
        <div className="guest-post-state guest-post-empty">
          <div className="guest-post-empty__art" aria-hidden="true">
            <svg viewBox="0 0 136 96" role="presentation">
              <ellipse cx="68" cy="83" rx="39" ry="5" fill="#edf1f4" />
              <rect x="34" y="20" width="68" height="53" rx="13" fill="#fff" stroke="#dfe5ea" strokeWidth="1.5" />
              <path d="M48 38h39M48 47h28" fill="none" stroke="#c8d2dc" strokeWidth="3" strokeLinecap="round" />
              <path d="M48 59h15" fill="none" stroke="#c8d2dc" strokeWidth="3" strokeLinecap="round" />
              <path d="m82 56 5 5 11-13" fill="none" stroke="#b0404f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              <path d="m22 26 2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#d9e4ec" />
              <circle cx="111" cy="35" r="4" fill="#e8edf1" />
            </svg>
          </div>
          <div className="guest-post-empty__copy">
            <h3>{section === 'daily' ? '这里还没有日常' : '这里还没有动态'}</h3>
            <p>{section === 'daily'
              ? '记录今天的小事，给生活留下一点痕迹。'
              : '先看看大家分享的内容，也可以登录后发布第一条动态。'}</p>
            <button type="button" className="guest-post-empty__button" onClick={onLoginRequired}>
              {section === 'daily' ? '登录后记录第一条日常' : '登录后发布第一条动态'}
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      )}

      <div className="guest-post-list">
        {posts.map((post, index) => (
          <GuestPostCard
            key={post.id}
            post={post}
            imageUrl={post.image_url ? (imageUrls[post.image_url]?.thumb ?? imageUrls[post.image_url]?.full) : undefined}
            imageFallbackUrl={post.image_url && imageUrls[post.image_url]?.thumb ? imageUrls[post.image_url]?.full : undefined}
            imageSignFailed={Boolean(post.image_url && imageSignError)}
            onRetryImageSign={retryImageSign}
            onLoginRequired={onLoginRequired}
            index={index}
            highlighted={highlightedId === post.id}
            autoExpand={highlightedId === post.id}
          />
        ))}
      </div>

      {!loading && !error && hasMore && (
        <>
          <div ref={sentinelRef} aria-hidden="true" />
          {!ioSupported && (
            <button type="button" className="guest-load-more" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? '正在加载…' : '加载更多动态'}</button>
          )}
          {ioSupported && loadingMore && (
            <div role="status" className="guest-post-state">正在加载更多…</div>
          )}
        </>
      )}
    </section>
  );
}
