import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getSignedUrls } from '../lib/media';
import { timeAgo } from '../lib/time';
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


export default function GuestLoveWall({ onLoginRequired }: { onLoginRequired: () => void }) {
  const [posts, setPosts] = useState<GuestPost[]>([]);
  const [media, setMedia] = useState<Record<string, Array<GuestMedia & { url?: string }>>>({});
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const { data, error: rpcError } = await supabase.rpc('love_wall_guest_published' as any);
        if (rpcError) throw rpcError;
        const rows = (Array.isArray(data) ? data : []) as GuestPost[];
        if (!alive) return;
        setPosts(rows);

        const ids = rows.map(post => post.id);
        if (!ids.length) {
          setMedia({});
          return;
        }
        const { data: mediaRows, error: mediaError } = await supabase.rpc('love_wall_media_for_posts' as any, { p_post_ids: ids });
        if (mediaError || !mediaRows?.length) {
          setMedia({});
          return;
        }
        const listed = (mediaRows as Array<GuestMedia & { path: string | null }>)
          .filter((item): item is typeof item & { path: string } => typeof item.path === 'string' && item.path.length > 0);
        if (!listed.length) {
          setMedia({});
          return;
        }
        let signed: Record<string, string> = {};
        try {
          signed = await getSignedUrls('media', listed.map(item => item.path));
        } catch {
          // 附件签名失败时仍展示公开文字，不影响浏览。
        }
        if (!alive) return;
        const grouped: Record<string, Array<GuestMedia & { url?: string }>> = {};
        listed.forEach(item => {
          (grouped[item.post_id] = grouped[item.post_id] || []).push({ ...item, url: signed[item.path] });
        });
        setMedia(grouped);
      } catch {
        if (alive) setError('公开内容暂时无法加载，请稍后刷新重试。');
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => { alive = false; };
  }, []);

  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '10px 0 110px', color: '#1f2a3a' }}>
      {/* 效果批次2：与登录版表白墙共用顶部粒子星尘 */}
      <div style={{ position: 'relative' }}>
        <Particles />
        <header className="guest-cruip-section-head" style={{ position: 'relative', zIndex: 1 }}>
          <span className="guest-eyebrow">PUBLIC · LITTLE FEELINGS</span>
          <h1>表白墙</h1>
          <p>
            这里展示已经审核公开的心意。游客可以浏览，互动需要正式账号。
          </p>
        </header>
      </div>

      <div className="guest-cruip-notice-strip">
        <span>只展示审核通过的公开投稿</span>
        <button type="button" className="guest-button guest-button-primary" onClick={onLoginRequired}>登录后参与</button>
      </div>

      {showSkeleton && <FeedSkeleton count={2} />}
      {!loading && error && (
        <div role="status" style={{ padding: 22, borderRadius: 16, background: '#fff', border: '1px solid #e9ebf0', color: '#697386', textAlign: 'center' }}>
          <p style={{ margin: '0 0 12px' }}>{error}</p>
          <button type="button" onClick={() => window.location.reload()} style={{
            padding: '8px 14px', borderRadius: 999, border: '1px solid #dfe3ea', background: '#fff', color: '#333946',
          }}>刷新页面</button>
        </div>
      )}
      {!loading && !error && posts.length === 0 && (
        <div style={{ padding: 28, textAlign: 'center', border: '1px dashed #dfe3ea', borderRadius: 18, color: '#87909d', background: '#fff' }}>
          暂时还没有公开的表白内容。
        </div>
      )}

      <div style={{ display: 'grid', gap: 12 }}>
        {posts.map((post, postIndex) => {
          const categoryColor = loveCategoryColor(post.category);
          const colors = { background: categoryColor.bg, color: categoryColor.fg };
          const attachments = media[post.id] || [];
          return (
            /* fx4 批次4（361）：卡片遮罩显影入场——渐变遮罩扫过显影、入视口触发一次；
               卡片内容与导航零改动，扫完撤罩恢复阴影 */
            <MaskReveal key={post.id} index={postIndex}>
            <article style={{
              padding: 17, borderRadius: 18, border: '1px solid #e9ebf0',
              background: '#fff', boxShadow: '0 8px 28px #202a3d0a',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 11, fontWeight: 700, background: colors.background, color: colors.color, borderRadius: 999, padding: '4px 10px' }}>{post.category}</span>
                <span style={{ fontSize: 11, color: '#8a93a1' }}>{timeAgo(post.created_at)}</span>
              </div>
              {post.recipient_name && <div style={{ marginTop: 10, fontSize: 12.5, color: '#333946' }}>TO · <b>{post.recipient_name}</b></div>}
              <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, margin: '10px 0 12px', overflowWrap: 'anywhere', fontSize: 14.5 }}>{post.content}</p>
              {attachments.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: attachments.filter(item => item.kind === 'image').length === 1 ? '1fr' : 'repeat(3,minmax(0,1fr))', gap: 6, margin: '4px 0 10px' }}>
                  {attachments.map(item => item.url ? item.kind === 'image' ? (
                    <a key={item.id} href={item.url} target="_blank" rel="noreferrer">
                      <img src={item.url} alt="表白墙附件" loading="lazy" style={{ display: 'block', width: '100%', maxHeight: 340, objectFit: 'cover', borderRadius: 12 }} />
                    </a>
                  ) : (
                    <video key={item.id} src={item.url} controls playsInline preload="metadata" style={{ gridColumn: '1 / -1', width: '100%', maxHeight: 340, borderRadius: 12, background: '#000' }} />
                  ) : null)}
                </div>
              )}
              <div style={{ fontSize: 11, color: '#606673' }}>{post.is_anonymous ? '匿名同学' : '班级同学'} · 已公开展示</div>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginTop: 12, paddingTop: 10, borderTop: '1px solid #f0f2f6' }}>
                <button type="button" onClick={onLoginRequired} style={{ border: 0, background: 'transparent', color: '#5a6472', fontSize: 12.5, padding: 0 }}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ width: 13, height: 13, verticalAlign: -2, marginRight: 3 }}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21.2l7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>点赞</button>
                <button type="button" onClick={onLoginRequired} style={{ border: 0, background: 'transparent', color: '#5a6472', fontSize: 12.5, padding: 0 }}>评论（{Number(post.comment_count) || 0}）</button>
              </div>
            </article>
            </MaskReveal>
          );
        })}
      </div>

      <button type="button" className="guest-cruip-fab" onClick={onLoginRequired}>写表白</button>
    </main>
  );
}
