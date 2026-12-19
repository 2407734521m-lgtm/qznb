import { adminErrorMessage } from '../lib/errorMessage';
import { lastSeenAt } from '../lib/lastSeen';
import { timeAgo } from '../lib/time';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import DotDigits from './admin/DotDigits';
import AdminStatCard from './admin-pro/AdminStatCard';
import AdminProTable from './admin-pro/AdminProTable';
import { AreaChart, BarChart, CHART_COLORS, DonutChart } from './admin-pro/AdminProCharts';

type Totals = {
  members: number;
  joined_members: number;
  admins: number;
  new_members_7d: number;
  new_members_30d: number;
  posts: number;
  daily_posts: number;
  comments: number;
  photos: number;
  chat_messages: number;
  love_wall_posts: number;
  song_posts: number;
  board_messages: number;
  reports: number;
  content_active_7d: number;
  content_active_30d: number;
};

type DailyPoint = {
  day: string;
  signups: number;
  posts: number;
  daily_posts: number;
  comments: number;
  photos: number;
  chat_messages: number;
  love_wall_posts: number;
  song_posts: number;
  board_messages: number;
  content_active_members: number;
  reports: number;
  feedbacks: number;
};

type AnalyticsData = {
  generated_at: string;
  days: number;
  totals: Totals;
  series: DailyPoint[];
};

// wo55-088/089/090：成员活跃度取自已有超管 RPC admin_member_accounts（011 迁移），
// 它返回每人的 last_sign_in_at 与 member_presence 心跳 presence_updated_at，
// 两者较晚者即最后活跃时间（见 src/lib/lastSeen.ts）。
// 注意：profiles 表没有 last_seen_at 列（仓库迁移与生产库 information_schema 均已
// 核对），直接 select profiles.last_seen_at 会报 42703；member_presence /
// board_reads 的直读策略又只允许读自己的一行，所以走这个已有 RPC，不放宽权限、
// 不新增迁移。无最后活跃记录的成员 last_seen_at 为 null，按不活跃计。
type MemberAccountRow = {
  id: string;
  username: string;
  display_name: string | null;
  role: string;
  // wo55-161 留存分组用：最新版 admin_member_accounts（20261108003905
  // 迁移）返回 profiles.created_at；旧版若没返回，按缺失处理、不编造。
  created_at: string | null;
  last_sign_in_at: string | null;
  presence_updated_at: string | null;
};

type MemberActivity = {
  id: string;
  username: string;
  display_name: string | null;
  role: string;
  created_at: string | null;
  last_seen_at: string | null;
};

/** 注册日期所在周的周一（UTC 日期），wo55-161 留存按注册周分组用。 */
function weekMonday(iso: string): string {
  const d = new Date(iso);
  const diff = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - diff * 86400 * 1000).toISOString().slice(0, 10);
}

/** 角色中文名，沿用 AdminAccountManagement 的口径。 */
function roleLabel(role: string) {
  return role === 'super_admin' ? '超级管理员' : role === 'admin' ? '内容管理员' : '成员';
}

/** 近 7 天合计 vs 再往前 7 天合计的环比；上期为 0 时不编造，返回 null。 */
function deltaPctFor(values: number[]): number | null {
  if (values.length < 14) return null;
  const prev = values.slice(-14, -7).reduce((a, b) => a + b, 0);
  if (prev === 0) return null;
  const last = values.slice(-7).reduce((a, b) => a + b, 0);
  return ((last - prev) / prev) * 100;
}

const countItems: Array<[keyof Totals, string]> = [
  ['posts', '社区动态'],
  ['daily_posts', '日常帖子'],
  ['comments', '评论'],
  ['photos', '相册照片'],
  ['chat_messages', '聊天消息'],
  ['love_wall_posts', '表白墙内容'],
  ['song_posts', '歌声墙内容'],
  ['board_messages', '普通留言'],
  ['reports', '累计举报'],
];

/**
 * 数据分析（仅超管；Admin.tsx 已按角色门控）。
 * 版式借 Ant Design Pro Analysis 页：顶部 4 指标卡 + 中部大趋势图 +
 * 下部占比图与排行表并排；图表借 recharts 的折线/面积/柱状/环形版式，
 * 用纯 SVG 手写（不装 recharts），配色改 Ant Design Pro 原版浅色。
 * 数据全部来自只读聚合 admin_analytics_overview，不新增表。
 */
export default function AdminAnalyticsCenter({ setMsg }: { setMsg: (message: string) => void }) {
  const [days, setDays] = useState(30);
  // wo55-181：趋势图区间切换（近 7 天 / 近 30 天），默认近 30 天；
  // 只对趋势图做前端切片，不改 days（RPC 区间）与周报/环比等其他卡片口径。
  // wo55-253：再加「近 90 天」选项；slice(-90) 取不到 90 天时按实际返回
  // 天数显示，并在区间切换行注明实际天数，不编造。
  const [trendDays, setTrendDays] = useState<7 | 30 | 90>(30);
  // wo55-295 活跃 Top 榜统计窗口切换（近 7 天 / 近 30 天；默认近 7 天）：
  // 只切榜单的统计窗口与文案/数据来源说明，不改 wo55-088/089 的活跃口径
  // （最后活跃时间 = 登录与心跳两者较晚者）与沉寂提醒；窗口内无活跃成员时
  // 榜单写「未统计」，不编造。导出 CSV 与榜单同窗口。
  const [topWindow, setTopWindow] = useState<7 | 30>(7);
  // wo55-203 上次刷新时间：看板顶部的「刷新数据」按钮（重新拉取全部看板数据）
  // 已存在，本项补「上次刷新」的本机时间，让管理员知道当前数字的新鲜程度；
  // 与 RPC 返回的 generated_at（服务端生成时间）不同，这里记的是本机上一次
  // 刷新完成的时间；尚未刷新过时写「尚未刷新」，不编造。
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  // wo55-204 趋势图指标显隐开关：举报 / 反馈 / 累计注册三条线可单独开关，只改
  // 前端展示，不改 RPC 与数据口径；关掉的线不画，整张图都关掉时显示提示文案。
  const [trendVisible, setTrendVisible] = useState({ reports: true, feedbacks: true, members: true });
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // wo55-088/089/090：成员活跃度数据（与趋势数据相互独立，失败不影响趋势图）。
  const [activity, setActivity] = useState<MemberActivity[] | null>(null);
  const [activityError, setActivityError] = useState('');
  // wo55-109/110/111：本周周报文本（只读展示；由下方 buildWeeklyReport 按已有
  // series 生成，不新增 RPC、不编造数字，取不到的项写「未统计」）。
  const [weeklyReport, setWeeklyReport] = useState<string | null>(null);
  // wo55-232：今日日报文本（只读展示；由下方 buildDailyReport 按已有
  // totals/series/审核量结论/留存简表生成，不新增 RPC、不编造数字，
  // 取不到的项写「未统计」）。
  const [dailyReport, setDailyReport] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data: result, error: rpcError } = await supabase.rpc('admin_analytics_overview', { p_days: days });
    if (rpcError) {
      setError(adminErrorMessage(rpcError));
      setData(null);
      setMsg('数据分析读取失败：' + adminErrorMessage(rpcError));
    } else {
      setData(result as AnalyticsData);
    }
    // wo55-088/089/090：成员活跃度走已有超管 RPC admin_member_accounts，
    // 用 lib/lastSeen.ts 的 lastSeenAt 取登录时间与心跳两者较晚者。
    const { data: accounts, error: accountsError } = await supabase.rpc('admin_member_accounts');
    if (accountsError) {
      setActivityError(adminErrorMessage(accountsError));
      setActivity(null);
    } else {
      setActivityError('');
      setActivity(((accounts ?? []) as MemberAccountRow[]).map(row => ({
        id: row.id,
        username: row.username,
        display_name: row.display_name,
        role: row.role,
        created_at: row.created_at ?? null,
        last_seen_at: lastSeenAt(row),
      })));
    }
    setLoading(false);
    // wo55-203：无论成功失败，本次刷新完成即记时间（只记时间，不改数据口径）。
    setLastRefreshedAt(new Date().toISOString());
  }, [days, setMsg]);

  useEffect(() => { void load(); }, [load]);

  const totals = data?.totals;
  const series = data?.series ?? [];
  const contentTotals = useMemo(
    () => series.map(item => item.posts + item.comments + item.photos + item.chat_messages),
    [series],
  );
  const signupDelta = useMemo(() => deltaPctFor(series.map(item => item.signups)), [series]);
  const contentDelta = useMemo(() => deltaPctFor(contentTotals), [series]);
  const activeDelta = useMemo(() => deltaPctFor(series.map(item => item.content_active_members)), [series]);
  const recentDays = useMemo(() => series.slice(-7).reverse(), [series]);

  // wo55-181：趋势图前端切片（只切趋势图；指标卡、周环比、周报、
  // 最近 7 天明细表仍用完整 series，不动口径）。区间比当前 RPC 区间
  // 长时 slice(-n) 取全部已有天数，不编造。
  const trendSeries = useMemo(() => series.slice(-trendDays), [series, trendDays]);
  const trendLabels = useMemo(
    () => trendSeries.map(item => new Date(item.day).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })),
    [trendSeries],
  );
  const trendContentTotals = useMemo(
    () => trendSeries.map(item => item.posts + item.comments + item.photos + item.chat_messages),
    [trendSeries],
  );

  // wo55-063：累计注册成员曲线（不新增后端字段）。区间末日 = 当前注册总数，
  // 往前按每日新增倒推；区间开始前的注册数不拆日，只进基数。
  const cumulativeMembers = useMemo(() => {
    if (!totals) return [];
    const out = new Array<number>(series.length);
    let after = 0;
    for (let i = series.length - 1; i >= 0; i--) {
      out[i] = totals.members - after;
      after += series[i].signups;
    }
    return out;
  }, [series, totals]);

  // wo55-181：累计注册曲线的趋势图切片（与 trendSeries 同区间取尾段）。
  const trendCumulative = useMemo(() => cumulativeMembers.slice(-trendDays), [cumulativeMembers, trendDays]);

  // wo55-144 审核量异常波动提醒：最近 1 天举报+反馈数，对比前 7 天日均
  // （不含今天）；超过 2 倍才提醒，低于平时无需提醒。series 不足 8 天或
  // 取不到数时返回 null、不显示、不编造。
  const reviewSpike = useMemo(() => {
    if (series.length < 8) return null;
    const today = series[series.length - 1];
    const todayCount = (today.reports ?? 0) + (today.feedbacks ?? 0);
    const prevTotal = series.slice(-8, -1).reduce((sum, item) => sum + (item.reports ?? 0) + (item.feedbacks ?? 0), 0);
    const avg = prevTotal / 7;
    if (!(todayCount > avg * 2)) return null;
    return { today: todayCount, avg };
  }, [series]);

  // wo55-088/089/090：由最后活跃时间推导活跃/沉寂统计。窗口按自然日历时间算；
  // last_seen_at 为 null（从未活跃）按不活跃计，沉寂榜里排最前。
  const activityStats = useMemo(() => {
    if (!activity) return null;
    const now = Date.now();
    const seen = activity.map(member => ({
      ...member,
      seenMs: member.last_seen_at ? Date.parse(member.last_seen_at) : NaN,
    }));
    const isActiveWithin = (member: (typeof seen)[number], days: number) =>
      Number.isFinite(member.seenMs) && now - member.seenMs <= days * 86400 * 1000;
    const topActive = seen
      .filter(member => Number.isFinite(member.seenMs))
      .sort((a, b) => b.seenMs - a.seenMs)
      .slice(0, 10)
      .map((member, index) => ({ ...member, rank: index + 1 }));
    // wo55-295：按统计窗口取活跃 Top 榜——窗口内有活跃记录的成员，按最后
    // 活跃时间倒序取前 10 名（与 wo55-089 同口径，只多一道窗口过滤）。
    const topActiveIn = (days: number) => seen
      .filter(member => isActiveWithin(member, days))
      .sort((a, b) => b.seenMs - a.seenMs)
      .slice(0, 10)
      .map((member, index) => ({ ...member, rank: index + 1 }));
    const dormant = seen
      .filter(member => !isActiveWithin(member, 30))
      .sort((a, b) => (Number.isFinite(a.seenMs) ? a.seenMs : 0) - (Number.isFinite(b.seenMs) ? b.seenMs : 0));
    return {
      total: activity.length,
      active7d: seen.filter(member => isActiveWithin(member, 7)).length,
      active30d: seen.filter(member => isActiveWithin(member, 30)).length,
      dormantCount: dormant.length,
      dormantTop: dormant.slice(0, 10),
      // wo55-262 通知沉寂成员用全量沉寂名单（不只榜上前 10 名）。
      dormantAll: dormant,
      topActive,
      // wo55-295：分窗口的活跃 Top 榜（近 7 天 / 近 30 天）。
      topActive7: topActiveIn(7),
      topActive30: topActiveIn(30),
    };
  }, [activity]);

  // wo55-327：成员活跃度分档。复用上面同一份 activity（超管 RPC
  // admin_member_accounts 的最后活跃时间，登录与心跳两者较晚者；与成员
  // 管理 wo55-244 的分档口径一致：7 天内 / 8–30 天 / 超 30 天 / 从未上线）。
  // 四档互斥且之和 = 总成员数；last_seen_at 为 null 的成员计入「从未上线」。
  // activity 取不到（RPC 失败）时返回 null，展示层各档写「未统计」，不编造。
  const activityBuckets = useMemo(() => {
    if (!activity) return null;
    const now = Date.now();
    const buckets = { within7: 0, days8to30: 0, over30: 0, never: 0 };
    activity.forEach(member => {
      const ms = member.last_seen_at ? Date.parse(member.last_seen_at) : NaN;
      if (!Number.isFinite(ms)) { buckets.never += 1; return; }
      const age = now - ms;
      if (age <= 7 * 86400 * 1000) buckets.within7 += 1;
      else if (age <= 30 * 86400 * 1000) buckets.days8to30 += 1;
      else buckets.over30 += 1;
    });
    return { ...buckets, total: activity.length };
  }, [activity]);

  // wo55-160：周环比卡。本周 = series 最后 7 天求和，上周 = 再往前 7 天
  // 求和（复用同一份 series，不再调 RPC）；审核提交量 = 举报 + 反馈提交数，
  // 接口没有「已处理审核数」，不编造。区间不足 14 天时上周对比写「未统计」。
  const weekOverWeek = useMemo(() => {
    if (series.length < 7) return null;
    const last7 = series.slice(-7);
    const prev7 = series.length >= 14 ? series.slice(-14, -7) : null;
    const sum = (items: DailyPoint[], get: (item: DailyPoint) => number) =>
      items.reduce((acc, item) => acc + get(item), 0);
    const build = (label: string, get: (item: DailyPoint) => number, invert: boolean) => {
      const current = sum(last7, get);
      const prev = prev7 ? sum(prev7, get) : null;
      const diff = prev === null ? null : current - prev;
      const pct = prev === null || prev === 0 || diff === null ? null : (diff / prev) * 100;
      return { label, current, prev, diff, pct, invert, spark: last7.map(get) };
    };
    return [
      build('新增成员', item => item.signups, false),
      build('新增动态', item => item.posts, false),
      build('新增举报', item => item.reports ?? 0, true),
      build('新增反馈', item => item.feedbacks ?? 0, true),
      build('审核提交量', item => (item.reports ?? 0) + (item.feedbacks ?? 0), true),
    ];
  }, [series]);

  // wo55-161：成员留存简表。admin_member_accounts 返回注册日期 created_at
  // 与最后活跃时间（登录与心跳两者较晚者），按注册周分组算留存；活跃口径
  // 与 wo55-088/089/090 一致（近 7/30 天内有活跃记录），但这里按注册周
  // 分组，不与活跃 Top 榜、沉寂提醒重复。注册日期缺失的成员不进分组、只计数说明。
  const retentionCohorts = useMemo(() => {
    if (!activity) return null;
    const withCreated = activity.filter(member => member.created_at);
    const missingCreated = activity.length - withCreated.length;
    const groups = new Map<string, MemberActivity[]>();
    withCreated.forEach(member => {
      const week = weekMonday(member.created_at as string);
      const list = groups.get(week) ?? [];
      list.push(member);
      groups.set(week, list);
    });
    const now = Date.now();
    const cohorts = [...groups.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 8)
      .map(([weekStart, members]) => {
        const activeWithin = (days: number) => members.filter(member =>
          member.last_seen_at && now - Date.parse(member.last_seen_at) <= days * 86400 * 1000).length;
        const active7 = activeWithin(7);
        const active30 = activeWithin(30);
        return {
          weekStart,
          total: members.length,
          active7,
          active30,
          rate7: members.length ? (active7 / members.length) * 100 : 0,
          rate30: members.length ? (active30 / members.length) * 100 : 0,
        };
      });
    return { cohorts, missingCreated };
  }, [activity]);

  // wo55-254：今日待办数。口径复用已有审核数据：series 末日（今日）的
  // 举报 + 反馈提交数，即今日新增待审核提交；看板没有待办积压数接口，
  // 不编造积压数。series 为空时取不到，卡片写「未统计」。点卡片跳审核
  // 中心（reviewCenter）待办，跳法同 wo55-090 的 goToMembers。
  const todayPending = useMemo(() => {
    if (!series.length) return null;
    const today = series[series.length - 1];
    return (today.reports ?? 0) + (today.feedbacks ?? 0);
  }, [series]);
  const todayPendingSpark = useMemo(
    () => series.map(item => (item.reports ?? 0) + (item.feedbacks ?? 0)),
    [series],
  );

  // wo55-309：今日新增成员。口径复用已有 series：末日（今日）的 signups；
  // series 为空时取不到，卡片写「未统计」。点卡片跳成员管理页签，跳法
  // 同 wo55-254 的 goToReviewCenter（页签进 URL + popstate）。
  const todaySignups = useMemo(() => {
    if (!series.length) return null;
    return series[series.length - 1].signups;
  }, [series]);

  // wo55-310：近 30 天日均新增成员。series 最后 30 天 signups 求和 /
  // 实际天数（series 不足 30 天时按实际天数算，不补零、不编造）；
  // series 为空时取不到，写「未统计」。
  const avgDailySignups30d = useMemo(() => {
    if (!series.length) return null;
    const last30 = series.slice(-30);
    const total = last30.reduce((sum, item) => sum + item.signups, 0);
    return total / last30.length;
  }, [series]);

  function goToReviewCenter() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'reviewCenter');
      window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0 });
    } catch { /* URL 写入失败不影响当前页 */ }
  }

  // wo55-090：跳到成员管理（accounts）页签。Admin.tsx 的 switchTab 是唯一切页点，
  // 但它只作为 go prop 传给部分中心页，本组件没收到；这里沿用站内已有的“页签进 URL”
  // 机制（Admin.tsx 初次读 ?tab=、监听 popstate 切页），写 URL 后派发 popstate
  // 触发切页，不改 Admin.tsx、不新增路由。
  function goToMembers() {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'accounts');
      window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0 });
    } catch { /* URL 写入失败不影响当前页 */ }
  }

  // wo55-262 沉寂成员提醒加「发通知」按钮：复用 wo55-133 的 handoff 机制——
  // 把沉寂成员 id 写进本机键 qznb-admin-notify-recipients，跳到通知中心
  // 页签；通知中心挂载时读到即预填收件人并打开发送表单（只取仍在班的
  // 成员、最多 100 位）。不发明新的跨页签通信方式；切页沿用 wo55-090
  // 的「页签进 URL + popstate」机制。
  function notifyDormantMembers() {
    if (!activityStats || !activityStats.dormantAll.length) {
      setMsg('当前没有沉寂成员（30 天未活跃，含从未活跃），无需通知。');
      return;
    }
    const ids = activityStats.dormantAll.map(member => member.id);
    try {
      localStorage.setItem('qznb-admin-notify-recipients', JSON.stringify(ids));
    } catch {
      setMsg('本机存储不可用，无法把收件人带到通知中心。');
      return;
    }
    setMsg(`已选 ${ids.length} 位沉寂成员，正在打开通知中心填写通知（只带入仍在班的成员）。`);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'notifications');
      window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0 });
    } catch {
      setMsg(`已选 ${ids.length} 位沉寂成员收件人，请手动打开通知中心发送。`);
    }
  }

  // wo55-268 看板活跃 Top 10 导出 CSV：复用已加载的 activityStats.topActive
  //（wo55-089），列与榜单展示一致（排名/成员/用户名/角色/最后活跃）；
  // 无数据时按钮禁用（按钮处）并提示，不编造；写法沿用 wo55-182 的
  // exportRetentionCsv。
  // wo55-295：导出与榜单同统计窗口（近 7 天 / 近 30 天），文件名与提示带窗口。
  function exportTopActiveCsv() {
    if (!activityStats) {
      setMsg('暂无活跃记录可导出。');
      return;
    }
    const windowedTopActive = topWindow === 7 ? activityStats.topActive7 : activityStats.topActive30;
    if (!windowedTopActive.length) {
      setMsg(`近 ${topWindow} 天内暂无活跃记录可导出（未统计）。`);
      return;
    }
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['排名', '成员', '用户名', '角色', '最后活跃'].map(csvCell).join(','),
      ...windowedTopActive.map(member => [
        String(member.rank),
        member.display_name || member.username,
        member.username,
        roleLabel(member.role),
        member.last_seen_at ? timeAgo(member.last_seen_at) : '从未活跃',
      ].map(csvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `活跃成员Top10-近${topWindow}天-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg(`已导出活跃 Top 10 CSV（近 ${topWindow} 天，共 ${windowedTopActive.length} 名）。`);
  }

  // wo55-109/111：本周周报。口径：本周 = series 最后 7 天求和；上周 =
  // 再往前 7 天求和（复用同一份 series，不再调 RPC）。RPC 只返回举报与
  // 反馈的每日提交数，没有「已处理审核数」，该项写「未统计」不编造；
  // 内容活跃成员是去重人数，不能按日求和，取 totals.content_active_7d，
  // 上周对比同样无法从日明细还原，写「未统计」。series 不足 14 天时
  // （如当前选了 7 天区间）上周对比整体写「未统计」。
  function buildWeeklyReport() {
    if (!series.length || !totals) return;
    const last7 = series.slice(-7);
    const prev7 = series.length >= 14 ? series.slice(-14, -7) : null;
    const sum = (items: DailyPoint[], get: (item: DailyPoint) => number) =>
      items.reduce((acc, item) => acc + get(item), 0);
    const fmtDate = (day: string) => day.slice(0, 10);
    const compareLine = (label: string, thisWeek: number, prevWeek: number | null) => {
      if (prevWeek === null) return `- ${label}：本周 ${thisWeek} · 上周对比未统计`;
      const diff = thisWeek - prevWeek;
      const pctText = prevWeek === 0
        ? '上周为 0，无法计算百分比'
        : `${((diff / prevWeek) * 100) >= 0 ? '+' : ''}${((diff / prevWeek) * 100).toFixed(1)}%`;
      return `- ${label}：本周 ${thisWeek} · 上周 ${prevWeek} · 变化 ${diff >= 0 ? '+' : ''}${diff}（${pctText}）`;
    };
    const newMembers = sum(last7, item => item.signups);
    const newPosts = sum(last7, item => item.posts);
    const newReports = sum(last7, item => item.reports ?? 0);
    const newFeedbacks = sum(last7, item => item.feedbacks ?? 0);
    const prev = prev7
      ? {
          members: sum(prev7, item => item.signups),
          posts: sum(prev7, item => item.posts),
          reports: sum(prev7, item => item.reports ?? 0),
          feedbacks: sum(prev7, item => item.feedbacks ?? 0),
        }
      : null;
    const lines = [
      '# 本周周报（Class Memory 数据分析）',
      '',
      `统计区间：${fmtDate(last7[0].day)} 至 ${fmtDate(last7[last7.length - 1].day)}（近 7 天）`,
      `生成时间：${new Date().toLocaleString()}`,
      '',
      '## 本周关键数',
      `- 新增成员：${newMembers} 人`,
      `- 新增动态：${newPosts} 条`,
      `- 新增举报：${newReports} 条`,
      `- 新增反馈：${newFeedbacks} 条`,
      `- 本周内容活跃成员：${totals.content_active_7d} 人（去重人数）`,
      '- 已处理审核数：未统计（数据分析接口只返回举报与反馈的提交数，未提供已处理审核数）',
      '',
      '## 本周 vs 上周',
    ];
    if (!prev) {
      lines.push('上周对比未统计：当前统计区间不足 14 天，请切换到 14 天及以上区间后重新生成。');
    } else {
      lines.push(
        compareLine('新增成员', newMembers, prev.members),
        compareLine('新增动态', newPosts, prev.posts),
        compareLine('新增举报', newReports, prev.reports),
        compareLine('新增反馈', newFeedbacks, prev.feedbacks),
        '- 内容活跃成员：上周对比未统计（去重人数无法从每日明细还原）',
        '- 已处理审核数：未统计（数据分析接口未提供已处理审核数）',
      );
    }
    lines.push('', '口径：新增成员/动态/举报/反馈按每日创建时间求和；内容活跃成员按当日有发布、评论、上传或发送消息的不同账号去重，不是登录人数。');
    setWeeklyReport(lines.join('\n'));
  }

  // wo55-110：复制周报（剪贴板不可用时用临时文本域兜底，照 AdminNotificationCenter 的 wo55-018 写法）。
  async function copyWeeklyReport() {
    if (!weeklyReport) return;
    try {
      await navigator.clipboard.writeText(weeklyReport);
      setMsg('已复制本周周报。');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = weeklyReport;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setMsg('已复制本周周报。');
      } catch {
        setMsg('复制失败：当前浏览器不允许访问剪贴板，请手动复制。');
      }
      ta.remove();
    }
  }

  // wo55-232：今日日报。口径：今日 = series 最后 1 天；累计数取 totals；
  // 审核量结论复用 wo55-144 的判定（今日举报+反馈 vs 前 7 天日均，超 2 倍
  // 才算异常）；留存要点取 wo55-161 的留存简表；取不到的项写「未统计」。
  function buildDailyReport() {
    if (!series.length || !totals) return;
    const today = series[series.length - 1];
    const day = today.day.slice(0, 10);
    const num = (v: number | null | undefined) => v === null || v === undefined ? '未统计' : String(v);
    // 审核量结论：与 wo55-144 同口径（series 不足 8 天时无法对比，写「未统计」）。
    let reviewLine = '审核量提醒：未统计（统计区间不足 8 天，无法与前 7 天日均对比）';
    if (series.length >= 8) {
      const todayCount = (today.reports ?? 0) + (today.feedbacks ?? 0);
      const prevTotal = series.slice(-8, -1).reduce((sum, item) => sum + (item.reports ?? 0) + (item.feedbacks ?? 0), 0);
      const avg = prevTotal / 7;
      reviewLine = todayCount > avg * 2
        ? `审核量提醒：今日举报与反馈 ${todayCount} 条，明显高于前 7 天日均 ${avg.toFixed(1)} 条，请留意审核队列`
        : `审核量提醒：今日举报与反馈 ${todayCount} 条，未超过前 7 天日均 ${avg.toFixed(1)} 条的 2 倍，无异常提醒`;
    }
    // 留存要点：取 wo55-161 已算好的留存简表（最新注册周的 30 天留存率）。
    let retentionLine = '留存简表：未统计（成员账号接口未返回注册日期）';
    if (retentionCohorts && retentionCohorts.cohorts.length > 0) {
      const latest = retentionCohorts.cohorts[0];
      retentionLine = `留存简表：共 ${retentionCohorts.cohorts.length} 个注册周；最新一周（${latest.weekStart} 当周）注册 ${latest.total} 人，近 30 天仍活跃 ${latest.active30} 人，30 天留存率 ${latest.rate30.toFixed(1)}%`;
    }
    const lines = [
      '# 今日日报（Class Memory 数据分析）',
      '',
      `日期：${day}`,
      `生成时间：${new Date().toLocaleString()}`,
      '',
      '## 今日关键数',
      `- 新增成员：${today.signups} 人`,
      `- 新增动态：${today.posts} 条`,
      `- 新增评论：${today.comments} 条`,
      `- 新增照片：${today.photos} 张`,
      `- 聊天消息：${today.chat_messages} 条`,
      `- 表白墙内容：${today.love_wall_posts} 条`,
      `- 歌声墙内容：${today.song_posts} 条`,
      `- 公告留言：${today.board_messages} 条`,
      `- 新增举报：${today.reports ?? 0} 条`,
      `- 新增反馈：${today.feedbacks ?? 0} 条`,
      `- 今日内容活跃成员：${today.content_active_members} 人（去重人数）`,
      '',
      '## 累计数',
      `- 注册成员总数：${num(totals.members)} 人`,
      `- 近 7 天新增成员：${num(totals.new_members_7d)} 人`,
      `- 近 30 天新增成员：${num(totals.new_members_30d)} 人`,
      `- 近 7 天内容活跃成员：${num(totals.content_active_7d)} 人`,
      `- 近 30 天内容活跃成员：${num(totals.content_active_30d)} 人`,
      '',
      '## 审核与留存',
      `- ${reviewLine}`,
      `- ${retentionLine}`,
      '- 已处理审核数：未统计（数据分析接口只返回举报与反馈的提交数，未提供已处理审核数）',
      '',
      '口径：今日为趋势数据最后 1 天；内容活跃成员按当日有发布、评论、上传或发送消息的不同账号去重，不是登录人数。',
    ];
    setDailyReport(lines.join('\n'));
  }

  // wo55-232：复制今日日报（剪贴板不可用时用临时文本域兜底，照 wo55-110 的写法）。
  async function copyDailyReport() {
    if (!dailyReport) return;
    try {
      await navigator.clipboard.writeText(dailyReport);
      setMsg('已复制今日日报。');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = dailyReport;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setMsg('已复制今日日报。');
      } catch {
        setMsg('复制失败：当前浏览器不允许访问剪贴板，请手动复制。');
      }
      ta.remove();
    }
  }

  // wo55-232：下载今日日报 .md（浏览器本地生成，照 wo55-110 的写法；文件名 qznb-daily-YYYY-MM-DD.md）。
  function downloadDailyReport() {
    if (!dailyReport || !series.length) return;
    const day = series[series.length - 1].day.slice(0, 10);
    const blob = new Blob([dailyReport], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qznb-daily-${day}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // wo55-110：下载周报 .md（浏览器本地生成，照 wo55-064 的 CSV 导出写法）。
  function downloadWeeklyReport() {
    if (!weeklyReport || !series.length) return;
    const last7 = series.slice(-7);
    const stamp = (day: string) => day.slice(0, 10);
    const blob = new Blob([weeklyReport], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `本周周报-${stamp(last7[0].day)}_${stamp(last7[last7.length - 1].day)}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // wo55-064：每日明细导出 CSV（浏览器本地生成，照 Logs.tsx 的导出写法）。
  // 列与任务口径一致；「公告留言」即 board_messages（留言板消息）。
  function exportDailyCsv() {
    if (!series.length) return;
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const activityOf = (item: DailyPoint) => item.posts + item.comments + item.photos + item.chat_messages;
    const lines = [
      ['日期', '注册', '动态', '评论', '照片', '聊天', '表白', '歌声', '公告留言', '举报', '反馈', '内容活动', '活跃成员'].map(csvCell).join(','),
      ...series.map(item => [
        item.day.slice(0, 10),
        String(item.signups),
        String(item.posts),
        String(item.comments),
        String(item.photos),
        String(item.chat_messages),
        String(item.love_wall_posts),
        String(item.song_posts),
        String(item.board_messages),
        String(item.reports ?? 0),
        String(item.feedbacks ?? 0),
        String(activityOf(item)),
        String(item.content_active_members),
      ].map(csvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `数据分析-每日明细-${series[0].day.slice(0, 10)}_${series[series.length - 1].day.slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // wo55-143 成员增长导出 CSV（浏览器本地生成，照 wo55-064 的写法）：
  // 日期、当日新增注册、当日累计注册（复用 wo55-063 的累计曲线口径，区间末日
  // 对得上 totals 注册总数）、当日举报、反馈。无 series 数据时不导出并提示。
  function exportMemberGrowthCsv() {
    if (!series.length || !totals) {
      setMsg('暂无成员增长数据可导出。');
      return;
    }
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['日期', '当日新增注册', '当日累计注册', '当日举报', '当日反馈'].map(csvCell).join(','),
      ...series.map((item, index) => [
        item.day.slice(0, 10),
        String(item.signups),
        String(cumulativeMembers[index] ?? 0),
        String(item.reports ?? 0),
        String(item.feedbacks ?? 0),
      ].map(csvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `成员增长-${series[0].day.slice(0, 10)}_${series[series.length - 1].day.slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg(`已导出成员增长 CSV（近 ${data?.days ?? series.length} 天，共 ${series.length} 天明细）。`);
  }

  // wo55-182：导出留存 CSV（浏览器本地生成，照 wo55-064 的写法）。
  // 列：注册周、注册人数、近 7 天活跃占比、近 30 天活跃占比；占比取
  // wo55-161 已算好的 rate7/rate30（与表内一致），不另算口径。
  // 无留存数据时不导出并提示（按钮同时禁用，见下方留存简表区）。
  function exportRetentionCsv() {
    if (!retentionCohorts || retentionCohorts.cohorts.length === 0) {
      setMsg('暂无留存数据可导出。');
      return;
    }
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['注册周', '注册人数', '近 7 天活跃占比', '近 30 天活跃占比'].map(csvCell).join(','),
      ...retentionCohorts.cohorts.map(cohort => [
        cohort.weekStart,
        String(cohort.total),
        `${cohort.rate7.toFixed(1)}%`,
        `${cohort.rate30.toFixed(1)}%`,
      ].map(csvCell).join(',')),
    ];
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `成员留存-${retentionCohorts.cohorts[retentionCohorts.cohorts.length - 1].weekStart}_${retentionCohorts.cohorts[0].weekStart}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg(`已导出留存 CSV（共 ${retentionCohorts.cohorts.length} 个注册周）。`);
  }

  // wo55-127 数据看板导出 JSON：只导出前端已加载的统计数据（totals + series +
  // 活跃度汇总），不新调 RPC。weeklyReport 不在这里导出，它有自己的 .md 下载。
  function exportDashboardJson() {
    if (!data || !series.length) return;
    const payload = {
      exported_at: new Date().toISOString(),
      generated_at: data.generated_at,
      days: data.days,
      totals: data.totals,
      series: data.series,
      activity: activityStats
        ? {
            total: activityStats.total,
            active7d: activityStats.active7d,
            active30d: activityStats.active30d,
            dormantCount: activityStats.dormantCount,
          }
        : null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `数据分析-看板-${series[0].day.slice(0, 10)}_${series[series.length - 1].day.slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg(`已导出当前看板数据为 JSON（近 ${data.days} 天，共 ${series.length} 天明细）。`);
  }

  const shareSegments = useMemo(() => {
    if (!totals) return [];
    const items: Array<[keyof Totals, string, string]> = [
      ['posts', '社区动态', CHART_COLORS[0]],
      ['comments', '评论', CHART_COLORS[3]],
      ['photos', '相册照片', CHART_COLORS[1]],
      ['chat_messages', '聊天消息', CHART_COLORS[2]],
      ['love_wall_posts', '表白墙', CHART_COLORS[4]],
      ['song_posts', '歌声墙', '#C9A25E'],
    ];
    return items.map(([key, label, color]) => ({ label, value: totals[key], color }));
  }, [totals]);

  const rankRows = useMemo(() => {
    if (!totals) return [];
    const total = countItems.reduce((sum, [key]) => sum + totals[key], 0);
    return countItems
      .map(([key, label]) => ({ key, label, value: totals[key], share: total > 0 ? (totals[key] / total) * 100 : 0 }))
      .sort((a, b) => b.value - a.value)
      .map((row, index) => ({ ...row, rank: index + 1 }));
  }, [totals]);

  return (
    <div className="admin-analytics-page">
      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div>
            <h2 className="admin-pro-panel-title">数据分析中心</h2>
            {/* wo55-088/089/090：活跃榜单展示成员姓名/用户名，仅超管可见，不展示内容正文。 */}
            <p className="admin-pro-panel-sub">全站运营数据汇总 · 成员活跃榜单仅超管可见，不展示内容正文</p>
          </div>
          <button className="mini" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新数据'}</button>
          {/* wo55-203 上次刷新时间：本机上一次刷新完成的时间；尚未刷新过时写「尚未刷新」。 */}
          <span style={{ fontSize: 12, color: '#7a6a55', alignSelf: 'center' }} data-wo="wo55-203">
            上次刷新：{lastRefreshedAt ? new Date(lastRefreshedAt).toLocaleTimeString() : '尚未刷新'}
          </span>
          <button className="mini ghost" type="button" disabled={loading || !series.length} onClick={exportDailyCsv}>导出每日明细 CSV</button>
          {/* wo55-143 成员增长导出 CSV：无 series 数据时禁用并提示。 */}
          <button className="mini ghost" type="button" disabled={loading || !series.length} onClick={exportMemberGrowthCsv} title={series.length ? '导出成员增长为 CSV' : '暂无成员增长数据可导出'}>导出成员增长 CSV</button>
          {/* wo55-127 数据看板导出 JSON：导出当前已加载的看板统计数据，不新查。 */}
          <button className="mini ghost" type="button" disabled={loading || !data} onClick={exportDashboardJson}>导出看板 JSON</button>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[7, 14, 30, 90].map(value => (
            <button key={value} type="button" className={'admin-pro-chip' + (days === value ? ' is-active' : '')} aria-pressed={days === value} onClick={() => setDays(value)}>
              {value} 天
            </button>
          ))}
        </div>
        {data && <p className="admin-pro-panel-sub" style={{ margin: '8px 0 0' }}>统计区间：近 {data.days} 天 · 更新于 {new Date(data.generated_at).toLocaleString()}</p>}
        {error && <p style={{ color: '#be123c', fontSize: 12.5, marginBottom: 0 }}>读取失败：{error}</p>}
      </section>

      {/* wo55-144 审核量异常波动提醒：今日举报与反馈量超过前 7 天日均 2 倍时在看板顶部显示；数据不足 8 天或取不到数时不显示。 */}
      {reviewSpike && (
        <section className="admin-pro-panel" role="alert" style={{ border: '1px solid #e8c87a', background: '#fffaf0' }}>
          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: '#7a5a12' }}>今日举报与反馈量明显高于平时，请留意审核队列</p>
          <p className="admin-pro-panel-sub" style={{ margin: '6px 0 0' }}>今日 {reviewSpike.today} 条 · 前 7 天日均 {reviewSpike.avg.toFixed(1)} 条</p>
        </section>
      )}

      {loading && !data ? (
        <section className="admin-pro-panel"><p className="admin-pro-panel-sub">正在汇总数据…</p></section>
      ) : null}

      {totals && (
        <>
          <section className="admin-pro-stat-grid" aria-label="核心指标">
            <AdminStatCard
              label="注册成员"
              value={<DotDigits value={totals.members.toLocaleString()} size="md" />}
              deltaPct={signupDelta}
              deltaLabel={signupDelta === null ? `其中 ${totals.joined_members} 人已加入` : `较上 7 天 ${signupDelta >= 0 ? '+' : ''}${signupDelta.toFixed(1)}% · 其中 ${totals.joined_members} 人已加入`}
              hint={`其中 ${totals.joined_members} 人已加入`}
              spark={series.map(item => item.signups)}
            />
            <AdminStatCard
              label="近 7 天新增"
              value={<DotDigits value={totals.new_members_7d.toLocaleString()} size="md" />}
              deltaPct={signupDelta}
              deltaLabel={signupDelta === null ? `近 30 天新增 ${totals.new_members_30d} 人` : `较上 7 天 ${signupDelta >= 0 ? '+' : ''}${signupDelta.toFixed(1)}% · 近 30 天新增 ${totals.new_members_30d} 人`}
              hint={`近 30 天新增 ${totals.new_members_30d} 人`}
              spark={series.map(item => item.signups)}
            />
            <AdminStatCard
              label="近 7 天内容活跃成员"
              value={<DotDigits value={totals.content_active_7d.toLocaleString()} size="md" />}
              deltaPct={activeDelta}
              deltaLabel={activeDelta === null ? '按发布、评论、上传或发送消息去重' : `较上 7 天 ${activeDelta >= 0 ? '+' : ''}${activeDelta.toFixed(1)}% · 按发布、评论、上传或发送消息去重`}
              hint="按发布、评论、上传或发送消息去重"
              spark={series.map(item => item.content_active_members)}
              sparkColor={CHART_COLORS[1]}
            />
            <AdminStatCard
              label="近 30 天内容活跃成员"
              value={<DotDigits value={totals.content_active_30d.toLocaleString()} size="md" />}
              deltaPct={contentDelta}
              deltaLabel={contentDelta === null ? '不是登录 DAU，不代表登录人数' : `内容活动较上 7 天 ${contentDelta >= 0 ? '+' : ''}${contentDelta.toFixed(1)}% · 不是登录 DAU`}
              hint="不是登录 DAU，不代表登录人数"
              spark={contentTotals}
              sparkColor={CHART_COLORS[2]}
            />
            {/* wo55-254：今日待办数（今日举报 + 反馈提交数，今日新增待审核提交）；
                取不到时写「未统计」；点卡片跳审核中心待办。 */}
            <AdminStatCard
              label="今日待办数"
              value={todayPending === null ? '未统计' : <DotDigits value={todayPending.toLocaleString()} size="md" />}
              hint="今日举报与反馈提交数，点卡片去审核中心处理"
              spark={todayPendingSpark}
              sparkColor={CHART_COLORS[3]}
              onClick={goToReviewCenter}
            />
            {/* wo55-309：今日新增成员（series 末日 signups）；取不到写「未统计」；
                点卡片跳成员管理页签。AdminStatCard 不收 data-wo，标记挂在
                display: contents 包裹层上，不影响网格布局。 */}
            <div data-wo="wo55-309" style={{ display: 'contents' }}>
              <AdminStatCard
                label="今日新增成员"
                value={todaySignups === null ? '未统计' : <DotDigits value={todaySignups.toLocaleString()} size="md" />}
                hint="今日新增注册成员，点卡片去成员管理"
                spark={series.map(item => item.signups)}
                onClick={goToMembers}
              />
            </div>
            {/* wo55-310：近 30 天日均新增成员（近 30 天新增总数 / 实际天数）；
                取不到写「未统计」。 */}
            <div data-wo="wo55-310" style={{ display: 'contents' }}>
              <AdminStatCard
                label="近 30 天日均新增成员"
                value={avgDailySignups30d === null ? '未统计' : avgDailySignups30d.toFixed(1)}
                unit={avgDailySignups30d === null ? undefined : '人/天'}
                hint="近 30 天新增总数 / 实际天数"
                spark={series.map(item => item.signups)}
                sparkColor={CHART_COLORS[1]}
              />
            </div>
          </section>

          {/* wo55-160：周环比卡。本周 vs 上周关键指标；区间不足 14 天时
              上周对比写「未统计」，不编造；举报/反馈上涨标坏色（deltaInvert）。 */}
          {weekOverWeek && (
            <section className="admin-pro-panel" aria-label="周环比">
              <h3 className="admin-pro-panel-title">周环比</h3>
              <p className="admin-pro-panel-sub">本周 = 近 7 天求和；上周 = 再往前 7 天求和。审核提交量 = 举报 + 反馈提交数；已处理审核数接口未提供，不在这里编造。</p>
              <div className="admin-pro-stat-grid" style={{ marginTop: 12 }}>
                {weekOverWeek.map(metric => (
                  <AdminStatCard
                    key={metric.label}
                    label={`本周${metric.label}`}
                    value={<DotDigits value={metric.current.toLocaleString()} size="md" />}
                    deltaPct={metric.pct}
                    deltaInvert={metric.invert}
                    deltaLabel={metric.prev === null ? '上周对比未统计（区间不足 14 天）' : `上周 ${metric.prev} · 变化 ${metric.diff !== null && metric.diff >= 0 ? '+' : ''}${metric.diff}`}
                    spark={metric.spark}
                  />
                ))}
              </div>
            </section>
          )}

          {/* wo55-109/110/111：本周周报。只读展示区，可滚动；复制与下载只在已生成周报后可用。 */}
          <section className="admin-pro-panel" aria-label="本周周报">
            <div className="admin-pro-panel-head">
              <div>
                <h3 className="admin-pro-panel-title">本周周报</h3>
                <p className="admin-pro-panel-sub">按已有趋势数据汇总近 7 天关键数；取不到的项写「未统计」，不编造。</p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="mini" type="button" disabled={loading || !series.length} onClick={buildWeeklyReport}>生成本周周报</button>
                <button className="mini ghost" type="button" disabled={!weeklyReport} onClick={() => void copyWeeklyReport()}>复制周报</button>
                <button className="mini ghost" type="button" disabled={!weeklyReport} onClick={downloadWeeklyReport}>下载周报 .md</button>
              </div>
            </div>
            {weeklyReport ? (
              <pre style={{ margin: '10px 0 0', maxHeight: 320, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 13, lineHeight: 1.7, fontFamily: 'inherit' }}>{weeklyReport}</pre>
            ) : (
              <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>点「生成本周周报」后在这里查看本周汇总与上周对比。</p>
            )}
          </section>

          {/* wo55-232：今日日报。仿照本周周报（wo55-109/110/111）的生成/复制/
              下载写法；内容用前端已加载的真实数据，取不到的项写「未统计」。 */}
          <section className="admin-pro-panel" aria-label="今日日报" data-wo="wo55-232">
            <div className="admin-pro-panel-head">
              <div>
                <h3 className="admin-pro-panel-title">今日日报</h3>
                <p className="admin-pro-panel-sub">按已有趋势数据汇总今日关键数、累计数、审核量提醒与留存要点；取不到的项写「未统计」，不编造。</p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="mini" type="button" disabled={loading || !series.length} onClick={buildDailyReport}>生成今日日报</button>
                <button className="mini ghost" type="button" disabled={!dailyReport} onClick={() => void copyDailyReport()}>复制日报</button>
                <button className="mini ghost" type="button" disabled={!dailyReport} onClick={downloadDailyReport}>下载日报 .md</button>
              </div>
            </div>
            {dailyReport ? (
              <pre style={{ margin: '10px 0 0', maxHeight: 320, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 13, lineHeight: 1.7, fontFamily: 'inherit' }}>{dailyReport}</pre>
            ) : (
              <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>点「生成今日日报」后在这里查看今日汇总。</p>
            )}
          </section>

          {/* wo55-088：成员活跃度统计卡。口径：按最后活跃时间统计（登录时间与在线心跳两者较晚者；无记录按不活跃计）。 */}
          {activityStats ? (
            <section className="admin-pro-stat-grid" aria-label="成员活跃度">
              <AdminStatCard
                label="近 7 天活跃成员"
                value={<DotDigits value={activityStats.active7d.toLocaleString()} size="md" />}
                hint="按最后活跃时间统计"
              />
              <AdminStatCard
                label="近 30 天活跃成员"
                value={<DotDigits value={activityStats.active30d.toLocaleString()} size="md" />}
                hint="按最后活跃时间统计"
              />
              <AdminStatCard
                label="总成员数"
                value={<DotDigits value={activityStats.total.toLocaleString()} size="md" />}
                hint="按最后活跃时间统计 · 含从未活跃成员"
              />
            </section>
          ) : (
            <section className="admin-pro-panel">
              {activityError
                ? <p style={{ color: '#b42336', fontSize: 12.5, marginBottom: 0 }}>活跃数据读取失败：{activityError}</p>
                : <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>正在汇总成员活跃数据…</p>}
            </section>
          )}

          {/* wo55-327：成员活跃度分档统计卡。口径与成员管理 wo55-244 一致，
              按最后活跃时间分档：近 7 天 / 8–30 天 / 超 30 天 / 从未上线；
              数据复用上面同一份 activity（admin_member_accounts，不新增
              迁移、不放宽权限）。四档人数之和 = 总成员数；数据取不到时各档
              写「未统计」，不编造。 */}
          <section className="admin-pro-stat-grid" aria-label="成员活跃度分档" data-wo="wo55-327">
            <AdminStatCard
              label="近 7 天活跃"
              value={activityBuckets === null ? '未统计' : <DotDigits value={activityBuckets.within7.toLocaleString()} size="md" />}
              hint="最后活跃在 7 天内"
            />
            <AdminStatCard
              label="8–30 天活跃"
              value={activityBuckets === null ? '未统计' : <DotDigits value={activityBuckets.days8to30.toLocaleString()} size="md" />}
              hint="最后活跃在 8–30 天前"
            />
            <AdminStatCard
              label="超 30 天未活跃"
              value={activityBuckets === null ? '未统计' : <DotDigits value={activityBuckets.over30.toLocaleString()} size="md" />}
              hint="最后活跃在 30 天前"
            />
            <AdminStatCard
              label="从未上线"
              value={activityBuckets === null ? '未统计' : <DotDigits value={activityBuckets.never.toLocaleString()} size="md" />}
              hint="无登录与在线心跳记录"
            />
          </section>
          {activityBuckets && (
            <p className="admin-pro-panel-sub" style={{ marginTop: -4 }}>
              四档人数之和 = 总成员数 {activityBuckets.total} 人；口径：最后活跃时间 = 登录时间与在线心跳两者较晚者（与成员管理 wo55-244 一致）。
            </p>
          )}

          {/* wo55-089/090：活跃 Top 榜与沉寂提醒并排，复用内容排行那套 AdminProTable。 */}
          {activityStats ? (
            <div className="admin-pro-panel-grid">
              <section className="admin-pro-panel">
                <h3 className="admin-pro-panel-title">活跃成员 Top 榜</h3>
                {/* wo55-295：统计窗口切换（近 7 天 / 近 30 天）+ 窗口文案与数据来源说明；
                    榜单只取窗口内有活跃记录的成员，按最后活跃时间倒序取前 10 名；
                    窗口内无活跃成员时写「未统计」，不编造。 */}
                <p className="admin-pro-panel-sub">统计窗口：近 {topWindow} 天内有活跃记录的成员，按最后活跃时间倒序取前 10 名；数据来源：admin_member_accounts 的最后活跃时间（登录或在线心跳两者较晚者）。</p>
                <div data-wo="wo55-295" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }} role="group" aria-label="活跃 Top 榜统计窗口">
                  {([7, 30] as const).map(days => (
                    <button key={days} type="button"
                      className={['admin-pro-chip', topWindow === days ? 'is-active' : ''].join(' ')}
                      aria-pressed={topWindow === days}
                      onClick={() => setTopWindow(days)}
                      title={topWindow === days ? `当前只看近 ${days} 天活跃的成员` : `点按只看近 ${days} 天活跃的成员`}>
                      近 {days} 天
                    </button>
                  ))}
                </div>
                <AdminProTable
                  ariaLabel="活跃成员 Top 榜"
                  columns={[
                    { key: 'rank', label: '排名', numeric: true, text: row => String(row.rank) },
                    { key: 'display_name', label: '成员', text: row => row.display_name || row.username },
                    { key: 'username', label: '用户名', text: row => row.username },
                    { key: 'role', label: '角色', text: row => roleLabel(row.role) },
                    { key: 'last_seen_at', label: '最后活跃', text: row => row.last_seen_at ? timeAgo(row.last_seen_at) : '从未活跃' },
                  ]}
                  rows={topWindow === 7 ? activityStats.topActive7 : activityStats.topActive30}
                  rowKey={row => row.id}
                  pageSize={10}
                  emptyText={`近 ${topWindow} 天内暂无活跃记录（未统计）`}
                />
                {/* wo55-268 活跃 Top 10 导出 CSV：复用已加载的 topActive，
                    列与榜单展示一致；无数据时禁用并提示。wo55-295：导出与榜单
                    同统计窗口（近 7 天 / 近 30 天）。 */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                  <button className="mini ghost" type="button" data-wo="wo55-268"
                    disabled={(topWindow === 7 ? activityStats.topActive7 : activityStats.topActive30).length === 0} onClick={exportTopActiveCsv}
                    title={(topWindow === 7 ? activityStats.topActive7 : activityStats.topActive30).length ? `导出近 ${topWindow} 天活跃 Top 榜为 CSV` : '暂无活跃记录可导出'}>
                    导出活跃 Top 10 CSV（近 {topWindow} 天）
                  </button>
                  {(topWindow === 7 ? activityStats.topActive7 : activityStats.topActive30).length === 0 && <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)', alignSelf: 'center' }}>暂无活跃记录可导出</span>}
                </div>
              </section>

              <section className="admin-pro-panel">
                <h3 className="admin-pro-panel-title">沉寂成员提醒</h3>
                <p className="admin-pro-panel-sub">超过 30 天未活跃的成员共 {activityStats.dormantCount} 人（含从未活跃），下面列出最久未活跃的前 10 名。</p>
                <AdminProTable
                  ariaLabel="沉寂成员提醒"
                  columns={[
                    { key: 'display_name', label: '成员', text: row => row.display_name || row.username },
                    { key: 'username', label: '用户名', text: row => row.username },
                    { key: 'last_seen_at', label: '最后活跃', text: row => row.last_seen_at ? timeAgo(row.last_seen_at) : '从未活跃' },
                    { key: 'action', label: '操作', render: () => <button type="button" className="mini ghost" onClick={goToMembers}>去成员管理</button> },
                  ]}
                  rows={activityStats.dormantTop}
                  rowKey={row => row.id}
                  pageSize={10}
                  emptyText="暂无沉寂成员"
                />
                {/* wo55-262 沉寂成员提醒加「发通知」按钮：榜首一个按钮，带入
                    全部沉寂成员（不只榜上前 10 名），复用 wo55-133 的 handoff
                   （本机键 qznb-admin-notify-recipients + 跳通知中心页签）；
                    通知中心只取仍在班的成员、最多 100 位。无沉寂成员时禁用并注明。 */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                  <button className="mini ghost" type="button" data-wo="wo55-262"
                    disabled={activityStats.dormantCount === 0} onClick={notifyDormantMembers}
                    title={activityStats.dormantCount ? '把沉寂成员设为通知中心收件人' : '暂无沉寂成员，无需通知'}>
                    通知沉寂成员（{activityStats.dormantCount}）
                  </button>
                  {activityStats.dormantCount === 0
                    ? <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)', alignSelf: 'center' }}>暂无沉寂成员，无需通知</span>
                    : <span style={{ fontSize: 12, color: 'rgba(0,0,0,0.65)', alignSelf: 'center' }}>点后跳到通知中心，收件人已填好；只带入仍在班的成员（最多 100 位）</span>}
                </div>
              </section>
            </div>
          ) : null}

          {/* wo55-161：成员留存简表。按注册周分组，近 7/30 天仍活跃的占比；
              注册日期与最后活跃时间取自超管专用的 admin_member_accounts，
              注册日期缺失的成员不进分组。 */}
          {activity ? (
            <section className="admin-pro-panel" aria-label="成员留存简表">
              <h3 className="admin-pro-panel-title">成员留存简表</h3>
              <p className="admin-pro-panel-sub">按注册周分组：该周注册的成员中，近 7 天 / 近 30 天内仍有活跃记录（登录或在线心跳）的占比。注册不久的周留存天然偏高，仅作参考。</p>
              {retentionCohorts && retentionCohorts.cohorts.length > 0 ? (
                <>
                  <AdminProTable
                    ariaLabel="成员留存简表"
                    columns={[
                      { key: 'weekStart', label: '注册周', text: row => `${row.weekStart.slice(5)} 当周` },
                      { key: 'total', label: '该周注册', numeric: true, text: row => String(row.total) },
                      { key: 'active7', label: '近 7 天仍活跃', numeric: true, text: row => String(row.active7) },
                      { key: 'rate7', label: '7 天留存率', numeric: true, text: row => `${row.rate7.toFixed(1)}%` },
                      { key: 'active30', label: '近 30 天仍活跃', numeric: true, text: row => String(row.active30) },
                      { key: 'rate30', label: '30 天留存率', numeric: true, text: row => `${row.rate30.toFixed(1)}%` },
                    ]}
                    rows={retentionCohorts.cohorts}
                    rowKey={row => row.weekStart}
                    pageSize={8}
                    emptyText="暂无留存数据"
                  />
                  {/* wo55-182：导出留存 CSV（注册周、注册人数、近 7 天/近 30 天活跃占比）；
                      无留存数据时按钮禁用并提示。 */}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                    <button className="mini ghost" type="button" data-wo="wo55-182"
                      disabled={retentionCohorts.cohorts.length === 0} onClick={exportRetentionCsv}
                      title={retentionCohorts.cohorts.length ? '导出留存简表为 CSV' : '暂无留存数据可导出'}>
                      导出留存 CSV
                    </button>
                  </div>
                  {/* wo55-231 成员留存趋势图：横轴注册周、纵轴近 30 天活跃占比
                      （rate30，与简表同口径）；复用站内已有的 BarChart（纯 SVG，
                      与「内容增长」同一套实现），不引入新图表库；按注册周正序画，
                      最新一周在最右。 */}
                  <div style={{ marginTop: 14 }} data-wo="wo55-231">
                    <h4 style={{ margin: '0 0 4px', fontSize: 13.5, fontWeight: 700, color: 'rgba(0,0,0,0.88)' }}>留存趋势（近 30 天活跃占比）</h4>
                    <p className="admin-pro-panel-sub" style={{ margin: '0 0 8px' }}>各注册周的成员中，近 30 天内仍有活跃记录的占比（纵轴为百分比）。</p>
                    <BarChart
                      labels={[...retentionCohorts.cohorts].reverse().map(cohort => cohort.weekStart.slice(5))}
                      values={[...retentionCohorts.cohorts].reverse().map(cohort => Math.round(cohort.rate30 * 10) / 10)}
                      ariaLabel="各注册周近 30 天活跃占比柱状图"
                    />
                  </div>
                  {retentionCohorts.missingCreated > 0 && (
                    <p className="admin-pro-panel-sub" style={{ margin: '8px 0 0' }}>另有 {retentionCohorts.missingCreated} 人无注册日期，未计入分组。</p>
                  )}
                </>
              ) : (
                <>
                  <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>留存未统计：成员账号接口未返回注册日期。</p>
                  {/* wo55-231：无留存数据时不画图，显示「暂无留存数据」。 */}
                  <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }} data-wo="wo55-231">暂无留存数据</p>
                </>
              )}
            </section>
          ) : (
            <section className="admin-pro-panel">
              {activityError
                ? <p style={{ color: '#b42336', fontSize: 12.5, marginBottom: 0 }}>留存数据读取失败：{activityError}</p>
                : <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>正在汇总成员留存数据…</p>}
            </section>
          )}

          {/* wo55-181：趋势图区间切换（近 7 天 / 近 30 天；wo55-253 再加近 90 天）。
              只切下方四张趋势图（内容活动、审核、累计注册、内容增长）的前端切片；指标卡、周环比、
              周报、最近 7 天明细表的口径不动。 */}
          <section className="admin-pro-panel">
            <h3 className="admin-pro-panel-title">每日内容活动趋势</h3>
            <p className="admin-pro-panel-sub">按每日创建时间统计。已删除的动态和评论不计入；聊天仅统计消息数量，不读取消息正文。</p>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }} role="group" aria-label="趋势图区间" data-wo="wo55-181">
              {([7, 30, 90] as const).map(value => (
                <button key={value} type="button" className={'admin-pro-chip' + (trendDays === value ? ' is-active' : '')} aria-pressed={trendDays === value} onClick={() => setTrendDays(value)} data-wo={value === 90 ? 'wo55-253' : undefined}>
                  近 {value} 天
                </button>
              ))}
              <span style={{ fontSize: 12, color: '#7a6a55', alignSelf: 'center' }}>只切趋势图，其他卡片口径不动</span>
              {/* wo55-253：近 90 天不足 90 天时按实际返回天数显示并注明。 */}
              {trendDays === 90 && (
                <span style={{ fontSize: 12, color: '#7a6a55', alignSelf: 'center' }} data-wo="wo55-253">
                  当前显示 {trendSeries.length} 天{trendSeries.length < 90 ? '（所选区间不足 90 天，按实际返回天数显示）' : ''}
                </span>
              )}
            </div>
            <AreaChart
              labels={trendLabels}
              ariaLabel="每日动态、评论、照片和聊天消息趋势"
              series={[
                { key: 'posts', label: '动态', color: CHART_COLORS[0], values: trendSeries.map(item => item.posts) },
                { key: 'comments', label: '评论', color: CHART_COLORS[3], values: trendSeries.map(item => item.comments) },
                { key: 'photos', label: '照片', color: CHART_COLORS[1], values: trendSeries.map(item => item.photos) },
                { key: 'chat_messages', label: '聊天消息', color: CHART_COLORS[2], values: trendSeries.map(item => item.chat_messages) },
              ]}
            />
          </section>

          {/* wo55-204 趋势图指标显隐开关：举报 / 反馈 / 累计注册三条线可单独开关；
              举报与反馈在下方「每日审核趋势」图，累计注册在「注册成员累计趋势」图。 */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', margin: '2px 0 10px' }} role="group" aria-label="趋势图指标显隐" data-wo="wo55-204">
            <span style={{ fontSize: 12.5, color: '#7a6a55' }}>趋势图指标显隐：</span>
            <button type="button" className={'admin-pro-chip' + (trendVisible.reports ? ' is-active' : '')} aria-pressed={trendVisible.reports} onClick={() => setTrendVisible(prev => ({ ...prev, reports: !prev.reports }))}>举报曲线</button>
            <button type="button" className={'admin-pro-chip' + (trendVisible.feedbacks ? ' is-active' : '')} aria-pressed={trendVisible.feedbacks} onClick={() => setTrendVisible(prev => ({ ...prev, feedbacks: !prev.feedbacks }))}>反馈曲线</button>
            <button type="button" className={'admin-pro-chip' + (trendVisible.members ? ' is-active' : '')} aria-pressed={trendVisible.members} onClick={() => setTrendVisible(prev => ({ ...prev, members: !prev.members }))}>累计注册曲线</button>
          </div>

          <section className="admin-pro-panel">
            <h3 className="admin-pro-panel-title">每日审核趋势</h3>
            <p className="admin-pro-panel-sub">按每日创建时间统计举报与反馈的提交数。只计数量，不展示举报/反馈内容与提交人。</p>
            {(trendVisible.reports || trendVisible.feedbacks) ? (
              <AreaChart
                labels={trendLabels}
                ariaLabel="每日举报与反馈提交数趋势"
                series={[
                  ...(trendVisible.reports ? [{ key: 'reports', label: '举报', color: CHART_COLORS[3], values: trendSeries.map(item => item.reports ?? 0) }] : []),
                  ...(trendVisible.feedbacks ? [{ key: 'feedbacks', label: '反馈', color: CHART_COLORS[2], values: trendSeries.map(item => item.feedbacks ?? 0) }] : []),
                ]}
              />
            ) : (
              <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>举报与反馈曲线已隐藏，点上方开关恢复显示。</p>
            )}
          </section>

          <section className="admin-pro-panel">
            <h3 className="admin-pro-panel-title">注册成员累计趋势</h3>
            <p className="admin-pro-panel-sub">按当日累计注册成员。区间末日等于当前注册总数，往前按每日新增倒推；区间开始前的注册数只进基数，不拆日。</p>
            {trendVisible.members ? (
              <AreaChart
                labels={trendLabels}
                ariaLabel="累计注册成员趋势"
                series={[
                  { key: 'members', label: '累计注册成员', color: CHART_COLORS[1], values: trendCumulative },
                ]}
              />
            ) : (
              <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>累计注册曲线已隐藏，点上方开关恢复显示。</p>
            )}
          </section>

          <section className="admin-pro-panel">
            <h3 className="admin-pro-panel-title">内容增长</h3>
            <p className="admin-pro-panel-sub">每日内容活动总量（动态 + 评论 + 照片 + 聊天消息）。</p>
            <BarChart labels={trendLabels} values={trendContentTotals} ariaLabel="每日内容活动总量柱状图" />
          </section>

          <div className="admin-pro-panel-grid">
            <section className="admin-pro-panel">
              <h3 className="admin-pro-panel-title">内容占比</h3>
              <p className="admin-pro-panel-sub">累计内容按类型分布。</p>
              <DonutChart segments={shareSegments} centerLabel="累计内容" />
            </section>

            <section className="admin-pro-panel">
              <h3 className="admin-pro-panel-title">内容排行</h3>
              <p className="admin-pro-panel-sub">按累计数量排序。</p>
              <AdminProTable
                ariaLabel="内容类型排行"
                columns={[
                  { key: 'rank', label: '排名', numeric: true, text: row => String(row.rank) },
                  { key: 'label', label: '内容类型', text: row => row.label },
                  { key: 'value', label: '累计', numeric: true, text: row => row.value.toLocaleString('zh-CN') },
                  { key: 'share', label: '占比', numeric: true, text: row => `${row.share.toFixed(1)}%` },
                ]}
                rows={rankRows}
                rowKey={row => row.key}
                pageSize={9}
                emptyText="暂无内容统计"
              />
            </section>
          </div>

          <section className="admin-pro-panel">
            <h3 className="admin-pro-panel-title">最近 7 天每日明细</h3>
            <AdminProTable
              ariaLabel="最近 7 天每日明细"
              columns={[
                { key: 'day', label: '日期', text: row => new Date(row.day).toLocaleDateString() },
                { key: 'signups', label: '注册', numeric: true, text: row => String(row.signups) },
                { key: 'activity', label: '内容活动', numeric: true, text: row => String(row.posts + row.comments + row.photos + row.chat_messages) },
                { key: 'content_active_members', label: '活跃成员', numeric: true, text: row => String(row.content_active_members) },
              ]}
              rows={recentDays}
              rowKey={row => row.day}
              pageSize={7}
              emptyText="暂无每日明细"
            />
          </section>
        </>
      )}

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title" style={{ fontSize: 13 }}>统计口径</h3>
        <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>
          “内容活跃成员”按当日有发布动态、评论、上传照片、普通留言、发送聊天、表白墙或歌声墙内容的不同账号去重。它不等于登录活跃人数。举报与反馈趋势只计每日提交数量，不展示内容与提交人；累计注册曲线按区间末日注册总数往前按每日新增倒推。所有统计只返回聚合数值，不包含账号 ID、邮箱、聊天内容或帖子正文。成员活跃度另取自超管专用的 admin_member_accounts，按最后活跃时间（登录时间与在线心跳两者较晚者）统计，仅超管可见，不展示邮箱与内容。周环比口径：本周为近 7 天求和，上周为再往前 7 天求和，区间不足 14 天时上周对比写「未统计」；审核提交量为举报与反馈提交数之和，已处理审核数接口未提供。成员留存简表口径：按注册周（UTC 周一分组）统计该周注册成员中近 7 天 / 近 30 天内仍有活跃记录的占比，注册日期缺失的成员不计入分组。
        </p>
      </section>
    </div>
  );
}
