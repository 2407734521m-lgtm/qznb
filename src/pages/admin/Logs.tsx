import { adminErrorMessage } from '../../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { card, h3, mut } from './shared';
import OptionSheet from '../../components/OptionSheet';

// 日志查看器（借 Weber-Development/logarithm 的审计模型思路：actor / action /
// targets / 字段级 before-after、敏感字段打码、只追加；辅 Jerry-CodeHub/
// umi-react-admin 的筛选 + 详情抽屉结构）。本站仍读现有 admin_audit_logs，
// 只超管可读、前端不提供改删入口；打码与分组分页只在前端呈现层做。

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
const PAGE_SIZE = 100;

function dayLabel(dateKey: string) {
  const today = new Date();
  const todayKey = today.toISOString().slice(0, 10);
  const yesterday = new Date(today.getTime() - 864e5).toISOString().slice(0, 10);
  if (dateKey === todayKey) return '今天 ' + dateKey;
  if (dateKey === yesterday) return '昨天 ' + dateKey;
  return dateKey;
}

export default function Logs() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [q, setQ] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | '7d'>('all');
  const [loadError, setLoadError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState<Log | null>(null);

  const resolveNames = useCallback(async (rows: Log[]) => {
    const ids = [...new Set(rows.flatMap(l => [l.actor, l.target]).filter((x): x is string => !!x && UUID_RE.test(x)))];
    if (!ids.length) return;
    const { data: profs } = await supabase.from('profiles').select('id, username, display_name').in('id', ids);
    const map: Record<string, string> = {};
    (profs || []).forEach(p => { map[p.id] = p.display_name || p.username || p.id; });
    setNames(prev => ({ ...prev, ...map }));
  }, []);

  const fetchPage = useCallback(async (from: number) => {
    const { data, error } = await supabase.from('admin_audit_logs').select('id, actor, action, target, detail, created_at')
      .order('created_at', { ascending: false }).range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(adminErrorMessage(error));
    return (data ?? []) as Log[];
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rows = await fetchPage(0);
        if (!alive) return;
        setLoadError('');
        setLogs(rows);
        setHasMore(rows.length === PAGE_SIZE);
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
      setHasMore(rows.length === PAGE_SIZE);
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

  const shown = useMemo(() => logs.filter(l => {
    if (actionFilter !== 'all' && l.action !== actionFilter) return false;
    if (actorFilter !== 'all' && l.actor !== actorFilter) return false;
    if (timeFilter !== 'all') {
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      const since = timeFilter === 'today' ? dayStart.getTime() : dayStart.getTime() - 6 * 864e5;
      if (new Date(l.created_at).getTime() < since) return false;
    }
    if (!q) return true;
    const needle = q.toLowerCase();
    const hay = [l.action, actionLabel(l.action), JSON.stringify(l.detail ?? ''), l.actor ? names[l.actor] : '', l.target ? names[l.target] : '']
      .join(' ').toLowerCase();
    return hay.includes(needle);
  }), [logs, actionFilter, actorFilter, timeFilter, q, names]);

  // 按日分组：同一天的记录收在一个日期标题下，手机上按天翻比按百条翻快。
  const groups = useMemo(() => {
    const out: { day: string; items: Log[] }[] = [];
    shown.forEach(l => {
      const day = (l.created_at || '').slice(0, 10);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(l);
      else out.push({ day, items: [l] });
    });
    return out;
  }, [shown]);

  const personName = (id: string | null) => (id ? names[id] || id : '');

  return (
    <div className="admin-logs-page" style={card}>
      <h3 style={h3}>操作日志（{shown.length}）</h3>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        <button className={'mini' + (actionFilter === 'all' ? '' : ' ghost')} onClick={() => setActionFilter('all')}>全部 {logs.length}</button>
        {actionCounts.map(([a, n]) => (
          <button key={a} className={'mini' + (actionFilter === a ? '' : ' ghost')} onClick={() => setActionFilter(a)}>
            {actionLabel(a)} {n}
          </button>
        ))}
      </div>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索内容、操作人…" style={{ marginBottom: 10 }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {([['all', '全部时间'], ['today', '今天'], ['7d', '近 7 天']] as const).map(([value, label]) => (
            <button key={value} className={'mini' + (timeFilter === value ? '' : ' ghost')} aria-pressed={timeFilter === value} onClick={() => setTimeFilter(value)}>{label}</button>
          ))}
        </div>
        <OptionSheet title="按操作人筛选" value={actorFilter} options={actorOptions} onChange={setActorFilter}
          buttonText={actorFilter === 'all' ? '全部操作人' : (names[actorFilter] || actorFilter.slice(0, 8))}
          buttonStyle={{ minWidth: 140, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
      </div>
      {groups.map(group => (
        <div key={group.day}>
          <div style={{ fontSize: 13, fontWeight: 800, margin: '14px 0 4px', color: '#22314a' }}>{dayLabel(group.day)}（{group.items.length}）</div>
          {group.items.map(l => (
            <button key={l.id} type="button" onClick={() => setSelected(l)}
              style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid #ffffff0c', padding: '7px 0', fontSize: 12.5, cursor: 'pointer', color: 'inherit', fontFamily: 'inherit' }}>
              <span style={mut}>{(l.created_at || '').slice(11, 16)}</span>
              <div><b>{actionLabel(l.action)}</b>{actionLabel(l.action) !== l.action && <span style={{ ...mut, marginLeft: 6 }}>{l.action}</span>}</div>
              {(l.actor || l.target) && (
                <div style={{ ...mut, marginTop: 2 }}>
                  {l.actor && <>操作人：<span style={{ color: '#475569' }}>{personName(l.actor)}</span></>}
                  {l.actor && l.target && ' · '}
                  {l.target && <>对象：<span style={{ color: '#475569' }}>{personName(l.target)}</span></>}
                </div>
              )}
              <div style={{ marginTop: 6, display: 'grid', gap: 5 }}>
                {detailRows(l.detail).slice(0, 4).map(([key, value], i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(76px, 110px) minmax(0, 1fr)', gap: 8, lineHeight: 1.55 }}>
                    <span style={mut}>{key}</span>
                    <span style={{ color: '#475569', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{value}</span>
                  </div>
                ))}
              </div>
              <div style={{ ...mut, marginTop: 4 }}>点开看完整详情</div>
            </button>
          ))}
        </div>
      ))}
      {loadError && <p style={mut}>{loadError}</p>}
      {!loadError && shown.length === 0 && <p style={mut}>暂无记录</p>}
      {hasMore && (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <button className="mini" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? '加载中…' : '加载更多（已加载 ' + logs.length + ' 条）'}</button>
          <p style={{ ...mut, marginTop: 6 }}>筛选只作用于已加载的记录；点加载更多会继续向后取 100 条。</p>
        </div>
      )}
      <p style={{ ...mut, marginTop: 10 }}>日志仅管理员可见，只追加、不可删除或修改；密码、密钥类字段已打码显示。</p>

      {selected && (
        <div role="dialog" aria-modal="true" aria-label="日志详情"
          style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(4,6,12,.6)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}
          onClick={() => setSelected(null)}>
          <div style={{ width: 'min(100vw, 560px)', maxHeight: '86vh', overflowY: 'auto', borderRadius: '18px 18px 0 0', padding: '18px 16px calc(16px + env(safe-area-inset-bottom))', background: 'var(--admin-surface, #ffffff)', border: '1px solid var(--admin-border, #e2e8f0)', boxShadow: '0 12px 34px rgba(28,39,55,.12)' }}
            onClick={event => event.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800 }}>{actionLabel(selected.action)}</div>
                <div style={{ ...mut, marginTop: 2 }}>{selected.action} · #{selected.id}</div>
              </div>
              <button type="button" className="mini ghost" aria-label="关闭详情" onClick={() => setSelected(null)}>关闭</button>
            </div>
            <div style={{ ...mut, marginTop: 10 }}>
              <div>时间：{(selected.created_at || '').slice(0, 16).replace('T', ' ')}</div>
              {selected.actor && <div>操作人：{personName(selected.actor)}</div>}
              {selected.target && <div>对象：{personName(selected.target)}</div>}
            </div>
            <div style={{ marginTop: 12, display: 'grid', gap: 6 }}>
              {detailRows(selected.detail).map(([key, value], i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(76px, 110px) minmax(0, 1fr)', gap: 8, lineHeight: 1.55, fontSize: 12.5 }}>
                  <span style={mut}>{key}</span>
                  <span style={{ color: '#475569', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{value}</span>
                </div>
              ))}
            </div>
            <p style={{ ...mut, marginBottom: 0 }}>这条日志只读，不可修改或删除；修改前 / 修改后字段在此对照显示。</p>
          </div>
        </div>
      )}
    </div>
  );
}
