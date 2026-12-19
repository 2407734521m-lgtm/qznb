import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { getSignedUrls, useSignedUrl } from '../lib/media';
import { card, h3, mut, rowBtn, alog, timeAgo } from '../pages/admin/shared';
import { confirmDialog, promptDialog } from '../lib/dialog';
import OptionSheet from './OptionSheet';
import { isMissingFunctionError } from '../lib/dbColumns';
import type { Database } from '../lib/database.types';

type LoveRow = Database['public']['Tables']['love_wall_posts']['Row'];
type SongRow = Database['public']['Tables']['song_posts']['Row'];
type ReportRow = Database['public']['Tables']['reports']['Row'];
type FbRow = Database['public']['Tables']['feedbacks']['Row'];
type AppealRow = Database['public']['Tables']['appeals']['Row'];
type GameRow = { id: number; profile_id: string; game_name: string; rank: string | null; game_uid: string | null; status: string; created_at: string };
type ContactRow = Database['public']['Tables']['authorized_request_queue']['Row'];
type HitRow = Database['public']['Tables']['moderation_hits']['Row'];
type ApprovalRow = {
  id: string; action_type: 'delete_member_account' | 'set_role'; target_user_id: string; target_name: string;
  requester_id: string; requester_name: string; requested_role: string | null; reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired'; created_at: string; expires_at: string;
  decided_at: string | null; decided_by_name: string; decision_note: string | null;
};
type HiddenPostRow = {
  id: number; author_id: string; content: string | null; section: string | null;
  created_at: string; moderation_status: string; hidden_reason: string | null; hidden_at: string | null;
};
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

type Kind = 'love' | 'song' | 'game' | 'report' | 'feedback' | 'appeal' | 'approval' | 'contact' | 'hit' | 'hiddenPost';
type Item =
  | { kind: 'love'; key: string; at: string; pos: number; row: LoveRow }
  | { kind: 'song'; key: string; at: string; pos: number; row: SongRow }
  | { kind: 'game'; key: string; at: string; pos: number; row: GameRow }
  | { kind: 'report'; key: string; at: string; pos: number; row: ReportRow }
  | { kind: 'feedback'; key: string; at: string; pos: number; row: FbRow }
  | { kind: 'appeal'; key: string; at: string; pos: number; row: AppealRow }
  | { kind: 'approval'; key: string; at: string; pos: number; row: ApprovalRow }
  | { kind: 'contact'; key: string; at: string; pos: number; row: ContactRow }
  | { kind: 'hit'; key: string; at: string; pos: number; row: HitRow }
  | { kind: 'hiddenPost'; key: string; at: string; pos: number; row: HiddenPostRow };

const KIND_META: Record<Kind, { label: string; color: string; bg: string; tab: string; tabLabel: string }> = {
  love: { label: '表白', color: '#c2437e', bg: '#fdeef4', tab: 'loveWall', tabLabel: '表白墙' },
  song: { label: '歌声', color: '#6a4bc4', bg: '#efeafd', tab: 'songWall', tabLabel: '歌声墙' },
  game: { label: '段位', color: '#9a6d0d', bg: '#fdf3d8', tab: 'game', tabLabel: '段位' },
  report: { label: '举报', color: '#c23a3a', bg: '#fdeeee', tab: 'moderate', tabLabel: '审核' },
  feedback: { label: '反馈', color: '#1f66b3', bg: '#e8f1fd', tab: 'feedback', tabLabel: '反馈' },
  appeal: { label: '申诉', color: '#8a5a12', bg: '#fdf3e7', tab: 'contentManager', tabLabel: '内容管理' },
  approval: { label: '审批', color: '#6d28d9', bg: '#f1eafd', tab: 'approvals', tabLabel: '审批中心' },
  contact: { label: '开盒', color: '#0e7490', bg: '#e6f4f8', tab: 'authorizedRequests', tabLabel: '开盒队列' },
  hit: { label: '防护', color: '#b45309', bg: '#fdf3e7', tab: 'security', tabLabel: '安全防护' },
  hiddenPost: { label: '藏帖', color: '#b42318', bg: '#fdeeee', tab: 'moderate', tabLabel: '审核' },
};
const FILTERS: ['all' | Kind, string][] = [
  ['all', '全部待办'], ['love', '表白'], ['song', '歌声'], ['game', '段位'], ['report', '举报'], ['feedback', '反馈'], ['appeal', '申诉'],
  ['approval', '审批'], ['contact', '开盒'], ['hit', '防护'], ['hiddenPost', '藏帖'],
];

const APPEAL_TARGET_LABELS: Record<string, string> = {
  post: '动态', comment: '评论', love: '表白投稿', song: '歌声投稿',
  album_photo: '相册照片', timeline: '时间线', wish: '心愿', capsule: '时光胶囊', discipline: '纪律处理',
};
const MOD_ACTION_LABELS: Record<string, string> = {
  hide: '隐藏', restore: '恢复显示', delete: '删除', undelete: '撤销删除',
};
const HIT_KIND_LABEL: Record<string, string> = { post: '帖子', comment: '评论', love: '表白', song: '歌声' };
// wo55-091 审核快捷回复模板：内置 4 条常用驳回语，点一条即填入批量驳回
// 理由框（已有文字时换行追加，不覆盖）；自定义模板见 wo55-092。
type ReviewReplyTemplate = { id: string; name: string; text: string; builtin?: boolean };
const REVIEW_REPLY_TEMPLATES_BUILTIN: ReviewReplyTemplate[] = [
  { id: 'builtin-1', name: '内容不合规', text: '内容不合规请修改后重投', builtin: true },
  { id: 'builtin-2', name: '他人联系方式', text: '请勿发布他人联系方式', builtin: true },
  { id: 'builtin-3', name: '广告引流', text: '请勿发布广告引流内容', builtin: true },
  { id: 'builtin-4', name: '敏感信息', text: '内容含敏感信息请修改', builtin: true },
];
// wo55-092 自定义模板存本机 localStorage，内置模板不可删。
const REVIEW_REPLY_TEMPLATES_KEY = 'qz-review-reply-templates';
function loadCustomReplyTemplates(): ReviewReplyTemplate[] {
  try {
    const raw = localStorage.getItem(REVIEW_REPLY_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t): t is ReviewReplyTemplate => !!t && typeof t === 'object'
        && typeof (t as ReviewReplyTemplate).id === 'string'
        && typeof (t as ReviewReplyTemplate).text === 'string'
        && (t as ReviewReplyTemplate).text.trim().length > 0)
      .map(t => ({
        id: t.id,
        name: typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, 20) : t.text.trim().slice(0, 12),
        text: t.text.trim().slice(0, 200),
      }));
  } catch { return []; }
}
const HIT_ACTION_LABEL: Record<string, string> = { hidden: '已隐藏', blocked: '已拒绝', rate_limited: '限流隐藏' };
// wo55-100 已处理历史：六类已处理记录统一取自各原表（不新增 RPC、不新增
// 迁移）。表白/歌声取 status published/rejected、处理时间取 updated_at，
// 这两张表没有 handled_by，执行人显示「未记录」；段位取 approved/rejected
// 与 reviewed_by；举报取 done/rejected；反馈取 done；申诉取 approved/rejected，
// 后四类有 handled_at 与 handled_by。六类都能取到，没有编造的类。
type HistoryKind = 'love' | 'song' | 'game' | 'report' | 'feedback' | 'appeal';
type HistoryResult = 'approved' | 'rejected' | 'done';
type HistoryRow = {
  key: string;
  kind: HistoryKind;
  at: string;
  result: HistoryResult;
  summary: string;
  actorId: string | null;
  actorName: string;
};
const HISTORY_KIND_META: Record<HistoryKind, { label: string; color: string; bg: string }> = {
  love: { label: '表白', color: '#c2437e', bg: '#fdeef4' },
  song: { label: '歌声', color: '#6a4bc4', bg: '#efeafd' },
  game: { label: '段位', color: '#9a6d0d', bg: '#fdf3d8' },
  report: { label: '举报', color: '#c23a3a', bg: '#fdeeee' },
  feedback: { label: '反馈', color: '#1f66b3', bg: '#e8f1fd' },
  appeal: { label: '申诉', color: '#8a5a12', bg: '#fdf3e7' },
};
const HISTORY_RESULT_LABEL: Record<HistoryResult, string> = { approved: '通过', rejected: '驳回', done: '已处理' };
const HISTORY_KIND_FILTERS: ['all' | HistoryKind, string][] = [
  ['all', '全部类型'], ['love', '表白'], ['song', '歌声'], ['game', '段位'], ['report', '举报'], ['feedback', '反馈'], ['appeal', '申诉'],
];
const HISTORY_RESULT_FILTERS: ['all' | HistoryResult, string][] = [
  ['all', '全部结果'], ['approved', '通过'], ['rejected', '驳回'], ['done', '已处理'],
];
// wo55-100 每类最多取最近 100 条，列表默认只显示前 50 条（导出为全部筛选结果）。
const HISTORY_LIMIT = 100;
const HISTORY_SHOW_LIMIT = 50;
// wo55-100 历史查询的选取行类型：只含 select 里实际取的列，避免子集
// 转全量 Row 类型的 TS2352。
type HistoryLoveRow = { id: string; author_id: string; recipient_name: string | null; content: string; status: string; updated_at: string };
type HistorySongRow = { id: string; author_id: string; title: string; status: string; updated_at: string };
type HistoryGameRow = { id: number; profile_id: string; game_name: string; rank: string | null; status: string; reviewed_by: string | null; updated_at: string };
type HistoryReportRow = { id: number; target_type: string; target_id: string; reason: string; status: string; handled_at: string | null; handled_by: string | null; created_at: string };
type HistoryFeedbackRow = { id: number; content: string; kind: string; status: string; handled_at: string | null; handled_by: string | null; created_at: string };
type HistoryAppealRow = { id: number; profile_id: string; target_type: string; target_id: string; reason: string; status: string; handled_at: string | null; handled_by: string | null; created_at: string };
const CONTACT_STATUS_LABEL: Record<string, string> = {
  selected: '今日处理中', pending: '候选中', not_found: '未找到', completed: '已完成', closed: '今日名额已用完',
};
const approvalActionLabel = (item: ApprovalRow) => item.action_type === 'delete_member_account'
  ? '永久删除成员账号'
  : '调整成员角色为' + (item.requested_role === 'admin' ? '内容管理员' : '普通成员');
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

// 审核中心：把表白/歌声/段位/举报/反馈/申诉六个待办队列与审批/开盒/
// 防护命中/被藏动态四个其他队列合到一页，按提交时间从早到晚排，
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
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [hits, setHits] = useState<HitRow[]>([]);
  const [hiddenPosts, setHiddenPosts] = useState<HiddenPostRow[]>([]);
  const [appealTargets, setAppealTargets] = useState<Record<number, AppealTarget>>({});
  const [recentOps, setRecentOps] = useState<RecentOp[]>([]);
  const [undoBusyId, setUndoBusyId] = useState<number | null>(null);
  // wo55-100 已处理历史：默认不加载，点「加载已处理历史」后按需取六类已处理记录。
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyKind, setHistoryKind] = useState<'all' | HistoryKind>('all');
  const [historyResult, setHistoryResult] = useState<'all' | HistoryResult>('all');
  // wo55-102 已处理历史按执行人筛选：站内 OptionSheet 下拉，选项来自已加载
  // 历史里真实出现过的执行人；表白/歌声无执行人字段，不进下拉。
  const [historyActor, setHistoryActor] = useState<string>('all');
  // 批量操作（refine 跨来源待审列表 + 批量通过/驳回的交互思路，MIT，
  // 只借交互、不引框架）：表白/歌声/段位/举报批量通过/驳回；反馈批量标记
  // 已处理（统一处理说明）、申诉批量通过/驳回（统一回复）。审批/开盒/
  // 防护/藏帖每条都要单独确认或填备注，不进批量，仍逐条处理。
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  // wo55-093 批量驳回统一理由：批量栏里的理由输入框，提交时应用到本次
  // 批量驳回的全部条目；批量通过不受影响，不读这个值。
  const [batchRejectReason, setBatchRejectReason] = useState('');
  // wo55-092 自定义快捷回复模板（本机 localStorage，见文件顶部常量）。
  const [customReplyTemplates, setCustomReplyTemplates] = useState<ReviewReplyTemplate[]>(() => loadCustomReplyTemplates());
  const [replyTemplateManageOpen, setReplyTemplateManageOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateText, setNewTemplateText] = useState('');
  const allReplyTemplates = [...REVIEW_REPLY_TEMPLATES_BUILTIN, ...customReplyTemplates];
  // wo55-091 点模板填入批量驳回理由框：空框直接填，已有文字换行追加，
  // 同一条已在框里时不重复追加。
  function applyReplyTemplate(text: string) {
    setBatchRejectReason(current => {
      const clean = current.trim();
      if (!clean) return text;
      if (clean.split('\n').some(line => line.trim() === text)) return current;
      return current.replace(/\s+$/, '') + '\n' + text;
    });
  }
  // wo55-092 新增自定义模板：站内小输入框起名 + 写内容，不用 prompt。
  function addCustomReplyTemplate() {
    const name = newTemplateName.trim().slice(0, 20);
    const text = newTemplateText.trim().slice(0, 200);
    if (!name || !text) { setMsg('新增模板：请先填写模板名称和内容。'); return; }
    const next = [...customReplyTemplates, { id: 'custom-' + Date.now().toString(36), name, text }];
    setCustomReplyTemplates(next);
    try { localStorage.setItem(REVIEW_REPLY_TEMPLATES_KEY, JSON.stringify(next)); } catch { /* 本机存不下只影响模板，不阻断审核 */ }
    setNewTemplateName('');
    setNewTemplateText('');
    setMsg(`已新增快捷回复模板「${name}」。`);
  }
  // wo55-092 删除自定义模板：站内确认；内置模板没有删除入口，不可删。
  async function deleteCustomReplyTemplate(id: string) {
    const target = customReplyTemplates.find(t => t.id === id);
    if (!target) return;
    if (!(await confirmDialog(`删除自定义模板「${target.name}」？删除后点模板时不再出现。`, { danger: true, confirmText: '确认删除' }))) return;
    const next = customReplyTemplates.filter(t => t.id !== id);
    setCustomReplyTemplates(next);
    try { localStorage.setItem(REVIEW_REPLY_TEMPLATES_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    setMsg(`已删除自定义模板「${target.name}」。`);
  }
  const batchable = (item: Item) => item.kind === 'love' || item.kind === 'song' || item.kind === 'game' || item.kind === 'report';
  // 反馈与申诉也可勾选进批量（走各自的批量入口），其余四类只可逐条处理。
  const selectable = (item: Item) => batchable(item) || item.kind === 'feedback' || item.kind === 'appeal';
  function toggleSelect(key: string) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  // wo55-040 全选本类：当前筛选分类下全部可勾选项；筛选为「全部」时取
  // 已选条目（无已选则取列表首条可勾选项）所属的类。
  function selectAllKind() {
    let kind: Kind | null = filter === 'all' ? null : filter;
    if (!kind) {
      const first = items.find(item => selectable(item) && selected.has(item.key))
        ?? items.find(item => selectable(item));
      kind = first ? first.kind : null;
    }
    if (!kind) return;
    const keys = items.filter(item => item.kind === kind && selectable(item)).map(item => item.key);
    if (!keys.length) return;
    setSelected(current => new Set([...current, ...keys]));
    setMsg(`已全选${KIND_META[kind as Kind].label}类 ${keys.length} 条。`);
  }
  // wo55-041 全选本页：当前列表（当前筛选下）全部可勾选项。
  function selectAllPage() {
    const keys = items.filter(item => selectable(item)).map(item => item.key);
    if (!keys.length) return;
    setSelected(current => new Set([...current, ...keys]));
    setMsg(`已全选本页 ${keys.length} 条。`);
  }
  // 失败明细：种类 + 编号 + 原因，最多列 10 条，其余只计条数。
  function failDetail(fails: { label: string; id: string | number; reason: string }[]): string {
    if (!fails.length) return '';
    const shown = fails.slice(0, 10).map(f => `${f.label}#${f.id}：${f.reason}`).join('\n');
    const extra = fails.length > 10 ? `\n另有 ${fails.length - 10} 条失败未列出。` : '';
    return `\n失败明细：\n${shown}${extra}`;
  }
  async function loadOps() {
    const { data, error } = await supabase.rpc('admin_recent_moderation_ops', { p_limit: 20 });
    if (!error) setRecentOps(((data ?? []) as unknown) as RecentOp[]);
  }

  // wo55-100 已处理历史取数：六类各取最近 HISTORY_LIMIT 条已处理记录，
  // 统一拼成 HistoryRow；执行人与作者名复用 member_directory（与待办
  // 列表同口径），查不到的执行人显示「未知执行人」，不编造名字。
  async function loadHistory() {
    if (historyLoading) return;
    setHistoryLoading(true);
    const [lv, sg, gm, rp, fb, ap] = await Promise.all([
      supabase.from('love_wall_posts').select('id, author_id, recipient_name, content, status, updated_at').in('status', ['published', 'rejected']).order('updated_at', { ascending: false }).limit(HISTORY_LIMIT),
      supabase.from('song_posts').select('id, author_id, title, status, updated_at').in('status', ['published', 'rejected']).order('updated_at', { ascending: false }).limit(HISTORY_LIMIT),
      supabase.from('game_profiles').select('id, profile_id, game_name, rank, status, reviewed_by, updated_at').in('status', ['approved', 'rejected']).order('updated_at', { ascending: false }).limit(HISTORY_LIMIT),
      supabase.from('reports').select('id, target_type, target_id, reason, status, handled_at, handled_by, created_at').in('status', ['done', 'rejected']).order('handled_at', { ascending: false }).limit(HISTORY_LIMIT),
      supabase.from('feedbacks').select('id, content, kind, status, handled_at, handled_by, created_at').eq('status', 'done').order('handled_at', { ascending: false }).limit(HISTORY_LIMIT),
      supabase.from('appeals').select('id, profile_id, target_type, target_id, reason, status, handled_at, handled_by, created_at').in('status', ['approved', 'rejected']).order('handled_at', { ascending: false }).limit(HISTORY_LIMIT),
    ]);
    const loveRows = (lv.data ?? []) as HistoryLoveRow[];
    const songRows = (sg.data ?? []) as HistorySongRow[];
    const gameRows = (gm.data ?? []) as HistoryGameRow[];
    const reportRows = (rp.data ?? []) as HistoryReportRow[];
    const feedbackRows = (fb.data ?? []) as HistoryFeedbackRow[];
    const appealRows = (ap.data ?? []) as HistoryAppealRow[];
    const personIds = new Set<string>();
    loveRows.forEach(x => personIds.add(x.author_id));
    songRows.forEach(x => personIds.add(x.author_id));
    gameRows.forEach(x => { personIds.add(x.profile_id); if (x.reviewed_by) personIds.add(x.reviewed_by); });
    reportRows.forEach(x => { if (x.handled_by) personIds.add(x.handled_by); });
    feedbackRows.forEach(x => { if (x.handled_by) personIds.add(x.handled_by); });
    appealRows.forEach(x => { personIds.add(x.profile_id); if (x.handled_by) personIds.add(x.handled_by); });
    const personNames: Record<string, string> = {};
    if (personIds.size) {
      const { data: dir } = await supabase.rpc('member_directory', { q: '', lim: 200, skip: 0 });
      ((dir ?? []) as { id: string; display_name: string; username: string }[]).forEach(x => {
        if (personIds.has(x.id)) personNames[x.id] = x.display_name ?? x.username;
      });
    }
    const personName = (id: string | null | undefined) => (id ? personNames[id] ?? names[id] ?? '…' : '…');
    const actorNameOf = (id: string | null | undefined) => (id ? personNames[id] ?? names[id] ?? '未知执行人' : '未知执行人');
    const rows: HistoryRow[] = [
      ...loveRows.map(row => ({
        key: 'love-' + row.id, kind: 'love' as const, at: row.updated_at,
        result: (row.status === 'published' ? 'approved' : 'rejected') as HistoryResult,
        summary: `投稿人 ${personName(row.author_id)} · 写给 ${row.recipient_name || '（未填）'}：${(row.content || '').slice(0, 60)}`,
        actorId: null, actorName: '未记录',
      })),
      ...songRows.map(row => ({
        key: 'song-' + row.id, kind: 'song' as const, at: row.updated_at,
        result: (row.status === 'published' ? 'approved' : 'rejected') as HistoryResult,
        summary: `「${row.title || '（无标题）'}」· 投稿人 ${personName(row.author_id)}`,
        actorId: null, actorName: '未记录',
      })),
      ...gameRows.map(row => ({
        key: 'game-' + row.id, kind: 'game' as const, at: row.updated_at,
        result: (row.status === 'approved' ? 'approved' : 'rejected') as HistoryResult,
        summary: `${personName(row.profile_id)} · ${row.game_name}${row.rank ? ' · ' + row.rank : ''}`,
        actorId: row.reviewed_by, actorName: actorNameOf(row.reviewed_by),
      })),
      ...reportRows.map(row => ({
        key: 'report-' + row.id, kind: 'report' as const, at: row.handled_at ?? row.created_at,
        result: (row.status === 'done' ? 'done' : 'rejected') as HistoryResult,
        summary: `${row.target_type}#${row.target_id} · ${(row.reason || '').slice(0, 40)}`,
        actorId: row.handled_by, actorName: actorNameOf(row.handled_by),
      })),
      ...feedbackRows.map(row => ({
        key: 'fb-' + row.id, kind: 'feedback' as const, at: row.handled_at ?? row.created_at,
        result: 'done' as HistoryResult,
        summary: `${row.kind === 'login' ? '登录反馈' : '意见反馈'}：${(row.content || '').slice(0, 60)}`,
        actorId: row.handled_by, actorName: actorNameOf(row.handled_by),
      })),
      ...appealRows.map(row => ({
        key: 'appeal-' + row.id, kind: 'appeal' as const, at: row.handled_at ?? row.created_at,
        result: (row.status === 'approved' ? 'approved' : 'rejected') as HistoryResult,
        summary: `${personName(row.profile_id)} 申诉 ${APPEAL_TARGET_LABELS[row.target_type] ?? row.target_type}#${row.target_id}`,
        actorId: row.handled_by, actorName: actorNameOf(row.handled_by),
      })),
    ];
    rows.sort((a, b) => b.at.localeCompare(a.at));
    setHistoryRows(rows);
    setHistoryLoaded(true);
    setHistoryLoading(false);
    setHistoryActor('all');
    if (!rows.length) setMsg('已处理历史为空：六类都还没有已处理记录。');
  }

  const filteredHistory = useMemo(() => historyRows.filter(row =>
    (historyKind === 'all' || row.kind === historyKind)
    && (historyResult === 'all' || row.result === historyResult)
    && (historyActor === 'all' || row.actorId === historyActor)
  ), [historyRows, historyKind, historyResult, historyActor]);

  // wo55-102 执行人下拉选项：只含历史里真实出现过的执行人（有 handled_by /
  // reviewed_by 的四类），表白/歌声因无执行人字段不进下拉。
  const historyActors = useMemo(() => {
    const map = new Map<string, string>();
    historyRows.forEach(row => { if (row.actorId) map.set(row.actorId, row.actorName); });
    return [...map.entries()].map(([id, name]) => ({ value: id, label: name }));
  }, [historyRows]);

  // wo55-101 导出当前筛选的已处理历史：时间、类型、对象摘要、结果、执行人。
  function exportHistoryCsv() {
    if (!filteredHistory.length) {
      setMsg('当前筛选没有可导出的已处理历史。');
      return;
    }
    const exportRows = [
      ['处理时间', '类型', '对象摘要', '处理结果', '执行人'],
      ...filteredHistory.map(row => [
        row.at,
        HISTORY_KIND_META[row.kind].label,
        row.summary,
        HISTORY_RESULT_LABEL[row.result],
        row.actorName,
      ]),
    ];
    const csv = '\uFEFF' + exportRows.map(row => row.map(value => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-review-history-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    URL.revokeObjectURL(url);
    setMsg(`已导出 ${filteredHistory.length} 条已处理历史记录。`);
  }

  async function load(quiet = false) {
    if (!quiet) setLoading(true);
    // 其他队列四类就地取数（角色门控与原栏目一致：审批与防护命中仅超管，
    // 开盒与被藏动态所有管理员可见），按提交时间混进同一条待办列表。
    const [lv, sg, gm, rp, fb, ap, av, ct, ht, hp] = await Promise.all([
      supabase.from('love_wall_posts').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('song_posts').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('game_profiles').select('id, profile_id, game_name, rank, game_uid, status, created_at').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('reports').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      supabase.from('feedbacks').select('id, name, contact, content, kind, status, created_at, user_id, admin_note, handled_at').in('status', ['open', 'in_progress']).order('created_at', { ascending: true }).limit(100),
      supabase.from('appeals').select('*').eq('status', 'pending').order('created_at', { ascending: true }).limit(100),
      isSuper ? supabase.rpc('admin_sensitive_action_requests') : Promise.resolve({ data: [], error: null }),
      supabase.from('authorized_request_queue').select('*').in('status', ['selected', 'pending']).order('created_at', { ascending: true }).limit(100),
      isSuper ? supabase.from('moderation_hits').select('*').is('resolved_at', null).order('created_at', { ascending: true }).limit(100) : Promise.resolve({ data: [], error: null }),
      supabase.from('posts').select('id, author_id, content, section, created_at, moderation_status, hidden_reason, hidden_at').eq('moderation_status', 'hidden').order('created_at', { ascending: true }).limit(100),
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
    setApprovals(((av.data ?? []) as ApprovalRow[]).filter(x => x.status === 'pending'));
    setContacts((ct.data ?? []) as ContactRow[]);
    setHits((ht.data ?? []) as HitRow[]);
    setHiddenPosts((hp.data ?? []) as HiddenPostRow[]);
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
    ((ct.data ?? []) as ContactRow[]).forEach(x => ids.add(x.profile_id));
    ((ht.data ?? []) as HitRow[]).forEach(x => { if (x.author_id) ids.add(x.author_id); });
    ((hp.data ?? []) as HiddenPostRow[]).forEach(x => ids.add(x.author_id));
    if (ids.size) {
      const { data: dir } = await supabase.rpc('member_directory', { q: '', lim: 200, skip: 0 });
      const mp: Record<string, string> = {};
      ((dir ?? []) as any[]).forEach((x: any) => { if (ids.has(x.id)) mp[x.id] = x.display_name ?? x.username; });
      setNames(mp);
    } else setNames({});
    if (!quiet) setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...love.map((row, i) => ({ kind: 'love' as const, key: 'love-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...songs.map((row, i) => ({ kind: 'song' as const, key: 'song-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...games.map((row, i) => ({ kind: 'game' as const, key: 'game-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...reports.map((row, i) => ({ kind: 'report' as const, key: 'report-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...feedbacks.map((row, i) => ({ kind: 'feedback' as const, key: 'fb-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...appeals.map((row, i) => ({ kind: 'appeal' as const, key: 'appeal-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...approvals.map((row, i) => ({ kind: 'approval' as const, key: 'approval-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...contacts.map((row, i) => ({ kind: 'contact' as const, key: 'contact-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...hits.map((row, i) => ({ kind: 'hit' as const, key: 'hit-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...hiddenPosts.map((row, i) => ({ kind: 'hiddenPost' as const, key: 'hiddenPost-' + row.id, at: row.created_at, pos: i + 1, row })),
    ];
    all.sort((a, b) => a.at.localeCompare(b.at));
    return filter === 'all' ? all : all.filter(x => x.kind === filter);
  }, [love, songs, games, reports, feedbacks, appeals, approvals, contacts, hits, hiddenPosts, filter]);

  const counts: Record<'all' | Kind, number> = {
    all: love.length + songs.length + games.length + reports.length + feedbacks.length + appeals.length
      + approvals.length + contacts.length + hits.length + hiddenPosts.length,
    love: love.length, song: songs.length, game: games.length, report: reports.length, feedback: feedbacks.length, appeal: appeals.length,
    approval: approvals.length, contact: contacts.length, hit: hits.length, hiddenPost: hiddenPosts.length,
  };

  const selectedBatchable = items.filter(item => batchable(item) && selected.has(item.key));
  const selectedFeedback = items.filter(item => item.kind === 'feedback' && selected.has(item.key));
  const selectedAppeal = items.filter(item => item.kind === 'appeal' && selected.has(item.key));
  const selectableInView = items.filter(item => selectable(item));
  const selectAllKindLabel = (() => {
    if (filter !== 'all') return `全选本类（${KIND_META[filter].label}）`;
    const first = items.find(item => selectable(item) && selected.has(item.key))
      ?? items.find(item => selectable(item));
    return first ? `全选本类（${KIND_META[first.kind].label}）` : '全选本类';
  })();

  async function batchDecide(approve: boolean) {
    if (!selectedBatchable.length || batchBusy) return;
    const verb = approve ? '通过' : '驳回';
    if (!(await confirmDialog(`确认批量${verb}选中的 ${selectedBatchable.length} 条待办？反馈与申诉不在此批量范围内。`, { danger: !approve, confirmText: `确认批量${verb}` }))) return;
    // wo55-093 批量驳回统一理由：取批量栏理由框的值；未填理由时先用站内
    // 确认框问一次「不填理由直接批量驳回？」再执行；批量通过不读理由。
    const reason = approve ? '' : batchRejectReason.trim().slice(0, 500);
    if (!approve && !reason) {
      if (!(await confirmDialog('不填理由直接批量驳回？', { danger: true, confirmText: '直接批量驳回' }))) return;
    }
    setBatchBusy(true);
    let success = 0;
    const fails: { label: string; id: string | number; reason: string }[] = [];
    for (const item of selectedBatchable) {
      let error: unknown = null;
      if (item.kind === 'love') {
        ({ error } = await supabase.from('love_wall_posts').update({ status: approve ? 'published' : 'rejected', updated_at: new Date().toISOString() }).eq('id', item.row.id));
        // wo55-093 表白表没有理由字段，统一理由记进审计日志，不动状态流转。
        if (!error && !approve && reason) await alog('love_reject', { id: item.row.id, reason, batch: true });
      } else if (item.kind === 'song') {
        ({ error } = await supabase.from('song_posts').update({ status: approve ? 'published' : 'rejected', updated_at: new Date().toISOString() }).eq('id', item.row.id));
        // wo55-093 歌声表没有理由字段，统一理由记进审计日志，不动状态流转。
        if (!error && !approve && reason) await alog('song_reject', { id: item.row.id, reason, batch: true });
      } else if (item.kind === 'game') {
        ({ error } = await supabase.rpc('review_game_profile', { pid: item.row.profile_id, approve }));
        // wo55-093 段位 RPC 没有理由参数，统一理由随原有审计日志记下。
        if (!error) await alog(approve ? 'game_approve' : 'game_reject', { pid: item.row.profile_id, batch: true, ...(!approve && reason ? { reason } : {}) });
      } else if (item.kind === 'report') {
        // wo55-093 举报有 handle_note 字段（与单条驳回同字段），统一理由写进去。
        ({ error } = await supabase.from('reports').update({ status: approve ? 'done' : 'rejected', ...(!approve && reason ? { handle_note: reason } : {}), handled_at: new Date().toISOString() }).eq('id', item.row.id));
        if (!error) await alog('report_handle', { id: item.row.id, result: approve ? 'done' : 'rejected', batch: true, ...(!approve && reason ? { note: reason } : {}) });
      }
      if (error) fails.push({ label: KIND_META[item.kind].label, id: item.row.id, reason: adminErrorMessage(error) });
      else success++;
    }
    setBatchBusy(false);
    setSelected(new Set());
    // wo55-093 本次批量驳回用完的理由清空，避免下次误用到另一批条目。
    if (!approve) setBatchRejectReason('');
    await load(true);
    setMsg(`批量${verb}完成：成功 ${success} 条，失败 ${fails.length} 条。${!approve && reason ? '统一驳回理由已随本次批量驳回记录。' : ''}${failDetail(fails)}`);
  }

  // wo55-042 批量反馈：一次统一处理说明，逐条调 admin_update_feedback
  // 标记已处理；逐条失败不中断整批，结束报成功/失败数与失败明细。
  async function batchFeedback() {
    if (!selectedFeedback.length || batchBusy) return;
    const note = await promptDialog(`批量标记已处理：选中的 ${selectedFeedback.length} 条反馈将统一写入下面这条处理说明（可留空）。`, {
      placeholder: '统一处理说明（可留空，最多 500 字）', confirmText: '开始批量处理',
    });
    if (note === null) return;
    const cleanNote = note.trim().slice(0, 500) || undefined;
    setBatchBusy(true);
    let success = 0;
    const fails: { label: string; id: string | number; reason: string }[] = [];
    for (const item of selectedFeedback) {
      if (item.kind !== 'feedback') continue;
      const { error } = await supabase.rpc('admin_update_feedback', {
        p_feedback_id: item.row.id, p_status: 'done', p_admin_note: cleanNote,
      });
      if (error) fails.push({ label: '反馈', id: item.row.id, reason: adminErrorMessage(error) });
      else success++;
    }
    setBatchBusy(false);
    setSelected(new Set());
    await load(true);
    setMsg(`批量标记已处理完成：成功 ${success} 条，失败 ${fails.length} 条。${failDetail(fails)}`);
  }

  // wo55-043 批量申诉：一次统一回复，逐条调 admin_decide_appeal；纪律申诉
  // 非超管不能通过，跳过并在结果里注明。
  async function batchAppeal(approve: boolean) {
    if (!selectedAppeal.length || batchBusy) return;
    const verb = approve ? '通过' : '驳回';
    const reply = await promptDialog(`批量${verb}申诉：选中的 ${selectedAppeal.length} 条申诉将统一写入下面这条回复（申诉人可见，可留空）。`, {
      placeholder: '统一回复（可留空，最多 500 字）', confirmText: `开始批量${verb}`,
    });
    if (reply === null) return;
    const cleanReply = reply.trim().slice(0, 500) || undefined;
    setBatchBusy(true);
    let success = 0;
    const fails: { label: string; id: string | number; reason: string }[] = [];
    const skipped: { label: string; id: string | number; reason: string }[] = [];
    for (const item of selectedAppeal) {
      if (item.kind !== 'appeal') continue;
      if (approve && item.row.target_type === 'discipline' && !isSuper) {
        skipped.push({ label: '申诉', id: item.row.id, reason: '纪律申诉须超管通过，已跳过' });
        continue;
      }
      const { error } = await supabase.rpc('admin_decide_appeal', {
        p_id: item.row.id, p_approve: approve, p_reply: cleanReply,
      });
      if (error) fails.push({ label: '申诉', id: item.row.id, reason: adminErrorMessage(error) });
      else success++;
    }
    setBatchBusy(false);
    setSelected(new Set());
    await load(true);
    const skipText = skipped.length ? `\n跳过 ${skipped.length} 条：\n${skipped.slice(0, 10).map(s => `申诉#${s.id}：${s.reason}`).join('\n')}` : '';
    setMsg(`批量${verb}申诉完成：成功 ${success} 条，失败 ${fails.length} 条。${failDetail(fails)}${skipText}`);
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

  // wo55-044 审批就地处理：写法与 AdminApprovalCenter.decide 一致
  //（批准先确认、驳回须填 ≥3 字原因、本人不能处理自己的申请）。
  async function approvalDecide(item: ApprovalRow, approve: boolean) {
    if (busyKey) return;
    if (item.requester_id === me) {
      setMsg('这是你发起的申请，需要由另一位超级管理员处理；本人不能批准或拒绝自己的申请。');
      return;
    }
    let note = '';
    if (approve) {
      if (!(await confirmDialog(
        '批准后将立即执行「' + approvalActionLabel(item) + '」。请先核对申请人、对象和原因。此操作可能不可逆。',
        { danger: item.action_type === 'delete_member_account', confirmText: '批准并执行' },
      ))) return;
    } else {
      const value = await promptDialog('填写拒绝原因（至少 3 个字）', { placeholder: '说明拒绝原因' });
      if (!value || value.trim().length < 3) {
        setMsg('未处理：请填写至少 3 个字的拒绝原因。');
        return;
      }
      note = value.trim();
    }
    setBusyKey('approval-' + item.id);
    const { error } = await supabase.rpc('admin_decide_sensitive_action', {
      p_request_id: item.id, p_approve: approve, p_note: note,
    });
    setBusyKey(null);
    if (error) {
      const selfApproval = error.message.toLowerCase().includes('requester cannot approve their own request');
      setMsg(selfApproval
        ? '这是你发起的申请，需要由另一位超级管理员处理；本人不能批准或拒绝自己的申请。'
        : (approve ? '审批执行失败：' : '拒绝申请失败：') + adminErrorMessage(error));
      return;
    }
    setMsg(approve ? '审批通过，操作已由数据库执行。' : '已拒绝该审批申请。');
    await load(true);
  }

  // wo55-045 开盒就地处理：写法与 AdminAuthorizedRequests.resolve 一致
  //（先填备注、再二次确认；新签名不存在时退回旧签名并如实告知备注未存）。
  async function contactResolve(item: ContactRow, found: boolean) {
    if (busyKey) return;
    const note = await promptDialog(found ? '标记为已完成，可留备注（申请人可见的处理说明）：' : '标记为未找到并通知申请人、递补下一位，可留备注：', {
      placeholder: '备注（可留空）', confirmText: '下一步',
    });
    if (note === null) return;
    const prompt = found ? '确认将这项申请标记为已完成？' : '确认标记为未找到，并通知申请人、递补下一位？';
    if (!(await confirmDialog(prompt, { danger: !found, confirmText: found ? '确认完成' : '确认未找到' }))) return;
    setBusyKey('contact-' + item.id);
    const trimmedNote = note.trim().slice(0, 500) || null;
    let result = await (supabase as any).rpc('admin_resolve_authorized_request', {
      p_request_id: item.id, p_found: found, p_note: trimmedNote,
    });
    let noteDropped = false;
    if (result.error && isMissingFunctionError(result.error)) {
      noteDropped = trimmedNote !== null;
      result = await (supabase as any).rpc('admin_resolve_authorized_request', {
        p_request_id: item.id, p_found: found,
      });
    }
    const { data, error } = result;
    setBusyKey(null);
    if (error) { setMsg('处理失败：' + adminErrorMessage(error)); return; }
    setMsg(((data as any)?.message || (found ? '申请已完成。' : '已标记未找到并处理递补。'))
      + (noteDropped ? '（备注未保存：数据库迁移尚未执行，请执行迁移后重新备注。）' : ''));
    await load(true);
  }

  // wo55-046 防护命中就地处理：写法与 AdminSecurityCenter 一致（放行恢复
  // 走 admin_moderate_content，其余只标记已解决并记审计）。
  async function hitRestore(hit: HitRow) {
    if (busyKey || !hit.source_id) return;
    if (!(await confirmDialog('放行恢复这条内容？恢复后其他同学可以重新看到。', { confirmText: '确认放行' }))) return;
    setBusyKey('hit-' + hit.id);
    const { error } = await supabase.rpc('admin_moderate_content', {
      p_kind: hit.source_kind, p_id: hit.source_id, p_action: 'restore',
    });
    setBusyKey(null);
    if (error) { setMsg('放行失败：' + adminErrorMessage(error)); return; }
    setMsg('已放行恢复，该条命中记录已标记解决。');
    await load(true);
  }
  async function hitMarkHandled(hit: HitRow) {
    if (busyKey) return;
    setBusyKey('hit-' + hit.id);
    const { error } = await supabase.from('moderation_hits')
      .update({ resolved_at: new Date().toISOString(), resolved_by: me })
      .eq('id', hit.id);
    setBusyKey(null);
    if (error) { setMsg('标记失败：' + adminErrorMessage(error)); return; }
    await alog('moderation_hit_handled', { hitId: hit.id, kind: hit.source_kind, action: hit.action });
    setMsg('已标记为已处理。');
    await load(true);
  }

  // wo55-047 被自动藏起的动态就地处理：恢复走 Moderate.restoreModerated
  // 的 admin_moderate_content，彻底删除走 Moderate.delPost 的双重确认。
  async function hiddenPostRestore(post: HiddenPostRow) {
    if (busyKey) return;
    if (!(await confirmDialog('恢复显示这条内容？恢复后其他同学可以重新看到，相关命中记录会标记为已解决。', { confirmText: '确认恢复' }))) return;
    setBusyKey('hiddenPost-' + post.id);
    const { error } = await supabase.rpc('admin_moderate_content', { p_kind: 'post', p_id: String(post.id), p_action: 'restore' });
    setBusyKey(null);
    if (error) { setMsg('失败：' + adminErrorMessage(error)); return; }
    setMsg('已恢复显示。');
    await load(true);
  }
  async function hiddenPostDelete(post: HiddenPostRow) {
    if (busyKey) return;
    if (!(await confirmDialog('彻底删除这条帖子？不可恢复！', { danger: true, confirmText: '确认彻底删除' }))) return;
    if (!(await confirmDialog('再次确认：真的彻底删除吗？', { danger: true, confirmText: '确认彻底删除' }))) return;
    setBusyKey('hiddenPost-' + post.id);
    const { error } = await supabase.from('posts').delete().eq('id', post.id);
    setBusyKey(null);
    if (error) { setMsg('失败：' + adminErrorMessage(error)); return; }
    await alog('post_delete', { id: post.id });
    setMsg('帖子已彻底删除。');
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
          <button className="mini ghost" disabled={loading} onClick={() => { void load(); }}>{loading ? '加载中…' : '刷新'}</button>
        </div>
        <p style={{ ...mut, margin: '6px 0 0' }}>
          表白、歌声、段位、举报、反馈、申诉、审批、开盒、防护命中、被藏动态的待办都在这里，按提交时间从早到晚排，在一处审完。
          {counts.all > 0 ? ` 当前共 ${counts.all} 件待办。` : ' 当前没有待办。'}
          已处理的历史仍在各原栏目里查看，下方「已处理历史」区也可按类型、结果与执行人筛选查看，还能导出 CSV。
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

      {selectableInView.length > 0 && (
        <div className="rv-batchbar">
          <span>
            {selectedBatchable.length + selectedFeedback.length + selectedAppeal.length > 0
              ? <>已选 <strong>{selectedBatchable.length + selectedFeedback.length + selectedAppeal.length}</strong> 条可批量处理的待办
                  {selectedBatchable.length > 0 && `（表白 / 歌声 / 段位 / 举报 ${selectedBatchable.length}）`}
                  {selectedFeedback.length > 0 && `（反馈 ${selectedFeedback.length}）`}
                  {selectedAppeal.length > 0 && `（申诉 ${selectedAppeal.length}）`}</>
              : '批量处理：勾选条目，或点「全选本页」/「全选本类」。审批、开盒、防护、藏帖须逐条处理。'}
          </span>
          <span className="rv-batch-actions">
            <button className="mini ghost" disabled={batchBusy} onClick={() => selectAllKind()}>{selectAllKindLabel}</button>
            <button className="mini ghost" disabled={batchBusy} onClick={() => selectAllPage()}>全选本页</button>
            {selectedBatchable.length > 0 && (
              <>
                <button className="mini" disabled={batchBusy} onClick={() => void batchDecide(true)}>
                  {batchBusy ? '处理中…' : '批量通过'}
                </button>
                <button className="mini ghost" disabled={batchBusy} onClick={() => void batchDecide(false)}>
                  {batchBusy ? '处理中…' : '批量驳回'}
                </button>
              </>
            )}
            {selectedFeedback.length > 0 && (
              <button className="mini" disabled={batchBusy} onClick={() => void batchFeedback()}>
                {batchBusy ? '处理中…' : '批量标记已处理'}
              </button>
            )}
            {selectedAppeal.length > 0 && (
              <>
                <button className="mini" disabled={batchBusy} onClick={() => void batchAppeal(true)}>
                  {batchBusy ? '处理中…' : '批量通过申诉'}
                </button>
                <button className="mini ghost" disabled={batchBusy} onClick={() => void batchAppeal(false)}>
                  {batchBusy ? '处理中…' : '批量驳回申诉'}
                </button>
              </>
            )}
            {(selectedBatchable.length + selectedFeedback.length + selectedAppeal.length) > 0 && (
              <button className="mini ghost" disabled={batchBusy} onClick={() => setSelected(new Set())}>清空选择</button>
            )}
          </span>
          {/* wo55-091 / wo55-093 批量驳回统一理由 + 快捷回复模板：只在选了
              表白 / 歌声 / 段位 / 举报可批量驳回的条目时出现；批量通过不读它。 */}
          {selectedBatchable.length > 0 && (
            <div style={{ flexBasis: '100%' }}>
              <label style={{ display: 'block', fontSize: 11.5, color: '#aeb7d4', margin: '2px 0 5px' }}>
                批量驳回理由（将应用到本次批量驳回的全部 {selectedBatchable.length} 条，可留空）
              </label>
              <textarea
                value={batchRejectReason}
                onChange={e => setBatchRejectReason(e.target.value.slice(0, 500))}
                rows={2}
                maxLength={500}
                disabled={batchBusy}
                placeholder="批量驳回时统一填写的理由，例如：内容不合规请修改后重投"
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
              <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 6, alignItems: 'center' }}>
                <span style={{ fontSize: 12 }}>快捷回复：</span>
                {allReplyTemplates.map(t => (
                  <button key={t.id} type="button" className="mini ghost" disabled={batchBusy}
                    title={t.text} onClick={() => applyReplyTemplate(t.text)}>
                    {t.name}
                  </button>
                ))}
                <button type="button" className="mini ghost" disabled={batchBusy}
                  onClick={() => setReplyTemplateManageOpen(v => !v)}>
                  {replyTemplateManageOpen ? '收起模板管理' : '管理模板'}
                </button>
              </div>
              {/* wo55-092 模板管理：新增自定义模板（站内输入框起名 + 写内容，
                  不用 prompt）、删除自定义模板（站内确认）；内置模板不可删。 */}
              {replyTemplateManageOpen && (
                <div style={{ marginTop: 8, padding: '10px 12px', borderRadius: 10, background: '#faf7ef', border: '1px solid #efe6d2' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>快捷回复模板管理</div>
                  <div style={{ ...mut, marginTop: 3 }}>内置 4 条不可删；自定义模板只存在这台设备（localStorage）。</div>
                  {customReplyTemplates.length === 0 ? (
                    <div style={{ ...mut, marginTop: 8 }}>还没有自定义模板，在下面新增一条。</div>
                  ) : customReplyTemplates.map(t => (
                    <div key={t.id} className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'center', padding: '7px 0', borderTop: '1px solid #efe6d2' }}>
                      <div style={{ minWidth: 0, flex: 1, fontSize: 13 }}>
                        <b>{t.name}</b>
                        <span style={mut}> · {t.text}</span>
                      </div>
                      <button type="button" className="mini danger" disabled={batchBusy} onClick={() => void deleteCustomReplyTemplate(t.id)}>删除</button>
                    </div>
                  ))}
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    <input
                      value={newTemplateName}
                      onChange={e => setNewTemplateName(e.target.value.slice(0, 20))}
                      maxLength={20}
                      placeholder="模板名称（最多 20 字）"
                      style={{ flex: '0 1 150px' }}
                    />
                    <input
                      value={newTemplateText}
                      onChange={e => setNewTemplateText(e.target.value.slice(0, 200))}
                      maxLength={200}
                      placeholder="模板内容（最多 200 字）"
                      style={{ flex: '1 1 220px' }}
                    />
                    <button type="button" className="mini" disabled={batchBusy} onClick={() => addCustomReplyTemplate()}>新增模板</button>
                  </div>
                </div>
              )}
            </div>
          )}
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
            {selectable(item) && (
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
                    <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 10, background: '#fafafa', border: '1px solid #f0f0f0' }}>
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

            {item.kind === 'approval' && (() => {
              const a = item.row;
              const expiringSoon = new Date(a.expires_at).getTime() - Date.now() < 24 * 3600 * 1000;
              return (
                <>
                  <div style={{ fontSize: 13.5, marginTop: 7 }}>
                    <b>{approvalActionLabel(a)}</b>
                    <span style={mut}> · 目标 {a.target_name} · 申请人 {a.requester_name}</span>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 3 }}>原因：{a.reason}</div>
                  <div style={mut}>到期：{new Date(a.expires_at).toLocaleString()}{expiringSoon ? '（24 小时内过期，请尽快处理）' : ''}</div>
                  {a.requester_id === me && <div style={{ ...mut, marginTop: 4 }}>这是你发起的申请，需要由另一位超级管理员处理。</div>}
                  <div style={rowBtn}>
                    <button className="mini" disabled={busy || a.requester_id === me} onClick={() => void approvalDecide(a, true)}>
                      {busy ? '处理中…' : '批准并执行'}
                    </button>
                    <button className="mini danger" disabled={busy || a.requester_id === me} onClick={() => void approvalDecide(a, false)}>拒绝申请</button>
                  </div>
                </>
              );
            })()}

            {item.kind === 'contact' && (() => {
              const c = item.row;
              return (
                <>
                  <div style={{ fontSize: 13.5, marginTop: 7 }}>
                    <b>{c.request_type}</b>
                    <span style={mut}> · {CONTACT_STATUS_LABEL[c.status] ?? c.status} · 申请人 {nameOf(c.profile_id)}{c.contact ? ` · ${c.contact}` : ''}</span>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 3, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.description}</div>
                  <div style={mut}>申请日期：{c.request_date}{c.resolution_note ? ` · 处理备注：${c.resolution_note}` : ''}</div>
                  <div style={rowBtn}>
                    <button className="mini" disabled={busy} onClick={() => void contactResolve(c, true)}>{busy ? '处理中…' : '标记完成'}</button>
                    <button className="mini ghost" disabled={busy} onClick={() => void contactResolve(c, false)}>未找到 / 递补</button>
                  </div>
                </>
              );
            })()}

            {item.kind === 'hit' && (() => {
              const hit = item.row;
              const canRestore = (hit.action === 'hidden' || hit.action === 'rate_limited') && !!hit.source_id;
              return (
                <>
                  <div style={{ fontSize: 13.5, marginTop: 7 }}>
                    <b>{HIT_KIND_LABEL[hit.source_kind] ?? hit.source_kind} · {HIT_ACTION_LABEL[hit.action] ?? hit.action}</b>
                    <span style={mut}> · 待处理</span>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 3 }}>
                    {hit.author_id ? nameOf(hit.author_id) : '未知作者'}
                    {hit.matched_word ? ` · 命中词「${hit.matched_word}」` : ''}
                    {hit.action === 'rate_limited' ? ' · 连发限流' : ''}
                  </div>
                  <div style={rowBtn}>
                    {canRestore
                      ? <button className="mini" disabled={busy} onClick={() => void hitRestore(hit)}>{busy ? '处理中…' : '放行恢复'}</button>
                      : <button className="mini ghost" disabled={busy} onClick={() => void hitMarkHandled(hit)}>{busy ? '处理中…' : '标记已处理'}</button>}
                  </div>
                </>
              );
            })()}

            {item.kind === 'hiddenPost' && (() => {
              const p = item.row;
              return (
                <>
                  <div style={{ fontSize: 13.5, marginTop: 7 }}>
                    <b>{p.section === 'daily' ? '日常' : '动态'}</b> #{p.id}
                    <span style={mut}> · 作者 {nameOf(p.author_id)}{p.hidden_at ? ` · 藏于 ${timeAgo(p.hidden_at)}` : ''}</span>
                  </div>
                  <div style={{ fontSize: 13, marginTop: 3, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{(p.content || '').slice(0, 200)}</div>
                  {p.hidden_reason && <div style={{ ...mut, marginTop: 3 }}>被藏原因：{p.hidden_reason}</div>}
                  <div style={rowBtn}>
                    <button className="mini" disabled={busy} onClick={() => void hiddenPostRestore(p)}>{busy ? '处理中…' : '恢复显示'}</button>
                    <button className="mini danger" disabled={busy} onClick={() => void hiddenPostDelete(p)}>彻底删除</button>
                  </div>
                </>
              );
            })()}
          </div>
        );
      })}

      {/* wo55-100/101/102 已处理历史：按类型、处理结果、执行人筛选，可导出 CSV。 */}
      <div style={card}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h3 style={{ ...h3, margin: 0 }}>已处理历史</h3>
          {historyLoaded && <button className="mini ghost" disabled={historyLoading} onClick={() => void loadHistory()}>{historyLoading ? '加载中…' : '刷新历史'}</button>}
        </div>
        <p style={{ ...mut, margin: '6px 0 0' }}>
          表白、歌声、段位、举报、反馈、申诉六类的已处理记录（各取最近 {HISTORY_LIMIT} 条）。
          表白与歌声表没有记录执行人的字段，执行人显示「未记录」。
        </p>
        {!historyLoaded ? (
          <div style={{ marginTop: 10 }}>
            <button className="mini" disabled={historyLoading} onClick={() => void loadHistory()}>
              {historyLoading ? '加载中…' : '加载已处理历史'}
            </button>
          </div>
        ) : (
          <>
            <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              {HISTORY_KIND_FILTERS.map(([k, label]) => (
                <button key={k} className={'mini' + (historyKind === k ? '' : ' ghost')} onClick={() => setHistoryKind(k)}>{label}</button>
              ))}
            </div>
            <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {HISTORY_RESULT_FILTERS.map(([k, label]) => (
                <button key={k} className={'mini' + (historyResult === k ? '' : ' ghost')} onClick={() => setHistoryResult(k)}>{label}</button>
              ))}
            </div>
            <div className="admin-pro-actions-row" style={{ marginTop: 8 }}>
              <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5 }}>执行人</span>
              <OptionSheet title="执行人" value={historyActor}
                options={[{ value: 'all', label: '全部执行人' }, ...historyActors]}
                onChange={setHistoryActor}
                buttonText={historyActor === 'all' ? '全部执行人' : historyActors.find(a => a.value === historyActor)?.label ?? '全部执行人'}
                buttonStyle={{ minHeight: 36 }} />
              <button type="button" className="mini" disabled={!filteredHistory.length} onClick={() => exportHistoryCsv()}>导出历史 CSV</button>
            </div>
            <p style={{ ...mut, margin: '8px 0 0' }}>
              共 {historyRows.length} 条历史 · 当前筛选 {filteredHistory.length} 条
              {filteredHistory.length > HISTORY_SHOW_LIMIT ? `（仅显示前 ${HISTORY_SHOW_LIMIT} 条，导出为全部筛选结果）` : ''}。
            </p>
            {filteredHistory.length === 0 ? (
              <p style={{ ...mut, marginTop: 10 }}>当前筛选没有已处理历史。</p>
            ) : filteredHistory.slice(0, HISTORY_SHOW_LIMIT).map(row => {
              const meta = HISTORY_KIND_META[row.kind];
              return (
                <div key={row.key} className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'flex-start', padding: '9px 0', borderTop: '1px solid #edf1f3' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: meta.color, background: meta.bg, borderRadius: 999, padding: '2px 9px', marginRight: 6 }}>{meta.label}</span>
                      <b>{HISTORY_RESULT_LABEL[row.result]}</b>
                    </div>
                    <div style={{ fontSize: 13, marginTop: 3, overflowWrap: 'anywhere' }}>{row.summary}</div>
                    <div style={mut}>{new Date(row.at).toLocaleString()} · 执行人：{row.actorName}</div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>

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
