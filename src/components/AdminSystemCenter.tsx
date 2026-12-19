import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { startSitePresence, type SitePresenceSnapshot } from '../lib/sitePresence';
import { subscribeGuestPresence } from '../lib/guestPresence';

type CheckStatus = 'ok' | 'warn' | 'error';
type Check = { key: string; label: string; status: CheckStatus; detail: string };
type SecuritySnapshot = {
  login?: {
    auth_failures_24h?: number;
    email_failures_24h?: number;
    username_failures_24h?: number;
    currently_rate_limited?: number;
  };
};
type StorageBucketSnapshot = {
  bucket_id: string;
  is_public: boolean;
  object_count: number;
  total_bytes: number;
};
type BackupSnapshot = {
  database_size_bytes: number;
  public_table_count: number;
  storage_buckets: StorageBucketSnapshot[];
  manual_backup_count: number;
  latest_manual_backup_at: string | null;
  manual_backup_logs: Array<{ status: string; scope: string; created_at: string; note: string | null }>;
};
type EmailCampaignSnapshot = {
  id: number;
  selected_count: number;
  sent_count: number;
  failed_count: number;
  no_email_count: number;
  provider_failure_count: number;
  status: string;
  created_at: string;
  completed_at: string | null;
};
type AuditRow = { id: number; actor: string | null; action: string; created_at: string; detail: unknown };
type Dashboard = {
  loadedAt: string;
  dbOk: boolean;
  dbMs: number;
  role: string;
  roleOk: boolean;
  sessionOk: boolean;
  settingsOk: boolean;
  auditOk: boolean;
  activityOk: boolean;
  activeCount: number | null;
  onlineCount: number | null;
  securityOk: boolean;
  loginFailures24h: number | null;
  currentlyRateLimited: number | null;
  backupOk: boolean;
  databaseSizeBytes: number | null;
  publicTableCount: number | null;
  storageBuckets: StorageBucketSnapshot[];
  manualBackupCount: number | null;
  latestManualBackupAt: string | null;
  emailHistoryOk: boolean;
  emailHistoryCount: number | null;
  latestEmailCampaign: EmailCampaignSnapshot | null;
  criticalCount: number | null;
  maintenance: string;
  nextMaintenance: string;
  checks: Check[];
  audit: AuditRow[];
  latestExport: { status: string; scope: string; created_at: string; note: string | null } | null;
};

const highRiskActions = [
  'setting_change', 'member_ban', 'member_unban', 'set_role',
  'maintenance_codes_revoked', 'notice_purge', 'comment_purge',
  'database_export', 'invite_delete', 'invite_toggle',
];
const actionNames: Record<string, string> = {
  setting_change: '修改全站设置',
  member_ban: '封禁成员',
  member_unban: '解除封禁',
  set_role: '修改成员角色',
  maintenance_codes_revoked: '撤销维护通行码',
  maintenance_code_created: '生成维护通行码',
  maintenance_schedule_saved: '设置定时维护',
  maintenance_schedule_cleared: '取消定时维护',
  notice_purge: '永久删除公告',
  comment_purge: '永久删除评论',
  database_export: '导出业务数据',
  invite_delete: '删除邀请码',
  invite_toggle: '启停邀请码',
  health_check: '运行健康检查',
};
const statusNames: Record<CheckStatus, string> = { ok: '正常', warn: '需核实', error: '异常' };

function csvCell(value: unknown) {
  const s = String(value ?? '');
  return '"' + s.replace(/"/g, '""') + '"';
}
function downloadFile(filename: string, body: string, mime: string) {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
function formatTime(value: string | null | undefined) {
  if (!value) return '暂无记录';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未知' : date.toLocaleString();
}

function formatBytes(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '未验证';
  if (value < 1024) return value + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) { size /= 1024; index++; }
  return size.toFixed(size >= 100 ? 0 : 1) + ' ' + units[index];
}

function formatExportScope(scope: string) {
  if (scope === 'database') return '数据库导出';
  if (scope === 'storage') return 'Storage 对象导出';
  if (scope === 'full') return '数据库 + Storage 完整备份';
  return scope || '—';
}
function parseMaintenance(settings: Map<string, string>) {
  const manual = settings.get('maintenance') === 'true';
  const raw = settings.get('maintenance_schedule');
  if (raw) {
    try {
      const schedule = JSON.parse(raw) as { enabled?: boolean; start_at?: string | null; end_at?: string | null };
      if (schedule.enabled) {
        const start = schedule.start_at ? new Date(schedule.start_at) : null;
        const end = schedule.end_at ? new Date(schedule.end_at) : null;
        if (!start || !end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
          return { label: '定时计划配置异常', next: '请到全站设置检查计划时间' };
        }
        const now = Date.now();
        if (start.getTime() <= now && end.getTime() > now) {
          return { label: '计划维护进行中', next: '预计结束：' + end.toLocaleString() };
        }
        if (start.getTime() > now) {
          return { label: '已排期，尚未开始', next: '计划开始：' + start.toLocaleString() };
        }
        return { label: '计划时段已结束', next: '计划结束：' + end.toLocaleString() };
      }
    } catch {
      return { label: '维护计划读取异常', next: '请到全站设置重新检查计划' };
    }
  }
  return manual
    ? { label: '手动维护已开启', next: '关闭时间由管理员手动控制' }
    : { label: '正常开放', next: '当前没有生效的维护计划' };
}

function StatCard({ label, value, detail, tone = 'neutral' }: {
  label: string; value: string; detail: string; tone?: 'good' | 'warn' | 'bad' | 'neutral';
}) {
  const color = tone === 'good' ? '#178a68' : tone === 'warn' ? '#d97706' : tone === 'bad' ? '#be123c' : '#334155';
  return <div style={{
    minWidth: 0, padding: 13, borderRadius: 16,
    background: '#ffffff', border: '1px solid rgba(236,72,153,.12)',
  }}>
    <div style={{ color: 'rgba(0,0,0,0.65)', fontSize: 11.5 }}>{label}</div>
    <div style={{ color, fontSize: 21, fontWeight: 800, letterSpacing: '-.4px', margin: '5px 0 2px', overflowWrap: 'anywhere' }}>{value}</div>
    <div style={{ color: 'rgba(0,0,0,0.65)', fontSize: 10.5, lineHeight: 1.45 }}>{detail}</div>
  </div>;
}

function StatusPill({ status }: { status: CheckStatus }) {
  const color = status === 'ok' ? '#178a68' : status === 'warn' ? '#d97706' : '#be123c';
  const bg = status === 'ok' ? 'rgba(42,180,111,.12)' : status === 'warn' ? 'rgba(240,170,55,.12)' : 'rgba(240,85,105,.12)';
  return <span style={{ color, background: bg, border: '1px solid ' + color + '35', borderRadius: 999, padding: '3px 8px', fontSize: 10.5, fontWeight: 750, whiteSpace: 'nowrap' }}>
    {statusNames[status]}
  </span>;
}

export default function AdminSystemCenter({ setMsg, go }: {
  setMsg: (s: string) => void;
  go: (tab: string) => void;
}) {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [usage, setUsage] = useState<any>(null);
  // 外部端点探测（借 louislam/uptime-kuma 的监控类型与状态模型：HTTP 检查、
  // 检查间隔、状态页；只做轻量诊断页，不部署本体、不探服务器 CPU/容器指标）。
  // no-cors 下任何 HTTP 响应都算可达，只有网络层失败才算不可达。
  const [probes, setProbes] = useState<Record<string, { status: 'checking' | 'ok' | 'error'; ms: number | null; checkedAt: string }>>({});
  const probeEndpoints = useCallback(async () => {
    const targets = [
      { key: 'pages', url: 'https://qianzhi.pw/' },
      { key: 'api', url: 'https://api.qianzhi.pw/' },
    ];
    setProbes(prev => {
      const next = { ...prev };
      targets.forEach(t => { next[t.key] = { status: 'checking', ms: prev[t.key]?.ms ?? null, checkedAt: prev[t.key]?.checkedAt ?? '' }; });
      return next;
    });
    await Promise.all(targets.map(async t => {
      const started = performance.now();
      try {
        await fetch(t.url, { mode: 'no-cors', cache: 'no-store' });
        setProbes(prev => ({ ...prev, [t.key]: { status: 'ok', ms: Math.round(performance.now() - started), checkedAt: new Date().toISOString() } }));
      } catch {
        setProbes(prev => ({ ...prev, [t.key]: { status: 'error', ms: null, checkedAt: new Date().toISOString() } }));
      }
    }));
  }, []);
  const [presence, setPresence] = useState<SitePresenceSnapshot>({
    status: 'connecting', online: null, updatedAt: null,
  });
  // 游客在线只订阅、不上报：本页自身的连接不计入游客数。
  const [guestPresence, setGuestPresence] = useState<SitePresenceSnapshot>({
    status: 'connecting', online: null, updatedAt: null,
  });
  const loadingRef = useRef(false);
  useEffect(() => startSitePresence(next => setPresence(next)), []);
  useEffect(() => subscribeGuestPresence(next => setGuestPresence(next)), []);

  async function refresh(silent = false) {
    if (loadingRef.current) return;
    loadingRef.current = true;
    if (!silent) { setBusy(true); setMsg(''); }
    try {
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const dbStarted = Date.now();
      const dbTask = supabase.from('profiles').select('id', { count: 'exact', head: true })
        .then(result => ({ ...result, responseMs: Date.now() - dbStarted }));
      const [db, roleResult, authResult, settingsResult, auditResult, criticalResult, activityResult, exportResult, securityResult, backupResult, emailResult] = await Promise.all([
        dbTask,
        supabase.rpc('my_role'),
        supabase.auth.getSession(),
        supabase.from('site_settings').select('key, value').in('key', ['maintenance', 'maintenance_schedule']),
        supabase.from('admin_audit_logs').select('id, actor, action, created_at, detail')
          .order('created_at', { ascending: false }).limit(8),
        supabase.from('admin_audit_logs').select('id', { count: 'exact', head: true })
          .gte('created_at', since24h)
          .or('action.ilike.%delete%,action.ilike.%role%,action.ilike.%ban%,action.ilike.%maintenance%,action.ilike.%feature_flag%,action.ilike.%export%,action.ilike.%password%,action.ilike.%security%'),
        supabase.rpc('admin_presence_summary'),
        supabase.from('backup_logs').select('status, scope, created_at, note')
          .order('created_at', { ascending: false }).limit(1),
        supabase.rpc('admin_security_overview'),
        supabase.rpc('admin_backup_overview'),
        supabase.rpc('admin_email_campaign_history'),
      ]);

      const settings = new Map((settingsResult.data ?? []).map(row => [row.key, row.value]));
      const maintenance = parseMaintenance(settings);
      const activity = activityResult.data as { active_count?: number; online_count?: number } | null;
      const role = typeof roleResult.data === 'string' ? roleResult.data : '未知';
      const audit = (auditResult.data ?? []) as AuditRow[];
      const latest = exportResult.data?.[0] ?? null;
      const security = securityResult.data as SecuritySnapshot | null;
      const backup = backupResult.data as BackupSnapshot | null;
      const emailRows = Array.isArray(emailResult.data) ? emailResult.data as EmailCampaignSnapshot[] : [];
      const latestEmail = emailRows[0] ?? null;
      const storageBuckets = Array.isArray(backup?.storage_buckets) ? backup.storage_buckets : [];
      const loginFailures24h = typeof security?.login?.auth_failures_24h === 'number'
        ? security.login.auth_failures_24h : null;
      const currentlyRateLimited = typeof security?.login?.currently_rate_limited === 'number'
        ? security.login.currently_rate_limited : null;
      const latestManualBackupAt = backup?.latest_manual_backup_at ?? backup?.manual_backup_logs?.[0]?.created_at ?? null;
      const dbOk = !db.error;
      const roleOk = !roleResult.error && role === 'super_admin';
      const sessionOk = !authResult.error && Boolean(authResult.data.session);
      const settingsOk = !settingsResult.error;
      const auditOk = !auditResult.error;
      const activityOk = !activityResult.error;
      const securityOk = !securityResult.error && Boolean(security);
      const backupOk = !backupResult.error && Boolean(backup);
      const emailHistoryOk = !emailResult.error && Array.isArray(emailResult.data);

      const checks: Check[] = [
        {
          key: 'database', label: '数据库连接', status: dbOk ? 'ok' : 'error',
          detail: dbOk ? '只读探测成功，响应约 ' + db.responseMs + ' ms。' : 'profiles 只读探测失败：' + adminErrorMessage(db.error),
        },
        {
          key: 'permission', label: '超级管理员权限', status: roleOk ? 'ok' : roleResult.error ? 'error' : 'warn',
          detail: roleResult.error ? '角色验证 RPC 失败：' + adminErrorMessage(roleResult.error) : '服务端角色结果：' + role + '。',
        },
        {
          key: 'session', label: '管理员登录会话', status: sessionOk ? 'ok' : 'error',
          detail: authResult.error ? adminErrorMessage(authResult.error) : sessionOk ? '当前会话有效。' : '没有读取到有效登录会话。',
        },
        {
          key: 'audit', label: '管理员审计日志', status: auditOk ? 'ok' : 'error',
          detail: auditOk ? '审计日志读取成功，最近读取 ' + audit.length + ' 条。' : '审计日志读取失败：' + adminErrorMessage(auditResult.error),
        },
        {
          key: 'settings', label: '全站设置读取', status: settingsOk ? 'ok' : 'warn',
          detail: settingsOk ? '维护开关与计划配置可读取。' : '设置读取失败：' + adminErrorMessage(settingsResult.error),
        },
        {
          key: 'activity', label: '活跃账号统计', status: activityOk ? 'ok' : 'warn',
          detail: activityOk ? '服务端活动窗口统计可用。' : '统计 RPC 暂不可用；不影响实时 Presence 连接计数。',
        },
        {
          key: 'login_security', label: '登录异常遥测', status: !securityOk ? 'warn' : (currentlyRateLimited ?? 0) > 0 ? 'warn' : 'ok',
          detail: !securityOk ? '安全统计 RPC 读取失败，当前无法验证登录异常。'
            : '近 24 小时捕获登录失败 ' + (loginFailures24h ?? '未知') + ' 次；当前限流对象 ' + (currentlyRateLimited ?? '未知') + ' 个。只统计网站登录表单，不代表 Supabase 全平台认证日志。',
        },
        {
          key: 'storage', label: 'Storage 存储统计', status: backupOk ? 'ok' : 'warn',
          detail: backupOk ? '已读取 ' + storageBuckets.length + ' 个存储桶的对象数量与占用空间。'
            : '存储统计 RPC 读取失败；不能据此判断文件存储是否正常。',
        },
        {
          key: 'backup_evidence', label: '备份状态凭证', status: 'warn',
          detail: !backupOk ? '备份信息读取失败，无法验证人工登记情况。'
            : (backup?.manual_backup_count ?? 0) === 0
              ? '系统内没有人工备份登记。此项不代表 Supabase 自动备份不存在，但当前后台没有可核验的登记记录。'
              : '最近人工登记：' + formatTime(latestManualBackupAt) + '。人工登记不是自动备份证明，也不能证明快照可恢复；请在 Supabase 项目端核验。',
        },
        {
          key: 'email_delivery', label: '邮件任务记录', status: !emailHistoryOk ? 'warn'
            : !latestEmail ? 'warn'
              : latestEmail.status === 'failed' ? 'error'
                : latestEmail.status !== 'completed' || latestEmail.failed_count > 0 ? 'warn' : 'ok',
          detail: !emailHistoryOk ? '邮件历史 RPC 读取失败，无法验证邮件任务状态。'
            : !latestEmail ? '暂无邮件发送记录，当前无法验证邮件服务状态。'
              : '最近任务 ' + formatTime(latestEmail.created_at) + '：已提交 ' + latestEmail.sent_count
                + '，失败 ' + latestEmail.failed_count + '，无邮箱 ' + latestEmail.no_email_count
                + '。提交给服务商不等于最终进入收件箱。',
        },
      ];

      setDashboard({
        loadedAt: new Date().toISOString(),
        dbOk, dbMs: db.responseMs, role, roleOk, sessionOk, settingsOk, auditOk,
        activityOk,
        activeCount: activityOk && typeof activity?.active_count === 'number' ? activity.active_count : null,
        onlineCount: activityOk && typeof activity?.online_count === 'number' ? activity.online_count : null,
        securityOk,
        loginFailures24h: securityOk ? loginFailures24h : null,
        currentlyRateLimited: securityOk ? currentlyRateLimited : null,
        backupOk,
        databaseSizeBytes: backupOk && typeof backup?.database_size_bytes === 'number' ? backup.database_size_bytes : null,
        publicTableCount: backupOk && typeof backup?.public_table_count === 'number' ? backup.public_table_count : null,
        storageBuckets: backupOk ? storageBuckets : [],
        manualBackupCount: backupOk && typeof backup?.manual_backup_count === 'number' ? backup.manual_backup_count : null,
        latestManualBackupAt: backupOk ? latestManualBackupAt : null,
        emailHistoryOk,
        emailHistoryCount: emailHistoryOk ? emailRows.length : null,
        latestEmailCampaign: emailHistoryOk && latestEmail ? latestEmail : null,
        criticalCount: criticalResult.error ? null : criticalResult.count ?? 0,
        maintenance: maintenance.label,
        nextMaintenance: maintenance.next,
        checks,
        audit,
        latestExport: latest ? {
          status: String(latest.status ?? 'unknown'),
          scope: String(latest.scope ?? '—'),
          created_at: String(latest.created_at ?? ''),
          note: latest.note ?? null,
        } : null,
      });
      if (!silent) setMsg('系统巡检完成。请查看数据库、会话、权限和审计状态。');
    } catch (error) {
      if (!silent) setMsg('系统巡检失败：' + (adminErrorMessage(error, '未知错误')));
    } finally {
      loadingRef.current = false;
      if (!silent) setBusy(false);
    }
  }

  useEffect(() => {
    let alive = true;
    supabase.rpc('admin_resource_usage').then(({ data, error }) => {
      if (alive && !error && data) setUsage(data);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    void refresh(true);
    void probeEndpoints();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') { void refresh(true); void probeEndpoints(); }
    }, 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') { void refresh(true); void probeEndpoints(); } };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  async function exportMembers() {
    setExportBusy(true); setMsg('');
    try {
      const { data, error } = await supabase.from('profiles')
        .select('id, username, display_name, role, joined, created_at')
        .order('created_at', { ascending: false }).limit(5000);
      if (error) throw error;
      const rows: unknown[][] = [
        ['用户 ID', '用户名', '显示名称', '角色', '已加入', '注册时间'],
        ...(data ?? []).map(r => [r.id, r.username, r.display_name, r.role, r.joined, r.created_at]),
      ];
      downloadFile(
        'class-members-' + new Date().toISOString().slice(0, 10) + '.csv',
        '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'),
        'text/csv;charset=utf-8;',
      );
      setMsg('已导出 ' + (data?.length ?? 0) + ' 条基础成员记录。文件包含用户标识与昵称，请妥善保管。');
    } catch (error) {
      setMsg('导出失败：' + (adminErrorMessage(error, '未知错误')));
    } finally {
      setExportBusy(false);
    }
  }

  function exportReport() {
    if (!dashboard) return;
    const report = {
      format: 'qznb-admin-health-report-v1',
      generated_at: new Date().toISOString(),
      site: window.location.origin,
      checks: dashboard.checks,
      metrics: {
        database: { available: dashboard.dbOk, response_ms: dashboard.dbMs },
        administrator: { session_valid: dashboard.sessionOk, role: dashboard.role },
        realtime: { status: presence.status, connections: presence.status === 'connected' ? presence.online : null },
        guest_realtime: { status: guestPresence.status, connections: guestPresence.status === 'connected' ? guestPresence.online : null },
        member_online_deduped_5min: dashboard.onlineCount,
        active_accounts_window: dashboard.activeCount,
        high_risk_admin_actions_24h: dashboard.criticalCount,
        maintenance: dashboard.maintenance,
        latest_data_export: dashboard.latestExport,
      },
      limitations: [
        '浏览器侧探测不代表数据库完整性或全部 RLS 隔离测试。',
        '当前报告不包含服务器 CPU、内存、磁盘、真实备份快照或登录失败明细。',
        '实时连接数是 Presence 连接数，不等于去重后的自然人数。',
        '游客在线为未登录访客实时连接，与登录人数分开统计，可能含爬虫访问。',
      ],
    };
    downloadFile(
      'qznb-system-report-' + new Date().toISOString().slice(0, 10) + '.json',
      JSON.stringify(report, null, 2),
      'application/json;charset=utf-8;',
    );
    setMsg('系统巡检报告已导出；报告不包含成员邮箱、联系方式或个人资料。');
  }

  // wo55-311：导出健康检查结果 CSV。复用已有 csvCell/downloadFile；
  // 检查项、状态（转中文：正常/需核实/异常）、详情三列；无检查结果
  // 时按钮禁用（见下方按钮 disabled），不导出空文件。
  function exportChecksCsv() {
    if (!dashboard || !dashboard.checks.length) {
      setMsg('暂无检查结果，无法导出。');
      return;
    }
    const rows: unknown[][] = [
      ['检查项', '状态', '详情'],
      ...dashboard.checks.map(check => [check.label, statusNames[check.status] ?? check.status, check.detail]),
    ];
    downloadFile(
      'qznb-health-checks-' + new Date().toISOString().slice(0, 10) + '.csv',
      '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'),
      'text/csv;charset=utf-8;',
    );
    setMsg(`已导出检查结果 CSV（共 ${dashboard.checks.length} 项）。`);
  }

  const realtimeTone = presence.status === 'connected' ? 'good' : presence.status === 'connecting' ? 'warn' : 'bad';
  const guestTone = guestPresence.status === 'connected' ? 'good' : guestPresence.status === 'connecting' ? 'warn' : 'bad';
  const maintenanceTone: CheckStatus = dashboard?.maintenance.includes('维护进行中') || dashboard?.maintenance.includes('手动维护已开启') ? 'warn'
    : dashboard?.maintenance.includes('异常') ? 'error' : 'ok';

  return <div className="admin-system-page" style={{ color: 'rgba(0,0,0,0.88)' }}>
    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div>
          <p className="admin-pro-panel-sub" style={{ margin: 0 }}>实时运行监控、安全审计与全站运维入口</p>
          <p className="admin-pro-panel-note">{dashboard ? '最近更新：' + formatTime(dashboard.loadedAt) + ' · 每 30 秒刷新' : '正在连接监控数据…'}</p>
        </div>
        <button type="button" className="mini" disabled={busy} onClick={() => void refresh(false)}>
          {busy ? '巡检中…' : '立即巡检'}
        </button>
      </div>
    </div>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">实时运行状态</h3>
      <div className="admin-pro-stat-grid">
        <StatCard
          label="当前在线人数（登录）"
          value={dashboard?.onlineCount === null || dashboard?.onlineCount === undefined ? '—' : String(dashboard.onlineCount)}
          detail="5 分钟心跳去重人数（登录账号）"
          tone={dashboard?.activityOk ? 'good' : 'warn'}
        />
        <StatCard
          label="登录实时连接"
          value={presence.status === 'connected' && presence.online !== null ? String(presence.online) : '—'}
          detail={presence.status === 'connected' ? 'Realtime Presence · 含多设备/多标签页连接' : '实时通道：' + presence.status}
          tone={realtimeTone}
        />
        <StatCard
          label="游客在线"
          value={guestPresence.status === 'connected' && guestPresence.online !== null ? String(guestPresence.online) : '—'}
          detail={guestPresence.status === 'connected' ? '未登录访客实时连接 · 与登录分开统计' : '游客通道：' + guestPresence.status}
          tone={guestTone}
        />
        <StatCard
          label="近 30 分钟活跃账号"
          value={dashboard?.activeCount === null || dashboard?.activeCount === undefined ? '—' : String(dashboard.activeCount)}
          detail="服务端活动窗口统计，不等同于实时在线"
          tone={dashboard?.activityOk ? 'good' : 'warn'}
        />
        <StatCard
          label="数据库响应"
          value={dashboard ? (dashboard.dbOk ? dashboard.dbMs + ' ms' : '异常') : '—'}
          detail="profiles 只读探测往返时间"
          tone={dashboard ? (dashboard.dbOk ? dashboard.dbMs < 1200 ? 'good' : 'warn' : 'bad') : 'neutral'}
        />
        <StatCard
          label="管理员会话"
          value={dashboard ? (dashboard.sessionOk ? '有效' : '失效') : '—'}
          detail={dashboard ? '服务端角色：' + dashboard.role : '等待权限核验'}
          tone={dashboard ? (dashboard.sessionOk && dashboard.roleOk ? 'good' : 'bad') : 'neutral'}
        />
      </div>
      <div className="admin-pro-panel-sub" style={{ marginTop: 10 }}>
        登录人数为 5 分钟心跳去重人数；登录实时连接数含同一账号多设备/多标签页；游客在线为未登录访客实时连接，与登录分开统计，可能含爬虫访问。
      </div>
    </section>

    <section className="admin-pro-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <h3 className="admin-pro-panel-title">外部端点监控</h3>
        <span className="admin-pro-panel-sub" style={{ fontSize: 10.5 }}>检查间隔 30 秒 · HTTP 探测</span>
      </div>
      {([
        { key: 'pages', label: '主站 Pages', type: 'HTTP', url: 'https://qianzhi.pw/' },
        { key: 'api', label: '接口 api.qianzhi.pw', type: 'HTTP', url: 'https://api.qianzhi.pw/' },
      ] as const).map(item => {
        const probe = probes[item.key];
        const status: CheckStatus = !probe || probe.status === 'checking' ? 'warn' : probe.status === 'ok' ? 'ok' : 'error';
        return (
          <div key={item.key} style={{ padding: '10px 0', borderTop: '1px solid rgba(0,0,0,.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <strong style={{ fontSize: 12.5 }}>{item.label} <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, fontWeight: 400 }}>· {item.type}</span></strong>
              <StatusPill status={status} />
            </div>
            <div className="admin-pro-panel-sub" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
              {item.url}
              {probe?.status === 'ok' ? ` · 响应约 ${probe.ms} ms` : probe?.status === 'error' ? ' · 网络不可达' : ' · 探测中…'}
              {probe?.checkedAt ? ` · 最近检查 ${formatTime(probe.checkedAt)}` : ''}
            </div>
          </div>
        );
      })}
      <div style={{ padding: '10px 0', borderTop: '1px solid rgba(0,0,0,.08)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <strong style={{ fontSize: 12.5 }}>Supabase 数据库 <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, fontWeight: 400 }}>· 只读探测</span></strong>
          <StatusPill status={!dashboard ? 'warn' : dashboard.dbOk ? 'ok' : 'error'} />
        </div>
        <div className="admin-pro-panel-sub" style={{ marginTop: 4 }}>
          {dashboard ? (dashboard.dbOk ? `只读探测成功，响应约 ${dashboard.dbMs} ms` : '只读探测失败') : '探测中…'}
          {dashboard ? ` · 最近检查 ${formatTime(dashboard.loadedAt)}` : ''}
        </div>
      </div>
      <div style={{ padding: '10px 0', borderTop: '1px solid rgba(0,0,0,.08)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <strong style={{ fontSize: 12.5 }}>证书到期 <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5, fontWeight: 400 }}>· HTTPS 证书</span></strong>
          <StatusPill status="warn" />
        </div>
        <div className="admin-pro-panel-sub" style={{ marginTop: 4 }}>未接通：浏览器端读不到证书到期日，需服务端探针留存结果后才能显示。</div>
      </div>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>
        维护开关：{dashboard?.maintenance ?? '读取中…'}。历史可用率曲线与阈值告警需服务端留存每次探针结果，当前只保留最近一次检查时间，不编造历史曲线。
      </p>
    </section>

    <section className="admin-pro-panel">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <h3 className="admin-pro-panel-title">安全巡检</h3>
        <span className="admin-pro-panel-sub" style={{ fontSize: 10.5 }}>全部为只读检查</span>
      </div>
      {!dashboard && <p className="admin-pro-panel-sub">正在读取数据库、管理员权限与审计状态…</p>}
      {dashboard?.checks.map(check => (
        <div key={check.key} style={{ padding: '10px 0', borderTop: '1px solid rgba(0,0,0,.08)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <strong style={{ fontSize: 12.5 }}>{check.label}</strong>
            <StatusPill status={check.status} />
          </div>
          <div className="admin-pro-panel-sub" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>{check.detail}</div>
        </div>
      ))}
      {dashboard && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        <button type="button" className="mini" onClick={exportReport}>导出巡检报告</button>
        {/* wo55-311：导出检查结果 CSV；无检查结果时禁用并提示。 */}
        <button type="button" className="mini" data-wo="wo55-311" disabled={!dashboard.checks.length} title={dashboard.checks.length ? undefined : '暂无检查结果，无法导出'} onClick={exportChecksCsv}>导出检查结果 CSV</button>
        <button type="button" className="mini" onClick={() => go('logs')}>查看完整审计日志</button>
      </div>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">服务与数据健康</h3>
      <div className="admin-pro-stat-grid">
        <StatCard
          label="24 小时登录失败"
          value={dashboard?.loginFailures24h === null || dashboard?.loginFailures24h === undefined ? '未验证' : String(dashboard.loginFailures24h)}
          detail={dashboard?.securityOk ? '网站登录表单聚合计数' : '安全统计读取失败'}
          tone={!dashboard?.securityOk ? 'warn' : (dashboard.loginFailures24h ?? 0) > 0 ? 'warn' : 'good'}
        />
        <StatCard
          label="当前限流对象"
          value={dashboard?.currentlyRateLimited === null || dashboard?.currentlyRateLimited === undefined ? '未验证' : String(dashboard.currentlyRateLimited)}
          detail="匿名聚合统计，不显示身份"
          tone={!dashboard?.securityOk ? 'warn' : (dashboard.currentlyRateLimited ?? 0) > 0 ? 'warn' : 'good'}
        />
        <StatCard
          label="数据库体积"
          value={dashboard?.backupOk ? formatBytes(dashboard.databaseSizeBytes) : '未验证'}
          detail={dashboard?.publicTableCount === null || dashboard?.publicTableCount === undefined ? '公共表数量未验证' : '公共业务表 ' + dashboard.publicTableCount + ' 张'}
          tone={dashboard?.backupOk ? 'good' : 'warn'}
        />
        <StatCard
          label="Storage 总占用"
          value={dashboard?.backupOk ? formatBytes(dashboard.storageBuckets.reduce((sum, item) => sum + (Number(item.total_bytes) || 0), 0)) : '未验证'}
          detail={dashboard?.backupOk ? dashboard.storageBuckets.length + ' 个存储桶' : '存储统计读取失败'}
          tone={dashboard?.backupOk ? 'good' : 'warn'}
        />
      </div>

      <div style={{ borderTop: '1px solid rgba(0,0,0,.08)', marginTop: 13, paddingTop: 11 }}>
        <div className="admin-pro-panel-title" style={{ fontSize: 13 }}>最近邮件任务</div>
        {!dashboard?.emailHistoryOk
          ? <p className="admin-pro-panel-sub">邮件历史读取失败，无法验证发送状态。</p>
          : !dashboard.latestEmailCampaign
            ? <p className="admin-pro-panel-sub">暂无发送记录，暂时无法验证邮件服务状态。</p>
            : <div className="admin-pro-panel-sub" style={{ marginTop: 6 }}>
                <div>状态：{dashboard.latestEmailCampaign.status === 'completed' ? '已全部提交给服务商'
                  : dashboard.latestEmailCampaign.status === 'partial' ? '部分提交失败'
                    : dashboard.latestEmailCampaign.status === 'failed' ? '发送失败' : '处理中'}</div>
                <div>时间：{formatTime(dashboard.latestEmailCampaign.created_at)}</div>
                <div>收件账号 {dashboard.latestEmailCampaign.selected_count} · 已提交 {dashboard.latestEmailCampaign.sent_count} · 失败 {dashboard.latestEmailCampaign.failed_count}</div>
                <div>无邮箱 {dashboard.latestEmailCampaign.no_email_count} · 服务商失败 {dashboard.latestEmailCampaign.provider_failure_count}</div>
                <div style={{ marginTop: 4 }}>“已提交”仅代表提交给邮件服务商，不代表最终送达收件箱。</div>
              </div>}
      </div>

      <div style={{ borderTop: '1px solid rgba(0,0,0,.08)', marginTop: 13, paddingTop: 11 }}>
        <div className="admin-pro-panel-title" style={{ fontSize: 13 }}>存储桶占用</div>
        {!dashboard?.backupOk
          ? <p className="admin-pro-panel-sub">存储统计不可用，未将缺少数据视为正常。</p>
          : dashboard.storageBuckets.length === 0
            ? <p className="admin-pro-panel-sub">没有返回存储桶统计。</p>
            : dashboard.storageBuckets.map(bucket => <div key={bucket.bucket_id}
                style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: '1px solid rgba(0,0,0,.08)', fontSize: 12 }}>
                <span style={{ overflowWrap: 'anywhere' }}>{bucket.bucket_id}{bucket.is_public ? ' · 公开' : ' · 私有'}</span>
                <span style={{ whiteSpace: 'nowrap', color: 'rgba(0,0,0,0.65)' }}>{bucket.object_count} 个 · {formatBytes(bucket.total_bytes)}</span>
              </div>)}
      </div>

      <div style={{ borderTop: '1px solid rgba(0,0,0,.08)', marginTop: 13, paddingTop: 11 }}>
        <div className="admin-pro-panel-title" style={{ fontSize: 13 }}>备份登记核验</div>
        <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>
          {!dashboard?.backupOk ? '备份登记读取失败。'
            : dashboard.manualBackupCount === 0 ? '暂无人工备份登记。'
              : '后台记录了 ' + dashboard.manualBackupCount + ' 次人工备份登记，最近一次：' + formatTime(dashboard.latestManualBackupAt) + '。'}
          {' '}此处不能验证 Supabase 自动备份是否开启，也不能证明备份文件可恢复；请在 Supabase 项目端核验实际快照和恢复演练。
        </p>
      </div>
    </section>

    {usage && (
      <section className="admin-pro-panel">
        <h3 className="admin-pro-panel-title">资源用量明细（免费额度）</h3>
        <div style={{ display: 'grid', gap: 10 }}>
          {([
            ['数据库', Number(usage.db_size_bytes) || 0, 500 * 1024 * 1024],
            ['文件存储', (usage.storage ?? []).reduce((sum: number, b: any) => sum + (Number(b.bytes) || 0), 0), 1024 * 1024 * 1024],
          ] as [string, number, number][]).map(([label, used, limit]) => (
            <div key={label}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                <span>{label}</span>
                <span className="admin-pro-panel-sub">{formatBytes(used)} / 免费版参考上限 {formatBytes(limit)}（{Math.min(100, Math.round(used / limit * 100))}%）</span>
              </div>
              <div style={{ height: 8, borderRadius: 999, background: 'rgba(0,0,0,.08)', marginTop: 5, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: Math.min(100, used / limit * 100) + '%', background: used / limit > 0.8 ? '#f43f5e' : '#ec4899', borderRadius: 999 }} />
              </div>
            </div>
          ))}
        </div>
        <div style={{ borderTop: '1px solid rgba(0,0,0,.08)', marginTop: 13, paddingTop: 11 }}>
          <div className="admin-pro-panel-title" style={{ fontSize: 13 }}>占用最大的数据表</div>
          {(usage.tables ?? []).slice(0, 8).map((t: any) => (
            <div key={t.name} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: '1px solid rgba(0,0,0,.08)', fontSize: 12 }}>
              <span style={{ overflowWrap: 'anywhere' }}>{t.name}</span>
              <span style={{ whiteSpace: 'nowrap', color: 'rgba(0,0,0,0.65)' }}>约 {Number(t.rows_estimate).toLocaleString()} 行 · {formatBytes(Number(t.bytes) || 0)}</span>
            </div>
          ))}
          <p className="admin-pro-panel-sub" style={{ marginTop: 8 }}>行数为数据库估算值。成员 {usage.members_total} 人 · 动态 {usage.posts_total} 条。免费版参考上限为 Supabase 免费套餐的数据库 500MB 与文件存储 1GB，接近上限时需要清理或升级。</p>
        </div>
      </section>
    )}

    <section className="admin-pro-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <h3 className="admin-pro-panel-title">维护状态</h3>
        {dashboard && <StatusPill status={maintenanceTone} />}
      </div>
      <div style={{ fontSize: 18, fontWeight: 800, marginTop: 8 }}>{dashboard?.maintenance ?? '读取中…'}</div>
      <div className="admin-pro-panel-sub" style={{ marginTop: 3 }}>{dashboard?.nextMaintenance ?? '正在读取维护配置'}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        <button type="button" className="mini" onClick={() => go('settings')}>维护计划与全站设置</button>
        <button type="button" className="mini" onClick={() => go('settings')}>临时通行码管理</button>
      </div>
    </section>

    <section className="admin-pro-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <h3 className="admin-pro-panel-title">高风险操作审计</h3>
        <span style={{ color: '#d97706', fontSize: 11, fontWeight: 750 }}>
          近 24 小时：{dashboard?.criticalCount === null || dashboard?.criticalCount === undefined ? '暂不可用' : dashboard.criticalCount + ' 次'}
        </span>
      </div>
      {dashboard?.audit.map(entry => (
        <div key={entry.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 0', borderTop: '1px solid rgba(0,0,0,.08)' }}>
          <div style={{ width: 7, height: 7, borderRadius: 99, background: highRiskActions.includes(entry.action) ? '#ffb86c' : '#6f9dff', flexShrink: 0, marginTop: 6 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 12.5, fontWeight: 750 }}>{actionNames[entry.action] || entry.action}</div>
            <div className="admin-pro-panel-sub" style={{ fontSize: 10.5 }}>{formatTime(entry.created_at)} · 管理员操作</div>
          </div>
          {highRiskActions.includes(entry.action) && <span style={{ color: '#d97706', fontSize: 10, whiteSpace: 'nowrap' }}>重点关注</span>}
        </div>
      ))}
      {dashboard && dashboard.audit.length === 0 && <p className="admin-pro-panel-sub">暂时没有审计记录。</p>}
      <button type="button" className="mini" style={{ marginTop: 10 }} onClick={() => go('logs')}>打开操作日志</button>
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">数据导出记录</h3>
      {dashboard?.latestExport ? <>
        <div style={{ fontSize: 13, fontWeight: 700 }}>
          最近一次记录：{dashboard.latestExport.status === 'ok' ? '导出完成' : dashboard.latestExport.status === 'fail' ? '导出失败' : dashboard.latestExport.status === 'manual_verified' ? '人工备份已登记（非自动备份）' : dashboard.latestExport.status}
        </div>
        <div className="admin-pro-panel-sub" style={{ marginTop: 4 }}>{formatTime(dashboard.latestExport.created_at)} · {formatExportScope(dashboard.latestExport.scope)}</div>
        {dashboard.latestExport.note && <div className="admin-pro-panel-sub" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>{dashboard.latestExport.note}</div>}
      </> : <p className="admin-pro-panel-sub">暂未读取到数据导出记录。</p>}
      <p className="admin-pro-panel-sub" style={{ margin: '10px 0 0' }}>
        这里展示的是后台业务数据导出记录，不代表 Supabase 自动备份或可恢复快照。真正灾备状态需在 Supabase 项目端核验。
      </p>
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">快捷管理入口</h3>
      <p className="admin-pro-panel-sub">这些入口会打开已有管理模块，不会创建重复的控制开关。</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 8 }}>
        <button type="button" className="mini" onClick={() => go('accounts')}>账号与会话管理</button>
        <button type="button" className="mini" onClick={() => go('moderate')}>内容审核与举报</button>
        <button type="button" className="mini" onClick={() => go('notifications')}>全站通知中心</button>
        <button type="button" className="mini" onClick={() => go('settings')}>全站设置与维护</button>
        <button type="button" className="mini" onClick={() => go('logs')}>管理员操作日志</button>
      </div>
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">成员数据导出</h3>
      <p className="admin-pro-panel-sub">最多导出 5,000 条基础成员资料，包含用户 ID、用户名、显示名称和角色；不包含邮箱、联系方式、照片地址或个人简介。</p>
      <button type="button" className="mini" disabled={exportBusy} onClick={() => void exportMembers()}>
        {exportBusy ? '正在导出…' : '导出成员 CSV'}
      </button>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>文件包含可识别的成员资料，请仅用于必要的管理工作并妥善保管。</p>
    </section>

    <div className="admin-pro-callout">
      <div style={{ fontSize: 13, fontWeight: 800, color: '#d97706' }}>监控范围说明</div>
      <p className="admin-pro-panel-sub" style={{ marginBottom: 0 }}>
        此面板可验证当前管理员会话、角色 RPC、数据库只读请求、审计表、维护配置和 Presence 连接。浏览器端无法证明全部 RLS 隔离正确，也不能直接读取服务器 CPU、内存、磁盘、登录失败明细或 Supabase 自动备份快照；这些项目不会被伪装成“正常”。
      </p>
    </div>
  </div>;
}
