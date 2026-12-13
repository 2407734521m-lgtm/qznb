import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { lastSeenAt } from '../lib/lastSeen';
import { confirmDialog, promptDialog } from '../lib/dialog';
import { alog } from '../pages/admin/shared';
import AdminMemberModal from './AdminMemberModal';
import AdminMemberModeration from './AdminMemberModeration';
import AdminMemberMessageComposer from './AdminMemberMessageComposer';
import AdminMemberPopupComposer from './AdminMemberPopupComposer';
import AdminOnboarding from './AdminOnboarding';
import OptionSheet from './OptionSheet';
import DotDigits from './admin/DotDigits';

const SORT_OPTIONS = [
  { value: 'newest', label: '最新注册' },
  { value: 'recent_login', label: '最近上线' },
  { value: 'oldest', label: '最早注册' },
] as const;

type Account = {
  id: string;
  username: string;
  display_name: string | null;
  real_name: string | null;
  role: string;
  joined: boolean;
  created_at: string;
  email: string | null;
  last_sign_in_at: string | null;
  location: string | null;
  device: string | null;
  client: string | null;
  client_platform: 'mobile' | 'web' | 'unknown' | null;
  app_version_name: string | null;
  app_version_code: number | null;
  presence_updated_at: string | null;
};

const panel: React.CSSProperties = {
  background: 'var(--admin-surface, #ffffff)',
  border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 16, padding: 15, marginBottom: 11,
  boxShadow: 'var(--admin-shadow-card, 0 8px 24px rgba(15,23,42,.045))',
};
const muted: React.CSSProperties = { color: 'var(--admin-muted, #64748b)', fontSize: 11.5, lineHeight: 1.7 };
const btn: React.CSSProperties = {
  border: '1px solid var(--admin-border, #e2e8f0)', borderRadius: 10, padding: '8px 11px',
  background: 'var(--admin-surface-muted, #f8fafc)', color: 'var(--admin-text, #172033)', fontSize: 12, cursor: 'pointer',
  whiteSpace: 'nowrap', flexShrink: 0,
};

function stamp(value: string | null) {
  if (!value) return '暂无记录';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '暂无记录' : date.toLocaleString();
}

export default function AdminAccountManagement({
  me, isSuper, setMsg, extQ = '',
}: { me: string; isSuper: boolean; setMsg: (message: string) => void; extQ?: string }) {
  const [rows, setRows] = useState<Account[]>([]);
  const [query, setQuery] = useState(extQ);
  useEffect(() => {
    setQuery(extQ);
    setPage(0);
  }, [extQ]);
  const [status, setStatus] = useState<'all' | 'active' | 'disabled'>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | 'member' | 'admin' | 'super_admin'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'recent_login' | 'oldest'>('newest');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [moderationId, setModerationId] = useState<string | null>(null);
  const [messageRecipients, setMessageRecipients] = useState<Array<{ id: string; name: string }> | null>(null);
  const [popupTarget, setPopupTarget] = useState<{ id: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(0);
  const [batchBusy, setBatchBusy] = useState(false);
  const pageSize = 25;

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_member_accounts');
    setLoading(false);
    if (error) {
      setMsg('账号资料加载失败：请确认已审核并执行 011_admin_member_accounts.sql。');
      return;
    }
    setRows((data ?? []) as Account[]);
  }, [setMsg]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const matched = rows.filter((r) => {
      if (status === 'active' && !r.joined) return false;
      if (status === 'disabled' && r.joined) return false;
      if (roleFilter !== 'all' && r.role !== roleFilter) return false;
      if (!q) return true;
      return [r.username, r.display_name, r.real_name, r.email, r.id]
        .some((v) => (v || '').toLocaleLowerCase().includes(q));
    });
    const time = (value: string | null) => {
      const parsed = value ? Date.parse(value) : 0;
      return Number.isFinite(parsed) ? parsed : 0;
    };
    return matched.sort((a, b) => {
      if (sortBy === 'recent_login') return time(lastSeenAt(b)) - time(lastSeenAt(a));
      if (sortBy === 'oldest') return time(a.created_at) - time(b.created_at);
      return time(b.created_at) - time(a.created_at);
    });
  }, [rows, query, status, roleFilter, sortBy]);

  useEffect(() => { setPage(0); }, [query, status, roleFilter, sortBy]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const shown = filtered.slice(page * pageSize, (page + 1) * pageSize);

  async function toggleAccount(account: Account) {
    if (!isSuper) {
      setMsg('账号禁用/恢复仅限超级管理员操作。');
      return;
    }
    if (account.id === me) {
      setMsg('不能禁用自己的账号。');
      return;
    }
    const next = !account.joined;
    const verb = next ? '恢复班级权限' : '暂停班级权限';
    if (!(await confirmDialog(`${verb}账号「${account.display_name || account.username}」？${next ? '' : '暂停后将失去班级成员权限，但不会阻止其登录认证。'}` , { confirmText: verb }))) return;
    setBusy(account.id);
    const { error } = await supabase.rpc('set_joined', { target: account.id, j: next });
    setBusy(null);
    if (error) {
      setMsg(`${verb}失败：${adminErrorMessage(error)}`);
      return;
    }
    setMsg(`已${verb}账号。`);
    await load();
  }

  async function batchSetJoined(joined: boolean) {
    if (!isSuper) return setMsg('批量账号操作仅限超级管理员。');
    const targets = filtered.filter(account => selected.has(account.id) && account.role === 'member' && account.id !== me && account.joined !== joined);
    if (!targets.length) return setMsg('没有可执行的选中账号。');
    const verb = joined ? '恢复班级权限' : '暂停班级权限';
    if (!(await confirmDialog('确认' + verb + '选中的 ' + targets.length + ' 个账号？不会处理当前登录账号。', { danger: !joined, confirmText: verb }))) return;
    setBatchBusy(true);
    let success = 0; let failed = 0;
    for (const account of targets) {
      const { error } = await supabase.rpc('set_joined', { target: account.id, j: joined });
      if (error) failed++;
      else { success++; /* set_joined writes its own audit row in the database. */ }
    }
    setBatchBusy(false); setSelected(new Set()); await load();
    setMsg('批量' + verb + '完成：成功 ' + success + ' 个，失败 ' + failed + ' 个。');
  }

  function exportAccounts(accounts: Account[], scope: 'filtered' | 'selected') {
    if (!accounts.length) {
      setMsg(scope === 'selected' ? '当前筛选中没有已选成员。' : '当前筛选没有可导出的账号。');
      return;
    }
    const exportRows = [
      ['显示名称', '用户名', '角色', '账号状态', '最近使用平台', '注册时间', '最近上线'],
      ...accounts.map(account => [
        account.display_name || account.username,
        account.username,
        account.role,
        account.joined ? '权限正常' : '班级权限已暂停',
        account.client_platform === 'mobile' ? '移动端软件' : account.client_platform === 'web' ? '网页版' : '待识别',
        account.created_at,
        lastSeenAt(account) || '',
      ]),
    ];
    const csv = '\uFEFF' + exportRows.map(row => row.map(value => '"' + String(value ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'qznb-members-' + scope + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    URL.revokeObjectURL(url);
    setMsg('已导出 ' + accounts.length + ' 条基础账号记录，不包含邮箱、联系方式或账号 ID。');
    void alog('member_export', { count: accounts.length, scope: scope + '_basic_fields' });
  }

  function exportFiltered() {
    exportAccounts(filtered, 'filtered');
  }

  function exportSelected() {
    exportAccounts(filtered.filter(account => selected.has(account.id)), 'selected');
  }

  async function copyAccountId(account: Account) {
    try {
      await navigator.clipboard.writeText(account.id);
      setMsg('已复制 ' + (account.display_name || account.username) + ' 的账号 ID。');
    } catch {
      setMsg('复制失败，请展开详细信息后手动复制账号 ID。');
    }
  }

  async function deleteAccount(account: Account) {
    if (!isSuper) {
      setMsg('删除账号仅限超级管理员操作。');
      return;
    }
    if (account.id === me) {
      setMsg('不能删除自己的账号。');
      return;
    }
    if (account.role !== 'member') {
      setMsg('为防止误删管理员，只允许删除普通成员账号。');
      return;
    }
    const label = account.display_name || account.username;
    const confirmed = await confirmDialog(
      `确定永久删除成员「${label}」？此操作不可撤销。该成员的个人资料和登录账号将被删除；其发布的帖子、评论、私信等关联内容也可能因数据库级联规则一并删除。其他成员的账号不会被删除。`,
      { danger: true, confirmText: '确认删除' }
    );
    if (!confirmed) return;
    const reason = await promptDialog('填写直接永久删除原因（至少 8 个字）', { placeholder: '说明删除原因及必要性' });
    if (!reason || reason.trim().length < 8) {
      setMsg('未提交：请填写至少 8 个字的审批原因。');
      return;
    }
    setBusy(account.id);
    const { error } = await supabase.rpc('admin_execute_sensitive_action', {
      p_action_type: 'delete_member_account',
      p_target_user_id: account.id,
      // The database RPC requires NULL for delete_member_account; requested_role
      // is only used by the set_role action. The generated Args type cannot
      // express a nullable text parameter, hence the cast.
      p_requested_role: null as unknown as string,
      p_reason: reason.trim(),
    });
    setBusy(null);
    if (error) {
      setMsg(`超级管理员直接删除失败：${adminErrorMessage(error)}`);
      return;
    }
    setMsg(`已直接删除「${label}」的成员账号，操作已写入审计日志。`);
    await load();
  }

  async function deletePosts(account: Account) {
    if (!isSuper) {
      setMsg('删除帖子仅限超级管理员操作。');
      return;
    }
    if (account.id === me) {
      setMsg('不能删除自己的帖子。');
      return;
    }
    if (account.role !== 'member') {
      setMsg('为防止误删管理员，只允许删除普通成员账号的帖子。');
      return;
    }
    const label = account.display_name || account.username;
    setBusy(account.id);
    const { data, error } = await supabase.rpc('count_account_posts', { p_target: account.id });
    setBusy(null);
    if (error) {
      setMsg(`读取帖子数量失败：${adminErrorMessage(error)}`);
      return;
    }
    const counts = (data ?? {}) as { posts?: number; love_wall_posts?: number; song_posts?: number; total?: number };
    const posts = counts.posts ?? 0;
    const love = counts.love_wall_posts ?? 0;
    const songs = counts.song_posts ?? 0;
    const total = counts.total ?? posts + love + songs;
    if (total === 0) {
      setMsg(`「${label}」没有可删除的帖子。`);
      return;
    }
    const confirmed = await confirmDialog(
      `确定删除「${label}」的全部帖子吗？动态 ${posts} 条、表白墙 ${love} 条、歌声墙 ${songs} 条，共 ${total} 条，删除后不可恢复；账号本身保留。`,
      { danger: true, confirmText: '确认删除全部帖子' }
    );
    if (!confirmed) return;
    setBusy(account.id);
    const { data: result, error: delError } = await supabase.rpc('delete_account_posts', { p_target: account.id });
    setBusy(null);
    if (delError) {
      setMsg(`删除帖子失败：${adminErrorMessage(delError)}`);
      return;
    }
    const done = (result ?? {}) as { posts?: number; love_wall_posts?: number; song_posts?: number; total?: number };
    setMsg(`已删除「${label}」的全部帖子：动态 ${done.posts ?? 0} 条、表白墙 ${done.love_wall_posts ?? 0} 条、歌声墙 ${done.song_posts ?? 0} 条，共 ${done.total ?? total} 条。操作已写入审计日志。`);
    await load();
  }

  function toggleDetails(id: string) {
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const activeCount = rows.filter((r) => r.joined).length;
  const disabledCount = rows.length - activeCount;
  const roleCounts = useMemo(() => {
    const counts = { super_admin: 0, admin: 0, member: 0 };
    rows.forEach(r => { if (r.role in counts) counts[r.role as keyof typeof counts]++; });
    return counts;
  }, [rows]);

  // 角色与权限矩阵（借 yile2020/fastapi-react-admin 的用户 / 角色 / 菜单三层
  // RBAC 思路：角色决定可见行与可见菜单，而不仅是可见按钮）。本表按 Admin.tsx
  // 的 TABS_ALL 仅超管标记如实列出；普通成员不进入管理后台；行级数据范围由
  // 服务端函数 admin_member_accounts 决定，前端只做展示，不做权限判定。
  const ROLE_MATRIX: { capability: string; superAdmin: boolean; admin: boolean }[] = [
    { capability: '账号管理（改状态、删账号、删帖）', superAdmin: true, admin: false },
    { capability: '审批中心（双人审批高风险操作）', superAdmin: true, admin: false },
    { capability: '安全防护（登录异常、敏感词、会话）', superAdmin: true, admin: false },
    { capability: '安全与监控（巡检、备份、邮件）', superAdmin: true, admin: false },
    { capability: '数据分析 / 备份与恢复 / 版本发布 / 招聘', superAdmin: true, admin: false },
    { capability: '内容审核 / 表白墙 / 歌声墙 / 广播 / 反馈', superAdmin: true, admin: true },
    { capability: '公告 / 活动 / 段位 / 应用管理 / 游客管理', superAdmin: true, admin: true },
    { capability: '账户安全（改本人密码、二级密码、验证器）', superAdmin: true, admin: true },
  ];
  const moderationTarget = rows.find(account => account.id === moderationId && account.role === 'member') ?? null;

  return <section className="admin-accounts-page">
    <div style={panel}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div>
          <h2 style={{ margin: '0 0 5px', fontSize: 17 }}>账号与成员管理</h2>
          <p style={{ ...muted, margin: 0 }}>查看注册资料、账号状态和最近上线记录。最近上线取登录时间与在线心跳中较晚的一个：成员登录后不退出、每天打开站点也会更新。敏感字段仅通过受权限保护的数据库函数读取。</p>
        </div>
        <button style={btn} disabled={loading} onClick={() => void load()}>{loading ? '加载中' : '刷新'}</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 7, marginTop: 12 }}>
        {[
          ['全部账号', rows.length],
          ['正常成员', activeCount],
          ['已禁用', disabledCount],
        ].map(([label, value]) => <div key={String(label)} style={{ border: '1px solid #ffffff12', borderRadius: 11, padding: 9, background: '#ffffff06' }}>
          <div style={muted}>{label}</div><div style={{ marginTop: 3 }}><DotDigits value={String(value)} size="sm" /></div>
        </div>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 7, marginTop: 7 }}>
        {[
          ['超级管理员', roleCounts.super_admin],
          ['内容管理员', roleCounts.admin],
          ['普通成员', roleCounts.member],
        ].map(([label, value]) => <div key={String(label)} style={{ border: '1px solid #ffffff12', borderRadius: 11, padding: 9, background: '#ffffff06' }}>
          <div style={muted}>{label}</div><div style={{ marginTop: 3 }}><DotDigits value={String(value)} size="sm" /></div>
        </div>)}
      </div>
    </div>

    <div style={panel}>
      <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 800 }}>角色与权限矩阵</h3>
      <p style={{ ...muted, margin: '0 0 10px' }}>角色决定能看到哪些菜单、能操作哪些账号；改角色走审批中心双人审批，不在本页直接改。普通成员不进入管理后台。</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,0.7fr) minmax(0,0.7fr)', gap: 0, fontSize: 12 }}>
        <div style={{ ...muted, fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid #ffffff14' }}>能力</div>
        <div style={{ ...muted, fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid #ffffff14', textAlign: 'center' }}>超级管理员</div>
        <div style={{ ...muted, fontWeight: 700, padding: '6px 4px', borderBottom: '1px solid #ffffff14', textAlign: 'center' }}>内容管理员</div>
        {ROLE_MATRIX.map(row => (
          <div key={row.capability} style={{ display: 'contents' }}>
            <div style={{ padding: '7px 4px', borderBottom: '1px solid #ffffff0c', lineHeight: 1.5 }}>{row.capability}</div>
            <div style={{ padding: '7px 4px', borderBottom: '1px solid #ffffff0c', textAlign: 'center', color: row.superAdmin ? '#8de0b7' : '#ffb5c1', fontWeight: 700 }}>{row.superAdmin ? '可' : '无'}</div>
            <div style={{ padding: '7px 4px', borderBottom: '1px solid #ffffff0c', textAlign: 'center', color: row.admin ? '#8de0b7' : '#ffb5c1', fontWeight: 700 }}>{row.admin ? '可' : '无'}</div>
          </div>
        ))}
      </div>
    </div>

    <AdminOnboarding me={me} setMsg={setMsg} />

    <div style={panel}>
      <input value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="搜索用户名、真实姓名、邮箱或账号 ID"
        aria-label="搜索账号"
        style={{ width: '100%', boxSizing: 'border-box', padding: '10px 11px', borderRadius: 10, border: '1px solid #ffffff1c', background: '#ffffff08', color: '#fff', fontSize: 13 }} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 9 }}>
        {([['all', '全部'], ['active', '正常'], ['disabled', '已禁用']] as const).map(([value, label]) =>
          <button key={value} style={{ ...btn, background: status === value ? '#f6c453' : '#ffffff', color: status === value ? '#4a3716' : '#22314a', borderColor: status === value ? 'rgba(233,201,90,.9)' : 'rgba(34,49,74,.2)' }}
            aria-pressed={status === value} onClick={() => setStatus(value)}>{label}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
        {([['all', '全部角色'], ['member', '普通成员'], ['admin', '内容管理员'], ['super_admin', '超级管理员']] as const).map(([value, label]) =>
          <button key={value} style={{ ...btn, padding: '6px 9px', background: roleFilter === value ? '#f6c453' : '#ffffff', color: roleFilter === value ? '#4a3716' : '#22314a', borderColor: roleFilter === value ? 'rgba(233,201,90,.9)' : 'rgba(34,49,74,.2)' }}
            aria-pressed={roleFilter === value} onClick={() => setRoleFilter(value)}>{label}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
        <span style={{ ...muted, marginRight: 2 }}>排序</span>
        <OptionSheet title="排序" value={sortBy} options={[...SORT_OPTIONS]}
          onChange={v => setSortBy(v as typeof sortBy)}
          buttonText={SORT_OPTIONS.find(o => o.value === sortBy)?.label ?? '最新注册'}
          buttonStyle={{ ...btn, padding: '6px 9px' }} />
      </div>
      {!(loading && rows.length === 0) && <p style={{ ...muted, margin: '8px 0 0' }}>当前 {filtered.length} 个账号 · 第 {page + 1}/{pageCount} 页。所在地区来自成员主动分享，仅超级管理员可查看；不采集 IP 定位。</p>}
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 9 }}>
        <button style={btn} onClick={exportFiltered}>导出当前筛选 CSV</button>
        <button style={btn} onClick={() => setSelected(new Set(shown.filter(account => account.role === 'member' && account.id !== me).map(account => account.id)))}>选择本页</button>
        <button style={btn} onClick={() => setSelected(new Set(filtered.filter(account => account.role === 'member' && account.id !== me).map(account => account.id)))}>选择筛选结果</button>
        <button style={btn} onClick={() => setSelected(new Set())}>清空选择</button>
      </div>
      {filtered.some(account => selected.has(account.id)) && <div className="admin-account-batchbar-active" style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 9, alignItems: 'center' }}>
        <span style={{ ...muted, alignSelf: 'center' }}>当前筛选已选 {filtered.filter(account => selected.has(account.id)).length} 个</span>
        <button style={btn} onClick={() => {
          const recipients = filtered.filter(account => selected.has(account.id) && account.role === 'member' && account.joined)
            .map(account => ({ id: account.id, name: account.display_name || account.username }));
          if (recipients.length > 100) {
            setMsg('每次最多向 100 位成员发送消息，请减少选中人数后重试。');
            return;
          }
          setMessageRecipients(recipients);
        }}>发送给已选成员</button>
        <button style={btn} disabled={batchBusy} onClick={exportSelected}>导出已选 CSV</button>
        <button style={{ ...btn, color: '#8de0b7' }} disabled={batchBusy} onClick={() => void batchSetJoined(true)}>批量恢复</button>
        <button style={{ ...btn, color: '#ffb5c1' }} disabled={batchBusy} onClick={() => void batchSetJoined(false)}>批量暂停权限</button>
      </div>}
    </div>

    {loading && rows.length === 0 && <p style={{ ...muted, textAlign: 'center', padding: 20 }}>正在读取账号信息…</p>}
    {!loading && filtered.length === 0 && <p style={{ ...muted, textAlign: 'center', padding: 20 }}>没有找到符合条件的账号。</p>}

    {shown.map((r) => <article key={r.id} style={{ ...panel, opacity: r.joined ? 1 : .72 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
        <input type="checkbox" aria-label={'选择 ' + (r.display_name || r.username)} checked={selected.has(r.id)} onChange={event => setSelected(current => { const next = new Set(current); event.target.checked ? next.add(r.id) : next.delete(r.id); return next; })} disabled={r.id === me || r.role !== 'member'} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 750, overflowWrap: 'anywhere' }}>{r.display_name || r.username}
            <span style={{ ...muted, marginLeft: 6 }}>{r.role === 'super_admin' ? '超级管理员' : r.role === 'admin' ? '内容管理员' : '成员'}</span>
          </div>
          <div style={{ ...muted, overflowWrap: 'anywhere' }}>@{r.username} · {r.real_name || '未填写真实姓名'}</div>
          <div style={{ ...muted, overflowWrap: 'anywhere' }}>{r.email || '未取得邮箱记录'}</div>
        </div>
        {r.client && <span style={{ flexShrink: 0, fontSize: 10.5, padding: '4px 7px', borderRadius: 999, border: r.client.startsWith('app:') ? '1px solid rgba(34,49,74,.2)' : '1px solid rgba(34,49,74,.14)', color: r.client.startsWith('app:') ? '#22314a' : '#6d6a5e', background: r.client.startsWith('app:') ? '#f3ead6' : '#f1ede2' }}>
          {r.client.startsWith('app:') ? '软件版 ' + r.client.slice(4) : r.client.startsWith('admin:') ? '管理版 ' + r.client.slice(6) : '网页版'}
        </span>}
        <span style={{ flexShrink: 0, fontSize: 10.5, padding: '4px 7px', borderRadius: 999, border: '1px solid #ffffff20', color: r.joined ? '#8de0b7' : '#ffb5c1', background: r.joined ? '#4ade8010' : '#ff879610' }}>
          {r.joined ? '正常' : '已禁用'}
        </span>
      </div>

      <div style={{ ...muted, marginTop: 8 }}>
        <div>注册时间：{stamp(r.created_at)}</div>
        <div>最近上线：{stamp(lastSeenAt(r))}</div>
        <div>最近使用平台：{r.client_platform === 'mobile' ? '移动端软件' : r.client_platform === 'web' ? '网页版' : '待识别'}</div>
        <div>所在地区：{r.location || '未分享'}</div>
      </div>

      <button style={{ ...btn, marginTop: 9 }} onClick={() => toggleDetails(r.id)} aria-expanded={expanded.has(r.id)}>
        {expanded.has(r.id) ? '收起详细信息' : '查看详细信息'}
      </button>
      {expanded.has(r.id) && <div style={{ marginTop: 10, padding: 10, borderRadius: 10, border: '1px solid #ffffff12', background: '#ffffff05', overflowWrap: 'anywhere' }}>
        <div style={muted}>账号 ID：{r.id}</div>
        <div style={muted}>邮箱：{r.email || '暂无记录'}</div>
        <div style={muted}>真实姓名：{r.real_name || '未填写'}</div>
        <div style={muted}>自愿分享的所在地区：{r.location || '未分享'}</div>
        <div style={muted}>客户端类型：{r.client_platform === 'mobile' ? '移动端软件' : r.client_platform === 'web' ? '网页版' : '待识别'}</div>
        <div style={muted}>软件版本：{r.app_version_name || '未上报'} · {r.app_version_code ?? '—'}</div>
        <div style={muted}>设备信息：{r.device || '暂无记录'}</div>
        <div style={muted}>客户端：{r.client ? (r.client.startsWith('app:') ? '软件版 ' + r.client.slice(4) : r.client.startsWith('admin:') ? '管理版 ' + r.client.slice(6) : '网页版') : '暂无记录'}</div>
        <div style={muted}>位置/设备资料更新时间：{stamp(r.presence_updated_at)}</div>
        <div style={muted}>账号注册时间：{stamp(r.created_at)}</div>
        <div style={muted}>最近上线时间：{stamp(lastSeenAt(r))}</div>
        <div style={muted}>最近登录时间：{stamp(r.last_sign_in_at)}</div>
      </div>}

      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 10 }}>
        {isSuper && r.role === 'member' && r.joined && <button style={{ ...btn, borderColor: '#6abac766', color: '#9de3e2' }}
          onClick={() => setMessageRecipients([{ id: r.id, name: r.display_name || r.username }])}>发送消息</button>}
        {isSuper && r.role === 'member' && r.joined && <button
          style={{ ...btn, borderColor: '#d6a24a88', color: '#9a6a1a' }}
          onClick={() => setPopupTarget({ id: r.id, name: r.display_name || r.username })}>单独弹窗</button>}
        {isSuper && r.role === 'member' && <button style={{ ...btn, borderColor: '#e6a85c66', color: '#f1c37d' }}
          onClick={() => setModerationId(current => current === r.id ? null : r.id)}>纪律管理</button>}
        <button style={btn} onClick={() => setDetailId(r.id)}>成员档案 / 活动记录</button>
        <button style={btn} onClick={() => void copyAccountId(r)}>复制账号 ID</button>
        <button style={{ ...btn, borderColor: r.joined ? '#ff879655' : '#7ed9b055', color: r.joined ? '#ffb5c1' : '#8de0b7' }}
          disabled={!isSuper || r.id === me || busy === r.id}
          onClick={() => void toggleAccount(r)}>
          {busy === r.id ? '处理中…' : r.joined ? '暂停班级权限' : '恢复班级权限'}
        </button>
        {isSuper && r.role === 'member' && <button
          style={{ ...btn, borderColor: '#e6a85c66', color: '#f1c37d' }}
          disabled={r.id === me || busy === r.id}
          onClick={() => void deletePosts(r)}>
          {busy === r.id ? '处理中…' : '删除全部帖子'}
        </button>}
        {isSuper && r.role === 'member' && <button
          style={{ ...btn, borderColor: '#ff5d6c88', color: '#ff9da7', background: '#ff5d6c12' }}
          disabled={r.id === me || busy === r.id}
          onClick={() => void deleteAccount(r)}>
          {busy === r.id ? '处理中…' : '直接永久删除'}
        </button>}
        {!isSuper && <span style={muted}>账号管理操作仅超级管理员可用</span>}
      </div>
    </article>)}
    {detailId && <AdminMemberModal memberId={detailId} onClose={() => setDetailId(null)} onChanged={load} isSuper={isSuper} />}
    {moderationTarget && <AdminMemberModeration
      memberId={moderationTarget.id}
      memberName={moderationTarget.display_name || moderationTarget.username}
      onClose={() => setModerationId(null)}
      setMsg={setMsg}
    />}
    {messageRecipients && <AdminMemberMessageComposer
      recipients={messageRecipients}
      onClose={() => setMessageRecipients(null)}
      setMsg={setMsg}
    />}
    {popupTarget && <AdminMemberPopupComposer
      recipient={popupTarget}
      createdBy={me}
      onClose={() => setPopupTarget(null)}
      setMsg={setMsg}
    />}
    {pageCount > 1 && <div style={{ ...panel, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12 }}>
      <button style={btn} disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))}>上一页</button>
      <span style={muted}>{page + 1} / {pageCount}</span>
      <button style={btn} disabled={page >= pageCount - 1} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}>下一页</button>
    </div>}
    <div style={{ ...panel, ...muted }}>
      <strong style={{ color: '#dce5ff' }}>管理边界说明</strong>
      <div>本版的“暂停班级权限”沿用现有 set_joined 权限函数，只限制班级成员权限，不会阻止 Supabase 登录，也不等同于远程撤销会话。</div>
      <div>“删除全部帖子”只删该成员的动态、表白墙与歌声墙帖子，账号本身保留；删除前会先显示数量并二次确认，操作写入审计日志。管理员账号与自己的帖子不能用这个按钮删除。</div>
      <div>社区禁言、私聊禁言和全站互动限制由数据库 RLS 与受保护的管理函数执行；浏览、登录和举报能力保持独立。</div>
    </div>
  </section>;
}
