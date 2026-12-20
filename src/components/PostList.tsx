import { errorMessage } from '../lib/errorMessage';
import { isSiteAdmin } from '../lib/roles';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import './PostList.layout.css';
import './PostList.longform.css';
import { supabase } from '../lib/supabase';
import { fetchRouteData, invalidateRouteDataCache, prefetchRouteData } from '../lib/routeDataCache';
import { invalidateHomeCache } from '../pages/Home';
import { useAuth } from '../auth';
import { useThumbSignedUrls, uploadMedia, uploadMediaWithProgress, downscaleImage, makeThumbFile, uploadThumbBestEffort, thumbPathFor, removeOwnedMedia } from '../lib/media';
import { timeAgo } from '../lib/time';
import { withRetry } from '../lib/retry';
import { fetchMembersByIds } from '../lib/memberDirectory';
import { addFavorite, unfavoriteWithUndo } from '../lib/favorites';
import { moderationBlockMessage, hasPendingReport } from '../lib/moderation';
import type { ProfileSummary as Profile } from '../types/profile';
import type { FeedPost as Post, FeedComment as Cmt } from '../types/content';
import { confirmDialog, alertDialog, promptDialog } from '../lib/dialog';
import { toast } from 'sonner';
import BlurImg from './fx/BlurImg';
import PostMedia from './PostMedia';
import BlurFade from './fx3/BlurFade';
import FxLoader from './fx3/FxLoader';
import FreeFxLoader from './fx6/loaders/FreeFxLoaders';
import { GlassActionButton } from './liquid-glass';
import CardStack from './fx3/CardStack';
import type { CardStackItem } from './fx3/CardStack';
import { blurFadeDelay } from './fx3/fx3Helpers';
import { isStackImageUrl, pickFeaturedPosts, stackExcerpt } from './fx3/fx3StackHelpers';
import LikeBurst from './fx/LikeBurst';
import { useSpotlight } from './fx/Spotlight';
import ShinyText from './fx/ShinyText';
import { TweetCard, TweetCommentButton, TweetHeader, TweetLikeButton } from './fx4/TweetCard';
import ShredderCard from './fx4/ShredderCard';
import LinkPreview from './fx4/LinkPreview';
import { shredWaitMs } from './fx4/fx4ShredHelpers';
import ScrollStack, { ScrollStackItem } from './fx4/ScrollStack';
import AnimatedCircularProgress from './fx/AnimatedCircularProgress';
import SmoothProgress from './fx/SmoothProgress';
import { FeedSkeleton, useDelayedLoading } from './fx/Skeleton';
import AppealButton from './AppealButton';
import ComposerToolbar from './ComposerToolbar';
import { renderRichText } from '../lib/richText';

type ImpressionPollOption = { id: number; label: string; voteCount: number };
type ImpressionPoll = {
  question: string;
  totalVotes: number;
  myOptionId: number | null;
  options: ImpressionPollOption[];
};
const DEFAULT_IMPRESSION_OPTIONS = ['阳光开朗', '安静慢热', '幽默有趣', '认真靠谱'];
const PAGE_SIZE = 30;

// 动态/日常第一页缓存：切页回来直接显示，不用等重拉；下拉刷新与本地改动时清掉。
// 只缓存帖子行本身（首屏骨架就卡在这一步），点赞/评论/头像等附属数据每次照常拉。
const FEED_FIRST_PAGE_KEY = (section: PostSection, searchQuery: string) =>
  `feed-first:${section}:${searchQuery.trim()}`;

/** 置顶帖排最前（pinned_at 倒序）；已隐藏的置顶帖不占置顶位，回到时间序。 */
function sortPinnedFirst(list: Post[]): Post[] {
  const pinned = list.filter(p => p.pinned_at && p.moderation_status !== 'hidden')
    .sort((a, b) => new Date(b.pinned_at as string).getTime() - new Date(a.pinned_at as string).getTime());
  if (!pinned.length) return list;
  const pinnedIds = new Set(pinned.map(p => p.id));
  return [...pinned, ...list.filter(p => !pinnedIds.has(p.id))];
}

/** A3：LIKE 通配符转义——用户输入的 % / _ / \ 不能当通配符用（Postgres LIKE 默认用 \ 转义）。 */
function escapeLike(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

async function queryFeedFirstPage(section: PostSection, searchQuery: string): Promise<Post[]> {
  let postQuery = supabase.from('posts').select('*').eq('section', section).is('deleted_at', null)
    .order('pinned_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false }).range(0, PAGE_SIZE - 1);
  if (searchQuery.trim()) postQuery = postQuery.ilike('content', `%${escapeLike(searchQuery.trim())}%`);
  const { data, error } = await postQuery;
  if (error) throw error;
  return sortPinnedFirst((data ?? []) as Post[]);
}

/** 导航预取用：Dock/顶栏按下时先把第一页拉进缓存，切页挂载直接命中。 */
export function prefetchFeedFirstPage(section: PostSection, searchQuery = ''): void {
  prefetchRouteData(FEED_FIRST_PAGE_KEY(section, searchQuery), () => queryFeedFirstPage(section, searchQuery));
}

/** 本地改动（发布/编辑/删除）与下拉刷新后清掉，下一拉取回最新。 */
export function invalidateFeedFirstPageCache(section?: PostSection): void {
  invalidateRouteDataCache(section ? `feed-first:${section}:` : 'feed-first:');
}


function Avatar({ p, url, fallbackUrl, size = 42, loading = 'lazy' }: { p?: Profile; url?: string; fallbackUrl?: string; size?: number; loading?: 'lazy' | 'eager' }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="av" style={{ width: size, height: size }}>
      <span aria-hidden="true">{(p?.display_name ?? p?.username ?? '?').slice(0, 1)}</span>
      {url && !failed ? <BlurImg src={url} fallbackSrc={fallbackUrl} alt="" loading={loading} onError={() => setFailed(true)} /> : null}
    </div>
  );
}
function PostImg({ url, fallbackUrl }: { url?: string; fallbackUrl?: string }) {
  return url ? <PostMedia url={url} fallbackUrl={fallbackUrl} /> : null;
}


export type PostSection = 'feed' | 'daily';

/**
 * 三栏动态流外壳（版式借自 Socially 的左导航/中动态流/右信息栏，只借排布不抄代码）。
 * 嵌入模式（表白墙内嵌的日常）不套三栏，保持原单栏；数据逻辑一律不动。
 */
const POST_LIST_RAIL_LINKS = [
  { to: '/feed', label: '动态' },
  { to: '/daily', label: '日常' },
  { to: '/love-wall', label: '表白墙' },
  { to: '/explore', label: '发现' },
  { to: '/home', label: '首页' },
];

function PostListShell({ embedded, side, children }: { embedded: boolean; side: ReactNode; children: ReactNode }) {
  if (embedded) return <>{children}</>;
  return (
    <div className="pl-shell">
      <nav className="pl-rail" aria-label="动态相关导航">
        <p className="pl-rail__title">去看看</p>
        {POST_LIST_RAIL_LINKS.map(link => (
          <NavLink key={link.to} to={link.to} className={({ isActive }) => isActive ? 'pl-rail__link is-active' : 'pl-rail__link'}>
            {link.label}
          </NavLink>
        ))}
      </nav>
      <div className="pl-main">{children}</div>
      <aside className="pl-side" aria-label="动态信息">{side}</aside>
    </div>
  );
}

function PostListEmptyState({ title, description, actionLabel, onAction, compact = false }: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}) {
  return (
    <section className={`postlist-empty-state${compact ? ' is-compact' : ''}`} aria-live="polite">
      {!compact && (
        <div className="postlist-empty-state__art" aria-hidden="true">
          <svg viewBox="0 0 136 96" role="presentation">
            <ellipse cx="68" cy="83" rx="39" ry="5" fill="#edf1f4" />
            <rect x="34" y="20" width="68" height="53" rx="13" fill="#fff" stroke="#dfe5ea" strokeWidth="1.5" />
            <path d="M48 38h39M48 47h28" fill="none" stroke="#c8d2dc" strokeWidth="3" strokeLinecap="round" />
            <path d="M48 59h15" fill="none" stroke="#c8d2dc" strokeWidth="3" strokeLinecap="round" />
            <path d="M82 56l5 5 11-13" fill="none" stroke="#b0404f" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M22 26l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#d9e4ec" />
            <circle cx="111" cy="35" r="4" fill="#e8edf1" />
          </svg>
        </div>
      )}
      <div className="postlist-empty-state__copy">
        <h2>{title}</h2>
        <p>{description}</p>
        {actionLabel && onAction && (
          <button type="button" onClick={onAction}>
            {actionLabel}<span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </section>
  );
}

/** 右栏信息卡：只展示已加载数据的派生统计，不新增任何请求。 */
function PostListSidePanels({ section, loadedCount, myCount, totalLikes }: {
  section: PostSection; loadedCount: number; myCount: number; totalLikes: number;
}) {
  const isFeed = section === 'feed';
  return (
    <>
      <section className="pl-panel" aria-label={isFeed ? '关于动态' : '关于日常'}>
        <h2 className="pl-panel__title">{isFeed ? '关于动态' : '关于日常'}</h2>
        <p className="pl-panel__body">
          {isFeed
            ? '在这里发一条动态，或发起一次匿名印象投票。全部动态可以看到所有同学的内容，切到好友动态只看好友。'
            : '记录生活里的小片段：今天吃了什么、看到了什么、想到了什么，都可以留在这里。'}
        </p>
      </section>
      <section className="pl-panel" aria-label="本页统计">
        <h2 className="pl-panel__title">本页统计</h2>
        <div className="pl-panel__stat"><span>已加载</span><strong>{loadedCount} 条</strong></div>
        <div className="pl-panel__stat"><span>其中我的</span><strong>{myCount} 条</strong></div>
        <div className="pl-panel__stat"><span>共收到赞</span><strong>{totalLikes} 个</strong></div>
      </section>
    </>
  );
}

export default function PostList({ section, searchQuery = '', embedded = false, focusPostId = null, openComposer = false, scrollStack = false }: { section: PostSection; searchQuery?: string; embedded?: boolean; focusPostId?: number | null; openComposer?: boolean; scrollStack?: boolean }) {
  const nav = useNavigate();
  const me = useAuth().session!.user.id; const reduce = useReducedMotion();
  // 效果批次2：帖子卡光晕（桌面跟随、触屏点按亮一下；数据逻辑零改动）
  const spotlight = useSpotlight();
  const isFeed = section === 'feed';
  const [posts, setPosts] = useState<Post[]>([]);
  // 首屏骨架只显示一次：搜索换词会重复拉取，那时列表留在原地不闪骨架。
  const [initialLoading, setInitialLoading] = useState(true);
  const showSkeleton = useDelayedLoading(initialLoading);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const avatarUrls = useThumbSignedUrls('avatars', Object.values(profiles).map(p => p.avatar_path), '128');
  const postImageUrls = useThumbSignedUrls('media', posts.map(p => p.image_url), '480');
  const [likes, setLikes] = useState<Record<number, number>>({});
  const [liked, setLiked] = useState<Record<number, boolean>>({});
  // 收藏态：帖子 id → 是否已收藏（favorites 表，target_type='post'）。
  const [favorited, setFavorited] = useState<Record<number, boolean>>({});
  // 收藏态的 ref 镜像：撤销窗口到期时再判一次——5 秒内用户又重新收藏过
  // 就跳过删除，别把刚插回去的行删掉。
  const favoritedRef = useRef<Record<number, boolean>>({});
  const setFav = (id: number, value: boolean) => {
    favoritedRef.current = { ...favoritedRef.current, [id]: value };
    setFavorited(current => ({ ...current, [id]: value }));
  };
  // 点赞爆裂：仅记录最近一次「未赞→已赞」成功的帖子，播完即清（纯视觉，不动点赞数据逻辑）。
  const [likeBurst, setLikeBurst] = useState<{ id: number; key: number } | null>(null);
  // fx4 310 碎纸机：删除请求成功后置位播碎纸动画，动画期间帖子仍留在列表里
  // （虚拟行高/滚动零改动），播完走既有移除路径（cleanup + load 重拉）。
  const [shreddingPostId, setShreddingPostId] = useState<number | null>(null);
  const [cmts, setCmts] = useState<Record<number, Cmt[]>>({});
  const [openCmt, setOpenCmt] = useState<Record<number, boolean>>({});
  const [cmtText, setCmtText] = useState<Record<number, string>>({});
  const [sendingComment, setSendingComment] = useState<Record<number, boolean>>({});
  const [highlightedPostId, setHighlightedPostId] = useState<number | null>(null);
  const focusedPostRef = useRef<number | null>(null);
  const [text, setText] = useState(''); const [img, setImg] = useState<File | null>(null);
  const [impressionEnabled, setImpressionEnabled] = useState(false);
  const [impressionQuestion, setImpressionQuestion] = useState('你觉得我给人的第一印象是？');
  const [impressionOptions, setImpressionOptions] = useState<string[]>(DEFAULT_IMPRESSION_OPTIONS);
  const [impressionPolls, setImpressionPolls] = useState<Record<number, ImpressionPoll>>({});
  const [votingPostId, setVotingPostId] = useState<number | null>(null);
  const [upPct, setUpPct] = useState<number | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  // 发布按钮状态机（fx3 171）：状态只做呈现反馈，发布逻辑仍走 publish() 原路径。
  const [isAdmin, setIsAdmin] = useState(false);
  const [editPostId, setEditPostId] = useState<number | null>(null);
  const [editPostText, setEditPostText] = useState('');
  const [editPostImage, setEditPostImage] = useState<File | null>(null);
  const [removePostImage, setRemovePostImage] = useState(false);
  const [editPostBusy, setEditPostBusy] = useState(false);
  const [editCommentId, setEditCommentId] = useState<number | null>(null);
  const [editCommentText, setEditCommentText] = useState('');
  const [editCommentBusy, setEditCommentBusy] = useState(false);
  const [feedScope, setFeedScope] = useState<'all' | 'friends'>('all');
  const [friendIds, setFriendIds] = useState<string[]>([]);
  // F8：好友列表读取失败时记失败态——好友视图下在筛选行旁提示并给重试，不擅自切回全部视图。
  const [friendIdsFailed, setFriendIdsFailed] = useState(false);
  // A2：我拉黑的成员——动态/日常列表在客户端过滤掉他们的内容（服务端 posts 直读无拉黑概念；
  // 表白墙侧在 love_wall_published() 里过滤，见迁移 20261212…）。读取失败时不过滤（不误藏）。
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const fref = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const composerBlockRef = useRef<HTMLDivElement | null>(null);
  const postListRef = useRef<HTMLDivElement | null>(null);
  // 精选卡堆容器（fx3 151）：高度变化时同步重测虚拟列表 scrollMargin。
  const stackBlockRef = useRef<HTMLDivElement | null>(null);
  const [postListOffset, setPostListOffset] = useState(0);

  async function refreshImpressionPolls(postIds: number[]) {
    if (!postIds.length) return;
    const { data: pollRows, error } = await (supabase as any).rpc(
      'get_post_impression_poll_results',
      { p_post_ids: postIds },
    );
    // Keep the last known results when a transient request fails.
    if (error) return;

    const grouped: Record<number, ImpressionPoll> = {};
    for (const row of (pollRows ?? []) as Array<Record<string, any>>) {
      const postId = Number(row.post_id);
      if (!Number.isFinite(postId)) continue;
      if (!grouped[postId]) {
        grouped[postId] = {
          question: String(row.question ?? ''),
          totalVotes: Number(row.total_votes ?? 0),
          myOptionId: row.my_option_id == null ? null : Number(row.my_option_id),
          options: [],
        };
      }
      grouped[postId].options.push({
        id: Number(row.option_id),
        label: String(row.option_label ?? ''),
        voteCount: Number(row.vote_count ?? 0),
      });
    }
    setImpressionPolls(current => {
      const next = { ...current };
      postIds.forEach(postId => { delete next[postId]; });
      return { ...next, ...grouped };
    });
  }

  async function load(append = false) {
    try {
    const offset = append ? posts.length : 0;
    let list: Post[];
    if (append) {
      let postQuery = supabase.from('posts').select('*').eq('section', section).is('deleted_at', null)
        .order('pinned_at', { ascending: false, nullsFirst: false })
        .order('created_at', { ascending: false }).range(offset, offset + PAGE_SIZE - 1);
      if (searchQuery.trim()) postQuery = postQuery.ilike('content', `%${escapeLike(searchQuery.trim())}%`);
      const { data: ps, error: loadError } = await postQuery;
      if (loadError) {
        // 主查询失败不要静默显示“这里还没有动态”空态，要明确告诉用户加载失败。
        toast.error('动态加载失败，请稍后重试');
        return;
      }
      list = sortPinnedFirst((ps ?? []) as Post[]);
    } else {
      // 第一页走 5 分钟内存缓存：切页回来直接显示，不等重拉；
      // 缓存里没有（首次进、过期、刚清过）才发请求，失败照常报错。
      try {
        list = await fetchRouteData(FEED_FIRST_PAGE_KEY(section, searchQuery), () => queryFeedFirstPage(section, searchQuery));
      } catch {
        toast.error('动态加载失败，请稍后重试');
        return;
      }
    }
    if (append) setPosts(current => [...current, ...list]); else setPosts(list);
    setHasMore(list.length === PAGE_SIZE);
    // 帖子一上屏就撤掉骨架屏，不等点赞/评论等附属数据慢慢回来；
    // 附属查询中途出错也不让骨架永远赖在列表底部（finally 兜底）。
    setInitialLoading(false);
    if (!list.length) { if (isFeed) setImpressionPolls({}); return; }
    const ids = [...new Set(list.map(p => p.author_id))];
    const pids = list.map(p => p.id);
    if (isFeed) await refreshImpressionPolls(pids);
    // R1：普通成员直读他人 profiles 行会被 RLS 静默过滤，作者名会掉成 …，改走 member_directory RPC。
    const pm: Record<string, Profile> = await fetchMembersByIds(ids);
    if (append) setProfiles(current => ({ ...current, ...pm })); else setProfiles(pm);
    const { data: lk } = await supabase.from('post_likes').select('post_id, profile_id').in('post_id', pids);
    const cnt: Record<number, number> = {}; const mine: Record<number, boolean> = {};
    (lk ?? []).forEach((r: any) => { cnt[r.post_id] = (cnt[r.post_id] || 0) + 1; if (r.profile_id === me) mine[r.post_id] = true; });
    if (append) { setLikes(current => ({ ...current, ...cnt })); setLiked(current => ({ ...current, ...mine })); }
    else { setLikes(cnt); setLiked(mine); }
    // 收藏态与点赞同一批拉取：只读自己的 favorites 行（RLS f_sel）。
    const { data: fv } = await supabase.from('favorites').select('target_id')
      .eq('profile_id', me).eq('target_type', 'post').in('target_id', pids.map(String));
    const fav: Record<number, boolean> = {};
    (fv ?? []).forEach((r: any) => { fav[Number(r.target_id)] = true; });
    if (append) { favoritedRef.current = { ...favoritedRef.current, ...fav }; setFavorited(current => ({ ...current, ...fav })); }
    else { favoritedRef.current = fav; setFavorited(fav); }
    const { data: cs } = await supabase.from('comments').select('*').is('deleted_at', null).in('post_id', pids).order('created_at');
    const cm: Record<number, Cmt[]> = {}; const aids = new Set<string>();
    (cs ?? []).forEach((c: any) => { (cm[c.post_id] = cm[c.post_id] || []).push(c); aids.add(c.author_id); });
    if (append) setCmts(current => ({ ...current, ...cm })); else setCmts(cm);
    const missing = [...aids].filter(a => !pm[a]);
    if (missing.length) {
      const pm2 = { ...pm, ...(await fetchMembersByIds(missing)) };
      if (append) setProfiles(current => ({ ...current, ...pm2 })); else setProfiles(pm2);
    }
    const { data: r } = await supabase.rpc('my_role');
    setIsAdmin(isSiteAdmin(r));
    } finally {
      setInitialLoading(false);
    }
  }
  useEffect(() => { void load(); }, [searchQuery]);

  async function loadMore() {
    if (loadingMore || !hasMore || initialLoading) return;
    setLoadingMore(true);
    try { await load(true); } finally { setLoadingMore(false); }
  }
  // F8：好友列表读取失败时记 friendIdsFailed（好友视图下提示 + 重试）；成功后清掉。
  // 重试入口与初次加载共用同一 RPC；失败时保留上一次拿到的好友列表，不清空。
  async function reloadFriendIds() {
    const { data, error } = await supabase.rpc('my_friends');
    if (error) { setFriendIdsFailed(true); return; }
    setFriendIds(((data ?? []) as Array<{ id: string }>).map(item => item.id));
    setFriendIdsFailed(false);
  }
  useEffect(() => {
    if (!isFeed) return;
    let alive = true;
    supabase.rpc('my_friends').then(
      ({ data, error }) => {
        if (!alive) return;
        if (error) { setFriendIdsFailed(true); return; }
        setFriendIds(((data ?? []) as Array<{ id: string }>).map(item => item.id));
        setFriendIdsFailed(false);
      },
      () => { if (alive) setFriendIdsFailed(true); },
    );
    return () => { alive = false; };
  }, [me]);
  useEffect(() => {
    let alive = true;
    supabase.rpc('my_blocked_members').then(
      ({ data, error }) => {
        if (!alive || error) return;
        setBlockedIds(((data ?? []) as Array<{ id: string }>).map(item => item.id));
      },
      () => { /* 拉黑列表读取失败时不过滤，不误藏内容 */ }
    );
    return () => { alive = false; };
  }, [me]);

  async function publish(): Promise<boolean> {
    const question = impressionQuestion.trim();
    const options = impressionOptions.map(option => option.trim());
    if (isFeed) {
      if (!text.trim() && !img && !impressionEnabled) { setErr('写点什么再发布吧'); return false; }
    } else if (!text.trim() && !img) {
      toast.error('写点什么再发布吧');
      return false;
    }
    if (impressionEnabled) {
      if (question.length < 2 || question.length > 120) { setErr('投票问题请填写 2–120 个字。'); return false; }
      if (options.length < 2 || options.length > 8 || options.some(option => !option || option.length > 40)) {
        setErr('请填写 2–8 个选项，每项不超过 40 个字。');
        return false;
      }
      if (new Set(options.map(option => option.toLocaleLowerCase())).size !== options.length) {
        setErr('投票选项不能重复。');
        return false;
      }
    }
    const blockMsg = await moderationBlockMessage(text.trim() || (impressionEnabled ? '来收集一下大家对我的印象吧。' : ''), 'post');
    if (blockMsg) {
      if (isFeed) toast.error(blockMsg); else setErr(blockMsg);
      return false;
    }
    setBusy(true); setErr('');
    let uploadedPath: string | null = null;
    try {
      let image_url: string | null = null;
      if (img) {
        const mediaFile = img.type === 'image/gif' || img.type.startsWith('video/') ? img : await downscaleImage(img);
        // F3：发布前大小预检——media 桶上限 50MB，超大文件不等传一半才被拦。
        // 文案分支与上方空内容校验一致：动态走 setErr，日常走 toast。
        if (mediaFile.size > 50 * 1024 * 1024) {
          if (isFeed) setErr('单个文件不能超过 50MB');
          else toast.error('单个文件不能超过 50MB');
          return false;
        }
        image_url = await uploadMediaWithProgress('media', mediaFile, undefined, pct => setUpPct(pct));
        uploadedPath = image_url;
        // 列表小图尽力上传：失败不阻塞发布，列表回落原图。
        await uploadThumbBestEffort('media', image_url, await makeThumbFile(mediaFile, 480), '480');
      }
      const content = text.trim() || (impressionEnabled ? '来收集一下大家对我的印象吧。' : '');
      const { data: createdPost, error } = await withRetry(() =>
        supabase.from('posts').insert({ author_id: me, content, image_url, section }).select('id').single()
      );
      if (error) throw error;
      if (!createdPost?.id) throw new Error('帖子发布后没有返回记录编号。');
      if (impressionEnabled) {
        const { error: pollError } = await (supabase as any).rpc('create_post_impression_poll', {
          p_post_id: createdPost.id,
          p_question: question,
          p_options: options,
        });
        if (pollError) {
          await supabase.from('posts').delete().eq('id', createdPost.id).eq('author_id', me);
          throw pollError;
        }
      }
      // 帖子记录已引用该文件，之后不再把它当作失败上传清理。
      uploadedPath = null;
      setText(''); setImg(null);
      if (impressionEnabled) {
        setImpressionEnabled(false);
        setImpressionQuestion('你觉得我给人的第一印象是？');
        setImpressionOptions(DEFAULT_IMPRESSION_OPTIONS);
      }
      invalidateFeedFirstPageCache(section);
      invalidateHomeCache();
      if (isFeed) {
        await load();
      } else {
        if (fref.current) fref.current.value = '';
        void load();
      }
      toast.success('发布成功');
      return true;
    } catch (e) {
      const failure = errorMessage(e, '网络错误');
      if (isFeed) {
        if (uploadedPath) {
          await removeOwnedMedia(uploadedPath, me);
          await removeOwnedMedia(thumbPathFor(uploadedPath, '480'), me);
        }
        toast.error('发布失败：' + failure);
      } else if (!uploadedPath) {
        setErr('发布失败：' + failure);
      } else {
        // 网络错误可能发生在服务端提交成功之后；先确认没有帖子引用该图片，再清理。
        const { data: linkedPost, error: checkError } = await supabase.from('posts')
          .select('id').eq('image_url', uploadedPath).maybeSingle();
        if (checkError) {
          setErr('发布结果暂时无法确认，请刷新列表核对；为避免误删，暂未清理图片。');
        } else if (linkedPost) {
          setErr('已找到引用该图片的帖子，提交可能已成功。请刷新列表确认，避免重复发布。');
          void load();
        } else {
          const cleanupError = await removeOwnedMedia(uploadedPath, me);
          await removeOwnedMedia(thumbPathFor(uploadedPath, '480'), me);
          setErr('发布失败：' + failure + (cleanupError ? '；图片清理失败：' + cleanupError : ''));
        }
      }
      return false;
    }
    finally { setBusy(false); setUpPct(null); }
  }

  async function toggleLike(p: Post) {
    if (liked[p.id]) {
      const { error } = await supabase.from('post_likes').delete().eq('post_id', p.id).eq('profile_id', me);
      if (error) { toast.error('取消点赞失败，请稍后重试'); return; }
    } else {
      const { error } = await supabase.from('post_likes').insert({ post_id: p.id, profile_id: me });
      if (error) { toast.error('点赞失败，请稍后重试'); return; }
      setLikeBurst({ id: p.id, key: Date.now() });
    }
    load();
  }

  async function toggleFavorite(p: Post) {
    if (favorited[p.id]) {
      // 取消收藏：卡片留在列表里，只走 5 秒撤销链路（与我的收藏同一套）。
      // 粒子不播——remove() 的语义是元素离场，播在留下的卡片上会把它
      // 置为 pointer-events:none；库里还没删，点撤销即恢复收藏态。
      unfavoriteWithUndo({
        profileId: me,
        targetType: 'post',
        targetId: String(p.id),
        onRemoveFromView: () => setFav(p.id, false),
        onRestoreView: () => setFav(p.id, true),
        shouldCommit: () => !favoritedRef.current[p.id],
        onCommitFailed: () => {
          setFav(p.id, true);
          toast.error('取消收藏失败，请稍后重试');
        },
      });
      return;
    }
    const { error } = await addFavorite(me, 'post', String(p.id));
    if (error) { toast.error('收藏失败，请稍后重试'); return; }
    setFav(p.id, true);
    toast.success('已收藏，可在「我的 → 我的收藏」里查看');
  }

  async function voteForImpression(p: Post, optionId: number) {
    if (p.author_id === me || votingPostId === p.id) return;
    const previousPoll = impressionPolls[p.id];
    if (!previousPoll || previousPoll.myOptionId === optionId) return;

    // Update the card immediately; reconcile with the server without reloading the feed.
    const previousOptionId = previousPoll.myOptionId;
    const optimisticPoll: ImpressionPoll = {
      ...previousPoll,
      totalVotes: previousPoll.totalVotes + (previousOptionId == null ? 1 : 0),
      myOptionId: optionId,
      options: previousPoll.options.map(option => ({
        ...option,
        voteCount: option.voteCount
          + (option.id === optionId ? 1 : 0)
          - (option.id === previousOptionId ? 1 : 0),
      })),
    };
    setImpressionPolls(current => ({ ...current, [p.id]: optimisticPoll }));
    setVotingPostId(p.id);
    try {
      const { error } = await (supabase as any).rpc('cast_post_impression_vote', {
        p_post_id: p.id,
        p_option_id: optionId,
      });
      if (error) throw error;
      await refreshImpressionPolls([p.id]);
    } catch (error) {
      setImpressionPolls(current => ({ ...current, [p.id]: previousPoll }));
      alertDialog('投票没有成功：' + (error instanceof Error ? error.message : '请稍后重试。'));
    } finally {
      setVotingPostId(current => current === p.id ? null : current);
    }
  }

  async function addCmt(p: Post) {
    const t = (cmtText[p.id] || '').trim();
    if (!t || sendingComment[p.id]) return;
    const blockMsg = await moderationBlockMessage(t, 'comment');
    if (blockMsg) { alertDialog(blockMsg); return; }
    setSendingComment(current => ({ ...current, [p.id]: true }));
    try {
      const { error } = await withRetry(() => supabase.from('comments').insert({ post_id: p.id, author_id: me, content: t }));
      if (error) throw error;
      setCmtText(current => ({ ...current, [p.id]: '' }));
      setOpenCmt(current => ({ ...current, [p.id]: true }));
      void load();
      // 通知动态作者（不是自己评论自己才发）。notifications 表禁客户端直插（018），
      // 改调服务端 notify_post_author RPC：服务端校验评论存在后再插，失败只记日志不挡评论。
      if (p.author_id !== me) {
        void supabase.rpc('notify_post_author', {
          p_post_id: p.id,
          p_title: isFeed ? '有人评论了你的动态' : (embedded ? '有人评论了你的帖子' : '有人评论了你的日常'),
          p_link: isFeed ? '/feed' : '/daily',
          p_body: t.slice(0, 60),
        }).then(({ error: notifyError }) => {
          if (notifyError) console.error('comment notification failed', notifyError);
        });
      }
    } catch (error) {
      alertDialog('评论发送失败：' + (error instanceof Error ? error.message : '请检查网络后重试。'));
    } finally {
      setSendingComment(current => ({ ...current, [p.id]: false }));
    }
  }

  function beginEditPost(p: Post) {
    setEditPostId(p.id);
    setEditPostText(p.content);
    setEditPostImage(null);
    setRemovePostImage(false);
  }

  async function savePost(p: Post) {
    const content = editPostText.trim();
    if (!content) { alertDialog('内容不能为空。'); return; }
    setEditPostBusy(true);
    let uploadedPath: string | null = null;
    const imageUrl = removePostImage ? null : (p.image_url ?? null);
    let nextImageUrl = imageUrl;
    try {
      if (editPostImage) {
        const image = editPostImage.type === 'image/gif' || editPostImage.type.startsWith('video/') ? editPostImage : await downscaleImage(editPostImage);
        if (image.size > 10 * 1024 * 1024) throw new Error('图片处理后仍超过 10 MB。');
        uploadedPath = await uploadMedia('media', image);
        // 列表小图尽力上传：失败不阻塞保存，列表回落原图。
        await uploadThumbBestEffort('media', uploadedPath, await makeThumbFile(image, 480), '480');
        nextImageUrl = uploadedPath;
      }
      const { data, error } = await supabase.from('posts')
        .update({ content, image_url: nextImageUrl })
        .eq('id', p.id).eq('author_id', me).eq('section', section)
        .select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('内容不存在或当前账号没有编辑权限。');

      setEditPostId(null); setEditPostText(''); setEditPostImage(null); setRemovePostImage(false);
      invalidateFeedFirstPageCache(section);
      await load();
      if (p.image_url && p.image_url !== nextImageUrl) {
        const cleanupError = await removeOwnedMedia(p.image_url, me);
        // 旧小图一起清掉（失败不提醒，孤儿小图不影响显示）。
        await removeOwnedMedia(thumbPathFor(p.image_url, '480'), me);
        if (cleanupError) alertDialog('内容已保存，但旧图片清理失败：' + cleanupError);
      }
    } catch (error) {
      if (uploadedPath) {
        await removeOwnedMedia(uploadedPath, me);
        await removeOwnedMedia(thumbPathFor(uploadedPath, '480'), me);
      }
      alertDialog('保存失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
    } finally {
      setEditPostBusy(false);
    }
  }

  async function delPost(p: Post) {
    // fx4 310：碎纸动画进行中不并发第二个删除，避免两张卡同时碎纸互相打断。
    if (shreddingPostId !== null) return;
    if (!(await confirmDialog(isFeed ? '删除这条动态？评论和点赞会一起删除。' : '删除这条日常？评论和点赞会一起删除。', { danger: true, confirmText: '确认删除' }))) return;
    // H3：删除路径用目标行作者（p.author_id）而非 me 是刻意的——管理员删他人帖子时
    // 也要能匹配到行，真正权限由 RLS 判定；不要改成 .eq('author_id', me)。
    const { data, error } = await supabase.from('posts').delete()
      .eq('id', p.id).eq('author_id', p.author_id).eq('section', section)
      .select('id').maybeSingle();
    // 删除失败：不播碎纸，卡片原样显示，走既有错误提示（不先删后报）。
    if (error) { alertDialog('删除失败：' + error.message); return; }
    if (!data) { alertDialog('删除未完成：内容不存在或当前账号没有权限。'); return; }
    // fx4 310 碎纸机：仅删除自己帖子时播碎纸（管理员删他人帖子走原即时路径）；
    // 动画不阻塞删除请求（请求已成功），期间帖子仍在列表里占位，
    // 播完再走既有移除路径（配图清理 + 清缓存 + load 重拉）。
    const shredding = p.author_id === me;
    if (shredding) {
      setShreddingPostId(p.id);
      await new Promise<void>(resolve => { window.setTimeout(resolve, shredWaitMs(!!reduce)); });
    }
    const cleanupError = await removeOwnedMedia(p.image_url, p.author_id);
    await removeOwnedMedia(thumbPathFor(p.image_url, '480'), p.author_id);
    invalidateFeedFirstPageCache(section);
    await load();
    if (shredding) setShreddingPostId(null);
    if (cleanupError) alertDialog('内容已删除，但原配图清理失败：' + cleanupError);
  }

  async function reportPost(p: Post) {
    const reason = await promptDialog(isFeed ? '举报这条动态，请输入原因：' : '举报这条日常，请输入原因：');
    if (!reason || !reason.trim()) return;
    // F7：已有待处理举报时不再重复提交。
    if (await hasPendingReport(me, 'post', String(p.id))) {
      alertDialog('你已提交过针对该内容的待处理举报，请等待管理员审核。');
      return;
    }
    const { error } = await supabase.from('reports').insert({
      reporter_id: me, target_type: 'post', target_id: String(p.id), reason: reason.trim().slice(0, 200),
    });
    if (error) alertDialog('举报失败：' + error.message);
    else toast.success('已举报，管理员会处理');
  }

  async function delCmt(c: Cmt) {
    if (!(await confirmDialog('删除这条评论？', { danger: true, confirmText: '确认删除' }))) return;
    // H3：删除路径用目标行作者（c.author_id）而非 me 是刻意的——管理员删他人评论时
    // 也要能匹配到行，真正权限由 RLS 判定；不要改成 .eq('author_id', me)。
    const { data, error } = await supabase.from('comments').delete()
      .eq('id', c.id).eq('author_id', c.author_id).select('id').maybeSingle();
    if (error) { alertDialog('评论删除失败：' + error.message); return; }
    if (!data) { alertDialog('评论未删除：内容不存在或当前账号没有权限。'); return; }
    await load();
  }

  async function saveComment(c: Cmt) {
    const content = editCommentText.trim();
    if (!content) { alertDialog('评论内容不能为空。'); return; }
    setEditCommentBusy(true);
    try {
      const { data, error } = await supabase.from('comments').update({ content })
        .eq('id', c.id).eq('author_id', me).select('id').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('评论不存在或当前账号没有编辑权限。');
      setEditCommentId(null); setEditCommentText('');
      await load();
    } catch (error) {
      alertDialog('评论保存失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
    } finally {
      setEditCommentBusy(false);
    }
  }

  const visiblePosts = useMemo(() => {
    const notBlocked = (post: Post) => !blockedIds.includes(post.author_id);
    return isFeed
      ? posts.filter(post => notBlocked(post) && (feedScope === 'all' || post.author_id === me || friendIds.includes(post.author_id)))
      : posts.filter(notBlocked);
  }, [isFeed, posts, feedScope, friendIds, blockedIds, me]);

  // fx4 356 链接预览：成员名映射取已加载的 profiles（不新增请求），
  // 正文含 #/members/<id> 时预览卡显示真名，无映射回落通用文案。
  const memberNames = useMemo(() => {
    const names: Record<string, string> = {};
    Object.values(profiles).forEach(profile => { names[profile.id] = profile.display_name || profile.username; });
    return names;
  }, [profiles]);

  // 窗口级动态高度虚拟列表：继续使用页面原生滚动，不创建内层滚动容器。
  const getPostKey = useCallback((index: number) => visiblePosts[index]?.id ?? index, [visiblePosts]);
  const postVirtualizer = useWindowVirtualizer({
    count: visiblePosts.length,
    estimateSize: () => 420,
    overscan: 5,
    gap: 14,
    paddingEnd: 14,
    scrollMargin: postListOffset,
    getItemKey: getPostKey,
  });
  useLayoutEffect(() => {
    const list = postListRef.current;
    if (!list) return;

    const updateOffset = () => {
      const next = list.getBoundingClientRect().top + window.scrollY;
      setPostListOffset(previous => Math.abs(previous - next) > 0.5 ? next : previous);
    };

    updateOffset();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateOffset) : null;
    const main = list.parentElement;
    if (main) observer?.observe(main);
    if (composerBlockRef.current) observer?.observe(composerBlockRef.current);
    if (stackBlockRef.current) observer?.observe(stackBlockRef.current);
    window.addEventListener('resize', updateOffset);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateOffset);
    };
  }, [searchQuery, impressionEnabled, img, busy, upPct, visiblePosts.length]);

  // 改变视口宽度会影响长正文换行；清空旧高度缓存，等待可见行重新测量。
  useEffect(() => {
    const onResize = () => postVirtualizer.measure();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [postVirtualizer]);

  useEffect(() => {
    if (!focusPostId || focusedPostRef.current === focusPostId) return;
    const focusIndex = visiblePosts.findIndex(post => post.id === focusPostId);
    if (focusIndex < 0) {
      // 目标帖子不在已加载页里：继续翻页直到找到（首页点开较旧的帖子时走这条）。
      if (hasMore && !loadingMore && !initialLoading) void loadMore();
      return;
    }

    focusedPostRef.current = focusPostId;
    setHighlightedPostId(focusPostId);
    setOpenCmt(current => ({ ...current, [focusPostId]: true }));
    // fx4 249 叠卡模式：卡片全量在流式文档里，定位改走 scrollIntoView（见下方挂载后分支）。
    if (!scrollStack) {
      postVirtualizer.scrollToIndex(focusIndex, { align: 'center', behavior: reduce ? 'auto' : 'smooth' });
    }
    let frame = 0;
    let attempts = 0;
    const focusWhenMounted = () => {
      const target = document.getElementById(`${section}-post-${focusPostId}`);
      if (target) {
        // 叠卡模式下目标卡因评论展开已退出粘性，此时再居中滚动位置才准。
        if (scrollStack) target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
        target.focus({ preventScroll: true });
        return;
      }
      // Smooth window scrolling may not mount a distant virtual row immediately.
      if (attempts < 180) {
        attempts += 1;
        frame = window.requestAnimationFrame(focusWhenMounted);
      }
    };
    frame = window.requestAnimationFrame(focusWhenMounted);
    const timer = window.setTimeout(() => {
      setHighlightedPostId(current => current === focusPostId ? null : current);
    }, 2400);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [focusPostId, visiblePosts, reduce, postVirtualizer, hasMore, loadingMore, initialLoading, scrollStack, section]);
  // 精选卡堆（fx3 151）：只从已加载帖子与点赞数派生，不新增请求；
  // 搜索中与嵌入模式不展示，避免打扰检索与表白墙内嵌排布。
  const featuredStackItems = useMemo<CardStackItem[]>(() => {
    if (embedded || searchQuery.trim()) return [];
    return pickFeaturedPosts(visiblePosts, likes).map(p => {
      const a = profiles[p.author_id];
      const signed = p.image_url ? postImageUrls[p.image_url] : undefined;
      const signedImage = signed?.thumb ?? signed?.full;
      const showImage = !!signedImage && (isStackImageUrl(signedImage) || isStackImageUrl(p.image_url));
      return {
        id: p.id,
        authorName: a ? (a.display_name ?? a.username) : '…',
        avatarUrl: a?.avatar_path ? (avatarUrls[a.avatar_path]?.thumb ?? avatarUrls[a.avatar_path]?.full) : undefined,
        timeLabel: timeAgo(p.created_at),
        excerpt: stackExcerpt(p.content),
        imageUrl: showImage ? signedImage : undefined,
        likeCount: likes[p.id] || 0,
        commentCount: (cmts[p.id] ?? []).length,
        isFeatured: p.is_featured === true,
        isPinned: !!(p.pinned_at && p.moderation_status !== 'hidden'),
      };
    });
  }, [embedded, searchQuery, visiblePosts, likes, profiles, avatarUrls, postImageUrls, cmts]);

  // 点精选卡进入帖子：复用 focusPostId 既有定位行为（滚动居中 + 高亮 + 展开评论 + 聚焦），
  // 只在本页内触发，不改路由与数据逻辑。
  const focusPostFromStack = useCallback((postId: number) => {
    const focusIndex = visiblePosts.findIndex(post => post.id === postId);
    if (focusIndex < 0) return;
    setHighlightedPostId(postId);
    setOpenCmt(current => ({ ...current, [postId]: true }));
    if (!scrollStack) {
      postVirtualizer.scrollToIndex(focusIndex, { align: 'center', behavior: reduce ? 'auto' : 'smooth' });
    }
    let attempts = 0;
    const focusWhenMounted = () => {
      const target = document.getElementById(`${section}-post-${postId}`);
      if (target) {
        if (scrollStack) target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
        target.focus({ preventScroll: true });
        return;
      }
      if (attempts < 180) {
        attempts += 1;
        window.requestAnimationFrame(focusWhenMounted);
      }
    };
    window.requestAnimationFrame(focusWhenMounted);
    window.setTimeout(() => {
      setHighlightedPostId(current => current === postId ? null : current);
    }, 2400);
  }, [visiblePosts, postVirtualizer, reduce, section, scrollStack]);

  // 右栏“本页”统计：只由已加载的数据派生，不新增请求。
  const myPostCount = visiblePosts.filter(post => post.author_id === me).length;
  const totalLikes = visiblePosts.reduce((sum, post) => sum + (likes[post.id] || 0), 0);
  const focusComposer = () => {
    const composer = composerRef.current;
    if (!composer) return;
    composer.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    composer.focus({ preventScroll: true });
  };

  // 从首页「发动态」直达：挂载后滚到发布框并聚焦，只触发一次。
  const composerOpenedRef = useRef(false);
  useEffect(() => {
    if (!openComposer || composerOpenedRef.current) return;
    composerOpenedRef.current = true;
    const timer = window.setTimeout(() => focusComposer(), 380);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openComposer]);

  // fx4 249：卡片内容抽成共用渲染函数，虚拟列表与日常滚动叠卡两种排布共用同一份卡片 JSX，
  // 内容与交互（点赞/评论/编辑/举报/投票）两处完全一致，只换外层排布。
  const renderPostCard = (p: Post, i: number) => {
    const a = profiles[p.author_id];
    const list = cmts[p.id] ?? [];
    const open = !!openCmt[p.id];
    const poll = impressionPolls[p.id];
    return (
                <BlurFade delay={blurFadeDelay(i)}>
                {/* fx4 310 ShredderCard：删自己帖子成功后碎纸消散（行高占位不变，虚拟/叠卡两模式同法） */}
                <ShredderCard active={shreddingPostId === p.id}>
                {/* fx4 259 TweetCard：推文风卡外壳（光晕/边框光/光束与原内联写法一致），虚拟行测量不动 */}
                <TweetCard
                  id={`${section}-post-${p.id}`}
                  focused={highlightedPostId === p.id}
                  posInSet={i + 1}
                  setSize={visiblePosts.length}
                  featured={!!((p.pinned_at && p.moderation_status !== 'hidden') || p.is_featured)}
                  spotlight={spotlight}
                >
            <TweetHeader
              avatar={<Avatar p={a} url={a?.avatar_path ? (avatarUrls[a.avatar_path]?.thumb ?? avatarUrls[a.avatar_path]?.full) : undefined} fallbackUrl={a?.avatar_path ? avatarUrls[a.avatar_path]?.full : undefined} loading={i < 3 ? 'eager' : 'lazy'} />}
              name={a ? (a.display_name ?? a.username) : '…'}
              username={a?.username}
              profileTo={p.author_id ? `/members/${p.author_id}` : null}
              timeLabel={timeAgo(p.created_at)}
              badges={<>
                {p.pinned_at && (p.moderation_status !== 'hidden' || p.author_id === me) && <span className="chip ad" style={{ fontSize: 11 }}><ShinyText text="置顶" color="#47845A" shine="#cdeeda" /></span>}
                {p.is_featured && <span className="chip" style={{ fontSize: 11 }}><ShinyText text="精选" color="#9B773D" shine="#f6e7bd" /></span>}
              </>}
            />
            {p.moderation_status === 'hidden' && (
              <div role="note" style={{ margin: '8px 0 2px', padding: '8px 10px', borderRadius: 10, background: '#fdf3e7', border: '1px solid #f0dcbc', color: '#8a5a12', fontSize: 12.5, lineHeight: 1.55 }}>
                <strong>已被隐藏</strong>{p.author_id === me ? '，其他同学看不到这条内容。' : '（仅作者与管理员可见）'}{p.hidden_reason ? ` 原因：${p.hidden_reason}` : ''}
                {p.author_id === me && (
                  <span style={{ display: 'inline-block', marginLeft: 8, verticalAlign: 'middle' }}>
                    <AppealButton targetType="post" targetId={String(p.id)} />
                  </span>
                )}
              </div>
            )}
            {editPostId === p.id ? (
              <div className="card" style={{ margin: '10px 0', padding: 12 }}>
                <textarea value={editPostText} onChange={e => setEditPostText(e.target.value)} rows={3} maxLength={2000} />
                <label style={{ display: 'block', fontSize: 11, margin: '8px 0' }}>替换配图（不选择则保留原图）
                  <input type="file" accept="image/*,video/*" onChange={e => { setEditPostImage(e.target.files?.[0] ?? null); if (e.target.files?.[0]) setRemovePostImage(false); }} />
                </label>
                {p.image_url && <label style={{ display: 'block', fontSize: 11, margin: '8px 0' }}><input type="checkbox" checked={removePostImage} onChange={e => setRemovePostImage(e.target.checked)} /> 移除原配图</label>}
                <div className="row" style={{ gap: 8 }}>
                  <button className="pri" disabled={editPostBusy} onClick={() => void savePost(p)}>{editPostBusy ? '保存中…' : '保存修改'}</button>
                  <button className="ghost" disabled={editPostBusy} onClick={() => { setEditPostId(null); setEditPostText(''); setEditPostImage(null); setRemovePostImage(false); }}>取消</button>
                </div>
              </div>
            ) : <><p className="bd fx4-tweet__body">{renderRichText(p.content, { onMentionClick: id => nav(`/members/${id}`) })}</p>{p.image_url && <PostImg url={postImageUrls[p.image_url]?.thumb ?? postImageUrls[p.image_url]?.full} fallbackUrl={postImageUrls[p.image_url]?.thumb ? postImageUrls[p.image_url]?.full : undefined} />}{/* fx4 356 LinkPreview：正文含站内路由时在正文下方出静态预览卡（只认白名单，不抓外链） */}<LinkPreview content={p.content} memberNames={memberNames} /></>}
            {isFeed && poll && <section className="impression-poll" aria-label="印象匿名投票" aria-busy={votingPostId === p.id}>
              <div className="impression-poll__top">
                <strong>✦ 印象投票</strong>
                <span>匿名统计 · 不显示投票者</span>
              </div>
              <h3>{poll.question}</h3>
              <div className="impression-poll__options">
                {poll.options.map(option => {
                  const percent = poll.totalVotes ? Math.round(option.voteCount / poll.totalVotes * 100) : 0;
                  const selected = poll.myOptionId === option.id;
                  return <button key={option.id} type="button"
                    className={selected ? 'impression-poll__option is-selected' : 'impression-poll__option'}
                    disabled={p.author_id === me || votingPostId === p.id}
                    aria-pressed={selected}
                    aria-label={`${option.label}，${option.voteCount} 票，${percent}%`}
                    onClick={() => void voteForImpression(p, option.id)}>
                    <span className="impression-poll__option-head">
                      <span className="impression-poll__label">{option.label}</span>
                      {selected && <span className="impression-poll__selected">已选择</span>}
                    </span>
                    <span className="impression-poll__bar" role="progressbar"
                      aria-label={`${option.label}得票比例`} aria-valuemin={0}
                      aria-valuemax={100} aria-valuenow={percent}>
                      <span style={{ width: `${percent}%` }} />
                    </span>
                    <span className="impression-poll__option-meta">
                      <strong>{option.voteCount} 票</strong><em>{percent}%</em>
                    </span>
                  </button>;
                })}
              </div>
              <div className="impression-poll__foot">
                <span>共 {poll.totalVotes} 票</span>
                <span aria-live="polite">{p.author_id === me
                  ? '这是你发起的投票 · 只能查看汇总结果'
                  : votingPostId === p.id ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><FreeFxLoader variant="orbit" size={14} decorative />正在提交投票…</span>
                    : poll.myOptionId == null ? '选择一项表达印象'
                      : '已匿名投票 · 再次选择可修改'}</span>
              </div>
            </section>}
            <div className="ft fx4-tweet__actions">
              <TweetLikeButton
                liked={!!liked[p.id]}
                count={likes[p.id] || 0}
                onToggle={() => toggleLike(p)}
                burst={likeBurst?.id === p.id ? (
                  <LikeBurst burstKey={likeBurst.key} onDone={() => setLikeBurst(current => (current?.id === p.id ? null : current))} />
                ) : undefined}
              />
              <TweetCommentButton
                count={list.length}
                open={open}
                controlsId={`${section}-comments-${p.id}`}
                onToggle={() => setOpenCmt(current => ({ ...current, [p.id]: !open }))}
              />
              <button
                type="button"
                className="mini ghost"
                aria-pressed={!!favorited[p.id]}
                onClick={() => void toggleFavorite(p)}
              >
                {favorited[p.id] ? '已收藏' : '收藏'}
              </button>
              <span className="fx4-tweet__spacer" aria-hidden="true" />
              {p.author_id === me && <button className="mini ghost" onClick={() => beginEditPost(p)}>编辑</button>}
              {p.author_id !== me && <button className="mini ghost" onClick={() => reportPost(p)}>举报</button>}
              {(p.author_id === me || isAdmin) && <button className="del" onClick={() => delPost(p)}>删除</button>}
            </div>
            {open && <div className="cmt" id={`${section}-comments-${p.id}`}>
              {list.length === 0 && <p className="cmt-empty">还没有评论，来开启这段对话。</p>}
              {list.map(c => {
                const ca = profiles[c.author_id];
                return (
                  <div key={c.id} className="one">
                    <b>{ca ? (ca.display_name ?? ca.username) : '…'}</b>
                    <span className="tm">{timeAgo(c.created_at)}</span>
                    {c.moderation_status === 'hidden' && (
                      <span style={{ marginLeft: 8, fontSize: 11, borderRadius: 999, padding: '2px 7px', background: '#fdf3e7', border: '1px solid #f0dcbc', color: '#8a5a12' }}>已被隐藏{c.hidden_reason ? ` · ${c.hidden_reason}` : ''}</span>
                    )}
                    {c.moderation_status === 'hidden' && c.author_id === me && (
                      <AppealButton targetType="comment" targetId={String(c.id)} compact />
                    )}
                    {c.author_id === me && <button className="mini ghost" style={{ marginLeft: 8 }} onClick={() => { setEditCommentId(c.id); setEditCommentText(c.content); }}>编辑</button>}
                    {(c.author_id === me || isAdmin) && <button className="mini danger" style={{ marginLeft: 8 }} onClick={() => delCmt(c)}>删</button>}
                    {editCommentId === c.id ? <div style={{ marginTop: 7 }}><textarea value={editCommentText} onChange={e => setEditCommentText(e.target.value)} rows={2} maxLength={500} /><div className="row" style={{ gap: 7 }}><button disabled={editCommentBusy} onClick={() => void saveComment(c)}>{editCommentBusy ? '保存中…' : '保存'}</button><button disabled={editCommentBusy} onClick={() => { setEditCommentId(null); setEditCommentText(''); }}>取消</button></div></div> : <div>{c.content}</div>}
                  </div>
                );
              })}
              <div className="box">
                <input aria-label="写评论" value={cmtText[p.id] || ''} onChange={e => setCmtText(current => ({ ...current, [p.id]: e.target.value }))}
                  placeholder="写评论…" maxLength={500}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void addCmt(p);
                    }
                  }} />
                <button type="button" disabled={!(cmtText[p.id] || '').trim() || !!sendingComment[p.id]}
                  onClick={() => void addCmt(p)}>{sendingComment[p.id] ? '发送中…' : '发送'}</button>
              </div>
            </div>}
                </TweetCard>
                </ShredderCard>
                </BlurFade>
    );
  };

  return (
    <div className={isFeed ? 'page feed-page postlist-longform' : 'page postlist-longform'}>
      <PostListShell
        embedded={embedded}
        side={<PostListSidePanels section={section} loadedCount={visiblePosts.length} myCount={myPostCount} totalLikes={totalLikes} />}
      >
      {isFeed ? <>
        <header className="community-page-heading">
          <div>
            <h1>动态</h1>
          </div>
        </header>
        <div className="feed-filters" role="group" aria-label="动态筛选">
          <button type="button" className={feedScope === 'all' ? 'on' : ''} onClick={() => setFeedScope('all')}>全部动态</button>
          <button type="button" className={feedScope === 'friends' ? 'on' : ''} onClick={() => setFeedScope('friends')}>好友动态</button>
          {searchQuery.trim() && <span className="feed-search-note">搜索：{searchQuery}<button type="button" onClick={() => nav('/feed', { replace: true })}>清除搜索</button></span>}
        </div>
        {feedScope === 'friends' && friendIdsFailed && (
          <div role="alert" style={{ margin: '0 0 12px', padding: '8px 10px', borderRadius: 10, background: '#fdf3e7', border: '1px solid #f0dcbc', color: '#8a5a12', fontSize: 12.5, lineHeight: 1.55 }}>
            好友列表暂时无法加载，当前只显示你自己的动态
            <button type="button" className="mini ghost" style={{ marginLeft: 8 }} onClick={() => void reloadFriendIds()}>重试</button>
          </div>
        )}
      </> : <>
        <div className="hero">
          <h1>{embedded ? '帖子' : '日常'}</h1>
          <p>{embedded ? '分享想法 · 记录日常' : '记 录 生 活 · 分 享 点 滴'}</p>
        </div>
        {searchQuery.trim() && <div className="feed-search-banner">搜索日常：{searchQuery}<button type="button" onClick={() => nav('/daily', { replace: true })}>清除搜索</button></div>}
      </>}
      <div className="composer" ref={composerBlockRef}>
        <ComposerToolbar textareaRef={composerRef} value={text} onChange={setText} disabled={busy} />
        <textarea ref={composerRef} value={text} onChange={e => setText(e.target.value)} placeholder={isFeed ? '写下此刻的想法，分享给大家…' : (embedded ? '分享点什么…' : '分享今天的小日常…')} rows={3} maxLength={2000} />
        {isFeed && <div className="impression-composer-actions">
          <button type="button" className={impressionEnabled ? 'impression-toggle is-active' : 'impression-toggle'}
            aria-expanded={impressionEnabled} aria-controls="impression-poll-builder"
            onClick={() => setImpressionEnabled(value => !value)} disabled={busy}>
            {impressionEnabled ? '收起印象投票' : '＋ 发起印象投票'}
          </button>
          <span>让大家匿名选一选对你的印象</span>
        </div>}
        {isFeed && impressionEnabled && <section className="impression-builder" id="impression-poll-builder">
          <div className="impression-builder__heading">
            <strong>印象投票</strong>
            <span>匿名参与 · 只展示票数</span>
          </div>
          <label className="impression-field">
            <span className="impression-field__label">你想问什么？ <small>{impressionQuestion.length}/120</small></span>
            <input value={impressionQuestion} onChange={event => setImpressionQuestion(event.target.value)}
              placeholder="例如：你觉得我给人的第一印象是？" maxLength={120} />
          </label>
          <div className="impression-presets" aria-label="问题模板">
            <span>快速套用</span>
            <button type="button" onClick={() => { setImpressionQuestion('你觉得我给人的第一印象是？'); setImpressionOptions(['阳光开朗', '安静慢热', '幽默有趣', '认真靠谱']); }}>第一印象</button>
            <button type="button" onClick={() => { setImpressionQuestion('你觉得我的性格更接近哪一种？'); setImpressionOptions(['活泼外向', '温柔细腻', '理性冷静', '慢热随和']); }}>性格类型</button>
            <button type="button" onClick={() => { setImpressionQuestion('你最常用哪个词形容我？'); setImpressionOptions(['真诚', '有趣', '靠谱', '有想法']); }}>关键词</button>
          </div>
          <div className="impression-fields-heading">
            <span>让别人选择的选项</span>
            <small>{impressionOptions.length}/8</small>
          </div>
          <div className="impression-option-editor">
            {impressionOptions.map((option, index) => <div className="impression-option-editor__row" key={index}>
              <span>{index + 1}</span>
              <input value={option} onChange={event => setImpressionOptions(current => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))}
                placeholder={`选项 ${index + 1}`} maxLength={40} aria-label={`投票选项 ${index + 1}`} />
              <button type="button" aria-label={`删除选项 ${index + 1}`} disabled={impressionOptions.length <= 2}
                onClick={() => setImpressionOptions(current => current.filter((_, itemIndex) => itemIndex !== index))}>×</button>
            </div>)}
          </div>
          {impressionOptions.length < 8 && <button type="button" className="impression-add-option"
            onClick={() => setImpressionOptions(current => [...current, ''])}>＋ 添加选项</button>}
          <p className="impression-privacy-note">每人只能投一票，可修改自己的选择。其他人看不到是谁投的，只能看到各选项票数。</p>
        </section>}
        <div className="row">
          <button className="ghost" onClick={() => fref.current?.click()}>{img ? (isFeed ? '重新选图' : '已选图片 ✓') : '＋ 图片 / 视频'}</button>
          <input ref={fref} type="file" accept="image/*,video/*" hidden onChange={e => setImg(e.target.files?.[0] ?? null)} />
          <div className="sp" style={{ flex: 1 }} />
          {/* 液态玻璃第二批：发布按钮换成上游 liquid-glass 的 GlassActionButton
              （旧 glass/GlassActionButton 退役）。publish() 以 false 表示校验失败、
              不抛错，而上游约定“抛错=失败”，这里把 false 转成抛错再交给按钮，
              否则校验失败也会闪一下“已发布”；成功/失败的 toast 与 err 文案仍由
              publish() 自己负责，按钮只做呈现。 */}
          <GlassActionButton
            pendingLabel="发布中…" successLabel="已发布" errorLabel="发布失败"
            resetAfter={2000} disabled={busy}
            onAction={async () => { const ok = await publish(); if (!ok) throw new Error('发布失败'); }}
          >发布</GlassActionButton>
        </div>
        {isFeed && img && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 12.5, color: '#5b6472' }}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>已选：{img.name}（{(img.size / 1024).toFixed(0)} KB）</span>
            <button type="button" className="ghost" style={{ padding: '2px 10px', flexShrink: 0 }} disabled={busy} onClick={() => setImg(null)}>删除</button>
          </div>
        )}
        {busy && upPct !== null && (
          <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
            <AnimatedCircularProgress value={upPct} max={100} size={44} label="图片上传进度" centerText={`${upPct}%`} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <SmoothProgress value={upPct} label={`图片上传中 ${upPct}%`} />
            </div>
          </div>
        )}
        {busy && img && upPct === null && (
          <div style={{ marginTop: 8 }}>
            <FreeFxLoader variant="progress" label="图片上传中" />
          </div>
        )}
        {err && <p className="err">{err}</p>}
      </div>

      {featuredStackItems.length >= 2 && (
        <div ref={stackBlockRef}>
          <CardStack
            items={featuredStackItems}
            title={isFeed ? '精选动态' : '精选日常'}
            onOpen={focusPostFromStack}
          />
        </div>
      )}

      {visiblePosts.length > 0 && (scrollStack ? (
        <div ref={postListRef}>
          <ScrollStack>
            {visiblePosts.map((p, i) => (
              <ScrollStackItem
                key={p.id}
                index={i}
                expanded={!!openCmt[p.id] || editPostId === p.id}
              >
                {renderPostCard(p, i)}
              </ScrollStackItem>
            ))}
          </ScrollStack>
        </div>
      ) : (
        <div
          ref={postListRef}
          className="postlist-virtual"
          style={{ height: postVirtualizer.getTotalSize(), position: 'relative' }}
        >
          {postVirtualizer.getVirtualItems().map(virtualPost => {
            const i = virtualPost.index;
            const p = visiblePosts[i];
            if (!p) return null;
            return (
              <div
                key={virtualPost.key}
                ref={postVirtualizer.measureElement}
                data-index={virtualPost.index}
                className="postlist-virtual-row"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualPost.start - postListOffset}px)`,
                }}
              >
                {renderPostCard(p, i)}
              </div>
            );
          })}
        </div>
      ))}
      {!initialLoading && hasMore && (
        <div style={{ textAlign: 'center', margin: '16px 0 8px' }}>
          <button type="button" className="ghost" disabled={loadingMore} onClick={() => void loadMore()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {loadingMore ? <><FxLoader variant="dots-bounce" size="sm" decorative />正在加载…</> : '加载更多'}
          </button>
        </div>
      )}
      {showSkeleton && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '14px 0 4px', color: 'var(--mut)', fontSize: 13 }}>
            <FreeFxLoader variant="wave-dots" size="md" label="动态加载中" />
            <span aria-hidden="true">正在加载动态…</span>
          </div>
          <FeedSkeleton count={2} />
        </>
      )}
      {isFeed && !initialLoading && visiblePosts.length === 0 && (
        searchQuery.trim()
          ? <PostListEmptyState compact title="没有找到匹配的动态" description="换个关键词，或清除搜索条件再试试。" />
          : feedScope === 'friends'
            ? <PostListEmptyState compact title={friendIdsFailed ? '好友列表暂时无法加载' : '好友动态暂时安静'} description={friendIdsFailed ? '当前只显示你自己的动态，点「重试」可重新加载好友列表。' : '可以先看看全部动态，或者稍后再来。'}
                actionLabel="查看全部动态" onAction={() => setFeedScope('all')} />
            : <PostListEmptyState title="这里还没有动态" description="从一句话开始，让这里慢慢有了新鲜的分享。"
                actionLabel="发布第一条动态" onAction={focusComposer} />
      )}
      {!isFeed && !initialLoading && posts.length === 0 && (
        searchQuery.trim()
          ? <PostListEmptyState compact title="没有找到匹配的内容" description="换个关键词，或清除搜索条件再试试。" />
          : <PostListEmptyState title={embedded ? "这里还没有帖子" : "这里还没有日常"}
              description={embedded ? "分享一个想法，开启下一段对话。" : "记录今天的小事，给生活留下一点痕迹。"}
              actionLabel={embedded ? "发布第一条帖子" : "记录第一条日常"} onAction={focusComposer} />
      )}
      </PostListShell>
    </div>
  );
}
