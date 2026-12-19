import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog, promptDialog } from '../lib/dialog';
import AdminStatCard from './admin-pro/AdminStatCard';
import AdminDateTimePicker from './AdminDateTimePicker';

type BucketSummary = {
  bucket_id: string;
  is_public: boolean;
  object_count: number;
  total_bytes: number;
};
type BackupLog = {
  id: number;
  scope: 'database' | 'storage' | 'full' | string;
  status: string;
  note: string | null;
  created_at: string;
  created_by_name: string;
};
type BackupOverview = {
  generated_at: string;
  database_size_bytes: number;
  public_table_count: number;
  storage_buckets: BucketSummary[];
  manual_backup_count: number;
  latest_manual_backup_at: string | null;
  manual_backup_logs: BackupLog[];
};
type AutoBackupRun = {
  id: number;
  started_at: string;
  finished_at: string | null;
  status: string;
  file_path?: string | null;
  file_size: number | null;
  sha256?: string | null;
  table_count?: number | null;
  total_rows: number | null;
  reconcile_ok: boolean | null;
  detail?: string;
};
type AutoBackupStatus = {
  latest: AutoBackupRun | null;
  last_success_at: string | null;
  stale: boolean;
  recent: AutoBackupRun[];
};

const autoStatusNames: Record<string, string> = {
  success: '成功',
  failed: '失败',
  running: '运行中',
};


function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

const scopeNames: Record<string, string> = {
  database: '数据库导出',
  storage: 'Storage 对象导出',
  full: '数据库 + Storage 完整备份',
};

export default function AdminBackupCenter({ setMsg }: { setMsg: (message: string) => void }) {
  const [data, setData] = useState<BackupOverview | null>(null);
  const [auto, setAuto] = useState<AutoBackupStatus | null>(null);
  const [autoError, setAutoError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  // wo55-239：恢复点按备份范围筛选（只影响展示）。AutoBackupRun 没有 scope
  // 字段：每晚自动备份只做数据库导出（见下方「每晚自动备份」说明），所以
  // 恢复点全部属于数据库导出；Storage 对象导出暂无自动恢复点，条数为 0，
  // 不编造。文案复用 scopeNames 的 database/storage 映射。
  const [restoreScopeFilter, setRestoreScopeFilter] = useState<'all' | 'database' | 'storage'>('all');
  // wo55-324：恢复点按状态筛选 chips（只影响展示、不删恢复点）。
  // 状态值只取文件里 autoStatusNames 已有的键（success 成功 / failed
  // 失败 / running 运行中），不在代码里硬编造不存在的状态值；若服务端
  // 返回 autoStatusNames 之外的状态值，也按原值列出、标签用原值。
  // 条数口径：按 admin_backup_latest 返回的 recent 全部恢复点统计（不含
  // 范围/日期/状态筛选本身），与 wo55-239 范围条数同口径；与 wo55-239
  // 范围筛选、wo55-269 日期范围筛选叠加生效。
  const [restoreStatusFilter, setRestoreStatusFilter] = useState('all');
  // wo55-269：恢复点按备份日期范围筛选（只影响展示、不删恢复点）。
  // 恢复点的时间字段是 started_at（AutoBackupRun 没有 created_at 字段，
  // 见上方类型定义），按 started_at 落在起止区间内筛选。
  const [restoreDateOpen, setRestoreDateOpen] = useState(false);
  const [restoreFrom, setRestoreFrom] = useState('');
  const [restoreTo, setRestoreTo] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data: result, error: rpcError } = await supabase.rpc('admin_backup_overview');
    if (rpcError) {
      setError(adminErrorMessage(rpcError));
      setData(null);
    } else {
      setData(result as BackupOverview);
    }
    const { data: autoResult, error: autoRpcError } = await supabase.rpc('admin_backup_latest');
    if (autoRpcError) {
      setAutoError(adminErrorMessage(autoRpcError));
      setAuto(null);
    } else {
      setAutoError('');
      setAuto(autoResult as AutoBackupStatus);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function recordBackup(scope: 'database' | 'storage' | 'full') {
    const scopeName = scopeNames[scope];
    const confirmed = await confirmDialog(
      '请确认你已经实际完成「' + scopeName + '」，并检查导出文件存在且可以打开。这里只登记人工核验记录，不会自动生成、下载或验证备份文件。',
      { confirmText: '我已完成并核验' },
    );
    if (!confirmed) return;
    const note = await promptDialog('记录导出文件保存位置及核验方式（8–500 字）。不要填写密码、密钥或验证码。', {
      placeholder: '例如：文件保存在个人离线备份目录，已检查文件大小与可读取性。',
    });
    if (!note || note.trim().length < 8) {
      setMsg('未登记：请填写至少 8 个字的备份位置与核验说明。');
      return;
    }
    setBusy(scope);
    const { data: id, error: rpcError } = await supabase.rpc('admin_record_manual_backup', {
      p_scope: scope,
      p_note: note.trim(),
    });
    setBusy(null);
    if (rpcError) {
      setMsg('备份记录登记失败：' + adminErrorMessage(rpcError));
      return;
    }
    setMsg('已登记人工备份核验记录 #' + id + '。这不是系统自动备份。');
    await load();
  }

  // wo55-222 复制校验信息：把该恢复点完整的 sha256 与文件路径复制进剪贴板
  //（页面只截断显示前 32 位）；剪贴板不可用时用临时文本域兜底，写法照
  // AdminNotificationCenter 的复制。数据来自 admin_backup_latest 返回的 AutoBackupRun。
  async function copyVerifyInfo(run: AutoBackupRun) {
    const text = 'sha256：' + (run.sha256 ?? '未记录') + '\n文件路径：' + (run.file_path ?? '未记录');
    try {
      await navigator.clipboard.writeText(text);
      setMsg('已复制该恢复点的校验信息（sha256 与文件路径）。');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setMsg('已复制该恢复点的校验信息（sha256 与文件路径）。');
      } catch {
        setMsg('复制失败：当前浏览器不允许访问剪贴板，请手动复制。');
      }
      ta.remove();
    }
  }

  const buckets = data?.storage_buckets ?? [];
  const objectCount = buckets.reduce((sum, item) => sum + item.object_count, 0);
  const totalBytes = buckets.reduce((sum, item) => sum + item.total_bytes, 0);

  // wo55-239：恢复点按范围的条数与可见列表（自动备份只做数据库导出，
  // 全部恢复点都属数据库导出，Storage 对象导出为 0）。
  const restoreRuns = auto?.recent ?? [];
  const restoreScopeCounts = { all: restoreRuns.length, database: restoreRuns.length, storage: 0 };
  // wo55-324：各状态的恢复点条数（按 recent 全部恢复点统计）；选项只列
  // 实际出现过的状态值，先按 autoStatusNames 的键顺序（成功/失败/运行中），
  // 其余未知状态值排在后面；当前选中的状态即使刷新后暂无记录也保留在选项里。
  const restoreStatusCounts: Record<string, number> = {};
  restoreRuns.forEach(run => { restoreStatusCounts[run.status] = (restoreStatusCounts[run.status] ?? 0) + 1; });
  const restoreStatusOptions = [
    ...Object.keys(autoStatusNames).filter(key => (restoreStatusCounts[key] ?? 0) > 0),
    ...Object.keys(restoreStatusCounts).filter(key => !(key in autoStatusNames)),
  ];
  if (restoreStatusFilter !== 'all' && !restoreStatusOptions.includes(restoreStatusFilter)) restoreStatusOptions.push(restoreStatusFilter);
  // wo55-269：日期范围再筛一层（只影响展示；未打开日期筛选时不过滤）。
  // wo55-324：状态再筛一层（只影响展示；与范围/日期筛选叠加）。
  const visibleRestoreRuns = (restoreScopeFilter === 'storage' ? [] : restoreRuns).filter(run => {
    if (restoreStatusFilter !== 'all' && run.status !== restoreStatusFilter) return false;
    if (!restoreDateOpen) return true;
    const t = run.started_at ? new Date(run.started_at).getTime() : 0;
    if (restoreFrom && t < new Date(restoreFrom).getTime()) return false;
    if (restoreTo && t > new Date(restoreTo).getTime()) return false;
    return true;
  });

  // wo55-256：恢复点列表一键导出 CSV。列：备份时间、范围、大小、sha256 前 12 位、
  // 文件路径；取已有内存列表（当前范围筛选后的可见恢复点），缺失字段留空、不编造。
  function exportRestoreRunsCsv() {
    if (!visibleRestoreRuns.length) { setMsg('当前范围内没有恢复点可导出。'); return; }
    const csvCell = (v: string) => '"' + v.replace(/"/g, '""') + '"';
    const lines = [
      ['备份时间', '范围', '大小', 'sha256（前 12 位）', '文件路径'].map(csvCell).join(','),
      ...visibleRestoreRuns.map(run => [
        run.started_at ? new Date(run.started_at).toLocaleString() : '',
        scopeNames.database,
        run.file_size != null ? formatBytes(run.file_size) : '',
        run.sha256 ? run.sha256.slice(0, 12) : '',
        run.file_path ?? '',
      ].map(csvCell).join(',')),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '恢复点列表-' + stamp + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setMsg('已导出当前范围内的 ' + visibleRestoreRuns.length + ' 个恢复点为 CSV。');
  }

  // 恢复演练（St0r 的“定时恢复演练 + checksum 校验”思路，只借版式与流程）：
  // 本站没有一键恢复接口，演练 = 两次站内确认后，给出该恢复点的恢复手册
  //（文件路径、sha256、行数与对账结果），由管理员在临时库用 pg_restore 验证，
  // 绝不直接覆盖生产。
  async function rehearseRestore(run: AutoBackupRun) {
    const ok = await confirmDialog(
      '对恢复点 ' + new Date(run.started_at).toLocaleString() + ' 做恢复演练？\n'
      + '演练只在临时库验证该备份能不能恢复，不会动生产数据。'
      + (run.sha256 ? '\n校验值 sha256：' + run.sha256.slice(0, 16) + '…' : ''),
      { confirmText: '确认演练恢复点' },
    );
    if (!ok) return;
    const ok2 = await confirmDialog(
      '再次确认：演练恢复点 ' + new Date(run.started_at).toLocaleString() + '。\n'
      + '恢复前请先确认临时库已就绪；生产恢复可能覆盖新数据并造成停机。',
      { confirmText: '确认，开始演练', danger: true },
    );
    if (!ok2) return;
    setMsg(
      '恢复演练手册（恢复点 ' + new Date(run.started_at).toLocaleString() + '）：'
      + '文件 ' + (run.file_path ?? '私有桶 db-backups 内') + '，大小 ' + formatBytes(run.file_size ?? 0)
      + '，行数 ' + (run.total_rows == null ? '未知' : run.total_rows.toLocaleString())
      + '，sha256 ' + (run.sha256 ?? '未记录') + '，恢复对账'
      + (run.reconcile_ok == null ? '未记录' : run.reconcile_ok ? '通过' : '未通过')
      + '。请先在临时库 pg_restore 验证，通过后再决定是否动生产。',
    );
  }

  return <div className="admin-backup-page" style={{ display: 'grid', gap: 12 }}>
    <section className="admin-pro-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div>
          <h2 className="admin-pro-panel-title">备份与灾备中心</h2>
          <p className="admin-pro-panel-sub">数据库自动备份、Storage 对象与人工备份记录</p>
        </div>
        <button className="mini" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
      </div>
      <div className="admin-pro-callout" style={{ marginTop: 12 }}>
        <div className="admin-pro-callout-title">当前组织为 Supabase Free 套餐</div>
        <div className="admin-pro-panel-sub" style={{ marginTop: 4 }}>Free 套餐不包含每日自动数据库备份，本站已自建每晚自动备份（导出后做恢复对账，文件存私有桶，保留 14 天）。自动备份只含数据库与 Storage 对象计数清单，照片、音频等文件本体仍需单独备份。升级套餐后应重新核对备份能力。</div>
      </div>
      {error && <p style={{ color: '#be123c', fontSize: 12.5 }}>读取失败：{error}</p>}
      {data && <p className="admin-pro-panel-sub" style={{ marginTop: 8 }}>数据采样时间：{new Date(data.generated_at).toLocaleString()}</p>}
    </section>

    {loading && !data ? <section className="admin-pro-panel"><p className="admin-pro-panel-sub">正在检查数据库与存储…</p></section> : null}
    {data && <>
      {/* 备份任务列表（St0r 任务列表版式）：任务、执行进度、保留策略。 */}
      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">备份任务</h3>
        <div className="opsx-task-row">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>每晚自动备份 · 03:30</div>
            <div className="admin-pro-panel-sub">数据库导出 + 恢复对账，文件存私有桶 db-backups</div>
          </div>
          <span className={'admin-pro-status-pill ' + (auto?.latest?.status === 'success' ? 'is-healthy' : auto?.latest?.status === 'running' ? 'is-warning' : auto?.latest ? 'is-error' : 'is-waiting')}>
            {auto?.latest ? (autoStatusNames[auto.latest.status] ?? auto.latest.status) : '暂无记录'}
          </span>
        </div>
        <div className="opsx-task-row">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>人工备份登记</div>
            <div className="admin-pro-panel-sub">已登记 {data.manual_backup_count} 条 · 最近 {data.latest_manual_backup_at ? new Date(data.latest_manual_backup_at).toLocaleDateString() : '无记录'}</div>
          </div>
          <span className="admin-pro-status-pill is-waiting">人工核验</span>
        </div>
        {auto?.latest?.status === 'running' && <div style={{ marginTop: 10 }}>
          <div className="admin-pro-panel-sub" style={{ marginBottom: 6 }}>正在执行备份…（执行进度由服务端推进，这里只显示运行状态）</div>
          <div className="opsx-progress" role="progressbar" aria-label="备份执行中"><i /></div>
        </div>}
        <div className="admin-pro-panel-sub" style={{ marginTop: 10 }}>
          保留策略：自动备份文件保留 14 天，过期由服务端清理；人工登记不设过期，只记核验凭证。
          每次自动备份记录 sha256 校验值与恢复对账结果，见下方恢复点。
        </div>
      </section>

      <section className="admin-pro-stat-grid" aria-label="备份规模">
        <AdminStatCard label="数据库大小" value={formatBytes(data.database_size_bytes)} hint="Supabase 数据库导出规模" />
        <AdminStatCard label="公开 Schema 表数" value={data.public_table_count.toLocaleString()} hint="public 下的表数量" />
        <AdminStatCard label="Storage 对象数" value={objectCount.toLocaleString()} hint="各分桶对象合计" />
        <AdminStatCard label="Storage 对象元数据总大小" value={formatBytes(totalBytes)} hint="只计元数据，不含文件本体备份" />
        <AdminStatCard label="人工备份登记数" value={data.manual_backup_count.toLocaleString()} hint="人工核验登记条数" />
        <AdminStatCard label="最近人工备份" value={data.latest_manual_backup_at ? new Date(data.latest_manual_backup_at).toLocaleDateString() : '无记录'} hint="最近一次人工登记日期" />
      </section>

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">自动备份（每晚 03:30）</h3>
        {autoError && <p style={{ color: '#be123c', fontSize: 12.5 }}>自动备份状态读取失败：{autoError}</p>}
        {!auto && !autoError && <p className="admin-pro-panel-sub">正在读取自动备份状态…</p>}
        {auto && !auto.latest && <p className="admin-pro-panel-sub">暂无自动备份记录。首次运行在今晚 03:30，或在 GitHub Actions 里手动触发 Nightly DB backup。</p>}
        {auto && auto.latest && <>
          {auto.stale && <div style={{ marginBottom: 9, padding: 10, borderRadius: 12, border: '1px solid #f43f5e55', background: '#f43f5e12', color: '#be123c', fontSize: 12.5, fontWeight: 700 }}>
            已超过 48 小时没有成功的自动备份，请检查 GitHub Actions 的 Nightly DB backup 运行记录。
          </div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid #f8fafc' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>最近一次：{autoStatusNames[auto.latest.status] ?? auto.latest.status}</div>
              <div className="admin-pro-panel-sub">
                {new Date(auto.latest.started_at).toLocaleString()}
                {auto.latest.file_size != null ? ` · ${formatBytes(auto.latest.file_size)}` : ''}
                {auto.latest.total_rows != null ? ` · ${auto.latest.total_rows.toLocaleString()} 行` : ''}
                {auto.latest.reconcile_ok != null ? ` · 恢复对账${auto.latest.reconcile_ok ? '通过' : '未通过'}` : ''}
              </div>
              {auto.latest.detail && <div style={{ fontSize: 12, marginTop: 4, overflowWrap: 'anywhere' }}>{auto.latest.detail}</div>}
            </div>
            <span style={{ fontSize: 10.5, flexShrink: 0, color: auto.latest.status === 'success' ? '#178a68' : '#be123c' }}>
              {auto.latest.status === 'success' ? '已验证可恢复' : '需关注'}
            </span>
          </div>
          <div className="admin-pro-panel-sub" style={{ marginTop: 8 }}>
            最近成功：{auto.last_success_at ? new Date(auto.last_success_at).toLocaleString() : '尚无成功记录'}。
            备份文件存私有桶 db-backups，保留 14 天；恢复前先在临时库验证，不要直接覆盖生产。
          </div>
          {auto.recent.length > 1 && <div style={{ marginTop: 8 }}>
            {auto.recent.slice(1).map(run => <div key={run.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '7px 0', borderBottom: '1px solid #f8fafc' }}>
              <span style={{ fontSize: 12 }}>{new Date(run.started_at).toLocaleString()}</span>
              <span style={{ fontSize: 12, color: run.status === 'success' ? '#178a68' : '#be123c' }}>
                {autoStatusNames[run.status] ?? run.status}{run.reconcile_ok != null ? ` · 对账${run.reconcile_ok ? '通过' : '未通过'}` : ''}
              </span>
            </div>)}
          </div>}
        </>}
      </section>

      {/* 恢复点浏览（St0r 恢复点浏览版式）：每条自动备份即一个恢复点，带 checksum 与对账状态。 */}
      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">恢复点浏览</h3>
        <p className="admin-pro-panel-sub">每条成功的自动备份就是一个恢复点。恢复演练先在临时库验证，不直接覆盖生产；演练前会两次确认。</p>
        {/* wo55-239：恢复点按备份范围筛选 chips（全部 / 数据库导出 / Storage 对象导出，附各范围条数；只影响展示）。 */}
        {/* wo55-256：恢复点列表一键导出 CSV（当前范围筛选后的可见恢复点）。 */}
        <div data-wo="wo55-239" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} role="group" aria-label="按备份范围筛选恢复点">
          {([
            ['all', '全部'],
            ['database', scopeNames.database],
            ['storage', scopeNames.storage],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={'admin-pro-chip' + (restoreScopeFilter === value ? ' is-active' : '')}
              aria-pressed={restoreScopeFilter === value}
              onClick={() => setRestoreScopeFilter(value)}
            >
              {label}（{restoreScopeCounts[value]}）
            </button>
          ))}
          <button
            type="button"
            className="mini ghost"
            data-wo="wo55-256"
            disabled={!visibleRestoreRuns.length}
            title={visibleRestoreRuns.length ? `导出当前范围内的 ${visibleRestoreRuns.length} 个恢复点为 CSV` : '当前范围内暂无恢复点可导出'}
            onClick={exportRestoreRunsCsv}
          >
            导出恢复点 CSV{visibleRestoreRuns.length ? `（${visibleRestoreRuns.length} 条）` : ''}
          </button>
        </div>
        {/* wo55-324：恢复点按状态筛选 chips（全部 / 成功 / 失败 / 运行中，只列实际存在的状态值，附条数；与范围/日期筛选叠加，只影响展示、不删恢复点）。 */}
        <div data-wo="wo55-324" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} role="group" aria-label="按备份状态筛选恢复点">
          <button
            type="button"
            className={'admin-pro-chip' + (restoreStatusFilter === 'all' ? ' is-active' : '')}
            aria-pressed={restoreStatusFilter === 'all'}
            onClick={() => setRestoreStatusFilter('all')}
          >
            全部（{restoreRuns.length}）
          </button>
          {restoreStatusOptions.map(key => (
            <button
              key={key}
              type="button"
              className={'admin-pro-chip' + (restoreStatusFilter === key ? ' is-active' : '')}
              aria-pressed={restoreStatusFilter === key}
              onClick={() => setRestoreStatusFilter(key)}
            >
              {autoStatusNames[key] ?? key}（{restoreStatusCounts[key] ?? 0}）
            </button>
          ))}
        </div>
        {/* wo55-269：恢复点按备份日期范围筛选（只筛选展示、不删恢复点；时间取恢复点 started_at）。 */}
        <div data-wo="wo55-269" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} role="group" aria-label="按备份日期筛选恢复点">
          <button
            type="button"
            className={'admin-pro-chip' + (restoreDateOpen ? ' is-active' : '')}
            aria-pressed={restoreDateOpen}
            onClick={() => {
              if (!restoreDateOpen) {
                const start = new Date(); start.setHours(0, 0, 0, 0);
                setRestoreFrom(start.toISOString());
                setRestoreTo(new Date().toISOString());
              }
              setRestoreDateOpen(v => !v);
            }}
          >
            按备份日期筛选
          </button>
          {restoreDateOpen && <span style={{ fontSize: 12, color: '#64748b' }}>备份时间在区间内：{restoreFrom ? new Date(restoreFrom).toLocaleString() : '未设起点'} 至 {restoreTo ? new Date(restoreTo).toLocaleString() : '未设终点'}</span>}
          {restoreDateOpen && <button type="button" className="mini ghost" onClick={() => { setRestoreDateOpen(false); setRestoreFrom(''); setRestoreTo(''); }}>清除日期筛选</button>}
        </div>
        {restoreDateOpen && (
          <div data-wo="wo55-269" style={{ display: 'grid', gap: 10, marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 12.5, marginBottom: 6 }}>起始日期</div>
              <AdminDateTimePicker value={restoreFrom || new Date().toISOString()} onChange={setRestoreFrom} hint="range" />
            </div>
            <div>
              <div style={{ fontSize: 12.5, marginBottom: 6 }}>结束日期</div>
              <AdminDateTimePicker value={restoreTo || new Date().toISOString()} onChange={setRestoreTo} hint="range" />
            </div>
            <p className="admin-pro-panel-sub" style={{ margin: 0 }}>只筛选展示，不会删除任何恢复点。</p>
          </div>
        )}
        {!auto?.recent.length ? <p className="admin-pro-panel-sub">暂无恢复点。</p> : visibleRestoreRuns.length === 0 ? <p className="admin-pro-panel-sub">{restoreDateOpen ? '该日期范围内暂无恢复点，试试放宽日期或点「清除日期筛选」。' : '该范围内暂无恢复点。自动备份只做数据库导出；Storage 对象需另外导出，见下方人工备份登记。'}</p> : visibleRestoreRuns.map(run => (
          <div key={run.id} className="opsx-task-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{new Date(run.started_at).toLocaleString()}</div>
              <div className="admin-pro-panel-sub">
                {autoStatusNames[run.status] ?? run.status}
                {run.file_size != null ? ` · ${formatBytes(run.file_size)}` : ''}
                {run.total_rows != null ? ` · ${run.total_rows.toLocaleString()} 行` : ''}
                {run.reconcile_ok != null ? ` · 恢复对账${run.reconcile_ok ? '通过' : '未通过'}` : ''}
              </div>
              {run.sha256 && <div className="opsx-mono" style={{ marginTop: 3, color: '#64748b' }}>sha256：{run.sha256.slice(0, 32)}…</div>}
              {run.file_path && <div className="opsx-mono" style={{ color: '#64748b' }}>{run.file_path}</div>}
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'flex-start' }}>
              {/* wo55-222 复制校验信息：复制该条完整的 sha256 与文件路径；两者都没有时禁用。 */}
              <button
                type="button"
                className="mini ghost"
                data-wo="wo55-222"
                disabled={!run.sha256 && !run.file_path}
                title={!run.sha256 && !run.file_path ? '该恢复点没有记录校验信息' : undefined}
                onClick={() => void copyVerifyInfo(run)}
              >
                复制校验信息
              </button>
              <button
                type="button"
                className="mini ghost"
                disabled={run.status !== 'success' || busy !== null}
                title={run.status !== 'success' ? '只有成功的备份才能演练恢复' : undefined}
                onClick={() => void rehearseRestore(run)}
                style={{ flexShrink: 0 }}
              >
                恢复演练
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">Storage 分桶清单</h3>
        {buckets.map(bucket => <div key={bucket.bucket_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid #f8fafc' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>{bucket.bucket_id}</div>
            <div className="admin-pro-panel-sub">{bucket.is_public ? '公开桶' : '私有桶'}</div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ fontSize: 12.5 }}>{bucket.object_count} 个对象</div>
            <div className="admin-pro-panel-sub">{formatBytes(bucket.total_bytes)}</div>
          </div>
        </div>)}
        <p className="admin-pro-panel-sub" style={{ margin: '9px 0 0' }}>这里只统计对象元数据，不读取文件内容。数据库备份不包含 Storage 对象本身。</p>
      </section>

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">人工备份登记</h3>
        <p className="admin-pro-panel-sub">登记前请先在 Supabase 或其他安全环境完成导出，并确认文件存在、大小合理且可读取。登记功能只记录人工确认，不会创建备份。</p>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {(['database', 'storage', 'full'] as const).map(scope => <button key={scope} className="mini" disabled={busy !== null} onClick={() => void recordBackup(scope)}>
            {busy === scope ? '登记中…' : '登记' + scopeNames[scope]}
          </button>)}
        </div>
      </section>

      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">最近备份记录</h3>
        {data.manual_backup_logs.length === 0 ? <p className="admin-pro-panel-sub">目前没有人工备份登记记录。不能据此推断没有外部备份，但本系统没有可验证的备份凭证。</p>
          : data.manual_backup_logs.map(item => <div key={item.id} style={{ padding: '9px 0', borderBottom: '1px solid #f8fafc' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>{scopeNames[item.scope] || item.scope}</strong>
              <span style={{ fontSize: 10.5, color: '#178a68' }}>人工登记</span>
            </div>
            <div className="admin-pro-panel-sub" style={{ marginTop: 3 }}>{new Date(item.created_at).toLocaleString()} · {item.created_by_name}</div>
            {item.note && <div style={{ fontSize: 12, marginTop: 5, overflowWrap: 'anywhere' }}>{item.note}</div>}
          </div>)}
      </section>
    </>}

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title" style={{ fontSize: 13 }}>备份入口与恢复边界</h3>
      <div className="admin-pro-panel-sub">自动备份文件在私有桶 db-backups（.dump 格式，恢复用 pg_restore，先恢复到临时库核对再决定是否动生产）。Supabase 官方备份入口：Dashboard → Database → Backups。Storage 文件需要另外导出，不能只备份数据库元数据。生产恢复可能覆盖新数据并造成停机；当前中心不会提供未经确认的一键恢复。</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <a href="https://supabase.com/dashboard/project/ldypnxxxgscibopgiaso/database/backups/scheduled" target="_blank" rel="noreferrer" style={{ color: '#1d4ed8', fontSize: 11.5 }}>打开数据库备份页 ↗</a>
        <a href="https://supabase.com/dashboard/project/ldypnxxxgscibopgiaso/storage/buckets" target="_blank" rel="noreferrer" style={{ color: '#1d4ed8', fontSize: 11.5 }}>打开 Storage 分桶页 ↗</a>
      </div>
    </section>
  </div>;
}
