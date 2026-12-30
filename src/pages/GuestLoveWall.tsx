import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { getSignedUrls } from '../lib/media';
import { timeAgo } from '../lib/time';
import { dedupeById, needsExpand, parsePostParam } from '../lib/guestPaging';
import { FeedSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import { loveCategoryColor } from '../lib/loveCategories';
import Particles from '../components/fx/Particles';
import MaskReveal from '../components/fx4/MaskReveal';
import './Guest.cruip.css';

type GuestPost = {
  id: string;
  recipient_name: string | null;
  category: string;
  content: string;
  is_anonymous: boolean;
  created_at: string;
  comment_count: number | string;
};
type GuestMedia = {
  id: string;
  post_id: string;
  path: string;
  kind: 'image' | 'video';
  sort: number;
};

const PAGE_SIZE = 20;

// P2-4：?post= 定位不到时的小提示。
const POST_NOT_FOUND_HINT = '这条内容不在当前已加载的列表里，可点加载更多继续找';

function GuestLoveCard({ post, index, attachments, anonymousMediaHidden, onLoginRequired, highlighted, autoExpand }: {
  post: GuestPost;
  index: number;
  attachments: Array<GuestMedia & { url?: string }>;
  anonymousMediaHidden: boolean;
  onLoginRequired: () => void;
  highlighted: boolean;
  autoExpand: boolean;
}) {
  const categoryColor = loveCategoryColor(post.category);
  const colors = { background: categoryColor.bg, color: categoryColor.fg };
  // P2-7：正文 6 行折叠。?post= 定位到的卡片自动展开（P2-4 联动）。
  const [expanded, setExpanded] = useState(autoExpand);
  useEffect(() => {
    if (autoExpand) setExpanded(true);
  }, [autoExpand]);
  const collapsible = needsExpand(post.content);
  const clamped = collapsible && !expanded;
  return (
    /* fx4 批次4（361）：卡片遮罩显影入场——渐变遮罩扫过显影、入视口触发一次；
       卡片内容与导航零改动，扫完撤罩恢复阴影 */
    <MaskReveal index={index}>
      <article
        id={`love-post-${post.id}`}
        style={{
          padding: 17, borderRadius: 18, border: '1px solid #e9ebf0',
          background: '#fff',
          boxShadow: highlighted ? '0 8px 28px #202a3d0a, 0 0 0 3px rgba(176, 64, 79, .35)' : '0 8px 28px #202a3d0a',
          transition: 'box-shadow 2s ease',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 11, fontWeight: 700, background: colors.background, color: colors.color, borderRadius: 999, padding: '4px 10px' }}>{post.category}</span>
          <span style={{ fontSize: 11, color: '#8a93a1' }}>{timeAgo(post.created_at)}</span>
        </div>
        {post.recipient_name && <div style={{ marginTop: 10, fontSize: 12.5, color: '#333946' }}>TO · <b>{post.recipient_name}</b></div>}
        <p style={{
          whiteSpace: 'pre-wrap', lineHeight: 1.8, margin: '10px 0 12px', overflowWrap: 'anywhere', fontSize: 14.5,
          ...(clamped ? { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 6, overflow: 'hidden' } : {}),
        }}>{post.content}</p>
        {collapsible && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(value => !value)}
            style={{ margin: '-4px 0 10px', padding: 0, border: 0, background: 'transparent', color: '#5a7ba6', fontSize: 12, fontWeight: 650, cursor: 'pointer' }}
          >
            {expanded ? '收起' : '展开全文'}
          </button>
        )}
        {attachments.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: attachments.filter(item => item.kind === 'image').length === 1 ? '1fr' : 'repeat(3,minmax(0,1fr))', gap: 6, margin: '4px 0 10px' }}>
            {attachments.map(item => item.url ? item.kind === 'image' ? (
              <a key={item.id} href={item.url} target="_blank" rel="noreferrer">
                <img src={item.url} alt="表白墙附件" loading="lazy" decoding="async" style={{ display: 'block', width: '100%', maxHeight: 340, objectFit: 'cover', borderRadius: 12 }} />
              </a>
            ) : (
              <video key={item.id} src={item.url} controls playsInline preload="metadata" style={{ gridColumn: '1 / -1', width: '100%', maxHeight: 340, borderRadius: 12, background: '#000' }} />
            ) : null)}
          </div>
        )}
        {/* P2-3：匿名帖有附件但被脱敏（媒体 RPC 返回里该帖出现过、path 全为 null）
            时才显示；本来无附件的帖子不显示。 */}
        {anonymousMediaHidden && (
          <div style={{ margin: '4px 0 10px', fontSize: 12, color: '#8a93a1' }}>匿名投稿附件不公开</div>
        )}
        <div style={{ fontSize: 11, color: '#606673' }}>{post.is_anonymous ? '匿名同学' : '班级同学'} · 已公开展示</div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginTop: 12, paddingTop: 10, borderTop: '1px solid #f0f2f6' }}>
          {/* P2-13：点赞/评论触控高度提到 36px（字号 12.5px 不动），横向留出内边距。 */}
          <button type="button" onClick={onLoginRequired} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 36, border: 0, background: 'transparent', color: '#5a6472', fontSize: 12.5, padding: '0 10px' }}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ width: 13, height: 13, verticalAlign: -2, marginRight: 3 }}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>点赞</button>
          <button type="button" onClick={onLoginRequired} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 36, border: 0, background: 'transparent', color: '#5a6472', fontSize: 12.5, padding: '0 10px' }}>评论（{Number(post.comment_count) || 0}）</button>
          {/* P3-3：游客举报入口，点后走登录引导再举报（不新造举报后端）。 */}
          <button type="button" onClick={onLoginRequired} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 36, border: 0, background: 'transparent', color: '#5a6472', fontSize: 12.5, padding: '0 10px' }}>举报</button>
        </div>
      </article>
    </MaskReveal>
  );
}


export default function GuestLoveWall({ onLoginRequired }: { onLoginRequired: () => void }) {
  const [posts, setPosts] = useState<GuestPost[]>([]);
  const [media, setMedia] = useState<Record<string, Array<GuestMedia & { url?: string }>>>({});
  // P2-3：post_id → 该帖在媒体 RPC 返回里出现过、但 path 全为 null（附件被脱敏）。
  const [anonymousMediaHidden, setAnonymousMediaHidden] = useState<Record<string, true>>({});
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  // P2-4：?post= 定位高亮。
  const [searchParams] = useSearchParams();
  const targetPostId = parsePostParam(searchParams.toString());
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [postNotFound, setPostNotFound] = useState(false);
  const focusDoneRef = useRef<string | null>(null);

  // 按已加载帖子 id 分批调 love_wall_media_for_posts（P2-2：避免一次全签）。
  // 返回里 path 全为 null 的行不丢弃：记下来供 P2-3 判断匿名附件是否被脱敏。
  const loadMediaForIds = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    const { data: mediaRows, error: mediaError } = await supabase.rpc('love_wall_media_for_posts' as any, { p_post_ids: ids });
    if (mediaError || !Array.isArray(mediaRows) || !mediaRows.length) return;
    const raw = mediaRows as Array<GuestMedia & { path: string | null }>;
    const hidden: Record<string, true> = {};
    const byPost = new Map<string, Array<GuestMedia & { path: string | null }>>();
    raw.forEach(item => {
      const list = byPost.get(item.post_id) || [];
      list.push(item);
      byPost.set(item.post_id, list);
    });
    byPost.forEach((items, postId) => {
      if (items.length > 0 && items.every(item => item.path == null)) hidden[postId] = true;
    });
    if (Object.keys(hidden).length > 0) {
      setAnonymousMediaHidden(current => ({ ...current, ...hidden }));
    }
    const listed = raw.filter((item): item is typeof item & { path: string } => typeof item.path === 'string' && item.path.length > 0);
    if (!listed.length) return;
    let signed: Record<string, string> = {};
    try {
      signed = await getSignedUrls('media', listed.map(item => item.path));
    } catch {
      // 附件签名失败时仍展示公开文字，不影响浏览。
    }
    const grouped: Record<string, Array<GuestMedia & { url?: string }>> = {};
    listed.forEach(item => {
      (grouped[item.post_id] = grouped[item.post_id] || []).push({ ...item, url: signed[item.path] });
    });
    setMedia(current => {
      const next = { ...current };
      Object.entries(grouped).forEach(([postId, items]) => {
        // P2-5：按 id 合并，已有附件只刷新签名 URL（位置不动），新附件追加——
        // 57 分钟重签后图片地址能真正更新，而不是被去重挡掉。
        const byId = new Map((next[postId] || []).map(item => [item.id, item]));
        items.forEach(item => { byId.set(item.id, { ...(byId.get(item.id) ?? {}), ...item }); });
        next[postId] = [...byId.values()];
      });
      return next;
    });
  }, []);

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      setError('');
      setPosts([]);
      setMedia({});
      setAnonymousMediaHidden({});
      setHasMore(false);
      setHighlightedId(null);
      setPostNotFound(false);
      focusDoneRef.current = null;
      try {
        const { data, error: rpcError } = await supabase.rpc('love_wall_guest_published' as any, { p_limit: PAGE_SIZE, p_offset: 0 });
        if (rpcError) throw rpcError;
        const rows = (Array.isArray(data) ? data : []) as GuestPost[];
        if (!alive) return;
        setPosts(rows);
        setHasMore(rows.length === PAGE_SIZE);
        await loadMediaForIds(rows.map(post => post.id));
      } catch {
        if (alive) setError('加载失败，请稍后重试。');
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, [reloadKey, loadMediaForIds]);

  // P2-5：签名有效期 3600 秒；帖子加载完 57 分钟后把附件重签一次，
  // 长会话里表白图片不悄悄失效（与批量钩子同款定时）。
  useEffect(() => {
    if (loading || posts.length === 0) return undefined;
    const timer = window.setTimeout(() => { void loadMediaForIds(posts.map(post => post.id)); }, 57 * 60_000);
    return () => window.clearTimeout(timer);
  }, [loading, posts, loadMediaForIds]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    const { data, error: rpcError } = await supabase.rpc('love_wall_guest_published' as any, { p_limit: PAGE_SIZE, p_offset: posts.length });
    setLoadingMore(false);
    if (rpcError) {
      setError('加载更多内容失败，请重试。');
      return;
    }
    const rows = (Array.isArray(data) ? data : []) as GuestPost[];
    // P2-2：按 id 去重，翻页期间有新帖插入也不重复展示。
    const fresh = rows.filter(row => !posts.some(post => post.id === row.id));
    setPosts(current => dedupeById(current, rows));
    setHasMore(rows.length === PAGE_SIZE);
    await loadMediaForIds(fresh.map(post => post.id));
  }

  // P2-4：?post= 定位。找到对应卡片时滚动定位 + 高亮描边 2 秒淡出（box-shadow
  // transition），并自动展开折叠正文；找不到时显示小提示，不报错、不跳登录。
  useEffect(() => {
    if (!targetPostId || loading) return;
    if (focusDoneRef.current === targetPostId) return;
    if (!posts.some(post => post.id === targetPostId)) {
      setPostNotFound(true);
      return;
    }
    focusDoneRef.current = targetPostId;
    setPostNotFound(false);
    setHighlightedId(targetPostId);
    const timer = window.setTimeout(() => {
      document.getElementById(`love-post-${targetPostId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    const clear = window.setTimeout(() => setHighlightedId(null), 2600);
    return () => { window.clearTimeout(timer); window.clearTimeout(clear); };
  }, [targetPostId, loading, posts]);

  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '10px 0 110px', color: '#1f2a3a' }}>
      {/* 效果批次2：与登录版表白墙共用顶部粒子星尘 */}
      <div style={{ position: 'relative' }}>
        <Particles />
        <header className="guest-cruip-section-head" style={{ position: 'relative', zIndex: 1 }}>
          <span className="guest-eyebrow">PUBLIC · LITTLE FEELINGS</span>
          <h1>表白墙</h1>
          <p>
            这里展示已经审核公开的心意。登录后点赞、评论与发布。
          </p>
        </header>
      </div>

      <div className="guest-cruip-notice-strip">
        <span>只展示审核通过的公开投稿</span>
        <button type="button" className="guest-button guest-button-primary" onClick={onLoginRequired}>登录后参与</button>
      </div>

      {showSkeleton && <FeedSkeleton count={2} />}
      {!loading && !error && postNotFound && (
        <div role="status" style={{ padding: 14, borderRadius: 14, background: '#fff', border: '1px solid #e9ebf0', color: '#697386', textAlign: 'center', fontSize: 12, marginBottom: 12 }}>{POST_NOT_FOUND_HINT}</div>
      )}
      {!loading && error && (
        <div role="status" style={{ padding: 22, borderRadius: 16, background: '#fff', border: '1px solid #e9ebf0', color: '#697386', textAlign: 'center' }}>
          <p style={{ margin: '0 0 12px' }}>{error}</p>
          <button type="button" onClick={() => setReloadKey(value => value + 1)} style={{
            padding: '8px 14px', borderRadius: 999, border: '1px solid #dfe3ea', background: '#fff', color: '#333946',
          }}>重新加载</button>
        </div>
      )}
      {!loading && !error && posts.length === 0 && (
        <div style={{ padding: 28, textAlign: 'center', border: '1px dashed #dfe3ea', borderRadius: 18, color: '#87909d', background: '#fff' }}>
          暂时还没有公开的表白内容。
        </div>
      )}

      <div style={{ display: 'grid', gap: 12 }}>
        {posts.map((post, postIndex) => (
          <GuestLoveCard
            key={post.id}
            post={post}
            index={postIndex}
            attachments={media[post.id] || []}
            anonymousMediaHidden={post.is_anonymous === true && anonymousMediaHidden[post.id] === true}
            onLoginRequired={onLoginRequired}
            highlighted={highlightedId === post.id}
            autoExpand={highlightedId === post.id}
          />
        ))}
      </div>

      {!loading && !error && hasMore && (
        <button type="button" className="guest-load-more" disabled={loadingMore} onClick={() => void loadMore()} style={{ marginTop: 14 }}>{loadingMore ? '正在加载…' : '加载更多表白'}</button>
      )}

      <button type="button" className="guest-cruip-fab" onClick={onLoginRequired}>写表白</button>
    </main>
  );
}
