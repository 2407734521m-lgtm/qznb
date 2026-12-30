import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MotionConfig, motion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import BackButton from '../components/BackButton';
import { showUndoToast } from '../components/SwipeToDelete';
import { disintegrateElement } from '../lib/disintegrate';
import { GlassSwipeListRow } from '../components/glass/GlassSwipeList';
import { confirmDialog } from '../lib/dialog';
import { useThumbSignedUrls } from '../lib/media';
import { listMyTrashItems, restoreTrashItem, trashDaysLeft, trashDeleteContent, TRASH_KIND_LABEL, type MyTrashItem } from '../lib/trash';
import { FeedSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import PostMedia from '../components/PostMedia';

/** 把条目插回原位（撤销用），下标夹在合法范围内。 */
function insertAt<T>(list: T[], item: T, index: number): T[] {
  const next = [...list];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}

/** 我的动态 */
export default function MePosts() {
  const nav = useNavigate();
  const me = useAuth().session!.user.id;
  const [posts, setPosts] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);
  // 工单 #55 第 16 批（553）：成员端回收站——本人 30 天内删掉的内容，可自己找回。
  const [trashItems, setTrashItems] = useState<MyTrashItem[]>([]);
  const [trashLoading, setTrashLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const showSkeleton = useDelayedLoading(loading);
  const imageUrls = useThumbSignedUrls('media', posts.map(post => post.image_url), '480');
  // 每行内层 .card 的节点：粒子动画要抓真正的视觉卡片。
  // 外层 motion.div 包着 GlassSwipeListRow（overflow: clip、玻璃
  // backdrop-filter），整行快照会被它吞掉，故不抓外层。
  const cardRefs = useRef(new Map<number, HTMLDivElement>());

  async function load() {
    setLoading(true);
    const { data, error } = await supabase.from('posts')
      .select('id, content, image_url, created_at, section').eq('author_id', me)
      .is('deleted_at', null).order('created_at', { ascending: false }).limit(50);
    if (error) setMsg('加载失败：' + error.message);
    else setPosts(data ?? []);
    setLoading(false);
  }
  async function loadTrash() {
    setTrashLoading(true);
    try {
      setTrashItems(await listMyTrashItems());
    } catch (e) {
      setMsg('回收站加载失败：' + (e instanceof Error ? e.message : '请稍后重试。'));
    } finally {
      setTrashLoading(false);
    }
  }
  useEffect(() => { load(); void loadTrash(); }, []);

  async function restoreMine(item: MyTrashItem) {
    if (restoringId !== null) return;
    setRestoringId(item.id);
    try {
      await restoreTrashItem(item.id);
      setTrashItems(prev => prev.filter(x => x.id !== item.id));
      setMsg('已恢复。');
      await load();
    } catch (e) {
      setMsg('恢复失败：' + (e instanceof Error ? e.message : '请稍后重试。'));
    } finally {
      setRestoringId(null);
    }
  }

  /**
   * 按钮删除（延迟提交）：先播粒子，库在动画开始时调 onCommit 把条目
   * 从界面拿掉并弹出 5 秒撤销 toast；5 秒内点“撤销”就放回原位，
   * 不点才真正提交删除。与左滑同一套链路（此前是立即真删、无撤销）。
   */
  async function del(p: any, index: number) {
    if (!(await confirmDialog('删除这条动态？会进回收站，30 天内可恢复。', { danger: true, confirmText: '确认删除' }))) return;
    const commit = () => {
      setPosts(prev => prev.filter(item => item.id !== p.id));
      showUndoToast({
        message: '动态已删除',
        onUndo: () => {
          setPosts(prev => insertAt(prev, p, index));
        },
        onCommit: () => {
          void commitDeletePost(p, index);
        },
      });
    };
    void disintegrateElement(cardRefs.current.get(p.id), { onCommit: commit });
  }

  /** 左滑删除的真正提交：进回收站（不真删行、不清图片，恢复要它）。只在 5 秒撤销窗口过去后调用。 */
  async function commitDeletePost(p: any, index: number) {
    try {
      await trashDeleteContent('post', p.id);
    } catch (e) {
      // 提交失败：把条目放回原位，别让用户以为删了其实还在。
      setPosts(prev => insertAt(prev, p, index));
      setMsg('删除失败：' + (e instanceof Error ? e.message : '请稍后重试。'));
      return;
    }
    setMsg('动态已进回收站，30 天内可恢复。');
    void loadTrash();
  }

  /**
   * 左滑删除（延迟提交）：先播粒子，库在动画开始时调 onCommit 把条目
   * 从界面拿掉并弹出 5 秒撤销 toast；5 秒内点“撤销”就放回原位，
   * 不点才真正提交删除。数据删除时机与原来完全一致。
   */
  function swipeDeletePost(p: any, index: number) {
    const commit = () => {
      setPosts(prev => prev.filter(item => item.id !== p.id));
      showUndoToast({
        message: '动态已删除',
        onUndo: () => {
          setPosts(prev => insertAt(prev, p, index));
        },
        onCommit: () => {
          void commitDeletePost(p, index);
        },
      });
    };
    void disintegrateElement(cardRefs.current.get(p.id), { onCommit: commit });
  }

  return (
    <div className="page" style={{ paddingBottom: 16 }}>
      <BackButton fallback="/me" />
      <h2 style={{ margin: '4px 0 12px', fontSize: 20 }}>我的动态（{posts.length}）</h2>
      {msg && <p className="priv-note" role="status">{msg}</p>}
      {showSkeleton && <FeedSkeleton count={2} />}
      {!loading && posts.length === 0 && <div className="card" style={{ textAlign: 'center', color: 'var(--mut)', padding: '36px 14px' }}>还没有发布过动态</div>}
      <MotionConfig reducedMotion="user">
        {posts.map((p, index) => (
          <motion.div key={p.id} layout initial={false} transition={{ duration: 0.25, ease: 'easeOut' }}>
            {/* LiquidGlass 第二批：左滑由“滑过即删”改成“左滑露操作、点删除才执行”，
                提交仍走 swipeDeletePost 的 5 秒撤销窗口（先拿掉、可撤销、超时才删库）。 */}
            <GlassSwipeListRow
              mode="wrap" showToggle={false}
              actions={[{ id: 'delete', label: '删除', destructive: true }]}
              onAction={action => { if (action.id === 'delete') swipeDeletePost(p, index); }}
            >
              <div className="card"
                ref={node => { if (node) cardRefs.current.set(p.id, node); else cardRefs.current.delete(p.id); }}>
                <div style={{ fontSize: 13.5, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{p.content}</div>
                {p.image_url && (imageUrls[p.image_url]?.thumb ?? imageUrls[p.image_url]?.full) && <PostMedia url={imageUrls[p.image_url]?.thumb ?? imageUrls[p.image_url]?.full} fallbackUrl={imageUrls[p.image_url]?.thumb ? imageUrls[p.image_url]?.full : undefined} style={{ width: '100%', borderRadius: 10, marginTop: 8 }} />}
                <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--mut)' }}><span style={{ marginRight: 6, padding: '1px 6px', borderRadius: 999, background: '#eef2ff', color: '#4c5ec2' }}>{p.section === 'daily' ? '日常' : '动态'}</span>{(p.created_at || '').slice(0, 16).replace('T', ' ')}</span>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="mini ghost" onClick={() => nav(p.section === 'daily' ? '/daily' : '/feed', { state: { searchQuery: String(p.content || '').slice(0, 32) } })}>查看 / 编辑</button>
                    <button className="mini danger" onClick={() => void del(p, index)}>删除</button>
                  </div>
                </div>
              </div>
            </GlassSwipeListRow>
          </motion.div>
        ))}
      </MotionConfig>

      {/* 工单 #55 第 16 批（553）：成员端回收站——本人 30 天内删掉的内容，可自己找回。 */}
      <h2 style={{ margin: '20px 0 12px', fontSize: 20 }}>回收站（{trashItems.length}）</h2>
      {trashLoading && trashItems.length === 0 && <div className="card" style={{ textAlign: 'center', color: 'var(--mut)', padding: '24px 14px' }}>正在读取回收站…</div>}
      {!trashLoading && trashItems.length === 0 && <div className="card" style={{ textAlign: 'center', color: 'var(--mut)', padding: '24px 14px' }}>回收站是空的，删掉的内容会在这里留 30 天</div>}
      {trashItems.map(item => (
        <div key={item.id} className="card" style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 13.5, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{item.preview || '（无内容预览）'}</div>
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <span style={{ fontSize: 11.5, color: 'var(--mut)' }}>
              <span style={{ marginRight: 6, padding: '1px 6px', borderRadius: 999, background: '#eef2ff', color: '#4c5ec2' }}>{TRASH_KIND_LABEL[item.kind]}</span>
              {(item.deleted_at || '').slice(0, 16).replace('T', ' ')} 删除 · {trashDaysLeft(item.expires_at)} 天后彻底删除
            </span>
            <button className="mini ghost" disabled={restoringId === item.id} onClick={() => void restoreMine(item)}>
              {restoringId === item.id ? '恢复中…' : '恢复'}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
