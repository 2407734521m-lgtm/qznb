import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';

type WorkflowRun = {
  id: number;
  name: string;
  path?: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  head_branch: string;
  html_url: string;
  run_number: number;
  run_started_at?: string;
  updated_at: string;
  head_commit?: { message?: string };
};
type WorkflowResponse = { workflow_runs?: WorkflowRun[] };

const panel: React.CSSProperties = {
  background: 'var(--admin-surface, #ffffff)',
  border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 16,
  padding: 15, marginBottom: 11, color: 'var(--admin-text, #172033)',
  boxShadow: 'var(--admin-shadow-card, 0 8px 24px rgba(15,23,42,.045))',
};
const muted: React.CSSProperties = { color: 'var(--admin-muted, #64748b)', fontSize: 11.5, lineHeight: 1.65 };
const repoUrl = 'https://github.com/2407734521m-lgtm/qznb';
const actionsUrl = repoUrl + '/actions';

function shortSha(value?: string) {
  return value ? value.slice(0, 7) : '未知';
}
function formatTime(value?: string) {
  if (!value) return '时间未知';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleString();
}
function statusLabel(run: WorkflowRun) {
  if (run.status !== 'completed') return run.status === 'queued' ? '排队中' : '执行中';
  if (run.conclusion === 'success') return '成功';
  if (run.conclusion === 'failure') return '失败';
  if (run.conclusion === 'cancelled') return '已取消';
  return run.conclusion || '已结束';
}
function statusColor(run: WorkflowRun) {
  if (run.status !== 'completed') return '#a16207';
  return run.conclusion === 'success' ? '#16835d' : run.conclusion === 'failure' ? '#b42336' : '#aab6cc';
}

export default function AdminReleaseCenter() {
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // github-release-monitor 的卡片与列表呈现思路（只借版式，不搬代码、不引后端；
  // 该项目为 AGPL-3.0-only，与本站闭源/自研代码不兼容，故只参考交互、不复制源码）。
  const [workflowFilter, setWorkflowFilter] = useState<'all' | 'deploy' | 'other'>('all');
  const [sortNewest, setSortNewest] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const buildSha = import.meta.env.VITE_GIT_COMMIT_SHA || '';
  const buildBranch = import.meta.env.VITE_BUILD_BRANCH || '—';
  const buildRunId = import.meta.env.VITE_GITHUB_RUN_ID || '';
  const buildRunNumber = import.meta.env.VITE_GITHUB_RUN_NUMBER || '';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('https://api.github.com/repos/2407734521m-lgtm/qznb/actions/runs?per_page=30', {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!response.ok) {
        throw new Error(response.status === 403
          ? 'GitHub API 请求受限，请稍后刷新或打开 Actions 页面核对。'
          : 'GitHub API 返回 HTTP ' + response.status);
      }
      const payload = await response.json() as WorkflowResponse;
      setRuns(Array.isArray(payload.workflow_runs) ? payload.workflow_runs : []);
    } catch (e) {
      setError(adminErrorMessage(e, '读取部署历史失败'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const deployments = useMemo(
    () => runs.filter(run => run.name === 'Deploy to GitHub Pages' || run.path?.endsWith('/deploy.yml')),
    [runs],
  );
  const latest = deployments[0] ?? null;
  const sameVersion = Boolean(buildSha && latest?.head_sha === buildSha);

  // 仓库筛选排序：按工作流筛选，按时间排序。
  const isDeployRun = (run: WorkflowRun) => run.name === 'Deploy to GitHub Pages' || run.path?.endsWith('/deploy.yml');
  const filteredRuns = useMemo(() => {
    const list = workflowFilter === 'all' ? runs : workflowFilter === 'deploy' ? runs.filter(isDeployRun) : runs.filter(run => !isDeployRun(run));
    const sorted = [...list].sort((a, b) => {
      const ta = new Date(a.run_started_at || a.updated_at).getTime();
      const tb = new Date(b.run_started_at || b.updated_at).getTime();
      return sortNewest ? tb - ta : ta - tb;
    });
    return sorted;
  }, [runs, workflowFilter, sortNewest]);

  return <div className="admin-release-page" style={{ display: 'grid', gap: 12 }}>
    <section style={panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 850 }}>版本发布中心</div>
          <div style={muted}>当前构建版本、GitHub Actions 部署历史与状态</div>
        </div>
        <button className="mini" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新状态'}</button>
      </div>
      <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#f8fafc', border: '1px solid #e5eaf2' }}>
        <div style={{ ...muted, fontSize: 10.5 }}>当前页面构建版本</div>
        <div style={{ fontSize: 21, fontWeight: 850, letterSpacing: '.4px', margin: '5px 0' }}>{shortSha(buildSha)}</div>
        <div style={muted}>分支：{buildBranch} · 部署运行编号：{buildRunNumber || '未注入'}</div>
        {buildRunId && <div style={muted}>GitHub Actions Run ID：{buildRunId}</div>}
        {buildSha && <a href={repoUrl + '/commit/' + buildSha} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5, marginTop: 7 }}>查看当前构建提交 ↗</a>}
      </div>
    </section>

    {/* 更新提醒横幅：当前页面构建与最新部署不一致时提醒刷新。 */}
    {buildSha && latest && !sameVersion && (
      <section style={{ ...panel, borderColor: '#f0b85a66', background: '#fdf6e7' }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: '#7c4a03' }}>有新版本已部署，当前页面还是旧构建</div>
        <div style={{ ...muted, marginTop: 4, color: '#8a6a32' }}>
          最新部署提交 {shortSha(latest.head_sha)}，当前页面构建 {shortSha(buildSha)}。刷新页面即可用上新版；部署刚完成时可能仍命中缓存，可稍等再刷新。
        </div>
      </section>
    )}

    <section style={panel}>
      <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 9 }}>最近一次部署</div>
      {!latest ? <p style={muted}>{loading ? '正在读取 GitHub 部署记录…' : '暂时没有读取到部署记录。'}</p> : <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 15 }}>{statusLabel(latest)}</strong>
          <span style={{ color: statusColor(latest), fontSize: 11.5, fontWeight: 800 }}>{latest.conclusion === 'success' ? '部署成功' : latest.status === 'completed' ? '需要检查' : '正在部署'}</span>
        </div>
        <div style={{ ...muted, marginTop: 6 }}>Run #{latest.run_number} · {formatTime(latest.run_started_at || latest.updated_at)}</div>
        <div style={{ ...muted, marginTop: 3 }}>提交：{shortSha(latest.head_sha)} · 分支：{latest.head_branch}</div>
        {latest.head_commit?.message && <div style={{ fontSize: 12, marginTop: 8, overflowWrap: 'anywhere' }}>{latest.head_commit.message.split('\n')[0]}</div>}
        <div style={{ marginTop: 10, padding: 9, borderRadius: 10, background: sameVersion ? '#4ade8012' : '#f0b85a12', border: '1px solid ' + (sameVersion ? '#4ade8030' : '#f0b85a35'), color: sameVersion ? '#16835d' : '#a16207', fontSize: 11.5 }}>
          {sameVersion ? '当前页面构建版本与最近部署提交一致。' : buildSha ? '当前页面构建版本与最新部署记录不一致，请核对部署是否完成。' : '当前页面没有注入构建 SHA，无法自动比较版本。'}
        </div>
        <a href={latest.html_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5, marginTop: 9 }}>查看这次部署详情 ↗</a>
      </>}
      {error && <p style={{ color: '#b42336', fontSize: 11.5, marginBottom: 0 }}>{error}</p>}
    </section>

    {/* 版本卡片：版本号/发布时间/更新说明预览 + 仓库筛选排序。 */}
    <section style={panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 800 }}>发布历史</div>
        <button className="mini ghost" onClick={() => setSortNewest(v => !v)}>
          {sortNewest ? '最新在前' : '最旧在前'}
        </button>
      </div>
      <div className="opsx-chips" style={{ marginBottom: 10 }}>
        {([
          ['all', '全部工作流'],
          ['deploy', '仅部署'],
          ['other', '其他工作流'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="opsx-chip"
            aria-pressed={workflowFilter === value}
            onClick={() => setWorkflowFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {filteredRuns.slice(0, 8).map(run => {
        const expanded = expandedId === run.id;
        const message = run.head_commit?.message ?? '';
        const firstLine = message.split('\n')[0];
        const rest = message.split('\n').slice(1).join('\n').trim();
        return (
          <div key={run.id} className="opsx-ver-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0 }}>
                <div className="opsx-ver-title">Run #{run.run_number} · {shortSha(run.head_sha)}</div>
                <div style={muted}>{formatTime(run.run_started_at || run.updated_at)} · {run.head_branch} · {run.name}</div>
              </div>
              <span className={'opsx-badge ' + (run.status !== 'completed' ? 'opsx-badge-warn' : run.conclusion === 'success' ? 'opsx-badge-ok' : run.conclusion === 'failure' ? 'opsx-badge-bad' : 'opsx-badge-mut')}>
                {statusLabel(run)}
              </span>
            </div>
            {firstLine && <div style={{ fontSize: 12.5, marginTop: 7, overflowWrap: 'anywhere' }}>{firstLine}</div>}
            {rest && (
              <>
                <button type="button" className="mini ghost" style={{ marginTop: 7 }} onClick={() => setExpandedId(expanded ? null : run.id)}>
                  {expanded ? '收起更新说明' : '展开更新说明'}
                </button>
                {expanded && <div className="opsx-pre">{rest}</div>}
              </>
            )}
            <a href={run.html_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5, marginTop: 8 }}>查看这次运行详情 ↗</a>
          </div>
        );
      })}
      {!loading && filteredRuns.length === 0 && <p style={muted}>没有可显示的运行记录。</p>}
    </section>

    <section style={panel}>
      <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>发布与回滚边界</div>
      <div style={muted}>此页面读取公开 GitHub Actions 元数据，不使用 GitHub 写入令牌。它可以查看构建和部署状态，但不会直接回滚生产版本。回滚前应先检查数据库迁移是否兼容；代码回滚不能自动撤销数据库数据变更。</div>
      <a href={actionsUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5, marginTop: 8 }}>打开 GitHub Actions ↗</a>
    </section>
  </div>;
}
