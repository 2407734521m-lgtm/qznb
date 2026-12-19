import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { lastSeenAt } from '../lib/lastSeen';
// wo55-259 成员搜索支持拼音首字母：复用 admin-pro/pinyin.ts 的 fuzzyMatch
//（原文子串命中，或姓名/用户名拼音首字母子序列命中），不另写拼音表。
// 注意：该拼音表只覆盖 351 个工具标题用字，多数姓氏不在表内，这些名字
// 只能按原文匹配（见下方搜索处的顶替说明）。
import { fuzzyMatch } from './admin-pro/pinyin';
import { confirmDialog, promptDialog } from '../lib/dialog';
import { alog } from '../pages/admin/shared';
import AdminMemberModal from './AdminMemberModal';
import AdminMemberModeration from './AdminMemberModeration';
import AdminMemberMessageComposer from './AdminMemberMessageComposer';
import AdminMemberPopupComposer from './AdminMemberPopupComposer';
import AdminOnboarding from './AdminOnboarding';
import OptionSheet from './OptionSheet';
import DateTimeField from './DateTimeField';
import AdminStatCard from './admin-pro/AdminStatCard';

const SORT_OPTIONS = [
  { value: 'newest', label: '最新注册' },
  { value: 'recent_login', label: '最近上线' },
  // wo55-153 最久未活跃：按最后活跃升序，最久没上线（含从未上线）的在前。
  { value: 'least_recent_login', label: '最久未活跃' },
  { value: 'oldest', label: '最早注册' },
  // wo55-241 按禁言剩余时长：禁言中的成员在前按剩余升/降序，无禁言排最后。
  { value: 'mute_remaining_asc', label: '禁言剩余最短在前' },
  { value: 'mute_remaining_desc', label: '禁言剩余最长在前' },
] as const;

type LastActiveBucket = 'all' | 'd7' | 'd8_30' | 'over30' | 'never';
// wo55-281 入班天数分档：30 天内 / 30–90 天 / 90–180 天 / 180 天以上，
// 边界取左闭右开（30 天整进 30–90 档、90 天整进 90–180 档、180 天整进
// 180 天以上档）；created_at 无效（天数 null）不计入任何一档。
type JoinedDaysBucket = 'all' | 'lt30' | 'd30_90' | 'd90_180' | 'over180';

type Account = {
  id: string;
  username: string;
  display_name: string | null;
  real_name: string | null;
  role: string;
  joined: boolean;
  created_at: string;
  email: string | null;
  last_sign_in_at: string | null;
  location: string | null;
  device: string | null;
  client: string | null;
  client_platform: 'mobile' | 'web' | 'unknown' | null;
  app_version_name: string | null;
  app_version_code: number | null;
  presence_updated_at: string | null;
};


function stamp(value: string | null) {
  if (!value) return '暂无记录';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '暂无记录' : date.toLocaleString();
}

// wo55-151 顶替说明：注册来源落不了地——admin_member_accounts 返回字段里
// 没有来源/入班方式（见 supabase/migrations/20261108003905_app_release_management.sql
// 的 returns table），invite_codes 表也没有 used_by/核销记录、profiles 也没有
// 来源列，无法区分邀请码注册与直接注册；且本批不新增迁移、不新增 RPC。
// 顶替为同类可做的「最近使用平台」筛选：复用已返回的真实字段
// client_platform（mobile=移动端软件、web=网页版、其余=待识别）。

// wo55-243 头像字段说明：admin_member_accounts 返回表里没有头像字段
//（见 20261108003905 迁移的 returns table），任务所写的 avatar_url 是
// netease_account_links 的列、与成员头像无关；profiles 表的头像列是
// avatar_path（AdminMemberModal 同口径直读）。本页直读
// profiles.id/avatar_path，走已有 p_sel 策略（admin/super_admin 可读
// 全部行），不新增迁移、不新增 RPC；只在用户第一次点头像筛选时查一次。
type MemberPlatform = 'mobile' | 'web' | 'unknown';
function platformOf(account: Account): MemberPlatform {
  return account.client_platform === 'mobile' ? 'mobile'
    : account.client_platform === 'web' ? 'web' : 'unknown';
}

// wo55-118 从 QQ 邮箱推导 QQ 号：账号没有独立 QQ 字段，仅当邮箱形如
// 纯数字@qq.com 时返回本地部分（即 QQ 号），其他邮箱返回空串。
function qqFromEmail(email: string | null): string {
  if (!email) return '';
  const m = email.trim().toLocaleLowerCase().match(/^(\d+)@qq\.com$/);
  return m ? m[1] : '';
}

// wo55-170/172 上海日期键（YYYY-MM-DD）：今日注册过滤与入班天数都按
// Asia/Shanghai 当天算，不依赖浏览器本地时区。
function shanghaiDateKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

// wo55-172 入班天数：created_at 的上海日期起算到今天的上海日期，纯前端
// 展示；created_at 无效时返回 null（调用处显示「暂无记录」）。
function daysSinceJoined(createdAt: string): number | null {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return null;
  const today = Date.parse(shanghaiDateKey(new Date()) + 'T00:00:00+08:00');
  const start = Date.parse(shanghaiDateKey(new Date(created)) + 'T00:00:00+08:00');
  return Math.max(0, Math.round((today - start) / 864e5));
}

// wo55-172 入班天数展示文案（如「入班 128 天」）。
function joinedDaysLabel(createdAt: string): string {
  const days = daysSinceJoined(createdAt);
  return days === null ? '暂无记录' : `入班 ${days} 天`;
}

// wo55-246 注册距今文案：与注册时间列并存；30 天内按天、30 天及以上按月，
// 0 天显示「今天注册」；created_at 无效时返回「暂无记录」，不编造。
function joinedAgoLabel(createdAt: string): string {
  const days = daysSinceJoined(createdAt);
  if (days === null) return '暂无记录';
  if (days === 0) return '今天注册';
  if (days < 30) return `${days} 天前`;
  return `${Math.floor(days / 30)} 个月前`;
}

// wo55-244 最后活跃距今天数：lastSeenAt 口径（登录时间与在线心跳较晚者），
// 无记录返回 null（从未上线）；天数向下取整。
function lastActiveDaysAgo(account: Account): number | null {
  const seen = lastSeenAt(account);
  if (!seen) return null;
  const t = Date.parse(seen);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 864e5));
}

// wo55-241 禁言剩余时长文案：expiresAt 为到期毫秒时间戳，null 表示长期禁言，
// undefined 表示还没查到到期时间（不显示剩余）；到期或不足 1 分钟显示「即将到期」。
function muteRemainingLabel(expiresAt: number | null | undefined): string {
  if (expiresAt === undefined) return '';
  if (expiresAt === null) return '长期';
  const ms = expiresAt - Date.now();
  if (ms <= 60000) return '即将到期';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `剩 ${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `剩 ${hours} 小时${mins % 60 ? ` ${mins % 60} 分钟` : ''}`;
  const days = Math.floor(hours / 24);
  return `剩 ${days} 天${hours % 24 ? ` ${hours % 24} 小时` : ''}`;
}

// wo55-067 导入校验预览的类型：只校验、不写库。
type ImportRow = { line: number; displayName: string; username: string; role: string };
type ImportError = { line: number; reason: string };
type ImportValidation = {
  fileName: string;
  total: number;
  validRows: ImportRow[];
  errors: ImportError[];
};

// wo55-082 逐行导入结果：成功带生成的邀请码、失败带原因、重复行跳过并写明原因。
type ImportRunRow = {
  line: number;
  displayName: string;
  username: string;
  role: string;
  status: 'success' | 'failed' | 'skipped';
  code?: string;
  reason?: string;
};
type ImportRun = {
  fileName: string;
  rows: ImportRunRow[];
  success: number;
  failed: number;
  skipped: number;
  auditFailed: boolean;
};

// wo55-067 简易 CSV 解析器：处理引号包裹字段与 "" 转义引号、逗号分隔、
// CRLF / LF 换行；不引新依赖。
function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\r') {
      // 忽略回车，由换行符断行。
    } else if (ch === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

// wo55-068 导出超过该条数时先用站内 confirmDialog 确认一次。
const EXPORT_COUNT_CONFIRM_LIMIT = 200;

// wo55-097 批量社区禁言的统一时长选项：与 AdminMemberModeration 的
// DURATION_OPTIONS 同值同文案，只做社区禁言一种类型，不放宽权限。
const BATCH_MUTE_DURATION_OPTIONS = [
  { value: '1', label: '1 小时' },
  { value: '24', label: '24 小时' },
  { value: '72', label: '3 天' },
  { value: '168', label: '7 天' },
  { value: 'unlimited', label: '长期，直到手动解除' },
] as const;

// wo55-098 批量解禁先读每人的生效限制：admin_member_moderation 返回的
// actions 里只要这一条最小形状，解禁按 action id 逐条调 RPC。
type BatchModerationAction = {
  id: string;
  action_type: string;
  expires_at: string | null;
  revoked_at: string | null;
};
// wo55-099 批量禁言/解禁的失败名单条目：成员名 + 原因。
type BatchModFail = { name: string; reason: string };
type BatchModResult = {
  kind: 'mute' | 'unmute';
  success: number;
  fails: BatchModFail[];
};

export default function AdminAccountManagement({
  me, isSuper, setMsg, extQ = '',
}: { me: string; isSuper: boolean; setMsg: (message: string) => void; extQ?: string }) {
  const [rows, setRows] = useState<Account[]>([]);
  const [query, setQuery] = useState(extQ);
  useEffect(() => {
    setQuery(extQ);
    setPage(0);
  }, [extQ]);
  const [status, setStatus] = useState<'all' | 'active' | 'disabled'>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'member' | 'admin' | 'super_admin'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'recent_login' | 'least_recent_login' | 'oldest' | 'mute_remaining_asc' | 'mute_remaining_desc'>('newest');
  // wo55-151 顶替：按最近使用平台筛选（见文件顶部 platformOf 说明）。
  const [platformFilter, setPlatformFilter] = useState<'all' | MemberPlatform>('all');
  // wo55-116 入班日期范围筛选：起止日期用站内 DateTimeField（滚轮弹层，
  // 不用原生日期选择器）；只按 created_at 前端过滤，空值表示不限。
  const [joinedFrom, setJoinedFrom] = useState('');
  const [joinedTo, setJoinedTo] = useState('');
  // wo55-170 只看今日注册快捷开关：按 created_at 的 Asia/Shanghai 当天
  // 过滤；与 wo55-116 入班日期范围互斥——打开时清空起止日期，选日期
  // 范围时关掉本开关，避免两者叠加筛空（照 wo55-165/wo55-014 的互斥写法）。
  const [onlyTodayJoined, setOnlyTodayJoined] = useState(false);
  // wo55-120 禁言中徽标：成员 id → 徽标文案；只存复用已有
  // admin_member_moderation 查询确认禁言中的成员（不新查表、不新 RPC）。
  const [mutedById, setMutedById] = useState<Record<string, string>>({});
  const mutedCheckedRef = useRef<Set<string>>(new Set());
  // wo55-120 单人纪律管理关掉后强制重查该成员时递增，触发禁言状态刷新。
  const [muteTick, setMuteTick] = useState(0);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [moderationId, setModerationId] = useState<string | null>(null);
  const [messageRecipients, setMessageRecipients] = useState<Array<{ id: string; name: string }> | null>(null);
  const [popupTarget, setPopupTarget] = useState<{ id: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const [batchBusy, setBatchBusy] = useState(false);
  // wo55-097/098 批量禁言/解禁：统一时长 + 统一禁言原因 + 逐条执行结果。
  const [batchMuteDuration, setBatchMuteDuration] = useState('24');
  const [batchMuteReason, setBatchMuteReason] = useState('');
  const [batchModResult, setBatchModResult] = useState<BatchModResult | null>(null);
  // wo55-133 批量给已选成员发通知：把已选成员 id 写进本机 handoff
  //（键 qznb-admin-notify-recipients），跳到通知中心页签；通知中心
  // 挂载时读到即预填收件人并打开发送表单。原方案「批量提交改角色
  // 申请」已撤回：生产库 admin_request_sensitive_action 只允许
  // role='admin' 调用、超管调用必被 42501 拒绝，且库里现在没有
  // admin 角色账号，超管入口调它必失败；改角色仍走审批中心。
  // wo55-134 成员备注：纯本机 localStorage（键 qznb-admin-member-notes，
  // 对象 id→备注），不写库；editingNoteId 为正在编辑备注的成员 id。
  const [memberNotes, setMemberNotes] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('qznb-admin-member-notes');
      const parsed = raw ? JSON.parse(raw) as unknown : null;
      return parsed && typeof parsed === 'object' ? parsed as Record<string, string> : {};
    } catch {
      return {};
    }
  });
  const [onlyNoted, setOnlyNoted] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  // wo55-135 只看重复 QQ 开关：只显示 QQ 号对应 2 个及以上成员的成员。
  const [onlyDupQq, setOnlyDupQq] = useState(false);
  // wo55-188 按备注关键词搜索：只匹配本机备注（wo55-134 口径）的内容，
  // 没有备注的成员不命中；与「只看有备注」开关可叠加使用。
  // wo55-286 扩展为同时搜「用户名 + 备注」：用户名命中也留（不区分大小写），
  // 仍只搜本机备注、不搜真实姓名与邮箱；关键词为空时不过滤。
  const [noteKeyword, setNoteKeyword] = useState('');
  // wo55-281 成员按入班天数分档筛选：复用 wo55-172 的 daysSinceJoined
  // 口径（created_at 上海日期起算到今天）；与日期范围/今日/当月开关可叠加。
  const [joinedDaysBucket, setJoinedDaysBucket] = useState<JoinedDaysBucket>('all');
  // wo55-282 只看长期禁言：禁言中且（标记长期禁言，或剩余时长 >30 天）；
  // 复用 wo55-241 的 muteExpiresById 口径（null=长期、到期时间戳=有期），
  // 只覆盖已核查成员，未查过的不计入。
  const [onlyLongMute, setOnlyLongMute] = useState(false);
  // wo55-283 只看本月新成员：注册月份（Asia/Shanghai 年月）= 当月；
  // 与 wo55-170 只看今日注册、wo55-116 起止日期范围互斥，打开时清空两者。
  const [onlyThisMonthJoined, setOnlyThisMonthJoined] = useState(false);
  // wo55-299 只看本周新注册：注册时间在近 7 天内（Date.now() - 7 天）；
  // 与 wo55-283「只看本月新成员」不同口径（近 7 天 vs 当月）；与其他
  // 筛选可叠加，不互斥；无注册时间的成员开启时不显示。
  const [onlyThisWeekJoined, setOnlyThisWeekJoined] = useState(false);
  // wo55-300 按入班天数排序：默认不排序；最长在前 = 入班天数大在前
  //（注册最早在前），最短在前 = 入班天数小在前；无入班日期的成员排最后。
  // 只改展示顺序，排序开启时优先于 sortBy。
  const [joinedSort, setJoinedSort] = useState<'none' | 'longest' | 'shortest'>('none');
  // wo55-190 只看从未上线成员：lastSeenAt 无记录（登录时间与在线心跳均无），
  // 与 wo55-153「最久未活跃在前」排序不同——本项是筛选，只留从未上线的成员。
  const [onlyNeverOnline, setOnlyNeverOnline] = useState(false);
  // wo55-136 按禁言状态筛选：禁言中 = mutedById 里有该成员（wo55-120 口径，
  // 只含禁言期内）；未禁言 = 其余成员。
  const [muteFilter, setMuteFilter] = useState<'all' | 'muted' | 'unmuted'>('all');
  // wo55-241 禁言到期时间：成员 id → 到期毫秒时间戳，null 表示长期禁言；
  // 与 mutedById 由同一份 admin_member_moderation 查询结果填入（不新查表、
  // 不新 RPC），只覆盖已查过的当前页成员。
  const [muteExpiresById, setMuteExpiresById] = useState<Record<string, number | null>>({});
  // wo55-260 只看禁言即将到期：只留 24 小时内到期的禁言成员（长期禁言不计）；
  // 与现有筛选可叠加；禁言到期时间只覆盖已核查成员（wo55-120/241 口径）。
  const [onlyExpiringMute, setOnlyExpiringMute] = useState(false);
  // wo55-243 只看有头像 / 无头像：头像按 profiles.avatar_path 是否为空；
  // avatarById 为 null 表示还没查过（点第一次才查，见 ensureAvatarMap）。
  const [avatarFilter, setAvatarFilter] = useState<'all' | 'with' | 'without'>('all');
  const [avatarById, setAvatarById] = useState<Record<string, boolean> | null>(null);
  // wo55-244 按最后活跃距今天数分档：7 天内 / 8–30 天 / 超 30 天 / 从未上线。
  const [lastActiveBucket, setLastActiveBucket] = useState<LastActiveBucket>('all');
  // wo55-067 导入校验预览：只做前端校验与预览，不写库、不调写入 RPC。
  const [importResult, setImportResult] = useState<ImportValidation | null>(null);
  // wo55-081 导入写入模式开关：dry 干跑只校验预览；real 正式导入逐行生成邀请码。
  const [importMode, setImportMode] = useState<'dry' | 'real'>('dry');
  // wo55-082 正式导入的逐行结果与汇总。
  const [importRun, setImportRun] = useState<ImportRun | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const pageSize = 25;

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_member_accounts');
    setLoading(false);
    if (error) {
      setMsg('账号资料加载失败：请确认已审核并执行 011_admin_member_accounts.sql。');
      return;
    }
    setRows((data ?? []) as Account[]);
  }, [setMsg]);

  useEffect(() => { void load(); }, [load]);

  // wo55-243 头像信息懒加载：只在用户第一次点头像筛选时查一次 profiles
  // 的 id/avatar_path（走已有 p_sel 策略，不新查 admin_member_accounts 的
  // 字段）；之后复用本机缓存，不重复请求；查失败提示一次、筛选不生效。
  async function ensureAvatarMap() {
    if (avatarById) return;
    try {
      const { data, error } = await supabase.from('profiles').select('id, avatar_path').limit(1000);
      if (error) throw error;
      const map: Record<string, boolean> = {};
      ((data ?? []) as Array<{ id: string; avatar_path: string | null }>).forEach(row => {
        map[row.id] = Boolean(row.avatar_path && row.avatar_path.trim());
      });
      setAvatarById(map);
    } catch {
      setMsg('头像信息读取失败，有头像筛选未生效，请稍后重试。');
    }
  }

  // wo55-134 备注改动即写回本机 localStorage，不写库。
  useEffect(() => {
    try {
      localStorage.setItem('qznb-admin-member-notes', JSON.stringify(memberNotes));
    } catch {
      // 本机存储写失败不打断列表展示。
    }
  }, [memberNotes]);

  // wo55-135 重复 QQ 分组：按 qqFromEmail(email) 分组，同一 QQ 号对应
  // 2 个及以上成员的才算重复；dupQqIds 是这些成员的 id 集合。
  const dupQqGroups = useMemo(() => {
    const byQq = new Map<string, Account[]>();
    rows.forEach(r => {
      const qq = qqFromEmail(r.email);
      if (!qq) return;
      const list = byQq.get(qq) ?? [];
      list.push(r);
      byQq.set(qq, list);
    });
    return [...byQq.entries()]
      .filter(([, list]) => list.length >= 2)
      .map(([qq, members]) => ({ qq, members }));
  }, [rows]);
  const dupQqIds = useMemo(() => {
    const ids = new Set<string>();
    dupQqGroups.forEach(g => g.members.forEach(m => ids.add(m.id)));
    return ids;
  }, [dupQqGroups]);

  // wo55-136 禁言状态人数：只按 mutedById（wo55-120 口径）计数；该映射
  // 只覆盖已查过的当前页成员，未查过的成员暂计入未禁言。
  const mutedCount = useMemo(() => rows.filter(r => mutedById[r.id]).length, [rows, mutedById]);

  // wo55-260 24 小时内到期的禁言成员：muteExpiresById 有到期时间戳且落在
  // 未来 24 小时内；null=长期禁言不计；只覆盖已核查成员，未查过的不计入。
  const expiringMuteMembers = useMemo(() => {
    const now = Date.now();
    const limit = now + 24 * 3600 * 1000;
    return rows.filter(r => {
      if (!mutedById[r.id]) return false;
      const exp = muteExpiresById[r.id];
      return typeof exp === 'number' && exp > now && exp <= limit;
    });
  }, [rows, mutedById, muteExpiresById]);
  const expiringMuteIds = useMemo(() => new Set(expiringMuteMembers.map(r => r.id)), [expiringMuteMembers]);

  // wo55-151 顶替：最近使用平台人数（platformOf 口径，含待识别）。
  const platformCounts = useMemo(() => {
    const counts: Record<MemberPlatform, number> = { mobile: 0, web: 0, unknown: 0 };
    rows.forEach(r => { counts[platformOf(r)]++; });
    return counts;
  }, [rows]);

  // wo55-170 今日注册人数（Asia/Shanghai 当天，created_at 口径）。
  const todayJoinedCount = useMemo(() => {
    const todayKey = shanghaiDateKey(new Date());
    return rows.filter(r => {
      const created = Date.parse(r.created_at);
      return Number.isFinite(created) && shanghaiDateKey(new Date(created)) === todayKey;
    }).length;
  }, [rows]);

  // wo55-190 从未上线人数：lastSeenAt 无记录的成员数。
  const neverOnlineCount = useMemo(() => rows.filter(r => !lastSeenAt(r)).length, [rows]);

  // wo55-244 最后活跃分档人数：按 lastActiveDaysAgo 口径计数（全量成员）。
  const lastActiveBucketCounts = useMemo(() => {
    const counts = { d7: 0, d8_30: 0, over30: 0, never: 0 };
    rows.forEach(r => {
      const days = lastActiveDaysAgo(r);
      if (days === null) counts.never++;
      else if (days <= 7) counts.d7++;
      else if (days <= 30) counts.d8_30++;
      else counts.over30++;
    });
    return counts;
  }, [rows]);

  // wo55-281 入班天数分档人数：按 daysSinceJoined 口径计数（全量成员），
  // created_at 无效的成员不计入任何一档。
  const joinedDaysBucketCounts = useMemo(() => {
    const counts = { lt30: 0, d30_90: 0, d90_180: 0, over180: 0 };
    rows.forEach(r => {
      const days = daysSinceJoined(r.created_at);
      if (days === null) return;
      if (days < 30) counts.lt30++;
      else if (days < 90) counts.d30_90++;
      else if (days < 180) counts.d90_180++;
      else counts.over180++;
    });
    return counts;
  }, [rows]);

  // wo55-282 长期禁言成员：禁言中且 muteExpiresById 为 null（标记长期）
  // 或剩余时长 >30 天；只覆盖已核查成员，未查过的不计入。
  const longMuteMembers = useMemo(() => {
    const limit = Date.now() + 30 * 864e5;
    return rows.filter(r => {
      if (!mutedById[r.id]) return false;
      const exp = muteExpiresById[r.id];
      if (exp === null) return true;
      return typeof exp === 'number' && exp > limit;
    });
  }, [rows, mutedById, muteExpiresById]);
  const longMuteIds = useMemo(() => new Set(longMuteMembers.map(r => r.id)), [longMuteMembers]);

  // wo55-283 本月新成员人数：created_at 的 Asia/Shanghai 年月 = 当月。
  const thisMonthJoinedCount = useMemo(() => {
    const monthKey = shanghaiDateKey(new Date()).slice(0, 7);
    return rows.filter(r => {
      const created = Date.parse(r.created_at);
      return Number.isFinite(created) && shanghaiDateKey(new Date(created)).slice(0, 7) === monthKey;
    }).length;
  }, [rows]);

  // wo55-299 本周新注册人数：created_at 在近 7 天内（全量成员计数，
  // 与 wo55-283 本月口径不同）。
  const thisWeekJoinedCount = useMemo(() => {
    const cutoff = Date.now() - 7 * 864e5;
    return rows.filter(r => {
      const created = Date.parse(r.created_at);
      return Number.isFinite(created) && created >= cutoff;
    }).length;
  }, [rows]);

  // wo55-243 有头像 / 无头像人数：avatarById 未加载时为 null（chips 上不显示人数）。
  const avatarCounts = useMemo(() => {
    if (!avatarById) return null;
    let withAvatar = 0;
    rows.forEach(r => { if (avatarById[r.id]) withAvatar++; });
    return { withAvatar, withoutAvatar: rows.length - withAvatar };
  }, [rows, avatarById]);

  // wo55-189 沉寂成员：30 天未上线（含从未上线），口径复用 lastSeenAt
  //（登录时间与在线心跳较晚者）；计数与一键导出共用这份名单。
  const DORMANT_DAYS = 30;
  const dormantMembers = useMemo(() => {
    const cutoff = Date.now() - DORMANT_DAYS * 864e5;
    return rows.filter(r => {
      const seen = lastSeenAt(r);
      if (!seen) return true;
      const t = Date.parse(seen);
      return !Number.isFinite(t) || t < cutoff;
    });
  }, [rows]);

  // wo55-191 按注册月份分组计数：created_at 的 Asia/Shanghai 年月
  //（YYYY-MM），倒序排列；created_at 无效的成员不计入任何月份。
  const monthGroups = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach(r => {
      const created = Date.parse(r.created_at);
      if (!Number.isFinite(created)) return;
      const key = shanghaiDateKey(new Date(created)).slice(0, 7);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);

  // wo55-191 月份对应的起止日期（当月 1 日至当月最后一天），点月份 chips
  // 与判定当前选中月份共用。
  function monthRange(monthKey: string): { from: string; to: string } {
    const [y, m] = monthKey.split('-').map(Number);
    const pad = (n: number) => String(n).padStart(2, '0');
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay)}` };
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    // wo55-116 起止日期按 created_at 比较（只比较日期部分，含起止当天）。
    const fromTime = joinedFrom ? Date.parse(joinedFrom + 'T00:00:00') : NaN;
    const toTime = joinedTo ? Date.parse(joinedTo + 'T23:59:59') : NaN;
    // wo55-170 今日注册按 Asia/Shanghai 当天比较（与上面起止日期互斥，
    // 打开开关时起止日期已清空，见下方开关 onClick）。
    const todayKey = shanghaiDateKey(new Date());
    const matched = rows.filter((r) => {
      if (status === 'active' && !r.joined) return false;
      if (status === 'disabled' && r.joined) return false;
      if (roleFilter !== 'all' && r.role !== roleFilter) return false;
      // wo55-151 顶替：按最近使用平台筛选（platformOf 口径）。
      if (platformFilter !== 'all' && platformOf(r) !== platformFilter) return false;
      // wo55-136 禁言状态筛选：禁言中 = mutedById 里有该成员（wo55-120 口径）。
      if (muteFilter === 'muted' && !mutedById[r.id]) return false;
      if (muteFilter === 'unmuted' && mutedById[r.id]) return false;
      // wo55-134 只看有备注：备注按成员 id 存本机，空备注不算有备注。
      if (onlyNoted && !(memberNotes[r.id] ?? '').trim()) return false;
      // wo55-188 按备注关键词搜索：只匹配本机备注内容（不区分大小写），
      // 没有备注的成员不命中；关键词为空时不过滤。
      // wo55-286 扩展为同时搜「用户名 + 备注」：用户名（username）或本机
      // 备注命中其一即留；只搜这两处，不搜真实姓名与邮箱。
      const noteQ = noteKeyword.trim().toLocaleLowerCase();
      if (noteQ && !((memberNotes[r.id] ?? '').toLocaleLowerCase().includes(noteQ) || (r.username ?? '').toLocaleLowerCase().includes(noteQ))) return false;
      // wo55-190 只看从未上线：lastSeenAt 无记录的成员才留。
      if (onlyNeverOnline && lastSeenAt(r)) return false;
      // wo55-243 只看有头像 / 无头像：按 profiles.avatar_path 是否为空；
      // avatarById 还没查到时不过滤，等查到后自动按新值重算。
      if (avatarFilter !== 'all' && avatarById) {
        if (avatarFilter === 'with' && !avatarById[r.id]) return false;
        if (avatarFilter === 'without' && avatarById[r.id]) return false;
      }
      // wo55-244 按最后活跃距今天数分档：7 天内 / 8–30 天 / 超 30 天 / 从未上线。
      if (lastActiveBucket !== 'all') {
        const days = lastActiveDaysAgo(r);
        if (lastActiveBucket === 'd7' && !(days !== null && days <= 7)) return false;
        if (lastActiveBucket === 'd8_30' && !(days !== null && days > 7 && days <= 30)) return false;
        if (lastActiveBucket === 'over30' && !(days !== null && days > 30)) return false;
        if (lastActiveBucket === 'never' && days !== null) return false;
      }
      // wo55-135 只看重复 QQ：只留 QQ 号对应 2 个及以上成员的成员。
      if (onlyDupQq && !dupQqIds.has(r.id)) return false;
      const created = Date.parse(r.created_at);
      // wo55-170 只看今日注册：created_at 落在 Asia/Shanghai 当天才留。
      if (onlyTodayJoined && (!Number.isFinite(created) || shanghaiDateKey(new Date(created)) !== todayKey)) return false;
      if (Number.isFinite(fromTime) && (!Number.isFinite(created) || created < fromTime)) return false;
      if (Number.isFinite(toTime) && (!Number.isFinite(created) || created > toTime)) return false;
      // wo55-260 只看禁言即将到期：只留 expiringMuteIds 里的成员（24 小时内
      // 到期、长期禁言不计、仅已核查成员）；与其他筛选可叠加。
      if (onlyExpiringMute && !expiringMuteIds.has(r.id)) return false;
      // wo55-282 只看长期禁言：只留 longMuteIds 里的成员（标记长期或剩余
      // >30 天、仅已核查成员）；与其他筛选可叠加。
      if (onlyLongMute && !longMuteIds.has(r.id)) return false;
      // wo55-281 按入班天数分档：复用 daysSinceJoined 口径；created_at
      // 无效（天数 null）时除「全部」外不命中任何一档。
      if (joinedDaysBucket !== 'all') {
        const days = daysSinceJoined(r.created_at);
        if (days === null) return false;
        if (joinedDaysBucket === 'lt30' && !(days < 30)) return false;
        if (joinedDaysBucket === 'd30_90' && !(days >= 30 && days < 90)) return false;
        if (joinedDaysBucket === 'd90_180' && !(days >= 90 && days < 180)) return false;
        if (joinedDaysBucket === 'over180' && !(days >= 180)) return false;
      }
      // wo55-283 只看本月新成员：created_at 的 Asia/Shanghai 年月 = 当月。
      if (onlyThisMonthJoined) {
        const monthKey = shanghaiDateKey(new Date()).slice(0, 7);
        if (!Number.isFinite(created) || shanghaiDateKey(new Date(created)).slice(0, 7) !== monthKey) return false;
      }
      // wo55-299 只看本周新注册：注册时间在近 7 天内；与 wo55-283 本月
      // 口径不同；无注册时间的成员开启时不显示；与其他筛选可叠加。
      if (onlyThisWeekJoined) {
        const cutoff = Date.now() - 7 * 864e5;
        if (!Number.isFinite(created) || created < cutoff) return false;
      }
      if (!q) return true;
      // wo55-259 搜索支持拼音首字母：复用 admin-pro/pinyin 的 fuzzyMatch
      //（原文子串命中，或姓名/用户名拼音首字母子序列命中）；无匹配时正常
      // 返回空列表、不报错。wo55-118 的 QQ 号匹配保留：qqFromEmail 仍作为
      // 匹配文本之一传入。顶替说明：拼音表只覆盖 351 个工具标题用字，
      // 百家姓前 100 仅 10 个在表内（如周、高、钟），多数成员姓名的首字母
      // 匹配不到，只能按原文匹配；要全量姓氏可用，须扩 pinyin.ts 的表
      //（不在本批两个文件范围内，交协调员定夺），此处不另写拼音表。
      return fuzzyMatch(q, r.username, r.display_name ?? '', r.real_name ?? '', r.email ?? '', r.id, qqFromEmail(r.email));
    });
    const time = (value: string | null) => {
      const parsed = value ? Date.parse(value) : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    };
    return matched.sort((a, b) => {
      // wo55-300 按入班天数排序：复用 daysSinceJoined 口径；无入班日期
      //（天数 null）的成员排最后；只改展示顺序。
      if (joinedSort !== 'none') {
        const da = daysSinceJoined(a.created_at);
        const db = daysSinceJoined(b.created_at);
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return joinedSort === 'longest' ? db - da : da - db;
      }
      if (sortBy === 'recent_login') return time(lastSeenAt(b)) - time(lastSeenAt(a));
      // wo55-153 最久未活跃在前：最后活跃升序；从未上线（时间为 0）在最前。
      if (sortBy === 'least_recent_login') return time(lastSeenAt(a)) - time(lastSeenAt(b));
      if (sortBy === 'oldest') return time(a.created_at) - time(b.created_at);
      // wo55-241 按禁言剩余时长排序：禁言中的成员在前、按剩余时长升/降序；
      // 长期禁言（expires_at 为空）与到期时间未查到的禁言成员按剩余无限长算，
      // 排在禁言组末尾；未禁言（含未查过的成员，wo55-120 口径）排最后并在
      // 组内按最新注册；升/降序只影响禁言组内部顺序。
      if (sortBy === 'mute_remaining_asc' || sortBy === 'mute_remaining_desc') {
        const remaining = (account: Account): number | null => {
          if (!mutedById[account.id]) return null;
          const exp = muteExpiresById[account.id];
          if (exp === undefined || exp === null) return Infinity;
          return Math.max(0, exp - Date.now());
        };
        const ra = remaining(a);
        const rb = remaining(b);
        if (ra === null && rb === null) return time(b.created_at) - time(a.created_at);
        if (ra === null) return 1;
        if (rb === null) return -1;
        return sortBy === 'mute_remaining_asc' ? ra - rb : rb - ra;
      }
      return time(b.created_at) - time(a.created_at);
    });
  }, [rows, query, status, roleFilter, platformFilter, sortBy, joinedFrom, joinedTo, muteFilter, mutedById, muteExpiresById, onlyNoted, memberNotes, onlyDupQq, dupQqIds, onlyTodayJoined, noteKeyword, onlyNeverOnline, avatarFilter, avatarById, lastActiveBucket, onlyExpiringMute, expiringMuteIds, joinedDaysBucket, onlyLongMute, longMuteIds, onlyThisMonthJoined, onlyThisWeekJoined, joinedSort]);

  useEffect(() => { setPage(0); }, [query, status, roleFilter, platformFilter, sortBy, joinedFrom, joinedTo, muteFilter, onlyNoted, onlyDupQq, onlyTodayJoined, noteKeyword, onlyNeverOnline, avatarFilter, lastActiveBucket, onlyExpiringMute, joinedDaysBucket, onlyLongMute, onlyThisMonthJoined, onlyThisWeekJoined, joinedSort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const shown = filtered.slice(page * pageSize, (page + 1) * pageSize);

  // wo55-120 当前页普通成员 id 串（字符串依赖，避免 shown 数组每次渲染
  // 都触发重查）；禁言状态只查当前页，每人每会话最多查一次。
  const shownKey = shown.filter(account => account.role === 'member').map(account => account.id).join('|');

  // wo55-120 只查当前页普通成员的禁言状态：复用已有 admin_member_moderation
  // RPC（与单人纪律管理 / 批量解禁同一查询，不新查表、不新 RPC）；查失败
  // 静默跳过、不弹错；结果进 mutedById，行内徽标只读这份结果。
  useEffect(() => {
    if (!shownKey) return;
    const targets = shownKey.split('|').filter(id => !mutedCheckedRef.current.has(id));
    if (!targets.length) return;
    let cancelled = false;
    void (async () => {
      const now = Date.now();
      const found: Record<string, string> = {};
      // wo55-241 同步记下每人的禁言到期时间（长期禁言记 null），供禁言剩余
      // 时长排序与行内剩余文案用；与 found 同一批次写回。
      const expires: Record<string, number | null> = {};
      for (const id of targets) {
        mutedCheckedRef.current.add(id);
        try {
          const { data } = await supabase.rpc('admin_member_moderation', { p_target_user_id: id });
          if (cancelled) return;
          const payload = data as unknown as { actions?: BatchModerationAction[] } | null;
          const active = (payload?.actions ?? []).find(action =>
            action.action_type !== 'warning'
            && !action.revoked_at
            && (!action.expires_at || Date.parse(action.expires_at) > now));
          if (active) {
            found[id] = active.action_type === 'chat_mute' ? '私聊禁言中'
              : active.action_type === 'interaction_suspend' ? '互动受限' : '禁言中';
            const exp = active.expires_at ? Date.parse(active.expires_at) : NaN;
            expires[id] = Number.isFinite(exp) ? exp : null;
          }
        } catch {
          // 查不到就当没有禁言，不打断列表展示。
        }
      }
      if (!cancelled && Object.keys(found).length > 0) {
        setMutedById(current => ({ ...current, ...found }));
        setMuteExpiresById(current => ({ ...current, ...expires }));
      }
    })();
    return () => { cancelled = true; };
  }, [shownKey, muteTick]);

  async function toggleAccount(account: Account) {
    if (!isSuper) {
      setMsg('账号禁用/恢复仅限超级管理员操作。');
      return;
    }
    if (account.id === me) {
      setMsg('不能禁用自己的账号。');
      return;
    }
    const next = !account.joined;
    const verb = next ? '恢复班级权限' : '暂停班级权限';
    if (!(await confirmDialog(`${verb}账号「${account.display_name || account.username}」？${next ? '' : '暂停后将失去班级成员权限，但不会阻止其登录认证。'}` , { confirmText: verb }))) return;
    setBusy(account.id);
    const { error } = await supabase.rpc('set_joined', { target: account.id, j: next });
    setBusy(null);
    if (error) {
      setMsg(`${verb}失败：${adminErrorMessage(error)}`);
      return;
    }
    setMsg(`已${verb}账号。`);
    await load();
  }

  async function batchSetJoined(joined: boolean) {
    if (!isSuper) return setMsg('批量账号操作仅限超级管理员。');
    const targets = filtered.filter(account => selected.has(account.id) && account.role === 'member' && account.id !== me && account.joined !== joined);
    if (!targets.length) return setMsg('没有可执行的选中账号。');
    const verb = joined ? '恢复班级权限' : '暂停班级权限';
    if (!(await confirmDialog('确认' + verb + '选中的 ' + targets.length + ' 个账号？不会处理当前登录账号。', { danger: !joined, confirmText: verb }))) return;
    setBatchBusy(true);
    let success = 0; let failed = 0;
    for (const account of targets) {
      const { error } = await supabase.rpc('set_joined', { target: account.id, j: joined });
      if (error) failed++;
      else { success++; /* set_joined writes its own audit row in the database. */ }
    }
    setBatchBusy(false); setSelected(new Set()); await load();
    setMsg('批量' + verb + '完成：成功 ' + success + ' 个，失败 ' + failed + ' 个。');
  }

  // wo55-099 批量禁言/解禁失败名单：写法沿用 AdminReviewCenter 的
  // failDetail（成员名 + 原因，最多列 10 条，其余只计条数）。
  function batchModFailDetail(fails: BatchModFail[]): string {
    if (!fails.length) return '';
    const shown = fails.slice(0, 10).map(f => `${f.name}：${f.reason}`).join('\n');
    const extra = fails.length > 10 ? `\n另有 ${fails.length - 10} 条失败未列出。` : '';
    return `\n失败名单：\n${shown}${extra}`;
  }

  // wo55-097 成员批量社区禁言：只复用现有 admin_apply_member_moderation，
  // 类型固定 community_mute，统一时长 + 统一原因（至少 8 字，沿用单人
  // 禁言的校验文案）；执行前站内二次确认，入口只对超管开放。
  async function batchMute() {
    if (!isSuper) return setMsg('批量禁言仅限超级管理员操作。');
    const targets = filtered.filter(account => selected.has(account.id) && account.role === 'member' && account.id !== me);
    if (!targets.length) return setMsg('没有可批量禁言的选中成员。');
    const reason = batchMuteReason.trim();
    if (reason.length < 8) {
      setMsg('请填写至少 8 个字的处理原因。');
      return;
    }
    const durationLabel = BATCH_MUTE_DURATION_OPTIONS.find(o => o.value === batchMuteDuration)?.label ?? '';
    if (!(await confirmDialog(`确认对选中的 ${targets.length} 位成员执行社区禁言（${durationLabel}）吗？禁言期间不可发布动态、评论与留言。`, { danger: true, confirmText: '确认批量禁言' }))) return;
    setBatchBusy(true);
    let success = 0;
    const fails: BatchModFail[] = [];
    const mutedOk: string[] = [];
    for (const account of targets) {
      const { error } = await supabase.rpc('admin_apply_member_moderation', {
        p_target_user_id: account.id,
        p_action_type: 'community_mute',
        p_reason: reason,
        p_duration_hours: batchMuteDuration === 'unlimited' ? undefined : Number(batchMuteDuration),
      });
      if (error) fails.push({ name: account.display_name || account.username, reason: adminErrorMessage(error) });
      else { success++; mutedOk.push(account.id); }
    }
    setBatchBusy(false);
    // wo55-120 批量禁言成功后直接记禁言徽标，不用等下次翻页重查。
    if (mutedOk.length > 0) {
      mutedOk.forEach(id => mutedCheckedRef.current.add(id));
      setMutedById(current => {
        const next = { ...current };
        mutedOk.forEach(id => { next[id] = '禁言中'; });
        return next;
      });
    }
    setBatchModResult({ kind: 'mute', success, fails });
    setSelected(new Set());
    setMsg(`批量禁言完成：成功 ${success} 个，失败 ${fails.length} 个。${batchModFailDetail(fails)}`);
  }

  // wo55-098 成员批量解禁：先逐人读 admin_member_moderation 找出当前
  // 生效中的社区禁言（解禁 RPC 要按 action id 调，没有现成禁言的记一条
  // 失败原因、不当作成功），再逐条调 admin_revoke_member_moderation；
  // 解除原因统一由站内 promptDialog 一次填写（至少 8 字，同单人解禁口径）。
  async function batchUnmute() {
    if (!isSuper) return setMsg('批量解禁仅限超级管理员操作。');
    const targets = filtered.filter(account => selected.has(account.id) && account.role === 'member' && account.id !== me);
    if (!targets.length) return setMsg('没有可批量解禁的选中成员。');
    if (!(await confirmDialog(`确认批量解除选中的 ${targets.length} 位成员的社区禁言吗？只解除当前生效中的社区禁言，其他类型限制不动。`, { confirmText: '确认批量解禁' }))) return;
    const reason = await promptDialog('填写解除原因（至少 8 个字）', { placeholder: '说明为什么批量解除社区禁言' });
    if (!reason || reason.trim().length < 8) {
      setMsg('未解禁：请填写至少 8 个字的解除原因。');
      return;
    }
    const cleanReason = reason.trim();
    setBatchBusy(true);
    let success = 0;
    const fails: BatchModFail[] = [];
    // wo55-120 本次已确认不再禁言的成员（解禁成功、或本来就没有生效禁言）：
    // 批量解禁后直接清掉徽标，不用等下次翻页重查。
    const clearedIds: string[] = [];
    for (const account of targets) {
      const label = account.display_name || account.username;
      const { data, error: loadError } = await supabase.rpc('admin_member_moderation', { p_target_user_id: account.id });
      if (loadError) {
        fails.push({ name: label, reason: adminErrorMessage(loadError) });
        continue;
      }
      const payload = data as unknown as { actions?: BatchModerationAction[] };
      const now = Date.now();
      const active = (payload?.actions ?? []).filter(action =>
        action.action_type === 'community_mute'
        && !action.revoked_at
        && (!action.expires_at || Date.parse(action.expires_at) > now));
      if (!active.length) {
        fails.push({ name: label, reason: '当前没有生效中的社区禁言' });
        clearedIds.push(account.id);
        continue;
      }
      let ok = true;
      for (const action of active) {
        const { error } = await supabase.rpc('admin_revoke_member_moderation', {
          p_action_id: action.id,
          p_reason: cleanReason,
        });
        if (error) {
          fails.push({ name: label, reason: adminErrorMessage(error) });
          ok = false;
          break;
        }
      }
      if (ok) { success++; clearedIds.push(account.id); }
    }
    setBatchBusy(false);
    if (clearedIds.length > 0) {
      clearedIds.forEach(id => mutedCheckedRef.current.add(id));
      setMutedById(current => {
        const next = { ...current };
        clearedIds.forEach(id => { delete next[id]; });
        return next;
      });
    }
    setBatchModResult({ kind: 'unmute', success, fails });
    setSelected(new Set());
    setMsg(`批量解禁完成：成功 ${success} 个，失败 ${fails.length} 个。${batchModFailDetail(fails)}`);
  }

  // wo55-133 批量给已选成员发通知：仅超管；已选成员（不含本人）写进
  // 本机 handoff 后跳到通知中心页签，收件人由通知中心挂载时预填。
  // 切页沿用 wo55-090 的「页签进 URL + popstate」机制，不改 Admin.tsx。
  function notifySelectedMembers() {
    if (!isSuper) return setMsg('批量发通知仅限超级管理员操作。');
    const targets = filtered.filter(account => selected.has(account.id) && account.id !== me);
    if (!targets.length) return setMsg('没有可发通知的选中成员。');
    try {
      localStorage.setItem('qznb-admin-notify-recipients', JSON.stringify(targets.map(account => account.id)));
    } catch {
      return setMsg('本机存储不可用，无法把收件人带到通知中心。');
    }
    setSelected(new Set());
    setMsg(`已选 ${targets.length} 位成员，正在打开通知中心填写通知。`);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'notifications');
      window.history.pushState(null, '', url.toString());
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch {
      setMsg(`已选 ${targets.length} 位成员收件人，请手动打开通知中心发送。`);
    }
  }

  // wo55-134 保存成员备注：纯本机 localStorage；备注留空即清除该成员备注。
  function saveMemberNote(id: string) {
    const text = noteDraft.trim();
    setMemberNotes(current => {
      const next = { ...current };
      if (text) next[id] = text;
      else delete next[id];
      return next;
    });
    setEditingNoteId(null);
    setMsg(text ? '已保存成员备注（仅保存在本机浏览器）。' : '已清除该成员备注。');
  }

  // wo55-119 注册时间升序/降序一键切换：只在 最新注册 / 最早注册 之间翻转；
  // 当前是最近上线排序时切到最新注册（再按一次切最早注册）。
  function toggleCreatedSort() {
    setSortBy(current => current === 'newest' ? 'oldest' : 'newest');
  }

  // wo55-153 最后活跃升序/降序一键切换：只在 最近上线 / 最久未活跃 之间翻转；
  // 当前是注册时间排序时切到最近上线（再按一次切最久未活跃）。
  function toggleLastSeenSort() {
    setSortBy(current => current === 'recent_login' ? 'least_recent_login' : 'recent_login');
  }

  // wo55-241 禁言剩余时长升序/降序一键切换：只在 禁言剩余最短在前 /
  // 禁言剩余最长在前 之间翻转；当前是其他排序时切到最短在前。
  function toggleMuteRemainingSort() {
    setSortBy(current => current === 'mute_remaining_asc' ? 'mute_remaining_desc' : 'mute_remaining_asc');
  }

  function exportAccounts(accounts: Account[], scope: 'filtered' | 'selected' | 'dormant') {
    if (!accounts.length) {
      setMsg(scope === 'selected' ? '当前筛选中没有已选成员。' : scope === 'dormant' ? '当前没有沉寂成员。' : '当前筛选没有可导出的账号。');
      return;
    }
    const exportRows = [
      // wo55-242 顶替说明：导出成员 JSON 已存在（wo55-065），本项顶替为 CSV
      // 增加「账号 ID」列：追加在末尾，不动原有列顺序；JSON 导出仍不含账号 ID。
      // wo55-261 再加「最后活跃距今天数」列（在「最后活跃」之后）。
      // wo55-277 再加「禁言剩余时长」列（在「禁言状态」之后）：复用
      // wo55-241 的 muteRemainingLabel 口径。
      // wo55-285 顶替说明：JSON 导出已含「入班天数」字段（wo55-187），
      // 本项改做 CSV 增加「注册月份」列（在「入班天数」之后）：
      // created_at 的 Asia/Shanghai 年月（YYYY-MM），无效填「未统计」，不编造。
      // wo55-331 成员导出 CSV/JSON 增加「QQ 号」列：核对过现有导出列，
      // CSV 与 JSON 里原来都没有 QQ 号列（不是顶替）；QQ 号复用 qqFromEmail
      // 口径（纯数字@qq.com 才取本地部分），缺失留空、不编造；列放在
      // 「用户名」之后，CSV 与 JSON 同位置、同口径。
      ['显示名称', '用户名', 'QQ 号', '角色', '账号状态', '最近使用平台', '注册时间', '入班天数', '注册月份', '最近上线', '最后活跃', '最后活跃距今天数', '禁言状态', '禁言剩余时长', '备注', '账号 ID'],
      ...accounts.map(account => [
        account.display_name || account.username,
        account.username,
        // wo55-331 QQ 号列：复用 qqFromEmail 口径，邮箱非 QQ 邮箱时留空。
        qqFromEmail(account.email),
        account.role,
        account.joined ? '权限正常' : '班级权限已暂停',
        account.client_platform === 'mobile' ? '移动端软件' : account.client_platform === 'web' ? '网页版' : '待识别',
        account.created_at,
        // wo55-187 导出加「入班天数」列：复用 wo55-172 的 daysSinceJoined
        // 口径（created_at 上海日期起算到今天）；created_at 无效填「未统计」，不编造。
        (() => { const days = daysSinceJoined(account.created_at); return days === null ? '未统计' : String(days); })(),
        // wo55-285 顶替：CSV 增加「注册月份」列（YYYY-MM，Asia/Shanghai
        // 口径）；created_at 无效填「未统计」，不编造。
        (() => { const created = Date.parse(account.created_at); return Number.isFinite(created) ? shanghaiDateKey(new Date(created)).slice(0, 7) : '未统计'; })(),
        lastSeenAt(account) || '',
        // wo55-171 最后活跃列：复用 lastSeenAt 口径（登录时间与在线心跳
        // 较晚者），无记录填「从未上线」。
        lastSeenAt(account) ? stamp(lastSeenAt(account)) : '从未上线',
        // wo55-261 最后活跃距今天数列：复用 wo55-244 的 lastActiveDaysAgo
        //（lastSeenAt 口径，自然日向下取整）；从未上线填「从未上线」。
        (() => { const days = lastActiveDaysAgo(account); return days === null ? '从未上线' : String(days); })(),
        // wo55-152 导出含禁言状态与备注：禁言状态复用 wo55-120 的 mutedById
        // 徽标口径（只含禁言期内）；已查过且无禁言记「未禁言」，还没查过的
        // 成员（禁言状态只按当前页查）如实记「未核查」，不编造；备注取
        // wo55-134 存本机的那份（localStorage 键 qznb-admin-member-notes）。
        mutedById[account.id]
          ?? (mutedCheckedRef.current.has(account.id) ? '未禁言' : '未核查'),
        // wo55-277 禁言剩余时长列：禁言中填 muteRemainingLabel 文案（长期 /
        // 即将到期 / 剩 X 天 X 小时）；禁言中但到期时间还没查到填「未统计」，
        // 已查过且未禁言填「未禁言」，还没查过的成员如实记「未核查」，不编造。
        mutedById[account.id]
          ? (muteRemainingLabel(muteExpiresById[account.id]) || '未统计')
          : (mutedCheckedRef.current.has(account.id) ? '未禁言' : '未核查'),
        memberNotes[account.id] ?? '',
        account.id,
      ]),
    ];
    const csv = '\uFEFF' + exportRows.map(row => row.map(value => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-members-' + scope + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    URL.revokeObjectURL(url);
    setMsg('已导出 ' + accounts.length + ' 条基础账号记录（含 QQ 号、入班天数、注册月份、最后活跃距今天数、禁言状态、禁言剩余时长、备注与账号 ID），不包含邮箱；QQ 号按 QQ 邮箱派生，非 QQ 邮箱留空。');
    void alog('member_export', { count: accounts.length, scope: scope + '_basic_fields' });
  }

  function exportFiltered() {
    exportAccounts(filtered, 'filtered');
  }

  function exportSelected() {
    exportAccounts(filtered.filter(account => selected.has(account.id)), 'selected');
  }

  // wo55-065 成员导出 JSON：与现有 CSV 同范围（当前筛选 / 已选）、同字段口径，
  // 不含邮箱与账号 ID；导出后提示条数并写 member_export 审计。
  function exportAccountsJson(accounts: Account[], scope: 'filtered' | 'selected') {
    if (!accounts.length) {
      setMsg(scope === 'selected' ? '当前筛选中没有已选成员。' : '当前筛选没有可导出的账号。');
      return;
    }
    const records = accounts.map(account => ({
      '显示名称': account.display_name || account.username,
      '用户名': account.username,
      // wo55-331 JSON 同口径加「QQ 号」字段：复用 qqFromEmail 口径，
      // 邮箱非 QQ 邮箱时留空、不编造；与 CSV 同位置、同口径。
      'QQ 号': qqFromEmail(account.email),
      '角色': account.role,
      '账号状态': account.joined ? '权限正常' : '班级权限已暂停',
      '最近使用平台': account.client_platform === 'mobile' ? '移动端软件' : account.client_platform === 'web' ? '网页版' : '待识别',
      '注册时间': account.created_at,
      // wo55-187 JSON 同口径加「入班天数」字段，created_at 无效填「未统计」。
      '入班天数': (() => { const days = daysSinceJoined(account.created_at); return days === null ? '未统计' : days; })(),
      '最近上线': lastSeenAt(account) || '',
      // wo55-171 JSON 同口径加 last_active 字段，无记录填「从未上线」。
      'last_active': lastSeenAt(account) || '从未上线',
      // wo55-261 JSON 同口径加「最后活跃距今天数」字段：复用 wo55-244 的
      // lastActiveDaysAgo（lastSeenAt 口径，自然日向下取整）；从未上线
      // 填「从未上线」，与 CSV 同口径。
      '最后活跃距今天数': (() => { const days = lastActiveDaysAgo(account); return days === null ? '从未上线' : days; })(),
    }));
    const json = JSON.stringify(records, null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-members-' + scope + '-' + new Date().toISOString().slice(0, 10) + '.json';
    link.click();
    URL.revokeObjectURL(url);
    setMsg('已导出 ' + accounts.length + ' 条成员记录（JSON 格式，含 QQ 号与最后活跃距今天数），不包含邮箱或账号 ID；QQ 号按 QQ 邮箱派生，非 QQ 邮箱留空。');
    void alog('member_export', { format: 'json', count: accounts.length, scope: scope + '_basic_fields' });
  }

  // wo55-068 导出前条数确认：超过 200 条先用站内 confirmDialog 确认一次。
  async function confirmLargeExport(count: number, scopeLabel: string) {
    if (count <= EXPORT_COUNT_CONFIRM_LIMIT) return true;
    return confirmDialog(
      `本次将导出 ${count} 条成员记录（${scopeLabel}），超过 ${EXPORT_COUNT_CONFIRM_LIMIT} 条，确认继续导出吗？`,
      { confirmText: '确认导出' },
    );
  }

  async function exportFilteredCsv() {
    if (!(await confirmLargeExport(filtered.length, '当前筛选'))) return;
    exportFiltered();
  }

  // wo55-189 沉寂成员一键导出 CSV：只导 dormantMembers（30 天未上线，
  // 含从未上线），与当前筛选无关；超过 200 条同样先确认；无沉寂成员
  // 时按钮已禁用，这里再拦一次并明示。
  async function exportDormantCsv() {
    if (!dormantMembers.length) {
      setMsg('当前没有沉寂成员（30 天未上线，含从未上线）。');
      return;
    }
    if (!(await confirmLargeExport(dormantMembers.length, '沉寂成员'))) return;
    exportAccounts(dormantMembers, 'dormant');
  }

  // wo55-191 点月份 chips 把入班日期范围设为当月：与 wo55-170 只看今日
  // 注册互斥（打开今日开关时起止日期已清空，这里反向关掉今日开关，
  // 避免两者叠加筛空）。
  function applyMonthFilter(monthKey: string) {
    const range = monthRange(monthKey);
    setOnlyTodayJoined(false);
    // wo55-283 本月开关与按月份设日期范围互斥：点月份 chips 时关掉本月开关。
    setOnlyThisMonthJoined(false);
    setJoinedFrom(range.from);
    setJoinedTo(range.to);
    setMsg(`已按 ${monthKey} 月筛选入班日期（${range.from} 至 ${range.to}），点「清除日期」可取消。`);
  }

  // wo55-192 一键清空全部筛选：搜索、状态、角色、平台、禁言状态、备注
  // 关键词、日期范围与全部开关、排序一起恢复默认；只影响本页显示，不动数据。
  function clearAllFilters() {
    setQuery('');
    setStatus('all');
    setRoleFilter('all');
    setPlatformFilter('all');
    setMuteFilter('all');
    setOnlyNoted(false);
    setOnlyDupQq(false);
    setOnlyTodayJoined(false);
    setJoinedFrom('');
    setJoinedTo('');
    setNoteKeyword('');
    setOnlyNeverOnline(false);
    // wo55-243/244 本批新增的两个筛选开关也一起恢复默认（头像缓存不清，下次直接用）。
    setAvatarFilter('all');
    setLastActiveBucket('all');
    // wo55-260 只看禁言即将到期开关也一起恢复默认。
    setOnlyExpiringMute(false);
    // wo55-281/282/283 本批新增的三个筛选也一起恢复默认。
    setJoinedDaysBucket('all');
    setOnlyLongMute(false);
    setOnlyThisMonthJoined(false);
    // wo55-299/300 本批新增的筛选与排序也一起恢复默认。
    setOnlyThisWeekJoined(false);
    setJoinedSort('none');
    setSortBy('newest');
    setMsg('已清空全部筛选与排序，恢复默认列表。');
  }

  async function exportSelectedCsv() {
    const targets = filtered.filter(account => selected.has(account.id));
    if (!(await confirmLargeExport(targets.length, '已选成员'))) return;
    exportSelected();
  }

  async function exportFilteredJson() {
    if (!(await confirmLargeExport(filtered.length, '当前筛选'))) return;
    exportAccountsJson(filtered, 'filtered');
  }

  async function exportSelectedJson() {
    const targets = filtered.filter(account => selected.has(account.id));
    if (!(await confirmLargeExport(targets.length, '已选成员'))) return;
    exportAccountsJson(targets, 'selected');
  }

  // wo55-066 导入模板下载：只保留可导入的三列（显示名称、用户名、角色），
  // 附 2 行明显是示例的数据；下载后提示模板说明。
  function downloadImportTemplate() {
    const templateRows = [
      ['显示名称', '用户名', '角色'],
      ['示例用户1', 'demo-user-1', 'member'],
      ['示例用户2', 'demo-user-2', 'admin'],
    ];
    const csv = '\uFEFF' + templateRows.map(row => row.map(value => '"' + value.replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-members-import-template.csv';
    link.click();
    URL.revokeObjectURL(url);
    setMsg('已下载导入模板：仅含显示名称、用户名、角色三列；请把示例行替换为真实数据，角色只能填 member、admin 或 super_admin。');
  }

  // wo55-067 CSV 导入校验预览：只校验、不写库、不调任何写入 RPC。
  function validateImportCsv(text: string, fileName: string) {
    const parsed = parseCsvText(text);
    // 角色集合读文件里已有的 roleCounts 键（member / admin / super_admin），不硬编新角色。
    const validRoles = new Set(Object.keys(roleCounts));
    const existingUsernames = new Set(rows.map(r => r.username.toLocaleLowerCase()));
    const seen = new Set<string>();
    const validRows: ImportRow[] = [];
    const errors: ImportError[] = [];
    let total = 0;
    let headerSkipped = false;
    for (let i = 0; i < parsed.length; i++) {
      const cells = parsed[i];
      if (cells.every(cell => cell.trim() === '')) continue;
      if (!headerSkipped && (cells[0]?.trim() === '显示名称' || cells[1]?.trim() === '用户名')) {
        headerSkipped = true;
        continue;
      }
      const line = i + 1;
      total++;
      const displayName = (cells[0] ?? '').trim();
      const username = (cells[1] ?? '').trim();
      const role = (cells[2] ?? '').trim();
      const problems: string[] = [];
      if (!displayName) problems.push('显示名称必填');
      if (!username) problems.push('用户名必填');
      else if (!/^[A-Za-z0-9_-]{2,20}$/.test(username)) problems.push('用户名格式不合法（仅允许字母、数字、下划线、连字符，长度 2–20）');
      if (!role) problems.push('角色必填');
      else if (!validRoles.has(role)) problems.push('角色须为 ' + [...validRoles].join(' / ') + ' 之一');
      const lower = username.toLocaleLowerCase();
      if (username && seen.has(lower)) problems.push('与文件内其他行用户名重复');
      else if (username) seen.add(lower);
      if (username && existingUsernames.has(lower)) problems.push('用户名已存在于当前成员列表');
      if (problems.length > 0) errors.push({ line, reason: problems.join('；') });
      else validRows.push({ line, displayName, username, role });
    }
    setImportResult({ fileName, total, validRows, errors });
    // wo55-082 新文件重新校验时清掉上一批的正式导入结果，避免新旧混淆。
    setImportRun(null);
    setMsg(`导入校验完成：共 ${total} 行，有效 ${validRows.length} 行，无效 ${errors.length} 行。本批只做校验预览，不写入数据库。`);
  }

  function handleImportFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      validateImportCsv(String(reader.result ?? ''), file.name);
    };
    reader.onerror = () => setMsg('读取导入文件失败，请重试。');
    reader.readAsText(file, 'utf-8');
  }

  // wo55-081 正式导入用的邀请码：8 位大小写字母 + 数字，同一批内去重防撞。
  function generateInviteCode(used: Set<string>): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint32Array(8);
    crypto.getRandomValues(bytes);
    let code = '';
    for (let i = 0; i < 8; i++) code += alphabet[bytes[i] % alphabet.length];
    if (used.has(code)) return generateInviteCode(used);
    used.add(code);
    return code;
  }

  async function copyInviteCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setMsg('已复制邀请码 ' + code + '，请发给对应成员注册使用。');
    } catch {
      setMsg('复制失败，请手动复制邀请码 ' + code + '。');
    }
  }

  // wo55-081 正式导入：逐行调 create_invite_code 生成注册邀请码（nickname=显示
  // 名称、role=导入角色）。浏览器端没有创建 auth 账号的权限，这里不直接建号，
  // 成员凭邀请码自行注册入班；导入前二次确认，写明将生成 N 个邀请码。
  // wo55-082 导入前先查 invite_codes.nickname 与当前成员用户名去重，重复行跳过。
  // wo55-083 完成后调一次 log_admin_action 记 member_import，失败界面上明示。
  async function runFormalImport() {
    if (!importResult || importResult.validRows.length === 0 || importBusy) return;
    const count = importResult.validRows.length;
    const confirmed = await confirmDialog(
      `正式导入将为 ${count} 位成员各生成一个注册邀请码（显示名称作为邀请备注、角色按导入角色），成员凭邀请码自行注册入班；浏览器端无法直接创建账号。确认开始导入吗？`,
      { confirmText: '确认正式导入' },
    );
    if (!confirmed) return;
    setImportBusy(true);
    setImportRun(null);
    // 去重：现有邀请码的 nickname（显示名称）与当前成员列表的用户名。
    const { data: codeRows, error: codeError } = await supabase.from('invite_codes').select('nickname');
    if (codeError) {
      setImportBusy(false);
      setMsg(`正式导入已取消：读取现有邀请码失败（${adminErrorMessage(codeError)}），未生成任何邀请码。`);
      return;
    }
    const existingNicknames = new Set((codeRows ?? []).map(row => (row.nickname ?? '').trim().toLocaleLowerCase()).filter(Boolean));
    const existingUsernames = new Set(rows.map(r => r.username.toLocaleLowerCase()));
    const usedCodes = new Set<string>();
    const runRows: ImportRunRow[] = [];
    let success = 0;
    let failed = 0;
    let skipped = 0;
    for (const row of importResult.validRows) {
      const nickKey = row.displayName.trim().toLocaleLowerCase();
      if (existingNicknames.has(nickKey) || existingUsernames.has(row.username.toLocaleLowerCase())) {
        skipped++;
        runRows.push({ ...row, status: 'skipped', reason: '已存在，跳过' });
        continue;
      }
      const code = generateInviteCode(usedCodes);
      const { error } = await supabase.rpc('create_invite_code', {
        new_code: code,
        nick: row.displayName,
        p_role: row.role,
      });
      if (error) {
        failed++;
        runRows.push({ ...row, status: 'failed', reason: adminErrorMessage(error, '生成邀请码失败') });
      } else {
        success++;
        existingNicknames.add(nickKey);
        runRows.push({ ...row, status: 'success', code });
      }
    }
    let auditFailed = false;
    const { error: auditError } = await supabase.rpc('log_admin_action', {
      p_action: 'member_import',
      p_detail: JSON.stringify({ file: importResult.fileName, mode: 'formal', success, failed, skipped }),
    });
    if (auditError) auditFailed = true;
    setImportRun({ fileName: importResult.fileName, rows: runRows, success, failed, skipped, auditFailed });
    setImportBusy(false);
    setMsg(
      `正式导入完成：成功 ${success} 个、失败 ${failed} 个、跳过 ${skipped} 个。` +
      (auditFailed ? '注意：导入审计记录写入失败，请在操作日志中核对本次导入。' : '已写入导入审计记录。'),
    );
  }

  async function copyAccountId(account: Account) {
    try {
      await navigator.clipboard.writeText(account.id);
      setMsg('已复制 ' + (account.display_name || account.username) + ' 的账号 ID。');
    } catch {
      setMsg('复制失败，请展开详细信息后手动复制账号 ID。');
    }
  }

  // wo55-301 复制成员信息：用户名 / QQ 号 / 入班日期；QQ 号复用
  // qqFromEmail 口径（纯数字@qq.com 才取本地部分），入班日期取 created_at
  // 的 Asia/Shanghai 日期；缺失字段留空、不编造；复制失败用站内提示，
  // 不用原生弹窗。
  async function copyMemberInfo(account: Account) {
    const qq = qqFromEmail(account.email);
    const created = Date.parse(account.created_at);
    const joinedDate = Number.isFinite(created) ? shanghaiDateKey(new Date(created)) : '';
    const text = [`用户名：${account.username}`, `QQ 号：${qq}`, `入班日期：${joinedDate}`].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setMsg('已复制 ' + (account.display_name || account.username) + ' 的成员信息。');
    } catch {
      setMsg('复制失败，请重试或手动复制成员信息。');
    }
  }

  // wo55-317 复制已选成员 QQ 号列表：QQ 号复用 qqFromEmail 口径
  //（纯数字@qq.com 才取本地部分）；无 QQ 号的成员跳过并在提示里写清
  // 跳过人数；QQ 号之间用换行分隔，方便粘贴到 QQ 群发；无已选成员时
  // 按钮禁用，函数内再拦一次；复制失败用站内提示，不用原生弹窗。
  async function copySelectedQqNumbers() {
    const targets = filtered.filter(account => selected.has(account.id));
    if (!targets.length) {
      setMsg('没有已选成员，请先勾选成员。');
      return;
    }
    const qqList: string[] = [];
    let skipped = 0;
    targets.forEach(account => {
      const qq = qqFromEmail(account.email);
      if (qq) qqList.push(qq);
      else skipped++;
    });
    if (!qqList.length) {
      setMsg(`已选 ${targets.length} 位成员都没有 QQ 号（邮箱非 QQ 邮箱），无可复制的 QQ 号。`);
      return;
    }
    try {
      await navigator.clipboard.writeText(qqList.join('\n'));
      setMsg(`已复制 ${qqList.length} 个 QQ 号（每行一个，方便粘贴到 QQ 群发）${skipped > 0 ? `；已选成员中有 ${skipped} 位无 QQ 号，已跳过` : ''}。`);
    } catch {
      setMsg('复制失败，请重试或手动复制 QQ 号。');
    }
  }

  async function deleteAccount(account: Account) {
    if (!isSuper) {
      setMsg('删除账号仅限超级管理员操作。');
      return;
    }
    if (account.id === me) {
      setMsg('不能删除自己的账号。');
      return;
    }
    if (account.role !== 'member') {
      setMsg('为防止误删管理员，只允许删除普通成员账号。');
      return;
    }
    const label = account.display_name || account.username;
    const confirmed = await confirmDialog(
      `确定永久删除成员「${label}」？此操作不可撤销。该成员的个人资料和登录账号将被删除；其发布的帖子、评论、私信等关联内容也可能因数据库级联规则一并删除。其他成员的账号不会被删除。`,
      { danger: true, confirmText: '确认删除' }
    );
    if (!confirmed) return;
    const reason = await promptDialog('填写直接永久删除原因（至少 8 个字）', { placeholder: '说明删除原因及必要性' });
    if (!reason || reason.trim().length < 8) {
      setMsg('未提交：请填写至少 8 个字的审批原因。');
      return;
    }
    setBusy(account.id);
    const { error } = await supabase.rpc('admin_execute_sensitive_action', {
      p_action_type: 'delete_member_account',
      p_target_user_id: account.id,
      // The database RPC requires NULL for delete_member_account; requested_role
      // is only used by the set_role action. The generated Args type cannot
      // express a nullable text parameter, hence the cast.
      p_requested_role: null as unknown as string,
      p_reason: reason.trim(),
    });
    setBusy(null);
    if (error) {
      setMsg(`超级管理员直接删除失败：${adminErrorMessage(error)}`);
      return;
    }
    setMsg(`已直接删除「${label}」的成员账号，操作已写入审计日志。`);
    await load();
  }

  async function deletePosts(account: Account) {
    if (!isSuper) {
      setMsg('删除帖子仅限超级管理员操作。');
      return;
    }
    if (account.id === me) {
      setMsg('不能删除自己的帖子。');
      return;
    }
    if (account.role !== 'member') {
      setMsg('为防止误删管理员，只允许删除普通成员账号的帖子。');
      return;
    }
    const label = account.display_name || account.username;
    setBusy(account.id);
    const { data, error } = await supabase.rpc('count_account_posts', { p_target: account.id });
    setBusy(null);
    if (error) {
      setMsg(`读取帖子数量失败：${adminErrorMessage(error)}`);
      return;
    }
    const counts = (data ?? {}) as { posts?: number; love_wall_posts?: number; song_posts?: number; total?: number };
    const posts = counts.posts ?? 0;
    const love = counts.love_wall_posts ?? 0;
    const songs = counts.song_posts ?? 0;
    const total = counts.total ?? posts + love + songs;
    if (total === 0) {
      setMsg(`「${label}」没有可删除的帖子。`);
      return;
    }
    const confirmed = await confirmDialog(
      `确定删除「${label}」的全部帖子吗？动态 ${posts} 条、表白墙 ${love} 条、歌声墙 ${songs} 条，共 ${total} 条，删除后不可恢复；账号本身保留。`,
      { danger: true, confirmText: '确认删除全部帖子' }
    );
    if (!confirmed) return;
    setBusy(account.id);
    const { data: result, error: delError } = await supabase.rpc('delete_account_posts', { p_target: account.id });
    setBusy(null);
    if (delError) {
      setMsg(`删除帖子失败：${adminErrorMessage(delError)}`);
      return;
    }
    const done = (result ?? {}) as { posts?: number; love_wall_posts?: number; song_posts?: number; total?: number };
    setMsg(`已删除「${label}」的全部帖子：动态 ${done.posts ?? 0} 条、表白墙 ${done.love_wall_posts ?? 0} 条、歌声墙 ${done.song_posts ?? 0} 条，共 ${done.total ?? total} 条。操作已写入审计日志。`);
    await load();
  }

  function toggleDetails(id: string) {
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const activeCount = rows.filter((r) => r.joined).length;
  const disabledCount = rows.length - activeCount;
  const roleCounts = useMemo(() => {
    const counts = { super_admin: 0, admin: 0, member: 0 };
    rows.forEach(r => { if (r.role in counts) counts[r.role as keyof typeof counts]++; });
    return counts;
  }, [rows]);

  // 角色与权限矩阵（借 yile2020/fastapi-react-admin 的用户 / 角色 / 菜单三层
  // RBAC 思路：角色决定可见行与可见菜单，而不仅是可见按钮）。本表按 Admin.tsx
  // 的 TABS_ALL 仅超管标记如实列出；普通成员不进入管理后台；行级数据范围由
  // 服务端函数 admin_member_accounts 决定，前端只做展示，不做权限判定。
  const ROLE_MATRIX: { capability: string; superAdmin: boolean; admin: boolean }[] = [
    { capability: '账号管理（改状态、删账号、删帖）', superAdmin: true, admin: false },
    { capability: '审批中心（双人审批高风险操作）', superAdmin: true, admin: false },
    { capability: '安全防护（登录异常、敏感词、会话）', superAdmin: true, admin: false },
    { capability: '安全与监控（巡检、备份、邮件）', superAdmin: true, admin: false },
    { capability: '数据分析 / 备份与恢复 / 版本发布 / 招聘', superAdmin: true, admin: false },
    { capability: '内容审核 / 表白墙 / 歌声墙 / 广播 / 反馈', superAdmin: true, admin: true },
    { capability: '公告 / 活动 / 段位 / 应用管理 / 游客管理', superAdmin: true, admin: true },
    { capability: '账户安全（改本人密码、二级密码、验证器）', superAdmin: true, admin: true },
  ];
  const moderationTarget = rows.find(account => account.id === moderationId && account.role === 'member') ?? null;

  return <section className="admin-accounts-page">
    <div className="admin-pro-stat-grid">
      <AdminStatCard label="全部账号" value={rows.length} hint="注册成员总数 · 点卡清除筛选" onClick={() => { setStatus('all'); setRoleFilter('all'); }} />
      <AdminStatCard label="正常成员" value={activeCount} hint="班级权限正常" onClick={() => setStatus('active')} />
      <AdminStatCard label="已禁用" value={disabledCount} hint="班级权限已暂停" onClick={() => setStatus('disabled')} />
      <AdminStatCard label="超级管理员" value={roleCounts.super_admin} hint="点卡只看超级管理员" onClick={() => setRoleFilter('super_admin')} />
      <AdminStatCard label="内容管理员" value={roleCounts.admin} hint="点卡只看内容管理员" onClick={() => setRoleFilter('admin')} />
      <AdminStatCard label="普通成员" value={roleCounts.member} hint="点卡只看普通成员" onClick={() => setRoleFilter('member')} />
    </div>
    <p className="admin-pro-panel-note" style={{ marginTop: 0 }}>最近上线取登录时间与在线心跳中较晚的一个：成员登录后不退出、每天打开站点也会更新。敏感字段仅通过受权限保护的数据库函数读取。</p>

    <div className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">角色与权限矩阵</h3>
      <p className="admin-pro-panel-sub">角色决定能看到哪些菜单、能操作哪些账号；改角色走审批中心双人审批，不在本页直接改。普通成员不进入管理后台。</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,0.7fr) minmax(0,0.7fr)', gap: 0, fontSize: 12 }}>
        <div style={{ color: 'rgba(0,0,0,0.65)', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid rgba(0,0,0,.12)' }}>能力</div>
        <div style={{ color: 'rgba(0,0,0,0.65)', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid rgba(0,0,0,.12)', textAlign: 'center' }}>超级管理员</div>
        <div style={{ color: 'rgba(0,0,0,0.65)', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid rgba(0,0,0,.12)', textAlign: 'center' }}>内容管理员</div>
        {ROLE_MATRIX.map(row => (
          <div key={row.capability} style={{ display: 'contents' }}>
            <div style={{ padding: '7px 4px', borderBottom: '1px solid rgba(0,0,0,.06)', lineHeight: 1.5 }}>{row.capability}</div>
            <div style={{ padding: '7px 4px', borderBottom: '1px solid rgba(0,0,0,.06)', textAlign: 'center' }}>
              <span className={['admin-pro-status-pill', row.superAdmin ? 'is-healthy' : 'is-error'].join(' ')}>{row.superAdmin ? '可' : '无'}</span>
            </div>
            <div style={{ padding: '7px 4px', borderBottom: '1px solid rgba(0,0,0,.06)', textAlign: 'center' }}>
              <span className={['admin-pro-status-pill', row.admin ? 'is-healthy' : 'is-error'].join(' ')}>{row.admin ? '可' : '无'}</span>
            </div>
          </div>
        ))}
      </div>
    </div>

    <AdminOnboarding me={me} setMsg={setMsg} />

    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div>
          <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>账号列表</h2>
          <p className="admin-pro-panel-sub">搜索、筛选与排序只影响本页显示；导出不含邮箱（QQ 号按 QQ 邮箱派生后单独成列，非 QQ 邮箱留空；CSV 另含账号 ID）。</p>
        </div>
        <button type="button" className="mini ghost" disabled={loading} onClick={() => void load()}>{loading ? '加载中' : '刷新'}</button>
      </div>
      <label className="admin-pro-table-search">
        <span aria-hidden="true">搜</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索用户名、真实姓名、QQ 号、邮箱或账号 ID（支持拼音首字母）"
          aria-label="搜索账号" />
      </label>
      {/* wo55-259 搜索框旁注明支持拼音首字母；拼音表只覆盖部分汉字，
          未覆盖的字仍按原文匹配（见 filtered 处顶替说明）。 */}
      <p className="admin-pro-panel-note" data-wo="wo55-259" style={{ margin: '6px 0 0' }}>支持按姓名 / 用户名拼音首字母搜索；拼音表只覆盖部分汉字，未覆盖的字仍按原文匹配。</p>
      {/* wo55-260 禁言即将到期提醒：只计已核查成员中到期时间在未来 24 小时
          内的禁言，长期禁言不计；无即将到期时横幅不显示，只留禁用开关与说明。 */}
      {expiringMuteMembers.length > 0 ? (
        <div className="admin-pro-note-block" data-wo="wo55-260" style={{ marginTop: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 750 }}>禁言即将到期：24 小时内到期的禁言有 {expiringMuteMembers.length} 人（长期禁言不计；仅统计已核查成员）</div>
          <div style={{ marginTop: 8 }}>
            <button type="button" className={['admin-pro-chip', onlyExpiringMute ? 'is-active' : ''].join(' ')}
              aria-pressed={onlyExpiringMute} onClick={() => setOnlyExpiringMute(v => !v)}>
              只看即将到期（{expiringMuteMembers.length}）{onlyExpiringMute ? '（已开启）' : ''}
            </button>
          </div>
        </div>
      ) : (
        <div className="admin-pro-panel-note" data-wo="wo55-260" style={{ margin: '6px 0 0' }}>
          暂无 24 小时内到期的禁言（长期禁言不计；仅统计已核查成员）。
          <button type="button" className="admin-pro-chip" disabled style={{ marginLeft: 6, opacity: .55 }}>只看即将到期（0）</button>
        </div>
      )}
      {/* wo55-263 按班级权限状态筛选 chips：口径复用 joined（joined 为真=
          权限正常）；本组即原「状态」筛选，补上各状态人数与任务定名文案，
          与其他筛选可叠加；不另立一组平行筛选，避免两处控件控同一状态。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="班级权限状态">
        <span className="admin-pro-table-filter-label">班级权限状态</span>
        {([['all', '全部', rows.length], ['active', '权限正常', activeCount], ['disabled', '已暂停', disabledCount]] as Array<['all' | 'active' | 'disabled', string, number]>).map(([value, label, count]) =>
          <button key={value} type="button" className={['admin-pro-chip', status === value ? 'is-active' : ''].join(' ')}
            aria-pressed={status === value} onClick={() => setStatus(value)}>{label}（{count}）</button>)}
      </div>
      {/* wo55-115（角色筛选增强：原角色筛选 chips 前几批已做，本项补各角色人数）：
          角色筛选 chips 后附各角色人数，点卡与原筛选行为一致。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="角色">
        <span className="admin-pro-table-filter-label">角色</span>
        {([['all', '全部角色'], ['member', '普通成员'], ['admin', '内容管理员'], ['super_admin', '超级管理员']] as const).map(([value, label]) =>
          <button key={value} type="button" className={['admin-pro-chip', roleFilter === value ? 'is-active' : ''].join(' ')}
            aria-pressed={roleFilter === value} onClick={() => setRoleFilter(value)}>{label}（{value === 'all' ? rows.length : roleCounts[value]}）</button>)}
      </div>
      {/* wo55-151 顶替（注册来源无真实字段，见文件顶部 platformOf 说明）：
          按最近使用平台筛选 chips，人数按 platformOf 口径计数。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="最近使用平台">
        <span className="admin-pro-table-filter-label">使用平台</span>
        {([['all', '全部平台'], ['mobile', '移动端软件'], ['web', '网页版'], ['unknown', '待识别']] as const).map(([value, label]) =>
          <button key={value} type="button" className={['admin-pro-chip', platformFilter === value ? 'is-active' : ''].join(' ')}
            aria-pressed={platformFilter === value} onClick={() => setPlatformFilter(value)}>{label}（{value === 'all' ? rows.length : platformCounts[value]}）</button>)}
      </div>
      {/* wo55-136 按禁言状态筛选：禁言中 = mutedById 里有该成员（wo55-120 口径，
          只含禁言期内）；人数按 mutedById 计数，未查过的成员暂计入未禁言。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="禁言状态">
        <span className="admin-pro-table-filter-label">禁言状态</span>
        {([['all', '全部成员'], ['muted', '禁言中'], ['unmuted', '未禁言']] as const).map(([value, label]) =>
          <button key={value} type="button" className={['admin-pro-chip', muteFilter === value ? 'is-active' : ''].join(' ')}
            aria-pressed={muteFilter === value} onClick={() => setMuteFilter(value)}>{label}（{value === 'all' ? rows.length : value === 'muted' ? mutedCount : rows.length - mutedCount}）</button>)}
      </div>
      {/* wo55-244 按最后活跃距今天数分档筛选：7 天内 / 8–30 天 / 超 30 天 /
          从未上线；人数按全量成员计数，与 wo55-190 只看从未上线可叠加。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="最后活跃">
        <span className="admin-pro-table-filter-label">最后活跃</span>
        {([['all', '全部成员', rows.length], ['d7', '7 天内', lastActiveBucketCounts.d7], ['d8_30', '8–30 天', lastActiveBucketCounts.d8_30], ['over30', '超 30 天', lastActiveBucketCounts.over30], ['never', '从未上线', lastActiveBucketCounts.never]] as Array<[LastActiveBucket, string, number]>).map(([value, label, count]) =>
          <button key={value} type="button" data-wo="wo55-244" className={['admin-pro-chip', lastActiveBucket === value ? 'is-active' : ''].join(' ')}
            aria-pressed={lastActiveBucket === value} onClick={() => setLastActiveBucket(value)}>{label}（{count}）</button>)}
      </div>
      {/* wo55-281 成员按入班天数分档筛选：30 天内 / 30–90 天 / 90–180 天 /
          180 天以上；人数按全量成员计数（created_at 无效的不计入任何一档）。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="入班天数">
        <span className="admin-pro-table-filter-label">入班天数</span>
        {([['all', '全部成员', rows.length], ['lt30', '30 天内', joinedDaysBucketCounts.lt30], ['d30_90', '30–90 天', joinedDaysBucketCounts.d30_90], ['d90_180', '90–180 天', joinedDaysBucketCounts.d90_180], ['over180', '180 天以上', joinedDaysBucketCounts.over180]] as Array<[JoinedDaysBucket, string, number]>).map(([value, label, count]) =>
          <button key={value} type="button" data-wo="wo55-281" className={['admin-pro-chip', joinedDaysBucket === value ? 'is-active' : ''].join(' ')}
            aria-pressed={joinedDaysBucket === value} onClick={() => setJoinedDaysBucket(value)}>{label}（{count}）</button>)}
      </div>
      {/* wo55-134/135 更多筛选开关：只看有备注（本机备注）、只看重复 QQ。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="更多筛选">
        <span className="admin-pro-table-filter-label">更多筛选</span>
        <button type="button" className={['admin-pro-chip', onlyNoted ? 'is-active' : ''].join(' ')}
          aria-pressed={onlyNoted} onClick={() => setOnlyNoted(v => !v)}>只看有备注{onlyNoted ? '（已开启）' : ''}</button>
        <button type="button" className={['admin-pro-chip', onlyDupQq ? 'is-active' : ''].join(' ')}
          aria-pressed={onlyDupQq} onClick={() => setOnlyDupQq(v => !v)}>只看重复 QQ{onlyDupQq ? '（已开启）' : ''}</button>
        {/* wo55-190 只看从未上线：lastSeenAt 无记录的成员；人数按全量成员计数。 */}
        <button type="button" className={['admin-pro-chip', onlyNeverOnline ? 'is-active' : ''].join(' ')}
          aria-pressed={onlyNeverOnline} onClick={() => setOnlyNeverOnline(v => !v)}>只看从未上线（{neverOnlineCount}）{onlyNeverOnline ? '（已开启）' : ''}</button>
        {/* wo55-243 只看有头像 / 无头像：按 profiles.avatar_path 是否为空；
            点第一次才查头像信息（查到后 chips 上补人数），与现有筛选叠加；
            再点同一项恢复全部。 */}
        <button type="button" data-wo="wo55-243" className={['admin-pro-chip', avatarFilter === 'with' ? 'is-active' : ''].join(' ')}
          aria-pressed={avatarFilter === 'with'}
          onClick={() => { setAvatarFilter(v => v === 'with' ? 'all' : 'with'); void ensureAvatarMap(); }}>只看有头像{avatarCounts ? `（${avatarCounts.withAvatar}）` : ''}</button>
        <button type="button" data-wo="wo55-243" className={['admin-pro-chip', avatarFilter === 'without' ? 'is-active' : ''].join(' ')}
          aria-pressed={avatarFilter === 'without'}
          onClick={() => { setAvatarFilter(v => v === 'without' ? 'all' : 'without'); void ensureAvatarMap(); }}>只看无头像{avatarCounts ? `（${avatarCounts.withoutAvatar}）` : ''}</button>
        {/* wo55-282 只看长期禁言：禁言中且标记长期或剩余时长 >30 天；
            人数只计已核查成员（wo55-241 口径），与现有筛选可叠加。 */}
        <button type="button" data-wo="wo55-282" className={['admin-pro-chip', onlyLongMute ? 'is-active' : ''].join(' ')}
          aria-pressed={onlyLongMute} onClick={() => setOnlyLongMute(v => !v)}>只看长期禁言（{longMuteMembers.length}）{onlyLongMute ? '（已开启）' : ''}</button>
        {/* wo55-188 按备注关键词搜索：只匹配本机备注内容；没有备注的成员不命中。 */}
        <input value={noteKeyword} onChange={(e) => setNoteKeyword(e.target.value)}
          placeholder="按用户名或备注关键词搜索" aria-label="按用户名或备注关键词搜索成员"
          style={{ width: 180, minHeight: 36, boxSizing: 'border-box', fontSize: 12.5, padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(0,0,0,.18)' }} />
        {noteKeyword.trim() && <button type="button" className="mini ghost" onClick={() => setNoteKeyword('')}>清除备注关键词</button>}
      </div>
      {/* wo55-116 入班日期范围筛选：起止用站内 DateTimeField（滚轮弹层），
          按注册时间前端过滤；只填一边时另一边不限。 */}
      <div className="admin-pro-table-filter" role="group" aria-label="入班日期范围">
        <span className="admin-pro-table-filter-label">入班日期</span>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', flex: 1 }}>
          <DateTimeField mode="date" value={joinedFrom} onChange={v => { setJoinedFrom(v); if (v && onlyTodayJoined) setOnlyTodayJoined(false); if (v && onlyThisMonthJoined) setOnlyThisMonthJoined(false); }} placeholder="开始日期" clearable style={{ width: 150, margin: 0 }} />
          <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5 }}>至</span>
          <DateTimeField mode="date" value={joinedTo} onChange={v => { setJoinedTo(v); if (v && onlyTodayJoined) setOnlyTodayJoined(false); if (v && onlyThisMonthJoined) setOnlyThisMonthJoined(false); }} placeholder="结束日期" clearable style={{ width: 150, margin: 0 }} />
          {(joinedFrom || joinedTo) && <button type="button" className="mini ghost" onClick={() => { setJoinedFrom(''); setJoinedTo(''); }}>清除日期</button>}
          {/* wo55-170 只看今日注册快捷开关：按 Asia/Shanghai 当天过滤，
              打开时清空起止日期范围（与 wo55-116 互斥，照 wo55-165/wo55-014
              写法）；开关旁显示今日注册计数。 */}
          <button type="button" data-wo="wo55-170" className={['admin-pro-chip', onlyTodayJoined ? 'is-active' : ''].join(' ')}
            aria-pressed={onlyTodayJoined}
            onClick={() => {
              const next = !onlyTodayJoined;
              setOnlyTodayJoined(next);
              if (next) { setJoinedFrom(''); setJoinedTo(''); setOnlyThisMonthJoined(false); }
            }}>只看今日注册（{todayJoinedCount}）</button>
          {/* wo55-283 只看本月新成员：注册月份（Asia/Shanghai 年月）= 当月；
              打开时清空起止日期范围并关掉「只看今日注册」（与 wo55-170/116
              互斥）；开关旁显示本月新成员计数。 */}
          <button type="button" data-wo="wo55-283" className={['admin-pro-chip', onlyThisMonthJoined ? 'is-active' : ''].join(' ')}
            aria-pressed={onlyThisMonthJoined}
            onClick={() => {
              const next = !onlyThisMonthJoined;
              setOnlyThisMonthJoined(next);
              if (next) { setJoinedFrom(''); setJoinedTo(''); setOnlyTodayJoined(false); }
            }}>只看本月新成员（{thisMonthJoinedCount}）</button>
          {/* wo55-299 只看本周新注册：注册时间在近 7 天内（与 wo55-283
              本月口径不同）；与其他筛选可叠加，不互斥；开关旁显示本周
              新注册计数。 */}
          <button type="button" data-wo="wo55-299" className={['admin-pro-chip', onlyThisWeekJoined ? 'is-active' : ''].join(' ')}
            aria-pressed={onlyThisWeekJoined}
            onClick={() => setOnlyThisWeekJoined(v => !v)}>只看本周新注册（{thisWeekJoinedCount}）</button>
        </div>
      </div>
      <div className="admin-pro-actions-row">
        <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5 }}>排序</span>
        <OptionSheet title="排序" value={sortBy} options={[...SORT_OPTIONS]}
          onChange={v => setSortBy(v as typeof sortBy)}
          buttonText={SORT_OPTIONS.find(o => o.value === sortBy)?.label ?? '最新注册'}
          buttonStyle={{ minHeight: 36 }} />
        {/* wo55-119 注册时间升序/降序切换按钮：只在 最新注册 / 最早注册 间翻转。 */}
        <button type="button" className="mini ghost" onClick={toggleCreatedSort}
          aria-label="切换注册时间升序降序">
          注册时间：{sortBy === 'oldest' ? '最早在前 ↑' : '最新在前 ↓'}
        </button>
        {/* wo55-153 最后活跃升序/降序切换按钮：只在 最近上线 / 最久未活跃 间翻转。 */}
        <button type="button" className="mini ghost" onClick={toggleLastSeenSort}
          aria-label="切换最后活跃升序降序">
          最后活跃：{sortBy === 'least_recent_login' ? '最久未活跃在前 ↑' : '最近在前 ↓'}
        </button>
        {/* wo55-241 禁言剩余时长升序/降序切换按钮：只在 禁言剩余最短在前 /
            禁言剩余最长在前 间翻转；无禁言成员排最后（禁言状态只按当前页查询）。 */}
        <button type="button" className="mini ghost" data-wo="wo55-241" onClick={toggleMuteRemainingSort}
          aria-label="切换禁言剩余时长升序降序">
          禁言剩余：{sortBy === 'mute_remaining_desc' ? '最长在前 ↓' : '最短在前 ↑'}
        </button>
        {/* wo55-300 入班天数排序切换：默认 → 最长在前 → 最短在前；
            只改展示顺序；无入班日期的成员排最后。 */}
        <button type="button" className="mini ghost" data-wo="wo55-300"
          onClick={() => setJoinedSort(current => current === 'none' ? 'longest' : current === 'longest' ? 'shortest' : 'none')}
          aria-label="切换入班天数排序">
          入班天数排序：{joinedSort === 'none' ? '默认' : joinedSort === 'longest' ? '最长在前' : '最短在前'}
        </button>
        <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)' }}>禁言剩余排序时，无禁言成员排最后</span>
        {/* wo55-192 一键清空全部筛选：搜索、状态、角色、平台、禁言状态、备注
            关键词、日期范围与全部开关、排序一起恢复默认。 */}
        <button type="button" className="mini ghost" data-wo="wo55-192" onClick={clearAllFilters}>清空全部筛选</button>
      </div>
      {!(loading && rows.length === 0) && <p className="admin-pro-panel-note">当前 {filtered.length} 个账号 · 第 {page + 1}/{pageCount} 页。所在地区来自成员主动分享，仅超级管理员可查看；不采集 IP 定位。</p>}
      <div className="admin-pro-actions-row">
        <button type="button" className="mini" data-wo="wo55-171" onClick={() => void exportFilteredCsv()}>导出当前筛选 CSV</button>
        <button type="button" className="mini ghost" data-wo="wo55-171" onClick={() => void exportFilteredJson()}>导出当前筛选 JSON</button>
        {/* wo55-189 沉寂成员一键导出 CSV：30 天未上线（含从未上线），与当前
            筛选无关；无沉寂成员时禁用；超过 200 条先确认（复用 wo55-068）。 */}
        <button type="button" className="mini ghost" data-wo="wo55-189" disabled={dormantMembers.length === 0}
          onClick={() => void exportDormantCsv()}>
          导出沉寂成员 CSV（{dormantMembers.length}）
        </button>
        {/* wo55-117 导出已选成员 CSV（常驻按钮）：无选中时禁用并提示，
            有选中时只导出选中行；导出逻辑复用已有的 exportSelectedCsv。 */}
        <button type="button" className="mini ghost" disabled={selected.size === 0} onClick={() => void exportSelectedCsv()}>
          导出已选成员 CSV{selected.size > 0 ? `（${selected.size}）` : ''}
        </button>
        {/* wo55-317 复制已选成员 QQ 号列表：与 wo55-117 导出已选成员 CSV
            并列；QQ 号复用 qqFromEmail 口径（纯数字@qq.com），无 QQ 号的
            成员跳过并在提示里写清跳过人数；QQ 号之间用换行分隔，方便粘贴
            到 QQ 群发；无已选成员时禁用。 */}
        <button type="button" className="mini ghost" data-wo="wo55-317" disabled={selected.size === 0} onClick={() => void copySelectedQqNumbers()}>
          复制已选成员 QQ 号{selected.size > 0 ? `（${selected.size}）` : ''}
        </button>
        {selected.size === 0 && <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)' }}>先勾选成员再导出已选</span>}
        <button type="button" className="mini ghost" onClick={downloadImportTemplate}>下载导入模板</button>
        <button type="button" className="mini ghost" onClick={() => importInputRef.current?.click()}>导入校验预览</button>
        <input ref={importInputRef} type="file" accept=".csv" style={{ display: 'none' }} aria-label="选择要校验的 CSV 导入文件"
          onChange={(e) => { handleImportFile(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className="mini ghost" onClick={() => setSelected(new Set(shown.filter(account => account.role === 'member' && account.id !== me).map(account => account.id)))}>选择本页</button>
        <button type="button" className="mini ghost" onClick={() => setSelected(new Set(filtered.filter(account => account.role === 'member' && account.id !== me).map(account => account.id)))}>选择筛选结果</button>
        <button type="button" className="mini ghost" onClick={() => setSelected(new Set())}>清空选择</button>
      </div>
      {/* wo55-191 按注册月份分组计数：created_at 的 Asia/Shanghai 年月倒序；
          点月份把入班日期范围设为当月（与只看今日注册互斥）；当前月份高亮。 */}
      {monthGroups.length > 0 && <div className="admin-pro-note-block" style={{ marginTop: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 750 }}>按注册月份分组（{monthGroups.length} 个月）</div>
        <p className="admin-pro-panel-note" style={{ margin: '6px 0 0' }}>点月份只看当月入班的成员；会关掉「只看今日注册」，按当月起止日期筛选，点「清除日期」可取消。</p>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {monthGroups.map(([month, count]) => {
            const range = monthRange(month);
            const active = joinedFrom === range.from && joinedTo === range.to;
            return (
              <button key={month} type="button" data-wo="wo55-191"
                className={['admin-pro-chip', active ? 'is-active' : ''].join(' ')}
                aria-pressed={active} onClick={() => applyMonthFilter(month)}>{month}（{count}）</button>
            );
          })}
        </div>
      </div>}
      {filtered.some(account => selected.has(account.id)) && <div className="admin-pro-table-batch" role="status">
        <span>当前筛选已选 {filtered.filter(account => selected.has(account.id)).length} 个</span>
        <button type="button" className="mini" onClick={() => {
          const recipients = filtered.filter(account => selected.has(account.id) && account.role === 'member' && account.joined)
            .map(account => ({ id: account.id, name: account.display_name || account.username }));
          if (recipients.length > 100) {
            setMsg('每次最多向 100 位成员发送消息，请减少选中人数后重试。');
            return;
          }
          setMessageRecipients(recipients);
        }}>发送给已选成员</button>
        <button type="button" className="mini ghost" disabled={batchBusy} onClick={() => void exportSelectedCsv()}>导出已选 CSV</button>
        <button type="button" className="mini ghost" disabled={batchBusy} onClick={() => void exportSelectedJson()}>导出已选 JSON</button>
        <button type="button" className="mini" disabled={batchBusy} onClick={() => void batchSetJoined(true)}>批量恢复</button>
        <button type="button" className="mini danger" disabled={batchBusy} onClick={() => void batchSetJoined(false)}>批量暂停权限</button>
        {/* wo55-097/098 批量禁言/解禁：只对超管显示，入口门控与单人「纪律管理」一致。 */}
        {isSuper && <div style={{ flexBasis: '100%', borderTop: '1px solid rgba(43,33,19,.12)', paddingTop: 10, marginTop: 4 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>批量禁言 / 解禁（仅社区禁言）</div>
          <div className="admin-pro-actions-row" style={{ marginTop: 0 }}>
            <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5 }}>统一时长</span>
            <OptionSheet title="禁言时长" value={batchMuteDuration} options={[...BATCH_MUTE_DURATION_OPTIONS]}
              onChange={setBatchMuteDuration}
              buttonText={BATCH_MUTE_DURATION_OPTIONS.find(o => o.value === batchMuteDuration)?.label ?? '24 小时'}
              buttonStyle={{ minHeight: 36 }} />
          </div>
          <textarea value={batchMuteReason} onChange={e => setBatchMuteReason(e.target.value.slice(0, 500))} rows={2} maxLength={500}
            disabled={batchBusy} placeholder="统一禁言原因（至少 8 个字；解禁时另填解除原因）"
            style={{ width: '100%', boxSizing: 'border-box', marginTop: 6 }} />
          <div className="admin-pro-actions-row">
            <button type="button" className="mini danger" disabled={batchBusy} onClick={() => void batchMute()}>批量禁言</button>
            <button type="button" className="mini" disabled={batchBusy} onClick={() => void batchUnmute()}>批量解禁</button>
            <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)' }}>{batchMuteReason.trim().length}/500 字</span>
          </div>
        </div>}
        {/* wo55-133 批量给已选成员发通知：仅超管；点后跳到通知中心，收件人已填好，填标题与正文就能发。 */}
        {isSuper && <div style={{ flexBasis: '100%', borderTop: '1px solid rgba(43,33,19,.12)', paddingTop: 10, marginTop: 4 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>批量给已选成员发通知</div>
          <div className="admin-pro-actions-row" style={{ marginTop: 0 }}>
            <button type="button" className="mini" onClick={() => notifySelectedMembers()}>给已选成员发通知（{filtered.filter(account => selected.has(account.id) && account.id !== me).length} 位）</button>
          </div>
          <p className="admin-pro-panel-note" style={{ margin: '4px 0 0' }}>点后跳到通知中心，收件人已填好，填标题与正文就能发；只发给已选成员，不含本人。</p>
        </div>}
      </div>}
      {/* wo55-099 批量禁言/解禁结果汇总：成功/失败数 + 失败名单（成员名 + 原因）。 */}
      {batchModResult && <div className="admin-pro-note-block" style={{ marginTop: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 750 }}>
          {batchModResult.kind === 'mute' ? '批量禁言' : '批量解禁'}结果：成功 {batchModResult.success} 个 · 失败 {batchModResult.fails.length} 个
        </div>
        {batchModResult.fails.length > 0 ? (
          <div style={{ maxHeight: 200, overflow: 'auto', marginTop: 6 }}>
            {batchModResult.fails.map((fail, i) => (
              <div key={fail.name + '-' + i} className="admin-pro-detail-row">
                <span>{fail.name}</span>
                <span style={{ color: '#b0404f' }}>{fail.reason}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="admin-pro-panel-note" style={{ margin: '6px 0 0' }}>全部成功，没有失败。</p>
        )}
        <button type="button" className="mini ghost" style={{ marginTop: 9 }} onClick={() => setBatchModResult(null)}>清除结果</button>
      </div>}
      {importResult && <div className="admin-pro-note-block" style={{ marginTop: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 750 }}>导入校验预览：{importResult.fileName}</div>
        {/* wo55-081 导入写入模式开关：站内分段按钮，干跑只校验、正式导入生成邀请码。 */}
        <div className="admin-pro-actions-row" style={{ marginTop: 8 }} role="group" aria-label="导入写入模式">
          <button type="button" className={importMode === 'dry' ? 'mini' : 'mini ghost'} aria-pressed={importMode === 'dry'}
            onClick={() => setImportMode('dry')}>干跑校验</button>
          <button type="button" className={importMode === 'real' ? 'mini' : 'mini ghost'} aria-pressed={importMode === 'real'}
            onClick={() => setImportMode('real')}>正式导入</button>
        </div>
        <p className="admin-pro-panel-note" style={{ margin: '6px 0 0' }}>
          共 {importResult.total} 行 · 有效 {importResult.validRows.length} 行 · 无效 {importResult.errors.length} 行。
          {importMode === 'dry'
            ? '干跑校验模式：只校验预览，不写入任何数据。'
            : '正式导入模式：逐行调用 create_invite_code 生成注册邀请码（显示名称为邀请备注、角色按导入角色）；浏览器端无法直接创建账号，成员凭邀请码自行注册入班。'}
        </p>
        {importMode === 'real' && importResult.validRows.length > 0 && <div style={{ marginTop: 9 }}>
          <button type="button" className="mini" disabled={importBusy} onClick={() => void runFormalImport()}>
            {importBusy ? '正在生成邀请码…' : `开始正式导入（${importResult.validRows.length} 行）`}
          </button>
        </div>}
        {importRun && <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>
            正式导入结果：{importRun.fileName} · 成功 {importRun.success} 个 · 失败 {importRun.failed} 个 · 跳过 {importRun.skipped} 个
          </div>
          {importRun.auditFailed && <p className="admin-pro-panel-note" style={{ margin: '0 0 6px', color: '#b0404f' }}>
            导入审计记录写入失败，请在操作日志中核对本次导入。
          </p>}
          <div style={{ maxHeight: 220, overflow: 'auto' }}>
            {importRun.rows.map(row => (
              <div key={row.line} className="admin-pro-detail-row">
                <span>第 {row.line} 行 · {row.displayName}（@{row.username} · {row.role}）</span>
                {row.status === 'success' && <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <span>邀请码 {row.code}</span>
                  <button type="button" className="mini ghost" onClick={() => void copyInviteCode(row.code ?? '')}>复制</button>
                </span>}
                {row.status === 'skipped' && <span>已存在，跳过</span>}
                {row.status === 'failed' && <span style={{ color: '#b0404f' }}>失败：{row.reason}</span>}
              </div>
            ))}
          </div>
        </div>}
        {importResult.errors.length > 0 && <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>无效行（{importResult.errors.length}）</div>
          <div style={{ maxHeight: 160, overflow: 'auto' }}>
            {importResult.errors.map(error => (
              <div key={error.line} className="admin-pro-detail-row"><span>第 {error.line} 行</span><span>{error.reason}</span></div>
            ))}
          </div>
        </div>}
        {importResult.validRows.length > 0 && <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>有效行预览（前 10 行，共 {importResult.validRows.length} 行）</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,0.5fr) minmax(0,1fr) minmax(0,1fr) minmax(0,0.7fr)', gap: 0, fontSize: 12 }}>
            <div style={{ color: '#7a6a55', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.12)' }}>行号</div>
            <div style={{ color: '#7a6a55', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.12)' }}>显示名称</div>
            <div style={{ color: '#7a6a55', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.12)' }}>用户名</div>
            <div style={{ color: '#7a6a55', fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.12)' }}>角色</div>
            {importResult.validRows.slice(0, 10).map(row => (
              <div key={row.line} style={{ display: 'contents' }}>
                <div style={{ padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.06)' }}>{row.line}</div>
                <div style={{ padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.06)', overflowWrap: 'anywhere' }}>{row.displayName}</div>
                <div style={{ padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.06)', overflowWrap: 'anywhere' }}>{row.username}</div>
                <div style={{ padding: '6px 4px', borderBottom: '1px solid rgba(43,33,19,.06)' }}>{row.role}</div>
              </div>
            ))}
          </div>
        </div>}
        <button type="button" className="mini ghost" style={{ marginTop: 9 }} onClick={() => { setImportResult(null); setImportRun(null); }}>清除校验结果</button>
      </div>}
    </div>

    {/* wo55-135 重复 QQ 提醒：同一 QQ 号对应 2 个及以上成员时列出 QQ 号与
        对应成员名；点成员名填入搜索框、定位到该成员。 */}
    {dupQqGroups.length > 0 && <div className="admin-pro-note-block" style={{ marginTop: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 750 }}>发现重复 QQ 号（{dupQqGroups.length} 个）</div>
      <p className="admin-pro-panel-note" style={{ margin: '6px 0 0' }}>同一 QQ 号对应多个成员账号，请核对是否为同一人重复注册；点成员名可填入搜索框定位。</p>
      <div style={{ maxHeight: 200, overflow: 'auto', marginTop: 6 }}>
        {dupQqGroups.map(group => (
          <div key={group.qq} className="admin-pro-detail-row">
            <span>QQ 号 {group.qq}</span>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {group.members.map(member => (
                <button key={member.id} type="button" className="mini ghost"
                  onClick={() => setQuery(member.username)}>{member.display_name || member.username}</button>
              ))}
            </span>
          </div>
        ))}
      </div>
    </div>}

    {loading && rows.length === 0 && <p className="admin-pro-empty">正在读取账号信息…</p>}
    {!loading && filtered.length === 0 && <p className="admin-pro-empty">没有找到符合条件的账号。</p>}

    {/* wo55-097 本页全选：勾选本页全部可操作成员（普通成员、非本人），
        与上方「选择本页」按钮同口径；卡片列表没有表头，此处即全选入口。 */}
    {shown.some(account => account.role === 'member' && account.id !== me) && <label className="admin-pro-actions-row" style={{ cursor: 'pointer' }}>
      <input type="checkbox" aria-label="全选本页成员"
        checked={shown.filter(account => account.role === 'member' && account.id !== me).every(account => selected.has(account.id))}
        onChange={event => {
          const ids = shown.filter(account => account.role === 'member' && account.id !== me).map(account => account.id);
          setSelected(current => {
            const next = new Set(current);
            if (event.target.checked) ids.forEach(id => next.add(id)); else ids.forEach(id => next.delete(id));
            return next;
          });
        }} />
      <span style={{ fontSize: 12.5 }}>全选本页（{shown.filter(account => account.role === 'member' && account.id !== me).length} 位可操作成员）</span>
    </label>}

    {shown.map((r) => <article key={r.id} className="admin-pro-panel" style={{ opacity: r.joined ? 1 : .72 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
        <input type="checkbox" aria-label={'选择 ' + (r.display_name || r.username)} checked={selected.has(r.id)} onChange={event => setSelected(current => { const next = new Set(current); event.target.checked ? next.add(r.id) : next.delete(r.id); return next; })} disabled={r.id === me || r.role !== 'member'} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 750, overflowWrap: 'anywhere' }}>{r.display_name || r.username}
            <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12, marginLeft: 6 }}>{r.role === 'super_admin' ? '超级管理员' : r.role === 'admin' ? '内容管理员' : '成员'}</span>
          </div>
          <div className="admin-pro-cell-sub">@{r.username} · {r.real_name || '未填写真实姓名'}</div>
          <div className="admin-pro-cell-sub">{r.email || '未取得邮箱记录'}</div>
          {/* wo55-134 成员备注：按成员 id 存本机 localStorage，不写库；
              行下显示备注文字，点「写备注 / 改备注」站内编辑。 */}
          {memberNotes[r.id] && editingNoteId !== r.id && <div className="admin-pro-cell-sub">备注：{memberNotes[r.id]}</div>}
          {editingNoteId === r.id && <div style={{ marginTop: 6 }}>
            <textarea value={noteDraft} onChange={e => setNoteDraft(e.target.value.slice(0, 200))} rows={2} maxLength={200}
              placeholder="写备注（仅保存在本机浏览器，不写数据库；留空保存即清除备注）"
              style={{ width: '100%', boxSizing: 'border-box' }} aria-label={'给 ' + (r.display_name || r.username) + ' 写备注'} />
            <div className="admin-pro-actions-row" style={{ marginTop: 6 }}>
              <button type="button" className="mini" onClick={() => saveMemberNote(r.id)}>保存备注</button>
              <button type="button" className="mini ghost" onClick={() => setEditingNoteId(null)}>取消</button>
              <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)' }}>{noteDraft.trim().length}/200 字</span>
            </div>
          </div>}
        </div>
        {r.client && <span className="admin-pro-status-pill is-waiting">
          {r.client.startsWith('app:') ? '软件版 ' + r.client.slice(4) : r.client.startsWith('admin:') ? '管理版 ' + r.client.slice(6) : '网页版'}
        </span>}
        {/* wo55-120 禁言中徽标：只读 mutedById（复用已有 admin_member_moderation
            查询结果），禁言中的成员行才显示；无禁言时不占位。
            wo55-241 徽标后附剩余时长（长期禁言显示「长期」，到期时间未查到
            时不附剩余）。 */}
        {mutedById[r.id] && <span className="admin-pro-status-pill is-waiting">{mutedById[r.id]}{muteRemainingLabel(muteExpiresById[r.id]) ? ` · ${muteRemainingLabel(muteExpiresById[r.id])}` : ''}</span>}
        <span className={['admin-pro-status-pill', r.joined ? 'is-healthy' : 'is-error'].join(' ')}>
          {r.joined ? '正常' : '已禁用'}
        </span>
      </div>

      <div className="admin-pro-detail-list" style={{ marginTop: 10 }}>
        <div className="admin-pro-detail-row"><span>注册时间</span><span>{stamp(r.created_at)}</span></div>
        {/* wo55-246 注册距今：与注册时间列并存，30 天内按天、30 天及以上按月。 */}
        <div className="admin-pro-detail-row"><span>注册距今</span><span data-wo="wo55-246">{joinedAgoLabel(r.created_at)}</span></div>
        {/* wo55-172 入班天数：按 created_at 起算到今天的天数，纯前端展示。 */}
        <div className="admin-pro-detail-row"><span>入班天数</span><span data-wo="wo55-172">{joinedDaysLabel(r.created_at)}</span></div>
        {/* wo55-284 禁言剩余时长列：禁言中显示剩余时长（长期 / 即将到期 /
            剩 X 天 X 小时，复用 wo55-241 的 muteRemainingLabel 口径；到期时间
            还没查到填「未统计」）；未禁言留空。 */}
        <div className="admin-pro-detail-row"><span>禁言剩余时长</span><span data-wo="wo55-284">{mutedById[r.id] ? (muteRemainingLabel(muteExpiresById[r.id]) || '未统计') : ''}</span></div>
        <div className="admin-pro-detail-row"><span>最近上线</span><span>{stamp(lastSeenAt(r))}</span></div>
        <div className="admin-pro-detail-row"><span>最近使用平台</span><span>{r.client_platform === 'mobile' ? '移动端软件' : r.client_platform === 'web' ? '网页版' : '待识别'}</span></div>
        <div className="admin-pro-detail-row"><span>所在地区</span><span>{r.location || '未分享'}</span></div>
      </div>

      <button type="button" className="mini ghost" style={{ marginTop: 9 }} onClick={() => toggleDetails(r.id)} aria-expanded={expanded.has(r.id)}>
        {expanded.has(r.id) ? '收起详细信息' : '查看详细信息'}
      </button>
      {expanded.has(r.id) && <div className="admin-pro-note-block">
        <div className="admin-pro-detail-list">
          <div className="admin-pro-detail-row"><span>账号 ID</span><span>{r.id}</span></div>
          <div className="admin-pro-detail-row"><span>邮箱</span><span>{r.email || '暂无记录'}</span></div>
          <div className="admin-pro-detail-row"><span>真实姓名</span><span>{r.real_name || '未填写'}</span></div>
          <div className="admin-pro-detail-row"><span>所在地区</span><span>{r.location || '未分享'}</span></div>
          <div className="admin-pro-detail-row"><span>客户端类型</span><span>{r.client_platform === 'mobile' ? '移动端软件' : r.client_platform === 'web' ? '网页版' : '待识别'}</span></div>
          <div className="admin-pro-detail-row"><span>软件版本</span><span>{r.app_version_name || '未上报'} · {r.app_version_code ?? '—'}</span></div>
          <div className="admin-pro-detail-row"><span>设备信息</span><span>{r.device || '暂无记录'}</span></div>
          <div className="admin-pro-detail-row"><span>客户端</span><span>{r.client ? (r.client.startsWith('app:') ? '软件版 ' + r.client.slice(4) : r.client.startsWith('admin:') ? '管理版 ' + r.client.slice(6) : '网页版') : '暂无记录'}</span></div>
          <div className="admin-pro-detail-row"><span>位置/设备资料更新时间</span><span>{stamp(r.presence_updated_at)}</span></div>
          <div className="admin-pro-detail-row"><span>账号注册时间</span><span>{stamp(r.created_at)}</span></div>
          <div className="admin-pro-detail-row"><span>最近上线时间</span><span>{stamp(lastSeenAt(r))}</span></div>
          <div className="admin-pro-detail-row"><span>最近登录时间</span><span>{stamp(r.last_sign_in_at)}</span></div>
        </div>
      </div>}

      <div className="admin-pro-actions-row" style={{ marginTop: 10 }}>
        {isSuper && r.role === 'member' && r.joined && <button type="button" className="mini"
          onClick={() => setMessageRecipients([{ id: r.id, name: r.display_name || r.username }])}>发送消息</button>}
        {isSuper && r.role === 'member' && r.joined && <button type="button" className="mini"
          onClick={() => setPopupTarget({ id: r.id, name: r.display_name || r.username })}>单独弹窗</button>}
        {isSuper && r.role === 'member' && <button type="button" className="mini"
          onClick={() => setModerationId(current => current === r.id ? null : r.id)}>纪律管理</button>}
        <button type="button" className="mini ghost" onClick={() => setDetailId(r.id)}>成员档案 / 活动记录</button>
        <button type="button" className="mini ghost" onClick={() => void copyAccountId(r)}>复制账号 ID</button>
        {/* wo55-301 复制成员信息：用户名 / QQ 号 / 入班日期，缺失留空、不编造。 */}
        <button type="button" className="mini ghost" data-wo="wo55-301" onClick={() => void copyMemberInfo(r)}>复制成员信息</button>
        {/* wo55-134 写备注 / 改备注：打开行内站内输入框，备注只存本机。 */}
        <button type="button" className="mini ghost" onClick={() => {
          if (editingNoteId === r.id) setEditingNoteId(null);
          else { setEditingNoteId(r.id); setNoteDraft(memberNotes[r.id] ?? ''); }
        }}>{memberNotes[r.id] ? '改备注' : '写备注'}</button>
        <button type="button" className={r.joined ? 'mini danger' : 'mini'}
          disabled={!isSuper || r.id === me || busy === r.id}
          onClick={() => void toggleAccount(r)}>
          {busy === r.id ? '处理中…' : r.joined ? '暂停班级权限' : '恢复班级权限'}
        </button>
        {isSuper && r.role === 'member' && <button type="button" className="mini danger"
          disabled={r.id === me || busy === r.id}
          onClick={() => void deletePosts(r)}>
          {busy === r.id ? '处理中…' : '删除全部帖子'}
        </button>}
        {isSuper && r.role === 'member' && <button type="button" className="mini danger"
          disabled={r.id === me || busy === r.id}
          onClick={() => void deleteAccount(r)}>
          {busy === r.id ? '处理中…' : '直接永久删除'}
        </button>}
        {!isSuper && <span className="admin-pro-panel-note" style={{ margin: 0 }}>账号管理操作仅超级管理员可用</span>}
      </div>
    </article>)}
    {detailId && <AdminMemberModal memberId={detailId} onClose={() => setDetailId(null)} onChanged={load} isSuper={isSuper} />}
    {moderationTarget && <AdminMemberModeration
      memberId={moderationTarget.id}
      memberName={moderationTarget.display_name || moderationTarget.username}
      onClose={() => {
        // wo55-120 单人纪律管理关掉后重查该成员禁言状态，徽标跟得上本次改动。
        const id = moderationTarget.id;
        setModerationId(null);
        mutedCheckedRef.current.delete(id);
        setMutedById(current => {
          const next = { ...current };
          delete next[id];
          return next;
        });
        // wo55-241 到期时间与徽标同步清除，等重查结果回来再填。
        setMuteExpiresById(current => {
          const next = { ...current };
          delete next[id];
          return next;
        });
        setMuteTick(tick => tick + 1);
      }}
      setMsg={setMsg}
    />}
    {messageRecipients && <AdminMemberMessageComposer
      recipients={messageRecipients}
      onClose={() => setMessageRecipients(null)}
      setMsg={setMsg}
    />}
    {popupTarget && <AdminMemberPopupComposer
      recipient={popupTarget}
      createdBy={me}
      onClose={() => setPopupTarget(null)}
      setMsg={setMsg}
    />}
    {pageCount > 1 && <div className="admin-pro-panel">
      <div className="admin-pro-table-pager">
        <button type="button" className="mini ghost" disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))}>上一页</button>
        <span>{page + 1} / {pageCount}</span>
        <button type="button" className="mini ghost" disabled={page >= pageCount - 1} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}>下一页</button>
      </div>
    </div>}
    <div className="admin-pro-callout">
      <div className="admin-pro-callout-title">管理边界说明</div>
      <div className="admin-pro-cell-text" style={{ marginTop: 6 }}>本版的“暂停班级权限”沿用现有 set_joined 权限函数，只限制班级成员权限，不会阻止 Supabase 登录，也不等同于远程撤销会话。</div>
      <div className="admin-pro-cell-text" style={{ marginTop: 4 }}>“删除全部帖子”只删该成员的动态、表白墙与歌声墙帖子，账号本身保留；删除前会先显示数量并二次确认，操作写入审计日志。管理员账号与自己的帖子不能用这个按钮删除。</div>
      <div className="admin-pro-cell-text" style={{ marginTop: 4 }}>社区禁言、私聊禁言和全站互动限制由数据库 RLS 与受保护的管理函数执行；浏览、登录和举报能力保持独立。</div>
    </div>
  </section>;
}
