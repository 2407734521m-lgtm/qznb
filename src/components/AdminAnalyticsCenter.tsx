import { adminErrorMessage } from '../lib/errorMessage';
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
};

type AnalyticsData = {
  generated_at: string;
  days: number;
  totals: Totals;
  series: DailyPoint[];
};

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
 * 用纯 SVG 手写（不装 recharts），配色改 Grove 浅色。
 * 数据全部来自只读聚合 admin_analytics_overview，不新增表。
 */
export default function AdminAnalyticsCenter({ setMsg }: { setMsg: (message: string) => void }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
    setLoading(false);
  }, [days, setMsg]);

  useEffect(() => { void load(); }, [load]);

  const totals = data?.totals;
  const series = data?.series ?? [];
  const labels = useMemo(
    () => series.map(item => new Date(item.day).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })),
    [series],
  );
  const contentTotals = useMemo(
    () => series.map(item => item.posts + item.comments + item.photos + item.chat_messages),
    [series],
  );
  const signupDelta = useMemo(() => deltaPctFor(series.map(item => item.signups)), [series]);
  const contentDelta = useMemo(() => deltaPctFor(contentTotals), [series]);
  const activeDelta = useMemo(() => deltaPctFor(series.map(item => item.content_active_members)), [series]);
  const recentDays = useMemo(() => series.slice(-7).reverse(), [series]);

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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <h2 className="admin-pro-panel-title">数据分析中心</h2>
            <p className="admin-pro-panel-sub">全站运营数据汇总 · 不展示成员身份和内容正文</p>
          </div>
          <button className="mini" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新数据'}</button>
        </div>
        <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
          {[7, 14, 30, 90].map(value => (
            <button key={value} className={'mini' + (days === value ? '' : ' ghost')} aria-pressed={days === value} onClick={() => setDays(value)}>
              {value} 天
            </button>
          ))}
        </div>
        {data && <p className="admin-pro-panel-sub" style={{ margin: '8px 0 0' }}>统计区间：近 {data.days} 天 · 更新于 {new Date(data.generated_at).toLocaleString()}</p>}
        {error && <p style={{ color: '#b42336', fontSize: 12.5, marginBottom: 0 }}>读取失败：{error}</p>}
      </section>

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
          </section>

          <section className="admin-pro-panel">
            <h3 className="admin-pro-panel-title">每日内容活动趋势</h3>
            <p className="admin-pro-panel-sub">按每日创建时间统计。已删除的动态和评论不计入；聊天仅统计消息数量，不读取消息正文。</p>
            <AreaChart
              labels={labels}
              ariaLabel="每日动态、评论、照片和聊天消息趋势"
              series={[
                { key: 'posts', label: '动态', color: CHART_COLORS[0], values: series.map(item => item.posts) },
                { key: 'comments', label: '评论', color: CHART_COLORS[3], values: series.map(item => item.comments) },
                { key: 'photos', label: '照片', color: CHART_COLORS[1], values: series.map(item => item.photos) },
                { key: 'chat_messages', label: '聊天消息', color: CHART_COLORS[2], values: series.map(item => item.chat_messages) },
              ]}
            />
          </section>

          <section className="admin-pro-panel">
            <h3 className="admin-pro-panel-title">内容增长</h3>
            <p className="admin-pro-panel-sub">每日内容活动总量（动态 + 评论 + 照片 + 聊天消息）。</p>
            <BarChart labels={labels} values={contentTotals} ariaLabel="每日内容活动总量柱状图" />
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
          “内容活跃成员”按当日有发布动态、评论、上传照片、普通留言、发送聊天、表白墙或歌声墙内容的不同账号去重。它不等于登录活跃人数。所有统计只返回聚合数值，不包含账号 ID、邮箱、聊天内容或帖子正文。
        </p>
      </section>
    </div>
  );
}
