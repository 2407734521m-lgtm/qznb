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
  | { kind: 'report'; key: string; at: string; pos: number; row: ReportRow; handled: boolean }
  | { kind: 'feedback'; key: string; at: string; pos: number; row: FbRow }
  | { kind: 'appeal'; key: string; at: string; pos: number; row: AppealRow; handled: boolean }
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
// wo55-265 举报处理常用理由快捷 chips（5 个，见举报卡片内的理由输入框上方）。
const REPORT_QUICK_REASONS = ['辱骂他人', '刷屏', '广告引流', '色情低俗', '人身攻击'];
// wo55-318 举报处理「同时禁言」时长选项：与 AdminMemberModeration 的
// DURATION_OPTIONS / AdminAccountManagement 的 BATCH_MUTE_DURATION_OPTIONS
// 同值同文案（1/24/72/168 小时/长期），只做社区禁言一种类型，不放宽权限。
const REPORT_MUTE_DURATION_OPTIONS = [
  { value: '1', label: '1 小时' },
  { value: '24', label: '24 小时' },
  { value: '72', label: '3 天' },
  { value: '168', label: '7 天' },
  { value: 'unlimited', label: '长期，直到手动解除' },
] as const;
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
  // wo55-137 举报目标类型筛选：只在当前筛选为举报时出现，从当前举报
  // 列表的 target_type 值派生；切换种类筛选时回到全部。
  const [reportTargetFilter, setReportTargetFilter] = useState<string>('all');
  // wo55-154 举报按处理结果筛选：待办队列默认只含待处理举报；切到已处理/
  // 已驳回/全部时读另外拉取的 handledReports（最近 100 条已处理记录，
  // 只读展示，不进待办计数、不进批量）。status 真实值：pending/done/rejected。
  const [handledReports, setHandledReports] = useState<ReportRow[]>([]);
  const [reportOutcomeFilter, setReportOutcomeFilter] = useState<'all' | 'pending' | 'done' | 'rejected'>('pending');
  // wo55-155 申诉按状态筛选：与举报同理，handledAppeals 是最近 100 条已
  // 处理申诉（approved/rejected），只读展示。status 真实值：pending/approved/rejected。
  const [handledAppeals, setHandledAppeals] = useState<AppealRow[]>([]);
  const [appealStatusFilter, setAppealStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  // wo55-193 申诉按提交时间排序切换：只在申诉视图生效，覆盖全局待办
  // 排序（wo55-139）；默认最早提交在前（提交时间升序），点按切到最新在前。
  const [appealSortNewestFirst, setAppealSortNewestFirst] = useState(false);
  // wo55-303 申诉按等待时长排序切换：只在申诉视图生效；等待时长 = 现在 −
  // 提交时间（created_at），与提交时间升/降序单调等价，故与 wo55-193 提交
  // 时间排序同向：最长在前 = 最早提交在前，最短在前 = 最新提交在前。本项
  // 是独立切换（自己的 state 与按钮），点按时同步 wo55-193 的 state，
  // 两处按钮的文案永不打架；已处理申诉也按现在 − 提交时间，不用
  // handled_at 口径（与 wo55-226/288 的处理时长口径不同）。
  const [appealWaitSort, setAppealWaitSort] = useState<'longest' | 'shortest'>('longest');
  // wo55-139 待办按等待时长排序：默认最久等待在前（现有 at 升序），
  // 切到最新在前时整队按 at 降序重排；批量栏与计数不受影响。
  const [waitSortNewestFirst, setWaitSortNewestFirst] = useState(false);
  // wo55-224 举报按举报原因长度筛选：短（<30 字）/ 中（30–100 字）/ 长（>100 字）/
  // 全部；只在举报视图出现，与 wo55-137/154/175 叠加。
  const [reportReasonLengthFilter, setReportReasonLengthFilter] = useState<'all' | 'short' | 'medium' | 'long'>('all');
  // wo55-225 已处理举报按处理时长排序：默认最长在前，点按切到最短在前；
  // 只在已处理举报视图生效（待处理没有 handled_at，无时长可排）。
  const [reportDurationSort, setReportDurationSort] = useState<'longest' | 'shortest'>('longest');
  // wo55-173 只看超期待办：只显示等待超过 24 小时的待办（按 at 字段算
  // 等待时长）；本页没有分页逻辑（各队列各取 100 条直接全列），切换时无
  // 页码可回，第 1 页的要求不适用。
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  // wo55-264 待办按等待时长分档筛选：'all' / 'lt1'（<1小时）/ '1to24'
  // （1–24小时）/ 'gt24'（>24小时）；等待时长复用现有 waitHours 口径
  // （提交时间 at 到现在，取整小时；<1小时即 0 小时，1–24小时即 1–23 小时，
  // >24小时即 ≥24 小时，与 wo55-173 超期口径一致）；与种类/目标类型/
  // 超期/排序等现有筛选叠加；换种类筛选时回到全部。
  const [waitBucketFilter, setWaitBucketFilter] = useState<'all' | 'lt1' | '1to24' | 'gt24'>('all');
  // wo55-287 待处理积压（等待超过 72 小时）筛选开关：点「超期积压」统计卡
  // 切换；与只看超期（wo55-173，>24 小时）/ 等待分档（wo55-264）是不同
  // 口径，互斥：打开时清掉只看超期与等待分档，避免叠加筛空。
  const [onlyBacklog72, setOnlyBacklog72] = useState(false);
  // wo55-288 申诉按等待时长分档筛选：'all' / 'lt24'（<24小时）/ '24to72'
  // （24–72小时）/ 'gt72'（>72小时）；只在申诉视图出现；等待时长复用
  // wo55-226 口径（已处理用 handled_at − created_at，未处理用现在 −
  // created_at）；与申诉状态/申请人/全局等待分档筛选叠加；换种类筛选时回到全部。
  const [appealWaitBucket, setAppealWaitBucket] = useState<'all' | 'lt24' | '24to72' | 'gt72'>('all');
  // wo55-265 举报处理「常用理由」快捷填入：单条举报处理原来走 promptDialog
  // （reportHandle 里「驳回原因（可选）」），本页没有行内举报处理理由框，
  // 故给每条未处理举报加一行内理由输入框（见举报卡片内），上方放 5 个快捷
  // chips；点选即把该理由覆盖填入理由框（覆盖，不追加）；驳回时优先用框里
  // 理由，框空才走原 promptDialog；通过不读理由框，不动通过逻辑、不动申诉侧。
  const [reportReasonDrafts, setReportReasonDrafts] = useState<Record<number, string>>({});
  // wo55-318 举报处理「同时禁言被举报作者」：每条未处理举报一个勾选项，
  // 勾选后随本次举报处理一起执行社区禁言；作者 id 取举报目标的作者字段——
  // reports 表本身没有作者字段，作者靠已有 admin_appeal_target RPC 现查
  // 现取（post/comment/love/song/album_photo/timeline/wish/capsule 八类回
  // author_id，不新造 RPC）；目标已删/类型不支持时查不到作者，勾选项禁用
  // 并在卡片里写清原因。禁言复用站内既有禁言逻辑：同一
  // admin_apply_member_moderation RPC（见 AdminMemberModeration 单人禁言），
  // 类型固定 community_mute，时长取上方的 REPORT_MUTE_DURATION_OPTIONS，
  // 原因至少 8 字（服务端 check 约束，见迁移
  // 20261101013800_member_discipline_moderation.sql），默认取「举报成立：」
  // + 举报原因，可再改；权限由该 RPC 服务端判定，不另放宽。
  // reportTargetAuthors：undefined=尚未查询，null=已查但无作者，对象=已查到。
  const [reportMuteChecked, setReportMuteChecked] = useState<Record<number, boolean>>({});
  const [reportMuteDurations, setReportMuteDurations] = useState<Record<number, string>>({});
  const [reportMuteReasons, setReportMuteReasons] = useState<Record<number, string>>({});
  const [reportTargetAuthors, setReportTargetAuthors] = useState<Record<number, { id: string; name: string } | null>>({});
  const [reportAuthorBusy, setReportAuthorBusy] = useState<Record<number, boolean>>({});
  // wo55-332 已处理举报按处理时长分档筛选：'all' / 'lt1'（<1小时）/
  // '1to24'（1–24小时）/ 'gt24'（>24小时）；时长取 wo55-225 的
  // handleDurationMs（handled_at − created_at）；无时长数据的记录
  // （无 handled_at 或时间非法）只在「全部」里出现，分档时不计入、不显示；
  // 只在已处理举报视图出现，与类型/结果/执行人筛选叠加；换种类筛选时回到全部。
  const [reportDurationBucket, setReportDurationBucket] = useState<'all' | 'lt1' | '1to24' | 'gt24'>('all');
  // wo55-175 按举报人/申请人筛选：'all'、人员 id，或 '__unknown__'（无
  // 举报人的匿名举报）；只在举报/申诉视图出现，换种类筛选时回到全部。
  const [personFilter, setPersonFilter] = useState('all');
  // wo55-248 待办队列按目标类型筛选：'all' = 全部目标类型；只在全部待办
  // 视图出现，类型取待办里举报/申诉已有的 target_type；换种类筛选时回到全部。
  const [todoTargetFilter, setTodoTargetFilter] = useState<string>('all');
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
  // wo55-154/155 已处理记录（handled）只读展示，不进批量。
  const batchable = (item: Item) => item.kind === 'love' || item.kind === 'song' || item.kind === 'game' || (item.kind === 'report' && !item.handled);
  // 反馈与申诉也可勾选进批量（走各自的批量入口），其余四类只可逐条处理。
  const selectable = (item: Item) => batchable(item) || item.kind === 'feedback' || (item.kind === 'appeal' && !item.handled);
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

  async function load(quiet = false) {
    if (!quiet) setLoading(true);
    // 其他队列四类就地取数（角色门控与原栏目一致：审批与防护命中仅超管，
    // 开盒与被藏动态所有管理员可见），按提交时间混进同一条待办列表。
    const [lv, sg, gm, rp, fb, ap, av, ct, ht, hp, hr, ha] = await Promise.all([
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
      // wo55-154/155 已处理记录：只供处理结果/申诉状态筛选时只读展示，
      // 不进待办队列；按处理时间倒序取最近 100 条。
      supabase.from('reports').select('*').in('status', ['done', 'rejected']).order('handled_at', { ascending: false, nullsFirst: false }).limit(100),
      supabase.from('appeals').select('*').in('status', ['approved', 'rejected']).order('handled_at', { ascending: false, nullsFirst: false }).limit(100),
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
    setHandledReports((hr.data ?? []) as ReportRow[]);
    setHandledAppeals((ha.data ?? []) as AppealRow[]);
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
    ((rp.data ?? []) as ReportRow[]).forEach(x => { if (x.reporter_id) ids.add(x.reporter_id); if (x.handled_by) ids.add(x.handled_by); });
    // wo55-302 举报导出「处理人」列要显示 handled_by 的名字：已处理举报
    // （handledReports）的处理人 id 也收进人名查询，避免导出时只剩 id 前 8 位。
    ((hr.data ?? []) as ReportRow[]).forEach(x => { if (x.reporter_id) ids.add(x.reporter_id); if (x.handled_by) ids.add(x.handled_by); });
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

  // wo55-154 举报按处理结果取数：种类筛选不是举报（或全部待办）时只取待
  // 处理举报；切到举报时按处理结果 chips 取数，全部 = 待处理 + 已处理。
  const reportRowsInView = useMemo(() => {
    if (filter !== 'report' || reportOutcomeFilter === 'pending') {
      return reports.map(row => ({ row, handled: false }));
    }
    if (reportOutcomeFilter === 'all') {
      return [
        ...reports.map(row => ({ row, handled: false })),
        ...handledReports.map(row => ({ row, handled: true })),
      ];
    }
    return handledReports.filter(r => r.status === reportOutcomeFilter).map(row => ({ row, handled: true }));
  }, [filter, reports, handledReports, reportOutcomeFilter]);
  // wo55-155 申诉按状态取数：与举报同理。
  const appealRowsInView = useMemo(() => {
    if (filter !== 'appeal' || appealStatusFilter === 'pending') {
      return appeals.map(row => ({ row, handled: false }));
    }
    if (appealStatusFilter === 'all') {
      return [
        ...appeals.map(row => ({ row, handled: false })),
        ...handledAppeals.map(row => ({ row, handled: true })),
      ];
    }
    return handledAppeals.filter(a => a.status === appealStatusFilter).map(row => ({ row, handled: true }));
  }, [filter, appeals, handledAppeals, appealStatusFilter]);
  // wo55-154/155 处理结果与申诉状态计数（已处理只取最近 100 条，计数即该范围内的条数）。
  const reportOutcomeCounts = useMemo(() => ({
    pending: reports.length,
    done: handledReports.filter(r => r.status === 'done').length,
    rejected: handledReports.filter(r => r.status === 'rejected').length,
  }), [reports, handledReports]);
  const appealStatusCounts = useMemo(() => ({
    pending: appeals.length,
    approved: handledAppeals.filter(a => a.status === 'approved').length,
    rejected: handledAppeals.filter(a => a.status === 'rejected').length,
  }), [appeals, handledAppeals]);

  // wo55-173/174 等待时长（小时）：按 at 到现在的小时数取整；未满 1 小
  // 时为 0；超过 24 小时即超期。
  function waitHours(at: string): number {
    return Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 3600000));
  }
  // wo55-224 举报原因长度分档：短 <30 字 / 中 30–100 字 / 长 >100 字。
  function reasonLengthBucket(reason: string | null | undefined): 'short' | 'medium' | 'long' {
    const len = (reason || '').length;
    if (len < 30) return 'short';
    if (len <= 100) return 'medium';
    return 'long';
  }
  // wo55-225 处理时长（毫秒）：handled_at − created_at；无 handled_at
  // 或时间非法时返回 null，不编造。
  function handleDurationMs(createdAt: string, handledAt: string | null | undefined): number | null {
    if (!handledAt) return null;
    const ms = new Date(handledAt).getTime() - new Date(createdAt).getTime();
    if (!Number.isFinite(ms) || ms < 0) return null;
    return ms;
  }
  // wo55-225 处理时长文案：<1 小时显示 X 分钟，<48 小时显示 X 小时，否则 X 天。
  function handleDurationText(createdAt: string, handledAt: string | null | undefined): string | null {
    const ms = handleDurationMs(createdAt, handledAt);
    if (ms === null) return null;
    const minutes = Math.floor(ms / 60000);
    if (minutes < 60) return `${minutes} 分钟`;
    const hours = Math.floor(ms / 3600000);
    if (hours < 48) return `${hours} 小时`;
    return `${Math.floor(hours / 24)} 天`;
  }
  // wo55-226 申诉等待时长（小时）：已处理用 handled_at − created_at，未处理
  // 用现在 − created_at，保留 1 位小数。
  function appealWaitHours(a: AppealRow): string {
    const end = a.handled_at ? new Date(a.handled_at).getTime() : Date.now();
    const ms = end - new Date(a.created_at).getTime();
    return (Math.max(0, ms) / 3600000).toFixed(1);
  }
  // wo55-288 申诉等待时长（小时，数值版）：与 appealWaitHours 同一口径，
  // 供分档筛选与计数用；提交/处理时间非法时返回 NaN（调用方排除，不编造）。
  function appealWaitHoursNum(a: AppealRow): number {
    const end = a.handled_at ? new Date(a.handled_at).getTime() : Date.now();
    const ms = end - new Date(a.created_at).getTime();
    return Number.isFinite(ms) ? Math.max(0, ms) / 3600000 : NaN;
  }
  // wo55-289 举报等待时长（小时）：提交时间到现在，保留 1 位小数；提交
  // 时间非法或在未来（负值脏数据）时返回 ''，导出时留空，不编造。
  function reportWaitHours(r: ReportRow): string {
    const ms = Date.now() - new Date(r.created_at).getTime();
    if (!Number.isFinite(ms) || ms < 0) return '';
    return (ms / 3600000).toFixed(1);
  }
  function isOverdueItem(item: Item): boolean {
    return waitHours(item.at) >= 24;
  }
  // wo55-175 人员显示名：names 里查到的显示名优先，取不到用 ID 前 8 位。
  function personDisplayName(id: string): string {
    const n = names[id];
    return n && n !== '…' ? n : id.slice(0, 8);
  }

  // wo55-173 超期过滤前的基础列表（wo55-175 的人员筛选也在这里做，
  // 与 wo55-137 目标类型筛选同口径：只筛对应种类，其他种类不受影响）。
  const preOverdueItems = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...love.map((row, i) => ({ kind: 'love' as const, key: 'love-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...songs.map((row, i) => ({ kind: 'song' as const, key: 'song-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...games.map((row, i) => ({ kind: 'game' as const, key: 'game-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...reportRowsInView.map(({ row, handled }, i) => ({ kind: 'report' as const, key: 'report-' + row.id, at: row.created_at, pos: i + 1, row, handled })),
      ...feedbacks.map((row, i) => ({ kind: 'feedback' as const, key: 'fb-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...appealRowsInView.map(({ row, handled }, i) => ({ kind: 'appeal' as const, key: 'appeal-' + row.id, at: row.created_at, pos: i + 1, row, handled })),
      ...approvals.map((row, i) => ({ kind: 'approval' as const, key: 'approval-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...contacts.map((row, i) => ({ kind: 'contact' as const, key: 'contact-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...hits.map((row, i) => ({ kind: 'hit' as const, key: 'hit-' + row.id, at: row.created_at, pos: i + 1, row })),
      ...hiddenPosts.map((row, i) => ({ kind: 'hiddenPost' as const, key: 'hiddenPost-' + row.id, at: row.created_at, pos: i + 1, row })),
    ];
    // wo55-139 默认最久等待在前（at 升序），切到最新在前时整队按 at 降序重排。
    // wo55-193 申诉视图用自己的提交时间排序（默认最早在前），覆盖全局排序。
    // wo55-303 申诉视图改由等待时长排序驱动（与 wo55-193 双向同步，见上）：
    // 最长在前 = at 升序，最短在前 = at 降序；等待时长 = 现在 − 提交时间。
    const newestFirst = filter === 'appeal' ? appealWaitSort === 'shortest' : waitSortNewestFirst;
    all.sort((a, b) => newestFirst ? b.at.localeCompare(a.at) : a.at.localeCompare(b.at));
    // wo55-225 已处理举报视图按处理时长排序：默认最长在前，点按切到最短在前；
    // 只在举报视图且处理结果不是「待处理」时生效（待处理没有 handled_at，无时长
    // 可排）；无 handled_at 的行排在最后，不编造。稳定排序，时长相同时保持上面的 at 顺序。
    if (filter === 'report' && reportOutcomeFilter !== 'pending') {
      const durationOf = (item: Item) => item.kind === 'report' ? handleDurationMs(item.row.created_at, item.row.handled_at) : null;
      all.sort((a, b) => {
        const da = durationOf(a);
        const db = durationOf(b);
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return reportDurationSort === 'longest' ? db - da : da - db;
      });
    }
    const filtered = filter === 'all' ? all : all.filter(x => x.kind === filter);
    // wo55-137 只筛举报项：其他种类不受影响。
    const byTarget = filter === 'report' && reportTargetFilter !== 'all'
      ? filtered.filter(x => x.kind === 'report' && x.row.target_type === reportTargetFilter)
      : filtered;
    // wo55-224 只筛举报项：按 reason 字符长度分三档（短 <30 / 中 30–100 / 长 >100），
    // 与 wo55-137/154/175 叠加。
    const byReasonLength = filter === 'report' && reportReasonLengthFilter !== 'all'
      ? byTarget.filter(x => x.kind === 'report' && reasonLengthBucket(x.row.reason) === reportReasonLengthFilter)
      : byTarget;
    // wo55-332 只筛已处理举报项：按处理时长分三档（<1小时 / 1–24小时 /
    // >24小时）；无时长数据的记录（无 handled_at 或时间非法）不在任何一档
    // 里，只留在「全部」；只在已处理举报视图生效（待处理视图里 reportRowsInView
    // 全是待处理项，无时长可分），与 wo55-137/154/175/224 叠加。
    const byDurationBucket = (filter === 'report' && reportOutcomeFilter !== 'pending' && reportDurationBucket !== 'all')
      ? byReasonLength.filter(x => {
        if (x.kind !== 'report') return true;
        const ms = handleDurationMs(x.row.created_at, x.row.handled_at);
        if (ms === null) return false;
        if (reportDurationBucket === 'lt1') return ms < 3600000;
        if (reportDurationBucket === '1to24') return ms >= 3600000 && ms <= 24 * 3600000;
        return ms > 24 * 3600000;
      })
      : byReasonLength;
    // wo55-175 只筛对应种类：举报按 reporter_id、申诉按 profile_id；
    // '__unknown__' 只看无举报人（reporter_id 为空）的匿名举报。
    if (filter === 'report' && personFilter !== 'all') {
      return byDurationBucket.filter(x => x.kind === 'report'
        && (personFilter === '__unknown__' ? !x.row.reporter_id : x.row.reporter_id === personFilter));
    }
    if (filter === 'appeal' && personFilter !== 'all') {
      return byDurationBucket.filter(x => x.kind === 'appeal' && x.row.profile_id === personFilter);
    }
    return byDurationBucket;
  }, [love, songs, games, reportRowsInView, feedbacks, appealRowsInView, approvals, contacts, hits, hiddenPosts, filter, reportTargetFilter, personFilter, waitSortNewestFirst, appealWaitSort, reportReasonLengthFilter, reportDurationSort, reportOutcomeFilter, reportDurationBucket]);

  // wo55-173 超期条数（当前种类筛选下、超期过滤前的条数）与超期过滤后的待办列表。
  const overdueCount = useMemo(() => preOverdueItems.filter(isOverdueItem).length, [preOverdueItems]);
  // wo55-264 等待时长分档计数：从超期过滤前的待办（preOverdueItems，不含已处理
  // 记录）派生，计数口径不含本筛选自身（选了某档后其他档条数不变），与 wo55-248
  // 目标类型计数同口径；已处理记录不进待办计数。
  const waitBucketCounts = useMemo(() => {
    const next = { all: 0, lt1: 0, '1to24': 0, gt24: 0 };
    preOverdueItems.forEach(item => {
      if ((item.kind === 'report' || item.kind === 'appeal') && item.handled) return;
      next.all++;
      const h = waitHours(item.at);
      if (h < 1) next.lt1++;
      else if (h < 24) next['1to24']++;
      else next.gt24++;
    });
    return next;
  }, [preOverdueItems]);
  // wo55-287 待处理积压统计：待办总数与等待超过 72 小时的积压数，只用已
  // 加载的十类待办数据（与 counts.all 同口径：各队列各取 100 条内的待处理
  // 项，不含已处理记录）；取不到的数不编造。
  const backlogStats = useMemo(() => {
    const ats = [
      ...love.map(r => r.created_at), ...songs.map(r => r.created_at), ...games.map(r => r.created_at),
      ...reports.map(r => r.created_at), ...feedbacks.map(r => r.created_at), ...appeals.map(r => r.created_at),
      ...approvals.map(r => r.created_at), ...contacts.map(r => r.created_at), ...hits.map(r => r.created_at),
      ...hiddenPosts.map(r => r.created_at),
    ];
    return { total: ats.length, backlog72: ats.filter(at => waitHours(at) >= 72).length };
  }, [love, songs, games, reports, feedbacks, appeals, approvals, contacts, hits, hiddenPosts]);
  // wo55-288 申诉等待时长分档计数：从当前申诉视图的待办（preOverdueItems
  // 里 kind='appeal' 的项，含已处理记录）派生，计数口径不含本筛选自身；
  // 提交时间非法的行只计入「全部」，不进任何一档。
  const appealWaitBucketCounts = useMemo(() => {
    const next = { all: 0, lt24: 0, '24to72': 0, gt72: 0 };
    preOverdueItems.forEach(item => {
      if (item.kind !== 'appeal') return;
      next.all++;
      const h = appealWaitHoursNum(item.row);
      if (!Number.isFinite(h)) return;
      if (h < 24) next.lt24++;
      else if (h <= 72) next['24to72']++;
      else next.gt72++;
    });
    return next;
  }, [preOverdueItems]);
  const items = useMemo<Item[]>(() => {
    // wo55-287 积压筛选：只留等待超过 72 小时的待办；已处理记录（举报/
    // 申诉的 handled 项）不是待办，直接排除；与只看超期（wo55-173）叠加
    // 前已在点卡时互斥清掉。
    const base0 = onlyOverdue ? preOverdueItems.filter(isOverdueItem) : preOverdueItems;
    const base = onlyBacklog72
      ? base0.filter(item => !((item.kind === 'report' || item.kind === 'appeal') && item.handled) && waitHours(item.at) >= 72)
      : base0;
    // wo55-248 待办队列按目标类型过滤：只在全部待办视图生效，只留举报/
    // 申诉里 target_type 等于所选类型的条目，其他种类不受影响（点「全部」
    // 恢复）；与 wo55-137 举报视图的目标类型筛选叠加口径一致、视图不同。
    const byTarget = (filter !== 'all' || todoTargetFilter === 'all') ? base
      : base.filter(item => (item.kind === 'report' || item.kind === 'appeal') && item.row.target_type === todoTargetFilter);
    // wo55-288 申诉按等待时长分档过滤：只在申诉视图生效；提交时间非法的
    // 行不在任何一档里（只留在「全部」）；与全局等待分档（wo55-264）叠加。
    const byAppealBucket = (filter === 'appeal' && appealWaitBucket !== 'all')
      ? byTarget.filter(item => {
        if (item.kind !== 'appeal') return true;
        const h = appealWaitHoursNum(item.row);
        if (!Number.isFinite(h)) return false;
        if (appealWaitBucket === 'lt24') return h < 24;
        if (appealWaitBucket === '24to72') return h >= 24 && h <= 72;
        return h > 72;
      })
      : byTarget;
    // wo55-264 待办按等待时长分档过滤：与超期/目标类型/种类筛选叠加；
    // 已处理记录（举报/申诉的 handled 项）不是待办，不受本筛选影响、直接保留。
    if (waitBucketFilter === 'all') return byAppealBucket;
    return byAppealBucket.filter(item => {
      if ((item.kind === 'report' || item.kind === 'appeal') && item.handled) return true;
      const h = waitHours(item.at);
      if (waitBucketFilter === 'lt1') return h < 1;
      if (waitBucketFilter === '1to24') return h >= 1 && h < 24;
      return h >= 24;
    });
  }, [preOverdueItems, onlyOverdue, onlyBacklog72, filter, todoTargetFilter, waitBucketFilter, appealWaitBucket]);

  const counts: Record<'all' | Kind, number> = {
    all: love.length + songs.length + games.length + reports.length + feedbacks.length + appeals.length
      + approvals.length + contacts.length + hits.length + hiddenPosts.length,
    love: love.length, song: songs.length, game: games.length, report: reports.length, feedback: feedbacks.length, appeal: appeals.length,
    approval: approvals.length, contact: contacts.length, hit: hits.length, hiddenPost: hiddenPosts.length,
  };

  // wo55-137 从当前举报列表（wo55-154：按处理结果筛选后的视图）派生目标类型及数量，按数量从多到少排。
  const reportTargetTypes = useMemo(() => {
    const m = new Map<string, number>();
    reportRowsInView.forEach(({ row: r }) => {
      const t = r.target_type || '（未填）';
      m.set(t, (m.get(t) ?? 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [reportRowsInView]);

  // wo55-224 举报原因长度三档计数（从当前举报视图 reportRowsInView 派生，
  // 与 wo55-137 的目标类型计数同一口径：已按处理结果筛选后的视图）。
  const reportReasonLengthCounts = useMemo(() => {
    const next = { short: 0, medium: 0, long: 0 };
    reportRowsInView.forEach(({ row: r }) => { next[reasonLengthBucket(r.reason)] += 1; });
    return next;
  }, [reportRowsInView]);

  // wo55-332 已处理举报处理时长三档计数：从当前举报视图（reportRowsInView）
  // 里已处理记录派生，计数口径不含本筛选自身；无时长数据的已处理记录只计
  // 入「全部」，不进任何一档；分档边界：<1小时 / 1–24小时（含 24 小时整）/
  // >24小时，与下方筛选同口径。
  const reportDurationBucketCounts = useMemo(() => {
    const next = { all: 0, lt1: 0, '1to24': 0, gt24: 0 };
    reportRowsInView.forEach(({ row, handled }) => {
      if (!handled) return;
      next.all++;
      const ms = handleDurationMs(row.created_at, row.handled_at);
      if (ms === null) return;
      if (ms < 3600000) next.lt1++;
      else if (ms <= 24 * 3600000) next['1to24']++;
      else next.gt24++;
    });
    return next;
  }, [reportRowsInView]);

  // wo55-175 从当前举报/申诉列表派生举报人/申请人选项：显示名优先
  //（personDisplayName，取不到用 ID 前 8 位），按条数从多到少排；举报
  // 里 reporter_id 为空的匿名举报单列「未知举报人」。只在举报/申诉视图用。
  const reportAppealPersonOptions = useMemo(() => {
    const m = new Map<string, number>();
    let unknown = 0;
    if (filter === 'report') {
      reportRowsInView.forEach(({ row: r }) => {
        if (r.reporter_id) m.set(r.reporter_id, (m.get(r.reporter_id) ?? 0) + 1);
        else unknown += 1;
      });
    } else if (filter === 'appeal') {
      appealRowsInView.forEach(({ row: a }) => m.set(a.profile_id, (m.get(a.profile_id) ?? 0) + 1));
    } else {
      return { list: [] as { id: string; label: string; count: number }[], unknown: 0 };
    }
    const list = [...m.entries()]
      .map(([id, count]) => ({ id, label: personDisplayName(id), count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'));
    return { list, unknown };
  }, [filter, reportRowsInView, appealRowsInView, names]);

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

  // wo55-318 被举报作者查询：点勾选「同时禁言」时现查 admin_appeal_target
  // （已有 RPC，申诉目标预览同款；reports 表没有作者字段），结果缓存到
  // reportTargetAuthors；查不到作者时记 null，勾选保持未勾选，卡片里写清原因。
  async function resolveReportTargetAuthor(r: ReportRow): Promise<{ id: string; name: string } | null> {
    const cached = reportTargetAuthors[r.id];
    if (cached !== undefined) return cached;
    setReportAuthorBusy(current => ({ ...current, [r.id]: true }));
    const { data, error } = await supabase.rpc('admin_appeal_target', {
      p_target_type: r.target_type, p_target_id: r.target_id,
    });
    setReportAuthorBusy(current => {
      const next = { ...current };
      delete next[r.id];
      return next;
    });
    const payload = (!error ? data : null) as unknown as { exists?: boolean; author_id?: string | null; author_name?: string | null } | null;
    const found = payload?.exists && payload.author_id
      ? { id: payload.author_id, name: payload.author_name?.trim() || payload.author_id.slice(0, 8) }
      : null;
    setReportTargetAuthors(current => ({ ...current, [r.id]: found }));
    return found;
  }

  // wo55-318 「同时禁言」勾选切换：点勾选时先查被举报作者，查不到作者或
  // 作者是本人时不勾选（卡片里已写清原因）；已勾选时再点取消勾选。
  async function toggleReportMute(r: ReportRow) {
    if (reportMuteChecked[r.id]) {
      setReportMuteChecked(current => {
        const next = { ...current };
        delete next[r.id];
        return next;
      });
      return;
    }
    const author = await resolveReportTargetAuthor(r);
    if (!author || author.id === me) return;
    setReportMuteChecked(current => ({ ...current, [r.id]: true }));
  }

  async function reportHandle(r: ReportRow, ok: boolean) {
    if (busyKey) return;
    // wo55-265：驳回时优先用行内理由框里的理由（快捷 chips 填入）；框空才
    // 走原 promptDialog；通过不读理由框。
    const draftReason = (reportReasonDrafts[r.id] ?? '').trim();
    const answer = ok ? null : draftReason ? draftReason : await promptDialog('驳回原因（可选）：');
    if (!ok && answer === null) return;
    // wo55-318：勾了「同时禁言」时先校验禁言原因（至少 8 字，服务端 check
    // 约束）与作者，未通过先拦下，举报尚未处理，补写/换目标后可重试；
    // 不拦举报主流程本身（没勾禁言时与原来完全一致）。
    const muteOn = !!reportMuteChecked[r.id];
    const muteAuthor = muteOn ? reportTargetAuthors[r.id] : undefined;
    const muteDuration = reportMuteDurations[r.id] ?? '24';
    const muteReason = (reportMuteReasons[r.id] ?? `举报成立：${r.reason ?? ''}`).trim();
    if (muteOn) {
      if (!muteAuthor) { setMsg('同时禁言未执行：未查到被举报作者，举报尚未处理。'); return; }
      if (muteAuthor.id === me) { setMsg('同时禁言未执行：被举报作者是你本人，无法禁言，举报尚未处理。'); return; }
      if (muteReason.length < 8) { setMsg('同时禁言未执行：禁言原因至少 8 个字，请先补写禁言原因。举报尚未处理。'); return; }
    }
    setBusyKey('report-' + r.id);
    const { error } = await supabase.from('reports').update({
      status: ok ? 'done' : 'rejected', handle_note: (answer ?? '') || null, handled_at: new Date().toISOString(),
    }).eq('id', r.id);
    setBusyKey(null);
    if (error) { setMsg('失败：' + adminErrorMessage(error)); return; }
    // wo55-265：处理完清掉这条举报的行内理由草稿，避免带到下一条。
    setReportReasonDrafts(current => {
      if (!(r.id in current)) return current;
      const next = { ...current };
      delete next[r.id];
      return next;
    });
    await alog('report_handle', { id: r.id, result: ok ? 'done' : 'rejected', note: answer ?? '' });
    // wo55-318：举报处理成功后再调同一禁言 RPC（community_mute，参数与
    // AdminMemberModeration 单人禁言一致：p_target_user_id / p_action_type /
    // p_reason / p_duration_hours，长期传 undefined）；禁言成败不回滚举报
    // 处理，处理结果与禁言结果各一句写进同一条提示；用完清掉这条举报的
    // 禁言勾选与草稿，避免带到下一条。
    let muteSuffix = '';
    if (muteOn && muteAuthor) {
      const { error: muteError } = await supabase.rpc('admin_apply_member_moderation', {
        p_target_user_id: muteAuthor.id,
        p_action_type: 'community_mute',
        p_reason: muteReason,
        p_duration_hours: muteDuration === 'unlimited' ? undefined : Number(muteDuration),
      });
      const durationLabel = REPORT_MUTE_DURATION_OPTIONS.find(o => o.value === muteDuration)?.label ?? muteDuration;
      muteSuffix = muteError
        ? `但同时禁言失败：${adminErrorMessage(muteError)}。`
        : `已同时禁言作者 ${muteAuthor.name}（${durationLabel}）。`;
      setReportMuteChecked(current => {
        const next = { ...current };
        delete next[r.id];
        return next;
      });
      setReportMuteReasons(current => {
        const next = { ...current };
        delete next[r.id];
        return next;
      });
      setReportMuteDurations(current => {
        const next = { ...current };
        delete next[r.id];
        return next;
      });
    }
    setMsg(`举报已处理。${muteSuffix}`);
    await load(true);
  }

  // wo55-125 复制举报内容：目标 + 举报人 + 原因拼成纯文本进剪贴板，
  // 复制完只给轻提示；浏览器不允许复制时不拦审核，只报失败。
  async function copyReport(r: ReportRow) {
    const text = [
      `举报目标：${r.target_type}#${r.target_id}`,
      `举报人：${nameOf(r.reporter_id)}`,
      `原因：${r.reason || '（未填写）'}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setMsg('举报内容已复制。');
    } catch {
      setMsg('复制失败：这个浏览器不允许直接复制');
    }
  }

  // wo55-138 申诉批量导出 CSV（写法照 AdminNotificationCenter wo55-017：
  // Blob + '\uFEFF' + '\r\n'）：导出当前申诉（appeals）全部字段要点，
  // 申诉人用现有 nameOf 解析；没有的字段留空，不编造。
  // wo55-226：新增「申诉 id」与「等待时长（小时）」两列——等待时长已处理用
  // handled_at − created_at，未处理用现在 − created_at，保留 1 位小数。
  function exportAppealsCsv() {
    if (!appeals.length) { setMsg('暂无申诉可导出。'); return; }
    const escapeCell = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const appealStatusLabel = (s: string) => s === 'pending' ? '待处理' : s === 'approved' ? '已通过' : s === 'rejected' ? '已驳回' : s;
    const lines = [['申诉 id', '申诉人', '申诉目标类型', '目标 id', '状态', '提交时间', '等待时长（小时）', '申诉理由', '管理回复'].map(escapeCell).join(',')];
    appeals.forEach(a => {
      lines.push([
        String(a.id),
        nameOf(a.profile_id),
        APPEAL_TARGET_LABELS[a.target_type] ?? a.target_type,
        a.target_id,
        appealStatusLabel(a.status),
        new Date(a.created_at).toLocaleString(),
        appealWaitHours(a),
        a.reason ?? '',
        a.admin_reply ?? '',
      ].map(escapeCell).join(','));
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-appeals-' + stamp + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setMsg(`已导出 ${appeals.length} 条申诉记录。`);
  }

  // wo55-247 举报导出 CSV（写法照 wo55-138）：导出当前举报视图的举报
  // （reportRowsInView：处理结果/目标类型/举报人/原因长度筛选都生效）；
  // 列为举报 id / 举报人 / 目标类型 / 目标 id / 状态 / 提交时间 / 等待时长
  // （小时）/ 处理时长 / 举报原因 / 处理备注 / 处理人。举报人取 reporter_id
  // 的显示名，无举报人写「匿名举报」；处理时长取 wo55-225 的 handleDurationText
  // （handled_at − created_at），未处理（无 handled_at）留空，不编造。
  // wo55-289：新增「等待时长（小时）」列——提交时间到现在，保留 1 位小数，
  // 提交时间非法或在未来（负值脏数据）时留空。
  // wo55-302：末尾再加「处理人」列，取 reports.handled_by（处理人 id，
  // 外键指向 profiles）的显示名（personDisplayName：人名查不到时用 id
  // 前 8 位）；无处理人（handled_by 为空，未处理举报）该格留空，不编造。
  function exportReportsCsv() {
    if (!reportRowsInView.length) { setMsg('当前视图没有举报可导出。'); return; }
    const escapeCell = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const reportStatusLabel = (s: string) => s === 'pending' ? '待处理' : s === 'done' ? '已处理' : s === 'rejected' ? '已驳回' : s;
    const lines = [['举报 id', '举报人', '目标类型', '目标 id', '状态', '提交时间', '等待时长（小时）', '处理时长', '举报原因', '处理备注', '处理人'].map(escapeCell).join(',')];
    reportRowsInView.forEach(({ row: r }) => {
      lines.push([
        String(r.id),
        r.reporter_id ? nameOf(r.reporter_id) : '匿名举报',
        APPEAL_TARGET_LABELS[r.target_type] ?? r.target_type,
        r.target_id,
        reportStatusLabel(r.status),
        new Date(r.created_at).toLocaleString(),
        reportWaitHours(r),
        handleDurationText(r.created_at, r.handled_at) ?? '',
        r.reason ?? '',
        r.handle_note ?? '',
        r.handled_by ? personDisplayName(r.handled_by) : '',
      ].map(escapeCell).join(','));
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-reports-' + stamp + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setMsg(`已导出 ${reportRowsInView.length} 条举报记录。`);
  }

  // wo55-154/155 已处理记录不算待办，导出与批量时排除。
  const isHandledItem = (item: Item) => (item.kind === 'report' || item.kind === 'appeal') && item.handled;
  // wo55-156 当前待办队列（已聚合的十类待办，不含已处理记录）。
  const todoItems = useMemo(() => items.filter(item => !isHandledItem(item)), [items]);

  // wo55-248 待办队列目标类型及数量：从超期过滤前的待办（不含已处理记录）
  // 里举报/申诉的 target_type 派生，按数量从多到少排；计数口径不含本筛选
  // 自身（选了某一类型后其他类型的条数不变），与 wo55-137 举报视图的目标
  // 类型计数同口径、不同视图（那是举报视图，这里是全部待办队列）。
  const todoTargetTypes = useMemo(() => {
    const m = new Map<string, number>();
    preOverdueItems.forEach(item => {
      if (item.kind !== 'report' && item.kind !== 'appeal') return;
      if (item.handled) return;
      const t = item.row.target_type || '（未填）';
      m.set(t, (m.get(t) ?? 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [preOverdueItems]);

  // wo55-156 待办标题：一行摘要，来源是原栏目（KIND_META.tabLabel），
  // 标题里不拼敏感正文全文，只取前 40~60 字。
  function todoTitle(item: Item): string {
    switch (item.kind) {
      case 'love': return `表白给${item.row.recipient_name || '（未填）'}：${(item.row.content || '').slice(0, 40)}`;
      case 'song': return item.row.title || '（无标题）';
      case 'game': return `${nameOf(item.row.profile_id)} · ${item.row.game_name}${item.row.rank ? ' · ' + item.row.rank : ''}`;
      case 'report': return `${item.row.target_type}#${item.row.target_id}：${item.row.reason || ''}`;
      case 'feedback': return (item.row.content || '').slice(0, 60);
      case 'appeal': return `申诉${APPEAL_TARGET_LABELS[item.row.target_type] ?? item.row.target_type}：${(item.row.reason || '').slice(0, 40)}`;
      case 'approval': return approvalActionLabel(item.row);
      case 'contact': return `${item.row.request_type}：${(item.row.description || '').slice(0, 40)}`;
      case 'hit': return `${HIT_KIND_LABEL[item.row.source_kind] ?? item.row.source_kind} · ${HIT_ACTION_LABEL[item.row.action] ?? item.row.action}${item.row.matched_word ? ` · 命中「${item.row.matched_word}」` : ''}`;
      case 'hiddenPost': return `${item.row.section === 'daily' ? '日常' : '动态'}#${item.row.id}：${(item.row.content || '').slice(0, 40)}`;
    }
  }

  // wo55-195 待办导出「提交人」列：按种类取提交人显示名；举报人为空
  // 时写「匿名举报」，反馈无账号时用反馈里留的名字、都没有写「匿名」。
  // 「处理人」列不做：待办均为未处理项，reports/appeals 的 handled_by
  // 只在已处理记录上有值，待办导出里全列会是空，不编造。
  function todoSubmitter(item: Item): string {
    switch (item.kind) {
      case 'love': case 'song': return nameOf(item.row.author_id);
      case 'game': return nameOf(item.row.profile_id);
      case 'report': return item.row.reporter_id ? nameOf(item.row.reporter_id) : '匿名举报';
      case 'feedback': return item.row.user_id ? nameOf(item.row.user_id) : (item.row.name || '匿名');
      case 'appeal': return nameOf(item.row.profile_id);
      case 'approval': return item.row.requester_name || '—';
      case 'contact': return nameOf(item.row.profile_id);
      case 'hit': return nameOf(item.row.author_id);
      case 'hiddenPost': return nameOf(item.row.author_id);
    }
  }

  // wo55-156 批量导出待办清单 CSV（写法照 wo55-138）：导出当前筛选下的
  // 待办队列，列为类型 / 标题 / 提交人 / 是否超期 / 等待时长 / 等待时长
  // （小时） / 来源 / 提交时间；等待时长取提交至今的相对时间（与列表里
  // 显示的同一口径），小时列是按 at 到现在的小时数取整（wo55-174），
  // 提交人列与是否超期列见 wo55-195。已处理记录不导出。
  function exportTodoCsv() {
    if (!todoItems.length) { setMsg('当前没有待办可导出。'); return; }
    const escapeCell = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const lines = [['类型', '标题', '提交人', '是否超期', '等待时长', '等待时长（小时）', '来源', '提交时间'].map(escapeCell).join(',')];
    todoItems.forEach(item => {
      lines.push([
        KIND_META[item.kind].label,
        todoTitle(item),
        todoSubmitter(item),
        isOverdueItem(item) ? '是' : '否',
        timeAgo(item.at),
        String(waitHours(item.at)),
        KIND_META[item.kind].tabLabel,
        new Date(item.at).toLocaleString(),
      ].map(escapeCell).join(','));
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-todo-' + stamp + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setMsg(`已导出待办清单 ${todoItems.length} 条。`);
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

  // wo55-126 反馈提交人跳转成员管理：点名字先把该成员的名字填进顶栏
  // 「快速定位成员」搜索框（Admin.tsx 的 q0，成员管理页 extQ 跟着它过滤），
  // 再用站内页签切换 go('accounts') 切过去；不新开窗口。名字查不到时
  // 改用成员 id 搜索（成员管理按 id 也能匹配）。顶栏搜索框只在超管可见，
  // 非超管时只切页签，switchTab 会拦并提示要超管权限。
  function jumpToMember(userId: string) {
    const known = names[userId];
    const q = known && known !== '…' ? known : userId;
    const input = document.getElementById('admin-member-search') as HTMLInputElement | null;
    if (input) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      if (setter) {
        setter.call(input, q);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
    go('accounts');
  }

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
          已处理的历史仍在各原栏目里查看。
        </p>
        {/* wo55-287 待处理积压统计卡：待办总数 + 等待超过 72 小时的积压数，
            只用已加载的十类待办数据（与上方「当前共 N 件待办」同口径）；点卡片
            跳到对应筛选——总数看全部待办，积压只看等待超过 72 小时的待办，
            再点一次取消；打开积压时清掉只看超期与等待分档，避免叠加筛空。 */}
        <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }} data-wo="wo55-287">
          <button type="button"
            onClick={() => { setFilter('all'); setOnlyBacklog72(false); setOnlyOverdue(false); setWaitBucketFilter('all'); }}
            style={{ flex: '1 1 140px', textAlign: 'left', border: `1px solid ${filter === 'all' && !onlyBacklog72 && !onlyOverdue && waitBucketFilter === 'all' ? '#1677ff' : '#edf1f3'}`, borderRadius: 10, padding: '8px 10px', background: '#fff', color: 'rgba(0,0,0,0.88)', cursor: 'pointer', fontFamily: 'inherit' }}>
            <div style={{ ...mut }}>待办总数</div>
            <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>{backlogStats.total} 件</div>
            <div style={{ ...mut }}>点按查看全部待办</div>
          </button>
          <button type="button"
            onClick={() => { if (onlyBacklog72) { setOnlyBacklog72(false); } else { setFilter('all'); setOnlyBacklog72(true); setOnlyOverdue(false); setWaitBucketFilter('all'); } }}
            style={{ flex: '1 1 140px', textAlign: 'left', border: `1px solid ${onlyBacklog72 ? '#c23a3a' : '#edf1f3'}`, borderRadius: 10, padding: '8px 10px', background: '#fff', color: 'rgba(0,0,0,0.88)', cursor: 'pointer', fontFamily: 'inherit' }}>
            <div style={{ ...mut }}>超期积压</div>
            <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>{backlogStats.backlog72} 件</div>
            <div style={{ ...mut }}>等待超过 72 小时，点按只看积压</div>
          </button>
        </div>
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          {FILTERS.map(([k, label]) => (
            <button key={k} className={'mini' + (filter === k ? '' : ' ghost')} onClick={() => { setFilter(k); setReportTargetFilter('all'); setReportOutcomeFilter('pending'); setAppealStatusFilter('pending'); setAppealSortNewestFirst(false); setPersonFilter('all'); setReportReasonLengthFilter('all'); setReportDurationSort('longest'); setReportDurationBucket('all'); setTodoTargetFilter('all'); setWaitBucketFilter('all'); setOnlyBacklog72(false); setAppealWaitBucket('all'); }}>
              {label}{counts[k] ? `（${counts[k]}）` : ''}
            </button>
          ))}
        </div>
        {/* wo55-154 举报按处理结果筛选：只在当前筛选为举报时出现，按举报
            记录真实 status（pending 待处理 / done 已处理 / rejected 已驳回）
            做 chips；已处理与已驳回只读展示最近 100 条，不进待办计数。 */}
        {filter === 'report' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ ...mut }}>处理结果：</span>
            <button type="button" className={'mini' + (reportOutcomeFilter === 'all' ? '' : ' ghost')} onClick={() => { setReportOutcomeFilter('all'); setPersonFilter('all'); }}>
              {`全部（${reportOutcomeCounts.pending + reportOutcomeCounts.done + reportOutcomeCounts.rejected}）`}
            </button>
            <button type="button" className={'mini' + (reportOutcomeFilter === 'pending' ? '' : ' ghost')} onClick={() => { setReportOutcomeFilter('pending'); setPersonFilter('all'); }}>
              {`待处理（${reportOutcomeCounts.pending}）`}
            </button>
            <button type="button" className={'mini' + (reportOutcomeFilter === 'done' ? '' : ' ghost')} onClick={() => { setReportOutcomeFilter('done'); setPersonFilter('all'); }}>
              {`已处理（${reportOutcomeCounts.done}）`}
            </button>
            <button type="button" className={'mini' + (reportOutcomeFilter === 'rejected' ? '' : ' ghost')} onClick={() => { setReportOutcomeFilter('rejected'); setPersonFilter('all'); }}>
              {`已驳回（${reportOutcomeCounts.rejected}）`}
            </button>
          </div>
        )}
        {/* wo55-194 举报处理结果分布统计卡：只在举报视图出现；待处理 /
            已处理 / 已驳回三项计数与占比。已处理与已驳回只取最近 100 条
            已处理记录（wo55-154），占比按三项合计算；三项合计为 0 时
            占比显示 —，不编造。 */}
        {filter === 'report' && (
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }} data-wo="wo55-194">
            {([
              ['待处理', reportOutcomeCounts.pending],
              ['已处理', reportOutcomeCounts.done],
              ['已驳回', reportOutcomeCounts.rejected],
            ] as const).map(([label, n]) => {
              const total = reportOutcomeCounts.pending + reportOutcomeCounts.done + reportOutcomeCounts.rejected;
              return (
                <div key={label} style={{ flex: '1 1 120px', border: '1px solid #edf1f3', borderRadius: 10, padding: '8px 10px', background: '#fff' }}>
                  <div style={{ ...mut }}>{label}</div>
                  <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>{n} 条</div>
                  <div style={{ ...mut }}>占比 {total > 0 ? `${Math.round((n / total) * 1000) / 10}%` : '—'}</div>
                </div>
              );
            })}
            <div style={{ flexBasis: '100%', ...mut }}>已处理与已驳回仅统计最近 100 条已处理记录，占比按三项合计算。</div>
          </div>
        )}
        {/* wo55-225 已处理举报按处理时长排序：只在已处理举报视图（处理结果
            不是「待处理」）出现；默认最长在前，点按切到最短在前。 */}
        {filter === 'report' && reportOutcomeFilter !== 'pending' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-225">
            <span style={{ ...mut }}>处理时长排序：</span>
            <button type="button" className="mini ghost" title="点击切换处理时长排序" onClick={() => setReportDurationSort(v => v === 'longest' ? 'shortest' : 'longest')}>
              {reportDurationSort === 'longest' ? '最长在前' : '最短在前'}
            </button>
          </div>
        )}
        {/* wo55-332 已处理举报按处理时长分档筛选：全部 / 小于 1 小时 / 1–24 小时 /
            超过 24 小时，附条数；时长取 wo55-225 的 handleDurationMs
            （handled_at − created_at）；无时长数据的记录只在「全部」里出现，
            分档时不计入；只在已处理举报视图出现，与类型/结果/执行人筛选叠加。 */}
        {filter === 'report' && reportOutcomeFilter !== 'pending' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-332">
            <span style={{ ...mut }}>处理时长分档：</span>
            <button type="button" className={'mini' + (reportDurationBucket === 'all' ? '' : ' ghost')} onClick={() => setReportDurationBucket('all')}>
              {`全部（${reportDurationBucketCounts.all}）`}
            </button>
            <button type="button" className={'mini' + (reportDurationBucket === 'lt1' ? '' : ' ghost')} onClick={() => setReportDurationBucket('lt1')}>
              {`小于 1 小时（${reportDurationBucketCounts.lt1}）`}
            </button>
            <button type="button" className={'mini' + (reportDurationBucket === '1to24' ? '' : ' ghost')} onClick={() => setReportDurationBucket('1to24')}>
              {`1–24 小时（${reportDurationBucketCounts['1to24']}）`}
            </button>
            <button type="button" className={'mini' + (reportDurationBucket === 'gt24' ? '' : ' ghost')} onClick={() => setReportDurationBucket('gt24')}>
              {`超过 24 小时（${reportDurationBucketCounts.gt24}）`}
            </button>
          </div>
        )}
        {/* wo55-155 申诉按状态筛选：只在当前筛选为申诉时出现，按申诉记录
            真实 status（pending 待处理 / approved 已通过 / rejected 已驳回）
            做 chips；与 wo55-138 申诉导出不重复（那是导出，这里是筛选）。 */}
        {filter === 'appeal' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ ...mut }}>申诉状态：</span>
            <button type="button" className={'mini' + (appealStatusFilter === 'all' ? '' : ' ghost')} onClick={() => { setAppealStatusFilter('all'); setPersonFilter('all'); }}>
              {`全部（${appealStatusCounts.pending + appealStatusCounts.approved + appealStatusCounts.rejected}）`}
            </button>
            <button type="button" className={'mini' + (appealStatusFilter === 'pending' ? '' : ' ghost')} onClick={() => { setAppealStatusFilter('pending'); setPersonFilter('all'); }}>
              {`待处理（${appealStatusCounts.pending}）`}
            </button>
            <button type="button" className={'mini' + (appealStatusFilter === 'approved' ? '' : ' ghost')} onClick={() => { setAppealStatusFilter('approved'); setPersonFilter('all'); }}>
              {`已通过（${appealStatusCounts.approved}）`}
            </button>
            <button type="button" className={'mini' + (appealStatusFilter === 'rejected' ? '' : ' ghost')} onClick={() => { setAppealStatusFilter('rejected'); setPersonFilter('all'); }}>
              {`已驳回（${appealStatusCounts.rejected}）`}
            </button>
          </div>
        )}
        {/* wo55-193 申诉按提交时间排序切换：只在申诉视图出现，覆盖全局
            待办排序（wo55-139）；默认最早提交在前，点按切到最新提交在前。
            wo55-303：点按时同步等待时长排序 state，两处按钮文案一致。 */}
        {filter === 'appeal' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ ...mut }}>申诉排序：</span>
            <button type="button" className="mini ghost" title="点击切换申诉的提交时间排序" onClick={() => { const next = !appealSortNewestFirst; setAppealSortNewestFirst(next); setAppealWaitSort(next ? 'shortest' : 'longest'); }}>
              {appealSortNewestFirst ? '最新提交在前' : '最早提交在前'}
            </button>
          </div>
        )}
        {/* wo55-303 申诉按等待时长排序切换：只在申诉视图出现；等待时长 =
            现在 − 提交时间（created_at），最长在前 = 最早提交在前；与 wo55-193
            提交时间排序同向、双向同步（点这里同步改 wo55-193 的 state，点
            那边也同步改这里），两处按钮文案永不打架；与申诉状态/申请人/
            等待分档（wo55-288）筛选叠加。 */}
        {filter === 'appeal' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-303">
            <span style={{ ...mut }}>等待时长排序：</span>
            <button type="button" className="mini ghost" title="点击切换申诉的等待时长排序" onClick={() => { const next = appealWaitSort === 'longest' ? 'shortest' : 'longest'; setAppealWaitSort(next); setAppealSortNewestFirst(next === 'shortest'); }}>
              {appealWaitSort === 'longest' ? '等待时长最长在前' : '等待时长最短在前'}
            </button>
          </div>
        )}
        {/* wo55-288 申诉按等待时长分档筛选：只在申诉视图出现，<24小时 /
            24–72小时 / >72小时，附条数；与 wo55-264 待办分档不同（那是全类
            待办的 <1小时/1–24小时/>24小时，这里只筛申诉、档位也不同）；
            已处理申诉按 handled_at − created_at 计等待时长，未处理按现在计。 */}
        {filter === 'appeal' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-288">
            <span style={{ ...mut }}>等待时长：</span>
            <button type="button" className={'mini' + (appealWaitBucket === 'all' ? '' : ' ghost')} onClick={() => setAppealWaitBucket('all')}>
              {`全部（${appealWaitBucketCounts.all}）`}
            </button>
            <button type="button" className={'mini' + (appealWaitBucket === 'lt24' ? '' : ' ghost')} onClick={() => setAppealWaitBucket('lt24')}>
              {`<24小时（${appealWaitBucketCounts.lt24}）`}
            </button>
            <button type="button" className={'mini' + (appealWaitBucket === '24to72' ? '' : ' ghost')} onClick={() => setAppealWaitBucket('24to72')}>
              {`24–72小时（${appealWaitBucketCounts['24to72']}）`}
            </button>
            <button type="button" className={'mini' + (appealWaitBucket === 'gt72' ? '' : ' ghost')} onClick={() => setAppealWaitBucket('gt72')}>
              {`>72小时（${appealWaitBucketCounts.gt72}）`}
            </button>
          </div>
        )}
        {/* wo55-137 举报按目标类型筛选：只在当前筛选为举报时出现，类型与
            数量从当前举报列表派生；只筛举报项，其他种类不受影响。 */}
        {filter === 'report' && reportTargetTypes.length > 0 && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ ...mut }}>目标类型：</span>
            <button type="button" className={'mini' + (reportTargetFilter === 'all' ? '' : ' ghost')} onClick={() => setReportTargetFilter('all')}>
              {`全部（${reportRowsInView.length}）`}
            </button>
            {reportTargetTypes.map(([t, n]) => (
              <button key={t} type="button" className={'mini' + (reportTargetFilter === t ? '' : ' ghost')} onClick={() => setReportTargetFilter(t)}>
                {`${APPEAL_TARGET_LABELS[t] ?? t}（${n}）`}
              </button>
            ))}
          </div>
        )}
        {/* wo55-224 举报按举报原因长度筛选：只在举报视图出现，按 reports.reason
            字符长度分三档附条数——短（<30 字）/ 中（30–100 字）/ 长（>100 字）/ 全部；
            与 wo55-137 目标类型、wo55-154 处理结果、wo55-175 举报人筛选叠加。 */}
        {filter === 'report' && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-224">
            <span style={{ ...mut }}>原因长度：</span>
            <button type="button" className={'mini' + (reportReasonLengthFilter === 'all' ? '' : ' ghost')} onClick={() => setReportReasonLengthFilter('all')}>
              {`全部（${reportRowsInView.length}）`}
            </button>
            <button type="button" className={'mini' + (reportReasonLengthFilter === 'short' ? '' : ' ghost')} onClick={() => setReportReasonLengthFilter('short')}>
              {`短（<30 字）（${reportReasonLengthCounts.short}）`}
            </button>
            <button type="button" className={'mini' + (reportReasonLengthFilter === 'medium' ? '' : ' ghost')} onClick={() => setReportReasonLengthFilter('medium')}>
              {`中（30–100 字）（${reportReasonLengthCounts.medium}）`}
            </button>
            <button type="button" className={'mini' + (reportReasonLengthFilter === 'long' ? '' : ' ghost')} onClick={() => setReportReasonLengthFilter('long')}>
              {`长（>100 字）（${reportReasonLengthCounts.long}）`}
            </button>
          </div>
        )}
        {/* wo55-175 举报/申诉按举报人/申请人筛选：只在举报或申诉视图出现，
            选项从当前列表派生（显示名优先，取不到用 ID 前 8 位）；选「全部」
            恢复；与 wo55-137 的目标类型筛选不重复（那是按目标类型，这里是按人）。 */}
        {(filter === 'report' || filter === 'appeal')
          && (reportAppealPersonOptions.list.length > 0 || reportAppealPersonOptions.unknown > 0) && (
          <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-175">
            <span style={{ ...mut }}>{filter === 'report' ? '举报人：' : '申请人：'}</span>
            <OptionSheet
              value={personFilter}
              options={[
                { value: 'all', label: '全部' },
                ...reportAppealPersonOptions.list.map(p => ({ value: p.id, label: `${p.label}（${p.count}）` })),
                ...(reportAppealPersonOptions.unknown > 0 ? [{ value: '__unknown__', label: `未知举报人（${reportAppealPersonOptions.unknown}）` }] : []),
              ]}
              onChange={setPersonFilter}
              buttonText={personFilter === 'all'
                ? (filter === 'report' ? '举报人：全部' : '申请人：全部')
                : personFilter === '__unknown__'
                  ? '未知举报人'
                  : `${filter === 'report' ? '举报人：' : '申请人：'}${personDisplayName(personFilter)}`}
              title={filter === 'report' ? '按举报人筛选' : '按申请人筛选'}
              buttonStyle={{ padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(236,72,153,.12)', background: '#fff', color: 'rgba(0,0,0,0.88)', fontSize: 13.5 }}
            />
          </div>
        )}
        {/* wo55-139 待办按等待时长排序切换：默认最久等待在前，点按切到最新在前。 */}
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ ...mut }}>待办排序：</span>
          <button type="button" className="mini ghost" title="点击切换排序" onClick={() => setWaitSortNewestFirst(v => !v)}>
            {waitSortNewestFirst ? '最新在前' : '最久等待在前'}
          </button>
        </div>
        {/* wo55-173 只看超期待办开关：只显示等待超过 24 小时的待办（按 at
            字段算等待时长），开关旁显示超期条数；本页没有分页逻辑，切换时
            无页码可回。开关与批量栏、导出共用当前种类筛选后的列表。 */}
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className={'mini' + (onlyOverdue ? '' : ' ghost')} data-wo="wo55-173"
            title="只显示等待超过 24 小时的待办" onClick={() => setOnlyOverdue(v => !v)}>
            {onlyOverdue ? '✓ 只看超期待办' : '只看超期待办'}
          </button>
          <span style={{ ...mut }} data-wo="wo55-173">超期 {overdueCount} 条</span>
          {onlyOverdue && <span style={{ ...mut }}>仅显示等待超过 24 小时的待办。</span>}
        </div>
        {/* wo55-264 待办按等待时长分档筛选 chips：全部 / <1小时 / 1–24小时 /
            >24小时，附条数；等待时长复用 waitHours 口径（提交时间到现在）；
            与种类/目标类型/只看超期/排序等现有筛选叠加；已处理记录不受影响。 */}
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-264">
          <span style={{ ...mut }}>等待时长：</span>
          <button type="button" className={'mini' + (waitBucketFilter === 'all' ? '' : ' ghost')} onClick={() => setWaitBucketFilter('all')}>
            {`全部（${waitBucketCounts.all}）`}
          </button>
          <button type="button" className={'mini' + (waitBucketFilter === 'lt1' ? '' : ' ghost')} onClick={() => setWaitBucketFilter('lt1')}>
            {`<1小时（${waitBucketCounts.lt1}）`}
          </button>
          <button type="button" className={'mini' + (waitBucketFilter === '1to24' ? '' : ' ghost')} onClick={() => setWaitBucketFilter('1to24')}>
            {`1–24小时（${waitBucketCounts['1to24']}）`}
          </button>
          <button type="button" className={'mini' + (waitBucketFilter === 'gt24' ? '' : ' ghost')} onClick={() => setWaitBucketFilter('gt24')}>
            {`>24小时（${waitBucketCounts.gt24}）`}
          </button>
        </div>
        {/* wo55-248 待办队列按目标类型分组计数 chips：只在全部待办视图出现，
            类型与数量从当前待办里举报/申诉的 target_type 派生；点选后只留该
            目标类型的举报/申诉待办，其他种类待办不显示，点「全部」恢复；
            与 wo55-137 举报视图的目标类型筛选不重复（那是举报视图，这里是
            全部待办队列）；与只看超期（wo55-173）叠加。 */}
        {filter === 'all' && todoTargetTypes.length > 0 && (
          <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-248">
            <span style={{ ...mut }}>目标类型：</span>
            <button type="button" className={'mini' + (todoTargetFilter === 'all' ? '' : ' ghost')} onClick={() => setTodoTargetFilter('all')}>
              {`全部（${todoTargetTypes.reduce((a, [, n]) => a + n, 0)}）`}
            </button>
            {todoTargetTypes.map(([t, n]) => (
              <button key={t} type="button" className={'mini' + (todoTargetFilter === t ? '' : ' ghost')} onClick={() => setTodoTargetFilter(t)}>
                {`${APPEAL_TARGET_LABELS[t] ?? t}（${n}）`}
              </button>
            ))}
          </div>
        )}
        {/* wo55-138 申诉批量导出 CSV：导出当前全部申诉；无申诉时禁用。 */}
        {(filter === 'all' || filter === 'appeal') && (
          <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="mini ghost" disabled={appeals.length === 0} onClick={exportAppealsCsv}>
              {`导出申诉 CSV（${appeals.length} 条）`}
            </button>
            {appeals.length === 0 && <span style={{ ...mut }}>暂无申诉可导出。</span>}
          </div>
        )}
        {/* wo55-247 导出举报 CSV：导出当前举报视图的举报（处理结果/目标类型/
            举报人/原因长度筛选都生效）；列含「举报人」「等待时长（小时）」
            （wo55-289）「处理时长」三列，未处理的等待时长按提交时间到现在算、
            处理时长留空；无举报时禁用。wo55-302：末尾再加「处理人」列。 */}
        {(filter === 'all' || filter === 'report') && (
          <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }} data-wo="wo55-302">
            <button type="button" className="mini ghost" data-wo="wo55-247" disabled={reportRowsInView.length === 0} onClick={exportReportsCsv}>
              {`导出举报 CSV（${reportRowsInView.length} 条）`}
            </button>
            <span style={{ ...mut }}>导出含「处理人」列。</span>
            {reportRowsInView.length === 0 && <span style={{ ...mut }}>当前视图没有举报可导出。</span>}
          </div>
        )}
        {/* wo55-156 导出待办清单 CSV：导出当前筛选下的待办队列（已聚合的
            十类待办，不含已处理记录），列为类型 / 标题 / 提交人 / 是否超期 /
            等待时长 / 等待时长（小时） / 来源 / 提交时间；无待办时禁用。 */}
        <div className="row" style={{ gap: 6, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="mini ghost" data-wo="wo55-174" disabled={todoItems.length === 0} onClick={exportTodoCsv}>
            {`导出待办清单 CSV（${todoItems.length} 条）`}
          </button>
          {todoItems.length === 0 && <span style={{ ...mut }}>当前没有待办可导出。</span>}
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
        <div style={card}><p style={mut}>{counts.all === 0 ? '全部处理完了，没有待办。' : onlyBacklog72 ? '没有等待超过 72 小时的待办。' : (filter === 'report' && reportOutcomeFilter !== 'pending') || (filter === 'appeal' && appealStatusFilter !== 'pending') ? '这个筛选下没有已处理记录。' : '这个分类没有待办。'}</p></div>
      )}

      {items.map(item => {
        const meta = KIND_META[item.kind];
        const busy = busyKey === item.key;
        return (
          <div key={item.key} style={card}>
            <div className="row" style={{ gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: meta.color, background: meta.bg, borderRadius: 999, padding: '2px 9px' }}>{meta.label}</span>
              <span style={mut}>{isHandledItem(item) ? '已处理记录' : `排队第 ${item.pos} 位`} · {timeAgo(item.at)}</span>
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
                  {/* wo55-154 已处理举报只读展示处理结果与处理说明，不给操作按钮。 */}
                  {item.handled && <span style={mut}> · {item.row.status === 'done' ? '已处理' : '已驳回'}{item.row.handled_at ? ` · 处理于 ${timeAgo(item.row.handled_at)}` : ''}</span>}
                  {/* wo55-225 处理时长：已处理举报显示 handled_at − created_at（<1 小时 X 分钟，
                      <48 小时 X 小时，否则 X 天）；未处理显示「—」；已处理但无 handled_at 留空，不编造。 */}
                  {(() => {
                    if (!item.handled) return <span style={mut}> · 处理时长 —</span>;
                    const text = handleDurationText(item.row.created_at, item.row.handled_at);
                    return text ? <span style={mut}> · 处理时长 {text}</span> : null;
                  })()}
                </div>
                <div style={{ fontSize: 13, marginTop: 3 }}>原因：{item.row.reason}</div>
                {item.handled && item.row.handle_note && <div style={{ fontSize: 13, marginTop: 3 }}>处理说明：{item.row.handle_note}</div>}
                {!item.handled && (
                  <>
                    {/* wo55-265 举报处理「常用理由」快捷填入：5 个快捷 chips 在理由
                        输入框上方；点选即把该理由覆盖填入理由框（覆盖，不追加）；
                        驳回时框里理由写入 handle_note，通过不读理由框；只做举报
                        处理侧，不动申诉侧。 */}
                    <div style={{ marginTop: 8 }} data-wo="wo55-265">
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: 12 }}>常用理由：</span>
                        {REPORT_QUICK_REASONS.map(reason => (
                          <button key={reason} type="button" className="mini ghost" disabled={busy}
                            title="点选后覆盖填入下方理由框"
                            onClick={() => setReportReasonDrafts(current => ({ ...current, [item.row.id]: reason }))}>
                            {reason}
                          </button>
                        ))}
                      </div>
                      <input
                        value={reportReasonDrafts[item.row.id] ?? ''}
                        onChange={e => setReportReasonDrafts(current => ({ ...current, [item.row.id]: e.target.value.slice(0, 500) }))}
                        maxLength={500}
                        disabled={busy}
                        placeholder="举报处理理由（驳回时写入处理说明，可留空）"
                        aria-label="举报处理理由"
                        style={{ width: '100%', boxSizing: 'border-box', marginTop: 6, minHeight: 36, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(0,0,0,.15)', background: '#fff', fontSize: 13.5 }}
                      />
                    </div>
                    {/* wo55-318 举报处理「同时禁言被举报作者」：勾选后随本次举报处理
                        一起执行社区禁言（同一 admin_apply_member_moderation RPC）；
                        点勾选时现查作者（admin_appeal_target），查不到/是本人时
                        勾选禁用并写清原因；时长与原因复用站内既有禁言逻辑
                        （时长 1/24/72/168 小时/长期，原因至少 8 字，默认
                        「举报成立：」+ 举报原因）。 */}
                    <div style={{ marginTop: 8 }} data-wo="wo55-318">
                      {(() => {
                        const author = reportTargetAuthors[item.row.id];
                        const authorBusy = !!reportAuthorBusy[item.row.id];
                        const checked = !!reportMuteChecked[item.row.id];
                        const noAuthor = author === null;
                        const isSelf = !!author && author.id === me;
                        const disabled = authorBusy || noAuthor || isSelf;
                        const duration = reportMuteDurations[item.row.id] ?? '24';
                        const muteReason = reportMuteReasons[item.row.id] ?? `举报成立：${item.row.reason ?? ''}`;
                        return (
                          <>
                            <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                              <button type="button" className="mini ghost" disabled={busy || disabled}
                                title={noAuthor ? '无法确定被举报作者，无法同时禁言' : isSelf ? '被举报作者是你本人，无法同时禁言' : '勾选后随本次举报处理一起禁言被举报作者'}
                                onClick={() => void toggleReportMute(item.row)}>
                                {checked ? '✓ 同时禁言被举报作者' : '同时禁言被举报作者'}
                              </button>
                              {authorBusy && <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>正在查询被举报作者…</span>}
                              {author && !isSelf && <span style={{ fontSize: 12.5 }}>作者：{author.name}</span>}
                              {noAuthor && <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>无法确定被举报作者（目标已删除或类型不支持），无法同时禁言。</span>}
                              {isSelf && <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>被举报作者是你本人，无法同时禁言。</span>}
                            </div>
                            {checked && author && !isSelf && (
                              <div style={{ marginTop: 6 }}>
                                <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                  <span style={{ fontSize: 12 }}>禁言时长：</span>
                                  <OptionSheet title="禁言时长" value={duration} options={[...REPORT_MUTE_DURATION_OPTIONS]}
                                    onChange={v => setReportMuteDurations(current => ({ ...current, [item.row.id]: v }))}
                                    buttonText={REPORT_MUTE_DURATION_OPTIONS.find(o => o.value === duration)?.label ?? '24 小时'}
                                    buttonStyle={{ minHeight: 36 }} />
                                </div>
                                <input
                                  value={muteReason}
                                  onChange={e => setReportMuteReasons(current => ({ ...current, [item.row.id]: e.target.value.slice(0, 500) }))}
                                  maxLength={500}
                                  disabled={busy}
                                  placeholder="禁言原因（至少 8 个字）"
                                  aria-label="同时禁言原因"
                                  style={{ width: '100%', boxSizing: 'border-box', marginTop: 6, minHeight: 36, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(0,0,0,.15)', background: '#fff', fontSize: 13.5 }}
                                />
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div style={rowBtn}>
                      <button className="mini" disabled={busy} onClick={() => void reportHandle(item.row, true)}>已处理</button>
                      <button className="mini ghost" disabled={busy} onClick={() => void reportHandle(item.row, false)}>驳回</button>
                      {/* wo55-125 复制举报内容：目标 + 举报人 + 原因进剪贴板。 */}
                      <button type="button" className="mini ghost" onClick={() => void copyReport(item.row)}>复制举报内容</button>
                    </div>
                  </>
                )}
              </>
            )}

            {item.kind === 'feedback' && (() => {
              const f = item.row;
              return (
                <>
                  <div style={{ ...mut, marginTop: 6 }}>
                    {f.kind === 'login' ? '登录反馈' : '意见反馈'} · {f.status === 'in_progress' ? '处理中' : '待处理'}
                    {(f.name || f.contact) && <> — {f.name ?? ''}{f.name && f.contact ? ' / ' : ''}{f.contact ?? ''}</>}
                    {/* wo55-126 点提交人名字跳到成员管理并带上该成员搜索条件。 */}
                    {f.user_id && <> · <button type="button" onClick={() => jumpToMember(f.user_id as string)}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#1677ff', fontSize: 'inherit', textDecoration: 'underline' }}
                      title="在成员管理中查看该成员">{nameOf(f.user_id)}</button></>}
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
                    {/* wo55-155 已处理申诉只读展示状态与管理回复，不给操作按钮。 */}
                    {item.handled && <span style={mut}> · {appeal.status === 'approved' ? '已通过' : '已驳回'}{appeal.handled_at ? ` · 处理于 ${timeAgo(appeal.handled_at)}` : ''}</span>}
                  </div>
                  {item.handled && appeal.admin_reply && (
                    <div style={{ fontSize: 13, marginTop: 7, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                      管理回复：{appeal.admin_reply}
                    </div>
                  )}
                  {target?.exists ? (
                    <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 10, background: '#fdf2f8', border: '1px solid rgba(236,72,153,.12)' }}>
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
                  {isDiscipline && !isSuper && !item.handled && (
                    <div style={{ ...mut, marginTop: 6 }}>纪律申诉的通过需要超级管理员处理，你可以先驳回或等超管处理。</div>
                  )}
                  {!item.handled && (
                    <div style={rowBtn}>
                      <button className="mini" disabled={busy || (isDiscipline && !isSuper)} onClick={() => void appealDecide(appeal, true)}>
                        {isDiscipline ? '通过并解除限制' : '通过并恢复'}
                      </button>
                      <button className="mini ghost" disabled={busy} onClick={() => void appealDecide(appeal, false)}>驳回</button>
                    </div>
                  )}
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
