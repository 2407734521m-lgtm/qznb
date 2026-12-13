import { BRAND_NAME, BRAND_SUBTITLE, resolveBrandTitle, resolveBrandSubtitle } from '../lib/brand';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { timeAgo } from '../lib/time';
import VisitCounter from '../components/VisitCounter';
import LargeTitleBar from '../components/LargeTitleBar';
import PullToRefresh from '../components/PullToRefresh';
import PostMedia from '../components/PostMedia';
import AppealButton from '../components/AppealButton';
import { useThumbSignedUrls } from '../lib/media';
import CardSwitcher from '../components/CardSwitcher';
import BorderBeam from '../components/fx/BorderBeam';
import DotGrid from '../components/fx/DotGrid';
import Meteors from '../components/fx/Meteors';
import Iridescence from '../components/fx/Iridescence';
import DualDropletLens from '../components/dg/DualDropletLens';
import NumberTicker from '../components/fx/NumberTicker';
import ShimmerButton from '../components/fx/ShimmerButton';
import ShinyText from '../components/fx/ShinyText';
import DecryptedText from '../components/fx/DecryptedText';
import KineticTypography from '../components/fx5/KineticTypography';
import TextMorphPro from '../components/fx5/TextMorphPro';
import StickyScrollReveal, { type StickyScrollItem } from '../components/fx3/StickyScrollReveal';
import Marquee3D from '../components/fx3/Marquee3D';
import InteractiveHoverButton from '../components/fx3/InteractiveHoverButton';
import FamilyButton from '../components/fx4/FamilyButton';
import MacbookScroll from '../components/fx4/MacbookScroll';
import InView from '../components/fx4/InView';
import ScriptCopyBtn from '../components/fx4/ScriptCopyBtn';
import { buildSiteLink } from '../components/fx4/fx4HomeHelpers';
import ScrollVelocity from '../components/fx/ScrollVelocity';
import AvatarCircles from '../components/fx/AvatarCircles';
import BounceCards, { bounceTagOf, pickBouncePosts } from '../components/fx/BounceCards';
import MagicBentoGrid from '../components/fx/MagicBentoGrid';
import Magnet from '../components/fx/Magnet';
import { AnimatedList, AnimatedListItem } from '../components/fx/AnimatedList';
import { InlineLoading, useDelayedLoading } from '../components/fx/Skeleton';
import { isInApp } from '../lib/installedApp';
import { useAuth } from '../auth';
import { loveCategoryColor } from '../lib/loveCategories';
import './Home.vibe.css';

/**
 * Home as an announcement-first mixed wall: board notices pinned on top,
 * love-wall confessions and feed posts merged below by time.
 * Read-only preview only: likes/comments/composing stay on /love-wall and /feed.
 * Data access reuses the existing queries; presentation only.
 */

type LovePost = {
  id: string;
  recipient_name: string | null;
  category: string;
  content: string;
  is_anonymous: boolean;
  author_display_name: string | null;
  status: string;
  created_at: string;
};

type FeedPost = {
  id: number;
  author_id: string;
  content: string;
  image_url: string | null;
  created_at: string;
  pinned_at: string | null;
  is_featured: boolean;
  moderation_status: string;
  hidden_reason: string | null;
};

type WallItem =
  | { kind: 'love'; id: string; created_at: string; love: LovePost }
  | { kind: 'feed'; id: number; created_at: string; feed: FeedPost };

type ExploreIconName = 'album' | 'music' | 'event' | 'capsule' | 'question' | 'discover';

function ExploreIcon({ name }: { name: ExploreIconName }) {
  const paths: Record<ExploreIconName, React.ReactNode> = {
    album: (<><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="m21 16-5-5-9 9" /></>),
    music: (<><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>),
    event: (<><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></>),
    capsule: (<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>),
    question: (<><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.4 2.3c-.8.3-.9.8-.9 1.7" /><path d="M12 17h.01" /></>),
    discover: (<><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></>),
  };
  return (
    <span className="vh-explore-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {paths[name]}
      </svg>
    </span>
  );
}

// fx3 批次3（155）：粘性介绍段的表白墙视觉图标，与 ExploreIcon 同规格。
function HeartIcon() {
  return (
    <span className="vh-explore-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 20.5C7 16.5 3.5 13.3 3.5 9.6 3.5 6.9 5.6 5 8 5c1.7 0 3.2.9 4 2.2C12.8 5.9 14.3 5 16 5c2.4 0 4.5 1.9 4.5 4.6 0 3.7-3.5 6.9-8.5 10.9Z" />
      </svg>
    </span>
  );
}

const FILTERS = [
  ['all', '全部'],
  ['love', '表白墙'],
  ['feed', '动态'],
] as const;

type Filter = (typeof FILTERS)[number][0];

const PAGE_SIZE = 10;

// 主入口微光按钮：暖橙渐变底（用户定的主按钮色），微光只绕边框。
const WARM_SHIMMER_STYLE = {
  '--a': '#de8f3e',
  '--b': '#bf671f',
  color: '#fff',
} as React.CSSProperties;

// 切回首页不再空白：5 分钟内的旧数据先显示（不转圈），后台静默刷新。
// 只缓存在内存里，切页回来立刻有内容；刷新页面重新拉取。
type HomeCache = {
  at: number;
  title: string;
  subtitle: string;
  notices: any[];
  lovePosts: LovePost[];
  feedPosts: FeedPost[];
  names: Record<string, string>;
  avatars: Record<string, string>;
};
let homeCache: HomeCache | null = null;
const HOME_CACHE_TTL = 5 * 60 * 1000;

// F2：发帖/删帖后清首页缓存，回首页立刻看到最新（失败路径不调，只在成功路径调）。
export function invalidateHomeCache(): void {
  homeCache = null;
}

export default function Home() {
  const nav = useNavigate();
  const reduceMotion = useReducedMotion();
  const [title, setTitle] = useState(BRAND_NAME);
  const [subtitle, setSubtitle] = useState(BRAND_SUBTITLE);
  const [notices, setNotices] = useState<any[]>([]);
  const [lovePosts, setLovePosts] = useState<LovePost[]>([]);
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>([]);
  type CommunityStats = {
    members_joined: number; posts_7d: number; active_members_7d: number;
    photos_total: number; songs_total: number; events_upcoming: number; capsules_total: number;
  };
  const [stats, setStats] = useState<CommunityStats | null>(null);
  useEffect(() => {
    let live = true;
    void supabase.rpc('member_community_stats').then(({ data }) => {
      if (live && data) setStats(data as unknown as CommunityStats);
    });
    return () => { live = false; };
  }, []);
  const [feedLikes, setFeedLikes] = useState<Record<number, number>>({});
  const [feedComments, setFeedComments] = useState<Record<number, number>>({});
  const [loveComments, setLoveComments] = useState<Record<string, number>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const feedImageUrls = useThumbSignedUrls('media', feedPosts.map(post => post.image_url), '480');
  const avatarUrls = useThumbSignedUrls('avatars', Object.values(avatars), '128');
  // fx3 批次4（157）：3D 跑马灯的成员兜底——仅当本页主流程没拉 member_directory
  //（无动态时 ids 为空、主 RPC 被跳过）才补一次轻量 RPC，不与现有请求重复。
  type MarqueeFallbackMember = { id: string; name: string; avatarPath: string | null };
  const [marqueeFallback, setMarqueeFallback] = useState<MarqueeFallbackMember[]>([]);
  const marqueeFallbackAvatarUrls = useThumbSignedUrls('avatars', marqueeFallback.map(m => m.avatarPath), '128');
  const marqueeFallbackTriedRef = useRef(-1);
  const [annPop, setAnnPop] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const showWallLoading = useDelayedLoading(loading);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // 下拉刷新要等到本次重拉真正结束才回弹：loading 翻 true 再翻 false 视为完成；
  // 迟迟没开始（1.5 秒）或 10 秒未完都放行，避免指示条卡住。
  const loadingRef = useRef(loading);
  useEffect(() => { loadingRef.current = loading; }, [loading]);
  const handleHomeRefresh = useCallback(async () => {
    homeCache = null;
    setReloadKey(value => value + 1);
    const startedAt = Date.now();
    let sawLoading = false;
    while (Date.now() - startedAt < 10000) {
      if (loadingRef.current) sawLoading = true;
      else if (sawLoading) return;
      else if (Date.now() - startedAt > 1500) return;
      await new Promise(resolve => setTimeout(resolve, 120));
    }
  }, []);
  const uid = useAuth().session?.user.id ?? null;
  const [ownPosts, setOwnPosts] = useState<number | null>(null);
  const [welcomeOff, setWelcomeOff] = useState(false);
  const wallRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!uid) return;
    try { setWelcomeOff(localStorage.getItem(`qz_home_welcome_off_${uid}`) === '1'); } catch { /* ignore */ }
    let live = true;
    void (async () => {
      const [a, b] = await Promise.all([
        supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', uid).is('deleted_at', null),
        supabase.from('love_wall_posts').select('id', { count: 'exact', head: true }).eq('author_id', uid),
      ]);
      if (live) setOwnPosts((a.count ?? 0) + (b.count ?? 0));
    })();
    return () => { live = false; };
  }, [uid]);
  const dismissWelcome = () => {
    setWelcomeOff(true);
    if (uid) { try { localStorage.setItem(`qz_home_welcome_off_${uid}`, '1'); } catch { /* ignore */ } }
  };
  const [filter, setFilter] = useState<Filter>('all');
  const [loveVisible, setLoveVisible] = useState(PAGE_SIZE);
  const [feedVisible, setFeedVisible] = useState(PAGE_SIZE);

  useEffect(() => {
    let live = true;
    const fresh = reloadKey === 0 && homeCache && Date.now() - homeCache.at < HOME_CACHE_TTL ? homeCache : null;
    if (fresh) {
      setTitle(fresh.title);
      setSubtitle(fresh.subtitle);
      setNotices(fresh.notices);
      setLovePosts(fresh.lovePosts);
      setFeedPosts(fresh.feedPosts);
      setNames(fresh.names);
      setAvatars(fresh.avatars ?? {});
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadError(null);
    (async () => {
      try {
        const { data: ss, error: settingsError } = await supabase.from('site_settings').select('key, value').in('key', ['site_title', 'site_subtitle']);
        if (!live) return;
        let nextTitle = BRAND_NAME;
        let nextSubtitle = BRAND_SUBTITLE;
        (ss ?? []).forEach((x: any) => {
          if (x.key === 'site_title') nextTitle = resolveBrandTitle(x.value);
          if (x.key === 'site_subtitle') nextSubtitle = resolveBrandSubtitle(x.value);
        });
        setTitle(nextTitle);
        setSubtitle(nextSubtitle);
        const nowIso = new Date().toISOString();
        const [n, l, p, b] = await Promise.all([
          supabase.from('board_messages').select('*')
            .eq('is_admin_msg', true).is('deleted_at', null)
            .in('audience', isInApp() ? ['all', 'app'] : ['all'])
            .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
            .or(`publish_at.is.null,publish_at.lte.${nowIso}`)
            .order('is_pinned', { ascending: false }).order('created_at', { ascending: false }).limit(3),
          supabase.rpc('love_wall_published'),
          supabase.from('posts').select('id, author_id, content, image_url, created_at, pinned_at, is_featured, moderation_status, hidden_reason').eq('section', 'feed').is('deleted_at', null)
            .order('pinned_at', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false }).limit(100),
          // A2：首页帖子墙同样藏掉我拉黑的人的动态（读取失败时不过滤，不误藏；表白墙侧由 love_wall_published() 服务端过滤）
          supabase.rpc('my_blocked_members'),
        ]);
        if (!live) return;
        // 草稿由后端 bm_sel 拦住（成员直连也读不到），这里再滤一层是防管理
        // 员本人在首页看到自己的草稿；is_draft 列随迁移上线，迁移前为 undefined。
        const nextNotices = ((n.data ?? []) as any[]).filter(x => !x.is_draft);
        const nextLove = ((l.data ?? []) as LovePost[]).filter(x => x.status === 'published');
        const blockedIds = new Set(((b.data ?? []) as Array<{ id: string }>).map(x => x.id));
        const nextFeed = ((p.data ?? []) as FeedPost[]).filter(x => !blockedIds.has(x.author_id));
        setNotices(nextNotices);
        setLovePosts(nextLove);
        setFeedPosts(nextFeed);

        // 卡片上的点赞/评论计数（只数已加载的帖子，失败不影响主内容）。
        void (async () => {
          const feedIds = nextFeed.map(x => x.id);
          const loveIds = nextLove.map(x => x.id);
          const countBy = (rows: { post_id: unknown }[] | null, key: (r: { post_id: unknown }) => string) => {
            const m: Record<string, number> = {};
            (rows ?? []).forEach(r => { const k = key(r); m[k] = (m[k] ?? 0) + 1; });
            return m;
          };
          if (feedIds.length) {
            const [lk, cm] = await Promise.all([
              supabase.from('post_likes').select('post_id').in('post_id', feedIds),
              supabase.from('comments').select('post_id').is('deleted_at', null).in('post_id', feedIds),
            ]);
            if (live) {
              setFeedLikes(countBy(lk.data as { post_id: unknown }[] | null, r => String(r.post_id)) as Record<number, number>);
              setFeedComments(countBy(cm.data as { post_id: unknown }[] | null, r => String(r.post_id)) as Record<number, number>);
            }
          }
          if (loveIds.length) {
            const lc = await supabase.from('love_wall_comments').select('post_id').in('post_id', loveIds);
            if (live) setLoveComments(countBy(lc.data as { post_id: unknown }[] | null, r => String(r.post_id)));
          }
        })();

        const hasQueryError = [settingsError, n.error, l.error, p.error].some(Boolean);
        if (hasQueryError) {
          setLoadError('部分首页内容暂时无法加载，请检查网络后重试。');
        }

        let nextNames: Record<string, string> = {};
        let nextAvatars: Record<string, string> = {};
        const ids = new Set<string>();
        nextFeed.forEach((x: FeedPost) => ids.add(x.author_id));
        if (ids.size) {
          const { data: dir, error: directoryError } = await supabase.rpc('member_directory', { q: '', lim: 100, skip: 0 });
          if (!live) return;
          if (directoryError) {
            setLoadError('成员资料暂时无法加载，请稍后重试。');
          } else {
            const mp: Record<string, string> = {};
            const av: Record<string, string> = {};
            ((dir ?? []) as any[]).forEach((x: any) => { mp[x.id] = x.display_name ?? x.username; if (x.avatar_path) av[x.id] = x.avatar_path; });
            nextNames = mp;
            nextAvatars = av;
          }
        }
        setNames(nextNames);
        setAvatars(nextAvatars);
        if (!hasQueryError) {
          homeCache = { at: Date.now(), title: nextTitle, subtitle: nextSubtitle, notices: nextNotices, lovePosts: nextLove, feedPosts: nextFeed, names: nextNames, avatars: nextAvatars };
        }
      } catch {
        if (live) setLoadError('首页内容加载失败，请检查网络后重试。');
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [reloadKey]);

  const loveShown = lovePosts.slice(0, loveVisible);
  const feedShown = feedPosts.slice(0, feedVisible);
  // 置顶动态在帖子墙最前（已隐藏的置顶不占置顶位），其余按时间混排。
  const isPinnedFeed = (item: WallItem) => item.kind === 'feed' && !!item.feed.pinned_at && item.feed.moderation_status !== 'hidden';
  const merged: WallItem[] = [...loveShown.map((love): WallItem => ({ kind: 'love', id: love.id, created_at: love.created_at, love })),
    ...feedShown.map((feed): WallItem => ({ kind: 'feed', id: feed.id, created_at: feed.created_at, feed }))]
    .sort((a, b) => {
      const pa = isPinnedFeed(a); const pb = isPinnedFeed(b);
      if (pa && pb) return new Date((b as { feed: FeedPost }).feed.pinned_at as string).getTime() - new Date((a as { feed: FeedPost }).feed.pinned_at as string).getTime();
      if (pa) return -1;
      if (pb) return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  const visibleItems: WallItem[] = filter === 'love'
    ? loveShown.map((love): WallItem => ({ kind: 'love', id: love.id, created_at: love.created_at, love }))
    : filter === 'feed'
      ? feedShown.map((feed): WallItem => ({ kind: 'feed', id: feed.id, created_at: feed.created_at, feed }))
      : merged;
  // 头像叠圈数据：复用本页已拉的 member_directory 名字/头像映射，不新增查询。
  const circleMembers = Object.entries(names).map(([id, name]) => ({
    id,
    name,
    avatarUrl: avatars[id] ? (avatarUrls[avatars[id]]?.thumb ?? avatarUrls[avatars[id]]?.full ?? null) : null,
  }));
  // fx3 批次4（157）：3D 跑马灯优先复用上面的成员映射；主流程没拉到目录（无动态）时
  // 补一次 member_directory 轻量 RPC（与发现页同口径、lim 24），每个 reloadKey 只补一次。
  const namesCount = Object.keys(names).length;
  useEffect(() => {
    if (loading || namesCount > 0) return;
    if (marqueeFallbackTriedRef.current === reloadKey) return;
    marqueeFallbackTriedRef.current = reloadKey;
    let live = true;
    void supabase.rpc('member_directory', { q: '', lim: 24, skip: 0 }).then(({ data, error }) => {
      if (!live || error) return;
      setMarqueeFallback(((data ?? []) as any[]).map((x: any) => ({
        id: x.id,
        name: x.display_name ?? x.username,
        avatarPath: x.avatar_path ?? null,
      })));
    });
    return () => { live = false; };
  }, [loading, namesCount, reloadKey]);
  const marqueeMembers = circleMembers.length >= 6
    ? circleMembers
    : marqueeFallback.map(m => ({
      id: m.id,
      name: m.name,
      avatarUrl: m.avatarPath ? (marqueeFallbackAvatarUrls[m.avatarPath]?.thumb ?? marqueeFallbackAvatarUrls[m.avatarPath]?.full ?? null) : null,
    }));
  // 弹跳卡堆数据：复用本页已拉的 posts（精选为门槛，不足用置顶/最新补），不新增查询。
  const bounceItems = pickBouncePosts(feedPosts, 4).map(post => ({
    id: post.id,
    author: names[post.author_id] || '成员',
    excerpt: post.content || '分享了一条动态',
    tag: bounceTagOf(post),
    avatarUrl: avatars[post.author_id] ? (avatarUrls[avatars[post.author_id]]?.thumb ?? avatarUrls[avatars[post.author_id]]?.full ?? null) : null,
    timeLabel: timeAgo(post.created_at),
  }));
  const hasMore = filter === 'love'
    ? lovePosts.length > loveVisible
    : filter === 'feed'
      ? feedPosts.length > feedVisible
      : lovePosts.length > loveVisible || feedPosts.length > feedVisible;
  const bothEmpty = !loading && lovePosts.length === 0 && feedPosts.length === 0;

  // fx3 批次3（155）：班级介绍粘性滚动段。文案全部复用本站已有介绍语（欢迎卡 / 口号 / 入口区），统计数复用本页 stats，不新增查询。
  const stickyItems: StickyScrollItem[] = [
    {
      id: 'daily',
      title: '记录日常',
      kicker: stats && stats.photos_total > 0 ? `${stats.photos_total} 张照片` : '大家的照片',
      visual: <ExploreIcon name="album" />,
      body: '发动态记录日常，相册里看大家的照片。班级的故事从第一条开始。',
    },
    {
      id: 'heart',
      title: '写下心意',
      kicker: '表白墙',
      visual: <HeartIcon />,
      body: '去表白墙写心里话，或者到匿名提问问问大家。',
    },
    {
      id: 'songs',
      title: '听见歌声',
      kicker: stats && stats.songs_total > 0 ? `${stats.songs_total} 首歌` : '歌声墙',
      visual: <ExploreIcon name="music" />,
      body: '歌声墙里听听大家唱的。',
    },
    {
      id: 'future',
      title: '留住青春',
      kicker: stats && stats.capsules_total > 0 ? `${stats.capsules_total} 封寄给未来` : '时光胶囊',
      visual: <ExploreIcon name="capsule" />,
      body: '时光胶囊写给未来的自己。',
      action: (
        <div className="vh-welcome-actions">
          {/* fx3 批次4（173）：粘性介绍末段主行动换互动按钮，导航逻辑不变 */}
          <InteractiveHoverButton className="vh-compose-ihb" onClick={() => nav('/feed?compose=1')}>发第一条动态</InteractiveHoverButton>
          <button type="button" className="vh-wall-compose" onClick={() => nav('/love-wall?compose=1')}>写表白</button>
        </div>
      ),
    },
  ];

  const saveHomeScroll = () => {
    try {
      sessionStorage.setItem('qz_home_restore', JSON.stringify({
        y: window.scrollY, filter, loveVisible, feedVisible, ts: Date.now(),
      }));
    } catch { /* ignore */ }
  };
  const restoreDoneRef = useRef(false);
  useEffect(() => {
    if (loading || restoreDoneRef.current) return;
    restoreDoneRef.current = true;
    try {
      const raw = sessionStorage.getItem('qz_home_restore');
      if (!raw) return;
      sessionStorage.removeItem('qz_home_restore');
      const saved = JSON.parse(raw) as { y?: number; filter?: Filter; loveVisible?: number; feedVisible?: number; ts?: number };
      if (!saved.ts || Date.now() - saved.ts > 10 * 60 * 1000) return;
      if (saved.filter) setFilter(saved.filter);
      if (saved.loveVisible) setLoveVisible(saved.loveVisible);
      if (saved.feedVisible) setFeedVisible(saved.feedVisible);
      const y = saved.y ?? 0;
      requestAnimationFrame(() => window.setTimeout(() => window.scrollTo(0, y), 60));
    } catch { /* ignore */ }
  }, [loading]);

  function loadMore() {
    if (filter === 'love') setLoveVisible(value => value + PAGE_SIZE);
    else if (filter === 'feed') setFeedVisible(value => value + PAGE_SIZE);
    else {
      setLoveVisible(value => value + PAGE_SIZE);
      setFeedVisible(value => value + PAGE_SIZE);
    }
  }

  return (
    <PullToRefresh onRefresh={handleHomeRefresh}>
    <div className="page vibe-home kb1 kb1-home">
      {loadError && (
        <div className="vh-load-error" role="alert">
          <span>{loadError}</span>
          <button type="button" onClick={() => setReloadKey(value => value + 1)} disabled={loading}>
            {loading ? '正在重试…' : '重新加载'}
          </button>
        </div>
      )}
      <div className="vh-head-wrap">
        {/* 效果第二轮批次4 P1：虹彩薄膜替换原极光静态色晕（二选一，不叠两层动态背景） */}
        <Iridescence />
        <DotGrid />
        <Meteors />
        {/* fx4 批次4（302）：hero 标题电流描边扫过 + 微火花（入场一遍 + 低频循环）；
            标题文案、157 跑马灯、155 粘性段保留 */}
        <LargeTitleBar title={title} subtitle={subtitle} headerClassName="vh-intro" splitTitle subtitleShine electricTitle
          action={(
            <button type="button" className="vh-search-btn" aria-label="搜索全站内容"
              onClick={() => window.dispatchEvent(new CustomEvent('qznb:open-search'))}>
              <span aria-hidden="true">⌕</span>
            </button>
          )} />
      </div>

      {/* Dinggao 双液滴光学透镜（motion-dual-droplet）：首页标题下方彩蛋一处。
          与首屏 Iridescence 各占一个 WebGL 上下文——用户 2026-12-13 亲批破例接回。 */}
      <DualDropletLens />

      {/* fx5（455）：hero 中文标语行换动感排版——逐字随滚动/指针拉伸倾斜呼吸，
          英文标题 302 电流描边不动；文案沿用原四词口号 */}
      <p className="vh-focus-line">
        <KineticTypography text="记录日常·写下心意·听见歌声·留住青春" />
      </p>

      {ownPosts === 0 && !welcomeOff && (
        <div className="vh-welcome">
          <button type="button" className="vh-welcome-close" aria-label="关闭欢迎提示" onClick={dismissWelcome}>✕</button>
          {/* fx5（465）：欢迎语换文字变形 Pro——多句站内文案轮换变形，
              首次入场等价保留 125 逐字生成感（模糊展开+拉伸），文案均为站内既有说法 */}
          <strong><TextMorphPro phrases={['欢迎来到 Class Memory', '这里是咱们班的社区', '记录日常，写下心意', '记录班级的每一天']} /></strong>
          <p>这里是咱们班的社区：发动态记录日常、去表白墙写心里话、相册里看大家的照片。先发第一条，让大家认识你。</p>
          <div className="vh-welcome-actions">
            <ShimmerButton className="vh-compose-shimmer" borderRadius="999px" style={WARM_SHIMMER_STYLE} onClick={() => nav('/feed?compose=1')}>发第一条动态</ShimmerButton>
            <button type="button" className="vh-wall-compose" onClick={() => wallRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })}>先看看大家的分享</button>
          </div>
        </div>
      )}

      <div className="vh-compose-row">
        {/* fx4 批次1（281）：173 互动按钮保留作主按钮本体，旁侧家族展开钮承载发动态/写表白/去相册三动作，导航逻辑不变 */}
        <Magnet style={{ flex: 1 }}>
          <FamilyButton
            main={<InteractiveHoverButton className="vh-compose-ihb" onClick={() => nav('/feed?compose=1')}>发动态</InteractiveHoverButton>}
            actions={[
              { id: 'feed', label: '发动态', onSelect: () => nav('/feed?compose=1') },
              { id: 'love', label: '写表白', onSelect: () => nav('/love-wall?compose=1') },
              { id: 'album', label: '去相册', onSelect: () => nav('/albums') },
            ]}
          />
        </Magnet>

      </div>

      {/* fx4 批次1（343）：首页邀请/分享区——复制本站链接邀请同学（链接由当前地址拼装，不硬编码域名） */}
      <div className="fx4-share-row">
        <p>邀请同学一起来 <strong>Class Memory</strong>，把链接发到班群吧</p>
        <ScriptCopyBtn getText={() => buildSiteLink(window.location.origin, window.location.pathname)} />
      </div>

      {/* fx3 批次4（157）：3D 成员跑马灯——hero 下方首屏唯一一处，复用本页 member_directory 数据，成员不足 6 位自动隐藏 */}
      <Marquee3D className="vh-marquee3d" members={marqueeMembers} />

      {notices.length > 0 && (
        <motion.section initial={reduceMotion ? false : { opacity: 0, y: 18 }}
          whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.14 }}
          transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}>
          <div className="vh-section-head">
            <div><h2>公告</h2><p>需要留意的消息</p></div>
            <button className="vh-text-link" onClick={() => nav('/board')}>全部公告 ↗</button>
          </div>
          <CardSwitcher
            label="公告卡片"
            items={notices.map((n, i) => (
              <button className={`vh-notice${i === 0 ? ' vh-notice-first' : ''}`} key={n.id} onClick={() => setAnnPop(n)}>
                {i === 0 && <BorderBeam duration={9} color="rgba(180, 67, 85, .55)" />}
                <span className="vh-notice-tag">{i === 0 ? <ShinyText text="最新公告" color="#96713D" shine="#e8d5a8" /> : '站内消息'}</span>
                <strong><DecryptedText text={n.title || '公告'} /></strong>
                <p>{(n.content || '').slice(0, 160)}</p>
                <time>{timeAgo(n.created_at)}</time>
              </button>
            ))}
          />
        </motion.section>
      )}

      <motion.section initial={reduceMotion ? false : { opacity: 0, y: 18 }}
        whileInView={reduceMotion ? undefined : { opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.14 }}
        transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}>
        <div className="vh-section-head" ref={wallRef}>
          <div><h2>帖子墙</h2><p>表白与动态，按时间排在一起</p></div>
        </div>
        {/* 效果第二轮批次2 A组：精选动态弹跳卡堆（无精选时不渲染，原帖子墙不动） */}
        <BounceCards items={bounceItems} onNavigate={saveHomeScroll} />
        {stats && (
          <div className="vh-now-row">
            {circleMembers.length >= 2 && (
              <AvatarCircles people={circleMembers} max={5} total={stats.members_joined} label={`已有 ${stats.members_joined} 位同学加入`} />
            )}
            <p className="vh-stats-line">
              已有 <NumberTicker value={stats.members_joined} /> 位同学加入 · 最近 7 天新发 <NumberTicker value={stats.posts_7d} /> 条
              {stats.active_members_7d > 0 ? <> · <NumberTicker value={stats.active_members_7d} /> 位同学在分享</> : null}
            </p>
          </div>
        )}
        <div className="vh-wall-filters" role="group" aria-label="筛选帖子">
          {FILTERS.map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={`vh-wall-filter${filter === key ? ' is-active' : ''}`}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (showWallLoading ? <div className="vh-load-state"><InlineLoading label="帖子加载中…" /></div> : null) : bothEmpty ? (
          <div className="vh-wall-empty vh-wall-empty-rich">
            <strong>这里还空着，等第一份分享</strong>
            <p>发一条动态、写一句表白，或者去相册看看大家的照片——班级的故事从第一条开始。</p>
            <div className="vh-welcome-actions">
              <ShimmerButton className="vh-compose-shimmer" borderRadius="999px" style={WARM_SHIMMER_STYLE} onClick={() => nav('/feed?compose=1')}>发第一条动态</ShimmerButton>
              <button type="button" className="vh-wall-compose" onClick={() => nav('/love-wall?compose=1')}>写表白</button>
            </div>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="vh-wall-empty vh-wall-empty-rich">
            <p>{filter === 'love' ? '表白墙这里还没有内容。' : filter === 'feed' ? '动态这里还没有内容。' : '这里还没有内容。'}</p>
            {filter === 'love' && <button type="button" className="vh-wall-compose" onClick={() => nav('/love-wall?compose=1')}>去写第一条表白</button>}
            {filter === 'feed' && <button type="button" className="vh-wall-compose" onClick={() => nav('/feed?compose=1')}>去发第一条动态</button>}
          </div>
        ) : (
          <AnimatedList className="vh-wall-list">
            {visibleItems.map((item, itemIndex) => item.kind === 'love' ? (
              <AnimatedListItem key={`love-${item.id}`} index={itemIndex}>
              <Link className="vh-wall-card" to={`/love-wall?post=${item.id}`} aria-label="查看这条表白" onClick={saveHomeScroll}>
                <span className="vh-cat-tag" style={(() => { const c = loveCategoryColor(item.love.category); return { backgroundColor: c.bg, color: c.fg }; })()}>
                  {item.love.category || '表白墙'}
                </span>
                <span className="vh-wall-to">TO · {item.love.recipient_name || 'TA'}</span>
                <p className="vh-wall-content">{item.love.content}</p>
                <span className="vh-wall-meta">
                  {item.love.is_anonymous ? '匿名同学' : item.love.author_display_name || '同学'} · {timeAgo(item.created_at)}
                  {loveComments[item.id] ? ` · 评论 ${loveComments[item.id]}` : ''}
                </span>
              </Link>
              </AnimatedListItem>
            ) : (
              <AnimatedListItem key={`feed-${item.id}`} index={itemIndex}>
              <div className="vh-wall-card">
                <Link className="vh-wall-authorlink" to={`/members/${item.feed.author_id}`} aria-label={`查看${names[item.feed.author_id] || '成员'}的主页`} onClick={saveHomeScroll}>
                  <span className="vh-wall-avatar-wrap"><span className="vh-wall-avatar vh-wall-avatar-fallback">{(names[item.feed.author_id] || '成').slice(0, 1)}</span>{avatars[item.feed.author_id] && (avatarUrls[avatars[item.feed.author_id]]?.thumb ?? avatarUrls[avatars[item.feed.author_id]]?.full) ? <img className="vh-wall-avatar" src={avatarUrls[avatars[item.feed.author_id]]?.thumb ?? avatarUrls[avatars[item.feed.author_id]]?.full} alt="" onError={e => { const el = e.currentTarget; const full = avatarUrls[avatars[item.feed.author_id]]?.full; if (full && el.src !== full) el.src = full; else el.style.display = 'none'; }} /> : null}</span>
                  <span className="vh-wall-to">{names[item.feed.author_id] || '成员'}</span>
                  <span className="vh-wall-meta">{timeAgo(item.created_at)}</span>
                </Link>
                {item.feed.moderation_status === 'hidden' && (
                  <div role="note" style={{ margin: '8px 0 2px', padding: '8px 10px', borderRadius: 10, background: '#fdf3e7', border: '1px solid #f0dcbc', color: '#8a5a12', fontSize: 12.5, lineHeight: 1.55 }}>
                    <strong>已被隐藏</strong>{item.feed.author_id === uid ? '，其他同学看不到这条内容。' : '（仅作者与管理员可见）'}{item.feed.hidden_reason ? ` 原因：${item.feed.hidden_reason}` : ''}
                    {item.feed.author_id === uid && (
                      <span style={{ display: 'inline-block', marginLeft: 8, verticalAlign: 'middle' }}>
                        <AppealButton targetType="post" targetId={String(item.feed.id)} />
                      </span>
                    )}
                  </div>
                )}
                <Link className="vh-wall-mainlink" to={`/feed?post=${item.feed.id}`} aria-label="查看这条动态" onClick={saveHomeScroll}>
                  <span className="vh-wall-tags">
                    <span className="vh-cat-tag vh-cat-feed">动态</span>
                    {item.feed.pinned_at && item.feed.moderation_status !== 'hidden' && <span className="vh-cat-tag vh-cat-pinned"><ShinyText text="置顶" color="#47845A" shine="#cdeeda" /></span>}
                    {item.feed.is_featured && <span className="vh-cat-tag vh-cat-featured"><ShinyText text="精选" color="#9B773D" shine="#f6e7bd" /></span>}
                  </span>
                  <p className="vh-wall-content">{item.feed.content || '分享了一条动态'}</p>
                  {item.feed.image_url && (feedImageUrls[item.feed.image_url]?.thumb ?? feedImageUrls[item.feed.image_url]?.full) && (
                    <PostMedia url={feedImageUrls[item.feed.image_url]?.thumb ?? feedImageUrls[item.feed.image_url]?.full} fallbackUrl={feedImageUrls[item.feed.image_url]?.thumb ? feedImageUrls[item.feed.image_url]?.full : undefined} className="vh-wall-media" />
                  )}
                  {(feedLikes[item.feed.id] || feedComments[item.feed.id]) ? (
                    <span className="vh-wall-counts">
                      {feedLikes[item.feed.id] ? `♡ ${feedLikes[item.feed.id]}` : ''}
                      {feedLikes[item.feed.id] && feedComments[item.feed.id] ? ' · ' : ''}
                      {feedComments[item.feed.id] ? `评论 ${feedComments[item.feed.id]}` : ''}
                    </span>
                  ) : null}
                </Link>
              </div>
              </AnimatedListItem>
            ))}
          </AnimatedList>
        )}

        {hasMore && (
          <div className="vh-wall-more">
            <button type="button" className="vh-wall-more-btn" onClick={loadMore}>加载更多</button>
          </div>
        )}
      </motion.section>

      {/* 效果第二轮批次1：滚动速度字分隔带（速度随滚动变化，离屏暂停） */}
      <ScrollVelocity className="vh-velocity-band" text="CLASS MEMORY · 我们的青春档案" />

      {/* fx3 批次3（155）：班级介绍粘性滚动——视觉卡粘住，文案逐段滚过时交叉淡化切换 */}
      <section aria-label="认识 Class Memory">
        <div className="vh-section-head">
          <div><h2>认识 Class Memory</h2><p>记录日常 · 写下心意 · 听见歌声 · 留住青春</p></div>
        </div>
        <StickyScrollReveal items={stickyItems} />
      </section>

      {/* fx4 批次2（371）InView 入场触发 + fx2 MagicBento 聚光便当格：段头与网格分别入场，格子保留聚光/边框辉光 */}
      <section>
        <InView>
          <div className="vh-section-head">
            <div><h2>去逛逛</h2><p>班级里的其他角落</p></div>
          </div>
        </InView>
        <InView>
        <MagicBentoGrid items={[
          {
            to: '/music', tileClass: 'vh-explore-music-space', icon: <ExploreIcon name="music" />,
            title: '音乐空间',
            subtitle: '搜歌听歌，自己的播放体验',
          },
          {
            to: 'https://radio.qianzhi.pw/download.html', external: true, tileClass: 'vh-explore-musicdl', icon: <ExploreIcon name="music" />,
            title: '千栀音乐下载',
            subtitle: '五平台搜歌标来源，试听下载',
          },
          {
            to: '/albums', tileClass: 'vh-explore-album', icon: <ExploreIcon name="album" />,
            title: '相册',
            subtitle: stats && stats.photos_total > 0 ? `${stats.photos_total} 张照片` : '大家的照片',
          },
          {
            to: '/songs', tileClass: 'vh-explore-music', icon: <ExploreIcon name="music" />,
            title: '歌声墙',
            subtitle: stats && stats.songs_total > 0 ? `${stats.songs_total} 首歌` : '听听大家唱的',
          },
          ...(stats && stats.events_upcoming > 0 ? [{
            to: '/events', tileClass: 'vh-explore-event', icon: <ExploreIcon name="event" />,
            title: '活动',
            subtitle: `${stats.events_upcoming} 个活动报名中`,
          }] : []),
          {
            to: '/capsule', tileClass: 'vh-explore-capsule', icon: <ExploreIcon name="capsule" />,
            title: '时光胶囊',
            subtitle: stats && stats.capsules_total > 0 ? `${stats.capsules_total} 封寄给未来` : '写给未来的自己',
          },
          {
            to: '/questions', tileClass: 'vh-explore-question', icon: <ExploreIcon name="question" />,
            title: '匿名提问',
            subtitle: '问问大家',
          },
          {
            to: '/explore', tileClass: 'vh-explore-discover', icon: <ExploreIcon name="discover" />,
            title: '发现更多',
            subtitle: '全部功能',
          },
        ]} />
        </InView>
      </section>

      {/* fx4 批次5（357）：首页底部笔记本滚动展示——粘性段内样机随滚动展开，
          屏幕界面为纯 CSS 的 Class Memory 示意；只加新段落，既有结构与逻辑不动 */}
      <MacbookScroll />

      {annPop && (
        <div className="vh-modal-backdrop" onClick={() => setAnnPop(null)}>
          <article className="vh-modal" onClick={e => e.stopPropagation()}>
            <button className="vh-modal-close" onClick={() => setAnnPop(null)}>关闭</button>
            <h3>{annPop.title || '公告'}</h3>
            <p>{annPop.content}</p>
            <time style={{ color: '#97a3af', fontSize: 11 }}>{timeAgo(annPop.created_at)}</time>
          </article>
        </div>
      )}
      <VisitCounter />
    </div>
    </PullToRefresh>
  );
}
