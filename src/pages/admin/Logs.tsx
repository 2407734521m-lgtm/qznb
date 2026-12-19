import { adminErrorMessage } from '../../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../auth';
import { mut, bucket14 } from './shared';
import OptionSheet from '../../components/OptionSheet';
import AdminProTable from '../../components/admin-pro/AdminProTable';
import AdminStatCard from '../../components/admin-pro/AdminStatCard';

// 日志查看器（借 Weber-Development/logarithm 的审计模型思路：actor / action /
// targets / 字段级 before-after、敏感字段打码、只追加；辅 Jerry-CodeHub/
// umi-react-admin 的筛选 + 详情抽屉结构）。本站仍读现有 admin_audit_logs，
// 只超管可读、前端不提供改删入口；打码与分组分页只在前端呈现层做。
// Pro 重做：列表改共享 AdminProTable（react-admin List 版式：搜索 +
// 操作筛选药丸 + 分页 + 行内查看；NocoBase 审计记录版式：待办式状态分区
// 不适用日志，取其“每条变更留痕、详情抽屉对照 before/after”的呈现思路），
// 顶部四卡汇总已加载量；查询、打码与只读口径不变。

type Log = { id: number; actor: string | null; action: string; target: string | null; detail: unknown; created_at: string };

// 已知操作代码的中文名（前端 alog 与后端函数写下的主要类型）；未收录的显示原代码。
const ACTION_LABELS: Record<string, string> = {
  setting_change: '修改全站设置',
  report_handle: '处理举报',
  post_delete: '删除动态',
  notice_post: '发布公告',
  notice_popup_set: '设置公告弹窗', notice_audience_set: '设置公告受众',
  notice_hide: '隐藏公告',
  maintenance_schedule_saved: '设置定时维护',
  maintenance_schedule_cleared: '清除定时维护',
  maintenance_code_created: '生成临时通行码',
  maintenance_codes_revoked: '撤销临时通行码',
  invite_toggle: '启停邀请码',
  invite_delete: '删除邀请码',
  invite_batch: '批量生成邀请码',
  invite_add: '新增邀请码',
  health_check: '健康检查',
  game_revoke: '撤销段位认证',
  feedback_reply: '回复反馈',
  feedback_mark: '标记反馈',
  feedback_delete: '删除反馈',
  event_delete: '删除活动',
  event_add: '新增活动',
  backup: '导出备份',
  post_hide: '隐藏动态',
  post_restore: '恢复动态',
  comment_hide: '隐藏评论',
  comment_restore: '恢复评论',
  notice_restore: '恢复公告',
  notice_purge: '彻底删除公告',
  comment_purge: '彻底删除评论',
  set_role: '修改成员角色',
  set_joined: '设置入班状态',
  admin_update_profile: '管理员修改资料',
  member_ban: '封禁成员',
  member_unban: '解封成员',
};

// detail 里常见字段的中文名；未收录的显示原字段名。
const KEY_LABELS: Record<string, string> = {
  id: '编号', code: '邀请码', len: '内容长度', popup_times: '弹窗次数', times: '次数',
  title: '标题', done: '已处理', pid: '成员编号', n: '数量', active: '启用',
  valid_minutes: '有效分钟', max_uses: '可用次数', result: '处理结果', note: '备注',
  key: '设置项', value: '新值', start_at: '开始时间', end_at: '结束时间', scope: '范围',
  approve: '是否通过', role: '角色', name: '名称', email: '邮箱', status: '状态',
  reason: '原因', count: '数量', minutes: '分钟', ip: 'IP', device: '设备',
  before: '修改前', after: '修改后',
};

const actionLabel = (a: string) => ACTION_LABELS[a] || a;
const keyLabel = (k: string) => KEY_LABELS[k] || k;

// wo55-071：时间线「种类」快速筛选的归类（按 action 里的片段归类；删除类优先，
// 其次角色权限类、内容处理类、设置类；未命中任一类只在「全部」里出现）。
type TimelineCategory = 'all' | 'delete' | 'role' | 'content' | 'setting';
const TIMELINE_CATEGORIES: { value: TimelineCategory; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'delete', label: '删除类' },
  { value: 'role', label: '角色权限类' },
  { value: 'content', label: '内容处理类' },
  { value: 'setting', label: '设置类' },
];
const TIMELINE_CATEGORY_TOKENS: Record<Exclude<TimelineCategory, 'all'>, string[]> = {
  delete: ['delete', 'purge', 'hide'],
  role: ['role', 'ban', 'set_joined', 'set_role'],
  content: ['report', 'feedback', 'post', 'comment', 'notice'],
  setting: ['setting', 'maintenance', 'invite', 'health', 'backup'],
};
function timelineCategoryOf(action: string): Exclude<TimelineCategory, 'all'> | null {
  const a = action.toLowerCase();
  for (const cat of ['delete', 'role', 'content', 'setting'] as const) {
    if (TIMELINE_CATEGORY_TOKENS[cat].some(t => a.includes(t))) return cat;
  }
  return null;
}

// wo55-072：时间线里高亮的关键操作（三类；颜色沿用站内现有危险红 #B42336
// 与琥珀 var(--admin-amber)，不引入新配色体系）。
type KeyOpKind = 'delete' | 'role' | 'security';
function keyOpKindOf(action: string): KeyOpKind | null {
  const a = action.toLowerCase();
  if (a.includes('delete') || a.includes('purge')) return 'delete';
  if (a.includes('set_role') || a.includes('ban') || a.includes('set_joined')) return 'role';
  if (a.includes('password') || a.includes('security') || a.includes('maintenance') || a.includes('feature_flag')) return 'security';
  return null;
}

// wo55-070：时间线按日分组的中文日期（今天 / 昨天 / M月D日，跨年带年份）。
function timelineDayLabel(dateKey: string): string {
  const todayKey = new Date().toISOString().slice(0, 10);
  const yesterdayKey = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  if (dateKey === todayKey) return '今天';
  if (dateKey === yesterdayKey) return '昨天';
  const [y, m, d] = dateKey.split('-').map(Number);
  return y === new Date().getUTCFullYear() ? `${m}月${d}日` : `${y}年${m}月${d}日`;
}

// 敏感字段：日志详情里一旦出现就打码，不在页面上显示原文。
const SENSITIVE_KEY_RE = /passw|secret|token|totp|pin|api[-_ ]?key|private/i;
const MASKED = '••••••（已打码）';

// 把 detail 递归摊平成「字段 → 值」的行：嵌套对象用 · 连接路径，数组合并成一行，
// 管理员在手机上不用再读整块 JSON。before / after 字段天然形成字段级 diff。
function flatten(value: unknown, prefix: string, out: [string, string][], depth: number) {
  if (value === null || value === undefined) { out.push([prefix || '内容', '—']); return; }
  if (Array.isArray(value)) {
    if (value.length === 0) { out.push([prefix || '内容', '（空）']); return; }
    if (value.every(v => v === null || typeof v !== 'object')) {
      out.push([prefix || '内容', value.map(v => String(v ?? '—')).join('、')]);
      return;
    }
    if (depth < 2) { value.forEach((v, i) => flatten(v, prefix ? `${prefix} ${i + 1}` : `第 ${i + 1} 项`, out, depth + 1)); return; }
    out.push([prefix || '内容', `共 ${value.length} 项`]);
    return;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) { out.push([prefix || '内容', '（无）']); return; }
    entries.forEach(([k, v]) => {
      if (SENSITIVE_KEY_RE.test(k)) { out.push([prefix ? `${prefix} · ${keyLabel(k)}` : keyLabel(k), MASKED]); return; }
      flatten(v, prefix ? `${prefix} · ${keyLabel(k)}` : keyLabel(k), out, depth);
    });
    return;
  }
  out.push([prefix || '内容', String(value)]);
}

function detailRows(detail: unknown): [string, string][] {
  let value: unknown = detail ?? {};
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return [['内容', String(detail)]]; } }
  const out: [string, string][] = [];
  flatten(value, '', out, 0);
  return out.slice(0, 30);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_PAGE_SIZE = 100;
// wo55-003/wo55-004：导出文件名里的当天日期（本地 YYYY-MM-DD）。
const todayStamp = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// wo55-008/wo55-010：剪贴板写失败时（部分 WebView 不放行）用隐藏 textarea 兜底。
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}
// wo55-003/wo55-004：Blob 下载（文件名含当天日期）。
function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Logs() {
  const { session } = useAuth();
  // wo55-002：当前登录管理员的 id（Supabase Auth 用户 id，与 actor 同口径）。
  const myId = session?.user?.id ?? null;
  const [logs, setLogs] = useState<Log[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [actorFilter, setActorFilter] = useState('all');
  // wo55-001：时间筛选新增 '30d'（近 30 天）。
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [loadError, setLoadError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState<Log | null>(null);
  // wo55-006：排序（最新在前 / 最早在前），切换后重新取数。
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  // wo55-007：每页加载量，切换后重新取数。
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  // wo55-012：操作种类 chip 选中的操作代码（null = 不筛选），再点一次取消。
  const [actionChip, setActionChip] = useState<string | null>(null);
  // wo55-069：表格 / 时间线视图切换（默认表格；只改变呈现，不重新查库、不改筛选口径）。
  const [viewMode, setViewMode] = useState<'table' | 'timeline'>('table');
  // wo55-071：时间线顶部的「种类」快速筛选（all = 不筛选）。
  const [timelineCategory, setTimelineCategory] = useState<TimelineCategory>('all');
  // wo55-009：详情摘要已展开全部字段的行 id 集合。
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());
  // wo55-010：刚复制过编号的行 id（按钮文案短暂变“已复制”）。
  const [copiedId, setCopiedId] = useState<number | null>(null);
  // wo55-008：详情抽屉里刚复制过详情 JSON 的标志。
  const [detailCopied, setDetailCopied] = useState(false);
  // wo55-005：表格的搜索框与操作筛选药丸是 AdminProTable 内部 state，
  // 清除全部筛选时用 key 重挂表格来清掉它们。
  const [tableKey, setTableKey] = useState(0);

  const resolveNames = useCallback(async (rows: Log[]) => {
    const ids = [...new Set(rows.flatMap(l => [l.actor, l.target]).filter((x): x is string => !!x && UUID_RE.test(x)))];
    if (!ids.length) return;
    const { data: profs } = await supabase.from('profiles').select('id, username, display_name').in('id', ids);
    const map: Record<string, string> = {};
    (profs || []).forEach(p => { map[p.id] = p.display_name || p.username || p.id; });
    setNames(prev => ({ ...prev, ...map }));
  }, []);

  // wo55-006/wo55-007：order 与 range 都跟随排序 / 每页加载量 state；
  // 排序或每页量一变，fetchPage 身份变化，下方 effect 重新从头取数。
  const fetchPage = useCallback(async (from: number) => {
    const { data, error } = await supabase.from('admin_audit_logs').select('id, actor, action, target, detail, created_at')
      .order('created_at', { ascending: sortOrder === 'asc' }).range(from, from + pageSize - 1);
    if (error) throw new Error(adminErrorMessage(error));
    return (data ?? []) as Log[];
  }, [pageSize, sortOrder]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rows = await fetchPage(0);
        if (!alive) return;
        setLoadError('');
        setLogs(rows);
        setHasMore(rows.length === pageSize);
        await resolveNames(rows);
      } catch {
        // 查询失败不要显示「暂无记录」空态，那会误导管理员以为没有日志（审计 FIX-4-6）。
        if (alive) setLoadError('日志读取失败：网络错误，请稍后重试。');
      }
    })();
    return () => { alive = false; };
  }, [fetchPage, resolveNames]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const rows = await fetchPage(logs.length);
      setLogs(prev => [...prev, ...rows]);
      setHasMore(rows.length === pageSize);
      await resolveNames(rows);
    } catch {
      setLoadError('加载更多日志失败，请稍后重试。');
    } finally {
      setLoadingMore(false);
    }
  }

  const actionCounts = useMemo(() => {
    const map = new Map<string, number>();
    logs.forEach(l => map.set(l.action, (map.get(l.action) || 0) + 1));
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [logs]);

  const actorOptions = useMemo(() => {
    const ids = [...new Set(logs.map(l => l.actor).filter((x): x is string => !!x))];
    return [
      { value: 'all', label: '全部操作人' },
      ...ids.map(id => ({ value: id, label: names[id] || id.slice(0, 8) })),
    ];
  }, [logs, names]);

  // 操作人 / 时间筛选先作用于已加载记录，再交给表格做搜索 + 操作筛选。
  // wo55-001：近 30 天按当天 0 点往前推 29 天；wo55-012：chip 选中的操作种类再筛一层。
  const baseRows = useMemo(() => logs.filter(l => {
    if (actorFilter !== 'all' && l.actor !== actorFilter) return false;
    if (actionChip && l.action !== actionChip) return false;
    if (timeFilter !== 'all') {
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      const since = timeFilter === 'today' ? dayStart.getTime()
        : timeFilter === '7d' ? dayStart.getTime() - 6 * 864e5
        : dayStart.getTime() - 29 * 864e5;
      if (new Date(l.created_at).getTime() < since) return false;
    }
    return true;
  }), [logs, actorFilter, timeFilter, actionChip]);

  // wo55-070/wo55-071：时间线复用 baseRows（操作人 / 时间 / 操作种类 chip /
  // 只看我的操作筛选口径不变），再按「种类」快速筛选一层；组内与组间一律按
  // created_at 倒序（与表格的排序切换无关，时间线固定倒序）。
  const timelineRows = useMemo(() => {
    const rows = timelineCategory === 'all'
      ? [...baseRows]
      : baseRows.filter(l => timelineCategoryOf(l.action) === timelineCategory);
    rows.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    return rows;
  }, [baseRows, timelineCategory]);

  // wo55-070：时间线按 created_at 的日期分组（倒序，组头带当日条数）。
  const timelineGroups = useMemo(() => {
    const groups: { key: string; label: string; rows: Log[] }[] = [];
    timelineRows.forEach(l => {
      const key = (l.created_at || '').slice(0, 10) || '未知日期';
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.rows.push(l);
      else groups.push({ key, label: key === '未知日期' ? '未知日期' : timelineDayLabel(key), rows: [l] });
    });
    return groups;
  }, [timelineRows]);

  const personName = (id: string | null) => (id ? names[id] || id : '');

  const todayCount = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    return logs.filter(l => (l.created_at || '').slice(0, 10) === todayKey).length;
  }, [logs]);
  const last7Count = useMemo(() => {
    const since = Date.now() - 6 * 864e5;
    return logs.filter(l => new Date(l.created_at).getTime() >= since).length;
  }, [logs]);

  // wo55-003：导出当前筛选结果（baseRows，即时间/操作人/操作种类筛选后的已加载记录）为 CSV。
  // 列：时间、操作、操作人、对象、详情摘要；文件名含当天日期。
  function exportCsv() {
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['时间', '操作', '操作人', '对象', '详情摘要'].map(csvCell).join(','),
      ...baseRows.map(l => [
        (l.created_at || '').slice(0, 16).replace('T', ' '),
        actionLabel(l.action),
        l.actor ? personName(l.actor) : '',
        l.target ? personName(l.target) : '',
        detailRows(l.detail).map(([k, v]) => `${k}：${v}`).join('；'),
      ].map(csvCell).join(',')),
    ];
    downloadBlob(`\uFEFF${lines.join('\r\n')}`, `操作日志-${todayStamp()}.csv`, 'text/csv');
  }

  // wo55-004：导出当前筛选结果为 JSON（同口径，含原始 detail）。
  function exportJson() {
    const payload = baseRows.map(l => ({
      id: l.id,
      created_at: l.created_at,
      action: l.action,
      action_label: actionLabel(l.action),
      actor: l.actor,
      actor_name: l.actor ? personName(l.actor) : null,
      target: l.target,
      target_name: l.target ? personName(l.target) : null,
      detail: l.detail,
    }));
    downloadBlob(JSON.stringify(payload, null, 2), `操作日志-${todayStamp()}.json`, 'application/json');
  }

  // wo55-005：一键清除全部筛选（时间、操作人、操作种类 chip、排序、每页量、时间线种类回到初始值；
  // 表格内部的搜索框与操作筛选药丸通过 tableKey 重挂清掉）。
  function clearAllFilters() {
    setTimeFilter('all');
    setActorFilter('all');
    setActionChip(null);
    setTimelineCategory('all');
    setSortOrder('desc');
    setPageSize(DEFAULT_PAGE_SIZE);
    setTableKey(k => k + 1);
  }

  // wo55-010：复制该条日志 id，按钮文案短暂变“已复制”。
  async function copyLogId(id: number) {
    if (await copyText(String(id))) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(current => (current === id ? null : current)), 1500);
    }
  }

  // wo55-009：详情摘要展开 / 收起全部字段。
  function toggleExpandRow(id: number) {
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // wo55-008：换一条日志打开抽屉时，把“已复制”提示复位。
  useEffect(() => { setDetailCopied(false); }, [selected]);

  return (
    <div className="admin-logs-page">
      <div className="admin-pro-stat-grid">
        <AdminStatCard label="已加载日志" value={logs.length} unit="条" hint={`每次加载 ${pageSize} 条，向后翻页继续取`} />
        <AdminStatCard label="今日" value={todayCount} unit="条" hint="今日已记录的操作" spark={bucket14(logs)} />
        <AdminStatCard label="近 7 天" value={last7Count} unit="条" hint="近 7 天已加载记录中的操作" />
        <AdminStatCard label="操作种类" value={actionCounts.length} unit="种" hint="已加载记录里出现过的操作代码" />
      </div>

      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">操作日志</h3>
            <p className="admin-pro-panel-sub">日志仅管理员可见，只追加、不可删除或修改；密码、密钥类字段已打码显示。</p>
          </div>
          {/* wo55-011：筛选结果计数（时间/操作人/操作种类筛选后 vs 已加载总量；
              表格内的搜索框与操作药丸会再筛一层，表格自带“共 N 条”）。 */}
          <span className="admin-pro-panel-count">筛选后 {baseRows.length} 条 / 已加载 {logs.length} 条</span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {/* wo55-001：时间筛选加「近 30 天」。 */}
            {([['all', '全部时间'], ['today', '今天'], ['7d', '近 7 天'], ['30d', '近 30 天']] as const).map(([value, label]) => (
              <button key={value} className={'mini' + (timeFilter === value ? '' : ' ghost')} aria-pressed={timeFilter === value} onClick={() => setTimeFilter(value)}>{label}</button>
            ))}
          </div>
          <OptionSheet title="按操作人筛选" value={actorFilter} options={actorOptions} onChange={setActorFilter}
            buttonText={actorFilter === 'all' ? '全部操作人' : (names[actorFilter] || actorFilter.slice(0, 8))}
            buttonStyle={{ minWidth: 140, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
          {/* wo55-002：只看我的操作（取不到当前登录用户 id 时置灰并提示，不硬编 id；再点一次取消）。 */}
          <button
            className={'mini' + (actorFilter !== 'all' && myId !== null && actorFilter === myId ? '' : ' ghost')}
            aria-pressed={myId !== null && actorFilter === myId}
            disabled={!myId}
            title={myId ? '只看当前登录管理员的操作' : '未取到当前登录用户，无法按本人筛选'}
            onClick={() => setActorFilter(actorFilter === myId ? 'all' : (myId ?? 'all'))}
          >只看我的操作</button>
          {/* wo55-006：排序切换（最新在前 / 最早在前）。 */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {([['desc', '最新在前'], ['asc', '最早在前']] as const).map(([value, label]) => (
              <button key={value} className={'mini' + (sortOrder === value ? '' : ' ghost')} aria-pressed={sortOrder === value} onClick={() => setSortOrder(value)}>{label}</button>
            ))}
          </div>
          {/* wo55-007：每页加载量（站内 OptionSheet，切换后重新加载）。 */}
          <OptionSheet title="每页加载量" value={String(pageSize)}
            options={[50, 100, 200].map(n => ({ value: String(n), label: `每页 ${n} 条` }))}
            onChange={value => setPageSize(Number(value) || DEFAULT_PAGE_SIZE)}
            buttonText={`每页 ${pageSize} 条`}
            buttonStyle={{ minWidth: 120, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
          {/* wo55-003/wo55-004：导出当前筛选结果。 */}
          <button className="mini ghost" onClick={exportCsv}>导出 CSV</button>
          <button className="mini ghost" onClick={exportJson}>导出 JSON</button>
          {/* wo55-005：一键清除全部筛选。 */}
          <button className="mini ghost" onClick={clearAllFilters}>清除全部筛选</button>
        </div>

        {/* wo55-012：操作种类统计 chips（操作名 + 数量），点某个种类即按该操作筛选，再点一次取消。 */}
        {actionCounts.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
            <span style={{ fontSize: 13, color: '#555d68' }}>操作种类：</span>
            {actionCounts.map(([action, count]) => (
              <button
                key={action}
                className={'mini' + (actionChip === action ? '' : ' ghost')}
                aria-pressed={actionChip === action}
                onClick={() => setActionChip(actionChip === action ? null : action)}
              >{actionLabel(action)} {count}</button>
            ))}
          </div>
        )}

        {loadError && <p style={mut}>{loadError}</p>}

        {/* wo55-069：表格 / 时间线切换（两个站内按钮，默认表格；只改变呈现，
            不重新查库、不改筛选口径；表格切走时用 display:none 藏起，保留其内部搜索/筛选状态）。 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          {([['table', '表格'], ['timeline', '时间线']] as const).map(([value, label]) => (
            <button key={value} className={'mini' + (viewMode === value ? '' : ' ghost')} aria-pressed={viewMode === value} onClick={() => setViewMode(value)}>{label}</button>
          ))}
          {viewMode === 'timeline' && <span style={{ fontSize: 13, color: '#555d68' }}>时间线共 {timelineRows.length} 条</span>}
        </div>

        {/* wo55-070/wo55-071/wo55-072：时间线视图（复用已加载的 baseRows，不新增查询；
            点一条打开同一详情抽屉）。 */}
        {viewMode === 'timeline' && (
          <div>
            {/* wo55-071：时间线顶部「种类」快速筛选（复用现有筛选状态之外再筛一层）。 */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 13, color: '#555d68' }}>种类：</span>
              {TIMELINE_CATEGORIES.map(({ value, label }) => (
                <button key={value} className={'mini' + (timelineCategory === value ? '' : ' ghost')} aria-pressed={timelineCategory === value} onClick={() => setTimelineCategory(value)}>{label}</button>
              ))}
            </div>
            {timelineGroups.length === 0 ? (
              <p style={{ fontSize: 13.5, color: '#555d68' }}>{logs.length === 0 ? '暂无记录' : '这个筛选下没有日志。'}</p>
            ) : timelineGroups.map(group => (
              <div key={group.key} style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', borderBottom: '1px solid rgba(34,49,74,.18)', paddingBottom: 6, marginBottom: 4 }}>
                  <strong style={{ fontSize: 15, color: '#22314a' }}>{group.label}</strong>
                  <span style={{ fontSize: 12.5, color: '#555d68' }}>共 {group.rows.length} 条</span>
                </div>
                {group.rows.map(l => {
                  const kind = keyOpKindOf(l.action);
                  const barColor = kind === 'delete' || kind === 'security' ? '#B42336' : kind === 'role' ? 'var(--admin-amber)' : 'transparent';
                  const summary = detailRows(l.detail)[0];
                  return (
                    <div
                      key={l.id}
                      onClick={() => setSelected(l)}
                      style={{
                        display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer',
                        padding: '9px 10px 9px 12px', borderLeft: `4px solid ${barColor}`,
                        borderBottom: '1px solid rgba(34,49,74,.08)',
                        background: kind === 'delete' || kind === 'security' ? 'rgba(180,35,54,.06)'
                          : kind === 'role' ? 'rgba(217,120,49,.08)' : 'transparent',
                      }}
                    >
                      <span style={{ whiteSpace: 'nowrap', fontSize: 13, color: '#555d68', paddingTop: 1 }}>{(l.created_at || '').slice(11, 16) || '--:--'}</span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <strong style={{ fontSize: 13.5, color: '#22314a' }}>{actionLabel(l.action)}</strong>
                          {kind && (
                            <span style={{
                              fontSize: 11.5, lineHeight: 1.6, padding: '0 6px', borderRadius: 999,
                              color: kind === 'role' ? '#B25E1F' : '#B42336',
                              background: kind === 'role' ? 'rgba(217,120,49,.14)' : 'rgba(180,35,54,.10)',
                              border: kind === 'role' ? '1px solid rgba(217,120,49,.45)' : '1px solid rgba(180,35,54,.40)',
                            }}>关键操作</span>
                          )}
                        </span>
                        <span style={{ display: 'block', fontSize: 12.5, color: '#555d68', marginTop: 2 }}>
                          {l.actor ? personName(l.actor) : '—'}{l.target ? ` · 对象：${personName(l.target)}` : ''}
                        </span>
                        {summary && (
                          <span style={{ display: 'block', fontSize: 12.5, color: '#555d68', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {summary[0]}：{summary[1]}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        <div style={viewMode === 'timeline' ? { display: 'none' } : undefined}>
        <AdminProTable<Log>
          key={tableKey}
          pageSize={pageSize}
          columns={[
            {
              key: 'created_at', label: '时间',
              render: l => <span style={{ whiteSpace: 'nowrap' }}>{(l.created_at || '').slice(0, 16).replace('T', ' ')}</span>,
            },
            {
              key: 'action', label: '操作',
              render: l => (
                <span>
                  <strong>{actionLabel(l.action)}</strong>
                  {actionLabel(l.action) !== l.action && <span className="admin-pro-cell-sub">{l.action}</span>}
                </span>
              ),
            },
            { key: 'actor', label: '操作人', render: l => <span>{l.actor ? personName(l.actor) : '—'}</span> },
            { key: 'target', label: '对象', render: l => <span>{l.target ? personName(l.target) : '—'}</span> },
            {
              key: 'detail', label: '详情摘要',
              // wo55-009：默认只显示前 2 行 detail，点展开显示全部 detail 行（上限 30 行不变）。
              render: l => {
                const rows = detailRows(l.detail);
                const expanded = expandedRows.has(l.id);
                return (
                  <div className="admin-pro-detail-list">
                    {(expanded ? rows : rows.slice(0, 2)).map(([key, value], i) => (
                      <div key={i} className="admin-pro-detail-row"><span>{key}</span><span>{value}</span></div>
                    ))}
                    {rows.length > 2 && (
                      <button className="mini ghost" onClick={() => toggleExpandRow(l.id)}>
                        {expanded ? '收起' : `展开全部字段（共 ${rows.length} 行）`}
                      </button>
                    )}
                  </div>
                );
              },
            },
            {
              key: 'actions', label: '操作',
              // wo55-010：行操作区加「复制编号」。
              render: l => (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className="mini ghost" onClick={() => setSelected(l)}>查看详情</button>
                  <button className="mini ghost" onClick={() => void copyLogId(l.id)}>{copiedId === l.id ? '已复制' : '复制编号'}</button>
                </div>
              ),
            },
          ]}
          rows={baseRows}
          rowKey={l => l.id}
          searchKeys={l => [l.action, actionLabel(l.action), JSON.stringify(l.detail ?? ''), l.actor ? names[l.actor] ?? '' : '', l.target ? names[l.target] ?? '' : ''].join(' ')}
          searchPlaceholder="搜索内容、操作人、操作…"
          filters={[{
            key: 'action', label: '操作',
            options: actionCounts.map(([a, n]) => ({ value: a, label: `${actionLabel(a)} ${n}` })),
          }]}
          emptyText={logs.length === 0 ? '暂无记录' : '这个筛选下没有日志。'}
          ariaLabel="操作日志列表"
        />
        </div>
        {hasMore && (
          <div style={{ textAlign: 'center', marginTop: 12 }}>
            <button className="mini" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? '加载中…' : '加载更多（已加载 ' + logs.length + ' 条）'}</button>
            <p className="admin-pro-panel-note">筛选只作用于已加载的记录；点加载更多会继续向后取 {pageSize} 条。</p>
          </div>
        )}
      </section>

      {selected && (
        <div role="dialog" aria-modal="true" aria-label="日志详情" className="admin-pro-sheet-backdrop"
          onClick={() => setSelected(null)}>
          <div className="admin-pro-sheet" onClick={event => event.stopPropagation()}>
            <div className="admin-pro-sheet-head">
              <div>
                <div className="admin-pro-sheet-title">{actionLabel(selected.action)}</div>
                <div className="admin-pro-cell-sub">{selected.action} · #{selected.id}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {/* wo55-008：复制该条日志 detail 的 JSON 文本，复制后按钮文案短暂变“已复制”
                    （本页无 setMsg/toast 口径，故用按钮文案反馈；失败时文案不变）。 */}
                <button
                  type="button"
                  className="mini ghost"
                  onClick={async () => {
                    if (await copyText(JSON.stringify(selected.detail ?? {}, null, 2))) {
                      setDetailCopied(true);
                      setTimeout(() => setDetailCopied(false), 1500);
                    }
                  }}
                >{detailCopied ? '已复制' : '复制详情 JSON'}</button>
                <button type="button" className="mini ghost" aria-label="关闭详情" onClick={() => setSelected(null)}>关闭</button>
              </div>
            </div>
            <div className="admin-pro-sheet-meta">
              <div>时间：{(selected.created_at || '').slice(0, 16).replace('T', ' ')}</div>
              {selected.actor && <div>操作人：{personName(selected.actor)}</div>}
              {selected.target && <div>对象：{personName(selected.target)}</div>}
            </div>
            <div className="admin-pro-detail-list" style={{ marginTop: 12 }}>
              {detailRows(selected.detail).map(([key, value], i) => (
                <div key={i} className="admin-pro-detail-row"><span>{key}</span><span>{value}</span></div>
              ))}
            </div>
            <p className="admin-pro-panel-note">这条日志只读，不可修改或删除；修改前 / 修改后字段在此对照显示。</p>
          </div>
        </div>
      )}
    </div>
  );
}
