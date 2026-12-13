import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog, promptDialog } from '../lib/dialog';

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

const panel: React.CSSProperties = {
  background: 'var(--admin-surface, #ffffff)',
  border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 16,
  padding: 15, marginBottom: 11, color: 'var(--admin-text, #172033)',
  boxShadow: 'var(--admin-shadow-card, 0 8px 24px rgba(15,23,42,.045))',
};
const muted: React.CSSProperties = { color: 'var(--admin-muted, #64748b)', fontSize: 11.5, lineHeight: 1.65 };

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

  const buckets = data?.storage_buckets ?? [];
  const objectCount = buckets.reduce((sum, item) => sum + item.object_count, 0);
  const totalBytes = buckets.reduce((sum, item) => sum + item.total_bytes, 0);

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
    <section style={panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 850 }}>备份与灾备中心</div>
          <div style={muted}>数据库自动备份、Storage 对象与人工备份记录</div>
        </div>
        <button className="mini" disabled={loading} onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
      </div>
      <div style={{ marginTop: 12, padding: 11, borderRadius: 12, border: '1px solid #f0b85a55', background: '#f0b85a12' }}>
        <div style={{ color: '#a16207', fontSize: 13, fontWeight: 800 }}>当前组织为 Supabase Free 套餐</div>
        <div style={{ ...muted, color: '#8a6a32', marginTop: 4 }}>Free 套餐不包含每日自动数据库备份，本站已自建每晚自动备份（导出后做恢复对账，文件存私有桶，保留 14 天）。自动备份只含数据库与 Storage 对象计数清单，照片、音频等文件本体仍需单独备份。升级套餐后应重新核对备份能力。</div>
      </div>
      {error && <p style={{ color: '#b42336', fontSize: 12.5 }}>读取失败：{error}</p>}
      {data && <div style={{ ...muted, marginTop: 8 }}>数据采样时间：{new Date(data.generated_at).toLocaleString()}</div>}
    </section>

    {loading && !data ? <section style={panel}><p style={muted}>正在检查数据库与存储…</p></section> : null}
    {data && <>
      {/* 备份任务列表（St0r 任务列表版式）：任务、执行进度、保留策略。 */}
      <section style={panel}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6 }}>备份任务</div>
        <div className="opsx-task-row">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>每晚自动备份 · 03:30</div>
            <div style={muted}>数据库导出 + 恢复对账，文件存私有桶 db-backups</div>
          </div>
          <span className={'opsx-badge ' + (auto?.latest?.status === 'success' ? 'opsx-badge-ok' : auto?.latest?.status === 'running' ? 'opsx-badge-warn' : auto?.latest ? 'opsx-badge-bad' : 'opsx-badge-mut')}>
            {auto?.latest ? (autoStatusNames[auto.latest.status] ?? auto.latest.status) : '暂无记录'}
          </span>
        </div>
        <div className="opsx-task-row">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>人工备份登记</div>
            <div style={muted}>已登记 {data.manual_backup_count} 条 · 最近 {data.latest_manual_backup_at ? new Date(data.latest_manual_backup_at).toLocaleDateString() : '无记录'}</div>
          </div>
          <span className="opsx-badge opsx-badge-mut">人工核验</span>
        </div>
        {auto?.latest?.status === 'running' && <div style={{ marginTop: 10 }}>
          <div style={{ ...muted, marginBottom: 6 }}>正在执行备份…（执行进度由服务端推进，这里只显示运行状态）</div>
          <div className="opsx-progress" role="progressbar" aria-label="备份执行中"><i /></div>
        </div>}
        <div style={{ ...muted, marginTop: 10 }}>
          保留策略：自动备份文件保留 14 天，过期由服务端清理；人工登记不设过期，只记核验凭证。
          每次自动备份记录 sha256 校验值与恢复对账结果，见下方恢复点。
        </div>
      </section>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 9 }}>
        {[
          ['数据库大小', formatBytes(data.database_size_bytes)],
          ['公开 Schema 表数', data.public_table_count.toLocaleString()],
          ['Storage 对象数', objectCount.toLocaleString()],
          ['Storage 对象元数据总大小', formatBytes(totalBytes)],
          ['人工备份登记数', data.manual_backup_count.toLocaleString()],
          ['最近人工备份', data.latest_manual_backup_at ? new Date(data.latest_manual_backup_at).toLocaleDateString() : '无记录'],
        ].map(([label, value]) => <div key={label} style={{ padding: 12, borderRadius: 13, background: '#f8fafc', border: '1px solid #e5eaf2' }}>
          <div style={muted}>{label}</div>
          <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4, overflowWrap: 'anywhere' }}>{value}</div>
        </div>)}
      </section>

      <section style={panel}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6 }}>自动备份（每晚 03:30）</div>
        {autoError && <p style={{ color: '#b42336', fontSize: 12.5 }}>自动备份状态读取失败：{autoError}</p>}
        {!auto && !autoError && <p style={muted}>正在读取自动备份状态…</p>}
        {auto && !auto.latest && <p style={muted}>暂无自动备份记录。首次运行在今晚 03:30，或在 GitHub Actions 里手动触发 Nightly DB backup。</p>}
        {auto && auto.latest && <>
          {auto.stale && <div style={{ marginBottom: 9, padding: 10, borderRadius: 12, border: '1px solid #b4233655', background: '#b4233612', color: '#b42336', fontSize: 12.5, fontWeight: 700 }}>
            已超过 48 小时没有成功的自动备份，请检查 GitHub Actions 的 Nightly DB backup 运行记录。
          </div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid #f8fafc' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>最近一次：{autoStatusNames[auto.latest.status] ?? auto.latest.status}</div>
              <div style={muted}>
                {new Date(auto.latest.started_at).toLocaleString()}
                {auto.latest.file_size != null ? ` · ${formatBytes(auto.latest.file_size)}` : ''}
                {auto.latest.total_rows != null ? ` · ${auto.latest.total_rows.toLocaleString()} 行` : ''}
                {auto.latest.reconcile_ok != null ? ` · 恢复对账${auto.latest.reconcile_ok ? '通过' : '未通过'}` : ''}
              </div>
              {auto.latest.detail && <div style={{ fontSize: 12, marginTop: 4, overflowWrap: 'anywhere' }}>{auto.latest.detail}</div>}
            </div>
            <span style={{ fontSize: 10.5, flexShrink: 0, color: auto.latest.status === 'success' ? '#16835d' : '#b42336' }}>
              {auto.latest.status === 'success' ? '已验证可恢复' : '需关注'}
            </span>
          </div>
          <div style={{ ...muted, marginTop: 8 }}>
            最近成功：{auto.last_success_at ? new Date(auto.last_success_at).toLocaleString() : '尚无成功记录'}。
            备份文件存私有桶 db-backups，保留 14 天；恢复前先在临时库验证，不要直接覆盖生产。
          </div>
          {auto.recent.length > 1 && <div style={{ marginTop: 8 }}>
            {auto.recent.slice(1).map(run => <div key={run.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '7px 0', borderBottom: '1px solid #f8fafc' }}>
              <span style={{ fontSize: 12 }}>{new Date(run.started_at).toLocaleString()}</span>
              <span style={{ fontSize: 12, color: run.status === 'success' ? '#16835d' : '#b42336' }}>
                {autoStatusNames[run.status] ?? run.status}{run.reconcile_ok != null ? ` · 对账${run.reconcile_ok ? '通过' : '未通过'}` : ''}
              </span>
            </div>)}
          </div>}
        </>}
      </section>

      {/* 恢复点浏览（St0r 恢复点浏览版式）：每条自动备份即一个恢复点，带 checksum 与对账状态。 */}
      <section style={panel}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6 }}>恢复点浏览</div>
        <p style={muted}>每条成功的自动备份就是一个恢复点。恢复演练先在临时库验证，不直接覆盖生产；演练前会两次确认。</p>
        {!auto?.recent.length ? <p style={muted}>暂无恢复点。</p> : auto.recent.map(run => (
          <div key={run.id} className="opsx-task-row">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{new Date(run.started_at).toLocaleString()}</div>
              <div style={muted}>
                {autoStatusNames[run.status] ?? run.status}
                {run.file_size != null ? ` · ${formatBytes(run.file_size)}` : ''}
                {run.total_rows != null ? ` · ${run.total_rows.toLocaleString()} 行` : ''}
                {run.reconcile_ok != null ? ` · 恢复对账${run.reconcile_ok ? '通过' : '未通过'}` : ''}
              </div>
              {run.sha256 && <div className="opsx-mono" style={{ marginTop: 3, color: '#64748b' }}>sha256：{run.sha256.slice(0, 32)}…</div>}
              {run.file_path && <div className="opsx-mono" style={{ color: '#64748b' }}>{run.file_path}</div>}
            </div>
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
        ))}
      </section>

      <section style={panel}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>Storage 分桶清单</div>
        {buckets.map(bucket => <div key={bucket.bucket_id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid #f8fafc' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>{bucket.bucket_id}</div>
            <div style={muted}>{bucket.is_public ? '公开桶' : '私有桶'}</div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ fontSize: 12.5 }}>{bucket.object_count} 个对象</div>
            <div style={muted}>{formatBytes(bucket.total_bytes)}</div>
          </div>
        </div>)}
        <p style={{ ...muted, margin: '9px 0 0' }}>这里只统计对象元数据，不读取文件内容。数据库备份不包含 Storage 对象本身。</p>
      </section>

      <section style={panel}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6 }}>人工备份登记</div>
        <p style={muted}>登记前请先在 Supabase 或其他安全环境完成导出，并确认文件存在、大小合理且可读取。登记功能只记录人工确认，不会创建备份。</p>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
          {(['database', 'storage', 'full'] as const).map(scope => <button key={scope} className="mini" disabled={busy !== null} onClick={() => void recordBackup(scope)}>
            {busy === scope ? '登记中…' : '登记' + scopeNames[scope]}
          </button>)}
        </div>
      </section>

      <section style={panel}>
        <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>最近备份记录</div>
        {data.manual_backup_logs.length === 0 ? <p style={muted}>目前没有人工备份登记记录。不能据此推断没有外部备份，但本系统没有可验证的备份凭证。</p>
          : data.manual_backup_logs.map(item => <div key={item.id} style={{ padding: '9px 0', borderBottom: '1px solid #f8fafc' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 12.5 }}>{scopeNames[item.scope] || item.scope}</strong>
              <span style={{ fontSize: 10.5, color: '#16835d' }}>人工登记</span>
            </div>
            <div style={{ ...muted, marginTop: 3 }}>{new Date(item.created_at).toLocaleString()} · {item.created_by_name}</div>
            {item.note && <div style={{ fontSize: 12, marginTop: 5, overflowWrap: 'anywhere' }}>{item.note}</div>}
          </div>)}
      </section>
    </>}

    <section style={panel}>
      <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>备份入口与恢复边界</div>
      <div style={muted}>自动备份文件在私有桶 db-backups（.dump 格式，恢复用 pg_restore，先恢复到临时库核对再决定是否动生产）。Supabase 官方备份入口：Dashboard → Database → Backups。Storage 文件需要另外导出，不能只备份数据库元数据。生产恢复可能覆盖新数据并造成停机；当前中心不会提供未经确认的一键恢复。</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
        <a href="https://supabase.com/dashboard/project/ldypnxxxgscibopgiaso/database/backups/scheduled" target="_blank" rel="noreferrer" style={{ ...muted, color: '#1d4ed8' }}>打开数据库备份页 ↗</a>
        <a href="https://supabase.com/dashboard/project/ldypnxxxgscibopgiaso/storage/buckets" target="_blank" rel="noreferrer" style={{ ...muted, color: '#1d4ed8' }}>打开 Storage 分桶页 ↗</a>
      </div>
    </section>
  </div>;
}
