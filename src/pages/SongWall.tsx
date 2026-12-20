import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import { useSignedUrl } from '../lib/media';
import type { SongWallPost as Song, PublicSongWallPost } from '../types/song';
import { hasPendingReport, moderationBlockMessage } from '../lib/moderation';
import { alertDialog, confirmDialog, promptDialog } from '../lib/dialog';
import { FeedSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import { toast } from 'sonner';
import Waves from '../components/fx/Waves';
import AppealButton from '../components/AppealButton';

function SongCard({ song, mine, onDelete, onReport, deleting }: { song: Song | PublicSongWallPost; mine: boolean; onDelete?: (song: Song) => void; onReport?: (song: Song | PublicSongWallPost) => void; deleting?: boolean }) {
  const url = useSignedUrl('song-audio', song.audio_path);
  const status = 'status' in song ? song.status : 'published';
  return <article style={{ border: '1px solid #e9ebf0', background: '#fff', borderRadius: 14, padding: 13 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'start' }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, overflowWrap: 'anywhere' }}>{song.title}</div>
        <div style={{ color: '#606673', fontSize: 11, marginTop: 4 }}>{mine ? '我的投稿' : '匿名同学'} · {new Date(song.created_at).toLocaleDateString()}</div>
      </div>
      {mine && <span style={{ flexShrink: 0, fontSize: 10, borderRadius: 999, padding: '4px 7px', background: status === 'published' ? '#e6f4ea' : '#f1f3f6', color: status === 'published' ? '#1a7a4a' : '#606673' }}>{status === 'published' ? '已发布' : status === 'rejected' ? '未通过' : '已被隐藏'}</span>}
    </div>
    {song.description && <p style={{ color: '#333946', fontSize: 12, lineHeight: 1.7, margin: '9px 0' }}>{song.description}</p>}
    {url ? <audio controls preload="none" src={url} style={{ width: '100%', height: 36, marginTop: 8 }} /> : <div className="fx-skel-wrap" role="status" aria-label="音频链接加载中" style={{ marginTop: 8 }}><div className="fx-skel" style={{ width: '100%', height: 36 }} /></div>}
    {mine && 'author_id' in song && <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 9 }}>{(status === 'hidden' || status === 'rejected') && <AppealButton targetType="song" targetId={song.id} />}<button disabled={deleting} onClick={() => onDelete?.(song)} style={{ border: '1px solid #f0caca', borderRadius: 999, padding: '6px 11px', background: '#fff8f8', color: '#a33b3b', fontSize: 11, cursor: deleting ? 'wait' : 'pointer' }}>{deleting ? '删除中…' : '删除我的投稿'}</button></div>}
    {!mine && onReport && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 9 }}><button type="button" onClick={() => onReport(song)} style={{ border: '1px solid #e9ebf0', borderRadius: 999, padding: '6px 11px', background: '#fff', color: '#606673', fontSize: 11, cursor: 'pointer' }}>举报</button></div>}
  </article>;
}

export default function SongWall() {
  const { session } = useAuth();
  const [songs, setSongs] = useState<PublicSongWallPost[]>([]);
  const [loading, setLoading] = useState(true);
  const showSkeleton = useDelayedLoading(loading);
  const [mySongs, setMySongs] = useState<Song[]>([]);
  const [mine, setMine] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function load() {
    const { data, error } = await supabase.rpc('song_wall_published');
    if (error) { setNotice('歌声墙暂时无法加载，请稍后重试。'); setLoading(false); return; }
    setSongs((data || []) as PublicSongWallPost[]);
    if (session) {
      const { data: mineData, error: mineError } = await supabase.from('song_posts')
        .select('id,author_id,title,description,audio_path,status,duration_seconds,created_at')
        .eq('author_id', session.user.id).order('created_at', { ascending: false }).limit(100);
      if (mineError) setNotice('我的投稿暂时无法加载，请稍后重试。');
      else {
        const list = (mineData || []) as Song[];
        setMySongs(list); // P1-1 先发后审：新发布直接 published，不再拉排队估计
      }
    } else { setMySongs([]); }
    setLoading(false);
  }
  useEffect(() => { void load(); }, [session?.user.id]);

  async function publish() {
    if (!session) return;
    const cleanTitle = title.trim();
    if (cleanTitle.length < 1 || cleanTitle.length > 80) { setNotice('歌名请填写 1–80 个字。'); return; }
    if (!file) { setNotice('请先选择一段音频文件。'); return; }
    if (file.size > 20 * 1024 * 1024) { setNotice('音频不能超过 20 MB。'); return; }
    if (!(file.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|wav|webm|flac)$/i.test(file.name))) { setNotice('请选择 MP3、M4A、AAC、OGG、WAV、WebM 或 FLAC 音频。'); return; }
    const blockMsg = await moderationBlockMessage(`${cleanTitle} ${description.trim()}`, 'song');
    if (blockMsg) { setNotice(blockMsg); return; }
    setBusy(true); setNotice('');
    let uploadedPath = '';
    try {
      const ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'mp3';
      const { data: pathData, error: pathError } = await supabase.rpc('create_song_audio_upload', { p_ext: ext });
      if (pathError || typeof pathData !== 'string') throw new Error('无法创建音频上传凭证，请稍后重试。');
      uploadedPath = pathData;
      const { error: uploadError } = await supabase.storage.from('song-audio').upload(uploadedPath, file, { contentType: file.type || 'audio/mpeg', upsert: false });
      if (uploadError) throw uploadError;
      const { error } = await supabase.from('song_posts').insert({
        author_id: session.user.id, title: cleanTitle, description: description.trim().slice(0, 300) || null,
        audio_path: uploadedPath, status: 'published'
      });
      if (error) throw error;
      setTitle(''); setDescription(''); setFile(null);
      const picker = document.getElementById('song-audio-picker') as HTMLInputElement | null;
      if (picker) picker.value = '';
      setNotice('已匿名发布，作品现在就会出现在歌声墙。管理员可对违规投稿进行隐藏或处理。');
      await load();
    } catch (error) {
      if (uploadedPath) {
        try { await supabase.storage.from('song-audio').remove([uploadedPath]); } catch { /* best-effort cleanup */ }
      }
      setNotice('提交失败：' + (error instanceof Error ? error.message : '请稍后重试；如果持续失败，请联系管理员。'));
    } finally { setBusy(false); }
  }

  // P1-1：歌声墙此前没有举报入口（表白墙有）。target_type='song' 与后台
  // insights 映射（reports r join song_posts on r.target_type='song'）一致。
  async function reportSong(song: Song | PublicSongWallPost) {
    if (!session) return;
    const reason = await promptDialog('举报这段歌声，请输入原因：');
    if (!reason || !reason.trim()) return;
    if (await hasPendingReport(session.user.id, 'song', song.id)) {
      alertDialog('你已提交过针对该内容的待处理举报，请等待管理员审核。');
      return;
    }
    const { error } = await supabase.from('reports').insert({
      reporter_id: session.user.id, target_type: 'song', target_id: song.id, reason: reason.trim().slice(0, 200),
    });
    if (error) alertDialog('举报失败：' + error.message);
    else toast.success('已举报，管理员会处理');
  }

  async function deleteSong(song: Song) {
    if (!session || song.author_id !== session.user.id) return;
    if (!(await confirmDialog(`确定删除《${song.title}》吗？删除后这条投稿和对应音频将无法恢复。`, { danger: true, confirmText: '确认删除' }))) return;
    setDeletingId(song.id);
    setNotice('');
    try {
      // 先删行再删文件：行删失败时音频原样保留，不留无音频的残留投稿；
      // 行已删而文件清理失败时只提示，残留文件无害（审计 FIX-3-9）。
      const { data: deleted, error } = await supabase.from('song_posts')
        .delete().eq('id', song.id).eq('author_id', session.user.id)
        .select('id').maybeSingle();
      if (error) throw error;
      if (!deleted) throw new Error('投稿记录未删除，可能已不存在或当前账号没有权限。');

      const { error: storageError } = await supabase.storage.from('song-audio').remove([song.audio_path]);
      await load();
      setNotice(storageError ? '投稿已删除，但音频文件清理失败（可忽略）。' : '投稿已删除，音频文件也已清理。');
    } catch (error) {
      await load();
      setNotice(error instanceof Error ? '删除失败：' + error.message : '删除失败，请稍后重试。');
    } finally {
      setDeletingId(null);
    }
  }

  const visible = mine ? mySongs : songs;
  return <main className="kb2 kb2-songs" style={{ maxWidth: 720, margin: '0 auto', padding: '12px 0 30px', color: '#202124' }}>
    {/* 效果第二轮批次4 P2：波浪线场垫页眉带（canvas 在文字之下，不挡表单） */}
    <header className="fx2-waves-host" style={{ padding: '10px 2px 16px' }}>
      <Waves />
      <div className="fx2-waves-content">
        <div style={{ fontSize: 10, letterSpacing: 2, color: '#737b89' }}>PINGCHANG · VOICE STAGE</div>
        <h1 style={{ fontSize: 21, margin: '7px 0 5px' }}>歌声墙</h1>
        <p style={{ color: '#606673', fontSize: 12, lineHeight: 1.7, margin: 0 }}>把自己的歌声留在校园里。投稿默认匿名公开；请只上传自己录制或拥有发布授权的音频。</p>
      </div>
    </header>
    <section style={{ border: '1px solid #e9ebf0', background: '#fff', borderRadius: 16, padding: 14, marginBottom: 18 }}>
      <h2 style={{ fontSize: 15, margin: '0 0 10px' }}>发布一段歌声</h2>
      <label style={label}>歌名</label>
      <input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="给你的作品起个名字" style={field} />
      <label style={label}>作品介绍（选填）</label>
      <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={300} rows={2} placeholder="写几句关于这首歌的话" style={{ ...field, resize: 'vertical' }} />
      <label style={label}>音频文件（最大 20 MB）</label>
      <input id="song-audio-picker" type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav,.webm,.flac" onChange={e => setFile(e.target.files?.[0] || null)} style={{ width: '100%', color: '#333946', fontSize: 12, margin: '4px 0 12px' }} />
      {file && <p style={{ fontSize: 11, color: '#606673', margin: '0 0 10px' }}>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
      <button onClick={() => void publish()} disabled={busy} style={primary}>{busy ? '上传中…' : '匿名发布'}</button>
      {notice && <p role="status" style={{ color: '#333946', fontSize: 11, lineHeight: 1.6, marginBottom: 0 }}>{notice}</p>}
    </section>
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
      <h2 style={{ fontSize: 15, margin: 0 }}>{mine ? '我的投稿' : '大家的歌声'}</h2>
      <button onClick={() => setMine(v => !v)} style={ghost}>{mine ? '返回歌声墙' : '我的投稿'}</button>
    </div>
    <div style={{ display: 'grid', gap: 10 }}>
      {showSkeleton && <FeedSkeleton count={2} />}
      {visible.map(song => {
        return <SongCard key={song.id} song={song} mine={mine} onDelete={deleteSong} onReport={reportSong} deleting={deletingId === song.id} />;
      })}
      {!loading && !visible.length && <div style={{ textAlign: 'center', padding: 24, border: '1px dashed #dfe3ea', borderRadius: 14, color: '#606673', fontSize: 12 }}>{mine ? '你还没有投稿。' : '还没有公开作品，来发布第一段歌声吧。'}</div>}
    </div>
  </main>;
}

const label: React.CSSProperties = { display: 'block', color: '#606673', fontSize: 11, margin: '10px 0 5px' };
const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', border: '1px solid #dfe3ea', background: '#fff', color: '#202124', padding: '9px 10px', borderRadius: 14, font: 'inherit', fontSize: 16, minHeight: 46 };
const primary: React.CSSProperties = { border: 0, borderRadius: 14, padding: '12px 20px', minHeight: 46, background: 'linear-gradient(135deg,#f2a65a,#e07f2e)', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer', boxShadow: '0 6px 16px rgba(224,127,46,.3)' };
const ghost: React.CSSProperties = { border: 0, borderRadius: 999, padding: '9px 14px', minHeight: 38, background: 'rgba(120,120,128,.12)', color: '#1c1c1e', cursor: 'pointer', fontSize: 12, fontWeight: 600 };
