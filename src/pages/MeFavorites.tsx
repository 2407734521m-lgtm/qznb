import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MotionConfig, motion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { fetchMembersByIds } from '../lib/memberDirectory';
import { useAuth } from '../auth';
import BackButton from '../components/BackButton';
import { unfavoriteWithUndo } from '../lib/favorites';
import { GlassSwipeListRow } from '../components/glass/GlassSwipeList';
import { RowSkeleton, useDelayedLoading } from '../components/fx/Skeleton';

/** 把条目插回原位（撤销用），下标夹在合法范围内。 */
function insertAt<T>(list: T[], item: T, index: number): T[] {
  const next = [...list];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}

/** 我的收藏：收藏的同学档案 + 动态 / 日常帖子 */
export default function MeFavorites() {
  const nav = useNavigate();
  const me = useAuth().session!.user.id;
  const [tab, setTab] = useState<'member' | 'post'>('member');
  const [postSection, setPostSection] = useState<'feed' | 'daily'>('feed');
  const [items, setItems] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  // 首屏骨架只显示一次：切分类会重复拉取，那时列表留在原地不闪骨架。
  const [initialLoading, setInitialLoading] = useState(true);
  const showSkeleton = useDelayedLoading(initialLoading);
  // 每行内层 .card 的节点：粒子动画要抓真正的视觉卡片。
  // 外层 motion.div 包着 GlassSwipeListRow（overflow: clip、玻璃
  // backdrop-filter），整行快照会被它吞掉，故不抓外层。
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  // 撤销/提交发生在 toast 的 5 秒窗口里，那时用户可能已切了分类；
  // 用 ref 记当前分类，只在还在同一分类下才动当前列表。
  const tabRef = useRef(tab);
  const postSectionRef = useRef(postSection);
  useEffect(() => {
    tabRef.current = tab;
    postSectionRef.current = postSection;
  }, [tab, postSection]);

  async function load(t: 'member' | 'post') {
    const { data } = await supabase.from('favorites')
      .select('target_id, created_at').eq('profile_id', me).eq('target_type', t)
      .order('created_at', { ascending: false });
    const rows = data ?? [];
    if (!rows.length) { setItems([]); setInitialLoading(false); return; }
    if (t === 'member') {
      // R1：普通成员直读他人 profiles 行会被 RLS 静默过滤，收藏的同学会整条消失，改走 member_directory RPC。
      const found = await fetchMembersByIds(rows.map(r => r.target_id));
      const m: Record<string, any> = {};
      Object.values(found).forEach((p) => { m[p.id] = p; });
      setItems(rows.map(r => ({ ...r, info: m[r.target_id] })).filter(r => r.info));
    } else {
      const { data: ps } = await supabase.from('posts').select('id, content, author_id, created_at, section').in('id', rows.map(r => Number(r.target_id))).eq('section', postSection).is('deleted_at', null);
      const m: Record<string, any> = {};
      (ps ?? []).forEach((p: any) => { m[String(p.id)] = p; });
      setItems(rows.map(r => ({ ...r, info: m[r.target_id] ?? null })));
    }
    setInitialLoading(false);
  }
  useEffect(() => { load(tab); }, [tab, postSection]);

  /** 按钮取消收藏：与左滑同一套粒子 + 5 秒撤销链路（此前是立即真删、无撤销）。 */
  function unFav(targetId: string) {
    const index = items.findIndex(r => r.target_id === targetId);
    if (index < 0) return;
    swipeUnfav(items[index], index);
  }

  /**
   * 左滑取消收藏（延迟提交）：先播粒子，库在动画开始时调 onCommit 把条目
   * 从界面拿掉并弹出 5 秒撤销 toast；5 秒内点“撤销”就放回原位，
   * 不点才真正删 favorites 行。数据删除时机与原来完全一致。
   */
  function swipeUnfav(r: any, index: number) {
    const capturedTab = tab;
    const capturedSection = postSection;
    // 撤销/提交发生在 toast 的 5 秒窗口里，那时用户可能已切了分类；
    // 只在还在同一分类下才动当前列表。
    const sameView = () =>
      tabRef.current === capturedTab
      && (capturedTab === 'member' || postSectionRef.current === capturedSection);
    unfavoriteWithUndo({
      element: cardRefs.current.get(r.target_id),
      profileId: me,
      targetType: capturedTab,
      targetId: r.target_id,
      onRemoveFromView: () => setItems(prev => prev.filter(item => item.target_id !== r.target_id)),
      onRestoreView: () => {
        // 已切到别的分类就不原地恢复：那行还在库里，切回来时 load 会重新拉出。
        if (sameView()) setItems(prev => insertAt(prev, r, index));
      },
      onCommitted: () => {
        // 5 秒内用户可能切走又切回来、load 已把条目重新拉回列表，提交后要再拿掉它。
        if (sameView()) setItems(prev => prev.filter(item => item.target_id !== r.target_id));
      },
      onCommitFailed: (message) => {
        // 提交失败：还在同一分类就把条目放回原位，别让用户以为取消了其实还在。
        if (sameView()) setItems(prev => insertAt(prev, r, index));
        setMsg('取消失败：' + message);
      },
    });
  }

  return (
    <div className="page" style={{ paddingBottom: 16 }}>
      <BackButton fallback="/me" />
      <h2 style={{ margin: '4px 0 12px', fontSize: 20 }}>我的收藏</h2>
      <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        {([['member', '同学档案'], ['post', '帖子收藏']] as const).map(([k, l]) => (
          <button key={k} className={'mini' + (tab === k ? '' : ' ghost')} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'post' && <div className="row" style={{ gap: 8, marginBottom: 12 }}>
        <button className={'mini' + (postSection === 'feed' ? '' : ' ghost')} onClick={() => setPostSection('feed')}>动态</button>
        <button className={'mini' + (postSection === 'daily' ? '' : ' ghost')} onClick={() => setPostSection('daily')}>日常</button>
      </div>}
      {msg && <p className="priv-note">{msg}</p>}
      {showSkeleton && <RowSkeleton count={3} />}
      {!initialLoading && items.length === 0 && <div className="card" style={{ textAlign: 'center', color: 'var(--mut)', padding: '36px 14px' }}>还没有收藏</div>}
      <MotionConfig reducedMotion="user">
        {items.map((r, index) => (
          <motion.div key={r.target_id} layout initial={false} transition={{ duration: 0.25, ease: 'easeOut' }}>
            {/* LiquidGlass 第二批：左滑由“滑过即取消”改成“左滑露操作、点取消收藏才执行”，
                提交仍走 swipeUnfav 的 5 秒撤销窗口。 */}
            <GlassSwipeListRow
              mode="wrap" showToggle={false}
              actions={[{ id: 'unfav', label: '取消收藏' }]}
              onAction={action => { if (action.id === 'unfav') swipeUnfav(r, index); }}
            >
              <div className="card"
                ref={node => { if (node) cardRefs.current.set(r.target_id, node); else cardRefs.current.delete(r.target_id); }}>
                {tab === 'member' ? (
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 14, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }}
                      onClick={() => nav(`/members/${r.target_id}`)}>
                      {r.info.display_name || r.info.username}
                    </span>
                    <button className="mini ghost" onClick={() => unFav(r.target_id)}>取消收藏</button>
                  </div>
                ) : (
                  <>
                    {r.info ? <>
                      <div style={{ fontSize: 11.5, color: 'var(--mut)', marginBottom: 4 }}>{r.info.section === 'daily' ? '日常' : '动态'}</div>
                      <div style={{ fontSize: 13.5, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>{(r.info.content || '').slice(0, 120)}</div>
                      <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
                        <span style={{ fontSize: 11.5, color: 'var(--mut)' }}>{(r.info.created_at || '').slice(0, 16).replace('T', ' ')}</span>
                        <div className="row" style={{ gap: 6 }}>
                          <button className="mini ghost" onClick={() => nav(r.info.section === 'daily' ? '/daily' : '/feed', { state: { searchQuery: String(r.info.content || '').slice(0, 32) } })}>查看原帖</button>
                          <button className="mini ghost" onClick={() => unFav(r.target_id)}>取消收藏</button>
                        </div>
                      </div>
                    </> : <>
                      <p style={{ fontSize: 13, color: 'var(--mut)', margin: '0 0 8px' }}>原帖已删除、设为不可见或当前无权查看。</p>
                      <button className="mini ghost" onClick={() => unFav(r.target_id)}>移除失效收藏</button>
                    </>}
                  </>
                )}
              </div>
            </GlassSwipeListRow>
          </motion.div>
        ))}
      </MotionConfig>
    </div>
  );
}
