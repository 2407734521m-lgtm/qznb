import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, type MotionProps } from 'framer-motion';
import { supabase } from '../../lib/supabase';
import { startSitePresence, type SitePresenceSnapshot } from '../../lib/sitePresence';
import { subscribeGuestPresence } from '../../lib/guestPresence';
import { mut, timeAgo, bucket30 } from './shared';
import DotDigits from '../../components/admin/DotDigits';
import AdminStatCard from '../../components/admin-pro/AdminStatCard';
import AdminProTable from '../../components/admin-pro/AdminProTable';
import { AreaChart, DonutChart, HBarList } from '../../components/admin-pro/AdminProCharts';

/* Pro 改版：环比 = 近 7 天合计 vs 再往前 7 天合计；上期为 0 时不编造涨跌，返回 null。 */
function deltaPctFor(data: number[]): number | null {
  if (data.length < 14) return null;
  const prev = data.slice(-14, -7).reduce((a, b) => a + b, 0);
  if (prev === 0) return null;
  const last = data.slice(-7).reduce((a, b) => a + b, 0);
  return ((last - prev) / prev) * 100;
}

/* STEP 3 (Flux rebuild): mini-chart tone is real, never decorative.
   Daily series: last 7 days vs the previous 7. Cumulative members: the
   last value against the value 7 days back. Up = green, down = red,
   flat = gold. STEP 5: the window is 30 days now, so the comparison is
   anchored at the end of the series instead of fixed slice offsets. */
function trendTone(data: number[], cumulative = false): string {
  if (data.length < 8) return '#b28b3d';
  if (cumulative) {
    const now = data[data.length - 1];
    const back = data[data.length - 8];
    if (now > back) return '#2e9e6b';
    if (now < back) return '#d05a4e';
    return '#b28b3d';
  }
  const prev = data.slice(-14, -7).reduce((a, b) => a + b, 0);
  const last = data.slice(-7).reduce((a, b) => a + b, 0);
  if (last > prev) return '#2e9e6b';
  if (last < prev) return '#d05a4e';
  return '#b28b3d';
}

/* STEP 6 (Flux rebuild polish): one shared rise-in for the overview
   sections — 0.28s easeOut, small stagger, no overshoot (DESIGN.md §6:
   page / panel transitions 200–320ms). Reduced motion renders
   everything in its final state; the caller passes useReducedMotion. */
function riseProps(reduce: boolean | null, delay: number): MotionProps {
  if (reduce) return {};
  return {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, delay, ease: 'easeOut' },
  };
}

/* STEP 6: press feedback shared by the overview's own buttons — a
   0.04 shrink on tap. Reduced motion disables it. */
function tapProps(reduce: boolean | null): MotionProps {
  if (reduce) return {};
  return { whileTap: { scale: 0.97 } };
}

/* ---------------- 总览（仪表盘） ---------------- */
// 总览顶部待办中心：五个待处理队列的计数汇总在一处，点一行直达对应页签处理。
// Pro 重做：行用共享 HBarList（横向条形榜单，可点），不再用旧卡片样式。
function TodoCenter({ go }: { go: (tab: string) => void }) {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [err, setErr] = useState(false);

  async function load() {
    try {
    const queries = [
      supabase.from('love_wall_posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('song_posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('game_profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('feedbacks').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    ];
    const res = await Promise.all(queries);
    if (res.some(r => r.error)) { setCounts(null); setErr(true); return; }
    setErr(false);
    setCounts({ love: res[0].count ?? 0, song: res[1].count ?? 0, game: res[2].count ?? 0, report: res[3].count ?? 0, feedback: res[4].count ?? 0 });
    } catch {
      setCounts(null);
      setErr(true);
    }
  }
  useEffect(() => { void load(); }, []);

  const items: [string, string, string][] = [
    ['love', '表白待审核', 'loveWall'],
    ['song', '歌曲待审核', 'songWall'],
    ['game', '段位待审核', 'game'],
    ['report', '举报待处理', 'moderate'],
    ['feedback', '反馈未处理', 'feedback'],
  ];
  const total = counts ? items.reduce((a, [k]) => a + (counts[k] || 0), 0) : 0;
  return <>
    <div className="admin-pro-panel-head">
      <div><h3 className="admin-pro-panel-title">待处理任务</h3><p className="admin-pro-panel-sub">{counts && total > 0 ? `共 ${total} 件待处理` : '审核队列'}</p></div>
      <button className="mini ghost" type="button" onClick={() => void load()}>刷新</button>
    </div>
    {err && <p className="admin-pro-empty">待办计数读取失败，点刷新重试。</p>}
    {!counts && !err && <p className="admin-pro-empty">正在统计…</p>}
    {counts && total === 0 && !err && <p className="admin-pro-empty">全部处理完了，没有积压。</p>}
    {counts && total > 0 && (
      <HBarList
        ariaLabel="待处理任务分布"
        items={items.map(([k, label, tab]) => ({ key: k, label, value: counts[k] || 0, onClick: () => go(tab) }))}
      />
    )}
  </>;
}

/* ---------------- 异常提醒（工单 #55 第 3 批 wo55-073~076） ---------------- */
// 三行各自独立取数、独立失败兜底，取数失败的行只显示“暂无数据”，不编造数字：
// - 举报激增：reports 表按 created_at 直接计数（与待办中心同一张表、同一口径），
//   近 24 小时 vs 前 24 小时；激增 = 近 24 小时 ≥ 前 24 小时 2 倍且绝对增量 ≥ 3。
// - 登录失败：复用 admin_security_overview 的 auth_failures_24h（与系统中心同一 RPC）；
//   该 RPC 只授超管，内容管理员调会报 42501，此时该行显示“暂无数据”——
//   admin_audit_logs 里没有可核实的登录失败计数口径（只有 admin_login_success），不编造兜底。
// - 待审积压：复用总览已加载的 admin_todo_counts（reports pending + feedbacks open
//   + admin_private.sensitive_action_requests pending，与审核中心汇总行同一口径）；
//   总数 ≥ 20 为积压。
type AnomalyData = {
  reportsLast24h: number | null;
  reportsPrev24h: number | null;
  loginFailures24h: number | null;
};
function AnomalyAlertsCard({ go, todo }: { go: (tab: string) => void; todo: Record<string, number> | null }) {
  const reduce = useReducedMotion();
  const [data, setData] = useState<AnomalyData | null>(null);

  async function load() {
    const now = Date.now();
    const since24h = new Date(now - 24 * 3600 * 1000).toISOString();
    const since48h = new Date(now - 48 * 3600 * 1000).toISOString();
    const [last, prev, security] = await Promise.all([
      supabase.from('reports').select('id', { count: 'exact', head: true }).gte('created_at', since24h),
      supabase.from('reports').select('id', { count: 'exact', head: true }).gte('created_at', since48h).lt('created_at', since24h),
      supabase.rpc('admin_security_overview'),
    ]);
    const securityData = (security.data ?? null) as { login?: { auth_failures_24h?: number } } | null;
    setData({
      reportsLast24h: last.error ? null : (last.count ?? 0),
      reportsPrev24h: prev.error ? null : (prev.count ?? 0),
      loginFailures24h: typeof securityData?.login?.auth_failures_24h === 'number'
        ? securityData.login.auth_failures_24h : null,
    });
  }
  useEffect(() => { void load(); }, []);

  const hasReports = data !== null && data.reportsLast24h !== null && data.reportsPrev24h !== null;
  const reportsSurge = hasReports
    && (data as AnomalyData).reportsLast24h as number >= ((data as AnomalyData).reportsPrev24h as number) * 2
    && ((data as AnomalyData).reportsLast24h as number) - ((data as AnomalyData).reportsPrev24h as number) >= 3;
  const loginKnown = data !== null && data.loginFailures24h !== null;
  const loginHigh = loginKnown && (data as AnomalyData).loginFailures24h as number >= 10;
  const backlog = todo === null
    ? null
    : (todo.reports ?? 0) + (todo.feedbacks ?? 0) + (todo.approvals ?? 0);
  const backlogHigh = backlog !== null && backlog >= 20;
  const hasAnomaly = reportsSurge || loginHigh || backlogHigh;
  const allKnown = hasReports && loginKnown && backlog !== null;

  const rows: { key: string; label: string; detail: string; anomalous: boolean; badge: string; tab: string }[] = [
    {
      key: 'reports', label: '举报激增',
      detail: hasReports
        ? `近 24 小时 ${(data as AnomalyData).reportsLast24h} 条 · 前 24 小时 ${(data as AnomalyData).reportsPrev24h} 条`
        : '暂无数据',
      anomalous: reportsSurge, badge: reportsSurge ? '激增' : '正常', tab: 'reviewCenter',
    },
    {
      key: 'login', label: '登录失败',
      detail: loginKnown ? `近 24 小时 ${(data as AnomalyData).loginFailures24h} 次` : '暂无数据',
      anomalous: loginHigh, badge: loginHigh ? '偏高' : '正常', tab: 'security',
    },
    {
      key: 'backlog', label: '待审积压',
      detail: backlog !== null
        ? `举报 ${todo?.reports ?? 0} + 反馈 ${todo?.feedbacks ?? 0} + 审批 ${todo?.approvals ?? 0}，共 ${backlog} 条`
        : '暂无数据',
      anomalous: backlogHigh, badge: backlogHigh ? '积压' : '正常', tab: 'reviewCenter',
    },
  ];

  return <motion.section className="admin-pro-panel" aria-label="异常提醒" {...riseProps(reduce, 0.33)}>
    <div className="admin-pro-panel-head">
      <div><h3 className="admin-pro-panel-title">异常提醒</h3><p className="admin-pro-panel-sub">近 24 小时举报、登录失败与待审积压监测</p></div>
      <button className="mini ghost" type="button" onClick={() => void load()}>刷新</button>
    </div>
    {data === null && <p className="admin-pro-empty">正在统计…</p>}
    {data !== null && (
      <>
        <div className="admin-pro-list">
          {rows.map(row => (
            <div key={row.key} className="admin-pro-list-row" style={{ gap: 8 }}>
              <strong style={{ flexShrink: 0 }}>{row.label}</strong>
              <span style={{ flex: 1, color: '#7a6a55', fontSize: 13 }}>{row.detail}</span>
              <span className={['admin-pro-status-pill', row.anomalous ? 'is-error' : 'is-healthy'].join(' ')}>{row.badge}</span>
              {row.anomalous && (
                <button className="mini ghost" type="button" onClick={() => go(row.tab)}>去处理</button>
              )}
            </div>
          ))}
        </div>
        {allKnown && !hasAnomaly && (
          <p className="admin-pro-panel-note" style={{ marginTop: 8 }}>近 24 小时无异常</p>
        )}
      </>
    )}
    <p className="admin-pro-panel-note" style={{ marginTop: 8 }}>
      阈值口径：举报近 24 小时 ≥ 前 24 小时 2 倍且增加 ≥ 3 条为激增；登录失败 24 小时 ≥ 10 次为偏高；待审积压 ≥ 20 条为积压。
    </p>
  </motion.section>;
}

/* ---------------- 客户端构成（总览底部卡） ---------------- */
// 数据来自 admin_client_stats RPC：按 member_presence 每位成员最近一次上报的 client 聚合，
// 只给管理员看计数与版本分布，不展示成员身份。
// Pro 重做：分布用共享 DonutChart（纯 SVG 环形）+ HBarList（各端计数），
// 不再用 conic-gradient 自绘仪表盘与旧卡片样式。
type ClientStats = {
  total: number; app: number; web: number; admin: number; unknown: number;
  versions: { kind: string; version: string; count: number }[];
};
const CLIENT_SEGMENTS: [string, string][] = [
  ['用户端应用', '#ec4899'],
  ['网页版', '#2dbe96'],
  ['管理端应用', '#a78bfa'],
  ['未识别客户端', '#d9d9d9'],
];
function ClientStatsCard() {
  const reduce = useReducedMotion();
  const [stats, setStats] = useState<ClientStats | null>(null);
  const [err, setErr] = useState(false);

  async function load() {
    const { data, error } = await supabase.rpc('admin_client_stats');
    if (error || !data) { setErr(true); return; }
    setErr(false);
    setStats(data as ClientStats);
  }
  useEffect(() => { void load(); }, []);

  const values = stats ? [stats.app, stats.web, stats.admin, stats.unknown] : [];
  const identified = stats ? stats.app + stats.web + stats.admin : 0;
  const ratio = stats && stats.total > 0 ? Math.round(identified / stats.total * 100) : null;
  return <motion.section className="admin-pro-panel" {...riseProps(reduce, 0.15)}>
    <div className="admin-pro-panel-head">
      <div><h3 className="admin-pro-panel-title">客户端分布</h3><p className="admin-pro-panel-sub">依据成员最近一次客户端上报汇总</p></div>
      <button className="mini ghost" type="button" onClick={() => void load()}>刷新</button>
    </div>
    {err && <p className="admin-pro-empty">客户端统计读取失败，点刷新重试。</p>}
    {!stats && !err && <p className="admin-pro-empty">正在统计…</p>}
    {stats && (
      <>
        <DonutChart
          segments={CLIENT_SEGMENTS.map(([label, color], index) => ({ label, value: values[index], color }))}
          centerLabel="条客户端记录"
        />
        <p className="admin-pro-panel-note">
          已识别 {ratio === null ? '—' : `${ratio}%`} · {identified.toLocaleString('zh-CN')} / {stats.total.toLocaleString('zh-CN')} 条
        </p>
        <HBarList
          ariaLabel="各客户端计数"
          items={CLIENT_SEGMENTS.map(([label], index) => ({ key: label, label, value: values[index] }))}
        />
        {stats.versions.length > 0 && (
          <p className="admin-pro-panel-note">
            版本：{stats.versions.map(v => `${v.kind === 'admin' ? '管理端' : '用户端'} ${v.version}（${v.count}）`).join(' · ')}
          </p>
        )}
      </>
    )}
  </motion.section>;
}

/* ---------------- 跨站状态（批次3-A） ---------------- */
// 三张卡各自独立加载、独立失败兜底：一卡读不到只显示自己的「状态未知」，
// 不拖垮总览其余部分。贺卡计数走 cards.qianzhi.pw 的公开端点（只回计数）；
// 网易云绑定与巡查记录走管理员 RPC（admin_netease_status /
// admin_patrol_latest），权限在后端 my_role() 门控，前端只做展示。
// Pro 重做：三卡用共享 .admin-pro-panel，不再用旧面板样式。
type CardsStats = {
  lettersToday: number; opensToday: number; totalLetters: number; totalOpens: number; generatedAt: string;
};
type NeteaseStatus = { bound: boolean; nickname: string | null; updated_at: string | null };
type PatrolLatest = {
  latest: { id: number; ran_at: string; new_posts: number; auto_handled: number; pending_manual: number; summary: string } | null;
  last_24h: { runs: number; new_posts: number; auto_handled: number; pending_manual: number };
};

function CrossSiteStat({ label, value }: { label: string; value: number }) {
  return <div>
    <strong style={{ fontSize: 20, color: 'rgba(0,0,0,0.88)' }}>{value.toLocaleString('zh-CN')}</strong>
    <div style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)', marginTop: 2 }}>{label}</div>
  </div>;
}

function CardsStatsCard() {
  const reduce = useReducedMotion();
  const [stats, setStats] = useState<CardsStats | null>(null);
  const [err, setErr] = useState(false);

  async function load() {
    try {
      const res = await fetch('https://cards.qianzhi.pw/api/public/stats');
      if (!res.ok) throw new Error('stats http ' + res.status);
      const data = await res.json() as Partial<CardsStats>;
      if (typeof data.lettersToday !== 'number' || typeof data.opensToday !== 'number'
        || typeof data.totalLetters !== 'number' || typeof data.totalOpens !== 'number') {
        throw new Error('stats shape');
      }
      setErr(false);
      setStats(data as CardsStats);
    } catch {
      setStats(null);
      setErr(true);
    }
  }
  useEffect(() => { void load(); }, []);

  return <motion.section className="admin-pro-panel" {...riseProps(reduce, 0.2)}>
    <div className="admin-pro-panel-head">
      <div><h3 className="admin-pro-panel-title">圣诞贺卡</h3><p className="admin-pro-panel-sub">今日与累计信件计数</p></div>
      <button className="mini ghost" type="button" onClick={() => void load()}>刷新</button>
    </div>
    {err && <p className="admin-pro-empty">状态未知，计数暂时读不到，点刷新重试。</p>}
    {!stats && !err && <p className="admin-pro-empty">正在读取…</p>}
    {stats && (
      <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, margin: '8px 0 4px' }}>
          <CrossSiteStat label="今日新信" value={stats.lettersToday} />
          <CrossSiteStat label="今日打开" value={stats.opensToday} />
          <CrossSiteStat label="累计信件" value={stats.totalLetters} />
        </div>
        <p style={mut}>累计打开 {stats.totalOpens.toLocaleString('zh-CN')} 次 · 更新于 {new Date(stats.generatedAt).toLocaleTimeString()}</p>
      </>
    )}
    <p className="admin-pro-panel-note" style={{ marginTop: 8 }}>
      <a href="https://cards.qianzhi.pw/admin" target="_blank" rel="noreferrer">打开贺卡后台</a>
      {' '}cards.qianzhi.pw/admin
    </p>
  </motion.section>;
}

function NeteaseStatusCard() {
  const reduce = useReducedMotion();
  const [status, setStatus] = useState<NeteaseStatus | null>(null);
  const [err, setErr] = useState(false);

  async function load() {
    const { data, error } = await supabase.rpc('admin_netease_status');
    if (error || !data) { setStatus(null); setErr(true); return; }
    setErr(false);
    setStatus(data as NeteaseStatus);
  }
  useEffect(() => { void load(); }, []);

  return <motion.section className="admin-pro-panel" {...riseProps(reduce, 0.25)}>
    <div className="admin-pro-panel-head">
      <div><h3 className="admin-pro-panel-title">网易云绑定</h3><p className="admin-pro-panel-sub">本站账号的网易云同步状态</p></div>
      <button className="mini ghost" type="button" onClick={() => void load()}>刷新</button>
    </div>
    {err && <p className="admin-pro-empty">状态未知，绑定信息暂时读不到，点刷新重试。</p>}
    {!status && !err && <p className="admin-pro-empty">正在读取…</p>}
    {status && (status.bound
      ? <>
          <p style={{ fontSize: 14, color: 'rgba(0,0,0,0.88)', margin: '8px 0 4px' }}>
            已绑定{status.nickname ? <> · <strong>{status.nickname}</strong></> : null}
          </p>
          {status.updated_at && <p style={mut}>绑定更新于 {timeAgo(status.updated_at)}（{new Date(status.updated_at).toLocaleString()}）</p>}
        </>
      : <p style={{ fontSize: 14, color: 'rgba(0,0,0,0.88)', margin: '8px 0 4px' }}>未绑定</p>)}
    <p className="admin-pro-panel-note" style={{ marginTop: 8 }}>签到与播放状态见巡查汇报。</p>
    <p className="admin-pro-panel-note" style={{ marginTop: 4 }}>
      <a href="https://music.qianzhi.pw" target="_blank" rel="noreferrer">打开音乐站</a>
      {' '}music.qianzhi.pw
    </p>
  </motion.section>;
}

function PatrolStatusCard() {
  const reduce = useReducedMotion();
  const [patrol, setPatrol] = useState<PatrolLatest | null>(null);
  const [err, setErr] = useState(false);

  async function load() {
    const { data, error } = await supabase.rpc('admin_patrol_latest');
    if (error || !data) { setPatrol(null); setErr(true); return; }
    setErr(false);
    setPatrol(data as PatrolLatest);
  }
  useEffect(() => { void load(); }, []);

  const latest = patrol?.latest ?? null;
  return <motion.section className="admin-pro-panel" {...riseProps(reduce, 0.3)}>
    <div className="admin-pro-panel-head">
      <div><h3 className="admin-pro-panel-title">审核巡查</h3><p className="admin-pro-panel-sub">每 5 分钟一轮的先发后审复核</p></div>
      <button className="mini ghost" type="button" onClick={() => void load()}>刷新</button>
    </div>
    {err && <p className="admin-pro-empty">状态未知，巡查记录暂时读不到，点刷新重试。</p>}
    {!patrol && !err && <p className="admin-pro-empty">正在读取…</p>}
    {patrol && !latest && <p className="admin-pro-empty">暂无巡查记录</p>}
    {patrol && latest && (
      <>
        <p style={{ fontSize: 14, color: 'rgba(0,0,0,0.88)', margin: '8px 0 4px' }}>
          最近一轮 {timeAgo(latest.ran_at)}（{new Date(latest.ran_at).toLocaleTimeString()}）
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, margin: '8px 0 4px' }}>
          <CrossSiteStat label="新发布" value={latest.new_posts} />
          <CrossSiteStat label="已处理" value={latest.auto_handled} />
          <CrossSiteStat label="待人工" value={latest.pending_manual} />
        </div>
        {latest.summary && <p style={mut}>{latest.summary}</p>}
        <p style={{ ...mut, marginTop: 4 }}>
          近 24 小时共 {patrol.last_24h.runs.toLocaleString('zh-CN')} 轮 · 待人工合计 {patrol.last_24h.pending_manual.toLocaleString('zh-CN')}
        </p>
      </>
    )}
  </motion.section>;
}

function CrossSiteSection() {
  const reduce = useReducedMotion();
  return <motion.section aria-label="跨站状态" {...riseProps(reduce, 0.18)}>
    <div className="admin-pro-panel-grid-3">
      <CardsStatsCard />
      <NeteaseStatusCard />
      <PatrolStatusCard />
    </div>
  </motion.section>;
}

type RuntimeRow = {
  key: string; name: string; sub: string; updated: string; response: string;
  status: 'healthy' | 'warning' | 'waiting' | 'unhealthy'; statusText: string;
};

export default function Overview({ setMsg, go, isSuper }: { setMsg: (s: string) => void; go: (tab: string) => void; isSuper: boolean }) {
  const reduce = useReducedMotion();
  const [st, setSt] = useState<any>(null);
  // 在线口径（登录与游客分开）：
  // - memberOnline：5 分钟心跳去重人数（登录账号），来自 admin_presence_summary，
  //   是总览头条「当前在线人数（登录）」。
  // - memberConnections：Realtime Presence 登录连接数，同一账号多设备/多标签页
  //   计为多个连接，仅作辅助口径。
  // - guestOnline：未登录访客实时连接数，来自独立的 site-presence-guest 通道。
  const [presence, setPresence] = useState<{
    memberOnline: number | null; memberConnections: number | null;
    active: number; sampledAt: string; error: boolean;
  } | null>(null);
  const [guestPresence, setGuestPresence] = useState<SitePresenceSnapshot>({
    status: 'connecting', online: null, updatedAt: null,
  });
  const [realtimeReady, setRealtimeReady] = useState(false);
  const [realtimeFailed, setRealtimeFailed] = useState(false);
  const realtimeRef = useRef<SitePresenceSnapshot>({
    status: 'connecting', online: null, updatedAt: null,
  });
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [todo, setTodo] = useState<Record<string, number> | null>(null);

  // 管理总览复用站点唯一 Presence 连接，避免监听器再创建一条自计数连接。
  // 这里只更新登录连接数；头条的登录人数始终取服务端 5 分钟心跳去重统计。
  useEffect(() => startSitePresence(next => {
    realtimeRef.current = next;
    const ready = next.status === 'connected';
    setRealtimeReady(ready);
    setRealtimeFailed(next.status === 'error' || next.status === 'closed');
    if (ready && next.online !== null) {
      setPresence(prev => ({
        memberOnline: prev?.memberOnline ?? null,
        memberConnections: next.online as number,
        active: prev?.active ?? 0,
        sampledAt: next.updatedAt ?? prev?.sampledAt ?? new Date().toISOString(),
        error: false,
      }));
    }
  }), []);

  // 游客在线只订阅、不上报：总览自身的连接不计入游客数。
  useEffect(() => subscribeGuestPresence(next => {
    setGuestPresence(next);
  }), []);

  // Realtime 不可用时回退到原有服务端活动窗口统计；Realtime 正常时仍更新 30 分钟活跃账号数。
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const refreshPresence = async () => {
      if (!alive || document.visibilityState !== 'visible' || inFlight) return;
      inFlight = true;
      try {
        const { data, error } = await supabase.rpc('admin_presence_summary');
        if (!alive) return;
        if (error || !data) {
          if (realtimeRef.current.status !== 'connected') {
            setPresence(prev => prev
              ? { ...prev, error: true }
              : { memberOnline: null, memberConnections: null, active: 0, sampledAt: '', error: true });
          }
          return;
        }
        const summary = data && typeof data === 'object' && !Array.isArray(data)
          ? data as Record<string, unknown>
          : {};
        const onlineCount = typeof summary.online_count === 'number' ? summary.online_count : 0;
        const activeCount = typeof summary.active_count === 'number' ? summary.active_count : 0;
        const sampledAt = typeof summary.sampled_at === 'string' ? summary.sampled_at : new Date().toISOString();
        const live = realtimeRef.current;
        setPresence(prev => ({
          // 头条始终是去重后的登录人数；实时连接数只作辅助口径，不再覆盖它。
          memberOnline: onlineCount,
          memberConnections: live.status === 'connected' ? live.online : (prev?.memberConnections ?? null),
          active: activeCount,
          sampledAt: live.status === 'connected' ? (live.updatedAt ?? prev?.sampledAt ?? sampledAt) : sampledAt,
          error: false,
        }));
      } finally {
        inFlight = false;
      }
    };
    void refreshPresence();
    const timer = window.setInterval(() => { void refreshPresence(); }, 15 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshPresence(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const since30 = new Date(Date.now() - 30 * 864e5).toISOString();
        const [m, p, c, ph, r, nm, pr, por, phr, pd, pdr, qLove, qSong, qGame, qReport, qFeedback, qBoard, qAppVer] = await Promise.all([
          supabase.from('profiles').select('id', { count: 'exact', head: true }),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('section', 'feed').is('deleted_at', null),
          supabase.from('comments').select('id', { count: 'exact', head: true }).is('deleted_at', null),
          supabase.from('album_photos').select('id', { count: 'exact', head: true }),
          supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('profiles').select('id, display_name, username, created_at')
            .order('created_at', { ascending: false }).limit(5),
          supabase.from('profiles').select('created_at').gte('created_at', since30),
          supabase.from('posts').select('created_at').eq('section', 'feed').gte('created_at', since30).is('deleted_at', null),
          supabase.from('album_photos').select('created_at').gte('created_at', since30),
          supabase.from('posts').select('id', { count: 'exact', head: true }).eq('section', 'daily').is('deleted_at', null),
          supabase.from('posts').select('created_at').eq('section', 'daily').gte('created_at', since30).is('deleted_at', null),
          // STEP 3: guide-checklist inputs (same five queues TodoCenter reads).
          supabase.from('love_wall_posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('song_posts').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('game_profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
          supabase.from('feedbacks').select('id', { count: 'exact', head: true }).eq('status', 'open'),
          supabase.from('board_messages').select('id', { count: 'exact', head: true }).eq('is_admin_msg', true).is('deleted_at', null),
          supabase.from('site_settings').select('value').eq('key', 'admin_app_version_name').maybeSingle(),
        ]);
        const critical = [m, p, c, ph, r, nm, pr, por, phr, pd, pdr];
        if (critical.some(result => result.error)) throw new Error('部分核心统计读取失败，请检查权限或网络后重试。');
        /* STEP 3: guide "done" is computed from live data, never hard-coded.
           - 成员与权限： at least one member has joined (members ≥ 1, checked at render)
           - 内容审核： all five moderation queues are empty (0 pending/open)
           - 发布公告： at least one admin announcement exists (board_messages,
             is_admin_msg, not deleted)
           - 应用管理： the admin-app version is configured (site_settings
             admin_app_version_name non-empty — the same key appCenter reads)
           A failed guide query counts as not done; it never fails the page. */
        const guide = {
          queuesClear: [qLove, qSong, qGame, qReport, qFeedback].every(q => !q.error && (q.count ?? 0) === 0),
          board: !qBoard.error && (qBoard.count ?? 0) > 0,
          appVersion: !qAppVer.error && Boolean((qAppVer.data as any)?.value?.trim()),
        };
        const week = new Date(Date.now() - 7 * 864e5).toISOString();
        const { count: new7, error: new7Error } = await supabase.from('profiles')
          .select('id', { count: 'exact', head: true }).gte('created_at', week);
        if (new7Error) throw new Error('近 7 天新增成员统计读取失败，请重试。');
        const { data: logs, error: logsError } = await supabase.from('admin_audit_logs')
          .select('id, action, created_at').order('created_at', { ascending: false }).limit(5);
        const t0 = Date.now();
        const { error: pingErr } = await supabase.from('profiles').select('id', { head: true }).limit(1);
        const dPro = bucket30((pr.data ?? []) as any[]);
        const dPost = bucket30((por.data ?? []) as any[]);
        const dPhoto = bucket30((phr.data ?? []) as any[]);
        const dDailyPost = bucket30((pdr.data ?? []) as any[]);
        let acc = (m.count ?? 0) - dPro.reduce((a, b) => a + b, 0);
        const cum = dPro.map(v => (acc += v));
        if (!active) return;
        setSt({
          loadedAt: new Date().toISOString(),
          members: m.count ?? 0, posts: p.count ?? 0, dailyPosts: pd.count ?? 0, comments: c.count ?? 0,
          photos: ph.count ?? 0, pendingReports: r.count ?? 0, new7: new7 ?? 0,
          newMembers: nm.data ?? [], recentLogs: logs ?? [], logsError: Boolean(logsError),
          dbOk: !pingErr, dbMs: Date.now() - t0,
          dPro, dPost, dDailyPost, dPhoto, cum, guide,
        });
      } catch (e) { if (active) setMsg('总览加载失败：' + adminErrorMessage(e)); }
    })();
    return () => { active = false; };
  }, [refreshSeq]);

  // 统一待办计数：与审核中心汇总行共用 admin_todo_counts，刷新总览时一并刷新。
  useEffect(() => {
    let alive = true;
    supabase.rpc('admin_todo_counts').then(({ data, error }) => {
      if (!alive) return;
      if (!error && data && typeof data === 'object') setTodo(data as Record<string, number>);
    });
    return () => { alive = false; };
  }, [refreshSeq]);
  useEffect(() => {
    if (st) return;
    const timer = window.setTimeout(() => setLoadTimedOut(true), 12000);
    return () => window.clearTimeout(timer);
  }, [st, refreshSeq]);
  if (!st && !loadTimedOut) return <div className="admin-pro-overview-loading" role="status"><span className="admin-pro-overview-pulse" />正在整理总览数据…</div>;
  if (!st) return <div className="admin-pro-overview-timeout"><strong>总览数据暂时没有响应</strong><p>后台其他功能仍可使用。请检查网络后重试。</p><button type="button" onClick={() => { setLoadTimedOut(false); setRefreshSeq(value => value + 1); }}>重新加载</button></div>;
  const refreshOverview = () => {
    setSt(null);
    setLoadTimedOut(false);
    setRefreshSeq(value => value + 1);
  };
  /* 30 天趋势横轴：近 30 天逐日 M-D 标签，AreaChart 只取其中 4 个刻度显示。 */
  const trendLabels = (st.dPro as number[]).map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (29 - i));
    return `${d.getMonth() + 1}-${d.getDate()}`;
  });
  const statDeltas: Record<string, number | null> = {
    '注册成员': deltaPctFor(st.dPro as number[]),
    '社区动态': deltaPctFor(st.dPost as number[]),
    '日常帖子': deltaPctFor(st.dDailyPost as number[]),
    '相册照片': deltaPctFor(st.dPhoto as number[]),
  };
  const statSubText: Record<string, string> = {
    '注册成员': `近 7 天新增 +${st.new7}`,
    '社区动态': st.posts === 0 ? '暂无新动态' : '持续更新中',
    '日常帖子': st.dailyPosts === 0 ? '暂无日常' : '持续更新中',
    '相册照片': st.photos === 0 ? '暂无新照片' : '持续更新中',
  };
  const stats: [string, number, number[], string, string, 'bars' | 'area'][] = [
    ['注册成员', st.members, st.cum, trendTone(st.cum, true), '人', 'bars'],
    ['社区动态', st.posts, st.dPost, trendTone(st.dPost), '篇', 'area'],
    ['日常帖子', st.dailyPosts, st.dDailyPost, trendTone(st.dDailyPost), '篇', 'area'],
    ['相册照片', st.photos, st.dPhoto, trendTone(st.dPhoto), '张', 'area'],
  ];
  /* STEP 3: guide checklist — same four entries, now with a real completion
     circle each and a progress bar on top. Progress = done / 4. */
  const guide = st.guide as { queuesClear: boolean; board: boolean; appVersion: boolean } | undefined;
  const guideItems: { key: string; title: string; desc: string; tab: string; done: boolean; super?: boolean }[] = [
    { key: 'members', title: '成员与权限', desc: '查看成员账号、角色及状态', tab: 'accounts', done: st.members >= 1, super: true },
    { key: 'moderate', title: '内容审核', desc: '处理举报与待审核内容', tab: 'moderate', done: guide?.queuesClear ?? false },
    { key: 'board', title: '发布公告', desc: '更新站点公告与通知', tab: 'board', done: guide?.board ?? false },
    { key: 'app', title: '应用管理', desc: '查看软件版本和更新说明', tab: 'appCenter', done: guide?.appVersion ?? false },
  ];
  // 超管专属入口对内容管理员隐藏，否则点后是空白页（审计 FIX-4-2）；
  // 进度按可见项算，Admin.tsx 的 switchTab 兜底还会再拦一次。
  const visibleGuideItems = guideItems.filter(item => !item.super || isSuper);
  const guideDone = visibleGuideItems.filter(i => i.done).length;
  const guidePct = visibleGuideItems.length ? Math.round((guideDone / visibleGuideItems.length) * 100) : 0;
  const recentLogs = (st.recentLogs as any[]).slice(0, 4);
  /* Pro 改版：最近活动时间线——新成员加入 + 最近管理操作按时间合并，取 6 条。 */
  const timelineItems = [
    ...(st.newMembers as any[]).map((member: any) => ({
      key: `member-${member.id}`,
      text: `${member.display_name || member.username} 加入了班级`,
      at: member.created_at as string,
    })),
    ...recentLogs.map((log: any) => ({
      key: `log-${log.id}`,
      text: `管理操作：${log.action}`,
      at: log.created_at as string,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 6);
  /* STEP 5: the trend hero number is the real 30-day new-member count —
     the sum of the 30 daily registration buckets. */
  const new30 = (st.dPro as number[]).reduce((a, b) => a + b, 0);
  const memberOnline = presence?.memberOnline ?? null;
  const memberConnections = presence?.memberConnections ?? null;
  const guestOnline = guestPresence.online;
  const guestReady = guestPresence.status === 'connected';
  const guestFailed = guestPresence.status === 'error' || guestPresence.status === 'closed';
  const guestSample = guestPresence.updatedAt ? new Date(guestPresence.updatedAt).toLocaleTimeString() : '等待首次采样';
  const lastSample = presence?.sampledAt ? new Date(presence.sampledAt).toLocaleTimeString() : '等待首次采样';
  /* Pro 重做：壳子 AdminWorkspace 已在每个页签上方渲染 AdminPageHeader
     （面包屑 管理后台 / 分组 / 总览 + 标题 + 刷新本页等操作），总览不再
     另起「欢迎回来，管理员」标题行与旧药丸——快捷入口改成一排 Pro 矩形
     按钮，运行状态改成页头下的一行简明状态，数据口径与去向都不变。
     Two honest approximations, because the admin has no dedicated
     page for them (the overseas-video system was removed, and there
     is no file-manager tab):
     - 文件管理 → 设置页 (settings): the media-upload switches live
       there (相册照片上传 / 共享媒体上传).
     - 视频管理 → 公告页 (board): the homepage banner media is
       managed there (home_banner_text/url) — the only
       admin-managed homepage media.
     超管专属的快捷入口（数据分析、文件管理）对内容管理员隐藏，否则点后是空白页
     （审计 FIX-4-2）；Admin.tsx 的 switchTab 兜底还会再拦一次。 */
  const quickActions: [string, string, boolean][] = [
    ['新任务', 'board', false],
    ['数据分析', 'analytics', true],
    ['报表分析', 'logs', false],
    ['文件管理', 'settings', true],
    ['视频管理', 'board', false],
  ];
  const visibleQuickActions = quickActions.filter(([, , sup]) => !sup || isSuper);
  const todoEntries: [string, string, string][] = todo ? ([
    ['reports', '举报', 'reviewCenter'],
    ['appeals', '申诉', 'reviewCenter'],
    ['hidden_posts', '被藏动态', 'moderate'],
    ['moderation_hits', '防护命中', 'security'],
    ['approvals', '审批', 'approvals'],
    ['contact_requests', '开盒申请', 'authorizedRequests'],
    ['feedbacks', '反馈', 'feedback'],
    ['love_pending', '表白待审', 'reviewCenter'],
    ['song_pending', '歌声待审', 'reviewCenter'],
    ['game_pending', '段位待审', 'reviewCenter'],
  ] as [string, string, string][]).filter(([key]) => (todo[key] ?? 0) > 0) : [];
  const runtimeRows: RuntimeRow[] = [
    {
      key: 'db', name: '数据库连接', sub: 'Supabase',
      updated: new Date(st.loadedAt).toLocaleTimeString(),
      response: st.dbOk ? `${st.dbMs} ms` : '—',
      status: st.dbOk ? 'healthy' : 'unhealthy', statusText: st.dbOk ? '正常' : '异常',
    },
    {
      key: 'presence', name: '在线服务', sub: 'Presence · 登录连接',
      updated: lastSample,
      response: memberConnections === null ? '—' : `${memberConnections} 个连接`,
      status: realtimeReady ? 'healthy' : realtimeFailed ? 'warning' : 'waiting',
      statusText: realtimeReady ? '在线' : realtimeFailed ? '降级' : '连接中',
    },
    {
      key: 'guest-presence', name: '游客在线', sub: 'Presence · 游客',
      updated: guestSample,
      response: guestOnline === null ? '—' : `${guestOnline} 个连接`,
      status: guestReady ? 'healthy' : guestFailed ? 'warning' : 'waiting',
      statusText: guestReady ? '在线' : guestFailed ? '降级' : '连接中',
    },
    {
      key: 'reports', name: '举报队列', sub: '内容审核',
      updated: new Date(st.loadedAt).toLocaleTimeString(),
      response: `${st.pendingReports} 条`,
      status: st.pendingReports > 0 ? 'warning' : 'healthy',
      statusText: st.pendingReports > 0 ? '待处理' : '正常',
    },
  ];
  return (
    <div className="admin-pro-overview">
      {/* 状态行：旧状态条的信息（运行/在线/延迟）改成页头下的一行简明状态，
          刷新保留；详情仍在底部的实时运行表里。 */}
      <motion.div className="admin-pro-overview-meta" role="status" aria-label="站点运行状态" {...riseProps(reduce, 0)}>
        <span>数据更新于 {new Date(st.loadedAt).toLocaleTimeString()}</span>
        <span className={st.dbOk ? 'is-ok' : 'is-bad'}><i aria-hidden="true" />{st.dbOk ? '运行正常' : '连接异常'}</span>
        <span>当前在线（登录） <strong>{memberOnline === null ? '—' : memberOnline}</strong><small>5 分钟去重人数</small></span>
        <span>游客在线 <strong>{guestOnline === null ? '—' : guestOnline}</strong><small>{guestReady ? '实时连接' : guestFailed ? '备用统计' : '等待连接'}</small></span>
        <span>数据库延迟 <strong>{st.dbOk ? `${st.dbMs} ms` : '异常'}</strong></span>
        <button className="mini ghost" type="button" onClick={refreshOverview}>刷新数据</button>
      </motion.div>
      <motion.div className="admin-pro-overview-actions" aria-label="总览快捷入口" {...riseProps(reduce, 0.02)}>
        {visibleQuickActions.map(([label, tab], i, arr) => (
          <motion.button key={label} type="button" className={i === arr.length - 1 ? 'is-primary' : undefined} onClick={() => go(tab)} {...tapProps(reduce)}>{label}</motion.button>
        ))}
      </motion.div>

      {/* Pro 改版：指标卡（数值 + 环比箭头 + 迷你趋势线），数据与原来同一组 30 天聚合。 */}
      <section className="admin-pro-stat-grid" aria-label="核心数据">
        {stats.map(([label, value, trend, color, unit], index) => {
          const pct = statDeltas[label];
          return (
            <motion.div key={label} {...riseProps(reduce, 0.08 + index * 0.05)}>
              <AdminStatCard
                label={label}
                value={<DotDigits value={value} size="lg" label={`${label} ${value}${unit}`} />}
                unit={unit}
                deltaPct={pct}
                deltaLabel={pct === null ? statSubText[label] : `较上 7 天 ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% · ${statSubText[label]}`}
                spark={trend}
                sparkColor={color}
              />
            </motion.div>
          );
        })}
      </section>

      {/* Pro Analysis 版式：趋势图（2/3）+ 客户端分布（1/3），窄屏转单列。 */}
      <div className="admin-pro-panel-grid admin-pro-overview-trend-grid">
        <motion.section className="admin-pro-panel" {...riseProps(reduce, 0.14)}>
          <div className="admin-pro-panel-head">
            <div><h3 className="admin-pro-panel-title">30天运营趋势</h3><p className="admin-pro-panel-sub">成员注册每日变化</p></div>
            <span className="admin-pro-panel-count">近 30 天</span>
          </div>
          <div className="admin-pro-trend-hero">
            <strong><DotDigits value={new30} size="lg" label={`近 30 天新增成员 ${new30}`} /></strong>
            <span>近 30 天新增成员</span>
          </div>
          <AreaChart
            labels={trendLabels}
            series={[{ key: 'members', label: '每日新增成员', color: '#ec4899', values: st.dPro as number[] }]}
            ariaLabel="近 30 天每日新增成员趋势"
          />
        </motion.section>
        <ClientStatsCard />
      </div>

      {/* 待办汇总（admin_todo_counts）+ 入门指南，并排两栏，窄屏转单列。 */}
      <div className="admin-pro-panel-grid">
        {todo && (
          <motion.section className="admin-pro-panel" aria-label="待办汇总" {...riseProps(reduce, 0.18)}>
            <div className="admin-pro-panel-head">
              <div><h3 className="admin-pro-panel-title">待办</h3><p className="admin-pro-panel-sub">{todo.total > 0 ? `共 ${todo.total} 件需要处理` : '队列已清，暂无待办'}</p></div>
            </div>
            {todo.total > 0 ? (
              <HBarList
                ariaLabel="待办分布"
                items={todoEntries.map(([key, label, tab]) => ({ key, label, value: todo[key] ?? 0, onClick: () => go(tab) }))}
              />
            ) : (
              <p className="admin-pro-empty">队列已清，暂无待办</p>
            )}
          </motion.section>
        )}
        <motion.section className="admin-pro-panel" {...riseProps(reduce, 0.22)}>
          <div className="admin-pro-panel-head">
            <div><h3 className="admin-pro-panel-title">入门指南</h3><p className="admin-pro-panel-sub">常用管理入口</p></div>
            <span className="admin-pro-panel-count">已完成 {guideDone}/{visibleGuideItems.length}</span>
          </div>
          <div
            className="admin-pro-guide-progress"
            role="progressbar"
            aria-valuenow={guidePct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="入门指南完成进度"
          >
            <div className="admin-pro-guide-progress-track"><motion.i
              initial={reduce ? false : { width: 0 }} animate={{ width: `${guidePct}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }} /></div>
          </div>
          <div className="admin-pro-guide-list">
            {visibleGuideItems.map(item => (
              <motion.button key={item.key} type="button" className="admin-pro-guide-row" onClick={() => go(item.tab)} {...tapProps(reduce)}>
                <motion.span className={['admin-pro-guide-check', item.done ? 'is-done' : ''].join(' ')} aria-hidden="true"
                  initial={reduce || !item.done ? false : { scale: 0 }} animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 480, damping: 24 }}>{item.done ? '✓' : ''}</motion.span>
                <span className="admin-pro-guide-copy"><strong>{item.title}</strong><small>{item.desc}</small></span>
                <span className="admin-pro-guide-arrow" aria-hidden="true">↗</span>
              </motion.button>
            ))}
          </div>
        </motion.section>
      </div>

      <CrossSiteSection />

      <AnomalyAlertsCard go={go} todo={todo} />

      <div className="admin-pro-overview-trio">
        <motion.section className="admin-pro-panel" aria-label="待处理任务" {...riseProps(reduce, 0.36)}>
          <TodoCenter go={go} />
        </motion.section>
        <motion.section className="admin-pro-panel" {...riseProps(reduce, 0.41)}>
          <div className="admin-pro-panel-head">
            <div><h3 className="admin-pro-panel-title">最近加入</h3><p className="admin-pro-panel-sub">最新注册的成员</p></div>
            <span className="admin-pro-panel-count">{st.newMembers.length} 人</span>
          </div>
          <div className="admin-pro-list">
            {(st.newMembers as any[]).map((member: any) => (
              <div key={member.id} className="admin-pro-list-row">
                <span className="admin-pro-member-avatar">{(member.display_name || member.username || '用').slice(0, 1)}</span>
                <strong>{member.display_name || member.username}</strong>
                <time>{timeAgo(member.created_at)}</time>
              </div>
            ))}
            {st.newMembers.length === 0 && <p className="admin-pro-empty">暂时还没有新成员</p>}
          </div>
        </motion.section>
        {/* Pro 改版：最近活动时间线（新成员 + 管理操作），与待办、最近加入并排三栏，窄屏转单列。 */}
        <motion.section className="admin-pro-panel" aria-label="最近活动" {...riseProps(reduce, 0.46)}>
          <div className="admin-pro-panel-head">
            <div><h3 className="admin-pro-panel-title">最近活动</h3><p className="admin-pro-panel-sub">新成员加入与管理操作时间线</p></div>
            <button type="button" className="mini ghost" onClick={() => go('logs')}>查看日志</button>
          </div>
          {timelineItems.length === 0 && <p className="admin-pro-empty">暂无最近活动</p>}
          {timelineItems.length > 0 && (
            <ol className="admin-pro-timeline">
              {timelineItems.map(item => (
                <li key={item.key}>
                  <span className="admin-pro-timeline-dot" aria-hidden="true" />
                  <span>{item.text}</span>
                  <time>{timeAgo(item.at)}</time>
                </li>
              ))}
            </ol>
          )}
        </motion.section>
      </div>

      <motion.section className="admin-pro-panel admin-pro-overview-runtime" {...riseProps(reduce, 0.51)}>
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">实时运行</h3><p className="admin-pro-panel-sub">站点关键服务与最近操作</p></div>
          <span className={['admin-pro-status-pill', realtimeReady ? 'is-healthy' : (presence?.error || realtimeFailed ? 'is-error' : 'is-waiting')].join(' ')}>
            {realtimeReady ? '实时推送' : realtimeFailed ? '备用统计' : '连接中'}
          </span>
        </div>
        <AdminProTable<RuntimeRow>
          columns={[
            {
              key: 'name', label: '名称',
              render: row => (<><strong>{row.name}</strong><br /><small style={{ color: 'rgba(0,0,0,0.65)' }}>{row.sub}</small></>),
            },
            { key: 'updated', label: '最近更新', text: row => row.updated },
            { key: 'response', label: '响应', text: row => row.response },
            {
              key: 'status', label: '状态',
              render: row => <span className={['admin-pro-status-pill', `is-${row.status}`].join(' ')}>{row.statusText}</span>,
            },
          ]}
          rows={runtimeRows}
          rowKey={row => row.key}
          emptyText="暂无运行状态"
          ariaLabel="实时运行状态"
        />
        <p className="admin-pro-panel-sub" style={{ marginTop: 8 }}>
          登录人数为 5 分钟心跳去重人数；登录实时连接数含同一账号多设备/多标签页；游客在线为未登录访客实时连接，与登录分开统计，可能含爬虫访问。
        </p>
        <div className="admin-pro-logs-head">
          <strong>最近管理操作</strong>
          <button type="button" className="mini ghost" onClick={() => go('logs')}>查看全部</button>
        </div>
        {st.logsError
          ? <p className="admin-pro-empty">审计记录读取失败</p>
          : recentLogs.length
            ? recentLogs.slice(0, 2).map((log: any) => (
              <div className="admin-pro-log-row" key={log.id}>
                <span>{log.action}</span><time>{timeAgo(log.created_at)}</time>
              </div>
            ))
            : <p className="admin-pro-empty">暂无管理操作记录</p>}
      </motion.section>
    </div>
  );
}
