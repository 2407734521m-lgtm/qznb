import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useSignedUrl } from '../lib/media';
import type { AdminSongPost as Song } from '../types/song';

// 审阅布局（Reloops-App/Reloops 的音频审阅页布局思路，AGPL-3.0，只借
// 「左侧播放区 + 右侧元数据与审核操作」的版式，不搬其代码与 Supabase
// 结构）：桌面两栏，390px 单列，操作按钮放底部、移动端吸底。
function ReviewSong({ song, onStatus, busy }: { song: Song; onStatus: (id: string, status: string) => void; busy: string | null }) {
  const url = useSignedUrl('song-audio', song.audio_path);
  return <article className="rv-card rv-song-card">
    <div className="rv-song-media">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, alignItems: 'baseline' }}>
        <b style={{ overflowWrap: 'anywhere' }}>{song.title || '（无标题）'}</b>
        <span className={'rv-badge ' + (song.status === 'published' ? 'is-ok' : song.status === 'pending' ? 'is-warn' : song.status === 'rejected' ? 'is-bad' : 'is-muted')}>{song.status}</span>
      </div>
      <div className="rv-song-wave">
        {url
          ? <audio controls preload="none" src={url} />
          : <p className="rv-muted" style={{ margin: 0 }}>音频加载中或暂无音频文件。</p>}
      </div>
      <p className="rv-muted" style={{ margin: 0 }}>投稿于 {new Date(song.created_at).toLocaleString()}</p>
    </div>
    <div className="rv-song-meta">
      {song.description && <p style={{ fontSize: 13, lineHeight: 1.7, margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{song.description}</p>}
      <p className="rv-muted" style={{ margin: 0, overflowWrap: 'anywhere' }}>投稿账号：{song.author_id}</p>
      <div className="rv-song-actions">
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
  const shown = filter === 'all' ? rows : rows.filter(r => r.status === filter);
  return <section>
    <div className="rv-card">
      <h2 style={{ fontSize: 15, margin: '0 0 6px' }}>歌声墙审核</h2>
      <p className="rv-muted" style={{ margin: '0 0 10px' }}>投稿默认匿名并立即公开；管理员可在这里试听、隐藏或拒绝不合规作品。</p>
      <div className="rv-filter-row">{[['pending', '待审核'], ['published', '已发布'], ['hidden', '已隐藏'], ['rejected', '未通过'], ['all', '全部']].map(([v, l]) => <button key={v} className={'mini' + (filter === v ? '' : ' ghost')} aria-pressed={filter === v} onClick={() => setFilter(v)}>{l} {v === 'all' ? rows.length : rows.filter(p => p.status === v).length}</button>)}</div>
    </div>
    <div style={{ display: 'grid', gap: 10 }}>{shown.map(song => <ReviewSong key={song.id} song={song} busy={busy} onStatus={(id, status) => void setStatus(id, status)} />)}</div>
    {!shown.length && <p className="rv-muted" style={{ textAlign: 'center', padding: 22 }}>这个分类暂时没有投稿。</p>}
  </section>;
}
