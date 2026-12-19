import { adminErrorMessage } from '../lib/errorMessage';
import { sendBroadcastWake } from '../lib/broadcastWake';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { Database } from '../lib/database.types';
import { mut, alog, timeAgo } from '../pages/admin/shared';
import { confirmDialog, promptDialog } from '../lib/dialog';
import OptionSheet from './OptionSheet';
import DateTimeField from './DateTimeField';
import AdminDateTimePicker, { defaultScheduleISO } from './AdminDateTimePicker';
import AdminStatCard from './admin-pro/AdminStatCard';
import './BroadcastPopup.css';

const KIND_OPTIONS = [
  { value: 'popup', label: '普通弹窗' },
  { value: 'location', label: '位置征集弹窗' },
  { value: 'vote', label: '投票征集弹窗' },
  { value: 'form', label: '填写征集弹窗' },
  { value: 'signup', label: '报名弹窗' },
  { value: 'app_update', label: '软件版更新' },
  { value: 'refresh', label: '远程刷新（不弹窗）' },
];
const VISUAL_STYLE_OPTIONS = [
  { value: 'standard', label: '标准样式' },
  { value: 'highlight', label: '重点提醒' },
  { value: 'compact', label: '紧凑样式' },
  { value: 'update', label: '版本更新' },
  { value: 'hero', label: '大图横幅' },
  { value: 'urgent', label: '紧急提醒' },
  { value: 'celebration', label: '庆祝' },
  { value: 'glass', label: '毛玻璃' },
];
const VISUAL_STYLE_LABEL: Record<string, string> = {
  standard: '标准样式', highlight: '重点提醒', compact: '紧凑样式', update: '版本更新',
  hero: '大图横幅', urgent: '紧急提醒', celebration: '庆祝', glass: '毛玻璃',
};
// 列表查询的列清单：带 release_id 的版本与不带的两份查询共用这一份，
// 避免两处手写列清单漂移。
const BROADCAST_COLUMNS = 'id, kind, title, body, button_label, audience, created_at, expires_at, revoked, options, target_ids, starts_at, poke_at, poke_count, poke_target_ids, image_url, action_url, action_label, visual_style, max_impressions, repeat_interval_hours, created_by';
const AUDIENCE_OPTIONS = [
  { value: 'all', label: '全部成员' },
  { value: 'app', label: '仅软件版' },
  { value: 'web', label: '仅网页版' },
  { value: 'selected', label: '指定成员' },
];
const EXP_OPTIONS = [
  { value: '0', label: '不过期' },
  { value: '1', label: '1 天' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
];
const WHEN_OPTIONS = [
  { value: 'now', label: '立即发布' },
  { value: 'later', label: '定时发布' },
];
// wo55-084/085 本地模板：只存这台设备的浏览器（localStorage），不占服务器。
// 存当前表单的 kind/title/body/button_label/audience，含 name 与创建时间。
const LOCAL_TEMPLATE_KEY = 'qz-broadcast-templates';
type LocalBroadcastTemplate = {
  id: string; name: string; kind: string; title: string; body: string;
  button_label: string; audience: string; createdAt: string; builtin?: boolean;
};
// wo55-085 内置模板：通用措辞，不编造具体活动/放假日期。
const BUILTIN_LOCAL_TEMPLATES: LocalBroadcastTemplate[] = [
  {
    id: 'builtin-activity', name: '活动通知', kind: 'popup',
    title: '活动通知',
    body: '班级将组织一次活动，具体时间、地点与安排请留意后续通知，欢迎大家积极参加。',
    button_label: '知道了', audience: 'all', createdAt: '', builtin: true,
  },
  {
    id: 'builtin-holiday', name: '放假通知', kind: 'popup',
    title: '放假通知',
    body: '根据安排，近期将放假，具体放假与返校时间请以学校正式通知为准，假期请注意安全。',
    button_label: '知道了', audience: 'all', createdAt: '', builtin: true,
  },
];
function loadLocalTemplatesFromStorage(): LocalBroadcastTemplate[] {
  try {
    const raw = localStorage.getItem(LOCAL_TEMPLATE_KEY);
    if (!raw) {
      // 首次使用：只种一次内置模板；以后删了内置模板也不会自动长回来。
      const seeded = BUILTIN_LOCAL_TEMPLATES.map(t => ({ ...t, createdAt: new Date().toISOString() }));
      localStorage.setItem(LOCAL_TEMPLATE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return BUILTIN_LOCAL_TEMPLATES.map(t => ({ ...t, createdAt: new Date().toISOString() }));
    return parsed.filter((t): t is LocalBroadcastTemplate =>
      !!t && typeof t === 'object' && typeof (t as LocalBroadcastTemplate).id === 'string'
      && typeof (t as LocalBroadcastTemplate).name === 'string');
  } catch {
    return BUILTIN_LOCAL_TEMPLATES.map(t => ({ ...t, createdAt: new Date().toISOString() }));
  }
}
function persistLocalTemplates(next: LocalBroadcastTemplate[]) {
  try { localStorage.setItem(LOCAL_TEMPLATE_KEY, JSON.stringify(next)); } catch { /* 存不下只影响本地模板，不拦发布 */ }
}
// wo55-121 公告草稿箱：编辑中的未发内容（与 wo55-084 模板不同：模板是
// 固定文案，草稿是某次编辑到一半的表单快照），只存这台设备的浏览器
//（localStorage），不调任何后端写接口；恢复时把表单字段填回编辑区。
// wo55-159 草稿定时：scheduled_at 为该草稿希望发出的时间（站内
// AdminDateTimePicker 选的北京时间 ISO），只存本机、不自动发出；
// 恢复到编辑区时若时间仍在未来，会顺带把发布表单切到定时发布。
const BROADCAST_DRAFT_KEY = 'qz-broadcast-drafts';
type BroadcastDraft = {
  id: string; name: string; kind: string; title: string; body: string;
  button_label: string; audience: string; visual_style: string; options_text: string;
  createdAt: string;
  scheduled_at?: string | null;
};
function loadBroadcastDraftsFromStorage(): BroadcastDraft[] {
  try {
    const raw = localStorage.getItem(BROADCAST_DRAFT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((d): d is BroadcastDraft =>
      !!d && typeof d === 'object' && typeof (d as BroadcastDraft).id === 'string'
      && typeof (d as BroadcastDraft).name === 'string');
  } catch { return []; }
}
function persistBroadcastDrafts(next: BroadcastDraft[]) {
  try { localStorage.setItem(BROADCAST_DRAFT_KEY, JSON.stringify(next)); } catch { /* 存不下只影响草稿，不拦发布 */ }
}
// Pro 重做：广播是发布流（模板 → 发布表单 → 记录与回执），版式借
// novuhq/novu 的广播模板与发送记录（约 40.5k stars）+ refinedev/refine
// 的详情展开（约 36.1k stars）：模板面板 + 发布表单面板 + 顶部四卡汇总
// + 每条记录一块面板内展开回执；预览（bc-* 成员端弹窗样式）不动。
// 查询、发布/撤回/催办/分组/定时与回执口径一字不动。
const SHEET_BTN = { padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(236,72,153,.12)', background: '#fff', color: 'rgba(0,0,0,0.88)', fontSize: 13.5 } as const;

// 预览弹窗与成员端 BroadcastPopup 共用文案口径。
const PREVIEW_KICKER: Record<string, string> = {
  popup: '管理员广播', location: '位置共享', vote: '投票征集',
  form: '信息征集', signup: '活动报名', app_update: '软件版更新', refresh: '远程刷新',
};
const PREVIEW_DEFAULT_TITLE: Record<string, string> = {
  popup: '管理员消息', location: '位置共享邀请', vote: '投票征集',
  form: '信息征集', signup: '活动报名', app_update: '软件版更新', refresh: '远程刷新',
};

function fmtStart(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// 结果统计条：藏青色占比条，纸面风。
function StatBar({ label, n, total, unit }: { label: string; n: number; total: number; unit: string }) {
  const pct = total > 0 ? Math.round((n / total) * 100) : 0;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0', fontSize: 12.5, color: 'rgba(0,0,0,0.88)' }}>
      <span style={{ flex: '0 0 88px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <span style={{ flex: 1, height: 8, borderRadius: 4, background: 'rgba(0,0,0,.1)', overflow: 'hidden' }}>
        <span style={{ display: 'block', height: '100%', width: `${pct}%`, background: '#ec4899', borderRadius: 4 }} />
      </span>
      <span style={{ flex: '0 0 auto', color: 'rgba(0,0,0,0.65)' }}>{n} {unit} · {pct}%</span>
    </div>
  );
}

const KIND_LABEL: Record<string, string> = { popup: '普通弹窗', location: '位置征集', vote: '投票征集', form: '填写征集', signup: '报名', app_update: '软件版更新', refresh: '远程刷新' };
const AUDIENCE_LABEL: Record<string, string> = { all: '全部', app: '仅软件版', web: '仅网页版', selected: '指定成员' };
const STATUS_LABEL: Record<string, string> = {
  seen: '已读', declined: '暂不分享', shared: '已共享', denied: '系统未授权',
  voted: '已投票', submitted: '已填写', joined: '参加', not_joined: '不参加',
};

function statusLabel(kind: string, status: string): string {
  if (status === 'declined') return kind === 'location' ? '暂不分享' : '暂不参与';
  if (status === 'seen' && kind === 'refresh') return '已刷新';
  return STATUS_LABEL[status] ?? status;
}

type BroadcastRow = {
  id: number; kind: string; title: string; body: string; button_label: string;
  audience: string; created_at: string; expires_at: string | null; revoked: boolean;
  options: unknown;
  target_ids: unknown;
  starts_at: string | null;
  poke_at: string | null;
  poke_count: number;
  poke_target_ids: unknown;
  image_url: string | null;
  action_url: string | null;
  action_label: string;
  visual_style: string;
  max_impressions: number;
  repeat_interval_hours: number;
  // wo55-158 真实发送人：admin_broadcasts.created_by（发布时写 me，即
  // 发布者 profile id），列表查询已带该列，显示名另查 profiles。
  created_by: string | null;
  // 关联的软件版本（DB 线迁移新增的列；迁移落地前列表查询会退回不带该列，见 load）。
  release_id: number | null;
};

type Release = {
  id: number; version_name: string; version_code: number; update_notes: string;
  force_update: boolean; min_code: number; published_at: string;
};

type TemplateRow = {
  id: number; name: string; kind: string; title: string | null; body: string | null;
  options: unknown; audience: string;
};

function templateOptions(t: TemplateRow): string[] {
  if (!Array.isArray(t.options)) return [];
  return t.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0);
}

function rowTargets(row: BroadcastRow): string[] {
  if (!Array.isArray(row.target_ids)) return [];
  return row.target_ids.filter((o): o is string => typeof o === 'string');
}
function pokeTargets(row: BroadcastRow): string[] {
  if (!Array.isArray(row.poke_target_ids)) return [];
  return row.poke_target_ids.filter((o): o is string => typeof o === 'string');
}
type ReceiptRow = { broadcast_id: number; user_id: string; status: string; region: string | null; answer: string | null; updated_at: string };
type DeliveryRow = {
  broadcast_id: number; user_id: string; created_at: string; first_viewed_at: string | null;
  last_viewed_at: string | null; view_count: number; clicked_at: string | null; click_count: number;
  dismissed_at: string | null;
};
type TargetMember = {
  id: string; label: string; role: string; created_at: string;
  lastActive: string | null; platform: string | null;
};

function rowOptions(row: BroadcastRow): string[] {
  if (!Array.isArray(row.options)) return [];
  return row.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0);
}

export default function AdminBroadcast({ me, setMsg }: { me: string; setMsg: (s: string) => void }) {
  const [kind, setKind] = useState('popup');
  const [audience, setAudience] = useState('all');
  const [exp, setExp] = useState('0');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [buttonLabel, setButtonLabel] = useState('知道了');
  const [imageUrl, setImageUrl] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [actionLabel, setActionLabel] = useState('查看详情');
  const [visualStyle, setVisualStyle] = useState('standard');
  const [maxImpressions, setMaxImpressions] = useState('1');
  const [repeatIntervalHours, setRepeatIntervalHours] = useState('24');
  const [optionsText, setOptionsText] = useState('');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<BroadcastRow[]>([]);
  const [counts, setCounts] = useState<Record<number, Record<string, number>>>({});
  const [expanded, setExpanded] = useState<number | null>(null);
  const [respondents, setRespondents] = useState<ReceiptRow[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [members, setMembers] = useState<TargetMember[]>([]);
  const [membersLoaded, setMembersLoaded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groups, setGroups] = useState<{ id: number; name: string }[]>([]);
  const [selectedGroup, setSelectedGroup] = useState('');
  const [roleFilter, setRoleFilter] = useState('member');
  const [registrationFilter, setRegistrationFilter] = useState('all');
  const [activityFilter, setActivityFilter] = useState('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [deliveryRows, setDeliveryRows] = useState<DeliveryRow[]>([]);
  const [deliveryStats, setDeliveryStats] = useState<Record<number, { received: number; viewed: number; clicks: number; pending: number }>>({});
  const [whenMode, setWhenMode] = useState('now');
  const [startAt, setStartAt] = useState('');
  const [preview, setPreview] = useState(false);
  const [pvVote, setPvVote] = useState('');
  const [pvForm, setPvForm] = useState('');
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [templatePick, setTemplatePick] = useState('');
  // wo55-084/085 本地模板（localStorage）与 wo55-086/087 定时管理共用这些状态。
  const [localTemplates, setLocalTemplates] = useState<LocalBroadcastTemplate[]>(() => loadLocalTemplatesFromStorage());
  const [localTemplatePick, setLocalTemplatePick] = useState('');
  const [nowPublishing, setNowPublishing] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // wo55-227 定时队列排序切换：'soonest' = 最近发布在前（发布时间升序，
  // 默认），'latest' = 最晚发布在前（降序）；只切展示顺序，不改定时数据。
  const [scheduleSort, setScheduleSort] = useState<'soonest' | 'latest'>('soonest');
  // wo55-103~105 公告批量操作：勾选 + 批量撤回/改定时 + 结果汇总。
  const [selectedBroadcastIds, setSelectedBroadcastIds] = useState<number[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [batchStartAt, setBatchStartAt] = useState('');
  const [batchSummary, setBatchSummary] = useState<{
    title: string; ok: number;
    failed: { name: string; reason: string }[];
    skipped: { name: string; reason: string }[];
  } | null>(null);
  // wo55-121 公告草稿箱（localStorage，见文件顶部类型与存取函数）。
  const [drafts, setDrafts] = useState<BroadcastDraft[]>(() => loadBroadcastDraftsFromStorage());
  // wo55-200 草稿箱按名称搜索：只筛本机草稿列表（名称或标题含关键词即命中），
  // 不改草稿内容与存储；关键词为空时显示全部草稿。
  const [draftQuery, setDraftQuery] = useState('');
  // wo55-298 草稿箱按「有定时/无定时」筛选：'all' = 全部草稿，'scheduled' =
  // 含 scheduled_at 的草稿（wo55-159 草稿定时），'unscheduled' = 未设定时
  // 的草稿；只筛本机草稿列表，与 wo55-200 名称搜索叠加。
  const [draftScheduleFilter, setDraftScheduleFilter] = useState<'all' | 'scheduled' | 'unscheduled'>('all');
  const filteredDrafts = useMemo(() => {
    const q = draftQuery.trim().toLocaleLowerCase();
    let list = drafts;
    if (q) list = list.filter(d => (d.name || '').toLocaleLowerCase().includes(q) || (d.title || '').toLocaleLowerCase().includes(q));
    if (draftScheduleFilter === 'scheduled') list = list.filter(d => !!d.scheduled_at);
    else if (draftScheduleFilter === 'unscheduled') list = list.filter(d => !d.scheduled_at);
    return list;
  }, [drafts, draftQuery, draftScheduleFilter]);
  // wo55-298：有定时 / 无定时草稿条数（按本机草稿列表算，与筛选项显示一致）。
  const draftScheduleCounts = useMemo(() => ({
    scheduled: drafts.filter(d => !!d.scheduled_at).length,
    unscheduled: drafts.filter(d => !d.scheduled_at).length,
  }), [drafts]);
  // wo55-123/124 广播历史筛选：按类型 + 按标题关键词，前端过滤，不改查询。
  const [historyKind, setHistoryKind] = useState('all');
  const [historyTitleQuery, setHistoryTitleQuery] = useState('');
  // wo55-158 按发送人筛选：'all'、发送者 profile id 或 '__unknown__'（无
  // created_by 的旧记录）；发送人显示名在 load 里按 created_by 批量查 profiles。
  const [senderFilter, setSenderFilter] = useState('all');
  // wo55-176 广播历史按状态筛选：'all' | 'active'（已生效）| 'scheduled'
  //（待发送）| 'revoked'（已撤回）；分类见 historyStatusOf，导出 CSV 以它为准。
  const [historyStatus, setHistoryStatus] = useState<'all' | 'active' | 'scheduled' | 'revoked'>('all');
  // wo55-199 广播历史按可见范围筛选：'all' = 不筛选；'__aud_all__' = 可见范围
  // 是「全部」（与不筛选的 'all' 区分，避免与 audience='all' 的记录撞值）；
  // 其余直接取 audience 值（app/web/selected），'__other__' = AUDIENCE_LABEL
  // 之外的旧值；只做前端过滤，不改查询，导出 CSV 以它为准。
  const [historyAudience, setHistoryAudience] = useState('all');
  // wo55-251（顶替 wo55-251 原项「复制为新广播」：wo55-141「复制为草稿」已把
  // 标题/正文/可见范围填回新建表单，原项只差滚动到表单，故改做本项）：
  // 广播历史按是否定时发送筛选：'all' = 不筛选，'scheduled' = 定时发送
  // （starts_at 非空，不管是否已到时间；已提前发布的 starts_at 已清空，
  // 算立即发送），'immediate' = 立即发送（starts_at 为空）。
  const [historyScheduledFilter, setHistoryScheduledFilter] = useState<'all' | 'scheduled' | 'immediate'>('all');
  // wo55-307 广播历史按阅读率排序：'none' = 不排序（默认发布时间倒序），
  // 'desc' = 阅读率高到低，'asc' = 阅读率低到高；阅读率取已有的
  // deliveryStats（已读/送达，与 wo55-228 导出同口径）；无送达记录的行
  // 阅读率为空，两种方向都排最后；只切展示顺序，不改数据，与现有筛选叠加。
  const [readRateSort, setReadRateSort] = useState<'none' | 'desc' | 'asc'>('none');
  // wo55-326 广播历史按送达数排序：'none' = 默认顺序（发布时间倒序），
  // 'desc' = 送达数从高到低，'asc' = 送达数从低到高；送达数取已有的
  // deliveryStats[row.id].received（与 wo55-228 导出同口径）；无送达记录
  // 的广播两种方向都排最后（与 wo55-307 口径一致）；只切展示顺序，不改
  // 数据，与现有筛选叠加；与 wo55-307 阅读率排序互斥，打开本项时阅读率
  // 排序归回默认。
  const [deliveredSort, setDeliveredSort] = useState<'none' | 'desc' | 'asc'>('none');
  const [senderNames, setSenderNames] = useState<Record<string, string>>({});
  // wo55-157 编辑定时：正在改时间的待发送行 id + 新时间（站内 AdminDateTimePicker）。
  const [editScheduleId, setEditScheduleId] = useState<number | null>(null);
  const [editScheduleAt, setEditScheduleAt] = useState('');
  // wo55-159 草稿定时：正在设定时的草稿 id + 新时间（站内 AdminDateTimePicker）。
  const [draftScheduleId, setDraftScheduleId] = useState<string | null>(null);
  const [draftScheduleAt, setDraftScheduleAt] = useState('');
  const [releases, setReleases] = useState<Release[]>([]);
  const [releaseId, setReleaseId] = useState('');
  const [releasesLoaded, setReleasesLoaded] = useState(false);
  // featuredrop 式展示形态切换：预览可在弹窗与横幅两种形态间切换，只改预览呈现，不改发布逻辑。
  const [previewMode, setPreviewMode] = useState<'modal' | 'banner'>('modal');

  // 受众与分组只读取已加入成员；活动状态来自成员在线心跳时间。
  useEffect(() => {
    if (audience !== 'selected' || membersLoaded) return;
    void (async () => {
      const { data } = await supabase.from('profiles')
        .select('id, display_name, username, role, created_at')
        .eq('joined', true)
        .in('role', ['member', 'admin'])
        .order('created_at', { ascending: false })
        .limit(1000);
      const profiles = data ?? [];
      const ids = profiles.map(p => p.id);
      const { data: presence } = ids.length
        ? await supabase.from('member_presence').select('profile_id, updated_at, client_platform').in('profile_id', ids)
        : { data: [] as { profile_id: string; updated_at: string; client_platform: string }[] };
      const presenceMap = new Map((presence ?? []).map(p => [p.profile_id, p]));
      setMembers(profiles.map((p: { id: string; display_name: string | null; username: string | null; role: string; created_at: string }) => {
        const status = presenceMap.get(p.id);
        return {
          id: p.id,
          label: p.display_name || p.username || '成员',
          role: p.role,
          created_at: p.created_at,
          lastActive: status?.updated_at ?? null,
          platform: status?.client_platform ?? null,
        };
      }));
      setMembersLoaded(true);
    })();
  }, [audience, membersLoaded]);

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('admin_member_groups')
        .select('id, name').order('name', { ascending: true });
      setGroups((data ?? []) as { id: number; name: string }[]);
    })();
  }, []);

  function toggleTarget(id: string) {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }

  function applyMemberFilters() {
    const cutoffRegistration = registrationFilter === 'all' ? 0
      : Date.now() - Number(registrationFilter) * 24 * 60 * 60 * 1000;
    const cutoffActivity = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const ids = members.filter(member => {
      if (roleFilter !== 'all' && member.role !== roleFilter) return false;
      if (cutoffRegistration && new Date(member.created_at).getTime() < cutoffRegistration) return false;
      if (activityFilter === 'active30' && (!member.lastActive || new Date(member.lastActive).getTime() < cutoffActivity)) return false;
      if (activityFilter === 'inactive30' && member.lastActive && new Date(member.lastActive).getTime() >= cutoffActivity) return false;
      if (platformFilter !== 'all' && member.platform !== platformFilter) return false;
      return true;
    }).map(member => member.id);
    setSelectedIds(ids);
    setMsg(`筛选完成：预计触达 ${ids.length} 位成员。发布前可以继续手动调整名单。`);
  }

  async function applySavedGroup(id: string) {
    setSelectedGroup(id);
    if (!id) return;
    const { data, error } = await supabase.from('admin_member_group_members')
      .select('user_id').eq('group_id', Number(id));
    if (error) { setMsg('成员分组读取失败：' + adminErrorMessage(error)); return; }
    const eligible = new Set(members.map(member => member.id));
    const ids = [...new Set((data ?? []).map(row => row.user_id).filter(id => eligible.has(id)))];
    setSelectedIds(ids);
    setMsg(`已载入成员分组，当前 ${ids.length} 位成员符合接收条件。`);
  }

  async function saveSelectedGroup() {
    if (!selectedIds.length) { setMsg('先选择成员，再保存为分组。'); return; }
    const name = await promptDialog('给成员分组命名', { placeholder: '例如：近期活跃成员', confirmText: '保存分组' });
    if (!name?.trim()) return;
    const { data, error } = await supabase.from('admin_member_groups')
      .insert({ name: name.trim(), created_by: me })
      .select('id, name').single();
    if (error || !data) { setMsg('分组保存失败：' + adminErrorMessage(error, '未返回分组')); return; }
    const { error: memberError } = await supabase.from('admin_member_group_members').insert(
      selectedIds.map(user_id => ({ group_id: data.id, user_id }))
    );
    if (memberError) {
      await supabase.from('admin_member_groups').delete().eq('id', data.id);
      setMsg('分组成员保存失败：' + adminErrorMessage(memberError));
      return;
    }
    setGroups(previous => [...previous, data].sort((a, b) => a.name.localeCompare(b.name)));
    setSelectedGroup(String(data.id));
    await alog('broadcast_member_group_create', { group_id: data.id, size: selectedIds.length });
    setMsg(`已保存成员分组「${data.name}」，共 ${selectedIds.length} 人。`);
  }

  async function deleteSelectedGroup() {
    const groupId = Number(selectedGroup);
    const group = groups.find(item => item.id === groupId);
    if (!groupId || !group) return;
    if (!(await confirmDialog(`确定删除成员分组「${group.name}」？不会删除成员账号或已发布广播。`, { danger: true, confirmText: '删除分组' }))) return;
    const { error } = await supabase.from('admin_member_groups').delete().eq('id', groupId);
    if (error) { setMsg('删除分组失败：' + adminErrorMessage(error)); return; }
    setGroups(previous => previous.filter(item => item.id !== groupId));
    setSelectedGroup('');
    await alog('broadcast_member_group_delete', { group_id: groupId });
    setMsg('成员分组已删除。');
  }

  const loadTemplates = useCallback(async () => {
    const { data } = await supabase.from('broadcast_templates')
      .select('id, name, kind, title, body, options, audience')
      .order('created_at', { ascending: false });
    setTemplates((data ?? []) as TemplateRow[]);
  }, []);

  useEffect(() => { void loadTemplates(); }, [loadTemplates]);

  // wo55-087 倒计时按分钟取整：每分钟刷新一次当前时间，行里的倒计时文案跟着变。
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  // 软件版更新的版本列表：只在选了该类型时才拉一次。
  useEffect(() => {
    if (kind !== 'app_update' || releasesLoaded) return;
    void (async () => {
      const { data } = await supabase.rpc('admin_list_app_releases');
      setReleases((data ?? []) as Release[]);
      setReleasesLoaded(true);
    })();
  }, [kind, releasesLoaded]);

  function handleKindChange(v: string) {
    setKind(v);
    if (v === 'app_update') {
      // 软件版更新只发给软件版成员，样式默认走版本更新。
      setAudience('app');
      setVisualStyle('update');
    }
  }

  // 选版本后自动带标题、正文与样式；标题正文仍可手动改。
  function applyRelease(idStr: string) {
    setReleaseId(idStr);
    const r = releases.find(x => String(x.id) === idStr);
    if (!r) return;
    setTitle(`版本更新：${r.version_name}`);
    setBody(r.update_notes || '');
    setVisualStyle('update');
  }

  // 套用模板：只填类型/标题/正文/投票选项/可见范围，指定成员名单与发布时间不入模板。
  function applyTemplate(idStr: string) {
    setTemplatePick(idStr);
    const t = templates.find(x => String(x.id) === idStr);
    if (!t) return;
    if (KIND_LABEL[t.kind]) setKind(t.kind);
    if (AUDIENCE_LABEL[t.audience]) setAudience(t.audience);
    // 模板不存版本 id：套用软件版更新模板后仍要在下面选一个版本才能发布。
    if (t.kind === 'app_update') { setAudience('app'); setVisualStyle('update'); }
    setTitle(t.title ?? '');
    setBody(t.body ?? '');
    setOptionsText(templateOptions(t).join('\n'));
  }

  async function saveTemplate() {
    const name = await promptDialog('给这个模板起个名字', { placeholder: '例如：周末活动报名', confirmText: '保存模板' });
    if (!name || !name.trim()) return;
    const voteOpts = kind === 'vote'
      ? [...new Set(optionsText.split('\n').map(s => s.trim()).filter(s => s.length > 0))].slice(0, 6)
      : [];
    const { error } = await supabase.from('broadcast_templates').insert({
      name: name.trim(),
      kind,
      title: title.trim() || null,
      body: body.trim() || null,
      options: voteOpts,
      audience,
      created_by: me,
    });
    if (error) { setMsg('模板保存失败：' + adminErrorMessage(error)); return; }
    await alog('broadcast_template_save', { kind, audience });
    setMsg('模板已保存，下次在上方选一下就能套用');
    void loadTemplates();
  }

  async function deleteTemplate() {
    const t = templates.find(x => String(x.id) === templatePick);
    if (!t) return;
    const ok = await confirmDialog(`删除模板「${t.name}」？删掉后不能恢复。`, { confirmText: '删除', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('broadcast_templates').delete().eq('id', t.id);
    if (error) { setMsg('模板删除失败：' + adminErrorMessage(error)); return; }
    setTemplatePick('');
    setMsg('模板已删除');
    void loadTemplates();
  }

  // wo55-084 公告模板保存（本地模板）：把当前表单的 kind/title/body/
  // button_label/audience 存进 localStorage；起名用站内输入框，重名覆盖前站内确认。
  async function saveLocalTemplate() {
    const name = await promptDialog('给这个模板起个名字', { placeholder: '例如：周末活动通知', confirmText: '保存模板' });
    if (!name?.trim()) return;
    const trimmed = name.trim();
    const existing = localTemplates.find(t => t.name === trimmed);
    if (existing) {
      const ok = await confirmDialog(`已有同名本地模板「${trimmed}」，保存会覆盖它，确定覆盖吗？`, { confirmText: '覆盖保存', danger: true });
      if (!ok) return;
      const next = localTemplates.map(t => t.name === trimmed
        ? { ...t, kind, title: title.trim(), body: body.trim(), button_label: buttonLabel.trim() || '知道了', audience, createdAt: new Date().toISOString() }
        : t);
      setLocalTemplates(next);
      persistLocalTemplates(next);
      setLocalTemplatePick(existing.id);
      setMsg(`本地模板「${trimmed}」已覆盖保存`);
      return;
    }
    const tpl: LocalBroadcastTemplate = {
      id: `local-${Date.now()}`, name: trimmed, kind, title: title.trim(), body: body.trim(),
      button_label: buttonLabel.trim() || '知道了', audience, createdAt: new Date().toISOString(),
    };
    const next = [tpl, ...localTemplates];
    setLocalTemplates(next);
    persistLocalTemplates(next);
    setLocalTemplatePick(tpl.id);
    setMsg(`本地模板「${trimmed}」已保存，下次在上方选一下就能套用`);
  }

  // wo55-085 选用本地模板：一键把 kind/title/body/button_label/audience 填回表单。
  function applyLocalTemplate(idStr: string) {
    setLocalTemplatePick(idStr);
    const t = localTemplates.find(x => x.id === idStr);
    if (!t) return;
    if (KIND_LABEL[t.kind]) setKind(t.kind);
    if (AUDIENCE_LABEL[t.audience]) setAudience(t.audience);
    if (t.kind === 'app_update') { setAudience('app'); setVisualStyle('update'); }
    setTitle(t.title ?? '');
    setBody(t.body ?? '');
    setButtonLabel(t.button_label || '知道了');
    setMsg(`已套用本地模板「${t.name}」`);
  }

  // wo55-085 删除本地模板：站内确认，删掉后不能恢复（内置模板可用「恢复内置模板」找回来）。
  async function deleteLocalTemplate(id: string) {
    const t = localTemplates.find(x => x.id === id);
    if (!t) return;
    const ok = await confirmDialog(`删除本地模板「${t.name}」？删掉后不能恢复。`, { confirmText: '删除', danger: true });
    if (!ok) return;
    const next = localTemplates.filter(x => x.id !== id);
    setLocalTemplates(next);
    persistLocalTemplates(next);
    if (localTemplatePick === id) setLocalTemplatePick('');
    setMsg('本地模板已删除');
  }

  // wo55-085 恢复内置模板：只补回被删掉的内置模板，不动用户自己存的模板。
  function restoreBuiltinTemplates() {
    const next = [...localTemplates];
    BUILTIN_LOCAL_TEMPLATES.forEach(b => {
      if (!next.some(t => t.id === b.id)) next.push({ ...b, createdAt: new Date().toISOString() });
    });
    setLocalTemplates(next);
    persistLocalTemplates(next);
    setMsg('已恢复内置模板');
  }

  // wo55-121 存草稿：把当前表单快照（类型/标题/正文/按钮文字/可见范围/
  // 样式/投票选项）存进 localStorage，不调后端；标题正文都空时不存。
  // 起名用站内输入框，重名覆盖前站内确认（与 wo55-084 本地模板同口径）。
  async function saveDraft() {
    if (!title.trim() && !body.trim()) { setMsg('标题和正文都为空，没什么可存为草稿的。'); return; }
    const name = await promptDialog('给这份草稿起个名字', { placeholder: '例如：周末活动通知草稿', confirmText: '保存草稿' });
    if (!name?.trim()) return;
    const trimmed = name.trim();
    const existing = drafts.find(d => d.name === trimmed);
    if (existing) {
      const ok = await confirmDialog(`已有同名草稿「${trimmed}」，保存会覆盖它，确定覆盖吗？`, { confirmText: '覆盖保存', danger: true });
      if (!ok) return;
      const next = drafts.map(d => d.name === trimmed
        ? { ...d, kind, title: title.trim(), body: body.trim(), button_label: buttonLabel.trim() || '知道了', audience, visual_style: visualStyle, options_text: optionsText, createdAt: new Date().toISOString() }
        : d);
      setDrafts(next);
      persistBroadcastDrafts(next);
      setMsg(`草稿「${trimmed}」已覆盖保存`);
      return;
    }
    const draft: BroadcastDraft = {
      id: `draft-${Date.now()}`, name: trimmed, kind, title: title.trim(), body: body.trim(),
      button_label: buttonLabel.trim() || '知道了', audience, visual_style: visualStyle,
      options_text: optionsText, createdAt: new Date().toISOString(),
    };
    const next = [draft, ...drafts];
    setDrafts(next);
    persistBroadcastDrafts(next);
    setMsg(`草稿「${trimmed}」已保存，在下方草稿箱里可恢复或删除`);
  }

  // wo55-121 恢复草稿：把快照填回编辑区（指定成员名单与发布时间不入草稿，
  // 与模板同口径）；恢复后仍可改，改完再发布或再存草稿。
  // wo55-159：草稿带定时且时间仍在未来时，顺带把发布表单切到定时发布并
  // 填入该时间，到时按已有定时发送机制发出；时间已过则不带，只恢复内容。
  function applyDraft(id: string) {
    const d = drafts.find(x => x.id === id);
    if (!d) return;
    if (KIND_LABEL[d.kind]) setKind(d.kind);
    if (AUDIENCE_LABEL[d.audience]) setAudience(d.audience);
    if (d.kind === 'app_update') { setAudience('app'); setVisualStyle('update'); }
    else if (VISUAL_STYLE_LABEL[d.visual_style]) setVisualStyle(d.visual_style);
    setTitle(d.title ?? '');
    setBody(d.body ?? '');
    setButtonLabel(d.button_label || '知道了');
    setOptionsText(d.options_text ?? '');
    if (d.scheduled_at && new Date(d.scheduled_at).getTime() > Date.now()) {
      setWhenMode('later');
      setStartAt(d.scheduled_at);
      setMsg(`已恢复草稿「${d.name}」到编辑区，并带入草稿定时 ${fmtStart(d.scheduled_at)}`);
    } else {
      setMsg(`已恢复草稿「${d.name}」到编辑区`);
    }
  }

  // wo55-141 公告复制为新草稿：把该条的标题/正文/类型填回上方编辑器
  // （与 wo55-121 草稿箱同一份编辑状态：类型/标题/正文/按钮文字/可见范围/
  // 样式/投票选项）；不自动发布、不写库。软件版更新行与模板同口径，
  // 版本仍要在编辑器里重新选。
  function copyAsDraft(row: BroadcastRow) {
    if (KIND_LABEL[row.kind]) setKind(row.kind);
    if (AUDIENCE_LABEL[row.audience]) setAudience(row.audience);
    if (row.kind === 'app_update') { setAudience('app'); setVisualStyle('update'); }
    else if (VISUAL_STYLE_LABEL[row.visual_style]) setVisualStyle(row.visual_style);
    setTitle(row.title ?? '');
    setBody(row.body ?? '');
    setButtonLabel(row.button_label || '知道了');
    setOptionsText(rowOptions(row).join('\n'));
    setMsg('已复制为草稿，改好后可重新发送');
  }

  // wo55-308 已发送广播重新发送：把该条的标题/正文/类型/按钮文字/可见范围/
  // 样式/投票选项填回上方发送表单（与 wo55-141 复制为草稿同口径），并把
  // 发布时间切回立即发送（原定时已发过，不带旧时间）；不立即发送、不写库，
  // 等管理员在表单里确认后再发。只挂在已发送（已生效）的行上。
  function resendBroadcast(row: BroadcastRow) {
    if (KIND_LABEL[row.kind]) setKind(row.kind);
    if (AUDIENCE_LABEL[row.audience]) setAudience(row.audience);
    if (row.kind === 'app_update') { setAudience('app'); setVisualStyle('update'); }
    else if (VISUAL_STYLE_LABEL[row.visual_style]) setVisualStyle(row.visual_style);
    setTitle(row.title ?? '');
    setBody(row.body ?? '');
    setButtonLabel(row.button_label || '知道了');
    setOptionsText(rowOptions(row).join('\n'));
    setWhenMode('now');
    setStartAt('');
    setMsg(`已把「${broadcastName(row)}」填回发送表单，确认后点发送即可重新发送。`);
  }

  // wo55-121 删除草稿：站内确认，只删本机草稿，不动已发布公告。
  async function deleteDraft(id: string) {
    const d = drafts.find(x => x.id === id);
    if (!d) return;
    const ok = await confirmDialog(`删除草稿「${d.name}」？删掉后不能恢复。`, { confirmText: '删除', danger: true });
    if (!ok) return;
    const next = drafts.filter(x => x.id !== id);
    setDrafts(next);
    persistBroadcastDrafts(next);
    setMsg('草稿已删除');
  }

  // wo55-178 清空全部草稿：站内二次确认，只清本机 localStorage 里的草稿，
  // 不动已发布公告；清完同时关掉正在设定的草稿定时面板。
  async function clearAllDrafts() {
    if (!drafts.length) { setMsg('草稿箱已经是空的。'); return; }
    const ok = await confirmDialog(`清空草稿箱里的全部 ${drafts.length} 份草稿？只删本机草稿，已发布的公告不受影响，删掉后不能恢复。`, { confirmText: '清空全部草稿', danger: true });
    if (!ok) return;
    const n = drafts.length;
    setDrafts([]);
    persistBroadcastDrafts([]);
    setDraftScheduleId(null);
    setMsg(`已清空草稿箱（${n} 份草稿）。`);
  }

  // wo55-123/124 广播历史前端过滤：类型 + 标题关键词；导出 CSV 也以它为准。
  // wo55-252：关键词再搜正文（标题或正文含关键词即命中），与类型/发送人/
  // 可见范围/状态筛选叠加；导出 CSV 也以它为准。
  // wo55-158：再按真实发送人（created_by）过滤，'__unknown__' 只看无发送人的旧记录。
  // wo55-199：可见范围筛选不在这里做，见下方 filteredHistoryList（与状态筛选同层）。
  const preStatusHistoryList = useMemo(() => {
    const q = historyTitleQuery.trim().toLocaleLowerCase();
    return list.filter(row =>
      (historyKind === 'all' || row.kind === historyKind)
      && (!q || (row.title || '').toLocaleLowerCase().includes(q) || (row.body || '').toLocaleLowerCase().includes(q))
      && (senderFilter === 'all'
        || (senderFilter === '__unknown__' ? !row.created_by : row.created_by === senderFilter)));
  }, [list, historyKind, historyTitleQuery, senderFilter]);

  // wo55-199 各可见范围条数（按类型/标题/发送人筛选后的列表算，与筛选项显示一致；
  // audience='all' 的记录计入 all 列，AUDIENCE_LABEL 之外的旧值单计 other 列）。
  const historyAudienceCounts = useMemo(() => {
    const counts = { total: preStatusHistoryList.length, all: 0, app: 0, web: 0, selected: 0, other: 0 };
    preStatusHistoryList.forEach(row => {
      if (row.audience in AUDIENCE_LABEL) counts[row.audience as 'all' | 'app' | 'web' | 'selected'] += 1;
      else counts.other += 1;
    });
    return counts;
  }, [preStatusHistoryList]);

  // wo55-176 各状态条数（按类型/标题/发送人筛选后的列表算，与筛选项显示一致）。
  const historyStatusCounts = useMemo(() => {
    const counts = { all: preStatusHistoryList.length, active: 0, scheduled: 0, revoked: 0 };
    preStatusHistoryList.forEach(row => { counts[historyStatusOf(row)] += 1; });
    return counts;
  }, [preStatusHistoryList]);

  // wo55-251 各发送方式条数（按类型/标题/发送人筛选后的列表算，与筛选项
  // 显示一致；定时 = starts_at 非空，立即 = starts_at 为空）。
  const historyScheduledCounts = useMemo(() => {
    const counts = { total: preStatusHistoryList.length, scheduled: 0, immediate: 0 };
    preStatusHistoryList.forEach(row => { if (row.starts_at) counts.scheduled += 1; else counts.immediate += 1; });
    return counts;
  }, [preStatusHistoryList]);

  // wo55-176 广播历史按状态筛选：已撤回 = revoked；待发送复用 wo55-086
  // 的 isScheduled（starts_at 在未来且未撤回）；已生效 = 已过发布时间且
  // 未撤回（starts_at 为空或已过；已过期但未撤回的也算已生效）。
  // wo55-199：同层再按可见范围筛选（historyAudience，见上方状态注释）。
  // wo55-251：同层再按是否定时发送筛选（historyScheduledFilter）：定时 =
  // starts_at 非空（不管是否已到时间），立即 = starts_at 为空；与状态筛选
  // 不同（状态里的「待发送」只算还没到时间的定时广播）。
  const filteredHistoryList = useMemo(() => {
    const next = preStatusHistoryList.filter(row =>
      (historyAudience === 'all'
        || (historyAudience === '__aud_all__' ? row.audience === 'all'
          : historyAudience === '__other__' ? !(row.audience in AUDIENCE_LABEL)
          : row.audience === historyAudience))
      && (historyStatus === 'all' || historyStatusOf(row) === historyStatus)
      && (historyScheduledFilter === 'all'
        || (historyScheduledFilter === 'scheduled' ? !!row.starts_at : !row.starts_at)));
    // wo55-326 按送达数排序：送达数取 deliveryStats[row.id].received，
    // 无送达记录的排最后（与 wo55-307 口径一致）；打开时优先于阅读率排序。
    if (deliveredSort !== 'none') {
      const receivedOf = (row: BroadcastRow): number | null => {
        const stats = deliveryStats[row.id];
        return stats && stats.received > 0 ? stats.received : null;
      };
      next.sort((a, b) => {
        const ra = receivedOf(a);
        const rb = receivedOf(b);
        if (ra === null && rb === null) return 0;
        if (ra === null) return 1;
        if (rb === null) return -1;
        return deliveredSort === 'desc' ? rb - ra : ra - rb;
      });
    } else
    // wo55-307 按阅读率排序：有送达记录时阅读率 = 已读/送达（deliveryStats，
    // 与 wo55-228 导出同口径），无送达记录的阅读率为空、两种方向都排最后。
    if (readRateSort !== 'none') {
      const rateOf = (row: BroadcastRow): number | null => {
        const stats = deliveryStats[row.id];
        return stats && stats.received > 0 ? stats.viewed / stats.received : null;
      };
      next.sort((a, b) => {
        const ra = rateOf(a);
        const rb = rateOf(b);
        if (ra === null && rb === null) return 0;
        if (ra === null) return 1;
        if (rb === null) return -1;
        return readRateSort === 'desc' ? rb - ra : ra - rb;
      });
    }
    return next;
  }, [preStatusHistoryList, historyAudience, historyStatus, historyScheduledFilter, readRateSort, deliveredSort, deliveryStats]);

  // wo55-158 发送人选项：当前列表里出现过的 created_by，按显示名排序；
  // 无 created_by 的旧记录单列「未知发送人」。
  const senderOptions = useMemo(() => {
    const ids = [...new Set(list.map(row => row.created_by).filter((id): id is string => !!id))];
    const known = ids.map(id => ({ id, name: senderNames[id] ?? id.slice(0, 8) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    const hasUnknown = list.some(row => !row.created_by);
    return { known, hasUnknown };
  }, [list, senderNames]);

  // wo55-158 发送人显示名：profiles 查到的显示名/用户名，查不到用 ID 前 8 位，未记发送人显示「未知」。
  function senderName(row: BroadcastRow): string {
    if (!row.created_by) return '未知';
    return senderNames[row.created_by] ?? row.created_by.slice(0, 8);
  }

  // wo55-124 导出当前筛选的广播历史为 CSV：时间、类型、标题、可见范围、状态。
  // wo55-228：再加送达数、已读数、点击数、阅读率四列，取行上已有的
  // deliveryStats（与 wo55-142 汇总卡同口径：已读/送达）；没有该行
  // 送达记录时四列留空，不编造。
  // wo55-296（顶替原项：原项「导出 CSV 增加可见范围列」已由 wo55-124 落地，
  // 表头与行值均有可见范围；本项改做再加「发送方式」列）：定时发送 =
  // starts_at 非空（与 wo55-251 按是否定时发送筛选同口径），立即发送 =
  // starts_at 为空；每行都有 starts_at 字段，无该字段的老行留空，不编造。
  function exportHistoryCsv() {
    if (!filteredHistoryList.length) {
      setMsg('当前筛选没有可导出的广播历史。');
      return;
    }
    const exportRows = [
      ['发布时间', '类型', '标题', '可见范围', '发送方式', '状态', '送达数', '已读数', '点击数', '阅读率'],
      ...filteredHistoryList.map(row => {
        const stats = deliveryStats[row.id];
        const readRate = stats && stats.received > 0 ? `${Math.round((stats.viewed / stats.received) * 100)}%` : '';
        return [
          new Date(row.created_at).toLocaleString(),
          KIND_LABEL[row.kind] ?? row.kind,
          row.title || '（无标题）',
          AUDIENCE_LABEL[row.audience] ?? row.audience,
          row.starts_at ? '定时发送' : '立即发送',
          stateOf(row),
          stats ? String(stats.received) : '',
          stats ? String(stats.viewed) : '',
          stats ? String(stats.clicks) : '',
          readRate,
        ];
      }),
    ];
    const csv = '\uFEFF' + exportRows.map(row => row.map(value => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-broadcast-history-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    URL.revokeObjectURL(url);
    setMsg(`已导出 ${filteredHistoryList.length} 条广播历史记录。`);
  }

  const load = useCallback(async () => {
    // 先带 release_id 查；该列随 DB 线迁移落地前会报 42703，这时退回不带该列，
    // 列表本身不受影响（关联版本那行不显示）。迁移落地后可删掉这次重试。
    // select 里带了生成类型中尚无的列，查询的返回类型是 SelectQueryError，
    // 所以这里用 unknown 接住，再转回 BroadcastRow。
    let { data }: { data: unknown } = await supabase.from('admin_broadcasts')
      .select(`${BROADCAST_COLUMNS}, release_id`)
      .order('created_at', { ascending: false })
      .limit(30);
    if (!data) {
      const retry = await supabase.from('admin_broadcasts')
        .select(BROADCAST_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(30);
      data = retry.data;
    }
    const rows = ((data ?? []) as unknown as BroadcastRow[]).map(row => ({ ...row, release_id: row.release_id ?? null }));
    setList(rows);
    // wo55-158：按 created_by 批量查发送人显示名，供发送人筛选与行内显示；
    // 查不到只影响显示名，不影响列表。
    const senderIds = [...new Set(rows.map(r => r.created_by).filter((id): id is string => !!id))];
    if (senderIds.length) {
      const { data: profs } = await supabase.from('profiles').select('id, display_name, username').in('id', senderIds);
      const map: Record<string, string> = {};
      (profs ?? []).forEach((p: { id: string; display_name: string | null; username: string | null }) => {
        map[p.id] = p.display_name || p.username || p.id.slice(0, 8);
      });
      setSenderNames(map);
    } else {
      setSenderNames({});
    }
    if (rows.length) {
      const { data: recs } = await supabase.from('broadcast_receipts')
        .select('broadcast_id, status')
        .in('broadcast_id', rows.map(r => r.id));
      const agg: Record<number, Record<string, number>> = {};
      (recs ?? []).forEach((r: { broadcast_id: number; status: string }) => {
        agg[r.broadcast_id] = agg[r.broadcast_id] ?? {};
        agg[r.broadcast_id][r.status] = (agg[r.broadcast_id][r.status] ?? 0) + 1;
      });
      setCounts(agg);
      const { data: deliveries } = await supabase.from('broadcast_deliveries')
        .select('broadcast_id, first_viewed_at, click_count')
        .in('broadcast_id', rows.map(r => r.id));
      const stats: Record<number, { received: number; viewed: number; clicks: number; pending: number }> = {};
      (deliveries ?? []).forEach(d => {
        const item = stats[d.broadcast_id] ?? { received: 0, viewed: 0, clicks: 0, pending: 0 };
        item.received += 1;
        if (d.first_viewed_at) item.viewed += 1;
        item.clicks += d.click_count ?? 0;
        stats[d.broadcast_id] = item;
      });
      Object.values(stats).forEach(item => { item.pending = item.received - item.viewed; });
      setDeliveryStats(stats);
    } else {
      setCounts({});
      setDeliveryStats({});
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function publish() {
    const t = title.trim();
    const b = body.trim();
    const voteOpts = kind === 'vote'
      ? [...new Set(optionsText.split('\n').map(s => s.trim()).filter(s => s.length > 0))].slice(0, 6)
      : [];
    const appUpdateRelease = kind === 'app_update'
      ? releases.find(r => String(r.id) === releaseId)
      : undefined;
    // 图片/跳转字段只在普通弹窗与软件版更新时写入，其余类型沿用老规则（不写）。
    const withMedia = kind === 'popup' || kind === 'app_update';
    if (kind === 'popup' && !t && !b) { setMsg('弹窗标题和正文至少填一个'); return; }
    if (kind === 'app_update' && !appUpdateRelease) { setMsg('软件版更新要先选一个已发布版本'); return; }
    if (kind === 'vote') {
      if (!t) { setMsg('投票弹窗先填问题（标题）'); return; }
      if (voteOpts.length < 2) { setMsg('投票至少要 2 个选项，一行一个'); return; }
    }
    if (kind === 'form' && !t && !b) { setMsg('填写征集的标题和说明至少填一个'); return; }
    if (kind === 'signup' && !t && !b) { setMsg('报名弹窗的标题和说明至少填一个'); return; }
    if (audience === 'selected' && selectedIds.length === 0) { setMsg('指定成员要先勾选至少一位成员'); return; }
    if (withMedia && imageUrl.trim() && !/^https:\/\//i.test(imageUrl.trim())) { setMsg('图片地址必须使用 HTTPS'); return; }
    if (withMedia && actionUrl.trim() && (!actionUrl.trim().startsWith('/') || actionUrl.trim().startsWith('//'))) { setMsg('跳转地址只能填写站内路径，例如 /discover'); return; }
    let startsAtIso: string | null = null;
    if (whenMode === 'later') {
      if (!startAt) { setMsg('定时发布要先选发布时间'); return; }
      const at = new Date(startAt);
      if (isNaN(at.getTime()) || at.getTime() <= Date.now()) { setMsg('发布时间要晚于现在'); return; }
      startsAtIso = at.toISOString();
    }
    setBusy(true);
    const days = parseInt(exp, 10);
    // release_id 只在软件版更新时带上；database.types.ts 里尚无该列，
    // 生成类型会对多余属性报错，这里先把整包转成 Insert 再传（运行时原样带上 release_id），
    // DB 线加列并重生成类型后无需改动这里。
    const insertPayload = {
      kind,
      title: t || (kind === 'location' ? '位置共享邀请' : kind === 'refresh' ? '远程刷新' : kind === 'app_update' && appUpdateRelease ? `版本更新：${appUpdateRelease.version_name}` : ''),
      body: b,
      button_label: withMedia ? (buttonLabel.trim() || '知道了') : '知道了',
      audience,
      created_by: me,
      options: voteOpts,
      target_ids: audience === 'selected' ? selectedIds : [],
      image_url: withMedia ? (imageUrl.trim() || null) : null,
      action_url: withMedia ? (actionUrl.trim() || null) : null,
      action_label: actionLabel.trim() || '查看详情',
      visual_style: visualStyle,
      max_impressions: withMedia ? Number(maxImpressions) : 1,
      repeat_interval_hours: Number(repeatIntervalHours),
      starts_at: startsAtIso,
      expires_at: days > 0 ? new Date((startsAtIso ? new Date(startsAtIso).getTime() : Date.now()) + days * 864e5).toISOString() : null,
      ...(kind === 'app_update' && appUpdateRelease ? { release_id: appUpdateRelease.id } : {}),
    };
    const { error } = await supabase.from('admin_broadcasts').insert(
      insertPayload as unknown as Database['public']['Tables']['admin_broadcasts']['Insert'],
    );
    setBusy(false);
    if (error) { setMsg('发布失败：' + adminErrorMessage(error)); return; }
    // 立即发布的才叫醒在线成员：定时发布的 starts_at 还没到，成员现在轮询也
    // 看不到，到点后靠 60 秒轮询领取。发信号失败不影响发布（函数内部静默）。
    if (!startsAtIso) void sendBroadcastWake();
    await alog('broadcast_post', { kind, audience, exp_days: days, targets: audience === 'selected' ? selectedIds.length : 0, starts_at: startsAtIso });
    setTitle(''); setBody(''); setButtonLabel('知道了'); setOptionsText(''); setSelectedIds([]); setExp('0');
    setImageUrl(''); setActionUrl(''); setActionLabel('查看详情'); setVisualStyle('standard'); setMaxImpressions('1'); setRepeatIntervalHours('24');
    setReleaseId('');
    setWhenMode('now'); setStartAt('');
    if (startsAtIso) {
      setMsg(`已预约：${fmtStart(startsAtIso)} 自动生效，成员到点后在下一轮页面同步时收到`);
    } else {
      setMsg(kind === 'refresh'
        ? '远程刷新已发布，成员打开或停留在网站时会自动刷新到最新页面'
        : `${KIND_LABEL[kind]}已发布，成员下一轮页面同步时会看到`);
    }
    void load();
  }

  // 催办：把 poke_at 记为现在，名单内之前选了「暂不参与」的人下次轮询会被重新弹一次，
  // 弹窗上会写明「再次提醒 · 第 N 次」。targetIds 为 null 表示全部未处理的人（名单记空数组）。
  async function poke(row: BroadcastRow, targetIds: string[] | null) {
    if (targetIds !== null && targetIds.length === 0) { setMsg('没有可催办的人'); return; }
    const nextCount = (row.poke_count ?? 0) + 1;
    const who = targetIds === null
      ? '全部未处理的人'
      : targetIds.length === 1
        ? `「${names[targetIds[0]] ?? '这位成员'}」一个人`
        : `${targetIds.length} 人`;
    const ok = await confirmDialog(`催办这条广播？这次只会再弹给${who}；弹窗上会写明这是第 ${nextCount} 次提醒。还没打开过网站的人本来下次打开就会看到，不受影响。`, { confirmText: '催办' });
    if (!ok) return;
    const { error } = await supabase.from('admin_broadcasts')
      .update({ poke_at: new Date().toISOString(), poke_count: nextCount, poke_target_ids: targetIds ?? [] })
      .eq('id', row.id);
    if (error) { setMsg('催办失败：' + adminErrorMessage(error)); return; }
    await alog('broadcast_poke', { id: row.id, kind: row.kind, targets: targetIds === null ? 'all' : targetIds.length });
    setMsg(`已催办：这次只会再弹给${who}，弹窗上会写明是第 ${nextCount} 次提醒`);
    void load();
  }

  // 可催办的人：点了「暂不参与 / 暂不分享」的；位置征集里系统未授权的也可以催（可改手动填写）。
  // 还没打开过网站、没有回执的人不用催，下次打开本来就会看到。
  function pokeableIds(row: BroadcastRow): string[] {
    return respondents
      .filter(r => r.status === 'declined' || (row.kind === 'location' && r.status === 'denied'))
      .map(r => r.user_id);
  }

  async function revoke(row: BroadcastRow) {
    const ok = await confirmDialog('撤回这条广播？撤回后还没看到的成员就不会再收到这条弹窗，已经回执的记录会保留。', { confirmText: '撤回', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('admin_broadcasts').update({ revoked: true }).eq('id', row.id);
    if (error) { setMsg('撤回失败：' + adminErrorMessage(error)); return; }
    await alog('broadcast_revoke', { id: row.id, kind: row.kind });
    setMsg('已撤回');
    void load();
  }

  // wo55-086 定时公告一键提前发布：把 starts_at 清空为 null，行状态即变为生效中。
  async function publishNow(row: BroadcastRow) {
    setNowPublishing(row.id);
    const { error } = await supabase.from('admin_broadcasts').update({ starts_at: null }).eq('id', row.id);
    setNowPublishing(null);
    if (error) { setMsg('立即发布失败：' + adminErrorMessage(error)); return; }
    // 和立即发布一样叫醒在线成员；失败不影响发布（函数内部静默）。
    void sendBroadcastWake();
    await alog('broadcast_publish_now', { id: row.id, kind: row.kind });
    setMsg('已立即发布，成员下一轮页面同步时会看到');
    void load();
  }

  // wo55-157 编辑定时：打开待发送队列里某一行的改时间面板，默认填它现在的
  // 发布时间；保存时只改这一条的 starts_at（未发送的定时项才可改，已生效/
  // 已撤回的行不在队列里，不会进到这里）。
  function openEditSchedule(row: BroadcastRow) {
    setEditScheduleId(row.id);
    setEditScheduleAt(row.starts_at ?? defaultScheduleISO());
  }

  async function saveEditSchedule(row: BroadcastRow) {
    if (!editScheduleAt) { setMsg('先选新的发布时间'); return; }
    const at = new Date(editScheduleAt);
    if (isNaN(at.getTime()) || at.getTime() <= Date.now()) { setMsg('发布时间要晚于现在'); return; }
    const ok = await confirmDialog(`把「${broadcastName(row)}」的发布时间改到 ${fmtStart(at.toISOString())}？`, { confirmText: '确认改定时' });
    if (!ok) return;
    const { error } = await supabase.from('admin_broadcasts').update({ starts_at: at.toISOString() }).eq('id', row.id);
    if (error) { setMsg('改定时失败：' + adminErrorMessage(error)); return; }
    await alog('broadcast_reschedule', { id: row.id, kind: row.kind, starts_at: at.toISOString() });
    setEditScheduleId(null);
    setMsg(`已把「${broadcastName(row)}」改到 ${fmtStart(at.toISOString())} 发布`);
    void load();
  }

  // wo55-157 取消发送：只对待发送的定时项；站内二次确认后把 revoked 置
  // true（与撤回同一写口径，不删记录），该条即退出待发送队列，保留在发布记录里。
  async function cancelScheduled(row: BroadcastRow) {
    const ok = await confirmDialog(`取消发送「${broadcastName(row)}」？取消后它不会再自动发出，记录会保留在发布记录里（显示为已撤回）。`, { confirmText: '取消发送', danger: true });
    if (!ok) return;
    const { error } = await supabase.from('admin_broadcasts').update({ revoked: true }).eq('id', row.id);
    if (error) { setMsg('取消发送失败：' + adminErrorMessage(error)); return; }
    await alog('broadcast_cancel_scheduled', { id: row.id, kind: row.kind });
    setMsg(`已取消发送「${broadcastName(row)}」`);
    void load();
  }

  // wo55-159 草稿定时：打开某份草稿的设定时面板，默认填它已存的定时（没有则取下一小时整点）。
  function openDraftSchedule(d: BroadcastDraft) {
    setDraftScheduleId(d.id);
    setDraftScheduleAt(d.scheduled_at ?? defaultScheduleISO());
  }

  // wo55-159 保存草稿定时：只改本机草稿的 scheduled_at 并存回 localStorage，
  // 不调后端、不发布；时间必须晚于现在（已过的时间不存）。
  function saveDraftSchedule(d: BroadcastDraft) {
    if (!draftScheduleAt) { setMsg('先选定时发送时间'); return; }
    const at = new Date(draftScheduleAt);
    if (isNaN(at.getTime()) || at.getTime() <= Date.now()) { setMsg('定时发送时间要晚于现在'); return; }
    const next = drafts.map(x => x.id === d.id ? { ...x, scheduled_at: at.toISOString() } : x);
    setDrafts(next);
    persistBroadcastDrafts(next);
    setDraftScheduleId(null);
    setMsg(`草稿「${d.name}」已设定时 ${fmtStart(at.toISOString())}，恢复到编辑区后按该时间定时发布`);
  }

  // wo55-159 清除草稿定时：只清本机草稿的 scheduled_at，草稿内容不动。
  function clearDraftSchedule(d: BroadcastDraft) {
    const next = drafts.map(x => x.id === d.id ? { ...x, scheduled_at: null } : x);
    setDrafts(next);
    persistBroadcastDrafts(next);
    setDraftScheduleId(null);
    setMsg(`草稿「${d.name}」的定时已清除`);
  }
  async function batchRevoke() {
    const rows = list.filter(r => selectedBroadcastIds.includes(r.id));
    if (!rows.length) { setMsg('先勾选要撤回的公告'); return; }
    const ok = await confirmDialog(`批量撤回已选的 ${rows.length} 条公告？只对进行中/待发布的生效，已撤回/已过期的会跳过。`, { confirmText: '批量撤回', danger: true });
    if (!ok) return;
    setBatchBusy(true);
    setBatchSummary(null);
    let done = 0;
    const failed: { name: string; reason: string }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const row of rows) {
      if (!isBatchRevocable(row)) { skipped.push({ name: broadcastName(row), reason: stateOf(row) }); continue; }
      const { error } = await supabase.from('admin_broadcasts').update({ revoked: true }).eq('id', row.id);
      if (error) { failed.push({ name: broadcastName(row), reason: adminErrorMessage(error) }); continue; }
      await alog('broadcast_revoke', { id: row.id, kind: row.kind });
      done += 1;
    }
    setBatchBusy(false);
    setSelectedBroadcastIds([]);
    setBatchSummary({ title: '批量撤回', ok: done, failed, skipped });
    setMsg(`批量撤回完成：成功 ${done} 条，失败 ${failed.length} 条，跳过 ${skipped.length} 条`);
    void load();
  }

  // wo55-104 打开批量改定时面板：默认取下一小时整点（站内 AdminDateTimePicker 的默认时间）。
  function openBatchReschedule() {
    if (!selectedBroadcastIds.length) { setMsg('先勾选要改定时的公告'); return; }
    setBatchStartAt(defaultScheduleISO());
    setRescheduleOpen(true);
  }

  // wo55-104/105 批量改定时：执行前站内二次确认；逐条改 starts_at，
  // 只对待发布的生效，其余跳过并说明。
  async function batchReschedule() {
    const rows = list.filter(r => selectedBroadcastIds.includes(r.id));
    if (!rows.length) { setMsg('先勾选要改定时的公告'); return; }
    if (!batchStartAt) { setMsg('先选统一发布时间'); return; }
    const at = new Date(batchStartAt);
    if (isNaN(at.getTime()) || at.getTime() <= Date.now()) { setMsg('发布时间要晚于现在'); return; }
    const ok = await confirmDialog(`把已选的 ${rows.length} 条公告统一改到 ${fmtStart(at.toISOString())} 发布？只对待发布的生效，其余会跳过。`, { confirmText: '确认改定时' });
    if (!ok) return;
    setBatchBusy(true);
    setBatchSummary(null);
    const iso = at.toISOString();
    let done = 0;
    const failed: { name: string; reason: string }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const row of rows) {
      if (!isScheduled(row)) { skipped.push({ name: broadcastName(row), reason: stateOf(row) }); continue; }
      const { error } = await supabase.from('admin_broadcasts').update({ starts_at: iso }).eq('id', row.id);
      if (error) { failed.push({ name: broadcastName(row), reason: adminErrorMessage(error) }); continue; }
      await alog('broadcast_reschedule', { id: row.id, kind: row.kind, starts_at: iso });
      done += 1;
    }
    setBatchBusy(false);
    setSelectedBroadcastIds([]);
    setRescheduleOpen(false);
    setBatchSummary({ title: '批量改定时', ok: done, failed, skipped });
    setMsg(`批量改定时完成：成功 ${done} 条，失败 ${failed.length} 条，跳过 ${skipped.length} 条`);
    void load();
  }

  async function toggleDetail(row: BroadcastRow) {
    if (expanded === row.id) { setExpanded(null); return; }
    setExpanded(row.id);
    setLoadingDetail(true);
    const { data } = await supabase.from('broadcast_receipts')
      .select('broadcast_id, user_id, status, region, answer, updated_at')
      .eq('broadcast_id', row.id)
      .order('updated_at', { ascending: false });
    const recs = (data ?? []) as ReceiptRow[];
    setRespondents(recs);
    const { data: deliveryData } = await supabase.from('broadcast_deliveries')
      .select('broadcast_id, user_id, created_at, first_viewed_at, last_viewed_at, view_count, clicked_at, click_count, dismissed_at')
      .eq('broadcast_id', row.id)
      .order('created_at', { ascending: true });
    const currentDeliveries = (deliveryData ?? []) as DeliveryRow[];
    setDeliveryRows(currentDeliveries);
    const stat = {
      received: currentDeliveries.length,
      viewed: currentDeliveries.filter(item => !!item.first_viewed_at).length,
      clicks: currentDeliveries.reduce((sum, item) => sum + item.click_count, 0),
      pending: currentDeliveries.filter(item => !item.first_viewed_at).length,
    };
    setDeliveryStats(previous => ({ ...previous, [row.id]: stat }));
    // 展开名单时顺手用最新回执刷新这一条的计数，避免列表计数还是打开页面时的旧数。
    const agg: Record<string, number> = {};
    recs.forEach(r => { agg[r.status] = (agg[r.status] ?? 0) + 1; });
    setCounts(prev => ({ ...prev, [row.id]: agg }));
    if (recs.length || currentDeliveries.length) {
      const ids = [...new Set([...recs.map(r => r.user_id), ...currentDeliveries.map(r => r.user_id)])];
      const { data: profs } = await supabase.from('profiles').select('id, display_name, username').in('id', ids);
      const map: Record<string, string> = {};
      (profs ?? []).forEach((p: { id: string; display_name: string | null; username: string | null }) => {
        map[p.id] = p.display_name || p.username || '成员';
      });
      setNames(map);
    }
    setLoadingDetail(false);
  }

  // 复制名单：把当前展开的回执整理成纯文本（按状态分组，填写带原文），粘到微信/文档里就能用。
  async function copyRespondents(row: BroadcastRow) {
    if (!respondents.length) { setMsg('还没有回执可复制'); return; }
    const name = (id: string) => names[id] ?? '成员';
    const lines: string[] = [`${row.title || KIND_LABEL[row.kind]} · 回执名单`];
    if (row.kind === 'vote') {
      rowOptions(row).forEach(opt => {
        const who = respondents.filter(r => r.status === 'voted' && r.answer === opt).map(r => name(r.user_id));
        if (who.length) lines.push(`投票-${opt}（${who.length} 人）：${who.join('、')}`);
      });
      respondents.filter(r => r.status !== 'voted')
        .forEach(r => lines.push(`${statusLabel(row.kind, r.status)}：${name(r.user_id)}`));
    } else if (row.kind === 'form') {
      respondents.forEach(r => {
        lines.push(r.status === 'submitted'
          ? `${name(r.user_id)}：${r.answer ?? ''}`
          : `${statusLabel(row.kind, r.status)}：${name(r.user_id)}`);
      });
    } else {
      const byStatus = new Map<string, string[]>();
      respondents.forEach(r => {
        const label = statusLabel(row.kind, r.status);
        const entry = name(r.user_id) + (r.region ? `（${r.region}）` : '');
        byStatus.set(label, [...(byStatus.get(label) ?? []), entry]);
      });
      byStatus.forEach((who, label) => lines.push(`${label}：${who.join('、')}`));
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setMsg('名单已复制，去微信或文档里粘贴即可');
    } catch {
      setMsg('复制失败：这个浏览器不允许直接复制');
    }
  }

  // wo55-177 复制单条广播的标题 + 正文：写法复用 AdminNotificationCenter
  // wo55-018（剪贴板不可用时用临时文本域兜底），复制成功给轻提示。
  async function copyBroadcastText(row: BroadcastRow) {
    const text = (row.title || '（无标题）') + (row.body ? '\n' + row.body : '');
    try {
      await navigator.clipboard.writeText(text);
      setMsg('已复制该条广播的标题与正文。');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setMsg('已复制该条广播的标题与正文。');
      } catch {
        setMsg('复制失败：当前浏览器不允许访问剪贴板，请手动复制。');
      }
      ta.remove();
    }
  }

  function openPreview() {
    setPvVote('');
    setPvForm('');
    setPreview(true);
  }

  // 记录状态药丸：进行中 / 待发布 / 已过期 / 已撤回。
  function statePill(row: BroadcastRow): string {
    if (row.revoked) return 'is-error';
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return 'is-warning';
    if (row.starts_at && new Date(row.starts_at).getTime() > Date.now()) return 'is-waiting';
    return 'is-healthy';
  }

  function stateOf(row: BroadcastRow): string {
    if (row.revoked) return '已撤回';
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return '已过期';
    if (row.starts_at && new Date(row.starts_at).getTime() > Date.now()) return `待发布 · ${fmtStart(row.starts_at)}发布`;
    return '进行中';
  }

  // wo55-087 定时倒计时显示：按分钟取整；已过发布时间但未生效的显示「已到发布时间」。
  function countdownText(row: BroadcastRow): string | null {
    if (!row.starts_at || row.revoked) return null;
    const diffMs = new Date(row.starts_at).getTime() - nowMs;
    if (diffMs <= 0) return '已到发布时间';
    const mins = Math.floor(diffMs / 60000);
    if (mins <= 0) return '将于 1 分钟内发布';
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    const rem = mins % 60;
    if (days > 0) return hours > 0 ? `将于 ${days} 天 ${hours} 小时后发布` : `将于 ${days} 天后发布`;
    if (hours > 0) return rem > 0 ? `将于 ${hours} 小时 ${rem} 分钟后发布` : `将于 ${hours} 小时后发布`;
    return `将于 ${mins} 分钟后发布`;
  }

  // wo55-086 待发布判定：starts_at 在未来且未撤回。
  function isScheduled(row: BroadcastRow): boolean {
    return !row.revoked && !!row.starts_at && new Date(row.starts_at).getTime() > nowMs;
  }

  // wo55-176 广播历史状态分类（供状态筛选与条数统计）：已撤回 = revoked；
  // 待发送 = isScheduled（starts_at 在未来且未撤回）；其余未撤回的都算
  // 已生效（starts_at 为空或已过发布时间；已过期但未撤回的也在这里）。
  function historyStatusOf(row: BroadcastRow): 'active' | 'scheduled' | 'revoked' {
    if (row.revoked) return 'revoked';
    if (isScheduled(row)) return 'scheduled';
    return 'active';
  }

  // wo55-103 可批量撤回：进行中/待发布（未撤回且未过期）才生效，其余跳过。
  function isBatchRevocable(row: BroadcastRow): boolean {
    if (row.revoked) return false;
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return false;
    return true;
  }

  function broadcastName(row: BroadcastRow): string {
    return row.title || KIND_LABEL[row.kind] || '（无标题）';
  }

  // wo55-103 勾选：单条切换 / 全选本页（列表只拉最近 30 条，全选即本页全部）。
  function toggleBroadcastSelect(id: number) {
    setSelectedBroadcastIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }
  function toggleBroadcastAll() {
    // wo55-123 全选本页只选当前筛选出的历史，不把筛掉的行也勾上。
    setSelectedBroadcastIds(prev =>
      filteredHistoryList.length > 0 && filteredHistoryList.every(r => prev.includes(r.id)) ? [] : filteredHistoryList.map(r => r.id));
  }

  function countText(row: BroadcastRow): string {
    const delivery = deliveryStats[row.id];
    if (delivery) return `送达 ${delivery.received} · 已查看 ${delivery.viewed} · 待查看 ${delivery.pending} · 点击 ${delivery.clicks}`;
    const c = counts[row.id] ?? {};
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    if (!total) return '暂无收件记录';
    const parts = Object.entries(c).map(([s, n]) => `${statusLabel(row.kind, s)} ${n}`);
    return `回执 ${total}：${parts.join(' · ')}`;
  }

  // 列表里关联版本的显示名；版本列表还没拉到时只显示记录 id。
  function releaseName(id: number): string {
    const r = releases.find(x => x.id === id);
    return r ? `${r.version_name} · #${r.version_code}` : `版本记录 #${id}`;
  }

  const inputStyle: React.CSSProperties = { width: '100%', padding: '9px 11px', borderRadius: 10, border: '1px solid rgba(0,0,0,.2)', fontSize: 14, background: '#fff', color: 'rgba(0,0,0,0.88)', boxSizing: 'border-box' };

  const pvOptions = [...new Set(optionsText.split('\n').map(s => s.trim()).filter(s => s.length > 0))].slice(0, 6);
  const selectedRelease = releases.find(r => String(r.id) === releaseId);
  const pickedTemplate = templates.find(t => String(t.id) === templatePick);
  // wo55-085 本地模板下拉当前选中项与被删掉的内置模板（用来决定是否显示「恢复内置模板」）。
  const pickedLocalTemplate = localTemplates.find(t => t.id === localTemplatePick);
  const missingBuiltins = BUILTIN_LOCAL_TEMPLATES.filter(b => !localTemplates.some(t => t.id === b.id));
  // 更新日志式汇总（featuredrop ChangelogWidget 思路）：只按现有字段统计，不改数据。
  const stateCounts = useMemo(() => {
    const now = Date.now();
    const counts = { active: 0, scheduled: 0, expired: 0, revoked: 0 };
    list.forEach(row => {
      if (row.revoked) counts.revoked += 1;
      else if (row.expires_at && new Date(row.expires_at).getTime() < now) counts.expired += 1;
      else if (row.starts_at && new Date(row.starts_at).getTime() > now) counts.scheduled += 1;
      else counts.active += 1;
    });
    return counts;
  }, [list]);
  const nowDate = new Date();
  // wo55-140 待发送队列：starts_at 在未来且未撤回的公告（与 wo55-086 的
  // isScheduled 同一判定），按发布时间升序排；每分钟跟 nowMs 刷新。
  // wo55-227：排序方向由 scheduleSort 控制，默认最近发布在前；只切
  // 展示顺序，不改定时数据。
  const scheduledQueue = useMemo(() => {
    const queue = list.filter(row => isScheduled(row));
    queue.sort((a, b) => {
      const diff = new Date(a.starts_at as string).getTime() - new Date(b.starts_at as string).getTime();
      return scheduleSort === 'soonest' ? diff : -diff;
    });
    return queue;
  }, [list, nowMs, scheduleSort]);
  // wo55-142 广播阅读率汇总：复用已有的 deliveryStats 聚合全部历史，
  // 不新查表；无送达时平均阅读率显示「暂无数据」，不编造数字。
  const deliveryTotals = useMemo(() => {
    let received = 0, viewed = 0, clicks = 0;
    Object.values(deliveryStats).forEach(s => { received += s.received; viewed += s.viewed; clicks += s.clicks; });
    return { received, viewed, clicks };
  }, [deliveryStats]);
  const readRateText = deliveryTotals.received > 0
    ? `${Math.round((deliveryTotals.viewed / deliveryTotals.received) * 100)}%`
    : '暂无数据';
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const nowLocalMin = `${nowDate.getFullYear()}-${pad2(nowDate.getMonth() + 1)}-${pad2(nowDate.getDate())}T${pad2(nowDate.getHours())}:${pad2(nowDate.getMinutes())}`;

  return (
    <div>
      <div className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">常用模板</h3>
            <p className="admin-pro-panel-sub">
              {templates.length === 0
                ? '暂无模板。在下面把广播填好，点「存为模板」，下次选一下就能直接套用，不用重打。'
                : '选一个模板会把类型、标题、正文、投票选项和可见范围填进下面的发布表单（指定成员名单和发布时间不入模板）。'}
            </p>
          </div>
          <span className="admin-pro-panel-count">共 {templates.length} 个模板</span>
        </div>
        <div className="admin-pro-actions-row" style={{ marginBottom: 0 }}>
          <OptionSheet
            value={templatePick}
            options={[{ value: '', label: '不使用模板' }, ...templates.map(t => ({ value: String(t.id), label: `${t.name}（${KIND_LABEL[t.kind] ?? t.kind}）` }))]}
            onChange={applyTemplate}
            buttonText={pickedTemplate ? `模板：${pickedTemplate.name}` : '选择模板'}
            title="常用模板"
            buttonStyle={SHEET_BTN}
          />
          <button type="button" className="mini ghost" onClick={() => void saveTemplate()}>存为模板</button>
          {pickedTemplate && (
            <button type="button" className="mini ghost" onClick={() => void deleteTemplate()}>删除所选模板</button>
          )}
        </div>
      </div>

      {/* wo55-084/085 本地模板：存在这台设备的浏览器里，不占服务器；与上面
          的服务器模板互不干扰。选用后把类型/标题/正文/按钮文字/可见范围填进下面表单。 */}
      <div className="admin-pro-panel" style={{ marginTop: 12 }}>
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">本地模板</h3>
            <p className="admin-pro-panel-sub">
              存在这台设备的浏览器里，不占服务器。选一个模板会把类型、标题、正文、按钮文字和可见范围填进下面的发布表单（指定成员名单和发布时间不入模板）。
            </p>
          </div>
          <span className="admin-pro-panel-count">共 {localTemplates.length} 个模板</span>
        </div>
        <div className="admin-pro-actions-row" style={{ marginBottom: 0 }}>
          <OptionSheet
            value={localTemplatePick}
            options={[{ value: '', label: '不使用模板' }, ...localTemplates.map(t => ({ value: t.id, label: `${t.name}（${KIND_LABEL[t.kind] ?? t.kind}）${t.builtin ? ' · 内置' : ''}` }))]}
            onChange={applyLocalTemplate}
            buttonText={pickedLocalTemplate ? `模板：${pickedLocalTemplate.name}` : '选择本地模板'}
            title="本地模板"
            buttonStyle={SHEET_BTN}
          />
          <button type="button" className="mini ghost" onClick={() => void saveLocalTemplate()}>存为模板</button>
          {missingBuiltins.length > 0 && (
            <button type="button" className="mini ghost" onClick={restoreBuiltinTemplates}>恢复内置模板</button>
          )}
        </div>
        {localTemplates.length > 0 && (
          <div style={{ marginTop: 8 }}>
            {localTemplates.map(t => (
              <div key={t.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', borderTop: '1px dashed rgba(43,33,19,.08)', fontSize: 13, color: '#2b2113', flexWrap: 'wrap' }}>
                <strong>{t.name}</strong>
                {t.builtin && <span style={{ fontSize: 11.5, color: '#7a6a55' }}>内置</span>}
                <span style={{ color: '#7a6a55' }}>{KIND_LABEL[t.kind] ?? t.kind} · {AUDIENCE_LABEL[t.audience] ?? t.audience}</span>
                {!t.builtin && t.createdAt && <span style={{ color: '#7a6a55' }}>{new Date(t.createdAt).toLocaleDateString()} 保存</span>}
                <span style={{ flex: 1 }} />
                <button type="button" className="mini ghost" onClick={() => applyLocalTemplate(t.id)}>选用</button>
                <button type="button" className="mini ghost" onClick={() => void deleteLocalTemplate(t.id)}>删除</button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* wo55-121 公告草稿箱：编辑中的未发内容存在本机浏览器，不占服务器、
          不调后端；恢复到编辑区后仍可改，改完再发布或再存草稿。 */}
      <div className="admin-pro-panel" style={{ marginTop: 12 }}>
        <div className="admin-pro-panel-head">
          <div>
            {/* wo55-178 草稿箱标题旁显示草稿数量徽标（如「草稿箱（3）」）。 */}
            <h3 className="admin-pro-panel-title" data-wo="wo55-178">公告草稿箱{drafts.length > 0 ? `（${drafts.length}）` : ''}</h3>
            <p className="admin-pro-panel-sub">
              正在编辑还没发布的公告可以先存为草稿（只存在这台设备的浏览器里）。恢复会把类型、标题、正文、按钮文字、可见范围、样式和投票选项填回下面的发布表单。
            </p>
          </div>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="admin-pro-panel-count">共 {drafts.length} 份草稿</span>
            {/* wo55-178 清空全部草稿：站内二次确认，只清本机草稿，不动已发布公告。 */}
            <button type="button" className="mini ghost" data-wo="wo55-178" disabled={drafts.length === 0} onClick={() => void clearAllDrafts()}>清空全部草稿</button>
          </span>
        </div>
        {/* wo55-200 草稿箱按名称搜索：按草稿名称或标题关键词筛本机草稿，只改列表显示，不改草稿内容。 */}
        {drafts.length > 0 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '10px 0 4px' }}>
            <input
              style={{ ...inputStyle, width: 220, maxWidth: '100%' }}
              value={draftQuery}
              onChange={e => setDraftQuery(e.target.value)}
              maxLength={40}
              placeholder="按草稿名称搜索"
              aria-label="按草稿名称搜索"
            />
            {draftQuery.trim() && (
              <>
                <span style={{ fontSize: 12.5, color: '#7a6a55' }}>找到 {filteredDrafts.length} 份</span>
                <button type="button" className="mini ghost" onClick={() => setDraftQuery('')}>清除搜索</button>
              </>
            )}
          </div>
        )}
        {/* wo55-298 草稿箱按「有定时/无定时」筛选：有定时的草稿含 scheduled_at
            （wo55-159 草稿定时），无定时的不含；只筛本机草稿列表，与名称搜索叠加，附条数。 */}
        {drafts.length > 0 && (
          <div data-wo="wo55-298" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0 4px', alignItems: 'center' }} role="group" aria-label="草稿按定时筛选">
            <span style={{ fontSize: 12, color: '#7a6a55' }}>定时：</span>
            <button type="button" className={['admin-pro-chip', draftScheduleFilter === 'all' ? 'is-active' : ''].join(' ')}
              aria-pressed={draftScheduleFilter === 'all'} onClick={() => setDraftScheduleFilter('all')}>全部草稿 {drafts.length}</button>
            <button type="button" className={['admin-pro-chip', draftScheduleFilter === 'scheduled' ? 'is-active' : ''].join(' ')}
              aria-pressed={draftScheduleFilter === 'scheduled'} onClick={() => setDraftScheduleFilter(current => current === 'scheduled' ? 'all' : 'scheduled')}>有定时 {draftScheduleCounts.scheduled}</button>
            <button type="button" className={['admin-pro-chip', draftScheduleFilter === 'unscheduled' ? 'is-active' : ''].join(' ')}
              aria-pressed={draftScheduleFilter === 'unscheduled'} onClick={() => setDraftScheduleFilter(current => current === 'unscheduled' ? 'all' : 'unscheduled')}>无定时 {draftScheduleCounts.unscheduled}</button>
          </div>
        )}
        {drafts.length === 0 ? (
          <p className="admin-pro-empty" style={{ margin: 0 }}>还没有草稿。在下面把公告填好，点「存为草稿」即可。</p>
        ) : filteredDrafts.length === 0 ? (
          <p className="admin-pro-empty" style={{ margin: 0 }}>{draftQuery.trim()
            ? `没有名称或标题匹配「${draftQuery.trim()}」的草稿。`
            : draftScheduleFilter === 'scheduled'
              ? '没有设定时发送的草稿。'
              : '没有未设定时的草稿。'}</p>
        ) : (
          <div>
            {filteredDrafts.map(d => (
              <div key={d.id}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', borderTop: '1px dashed rgba(43,33,19,.08)', fontSize: 13, color: '#2b2113', flexWrap: 'wrap' }}>
                  <strong>{d.name}</strong>
                  <span style={{ color: '#7a6a55' }}>{KIND_LABEL[d.kind] ?? d.kind} · {d.title || '（无标题）'}</span>
                  {d.createdAt && <span style={{ color: '#7a6a55' }}>{new Date(d.createdAt).toLocaleDateString()} 保存</span>}
                  {/* wo55-159 草稿定时：已设的定时时间直接显示在行里。 */}
                  {d.scheduled_at && <span style={{ color: '#7a6a55' }}>草稿定时：{fmtStart(d.scheduled_at)}发布</span>}
                  <span style={{ flex: 1 }} />
                  <button type="button" className="mini ghost" onClick={() => applyDraft(d.id)}>恢复到编辑区</button>
                  <button type="button" className="mini ghost" onClick={() => openDraftSchedule(d)}>草稿定时</button>
                  <button type="button" className="mini ghost" onClick={() => void deleteDraft(d.id)}>删除</button>
                </div>
                {/* wo55-159 草稿定时面板：站内 AdminDateTimePicker 选时间，只存本机草稿、不发布；可清除已设的定时。 */}
                {draftScheduleId === d.id && (
                  <div style={{ border: '1px solid rgba(0,0,0,.15)', borderRadius: 10, padding: '10px', margin: '4px 0 8px', background: '#fff' }}>
                    <p style={{ ...mut, margin: '0 0 8px' }}>草稿定时：给「{d.name}」设定时发送时间（北京时间），只保存在本机草稿里；恢复到编辑区后按该时间定时发布。</p>
                    <AdminDateTimePicker value={draftScheduleAt} onChange={setDraftScheduleAt} />
                    <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="mini" onClick={() => saveDraftSchedule(d)}>保存草稿定时</button>
                      {d.scheduled_at && <button type="button" className="mini ghost" onClick={() => clearDraftSchedule(d)}>清除定时</button>}
                      <button type="button" className="mini ghost" onClick={() => setDraftScheduleId(null)}>取消</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="admin-pro-panel" style={{ marginTop: 12 }}>
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">发布弹窗</h3>
            <p className="admin-pro-panel-sub">
              普通弹窗：可配置图片、站内跳转、重点/紧凑样式、最多展示次数和重复间隔，后台记录查看与点击。位置征集：成员自愿共享城市 / 地区，本人点同意才定位，定位估算误差不超过 1000 米才采用，不存精确坐标。投票征集：成员选一项，后台看票数和名单。填写征集：成员填一段文字提交。报名：成员选参加 / 不参加，后台自动统计。软件版更新：选一个已发布版本，标题和更新说明自动带入，只发给软件版成员，成员端点「下载并更新」。远程刷新：不弹窗，成员在网站时会自动刷新到最新页面。可见范围可选全部 / 仅软件版 / 仅网页版 / 指定成员或保存的成员分组，支持有效期和撤回。定时发布按预约时间生效，成员在下一轮页面同步时收到；发布前可以预览，发布后可以催办。
            </p>
          </div>
        </div>
        <div className="admin-pro-actions-row">
          <OptionSheet value={kind} options={KIND_OPTIONS} onChange={handleKindChange} buttonText={KIND_LABEL[kind]} title="弹窗类型" buttonStyle={SHEET_BTN} />
          {kind === 'app_update' ? (
            <span style={{ ...SHEET_BTN, display: 'inline-flex', alignItems: 'center', opacity: .75, cursor: 'not-allowed' }}>仅软件版（软件版更新固定）</span>
          ) : (
            <OptionSheet value={audience} options={AUDIENCE_OPTIONS} onChange={setAudience} buttonText={AUDIENCE_LABEL[audience]} title="可见范围" buttonStyle={SHEET_BTN} />
          )}
          <OptionSheet value={exp} options={EXP_OPTIONS} onChange={setExp} buttonText={EXP_OPTIONS.find(o => o.value === exp)?.label ?? '不过期'} title="有效期" buttonStyle={SHEET_BTN} />
          <OptionSheet value={whenMode} options={WHEN_OPTIONS} onChange={setWhenMode} buttonText={whenMode === 'later' ? '定时发布' : '立即发布'} title="发布时间" buttonStyle={SHEET_BTN} />
        </div>
        {whenMode === 'later' && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '0 0 10px' }}>
            <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>发布时间：</span>
            <div style={{ width: 230, maxWidth: '100%' }}>
              <DateTimeField
                value={startAt}
                onChange={setStartAt}
                mode="datetime"
                min={nowLocalMin}
                placeholder="选择日期和时间"
                style={{ margin: 0, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(0,0,0,.25)', background: '#fff', color: 'rgba(0,0,0,0.88)', fontSize: 13.5 }}
              />
            </div>
            <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>到点自动发出，不用守着。</span>
          </div>
        )}
        {kind === 'app_update' && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '0 0 10px' }}>
            <OptionSheet
              value={releaseId}
              options={releases.map(r => ({ value: String(r.id), label: `${r.version_name} · #${r.version_code}${r.force_update ? ' · 强制更新' : ''}` }))}
              onChange={applyRelease}
              buttonText={selectedRelease ? `版本：${selectedRelease.version_name}` : '选择已发布版本'}
              title="选择软件版本"
              buttonStyle={SHEET_BTN}
            />
            {selectedRelease && <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>最低版本 {selectedRelease.min_code} · {new Date(selectedRelease.published_at).toLocaleDateString()}发布</span>}
          </div>
        )}
        {kind === 'app_update' && releasesLoaded && releases.length === 0 && (
          <p style={{ ...mut, margin: '0 0 10px' }}>还没有已发布的软件版本，先在「软件运营」里发布版本再来选。</p>
        )}
        {kind === 'app_update' && !releasesLoaded && (
          <p style={{ ...mut, margin: '0 0 10px' }}>正在加载已发布版本…</p>
        )}
        {audience === 'selected' && (
          <div style={{ border: '1px solid rgba(0,0,0,.15)', borderRadius: 10, padding: '10px', marginBottom: 10, background: '#fff' }}>
            <p style={{ ...mut, margin: '0 0 8px' }}>成员定向触达 · 预计接收 {selectedIds.length} 人</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              <OptionSheet value={roleFilter} options={[{value:'member',label:'普通成员'},{value:'admin',label:'管理员'},{value:'all',label:'所有角色'}]} onChange={setRoleFilter} buttonText={roleFilter==='all'?'所有角色':roleFilter==='admin'?'管理员':'普通成员'} title="成员角色" buttonStyle={SHEET_BTN} />
              <OptionSheet value={registrationFilter} options={[{value:'all',label:'不限注册时间'},{value:'7',label:'近 7 天注册'},{value:'30',label:'近 30 天注册'},{value:'90',label:'近 90 天注册'}]} onChange={setRegistrationFilter} buttonText={registrationFilter==='all'?'不限注册时间':`近 ${registrationFilter} 天注册`} title="注册时间" buttonStyle={SHEET_BTN} />
              <OptionSheet value={activityFilter} options={[{value:'all',label:'不限活跃状态'},{value:'active30',label:'近 30 天活跃'},{value:'inactive30',label:'超过 30 天未活跃'}]} onChange={setActivityFilter} buttonText={activityFilter==='all'?'不限活跃状态':activityFilter==='active30'?'近 30 天活跃':'超过 30 天未活跃'} title="活跃情况" buttonStyle={SHEET_BTN} />
              <OptionSheet value={platformFilter} options={[{value:'all',label:'全部端'},{value:'web',label:'网页版'},{value:'mobile',label:'软件版'}]} onChange={setPlatformFilter} buttonText={platformFilter==='all'?'全部端':platformFilter==='mobile'?'软件版':'网页版'} title="使用端" buttonStyle={SHEET_BTN} />
              <button type="button" className="mini ghost" onClick={applyMemberFilters}>按条件筛选</button>
            </div>
            {groups.length > 0 && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <OptionSheet value={selectedGroup} options={[{value:'',label:'选择已保存分组'}, ...groups.map(group => ({value:String(group.id),label:group.name}))]} onChange={applySavedGroup} buttonText={groups.find(group=>String(group.id)===selectedGroup)?.name ?? '载入保存的分组'} title="成员分组" buttonStyle={SHEET_BTN} />
                <button type="button" className="mini ghost" onClick={() => void saveSelectedGroup()}>将当前名单保存为分组</button>
                <button type="button" className="mini ghost" disabled={!selectedGroup} onClick={() => void deleteSelectedGroup()}>删除所选分组</button>
              </div>
            )}
            {groups.length === 0 && <button type="button" className="mini ghost" style={{ marginBottom: 8 }} onClick={() => void saveSelectedGroup()}>将当前名单保存为分组</button>}
            {members.length === 0
              ? <p style={mut}>正在加载成员名单…</p>
              : <div style={{ maxHeight: 190, overflowY: 'auto', borderTop: '1px solid rgba(0,0,0,.08)' }}>
                {members.map(m => (
                  <label key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 2px', fontSize: 13.5, color: 'rgba(0,0,0,0.88)', cursor: 'pointer' }}>
                    <input type="checkbox" checked={selectedIds.includes(m.id)} onChange={() => toggleTarget(m.id)} />
                    <span style={{ flex: 1 }}>{m.label}</span>
                    <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 11.5 }}>{m.role==='super_admin'?'超级管理员':m.role==='admin'?'管理员':'成员'}</span>
                  </label>
                ))}
              </div>}
            <p style={{ ...mut, margin: '7px 0 0' }}>可按角色、注册日期、近 30 天活跃状态与使用端筛选；也可保存或载入手动分组，再逐个调整收件人。</p>
          </div>
        )}
        {kind === 'refresh' && (
          <p style={{ ...mut, margin: '0 0 8px' }}>远程刷新不用填标题和正文，发布后成员的页面会自动刷新一次；谁刷新了会记在下面的回执名单里。</p>
        )}
        <div className="admin-pro-field">
          <label htmlFor="admin-broadcast-title">弹窗标题</label>
          <input id="admin-broadcast-title" style={inputStyle} value={title} onChange={e => setTitle(e.target.value)} maxLength={60}
            placeholder={kind === 'location' ? '标题（留空用「位置共享邀请」）' : kind === 'vote' ? '投票问题（标题，必填）' : kind === 'app_update' ? '标题（选版本后自动带入，可改）' : '弹窗标题'} />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="admin-broadcast-body">弹窗正文</label>
          <textarea id="admin-broadcast-body" style={{ ...inputStyle, minHeight: 76, resize: 'vertical' }} value={body} onChange={e => setBody(e.target.value)} maxLength={500}
            placeholder={kind === 'location' ? '说明为什么想收集大家的城市 / 地区（会显示在弹窗里）' : kind === 'vote' ? '补充说明（可留空）' : kind === 'form' ? '说明要收集什么（会显示在弹窗里）' : kind === 'signup' ? '活动说明：时间、地点、要带什么' : kind === 'app_update' ? '更新说明（选版本后自动带入，可改）' : '弹窗正文'} />
        </div>
        {kind === 'vote' && (
          <div className="admin-pro-field">
            <label htmlFor="admin-broadcast-options">投票选项 · 一行一个，至少 2 个、最多 6 个</label>
            <textarea id="admin-broadcast-options" style={{ ...inputStyle, minHeight: 88, resize: 'vertical' }} value={optionsText} onChange={e => setOptionsText(e.target.value)} maxLength={300}
              placeholder={'投票选项，一行一个，至少 2 个、最多 6 个\n例如：\n周六\n周日'} />
          </div>
        )}
        {(kind === 'popup' || kind === 'app_update') && (
          <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
            <input style={inputStyle} value={buttonLabel} onChange={e => setButtonLabel(e.target.value)} maxLength={12}
              placeholder="关闭按钮文字（默认「知道了」）" />
            <input style={inputStyle} value={imageUrl} onChange={e => setImageUrl(e.target.value)} maxLength={1000}
              placeholder="图片 HTTPS 地址（可选）" />
            <input style={inputStyle} value={actionUrl} onChange={e => setActionUrl(e.target.value)} maxLength={300}
              placeholder="按钮跳转站内路径，例如 /discover（可选）" />
            {actionUrl.trim() && <input style={inputStyle} value={actionLabel} onChange={e => setActionLabel(e.target.value)} maxLength={20}
              placeholder="跳转按钮文字，例如 查看详情" />}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <OptionSheet value={visualStyle} options={VISUAL_STYLE_OPTIONS} onChange={setVisualStyle} buttonText={VISUAL_STYLE_LABEL[visualStyle] ?? '标准样式'} title="弹窗样式" buttonStyle={SHEET_BTN} />
              <OptionSheet value={maxImpressions} options={[{value:'1',label:'显示 1 次'},{value:'2',label:'最多 2 次'},{value:'3',label:'最多 3 次'},{value:'5',label:'最多 5 次'}]} onChange={setMaxImpressions} buttonText={`最多显示 ${maxImpressions} 次`} title="展示次数" buttonStyle={SHEET_BTN} />
              <OptionSheet value={repeatIntervalHours} options={[{value:'1',label:'间隔 1 小时'},{value:'6',label:'间隔 6 小时'},{value:'12',label:'间隔 12 小时'},{value:'24',label:'间隔 24 小时'},{value:'72',label:'间隔 3 天'}]} onChange={setRepeatIntervalHours} buttonText={`间隔 ${repeatIntervalHours} 小时`} title="重复间隔" buttonStyle={SHEET_BTN} />
            </div>
            <p style={{ ...mut, margin: 0 }}>展示次数从成员实际看到弹窗时计数；跳转仅支持站内路径。默认只展示一次。</p>
          </div>
        )}
        <div className="admin-pro-actions-row" style={{ marginBottom: 0 }}>
          <button type="button" className="pri" style={{ width: 'auto', padding: '10px 22px' }} disabled={busy} onClick={() => void publish()}>
            {busy ? '发布中…' : whenMode === 'later' ? '预约发布' : '发布'}
          </button>
          <button type="button" className="mini ghost" onClick={openPreview}>预览效果</button>
          {/* wo55-121 存草稿：只存本机，不调后端、不发布。 */}
          <button type="button" className="mini ghost" onClick={() => void saveDraft()}>存为草稿</button>
        </div>
      </div>

      {/* wo55-140 定时发送队列：只列 starts_at 在未来且未撤回的公告，
          按发布时间升序；每行显示标题、发布时间与倒计时（wo55-087 口径），
          保留「立即发布」快捷按钮（复用 wo55-086 的 publishNow 逻辑）。 */}
      <div className="admin-pro-panel" style={{ marginTop: 12 }}>
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">待发送队列</h3>
            <p className="admin-pro-panel-sub">已预约但还没到发布时间的公告，到点自动生效；也可以点「立即发布」提前发出。</p>
          </div>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span className="admin-pro-panel-count">共 {scheduledQueue.length} 条</span>
            {/* wo55-227 定时队列排序切换：只切展示顺序，不改定时数据。 */}
            <button type="button" className="mini ghost" data-wo="wo55-227" title="点击切换定时队列排序" onClick={() => setScheduleSort(v => v === 'soonest' ? 'latest' : 'soonest')}>
              {scheduleSort === 'soonest' ? '最近发布在前' : '最晚发布在前'}
            </button>
          </span>
        </div>
        {scheduledQueue.length === 0 ? (
          <p className="admin-pro-empty" style={{ margin: 0 }}>暂无待发送的定时公告</p>
        ) : (
          scheduledQueue.map(row => (
            <div key={row.id}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 0', borderTop: '1px dashed rgba(43,33,19,.08)', fontSize: 13, color: '#2b2113', flexWrap: 'wrap' }}>
                <strong>{row.title || '（无标题）'}</strong>
                <span style={{ color: '#7a6a55' }}>{KIND_LABEL[row.kind] ?? row.kind}</span>
                <span style={{ color: '#7a6a55' }}>{row.starts_at ? `${fmtStart(row.starts_at)}发布` : ''}</span>
                {countdownText(row) && <span style={{ color: '#7a6a55' }}>{countdownText(row)}</span>}
                <span style={{ flex: 1 }} />
                {/* wo55-157 编辑定时 / 取消发送：只改未发送的定时项；取消发送即撤回该条定时，不删记录。 */}
                <button type="button" className="mini ghost" onClick={() => openEditSchedule(row)}>编辑定时</button>
                <button type="button" className="mini ghost" onClick={() => void cancelScheduled(row)}>取消发送</button>
                <button type="button" className="mini ghost" disabled={nowPublishing === row.id} onClick={() => void publishNow(row)}>
                  {nowPublishing === row.id ? '发布中…' : '立即发布'}
                </button>
              </div>
              {/* wo55-157 编辑定时面板：站内 AdminDateTimePicker 选新发布时间，只改这一条的 starts_at。 */}
              {editScheduleId === row.id && (
                <div style={{ border: '1px solid rgba(0,0,0,.15)', borderRadius: 10, padding: '10px', margin: '4px 0 8px', background: '#fff' }}>
                  <p style={{ ...mut, margin: '0 0 8px' }}>编辑定时：把「{broadcastName(row)}」改到下面这个时间发布（北京时间）。</p>
                  <AdminDateTimePicker value={editScheduleAt} onChange={setEditScheduleAt} />
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button type="button" className="mini" onClick={() => void saveEditSchedule(row)}>保存新时间</button>
                    <button type="button" className="mini ghost" onClick={() => setEditScheduleId(null)}>取消</button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div className="admin-pro-panel" style={{ marginTop: 12 }}>
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">发布记录与回执</h3>
            <p className="admin-pro-panel-sub">点「看回执名单」展开投票票数、触达记录与逐人回执；撤回后还没看到的成员就不会再收到。</p>
          </div>
          <span className="admin-pro-panel-count">共 {filteredHistoryList.length} 条{filteredHistoryList.length !== list.length ? `（全部 ${list.length} 条）` : ''}</span>
        </div>
        {/* wo55-142 广播阅读率汇总卡：汇总全部历史的送达/已读/点击与平均
            阅读率（已读/送达），复用已有的 deliveryStats 聚合，不新查表。 */}
        <div className="admin-pro-stat-grid">
          <AdminStatCard label="总送达" value={deliveryTotals.received} unit="条" hint="全部历史公告的送达总数" />
          <AdminStatCard label="总已读" value={deliveryTotals.viewed} unit="条" hint="全部历史公告的已读总数" />
          <AdminStatCard label="总点击" value={deliveryTotals.clicks} unit="次" hint="全部历史公告的点击总数" />
          <AdminStatCard label="平均阅读率" value={readRateText} hint={deliveryTotals.received > 0 ? '已读 / 总送达' : '暂无送达数据'} />
        </div>
        <div className="admin-pro-stat-grid">
          <AdminStatCard label="进行中" value={stateCounts.active} unit="条" hint="成员下一轮同步时看到" />
          <AdminStatCard label="待发布" value={stateCounts.scheduled} unit="条" hint="到预约时间自动生效" />
          <AdminStatCard label="已过期" value={stateCounts.expired} unit="条" hint="过期后不再展示" />
          <AdminStatCard label="已撤回" value={stateCounts.revoked} unit="条" hint="回执记录保留" />
        </div>
        {/* wo55-123/124 广播历史筛选：按类型（站内 OptionSheet）+ 按标题或正文
            关键词检索（wo55-252：标题或正文含关键词即命中）；wo55-199 再加按
            可见范围筛选，wo55-176 按状态筛选，wo55-251 按是否定时发送筛选；
            只做前端过滤，不改查询；导出 CSV 以当前筛选结果为准。 */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '10px 0 4px' }}>
          <OptionSheet
            value={historyKind}
            options={[{ value: 'all', label: '全部类型' }, ...KIND_OPTIONS]}
            onChange={setHistoryKind}
            buttonText={historyKind === 'all' ? '全部类型' : KIND_LABEL[historyKind] ?? historyKind}
            title="按类型筛选"
            buttonStyle={SHEET_BTN}
          />
          <input
            style={{ ...inputStyle, width: 200, maxWidth: '100%' }}
            value={historyTitleQuery}
            onChange={e => setHistoryTitleQuery(e.target.value)}
            maxLength={60}
            placeholder="按标题或正文关键词检索"
            aria-label="按标题或正文关键词检索广播历史"
            data-wo="wo55-252"
          />
          {/* wo55-158 按发送人筛选：按记录真实发送人字段 created_by 筛选（站内 OptionSheet，不用原生 select）；无发送人的旧记录单列「未知发送人」。 */}
          <OptionSheet
            value={senderFilter}
            options={[
              { value: 'all', label: '全部发送人' },
              ...senderOptions.known.map(s => ({ value: s.id, label: s.name })),
              ...(senderOptions.hasUnknown ? [{ value: '__unknown__', label: '未知发送人' }] : []),
            ]}
            onChange={setSenderFilter}
            buttonText={senderFilter === 'all' ? '发送人：全部' : senderFilter === '__unknown__' ? '发送人：未知发送人' : `发送人：${senderNames[senderFilter] ?? senderFilter.slice(0, 8)}`}
            title="按发送人筛选"
            buttonStyle={SHEET_BTN}
          />
          {/* wo55-199 广播历史按可见范围筛选：全部可见范围 / 全部 / 仅软件版 /
              仅网页版 / 指定成员 / 其他；条数按当前其他筛选后的列表算。
              注意「全部可见范围」是不筛选，「全部」是可见范围 = 全部的记录。 */}
          <OptionSheet
            value={historyAudience}
            options={[
              { value: 'all', label: `全部可见范围（${historyAudienceCounts.total}）` },
              { value: '__aud_all__', label: `全部（${historyAudienceCounts.all}）` },
              { value: 'app', label: `仅软件版（${historyAudienceCounts.app}）` },
              { value: 'web', label: `仅网页版（${historyAudienceCounts.web}）` },
              { value: 'selected', label: `指定成员（${historyAudienceCounts.selected}）` },
              ...(historyAudienceCounts.other > 0 ? [{ value: '__other__', label: `其他（${historyAudienceCounts.other}）` }] : []),
            ]}
            onChange={setHistoryAudience}
            buttonText={historyAudience === 'all' ? '可见范围：全部' : historyAudience === '__aud_all__' ? `可见范围：全部（${historyAudienceCounts.all}）` : historyAudience === '__other__' ? `可见范围：其他（${historyAudienceCounts.other}）` : `可见范围：${AUDIENCE_LABEL[historyAudience] ?? historyAudience}（${historyAudienceCounts[historyAudience as 'app' | 'web' | 'selected']}）`}
            title="按可见范围筛选"
            buttonStyle={SHEET_BTN}
          />
          {/* wo55-176 广播历史按状态筛选：全部 / 已生效 / 待发送 / 已撤回；
              待发送复用 wo55-086 的判定（starts_at 在未来且未撤回），已生效
              = 已过发布时间且未撤回；条数按当前其他筛选后的列表算。 */}
          <span data-wo="wo55-176">
            <OptionSheet
              value={historyStatus}
              options={[
                { value: 'all', label: `全部状态（${historyStatusCounts.all}）` },
                { value: 'active', label: `已生效（${historyStatusCounts.active}）` },
                { value: 'scheduled', label: `待发送（${historyStatusCounts.scheduled}）` },
                { value: 'revoked', label: `已撤回（${historyStatusCounts.revoked}）` },
              ]}
              onChange={v => setHistoryStatus(v as 'all' | 'active' | 'scheduled' | 'revoked')}
              buttonText={historyStatus === 'all' ? '状态：全部' : historyStatus === 'active' ? `状态：已生效（${historyStatusCounts.active}）` : historyStatus === 'scheduled' ? `状态：待发送（${historyStatusCounts.scheduled}）` : `状态：已撤回（${historyStatusCounts.revoked}）`}
              title="按状态筛选"
              buttonStyle={SHEET_BTN}
            />
          </span>
          {/* wo55-251 广播历史按是否定时发送筛选（顶替原项「复制为新广播」，
              见上方 state 注释）：全部 / 定时发送 / 立即发送；定时 = starts_at
              非空（不管是否已到时间），立即 = starts_at 为空；条数按当前其他
              筛选后的列表算。与状态筛选里的「待发送」不同（那只算还没到时间的
              定时广播）。 */}
          <span data-wo="wo55-251">
            <OptionSheet
              value={historyScheduledFilter}
              options={[
                { value: 'all', label: `全部发送方式（${historyScheduledCounts.total}）` },
                { value: 'scheduled', label: `定时发送（${historyScheduledCounts.scheduled}）` },
                { value: 'immediate', label: `立即发送（${historyScheduledCounts.immediate}）` },
              ]}
              onChange={v => setHistoryScheduledFilter(v as 'all' | 'scheduled' | 'immediate')}
              buttonText={historyScheduledFilter === 'all' ? '发送方式：全部' : historyScheduledFilter === 'scheduled' ? `发送方式：定时发送（${historyScheduledCounts.scheduled}）` : `发送方式：立即发送（${historyScheduledCounts.immediate}）`}
              title="按是否定时发送筛选"
              buttonStyle={SHEET_BTN}
            />
          </span>
          {/* wo55-228：导出 CSV 已加送达数/已读数/点击数/阅读率四列（见 exportHistoryCsv）。
              wo55-296：导出 CSV 再加「发送方式」列（定时发送/立即发送，取 starts_at 是否非空，与 wo55-251 同口径）。 */}
          <button type="button" className="mini ghost" data-wo="wo55-228" disabled={!filteredHistoryList.length} onClick={exportHistoryCsv}>导出 CSV</button>
          {/* wo55-307 广播历史按阅读率排序切换：默认 → 高到低 → 低到高循环；
              阅读率取 deliveryStats（已读/送达），无送达记录的排最后。 */}
          <button type="button" className="mini ghost" data-wo="wo55-307" onClick={() => setReadRateSort(current => current === 'none' ? 'desc' : current === 'desc' ? 'asc' : 'none')}>
            {readRateSort === 'none' ? '阅读率排序：默认' : readRateSort === 'desc' ? '阅读率高到低' : '阅读率低到高'}
          </button>
          {/* wo55-326 广播历史按送达数排序切换：默认 → 高到低 → 低到高循环；
              送达数取 deliveryStats（已送达条数），无送达记录的排最后；打开时
              阅读率排序（wo55-307）归回默认，避免两种排序打架。 */}
          <button type="button" className="mini ghost" data-wo="wo55-326" onClick={() => {
            const next = deliveredSort === 'none' ? 'desc' : deliveredSort === 'desc' ? 'asc' : 'none';
            if (next !== 'none') setReadRateSort('none');
            setDeliveredSort(next);
          }}>
            {deliveredSort === 'none' ? '送达数排序：默认' : deliveredSort === 'desc' ? '送达数高到低' : '送达数低到高'}
          </button>
          {(historyKind !== 'all' || historyTitleQuery.trim() || senderFilter !== 'all' || historyStatus !== 'all' || historyAudience !== 'all' || historyScheduledFilter !== 'all' || readRateSort !== 'none' || deliveredSort !== 'none') && (
            <button type="button" className="mini ghost" onClick={() => { setHistoryKind('all'); setHistoryTitleQuery(''); setSenderFilter('all'); setHistoryStatus('all'); setHistoryAudience('all'); setHistoryScheduledFilter('all'); setReadRateSort('none'); setDeliveredSort('none'); }}>清除筛选</button>
          )}
        </div>
        {/* wo55-103/104 公告批量操作栏：勾选后出现批量撤回 / 批量改定时。 */}
        {filteredHistoryList.length > 0 && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '10px 0 4px' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'rgba(0,0,0,0.88)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={filteredHistoryList.every(r => selectedBroadcastIds.includes(r.id))}
                onChange={toggleBroadcastAll}
                aria-label="全选本页公告"
              />
              全选本页
            </label>
            <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>已选 {selectedBroadcastIds.length} 条</span>
            {selectedBroadcastIds.length > 0 && (
              <>
                <button type="button" className="mini ghost" disabled={batchBusy} onClick={() => void batchRevoke()}>批量撤回</button>
                <button type="button" className="mini ghost" disabled={batchBusy} onClick={openBatchReschedule}>批量改定时</button>
                <button type="button" className="mini ghost" onClick={() => { setSelectedBroadcastIds([]); setRescheduleOpen(false); }}>取消选择</button>
              </>
            )}
          </div>
        )}
        {/* wo55-104 批量改定时面板：站内 AdminDateTimePicker 选统一发布时间（北京时间）。 */}
        {rescheduleOpen && selectedBroadcastIds.length > 0 && (
          <div style={{ border: '1px solid rgba(0,0,0,.15)', borderRadius: 10, padding: '10px', margin: '8px 0', background: '#fff' }}>
            <p style={{ ...mut, margin: '0 0 8px' }}>批量改定时：把已选 {selectedBroadcastIds.length} 条待发布公告统一改到下面这个时间发布（北京时间），其余状态的会跳过。</p>
            <AdminDateTimePicker value={batchStartAt} onChange={setBatchStartAt} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" className="mini" disabled={batchBusy} onClick={() => void batchReschedule()}>确认改定时</button>
              <button type="button" className="mini ghost" onClick={() => setRescheduleOpen(false)}>取消</button>
            </div>
          </div>
        )}
        {/* wo55-105 批量操作结果汇总：成功/失败数 + 失败名单（标题+原因）+ 跳过的行。 */}
        {batchSummary && (
          <div style={{ border: '1px solid rgba(0,0,0,.15)', borderRadius: 10, padding: '10px', margin: '8px 0', background: '#fff' }}>
            <strong style={{ fontSize: 13, color: 'rgba(0,0,0,0.88)' }}>
              {batchSummary.title}结果：成功 {batchSummary.ok} 条
              {batchSummary.failed.length > 0 ? ` · 失败 ${batchSummary.failed.length} 条` : ''}
              {batchSummary.skipped.length > 0 ? ` · 跳过 ${batchSummary.skipped.length} 条` : ''}
            </strong>
            {batchSummary.failed.map((f, i) => (
              <p key={`wo55-105-fail-${i}`} style={{ ...mut, margin: '4px 0 0' }}>失败：{f.name} —— {f.reason}</p>
            ))}
            {batchSummary.skipped.map((s, i) => (
              <p key={`wo55-105-skip-${i}`} style={{ ...mut, margin: '4px 0 0' }}>跳过：{s.name} —— {s.reason}</p>
            ))}
            <div style={{ marginTop: 6 }}>
              <button type="button" className="mini ghost" onClick={() => setBatchSummary(null)}>关闭</button>
            </div>
          </div>
        )}
        {list.length === 0 && <p className="admin-pro-empty">还没有发过广播弹窗。</p>}
        {list.length > 0 && filteredHistoryList.length === 0 && <p className="admin-pro-empty">当前筛选没有符合条件的广播。</p>}
        {filteredHistoryList.map(row => {
          // wo55-086/087 每行现算一次：待发布才有「立即发布」按钮；有 starts_at 就显示倒计时。
          const scheduled = isScheduled(row);
          const cd = countdownText(row);
          return (
          <div key={row.id} className="admin-pro-feedback-item">
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              {/* wo55-103 行多选勾选。 */}
              <input
                type="checkbox"
                checked={selectedBroadcastIds.includes(row.id)}
                onChange={() => toggleBroadcastSelect(row.id)}
                aria-label={`选择公告 ${broadcastName(row)}`}
                style={{ alignSelf: 'center' }}
              />
              <strong style={{ fontSize: 14, color: 'rgba(0,0,0,0.88)' }}>{row.title || '（无标题）'}</strong>
              <span className={['admin-pro-status-pill', statePill(row)].join(' ')}>{stateOf(row)}</span>
              <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)' }}>
                {KIND_LABEL[row.kind]} · {AUDIENCE_LABEL[row.audience]} · {timeAgo(row.created_at)} · 发送人：{senderName(row)}
              </span>
              <span style={{ flex: 1 }} />
              <button type="button" className="mini ghost" onClick={() => void toggleDetail(row)}>
                {expanded === row.id ? '收起名单' : '看回执名单'}
              </button>
              {/* wo55-086 待发布行一键提前发布：starts_at 清空后即变为生效中。 */}
              {scheduled && (
                <button type="button" className="mini ghost" disabled={nowPublishing === row.id} onClick={() => void publishNow(row)}>
                  {nowPublishing === row.id ? '发布中…' : '立即发布'}
                </button>
              )}
              {/* wo55-141 复制为草稿：标题/正文/类型填回上方编辑器，不自动发布、不写库。 */}
              <button type="button" className="mini ghost" onClick={() => copyAsDraft(row)}>复制为草稿</button>
              {/* wo55-308 已发送广播重新发送：填回发送表单并切回立即发送，不立即发，等管理员确认。 */}
              {historyStatusOf(row) === 'active' && (
                <button type="button" className="mini ghost" data-wo="wo55-308" onClick={() => resendBroadcast(row)}>重新发送</button>
              )}
              {/* wo55-177 复制标题+正文：标题与正文拼成纯文本进剪贴板，剪贴板
                  不可用时用临时文本域兜底（复用 wo55-018 写法），成功给轻提示。 */}
              <button type="button" className="mini ghost" data-wo="wo55-177" onClick={() => void copyBroadcastText(row)}>复制标题+正文</button>
              {!row.revoked && row.kind !== 'refresh' && (
                <button type="button" className="mini ghost" onClick={() => void poke(row, null)}>催办</button>
              )}
              {!row.revoked && (
                <button type="button" className="mini ghost" onClick={() => void revoke(row)}>撤回</button>
              )}
            </div>
            {row.body && <p style={{ ...mut, margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{row.body}</p>}
            {row.kind === 'vote' && rowOptions(row).length > 0 && (
              <p style={{ ...mut, margin: '4px 0 0' }}>选项：{rowOptions(row).join(' / ')}</p>
            )}
            {row.audience === 'selected' && rowTargets(row).length > 0 && (
              <p style={{ ...mut, margin: '4px 0 0' }}>指定 {rowTargets(row).length} 位成员</p>
            )}
            {row.image_url && <p style={{ ...mut, margin: '4px 0 0' }}>含图片 · {row.visual_style} 样式</p>}
            {row.action_url && <p style={{ ...mut, margin: '4px 0 0' }}>按钮跳转：{row.action_url}</p>}
            {row.release_id != null && <p style={{ ...mut, margin: '4px 0 0' }}>关联软件版本：{releaseName(row.release_id)}</p>}
            <p style={{ ...mut, margin: '4px 0 0' }}>{countText(row)}</p>
            {/* wo55-087 定时倒计时：待发布显示距发布时间，过了时间未生效显示「已到发布时间」。 */}
            {cd && <p style={{ ...mut, margin: '4px 0 0' }}>{cd}</p>}
            {row.poke_count > 0 && (
              <p style={{ ...mut, margin: '4px 0 0' }}>已催办 {row.poke_count} 次{pokeTargets(row).length > 0 ? ` · 上次只催了 ${pokeTargets(row).length} 人` : ''}</p>
            )}
            {expanded === row.id && (
              <div style={{ marginTop: 8 }}>
                {loadingDetail && <p style={mut}>正在加载名单…</p>}
                {!loadingDetail && respondents.length === 0 && <p style={mut}>还没有成员回执。</p>}
                {!loadingDetail && row.kind === 'vote' && respondents.some(r => r.status === 'voted') && (
                  <p style={{ ...mut, margin: '2px 0 6px' }}>
                    票数：{rowOptions(row).map(opt => {
                      const n = respondents.filter(r => r.status === 'voted' && r.answer === opt).length;
                      return `${opt} ${n} 票`;
                    }).join(' · ')}
                  </p>
                )}
                {!loadingDetail && row.kind === 'vote' && respondents.some(r => r.status === 'voted') && (
                  <div style={{ margin: '0 0 8px' }}>
                    {rowOptions(row).map(opt => (
                      <StatBar
                        key={opt}
                        label={opt}
                        n={respondents.filter(r => r.status === 'voted' && r.answer === opt).length}
                        total={respondents.filter(r => r.status === 'voted').length}
                        unit="票"
                      />
                    ))}
                  </div>
                )}
                {!loadingDetail && row.kind === 'signup' && respondents.some(r => r.status === 'joined' || r.status === 'not_joined') && (
                  <div style={{ margin: '0 0 8px' }}>
                    <StatBar
                      label="参加"
                      n={respondents.filter(r => r.status === 'joined').length}
                      total={respondents.filter(r => r.status === 'joined' || r.status === 'not_joined').length}
                      unit="人"
                    />
                    <StatBar
                      label="不参加"
                      n={respondents.filter(r => r.status === 'not_joined').length}
                      total={respondents.filter(r => r.status === 'joined' || r.status === 'not_joined').length}
                      unit="人"
                    />
                  </div>
                )}
                {!loadingDetail && respondents.length > 0 && (
                  <div style={{ margin: '0 0 6px' }}>
                    <button type="button" className="mini ghost" onClick={() => void copyRespondents(row)}>复制名单</button>
                  </div>
                )}
                {!loadingDetail && row.kind !== 'refresh' && pokeableIds(row).length > 0 && (
                  <div style={{ margin: '0 0 8px', padding: '8px 10px', border: '1px solid rgba(176,64,79,.35)', borderRadius: 10, background: '#fff' }}>
                    <p style={{ ...mut, margin: '0 0 6px' }}>
                      可催办 {pokeableIds(row).length} 人：点了「{row.kind === 'location' ? '暂不分享' : '暂不参与'}」的 {respondents.filter(r => r.status === 'declined').length} 人
                      {row.kind === 'location' && respondents.some(r => r.status === 'denied') ? `、系统未授权的 ${respondents.filter(r => r.status === 'denied').length} 人` : ''}
                      。催办后弹窗上会写明是第 {(row.poke_count ?? 0) + 1} 次提醒。
                    </p>
                    <button type="button" className="mini ghost" onClick={() => void poke(row, pokeableIds(row))}>催办全部未交的人</button>
                  </div>
                )}
                {!loadingDetail && deliveryRows.length > 0 && (
                  <div style={{ margin: '0 0 10px', padding: '8px 10px', border: '1px solid rgba(0,0,0,.12)', borderRadius: 10, background: '#fff' }}>
                    <strong style={{ display: 'block', fontSize: 13, marginBottom: 6 }}>触达记录 · {deliveryRows.length} 位收件人</strong>
                    {deliveryRows.map(item => (
                      <div key={item.user_id} style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center', padding: '5px 0', borderTop: '1px dashed rgba(0,0,0,.08)', fontSize: 12.5 }}>
                        <strong>{names[item.user_id] ?? '成员'}</strong>
                        <span>{item.first_viewed_at ? '已查看' : '尚未查看'}</span>
                        <span>{item.view_count} 次展示</span>
                        <span>{item.click_count} 次点击</span>
                        <span style={{ color: 'rgba(0,0,0,0.65)' }}>送达 {timeAgo(item.created_at)}</span>
                        {item.first_viewed_at && <span style={{ color: 'rgba(0,0,0,0.65)' }}>查看 {timeAgo(item.first_viewed_at)}</span>}
                        {item.clicked_at && <span style={{ color: 'rgba(0,0,0,0.65)' }}>点击 {timeAgo(item.clicked_at)}</span>}
                      </div>
                    ))}
                  </div>
                )}
                {!loadingDetail && respondents.map(r => (
                  <div key={r.user_id} style={{ display: 'flex', gap: 8, padding: '6px 0', borderTop: '1px dashed rgba(0,0,0,.08)', fontSize: 13, color: 'rgba(0,0,0,0.88)', flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong>{names[r.user_id] ?? '成员'}</strong>
                    <span>{statusLabel(row.kind, r.status)}</span>
                    {r.region && <span style={{ color: 'rgba(0,0,0,0.65)' }}>{r.region}</span>}
                    {r.answer && (r.status === 'voted' || r.status === 'submitted') && (
                      <span style={{ color: 'rgba(0,0,0,0.88)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{r.status === 'voted' ? `投了「${r.answer}」` : r.answer}</span>
                    )}
                    <span style={{ color: 'rgba(0,0,0,0.65)' }}>{timeAgo(r.updated_at)}</span>
                    {(r.status === 'declined' || (row.kind === 'location' && r.status === 'denied')) && (
                      <button type="button" className="mini ghost" onClick={() => void poke(row, [r.user_id])}>单独催办</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          );
        })}
        <div className="admin-pro-actions-row" style={{ marginTop: 10, marginBottom: 0 }}>
          <button type="button" className="mini ghost" onClick={() => void load()}>刷新</button>
        </div>
      </div>

      {preview && (
        <div className="bc-overlay bc-overlay--admin" role="dialog" aria-modal="true" style={{ zIndex: 1400 }} onClick={() => setPreview(false)}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }} role="tablist" aria-label="预览形态">
              {([['modal', '弹窗预览'], ['banner', '横幅预览']] as const).map(([mode, label]) => (
                <button key={mode} type="button" role="tab" aria-selected={previewMode === mode}
                  onClick={() => setPreviewMode(mode)}
                  style={{ ...SHEET_BTN, background: previewMode === mode ? '#ec4899' : '#fff', color: previewMode === mode ? '#fff' : 'rgba(0,0,0,0.88)', borderColor: previewMode === mode ? '#ec4899' : 'rgba(0,0,0,.25)' }}>
                  {label}
                </button>
              ))}
            </div>
            {previewMode === 'banner' ? (
              <div style={{ width: '100%', boxSizing: 'border-box', background: '#fff', border: '1px solid rgba(0,0,0,.2)', borderRadius: 14, padding: '13px 15px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', boxShadow: '0 12px 32px rgba(15,23,42,.18)' }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontSize: 11, color: 'rgba(0,0,0,0.65)' }}>{PREVIEW_KICKER[kind] ?? '管理员广播'}</div>
                  <div style={{ fontSize: 14.5, fontWeight: 750, color: 'rgba(0,0,0,0.88)', marginTop: 2 }}>{title.trim() || PREVIEW_DEFAULT_TITLE[kind] || '管理员消息'}</div>
                  {body.trim() && <div style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.88)', marginTop: 3, lineHeight: 1.5 }}>{body.trim()}</div>}
                </div>
                <button type="button" onClick={() => setPreview(false)} style={{ ...SHEET_BTN, background: '#ec4899', color: '#fff', borderColor: '#ec4899', flexShrink: 0 }}>{kind === 'popup' ? (buttonLabel.trim() || '知道了') : '查看'}</button>
                <p style={{ ...mut, margin: 0, width: '100%', textAlign: 'center' }}>横幅形态预览；点下方「确认发送」才会正式发布，关闭只关预览。</p>
              </div>
            ) : (
          <div className={`bc-card bc-card--${visualStyle}`} onClick={e => e.stopPropagation()}>
            {(kind === 'popup' || kind === 'app_update') && imageUrl.trim() && <img className="bc-image" src={imageUrl} alt="" />}
            <div className="bc-kicker">{PREVIEW_KICKER[kind] ?? '管理员广播'}</div>
            <h2 className="bc-title">{title.trim() || PREVIEW_DEFAULT_TITLE[kind] || '管理员消息'}</h2>
            {body.trim() && <p className="bc-body">{body}</p>}

            {kind === 'popup' && (
              <div className="bc-actions">
                {actionUrl.trim() && <button type="button" className="bc-primary" onClick={() => setPreview(false)}>{actionLabel.trim() || '查看详情'}</button>}
                <button type="button" className={actionUrl.trim() ? 'bc-ghost' : 'bc-primary'} onClick={() => setPreview(false)}>{actionUrl.trim() ? '知道了' : (buttonLabel.trim() || '知道了')}</button>
              </div>
            )}

            {kind === 'app_update' && (
              <>
                {selectedRelease && (
                  <p className="bc-note">
                    版本 {selectedRelease.version_name} · #{selectedRelease.version_code}{selectedRelease.force_update ? ' · 强制更新' : ''} · 最低版本 {selectedRelease.min_code}
                  </p>
                )}
                <div className="bc-actions">
                  <button type="button" className="bc-primary" onClick={() => setPreview(false)}>下载并更新</button>
                  <button type="button" className="bc-ghost" onClick={() => setPreview(false)}>{buttonLabel.trim() || '知道了'}</button>
                </div>
              </>
            )}

            {kind === 'location' && (
              <>
                <p className="bc-note">
                  同意后会弹出系统定位授权，只获取城市 / 地区（定位估算误差不超过 1000 米才采用，坐标先粗化到约 1 公里），不会保存精确坐标和街道地址。不同意也不会有任何影响。
                </p>
                <div className="bc-actions">
                  <button type="button" className="bc-primary" onClick={() => setPreview(false)}>同意并分享所在地区</button>
                  <button type="button" className="bc-ghost" onClick={() => setPreview(false)}>暂不分享</button>
                </div>
              </>
            )}

            {kind === 'vote' && (
              <>
                <div className="bc-vote">
                  {pvOptions.map(opt => (
                    <button
                      key={opt}
                      type="button"
                      className={pvVote === opt ? 'bc-vote-opt bc-vote-opt-on' : 'bc-vote-opt'}
                      aria-pressed={pvVote === opt}
                      onClick={() => setPvVote(opt)}
                    >
                      <span className="bc-vote-dot" aria-hidden="true">{pvVote === opt ? '●' : '○'}</span>
                      {opt}
                    </button>
                  ))}
                </div>
                {pvOptions.length === 0 && <p className="bc-error">还没有填投票选项（在发布表单里一行一个填写）。</p>}
                <div className="bc-actions">
                  <button type="button" className="bc-primary" disabled={!pvVote} onClick={() => setPreview(false)}>提交投票</button>
                  <button type="button" className="bc-ghost" onClick={() => setPreview(false)}>暂不参与</button>
                </div>
              </>
            )}

            {kind === 'form' && (
              <>
                <textarea
                  className="bc-form-input"
                  value={pvForm}
                  onChange={e => setPvForm(e.target.value)}
                  placeholder="在这里填写…"
                  maxLength={500}
                  rows={4}
                />
                <div className="bc-actions">
                  <button type="button" className="bc-primary" disabled={pvForm.trim().length === 0} onClick={() => setPreview(false)}>提交</button>
                  <button type="button" className="bc-ghost" onClick={() => setPreview(false)}>暂不填写</button>
                </div>
              </>
            )}

            {kind === 'signup' && (
              <div className="bc-actions">
                <button type="button" className="bc-primary" onClick={() => setPreview(false)}>报名参加</button>
                <button type="button" className="bc-ghost" onClick={() => setPreview(false)}>不参加</button>
              </div>
            )}

            {kind === 'refresh' && (
              <>
                <p className="bc-note">成员端不会弹窗，页面只会自动刷新一次到最新版本，谁刷新了会记在回执名单里。</p>
                <div className="bc-actions">
                  <button type="button" className="bc-primary" onClick={() => setPreview(false)}>关闭预览</button>
                </div>
              </>
            )}

            <p style={{ ...mut, margin: '12px 0 0', textAlign: 'center' }}>预览效果；点下方「确认发送」才会正式发布，不会记录任何回执。</p>
          </div>
            )}
            {/* wo55-122 发送前站内预览的确认发送：走原有 publish() 发送逻辑
                （含全部校验与定时/叫醒），先关预览再发；关闭只关预览不发送。 */}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <button type="button" className="mini ghost" onClick={() => setPreview(false)}>关闭预览</button>
              <button type="button" className="mini" disabled={busy} onClick={() => { setPreview(false); void publish(); }}>
                {busy ? '发布中…' : whenMode === 'later' ? '确认预约发布' : '确认发送'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
