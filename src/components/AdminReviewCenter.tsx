import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getSignedUrls, useSignedUrl } from '../lib/media';
import { card, h3, mut, rowBtn, alog, timeAgo } from '../pages/admin/shared';
import { confirmDialog, promptDialog } from '../lib/dialog';
import type { Database } from '../lib/database.types';

type LoveRow = Database['public']['Tables']['love_wall_posts']['Row'];
type SongRow = Database['public']['Tables']['song_posts']['Row'];
type ReportRow = Database['public']['Tables']['reports']['Row'];
type FbRow = Database['public']['Tables']['feedbacks']['Row'];
type AppealRow = Database['public']['Tables']['appeals']['Row'];
type GameRow = { id: number; profile_id: string; game_name: string; rank: string | null; game_uid: string | null; status: string; created_at: string };
type LoveMedia = { id: string; path: string; kind: string; url?: string };
type AppealTarget = {
  exists: boolean;
  target_type: string;
  target_id: string;
  title?: string | null;
  excerpt?: string | null;
  open_at?: string | null;
  author_name?: string | null;
  state?: string | null;
  deleted?: boolean;
  hidden_reason?: string | null;
  created_at?: string | null;
};
type RecentOp = {
  audit_id: number;
  action: string;
  actor_name: string;
  created_at: string;
  kind: string | null;
  target_id: string | null;
  mod_action: string | null;
  reason: string | null;
  via: string | null;
  undo_of: string | null;
  undone: boolean;
  reversible: boolean;
  irreversible_reason: string;
};

type Kind = 'love' | 'song' | 'game' | 'report' | 'feedback' | 'appeal';
type Item =
  | { kind: 'love'; key: string; at: string; pos: number; row: LoveRow }
  | { kind: 'song'; key: string; at: string; pos: number; row: SongRow }
  | { kind: 'game'; key: string; at: string; pos: number; row: GameRow }
  | { kind: 'report'; key: string; at: string; pos: number; row: ReportRow }
  | { kind: 'feedback'; key: string; at: string; pos: number; row: FbRow }
  | { kind: 'appeal'; key: string; at: string; pos: number; row: AppealRow };

const KIND_META: Record<Kind, { label: string; color: string; bg: string; tab: string; tabLabel: string }> = {
  love: { label: '表白', color: '#c2437e', bg: '#fdeef4', tab: 'loveWall', tabLabel: '表白墙' },
  song: { label: '歌声', color: '#6a4bc4', bg: '#efeafd', tab: 'songWall', tabLabel: '歌声墙' },
  game: { label: '段位', color: '#9a6d0d', bg: '#fdf3d8', tab: 'game', tabLabel: '段位' },
  report: { label: '举报', color: '#c23a3a', bg: '#fdeeee', tab: 'moderate', tabLabel: '审核' },
  feedback: { label: '反馈', color: '#1f66b3', bg: '#e8f1fd', tab: 'feedback', tabLabel: '反馈' },
  appeal: { label: '申诉', color: '#8a5a12', bg: '#fdf3e7', tab: 'contentManager', tabLabel: '内容管理' },
};
const FILTERS: ['all' | Kind, string][] = [
  ['all', '全部待办'], ['love', '表白'], ['song', '歌声'], ['game', '段位'], ['report', '举报'], ['feedback', '反馈'], ['appeal', '申诉'],
];

const APPEAL_TARGET_LABELS: Record<string, string> = {
  post: '动态', comment: '评论', love: '表白投稿', song: '歌声投稿',
  album_photo: '相册照片', timeline: '时间线', wish: '心愿', capsule: '时光胶囊', discipline: '纪律处理',
};
const MOD_ACTION_LABELS: Record<string, string> = {
  hide: '隐藏', restore: '恢复显示', delete: '删除', undelete: '撤销删除',
};
function targetStateLabel(target: AppealTarget): string {
  if (!target.exists) return '目标已不存在';
  if (target.deleted) return '已被删除';
  switch (target.state) {
    case 'hidden': return '已被隐藏';
    case 'rejected': return '未通过';
    case 'pending': return '审核中';
    case 'active': return '限制生效中';
    case 'visible': case 'published': return '正常显示';
    case 'deleted': return '已被删除';
    default: return target.state ?? '';
  }
}
function opLabel(op: RecentOp): string {
  if (op.action === 'moderate_undo') return `撤销了操作 #${op.undo_of ?? ''}`;
  if (op.action === 'post_pin_set') return '置顶/精选调整';
  const verb = MOD_ACTION_LABELS[op.mod_action ?? ''] ?? '审核操作';
  return `${verb}${APPEAL_TARGET_LABELS[op.kind ?? ''] ?? ''}`;
}

function SongItem({ song, busy, onStatus }: { song: SongRow; busy: boolean; onStatus: (s: SongRow, status: string) => void }) {
  const url = useSignedUrl('song-audio', song.audio_path);
  return (
    <>
      <div style={{ fontSize: 13.5 }}><b>{song.title || '（无标题）'}</b></div>
      {song.description && <div style={{ fontSize: 13, marginTop: 3, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{song.description}</div>}
      {url && <audio controls preload="none" src={url} style={{ width: '100%', height: 36, marginTop: 8 }} />}
      <div style={rowBtn}>
        <button className="mini" disabled={busy} onClick={() => onStatus(song, 'published')}>审核通过</button>
        <button className="mini ghost" disabled={busy} onClick={() => onStatus(song, 'rejected')}>拒绝</button>
      </div>
    </>
  );
}

// 审核中心：把表白/歌声/段位/举报/反馈/申诉六个待办队列合到一页，按提交时间从早到晚排，
// 在一处审完。各队列的操作沿用各自原栏目的写法（同表、同 RPC、同状态值），
// 原栏目保留不动，历史与已处理内容仍在原栏目查看。
export default function AdminReviewCenter({ me, isSuper, setMsg, go }: {
  me: string;
  isSuper: boolean;
  setMsg: (s: string) => void;
  go: (tab: string) => void;
}) {
  const [love, setLove] = useState<LoveRow[]>([]);
  const [songs, setSongs] = useState<SongRow[]>([]);
  const [games, setGames] = useState<GameRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [feedbacks, setFeedbacks] = useState<FbRow[]>([]);
  const [mediaByPost, setMediaByPost] = useState<Record<string, LoveMedia[]>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [loveProfiles, setLoveProfiles] = useState<Record<string, { display_name: string | null; real_name: string | null; username: string }>>({});
  const [filter, setFilter] = useState<'all' | Kind>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [replyOpen, setReplyOpen] = useState<number | null>(null);
  const [replyText, setReplyText] = useState<Record<number, string>>({});
  const [replyBusy, setReplyBusy] = useState(false);
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [appealTargets, setAppealTargets] = useState<Record<number, AppealTarget>>({});
  const [recentOps, setRecentOps] = useState<RecentOp[]>([]);
  const [undoBusyId, setUndoBusyId] = useState<number | null>(null);
  const [todoExtra, setTodoExtra] = useState<Record<string, number> | null>(null);
  // 批量操作（refine 跨来源待审列表 + 批量通过/驳回的交互思路，MIT，
  // 只借交互、不引框架）：只覆盖表白/歌声/段位/举报四类；反馈要填处理
  // 说明、申诉要填回复，不进批量，仍逐条处理。
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const batchable = (item: Item) => item.kind === 'love' || item.kind === 'song' || item.kind === 'game' || item.kind === 'report';
  function toggleSelect(key: string) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  async function loadOps() {
    const { data, error } = await supabase.rpc('admin_recent_moderation_ops', { p_limit: 20 });
    if (!error) setRecentOps(((data ?? []) as unknown) as RecentOp[]);
  }

  async function load(quiet = false) {
    if (!quiet) setLoading(true);
    const [lv, sg, gm, rp, fb, ap] = await Promise.all([
      supabase.from('love_wall_posts').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('song_posts').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('game_profiles').select('id, profile_id, game_name, rank, game_uid, status, created_at').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('reports').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('feedbacks').select('id, name, contact, content, kind, status, created_at, user_id, admin_note, handled_at').in('status', ['open', 'in_progress']).order('created_at', { ascending: true }).limit(100),
      supabase.from('appeals').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
    ]);
    const loveRows = (lv.data ?? []) as LoveRow[];
    const fbRows = (fb.data ?? []) as FbRow[];
    const appealRows = (ap.data ?? []) as AppealRow[];
    setLove(loveRows);
    setSongs((sg.data ?? []) as SongRow[]);
    setGames((gm.data ?? []) as GameRow[]);
    setReports((rp.data ?? []) as ReportRow[]);
    setFeedbacks(fbRows);
    setAppeals(appealRows);
    setNoteDrafts(Object.fromEntries(fbRows.map(f => [f.id, f.admin_note ?? ''])));

    if (appealRows.length) {
      const targets = await Promise.all(appealRows.map(async row => {
        const { data, error } = await supabase.rpc('admin_appeal_target', {
          p_target_type: row.target_type, p_target_id: row.target_id,
        });
        return [row.id, error ? { exists: false, target_type: row.target_type, target_id: row.target_id } : (data as unknown as AppealTarget)] as const;
      }));
      setAppealTargets(Object.fromEntries(targets));
    } else setAppealTargets({});
    void loadOps();

    if (loveRows.length) {
      const { data: mrows } = await supabase.rpc('love_wall_media_for_posts' as any, { p_post_ids: loveRows.map(x => x.id) });
      const mlist = ((mrows ?? []) as { id: string; post_id: string; path: string | null; kind: string }[])
        .filter((row): row is typeof row & { path: string } => typeof row.path === 'string' && row.path.length > 0);
      if (mlist.length) {
        const signed = await getSignedUrls('media', mlist.map(m => m.path)).catch(() => ({} as Record<string, string>));
        const grouped: Record<string, LoveMedia[]> = {};
        mlist.forEach(m => { (grouped[m.post_id] = grouped[m.post_id] || []).push({ id: m.id, path: m.path, kind: m.kind, url: signed[m.path] }); });
        setMediaByPost(grouped);
      } else setMediaByPost({});
      const { data: people } = await supabase.from('profiles')
        .select('id,username,display_name,real_name').in('id', [...new Set(loveRows.map(p => p.author_id))]);
      setLoveProfiles(Object.fromEntries((people ?? []).map(p => [p.id, p])));
    } else {
      setMediaByPost({});
      setLoveProfiles({});
    }

    const ids = new Set<string>();
    loveRows.forEach(x => ids.add(x.author_id));
    ((sg.data ?? []) as SongRow[]).forEach(x => ids.add(x.author_id));
    ((gm.data ?? []) as GameRow[]).forEach(x => ids.add(x.profile_id));
    ((rp.data ?? []) as ReportRow[]).forEach(x => { if (x.reporter_id) ids.add(x.reporter_id); });
    fbRows.forEach(x => { if (x.user_id) ids.add(x.user_id); });
    appealRows.forEach(x => ids.add(x.profile_id));
    if (ids.size) {
      const { data: dir } = await supabase.rpc('member_directory', { q: '', lim: 200, skip: 0 });
      const mp: Record<string, string> = {};
      ((dir ?? []) as any[]).forEach((x: any) => { if (ids.has(x.id)) mp[x.id] = x.display_name ?? x.username; });
      setNames(mp);
    } else setNames({});
    if (!quiet) setLoading(false);
  }
  async function loadTodoExtra() {
    const { data, error } = await supabase.rpc('admin_todo_counts');
    if (!error && data && typeof data === 'object') setTodoExtra(data as Record<string, number>);
  }

  useEffect(() => { void load(); void loadTodoExtra(); }, []);

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...love.map((row, i) => ({ kind: 'love' as const, key: 'love-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...songs.map((row, i) => ({ kind: 'song' as const, key: 'song-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...games.map((row, i) => ({ kind: 'game' as const, key: 'game-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...reports.map((row, i) => ({ kind: 'report' as const, key: 'report-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...feedbacks.map((row, i) => ({ kind: 'feedback' as const, key: 'fb-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...appeals.map((row, i) => ({ kind: 'appeal' as const, key: 'appeal-' + row.id, at: row.created_at, pos: i + 1, row })),
    ];
    all.sort((a, b) => a.at.localeCompare(b.at));
    return filter === 'all' ? all : all.filter(x => x.kind === filter);
  }, [love, songs, games, reports, feedbacks, appeals, filter]);

  const counts: Record<'all' | Kind, number> = {
    all: love.length + songs.length + games.length + reports.length + feedbacks.length + appeals.length,
    love: love.length, song: songs.length, game: games.length, report: reports.length, feedback: feedbacks.length, appeal: appeals.length,
  };

  const selectedBatchable = items.filter(item => batchable(item) && selected.has(item.key));

  async function batchDecide(approve: boolean) {
    if (!selectedBatchable.length || batchBusy) return;
    const verb = approve ? '通过' : '驳回';
    if (!(await confirmDialog(`确认批量${verb}选中的 ${selectedBatchable.length} 条待办？反馈与申诉不在批量范围内。`, { danger: !approve, confirmText: `确认批量${verb}` }))) return;
    setBatchBusy(true);
    let success = 0;
    let failed = 0;
    for (const item of selectedBatchable) {
      let error: unknown = null;
      if (item.kind === 'love') {
        ({ error } = await supabase.from('love_wall_posts').update({ status: approve ? 'published' : 'rejected', updated_at: new Date().toISOString() }).eq('id', item.row.id));
      } else if (item.kind === 'song') {
        ({ error } = await supabase.from('song_posts').update({ status: approve ? 'published' : 'rejected', updated_at: new Date().toISOString() }).eq('id', item.row.id));
      } else if (item.kind === 'game') {
        ({ error } = await supabase.rpc('review_game_profile', { pid: item.row.profile_id, approve }));
        if (!error) await alog(approve ? 'game_approve' : 'game_reject', { pid: item.row.profile_id, batch: true });
      } else if (item.kind === 'report') {
        ({ error } = await supabase.from('reports').update({ status: approve ? 'done' : 'rejected', handled_at: new Date().toISOString() }).eq('id', item.row.id));
        if (!error) await alog('report_handle', { id: item.row.id, result: approve ? 'done' : 'rejected', batch: true });
      }
      if (error) failed++; else success++;
    }
    setBatchBusy(false);
    setSelected(new Set());
    await load(true);
    setMsg(`批量${verb}完成：成功 ${success} 条，失败 ${failed} 条。`);
  }

  async function loveSetStatus(p: LoveRow, status: string) {
    if (busyKey) return;
    setBusyKey('love-' + p.id);
    const { error } = await supabase.from('love_wall_posts').update({ status, updated_at: new Date().toISOString() }).eq('id', p.id);
    setBusyKey(null);
    if (error) { setMsg('处理失败：请检查管理员权限后重试。'); return; }
    setMsg(status === 'published' ? '表白已通过并发布。' : '表白已驳回。');
    await load(true);
  }

  async function songSetStatus(s: SongRow, status: string) {
    if (busyKey) return;
    setBusyKey('song-' + s.id);
    const { error } = await supabase.from('song_posts').update({ status, updated_at: new Date().toISOString() }).eq('id', s.id);
    setBusyKey(null);
    if (error) { setMsg('处理失败：请检查管理员权限后重试。'); return; }
    setMsg(status === 'published' ? '歌声已通过并发布。' : '歌声已拒绝。');
    await load(true);
  }

  async function gameReview(g: GameRow, approve: boolean) {
    if (busyKey) return;
    setBusyKey('game-' + g.id);
    const { error } = await supabase.rpc('review_game_profile', { pid: g.profile_id, approve });
    setBusyKey(null);
    if (error) { setMsg('操作失败：' + adminErrorMessage(error)); return; }
    await alog(approve ? 'game_approve' : 'game_reject', { pid: g.profile_id });
    setMsg(approve ? '段位已通过。' : '段位已驳回。');
    await load(true);
  }

  async function reportHandle(r: ReportRow, ok: boolean) {
    if (busyKey) return;
    const answer = ok ? null : await promptDialog('驳回原因（可选）：');
    if (!ok && answer === null) return;
    setBusyKey('report-' + r.id);
    const { error } = await supabase.from('reports').update({
      status: ok ? 'done' : 'rejected', handle_note: (answer ?? '') || null, handled_at: new Date().toISOString(),
    }).eq('id', r.id);
    setBusyKey(null);
    if (error) { setMsg('失败：' + adminErrorMessage(error)); return; }
    await alog('report_handle', { id: r.id, result: ok ? 'done' : 'rejected', note: answer ?? '' });
    setMsg('举报已处理。');
    await load(true);
  }

  async function fbSave(f: FbRow, status: string) {
    if (busyKey) return;
    const note = (noteDrafts[f.id] ?? f.admin_note ?? '').trim();
    if (note.length > 500) { setMsg('给用户的处理说明不能超过 500 字。'); return; }
    setBusyKey('fb-' + f.id);
    const { error } = await supabase.rpc('admin_update_feedback', {
      p_feedback_id: f.id, p_status: status, p_admin_note: note || undefined,
    });
    setBusyKey(null);
    if (error) { setMsg('更新反馈失败：' + adminErrorMessage(error)); return; }
    setMsg('反馈状态已更新' + (f.user_id ? '，已向提交人发送进度通知。' : '。'));
    await load(true);
  }

  async function fbReply(f: FbRow) {
    const text = (replyText[f.id] || '').trim();
    if (!text || !f.user_id || replyBusy) return;
    setReplyBusy(true);
    try {
      const { data: cid, error: e1 } = await supabase.rpc('get_or_create_conversation', { other: f.user_id });
      if (e1) throw e1;
      const { error: e2 } = await supabase.from('messages').insert({ conversation_id: Number(cid), sender_id: me, body: text.slice(0, 2000) });
      if (e2) throw e2;
      setReplyText({ ...replyText, [f.id]: '' });
      setReplyOpen(null);
      await alog('feedback_reply', { id: f.id });
      setMsg('消息已发送，对方在「好友 - 聊天」里能看到。');
    } catch (e) { setMsg('发送失败：' + adminErrorMessage(e)); }
    finally { setReplyBusy(false); }
  }

  async function fbDelete(f: FbRow) {
    if (!(await confirmDialog('删除这条反馈？删除后无法恢复。', { danger: true, confirmText: '确认删除' }))) return;
    const { error } = await supabase.from('feedbacks').delete().eq('id', f.id);
    if (error) { setMsg('删除失败：' + adminErrorMessage(error)); return; }
    await alog('feedback_delete', { id: f.id });
    await load(true);
  }

  async function appealDecide(appeal: AppealRow, approve: boolean) {
    if (busyKey) return;
    const isDiscipline = appeal.target_type === 'discipline';
    const answer = await promptDialog(
      approve
        ? (isDiscipline
          ? '通过这条纪律申诉？通过后将解除该成员当前全部生效中的限制。可填写回复（申诉人可见）：'
          : '通过这条申诉？通过后相关内容会恢复显示。可填写回复（申诉人可见）：')
        : '驳回这条申诉？可填写回复说明原因（申诉人可见）：',
      { placeholder: '回复（可留空）', confirmText: approve ? '通过并恢复' : '确认驳回' },
    );
    if (answer === null) return;
    setBusyKey('appeal-' + appeal.id);
    const { error } = await supabase.rpc('admin_decide_appeal', {
      p_id: appeal.id, p_approve: approve, p_reply: answer.trim() || undefined,
    });
    setBusyKey(null);
    if (error) { setMsg('处理申诉失败：' + adminErrorMessage(error)); return; }
    setMsg(approve ? '申诉已通过，内容已恢复。' : '申诉已驳回。');
    await load(true);
  }

  async function undoOp(op: RecentOp) {
    if (undoBusyId !== null) return;
    if (!(await confirmDialog(`撤销这条操作？「${opLabel(op)}」将恢复到操作前的状态。`, { confirmText: '确认撤销' }))) return;
    setUndoBusyId(op.audit_id);
    const { error } = await supabase.rpc('admin_undo_moderation', { p_audit_id: op.audit_id });
    setUndoBusyId(null);
    if (error) { setMsg('撤销失败：' + adminErrorMessage(error)); return; }
    setMsg('已撤销该操作。');
    await loadOps();
    await load(true);
  }

  const nameOf = (id: string | null | undefined) => (id ? names[id] || '…' : '…');

  return (
    <div>
      <div style={card}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h3 style={{ ...h3, margin: 0 }}>审核中心</h3>
          <button className="mini ghost" disabled={loading} onClick={() => { void load(); void loadTodoExtra(); }}>{loading ? '加载中…' : '刷新'}</button>
        </div>
        <p style={{ ...mut, margin: '6px 0 0' }}>
          表白、歌声、段位、举报、反馈、申诉的待办都在这里，按提交时间从早到晚排，在一处审完。
          {counts.all > 0 ? ` 当前共 ${counts.all} 件待办。` : ' 当前没有待办。'}
          已处理的历史仍在各原栏目里查看。
        </p>
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          {FILTERS.map(([k, label]) => (
            <button key={k} className={'mini' + (filter === k ? '' : ' ghost')} onClick={() => setFilter(k)}>
              {label}{counts[k] ? `（${counts[k]}）` : ''}
            </button>
          ))}
        </div>
        {filter !== 'all' && (
          <p style={{ ...mut, margin: '8px 0 0' }}>
            只看{KIND_META[filter].label}队列。
            <button className="mini ghost" style={{ marginLeft: 8 }} onClick={() => go(KIND_META[filter].tab)}>打开原「{KIND_META[filter].tabLabel}」栏目</button>
          </p>
        )}
      </div>

      {selectedBatchable.length > 0 && (
        <div className="rv-batchbar">
          <span>已选 <strong>{selectedBatchable.length}</strong> 条可批量处理的待办（表白 / 歌声 / 段位 / 举报）</span>
          <span className="rv-batch-actions">
            <button className="mini" disabled={batchBusy} onClick={() => void batchDecide(true)}>
              {batchBusy ? '处理中…' : '批量通过'}
            </button>
            <button className="mini ghost" disabled={batchBusy} onClick={() => void batchDecide(false)}>
              {batchBusy ? '处理中…' : '批量驳回'}
            </button>
            <button className="mini ghost" disabled={batchBusy} onClick={() => setSelected(new Set())}>清空选择</button>
          </span>
        </div>
      )}

      {todoExtra && (todoExtra.approvals + todoExtra.contact_requests + todoExtra.moderation_hits + todoExtra.hidden_posts) > 0 && (
        <div style={card}>
          <h3 style={{ ...h3, margin: 0 }}>其他队列</h3>
          <p style={{ ...mut, margin: '6px 0 0' }}>这几类待办在各自栏目处理，这里汇总计数，点「去处理」直达。</p>
          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            {([
              ['approvals', '审批（删号 / 改角色）', 'approvals'],
              ['contact_requests', '开盒申请（查看联系方式）', 'authorizedRequests'],
              ['moderation_hits', '防护命中（待复核）', 'security'],
              ['hidden_posts', '被自动藏起的动态', 'moderate'],
            ] as [string, string, string][]).filter(([key]) => (todoExtra[key] ?? 0) > 0).map(([key, label, tab]) => (
              <div key={key} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 13.5 }}>{label} <strong style={{ color: '#D97831' }}>{todoExtra[key]}</strong> 件</span>
                <button className="mini" onClick={() => go(tab)}>去处理</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && items.length === 0 && (
        <div style={card}><p style={mut}>{counts.all === 0 ? '全部处理完了，没有待办。' : '这个分类没有待办。'}</p></div>
      )}

      {items.map(item => {
        const meta = KIND_META[item.kind];
        const busy = busyKey === item.key;
        return (
          <div key={item.key} style={card}>
            <div className="row" style={{ gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: meta.color, background: meta.bg, borderRadius: 999, padding: '2px 9px' }}>{meta.label}</span>
              <span style={mut}>排队第 {item.pos} 位 · {timeAgo(item.at)}</span>
            </div>
            {batchable(item) && (
              <label className="admin-moderation-item-select">
                <input type="checkbox" checked={selected.has(item.key)} onChange={() => toggleSelect(item.key)} />
                <span>加入批量处理</span>
              </label>
            )}

            {item.kind === 'love' && (() => {
              const p = item.row;
              const profile = loveProfiles[p.author_id];
              const media = mediaByPost[p.id] ?? [];
              return (
                <>
                  <div style={{ fontSize: 13, marginTop: 7 }}>
                    写给 <b>{p.recipient_name || '（未填）'}</b>
                    {p.category ? <span style={mut}> · {p.category}</span> : null}
                    <span style={mut}> · {p.is_anonymous ? '匿名投稿' : '实名投稿'} · 投稿人 {profile?.display_name || profile?.username || nameOf(p.author_id)}{profile?.real_name ? `（${profile.real_name}）` : ''}</span>
                  </div>
                  <div style={{ fontSize: 13.5, marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{p.content}</div>
                  {media.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                      {media.map(m => m.kind === 'image' && m.url
                        ? <img key={m.id} src={m.url} alt="" style={{ width: 74, height: 74, objectFit: 'cover', borderRadius: 10 }} />
                        : m.url
                          ? <a key={m.id} href={m.url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>{m.kind === 'video' ? '查看视频' : '查看附件'}</a>
                          : <span key={m.id} style={mut}>附件加载失败</span>)}
                    </div>
                  )}
                  <div style={rowBtn}>
                    <button className="mini" disabled={busy} onClick={() => void loveSetStatus(p, 'published')}>审核通过并发布</button>
                    <button className="mini ghost" disabled={busy} onClick={() => void loveSetStatus(p, 'rejected')}>拒绝投稿</button>
                  </div>
                </>
              );
            })()}

            {item.kind === 'song' && (
              <>
                <div style={{ ...mut, marginTop: 6 }}>投稿人 {nameOf(item.row.author_id)}</div>
                <SongItem song={item.row} busy={busy} onStatus={(s, st) => void songSetStatus(s, st)} />
              </>
            )}

            {item.kind === 'game' && (
              <>
                <div style={{ fontSize: 13.5, marginTop: 7 }}>
                  <b>{nameOf(item.row.profile_id)}</b> · {item.row.game_name}
                  {item.row.rank ? <> · <span style={{ color: '#b97e10' }}>{item.row.rank}</span></> : <span style={mut}>（未填段位）</span>}
                  {item.row.game_uid && <span style={mut}> · ID: {item.row.game_uid}</span>}
                </div>
                <div style={rowBtn}>
                  <button className="mini" disabled={busy} onClick={() => void gameReview(item.row, true)}>通过</button>
                  <button className="mini ghost" disabled={busy} onClick={() => void gameReview(item.row, false)}>驳回</button>
                </div>
              </>
            )}

            {item.kind === 'report' && (
              <>
                <div style={{ fontSize: 13.5, marginTop: 7 }}>
                  <b>{item.row.target_type}</b> #{item.row.target_id}
                  <span style={mut}> · 举报人 {nameOf(item.row.reporter_id)}</span>
                </div>
                <div style={{ fontSize: 13, marginTop: 3 }}>原因：{item.row.reason}</div>
                <div style={rowBtn}>
                  <button className="mini" disabled={busy} onClick={() => void reportHandle(item.row, true)}>已处理</button>
                  <button className="mini ghost" disabled={busy} onClick={() => void reportHandle(item.row, false)}>驳回</button>
                </div>
              </>
            )}

            {item.kind === 'feedback' && (() => {
              const f = item.row;
              return (
                <>
                  <div style={{ ...mut, marginTop: 6 }}>
                    {f.kind === 'login' ? '登录反馈' : '意见反馈'} · {f.status === 'in_progress' ? '处理中' : '待处理'}
                    {(f.name || f.contact) && <> — {f.name ?? ''}{f.name && f.contact ? ' / ' : ''}{f.contact ?? ''}</>}
                    {f.user_id && <> · {nameOf(f.user_id)}</>}
                  </div>
                  <div style={{ fontSize: 13.5, marginTop: 4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{f.content}</div>
                  <label style={{ display: 'block', fontSize: 11.5, color: '#aeb7d4', margin: '8px 0 5px' }}>给提交人的处理说明（最多 500 字）</label>
                  <textarea
                    value={noteDrafts[f.id] ?? ''}
                    onChange={e => setNoteDrafts(current => ({ ...current, [f.id]: e.target.value.slice(0, 500) }))}
                    rows={2}
                    maxLength={500}
                    placeholder="填写用户可见的处理结果或下一步安排…"
                    style={{ width: '100%', marginBottom: 7 }}
                  />
                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                    <button className="mini" disabled={busy} onClick={() => void fbSave(f, f.status || 'open')}>{busy ? '保存中…' : '保存说明并通知'}</button>
                    {f.status === 'open' && <button className="mini ghost" disabled={busy} onClick={() => void fbSave(f, 'in_progress')}>开始处理</button>}
                    {f.status !== 'done' && <button className="mini ghost" disabled={busy} onClick={() => void fbSave(f, 'done')}>标记已处理</button>}
                    {f.user_id && <button className="mini ghost" onClick={() => setReplyOpen(replyOpen === f.id ? null : f.id)}>站内私信</button>}
                    {isSuper && <button className="mini danger" onClick={() => void fbDelete(f)}>删除</button>}
                  </div>
                  {replyOpen === f.id && (
                    <div style={{ marginTop: 8 }}>
                      <textarea value={replyText[f.id] || ''} onChange={e => setReplyText({ ...replyText, [f.id]: e.target.value })} rows={3} maxLength={2000} placeholder="发送一条站内私信…" style={{ width: '100%' }} />
                      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                        <button className="mini" disabled={replyBusy} onClick={() => void fbReply(f)}>{replyBusy ? '发送中…' : '发送私信'}</button>
                        <button className="mini ghost" onClick={() => setReplyOpen(null)}>取消</button>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}

            {item.kind === 'appeal' && (() => {
              const appeal = item.row;
              const target = appealTargets[appeal.id];
              const isDiscipline = appeal.target_type === 'discipline';
              return (
                <>
                  <div style={{ fontSize: 13.5, marginTop: 7 }}>
                    <b>{nameOf(appeal.profile_id)}</b> 申诉{APPEAL_TARGET_LABELS[appeal.target_type] ?? appeal.target_type}
                    {target && <span style={mut}> · 当前状态：{targetStateLabel(target)}</span>}
                  </div>
                  {target?.exists ? (
                    <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 10, background: '#faf7ef', border: '1px solid #efe6d2' }}>
                      {appeal.target_type === 'capsule' ? (
                        <div style={{ fontSize: 13 }}>
                          胶囊标题：<b>{target.title || '（未开启）'}</b>
                          {target.open_at && <span style={mut}> · 开启日期 {target.open_at}</span>}
                          <div style={mut}>胶囊正文不对管理员展示，这里只核对元数据与处理状态。</div>
                        </div>
                      ) : (
                        <>
                          {target.title && <div style={{ fontSize: 13.5 }}><b>{target.title}</b></div>}
                          {target.excerpt && <div style={{ fontSize: 13, marginTop: 3, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{target.excerpt}</div>}
                        </>
                      )}
                      {target.hidden_reason && <div style={{ ...mut, marginTop: 4 }}>处理原因：{target.hidden_reason}</div>}
                    </div>
                  ) : (
                    <div style={{ ...mut, marginTop: 6 }}>目标内容已不存在（可能已被彻底删除），通过申诉也不会恢复出内容。</div>
                  )}
                  <div style={{ fontSize: 13, marginTop: 7, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    申诉理由：{appeal.reason}
                  </div>
                  {isDiscipline && !isSuper && (
                    <div style={{ ...mut, marginTop: 6 }}>纪律申诉的通过需要超级管理员处理，你可以先驳回或等超管处理。</div>
                  )}
                  <div style={rowBtn}>
                    <button className="mini" disabled={busy || (isDiscipline && !isSuper)} onClick={() => void appealDecide(appeal, true)}>
                      {isDiscipline ? '通过并解除限制' : '通过并恢复'}
                    </button>
                    <button className="mini ghost" disabled={busy} onClick={() => void appealDecide(appeal, false)}>驳回</button>
                  </div>
                </>
              );
            })()}
          </div>
        );
      })}

      <div style={card}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h3 style={{ ...h3, margin: 0 }}>近期操作</h3>
          <button className="mini ghost" onClick={() => void loadOps()}>刷新</button>
        </div>
        <p style={{ ...mut, margin: '6px 0 0' }}>
          最近的审核与置顶操作都在这里。误操作可以撤销，目标会恢复到操作前的状态；已被撤销或目标已彻底删除的操作不可撤销。
        </p>
        {recentOps.length === 0 ? (
          <p style={{ ...mut, marginTop: 10 }}>暂无近期操作记录。</p>
        ) : recentOps.map(op => (
          <div key={op.audit_id} className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'center', padding: '9px 0', borderTop: '1px solid #edf1f3' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13 }}>
                <b>{opLabel(op)}</b>
                {op.target_id && op.action !== 'moderate_undo' && <span style={mut}> #{op.target_id.length > 18 ? op.target_id.slice(0, 8) + '…' : op.target_id}</span>}
                {op.via === 'appeal' && <span style={mut}> · 经申诉恢复</span>}
              </div>
              <div style={mut}>
                {op.actor_name} · {timeAgo(op.created_at)}
                {op.reason ? ` · 原因：${op.reason}` : ''}
              </div>
            </div>
            {op.reversible ? (
              <button className="mini ghost" disabled={undoBusyId !== null} onClick={() => void undoOp(op)}>
                {undoBusyId === op.audit_id ? '撤销中…' : '撤销'}
              </button>
            ) : (
              <span style={{ ...mut, flexShrink: 0 }}>不可撤销{op.irreversible_reason ? `（${op.irreversible_reason}）` : ''}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
