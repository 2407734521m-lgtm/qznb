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
// wo55-257：运行耗时 = 更新时间（已完成运行的结束时间）− 开始时间；
// 只有已完成且两端时间都有的运行才算得出，缺失留空、不编造。进行中的
// 运行结束时间未到，不算耗时。
function runDurationMs(run: WorkflowRun): number | null {
  if (run.status !== 'completed' || !run.run_started_at || !run.updated_at) return null;
  const start = new Date(run.run_started_at).getTime();
  const end = new Date(run.updated_at).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return end - start;
}
function formatDuration(ms: number | null): string {
  if (ms === null) return '未记录';
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return totalSeconds + ' 秒';
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return minutes + ' 分 ' + seconds + ' 秒';
  const hours = Math.floor(minutes / 60);
  return hours + ' 小时 ' + (minutes % 60) + ' 分';
}
function statusLabel(run: WorkflowRun) {
  if (run.status !== 'completed') return run.status === 'queued' ? '排队中' : '执行中';
  if (run.conclusion === 'success') return '成功';
  if (run.conclusion === 'failure') return '失败';
  if (run.conclusion === 'cancelled') return '已取消';
  return run.conclusion || '已结束';
}
function statusColor(run: WorkflowRun) {
  if (run.status !== 'completed') return '#d97706';
  return run.conclusion === 'success' ? '#178a68' : run.conclusion === 'failure' ? '#be123c' : '#aab6cc';
}

export default function AdminReleaseCenter() {
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // github-release-monitor 的卡片与列表呈现思路（只借版式，不搬代码、不引后端；
  // 该项目为 AGPL-3.0-only，与本站闭源/自研代码不兼容，故只参考交互、不复制源码）。
  const [workflowFilter, setWorkflowFilter] = useState<'all' | 'deploy' | 'other'>('all');
  // wo55-219 运行记录按结论筛选：成功/失败/已取消/进行中，按内存 runs 的
  // conclusion/status 过滤（GitHub Actions API 返回）；各选项显示条数。
  const [conclusionFilter, setConclusionFilter] = useState<'all' | 'success' | 'failure' | 'cancelled' | 'running'>('all');
  const [sortNewest, setSortNewest] = useState(true);
  // wo55-270：运行记录按提交信息与分支名搜索（大小写不敏感；提交信息取
  // head_commit.message 全文，分支取 head_branch；只筛当前已加载的运行）。
  const [runSearch, setRunSearch] = useState('');
  // wo55-257：按耗时排序切换（关 / 最长在前 / 最短在前）；打开时覆盖时间排序，
  // 算不出耗时的运行排在最后。
  const [durationSort, setDurationSort] = useState<'off' | 'desc' | 'asc'>('off');
  // wo55-312：运行记录按分支名筛选 chips（从内存 runs 列表派生分支名，
  // 附各分支条数；与 wo55-270 的提交信息/分支名搜索叠加，是点选筛选
  // 不是搜索；分支为空的运行归为「未知分支」）。
  const [branchFilter, setBranchFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // wo55-325：刚复制过详情链接的运行 id（按钮文案临时变「已复制」，2 秒后恢复）。
  const [copiedRunId, setCopiedRunId] = useState<number | null>(null);
  // wo55-240：运行记录导出后的轻提示（本页无 setMsg，用行内小字提示，5 秒后自动消失）。
  const [exportNote, setExportNote] = useState('');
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
  // wo55-219 按结论筛选：进行中 = status 未 completed，其余按 conclusion。
  const isConclusionMatch = (run: WorkflowRun) => {
    if (conclusionFilter === 'all') return true;
    if (conclusionFilter === 'running') return run.status !== 'completed';
    return run.status === 'completed' && run.conclusion === conclusionFilter;
  };
  const conclusionCounts = useMemo(() => ({
    all: runs.length,
    success: runs.filter(run => run.status === 'completed' && run.conclusion === 'success').length,
    failure: runs.filter(run => run.status === 'completed' && run.conclusion === 'failure').length,
    cancelled: runs.filter(run => run.status === 'completed' && run.conclusion === 'cancelled').length,
    running: runs.filter(run => run.status !== 'completed').length,
  }), [runs]);
  const filteredRuns = useMemo(() => {
    const list = workflowFilter === 'all' ? runs : workflowFilter === 'deploy' ? runs.filter(isDeployRun) : runs.filter(run => !isDeployRun(run));
    const byConclusion = list.filter(isConclusionMatch);
    // wo55-270：按提交信息与分支名搜索（大小写不敏感；提交信息取
    // head_commit.message 全文，分支取 head_branch）。
    const q = runSearch.trim().toLocaleLowerCase();
    const bySearch = q
      ? byConclusion.filter(run => ((run.head_commit?.message ?? '') + ' ' + (run.head_branch ?? '')).toLocaleLowerCase().includes(q))
      : byConclusion;
    // wo55-312：按分支名点选筛选（分支为空的运行归为「未知分支」）。
    const byBranch = branchFilter === 'all'
      ? bySearch
      : bySearch.filter(run => (run.head_branch?.trim() ? run.head_branch : '未知分支') === branchFilter);
    // wo55-257：按耗时排序打开时按耗时排（缺失耗时排最后），否则按时间排。
    if (durationSort !== 'off') {
      return [...byBranch].sort((a, b) => {
        const da = runDurationMs(a);
        const db = runDurationMs(b);
        if (da === null && db === null) return 0;
        if (da === null) return 1;
        if (db === null) return -1;
        return durationSort === 'desc' ? db - da : da - db;
      });
    }
    const sorted = [...byBranch].sort((a, b) => {
      const ta = new Date(a.run_started_at || a.updated_at).getTime();
      const tb = new Date(b.run_started_at || b.updated_at).getTime();
      return sortNewest ? tb - ta : ta - tb;
    });
    return sorted;
  }, [runs, workflowFilter, conclusionFilter, sortNewest, durationSort, runSearch, branchFilter]);
  // wo55-312：各分支的运行条数（从内存 runs 派生，按条数降序；分支为空
  // 的运行归为「未知分支」）。
  const branchCounts = useMemo(() => {
    const counts = new Map<string, number>();
    runs.forEach(run => {
      const branch = run.head_branch?.trim() ? run.head_branch : '未知分支';
      counts.set(branch, (counts.get(branch) ?? 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [runs]);

  // wo55-240：导出运行记录 CSV（当前内存 runs 列表，不按页面筛选再过滤；
  // 列取 WorkflowRun 已有字段：工作流、运行编号、结论、状态、开始时间、
  // 更新时间、分支、提交、提交说明、详情链接；缺失的列留空，不编造。
  // 无记录时按钮禁用，导出后给轻提示）。
  // wo55-257：再加「耗时」列（开始/更新时间算出，算不出留空）。
  function exportRunsCsv() {
    if (!runs.length) return;
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['工作流', '运行编号', '结论', '状态', '开始时间', '更新时间', '耗时', '分支', '提交', '提交说明', '详情链接'].map(csvCell).join(','),
      ...runs.map(run => [
        run.name,
        String(run.run_number),
        run.conclusion ?? '',
        run.status,
        run.run_started_at ? new Date(run.run_started_at).toLocaleString() : '',
        run.updated_at ? new Date(run.updated_at).toLocaleString() : '',
        runDurationMs(run) === null ? '' : formatDuration(runDurationMs(run)),
        run.head_branch,
        shortSha(run.head_sha),
        (run.head_commit?.message ?? '').split('\n')[0],
        run.html_url,
      ].map(csvCell).join(',')),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `运行记录-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNote(`已导出运行记录 ${runs.length} 条 CSV。`);
    window.setTimeout(() => setExportNote(''), 5000);
  }

  // wo55-325：复制某条运行记录的详情链接（WorkflowRun.html_url，列表与
  // CSV 导出里已有同一链接）；剪贴板不可用时用临时文本域兜底，写法照
  // AdminBackupCenter 的 copyVerifyInfo；复制成功后该行按钮文案临时变
  // 「已复制」，失败时用行内轻提示（exportNote）说明。
  async function copyRunDetailUrl(run: WorkflowRun) {
    if (!run.html_url) return;
    const done = () => {
      setCopiedRunId(run.id);
      window.setTimeout(() => setCopiedRunId(current => (current === run.id ? null : current)), 2000);
    };
    const failed = () => {
      setExportNote('复制失败：当前浏览器不允许访问剪贴板，请点「查看这次运行详情」手动复制地址。');
      window.setTimeout(() => setExportNote(''), 5000);
    };
    try {
      await navigator.clipboard.writeText(run.html_url);
      done();
    } catch {
      const ta = document.createElement('textarea');
      ta.value = run.html_url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        done();
      } catch {
        failed();
      }
      ta.remove();
    }
  }

  // wo55-280：导出当前筛选/搜索后的可见运行记录 CSV（与 wo55-240「导出
  // 全部」并存，另加一个按钮、不改原按钮行为；列与原导出同口径，行取
  // filteredRuns——即当前工作流/结论筛选 + 搜索关键词 + 耗时/时间排序后
  // 的可见列表；无可见记录时按钮禁用）。
  function exportFilteredRunsCsv() {
    if (!filteredRuns.length) return;
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [
      ['工作流', '运行编号', '结论', '状态', '开始时间', '更新时间', '耗时', '分支', '提交', '提交说明', '详情链接'].map(csvCell).join(','),
      ...filteredRuns.map(run => [
        run.name,
        String(run.run_number),
        run.conclusion ?? '',
        run.status,
        run.run_started_at ? new Date(run.run_started_at).toLocaleString() : '',
        run.updated_at ? new Date(run.updated_at).toLocaleString() : '',
        runDurationMs(run) === null ? '' : formatDuration(runDurationMs(run)),
        run.head_branch,
        shortSha(run.head_sha),
        (run.head_commit?.message ?? '').split('\n')[0],
        run.html_url,
      ].map(csvCell).join(',')),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `运行记录-当前筛选-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportNote(`已导出当前筛选 ${filteredRuns.length} 条运行记录 CSV（原「导出运行记录 CSV」仍导全部，不受影响）。`);
    window.setTimeout(() => setExportNote(''), 5000);
  }

  return <div className="admin-release-page" style={{ display: 'grid', gap: 12 }}>
    <section className="admin-pro-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <div>
          <h2 className="admin-pro-panel-title">版本发布中心</h2>
          <p className="admin-pro-panel-sub">当前构建版本、GitHub Actions 部署历史与状态</p>
        </div>
        <button className="mini" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新状态'}</button>
      </div>
      <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#ffffff', border: '1px solid rgba(236,72,153,.12)' }}>
        <div className="admin-pro-panel-sub" style={{ fontSize: 10.5 }}>当前页面构建版本</div>
        <div style={{ fontSize: 21, fontWeight: 850, letterSpacing: '.4px', margin: '5px 0' }}>{shortSha(buildSha)}</div>
        <p className="admin-pro-panel-sub">分支：{buildBranch} · 部署运行编号：{buildRunNumber || '未注入'}</p>
        {buildRunId && <p className="admin-pro-panel-sub">GitHub Actions Run ID：{buildRunId}</p>}
        {buildSha && <a href={repoUrl + '/commit/' + buildSha} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5, marginTop: 7 }}>查看当前构建提交 ↗</a>}
      </div>
    </section>

    {/* 更新提醒横幅：当前页面构建与最新部署不一致时提醒刷新。 */}
    {buildSha && latest && !sameVersion && (
      <section className="admin-pro-callout">
        <div className="admin-pro-callout-title">有新版本已部署，当前页面还是旧构建</div>
        <div className="admin-pro-panel-sub" style={{ marginTop: 4 }}>
          最新部署提交 {shortSha(latest.head_sha)}，当前页面构建 {shortSha(buildSha)}。刷新页面即可用上新版；部署刚完成时可能仍命中缓存，可稍等再刷新。
        </div>
      </section>
    )}

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">最近一次部署</h3>
      {!latest ? <p className="admin-pro-panel-sub">{loading ? '正在读取 GitHub 部署记录…' : '暂时没有读取到部署记录。'}</p> : <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 15 }}>{statusLabel(latest)}</strong>
          <span style={{ color: statusColor(latest), fontSize: 11.5, fontWeight: 800 }}>{latest.conclusion === 'success' ? '部署成功' : latest.status === 'completed' ? '需要检查' : '正在部署'}</span>
        </div>
        <p className="admin-pro-panel-sub" style={{ marginTop: 6 }}>Run #{latest.run_number} · {formatTime(latest.run_started_at || latest.updated_at)}</p>
        <p className="admin-pro-panel-sub" style={{ marginTop: 3 }}>提交：{shortSha(latest.head_sha)} · 分支：{latest.head_branch}</p>
        {latest.head_commit?.message && <div style={{ fontSize: 12, marginTop: 8, overflowWrap: 'anywhere' }}>{latest.head_commit.message.split('\n')[0]}</div>}
        <div style={{ marginTop: 10, padding: 9, borderRadius: 10, background: sameVersion ? '#4ade8012' : '#f0b85a12', border: '1px solid ' + (sameVersion ? '#4ade8030' : '#f0b85a35'), color: sameVersion ? '#178a68' : '#d97706', fontSize: 11.5 }}>
          {sameVersion ? '当前页面构建版本与最近部署提交一致。' : buildSha ? '当前页面构建版本与最新部署记录不一致，请核对部署是否完成。' : '当前页面没有注入构建 SHA，无法自动比较版本。'}
        </div>
        <a href={latest.html_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5, marginTop: 9 }}>查看这次部署详情 ↗</a>
      </>}
      {error && <p style={{ color: '#be123c', fontSize: 11.5, marginBottom: 0 }}>{error}</p>}
    </section>

    {/* 版本卡片：版本号/发布时间/更新说明预览 + 仓库筛选排序。 */}
    <section className="admin-pro-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <h3 className="admin-pro-panel-title">发布历史</h3>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {/* wo55-240：导出运行记录 CSV（当前内存 runs 列表；无记录时禁用并提示）。 */}
          <button type="button" className="mini ghost" data-wo="wo55-240" disabled={!runs.length}
            onClick={exportRunsCsv}
            title={runs.length ? `导出当前内存中的 ${runs.length} 条运行记录为 CSV` : '暂无运行记录可导出'}>
            导出运行记录 CSV{runs.length ? `（${runs.length} 条）` : ''}
          </button>
          {/* wo55-280：只导当前筛选/搜索后的可见记录（与 wo55-240 导出全部并存；无可见记录时禁用）。 */}
          <button type="button" className="mini ghost" data-wo="wo55-280" disabled={!filteredRuns.length}
            onClick={exportFilteredRunsCsv}
            title={filteredRuns.length ? `只导出当前筛选/搜索后的 ${filteredRuns.length} 条可见运行记录为 CSV` : '当前筛选下没有可见的运行记录'}>
            导出当前筛选 CSV{filteredRuns.length ? `（${filteredRuns.length} 条）` : ''}
          </button>
          <button className="mini ghost" onClick={() => setSortNewest(v => !v)}>
            {sortNewest ? '最新在前' : '最旧在前'}
          </button>
          {/* wo55-257：按耗时排序切换（关 → 最长在前 → 最短在前 → 关）；打开时覆盖时间排序。 */}
          <button type="button" className="mini ghost" data-wo="wo55-257" aria-pressed={durationSort !== 'off'}
            onClick={() => setDurationSort(v => v === 'off' ? 'desc' : v === 'desc' ? 'asc' : 'off')}
            title="按运行耗时排序（开始时间到更新时间）；算不出耗时的运行排在最后">
            {durationSort === 'off' ? '按耗时排序' : durationSort === 'desc' ? '耗时最长在前 ↓' : '耗时最短在前 ↑'}
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {([
          ['all', '全部工作流'],
          ['deploy', '仅部署'],
          ['other', '其他工作流'],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={'admin-pro-chip' + (workflowFilter === value ? ' is-active' : '')}
            aria-pressed={workflowFilter === value}
            onClick={() => setWorkflowFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {/* wo55-219 按结论筛选：成功/失败/已取消/进行中，各选项显示条数。 */}
      <div data-wo="wo55-219" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {([
          ['all', '全部结论', conclusionCounts.all],
          ['success', '成功', conclusionCounts.success],
          ['failure', '失败', conclusionCounts.failure],
          ['cancelled', '已取消', conclusionCounts.cancelled],
          ['running', '进行中', conclusionCounts.running],
        ] as const).map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            className={'admin-pro-chip' + (conclusionFilter === value ? ' is-active' : '')}
            aria-pressed={conclusionFilter === value}
            onClick={() => setConclusionFilter(value)}
          >
            {label}（{count}）
          </button>
        ))}
      </div>
      {/* wo55-270：运行记录按提交信息与分支名搜索（大小写不敏感）。 */}
      <label data-wo="wo55-270" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
        <span aria-hidden="true">搜</span>
        <input
          value={runSearch}
          onChange={e => setRunSearch(e.target.value)}
          placeholder="搜索提交信息或分支名…"
          aria-label="按提交信息或分支名搜索运行记录"
          style={{ flex: 1, minWidth: 0, font: 'inherit', fontSize: 13.5, padding: '9px 11px', border: '1px solid #d5dae0', borderRadius: 10, boxSizing: 'border-box' }}
        />
        {runSearch && <button type="button" className="mini ghost" onClick={() => setRunSearch('')}>清除搜索</button>}
      </label>
      {/* wo55-312：运行记录按分支名筛选 chips（从内存 runs 派生分支名，附各分支条数；与结论筛选/搜索叠加）。 */}
      <div data-wo="wo55-312" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }} role="group" aria-label="按分支筛选">
        <span style={{ fontSize: 12.5, color: '#64748b' }}>按分支筛选：</span>
        <button
          type="button"
          className={'admin-pro-chip' + (branchFilter === 'all' ? ' is-active' : '')}
          aria-pressed={branchFilter === 'all'}
          onClick={() => setBranchFilter('all')}
        >
          全部（{runs.length}）
        </button>
        {branchCounts.map(([branch, count]) => (
          <button
            key={branch}
            type="button"
            className={'admin-pro-chip' + (branchFilter === branch ? ' is-active' : '')}
            aria-pressed={branchFilter === branch}
            onClick={() => setBranchFilter(branch)}
          >
            {branch}（{count}）
          </button>
        ))}
      </div>
      {/* wo55-240：导出运行记录后的轻提示。 */}
      {exportNote && <p style={{ fontSize: 12, color: '#178a68', margin: '0 0 10px' }}>{exportNote}</p>}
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
                <div className="admin-pro-panel-sub">{formatTime(run.run_started_at || run.updated_at)} · {run.head_branch} · {run.name}</div>
                {/* wo55-257：耗时列（已完成运行的更新时间 − 开始时间；进行中或缺失时间留空不渲染）。 */}
                {runDurationMs(run) !== null && <div className="admin-pro-panel-sub" data-wo="wo55-257">耗时：{formatDuration(runDurationMs(run))}</div>}
              </div>
              <span className={'admin-pro-status-pill ' + (run.status !== 'completed' ? 'is-warning' : run.conclusion === 'success' ? 'is-healthy' : run.conclusion === 'failure' ? 'is-error' : 'is-waiting')}>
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
            {/* wo55-325：每条运行记录行加「复制详情链接」小按钮，点按复制该 run 的 html_url；html_url 缺失的行不显示按钮。 */}
            {run.html_url ? (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
                <a href={run.html_url} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5 }}>查看这次运行详情 ↗</a>
                <button
                  type="button"
                  className="mini ghost"
                  data-wo="wo55-325"
                  onClick={() => void copyRunDetailUrl(run)}
                  title="复制这次运行的详情链接"
                >
                  {copiedRunId === run.id ? '已复制' : '复制详情链接'}
                </button>
              </div>
            ) : null}
          </div>
        );
      })}
      {/* wo55-270：搜索无匹配时显示空态（带当前关键词与清除搜索的提示）。 */}
      {!loading && filteredRuns.length === 0 && <p className="admin-pro-panel-sub">{runSearch.trim() ? `没有匹配「${runSearch.trim()}」的运行记录，请换个关键词或清除搜索。` : '没有可显示的运行记录。'}</p>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title" style={{ fontSize: 13 }}>发布与回滚边界</h3>
      <p className="admin-pro-panel-sub">此页面读取公开 GitHub Actions 元数据，不使用 GitHub 写入令牌。它可以查看构建和部署状态，但不会直接回滚生产版本。回滚前应先检查数据库迁移是否兼容；代码回滚不能自动撤销数据库数据变更。</p>
      <a href={actionsUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-block', color: '#1d4ed8', fontSize: 11.5, marginTop: 8 }}>打开 GitHub Actions ↗</a>
    </section>
  </div>;
}
