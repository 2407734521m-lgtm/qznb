import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSignedUrl } from '../lib/media';
import type { AdminSongPost as Song } from '../types/song';
import AdminStatCard from './admin-pro/AdminStatCard';

const SONG_STATUS_PILL: Record<string, string> = {
  published: 'is-healthy',
  pending: 'is-warning',
  hidden: 'is-waiting',
  rejected: 'is-error',
};

const SONG_STATUS_LABEL: Record<string, string> = {
  published: '已发布',
  pending: '待审核',
  hidden: '已隐藏',
  rejected: '未通过',
};

// Pro 重做：歌声墙是音频审阅队列，版式沿用已有的 Reloops 音频审阅思路
// （Reloops-App/Reloops，AGPL-3.0，只借「左侧播放区 + 右侧元数据与审核
// 操作」的版式，不搬其代码与 Supabase 结构），再按 Refine 工单详情
// （约 36.1k stars，MIT）的面板 + 状态药丸 + 逐条处理区排：顶部汇总卡
// 点卡切换队列，每条投稿一块面板、试听在左、元数据与操作在右。桌面
// 两栏，390px 单列，操作按钮放底部。投稿默认匿名立即公开、试听与
// 状态流转口径一字不动。
function ReviewSong({ song, onStatus, busy }: { song: Song; onStatus: (id: string, status: string) => void; busy: string | null }) {
  const url = useSignedUrl('song-audio', song.audio_path);
  return <article className="admin-pro-panel admin-pro-song-card">
    <div className="admin-pro-song-media">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, alignItems: 'baseline' }}>
        <b style={{ overflowWrap: 'anywhere' }}>{song.title || '（无标题）'}</b>
        <span className={['admin-pro-status-pill', SONG_STATUS_PILL[song.status] ?? 'is-waiting'].join(' ')}>{SONG_STATUS_LABEL[song.status] || song.status}</span>
      </div>
      <div className="admin-pro-song-wave">
        {url
          ? <audio controls preload="none" src={url} />
          : <p className="admin-pro-panel-note" style={{ margin: 0 }}>音频加载中或暂无音频文件。</p>}
      </div>
      <p className="admin-pro-panel-note" style={{ margin: 0 }}>投稿于 {new Date(song.created_at).toLocaleString()}</p>
    </div>
    <div className="admin-pro-song-meta">
      {song.description && <p className="admin-pro-cell-text" style={{ margin: 0 }}>{song.description}</p>}
      <p className="admin-pro-panel-note" style={{ margin: 0, overflowWrap: 'anywhere' }}>投稿账号：{song.author_id}</p>
      <div className="admin-pro-song-actions">
        {song.status !== 'published' && <button className="mini" disabled={busy === song.id} onClick={() => onStatus(song.id, 'published')}>审核通过</button>}
        {song.status !== 'hidden' && <button className="mini ghost" disabled={busy === song.id} onClick={() => onStatus(song.id, 'hidden')}>隐藏</button>}
        {song.status !== 'rejected' && <button className="mini danger" disabled={busy === song.id} onClick={() => onStatus(song.id, 'rejected')}>拒绝</button>}
        {song.status !== 'pending' && <button className="mini ghost" disabled={busy === song.id} onClick={() => onStatus(song.id, 'pending')}>退回待审核</button>}
      </div>
    </div>
  </article>;
}
export default function AdminSongWall({ setMsg }: { setMsg: (s: string) => void }) {
  const [rows, setRows] = useState<Song[]>([]);
  const [filter, setFilter] = useState('published');
  const [busy, setBusy] = useState<string | null>(null);
  // wo55-206：按标题/描述/投稿账号搜已加载的最近 200 条
  const [query, setQuery] = useState('');
  async function load() {
    const { data, error } = await supabase.from('song_posts').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) { setMsg('歌声墙管理不可用：请检查管理员数据库权限。'); return; }
    setRows(data ?? []);
  }
  useEffect(() => { void load(); }, []);
  async function setStatus(id: string, status: string) {
    setBusy(id); setMsg('');
    const { error } = await supabase.from('song_posts').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
    setBusy(null);
    if (error) { setMsg('更新失败，请检查管理员权限与数据库迁移。'); return; }
    setMsg('歌声投稿状态已更新。');
    await load();
  }
  const counts = {
    pending: rows.filter(r => r.status === 'pending').length,
    published: rows.filter(r => r.status === 'published').length,
    hidden: rows.filter(r => r.status === 'hidden').length,
    rejected: rows.filter(r => r.status === 'rejected').length,
  };
  // wo55-206：先按状态筛，再在已加载的最近 200 条里按标题/描述/投稿账号搜
  const shown = (() => {
    const byStatus = filter === 'all' ? rows : rows.filter(r => r.status === filter);
    const q = query.trim().toLocaleLowerCase();
    if (!q) return byStatus;
    return byStatus.filter(r => [r.title, r.description, r.author_id].filter(Boolean).join(' ').toLocaleLowerCase().includes(q));
  })();
  return <section>
    <div className="admin-pro-stat-grid">
      <AdminStatCard label="待审核" value={counts.pending} unit="条" hint="点卡切换到待审核" deltaInvert onClick={() => setFilter('pending')} />
      <AdminStatCard label="已发布" value={counts.published} unit="条" hint="点卡切换到已发布" onClick={() => setFilter('published')} />
      <AdminStatCard label="已隐藏" value={counts.hidden} unit="条" hint="点卡切换到已隐藏" onClick={() => setFilter('hidden')} />
      <AdminStatCard label="未通过" value={counts.rejected} unit="条" hint="点卡切换到未通过" onClick={() => setFilter('rejected')} />
    </div>
    <section className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div><h3 className="admin-pro-panel-title">歌声墙审核</h3><p className="admin-pro-panel-sub">投稿默认匿名并立即公开；管理员可在这里试听、隐藏或拒绝不合规作品。</p></div>
        <span className="admin-pro-panel-count">共 {rows.length} 条</span>
      </div>
      {/* wo55-206：搜索框在筛选 chips 上方，只搜已加载的最近 200 条 */}
      <label className="admin-pro-table-search" style={{ width: '100%', marginBottom: 10 }} data-wo="wo55-206">
        <span aria-hidden="true">搜</span>
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="搜索标题、描述或投稿账号 ID"
          aria-label="搜索歌声投稿"
        />
      </label>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{[['pending', '待审核'], ['published', '已发布'], ['hidden', '已隐藏'], ['rejected', '未通过'], ['all', '全部']].map(([v, l]) => <button key={v} type="button" className={['admin-pro-chip', filter === v ? 'is-active' : ''].join(' ')} aria-pressed={filter === v} onClick={() => setFilter(v)}>{l} {v === 'all' ? rows.length : rows.filter(p => p.status === v).length}</button>)}</div>
      {/* wo55-206：说明已加载范围，写法照表白墙「最多读取最近 500 条」 */}
      <p className="admin-pro-panel-note" data-wo="wo55-206">
        当前显示 {shown.length} 条 · 已加载最近 200 条
      </p>
    </section>
    <div style={{ display: 'grid', gap: 10 }}>{shown.map(song => <ReviewSong key={song.id} song={song} busy={busy} onStatus={(id, status) => void setStatus(id, status)} />)}</div>
    {!shown.length && <section className="admin-pro-panel"><p className="admin-pro-empty">这个分类暂时没有投稿。</p></section>}
  </section>;
}
