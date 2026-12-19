import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import AdminStatCard from './admin-pro/AdminStatCard';
import AdminProTable from './admin-pro/AdminProTable';
import { AreaChart, CHART_COLORS, HBarList } from './admin-pro/AdminProCharts';

type Row = {
  id: number;
  created_at: string;
  profile_id: string | null;
  display_name: string | null;
  app: string;
  event: string;
  source: string;
  app_version_name: string | null;
  app_version_code: number | null;
  client_platform: string;
  device_label: string;
};

type Stats = {
  by_app: { app: string; total: number }[];
  by_event: { app: string; event: string; total: number }[];
  daily: { day: string; total: number }[];
};

const APP_LABEL: Record<string, string> = {
  main: '主站 App',
  admin: '管理版 App',
  musicdl: '音乐下载 App',
  radio: '电台 App',
  realworld: '真实世界 App',
  music: '音乐站',
  signature: '动态签名',
};

const EVENT_LABEL: Record<string, string> = {
  entry_click: '进入',
  download_click: '下载安装包',
  update_prompt_shown: '弹出更新框',
  update_click: '点更新',
  update_ignored: '忽略更新',
  copy_link: '复制下载链接',
  qr_view: '查看二维码',
};

const APPS = ['main', 'admin', 'musicdl', 'radio', 'realworld', 'music', 'signature'];
const RANGES: [number, string][] = [[7, '近 7 天'], [30, '近 30 天']];

function asStats(value: unknown): Stats | null {
  const first = Array.isArray(value) ? value[0] : value;
  if (!first || typeof first !== 'object') return null;
  return first as Stats;
}

/** 样本分布：只对最近 100 条明细计数，标题会写明是样本，不当全量。 */
function sampleTop(rows: Row[], field: 'source' | 'device_label' | 'client_platform', limit = 6) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = (row[field] || '—').trim() || '—';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, value]) => ({ key: label, label, value }));
}

/**
 * 软件点击统计（只读）。
 * 版式借 goatcounter-dashboard：KPI 卡带上期对比、点击量时间序列面积图、
 * 按入口/设备/来源的横向条形榜单、点卡片下钻详情。
 * 数据源是本站自有点击统计表（admin_app_click_stats / admin_list_app_click_events），
 * 不接 GoatCounter，不新增第三方服务。
 * 上期对比：同一 RPC 再取双倍窗口，用每日序列拆出上期合计（不做减法估算全量口径）。
 */
export default function AdminAppClickStats({ setMsg }: { setMsg: (s: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [priorTotal, setPriorTotal] = useState<number | null>(null);
  const [range, setRange] = useState(7);
  const [appFilter, setAppFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [drill, setDrill] = useState<{ app: string; event: string } | null>(null);

  async function load(days: number, app: string) {
    setLoading(true);
    const [{ data: statData, error: statError }, { data: priorData }] = await Promise.all([
      (supabase as any).rpc('admin_app_click_stats', { p_days: days }),
      (supabase as any).rpc('admin_app_click_stats', { p_days: days * 2 }),
    ]);
    const { data, error } = await (supabase as any).rpc('admin_list_app_click_events', {
      p_days: days, p_app: app === 'all' ? null : app, p_limit: 100,
    });
    if (statError || error) {
      setErr('读取失败：' + (adminErrorMessage(statError || error, '请稍后重试。')));
      setRows([]);
      setStats(null);
      setPriorTotal(null);
    } else {
      setErr('');
      setStats(asStats(statData));
      setRows((data ?? []) as Row[]);
      const priorStats = asStats(priorData);
      const daily = [...(priorStats?.daily ?? [])].sort((a, b) => a.day.localeCompare(b.day));
      const priorDays = daily.slice(0, Math.max(0, daily.length - days));
      setPriorTotal(priorDays.length ? priorDays.reduce((sum, d) => sum + Number(d.total || 0), 0) : null);
    }
    setLoading(false);
  }

  useEffect(() => { void load(range, appFilter); }, [range, appFilter]);

  const total = useMemo(() => (stats?.by_app ?? []).reduce((sum, x) => sum + Number(x.total || 0), 0), [stats]);
  const totalDelta = useMemo(() => {
    if (priorTotal === null || priorTotal === 0) return null;
    return ((total - priorTotal) / priorTotal) * 100;
  }, [total, priorTotal]);
  const dailySorted = useMemo(
    () => [...(stats?.daily ?? [])].sort((a, b) => a.day.localeCompare(b.day)),
    [stats],
  );
  const dailyAvg = range > 0 ? total / range : 0;
  const peakDay = useMemo(
    () => dailySorted.reduce<{ day: string; total: number } | null>(
      (best, d) => (!best || Number(d.total || 0) > best.total ? { day: d.day, total: Number(d.total || 0) } : best),
      null,
    ),
    [dailySorted],
  );
  const activeApps = useMemo(() => (stats?.by_app ?? []).filter(x => Number(x.total || 0) > 0).length, [stats]);
  const appBars = useMemo(
    () => [...(stats?.by_app ?? [])]
      .sort((a, b) => Number(b.total || 0) - Number(a.total || 0))
      .map(x => ({
        key: x.app,
        label: APP_LABEL[x.app] || x.app,
        value: Number(x.total || 0),
        onClick: () => {
          setAppFilter(x.app);
          setDrill({ app: x.app, event: '' });
        },
      })),
    [stats],
  );
  const eventRows = useMemo(() => {
    const list = (stats?.by_event ?? []).filter(x => appFilter === 'all' || x.app === appFilter);
    return list.sort((a, b) => Number(b.total) - Number(a.total)).slice(0, 12);
  }, [stats, appFilter]);
  const eventBars = useMemo(
    () => eventRows.map(x => ({
      key: `${x.app}-${x.event}`,
      label: `${APP_LABEL[x.app] || x.app} · ${EVENT_LABEL[x.event] || x.event}`,
      value: Number(x.total || 0),
      onClick: () => {
        setAppFilter(x.app);
        setDrill({ app: x.app, event: x.event });
      },
    })),
    [eventRows],
  );
  const detailRows = useMemo(() => {
    let list = rows;
    if (appFilter !== 'all') list = list.filter(row => row.app === appFilter);
    if (drill?.event) list = list.filter(row => row.event === drill.event);
    return list;
  }, [rows, appFilter, drill]);

  const drillTitle = drill
    ? `下钻：${APP_LABEL[drill.app] || drill.app}${drill.event ? ` · ${EVENT_LABEL[drill.event] || drill.event}` : ''}`
    : null;

  // wo55-218 导出当前明细 CSV：只导下钻/筛选后的 detailRows（最近 100 条
  // 明细的子集），列：时间/软件/动作/成员/入口/版本/平台/设备。
  // 写法照 AdminNotificationCenter 的导出（Blob + \uFEFF + \r\n）。
  function exportDetailCsv() {
    if (!detailRows.length) { setMsg('当前筛选下没有明细可导出。'); return; }
    const escapeCell = (value: string) => '"' + value.replace(/"/g, '""') + '"';
    const lines = [['时间', '软件', '动作', '成员', '入口', '版本', '平台', '设备'].map(escapeCell).join(',')];
    detailRows.forEach(row => {
      lines.push([
        row.created_at ? new Date(row.created_at).toLocaleString() : '时间未知',
        APP_LABEL[row.app] || row.app,
        EVENT_LABEL[row.event] || row.event,
        row.display_name || '游客',
        row.source || '—',
        row.app_version_name ? `${row.app_version_name}${row.app_version_code ? `（${row.app_version_code}）` : ''}` : '—',
        row.client_platform || '—',
        row.device_label || '—',
      ].map(escapeCell).join(','));
    });
    const today = new Date();
    const stamp = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '软件点击明细-' + stamp + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setMsg('已导出当前明细 ' + detailRows.length + ' 条为 CSV。');
  }

  return (
    <div>
      <section className="admin-pro-panel">
        <h2 className="admin-pro-panel-title">软件点击统计</h2>
        <p className="admin-pro-panel-sub">
          谁点了哪个单独软件、点了多少次。只读。入口点一次记一次；二维码扫码本身无法统计，只记管理员点开二维码那一下；电台与真实世界目前站内没有入口，计数为 0。
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          {RANGES.map(([days, label]) => (
            <button
              key={days}
              type="button"
              className={'admin-pro-chip' + (range === days ? ' is-active' : '')}
              aria-pressed={range === days}
              onClick={() => { setDrill(null); setRange(days); }}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="admin-pro-chip"
            onClick={() => { setMsg(''); void load(range, appFilter); }}
          >
            刷新
          </button>
        </div>
      </section>

      <section className="admin-pro-stat-grid" aria-label="点击指标">
        <AdminStatCard
          label={`总点击（${range} 天）`}
          value={total.toLocaleString('zh-CN')}
          unit="次"
          deltaPct={totalDelta}
          deltaLabel={totalDelta === null ? (priorTotal === 0 ? '上期无点击' : '上期对比读取中') : `较上期 ${totalDelta >= 0 ? '+' : ''}${totalDelta.toFixed(1)}% · 上期 ${priorTotal?.toLocaleString('zh-CN')} 次`}
          spark={dailySorted.map(d => Number(d.total || 0))}
        />
        <AdminStatCard
          label="日均点击"
          value={dailyAvg.toFixed(1)}
          unit="次 / 天"
          deltaPct={totalDelta}
          deltaLabel={totalDelta === null ? '与上期日均对比读取中' : `与上期日均相比 ${totalDelta >= 0 ? '+' : ''}${totalDelta.toFixed(1)}%`}
          spark={dailySorted.map(d => Number(d.total || 0))}
          sparkColor={CHART_COLORS[1]}
        />
        <AdminStatCard
          label="最高单日"
          value={(peakDay?.total ?? 0).toLocaleString('zh-CN')}
          unit="次"
          hint={peakDay ? `出现在 ${peakDay.day}` : '这段时间还没有点击记录'}
          spark={dailySorted.map(d => Number(d.total || 0))}
          sparkColor={CHART_COLORS[2]}
        />
        <AdminStatCard
          label="有点击的软件"
          value={String(activeApps)}
          unit={`个 / 共 ${APPS.length} 个`}
          hint={total === 0 ? '这段时间还没有点击记录' : '点下方榜单可下钻看明细'}
          spark={dailySorted.map(d => Number(d.total || 0))}
          sparkColor={CHART_COLORS[3]}
        />
      </section>

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">每日点击趋势</h3>
        <p className="admin-pro-panel-sub">点击量时间序列（{range} 天）。</p>
        <AreaChart
          labels={dailySorted.map(d => d.day.slice(5))}
          ariaLabel="每日点击量趋势"
          series={[{ key: 'clicks', label: '点击', color: CHART_COLORS[0], values: dailySorted.map(d => Number(d.total || 0)) }]}
        />
        {(!stats || total === 0) && !loading && <p className="admin-pro-empty">这段时间还没有点击记录。有人点过入口、更新框或复制链接后，这里会出现计数。</p>}
      </section>

      <div className="admin-pro-panel-grid">
        <section className="admin-pro-panel">
          <h3 className="admin-pro-panel-title">按软件汇总（{range} 天，共 {total} 次）</h3>
          <p className="admin-pro-panel-sub">点一行下钻看该软件的最近明细。</p>
          <HBarList items={appBars} ariaLabel="按软件点击榜单" />
        </section>

        <section className="admin-pro-panel">
          <h3 className="admin-pro-panel-title">按动作汇总</h3>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '4px 0 10px' }}>
            {(['all', ...APPS] as string[]).map(k => (
              <button
                key={k}
                type="button"
                className={'admin-pro-chip' + (appFilter === k ? ' is-active' : '')}
                aria-pressed={appFilter === k}
                onClick={() => { setDrill(null); setAppFilter(k); }}
              >
                {k === 'all' ? '全部软件' : (APP_LABEL[k] || k)}
              </button>
            ))}
          </div>
          <HBarList items={eventBars} ariaLabel="按动作点击榜单" />
          {eventRows.length === 0 && !loading && <p className="admin-pro-empty">暂无动作记录。</p>}
        </section>
      </div>

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">按入口 / 设备 / 来源</h3>
        <p className="admin-pro-panel-sub">最近 100 条明细中的分布（样本），不是全量统计。</p>
        <div style={{ display: 'grid', gap: 16 }}>
          <div>
            <h4 style={{ margin: '0 0 4px', fontSize: 13, color: 'rgba(0,0,0,0.88)' }}>入口</h4>
            <HBarList items={sampleTop(rows, 'source')} ariaLabel="按入口分布（样本）" />
          </div>
          <div>
            <h4 style={{ margin: '0 0 4px', fontSize: 13, color: 'rgba(0,0,0,0.88)' }}>设备</h4>
            <HBarList items={sampleTop(rows, 'device_label')} ariaLabel="按设备分布（样本）" />
          </div>
          <div>
            <h4 style={{ margin: '0 0 4px', fontSize: 13, color: 'rgba(0,0,0,0.88)' }}>来源平台</h4>
            <HBarList items={sampleTop(rows, 'client_platform')} ariaLabel="按来源平台分布（样本）" />
          </div>
        </div>
      </section>

      {loading && <section className="admin-pro-panel"><p className="admin-pro-panel-sub">正在读取…</p></section>}
      {!loading && err && <section className="admin-pro-panel"><p className="admin-pro-panel-sub">{err}</p></section>}

      {!loading && !err && (
        <section className="admin-pro-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <h3 className="admin-pro-panel-title" style={{ marginBottom: 2 }}>{drillTitle ?? '最近 100 条明细'}</h3>
              <p className="admin-pro-panel-sub" style={{ margin: 0 }}>
                {drill ? '已按下钻条件过滤，可用搜索或上方软件筛选继续缩小范围。' : '点上方榜单任意一行可下钻到对应软件或动作。'}
              </p>
            </div>
            {drill && (
              <button type="button" className="mini ghost" onClick={() => { setDrill(null); setAppFilter('all'); }}>
                清除下钻
              </button>
            )}
            {/* wo55-218 导出当前明细 CSV：下钻/筛选后的明细，无明细时禁用。 */}
            <button type="button" className="mini ghost" data-wo="wo55-218" onClick={exportDetailCsv} disabled={!detailRows.length}>
              导出当前明细 CSV（{detailRows.length} 条）
            </button>
          </div>
          <div style={{ marginTop: 10 }}>
            <AdminProTable
              ariaLabel="点击明细"
              columns={[
                { key: 'created_at', label: '时间', text: row => new Date(row.created_at).toLocaleString() },
                { key: 'app', label: '软件', text: row => APP_LABEL[row.app] || row.app },
                { key: 'event', label: '动作', text: row => EVENT_LABEL[row.event] || row.event },
                { key: 'display_name', label: '成员', text: row => row.display_name || '游客' },
                { key: 'source', label: '入口', text: row => row.source || '—' },
                {
                  key: 'app_version_name', label: '版本',
                  text: row => (row.app_version_name ? `${row.app_version_name}${row.app_version_code ? `（${row.app_version_code}）` : ''}` : '—'),
                },
                { key: 'client_platform', label: '平台', text: row => row.client_platform || '—' },
                { key: 'device_label', label: '设备', text: row => row.device_label || '—' },
              ]}
              rows={detailRows}
              rowKey={row => row.id}
              searchKeys={row => `${row.display_name ?? ''} ${APP_LABEL[row.app] ?? row.app} ${EVENT_LABEL[row.event] ?? row.event} ${row.source ?? ''}`}
              searchPlaceholder="搜成员、软件、动作或入口"
              pageSize={10}
              emptyText="暂无明细记录。"
            />
          </div>
        </section>
      )}
    </div>
  );
}
