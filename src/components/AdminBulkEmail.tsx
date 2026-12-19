import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import DgLiquidPill from './dg/DgLiquidPill';

type Person = { id: string; username: string | null; display_name: string | null; real_name: string | null; created_at: string };
type Campaign = { id: number; subject: string; selected_count: number; sent_count: number; failed_count: number; no_email_count: number; provider_failure_count: number; status: string; created_at: string; completed_at: string | null; actor_name: string };
// Opensend 式内置邮件模板（只填标题与正文，不接新服务、不另建名单库）：
// 每人单独一封，不会把其他收件人的邮箱暴露给彼此；模板本身不存库，改后直接发。
const EMAIL_PRESETS = [
  { name: '活动通知', subject: '班级活动通知', body: '同学你好：\n\n近期班级有一场活动，详情见站内公告。欢迎参加，如有问题请在站内反馈。\n\nClass Memory' },
  { name: '新功能上线', subject: '网站新功能上线通知', body: '同学你好：\n\n网站上线了新功能，登录后即可体验。遇到问题请在站内反馈，我们会尽快处理。\n\nClass Memory' },
  { name: '节日问候', subject: '节日快乐', body: '同学你好：\n\n节日快乐，愿你开心顺利。\n\nClass Memory' },
] as const;

// Pro 重做：批量邮件是群发任务（选收件人 → 写邮件 → 看发送记录），版式借
// knadh/listmonk 的群发任务列表（约 24.7k stars，AGPL-3.0）与
// resend/react-email 的模板预设（约 20.1k stars，MIT）：模板 chips +
// 受众分组 + 收件人列表 + 邮件表单 + 发送记录（状态药丸）；深色液态玻璃
// 外皮换成 Pro 浅色面板，发送按钮仍走 DgLiquidPill 完成态。查询、发送
// Edge Function 调用与记录口径一字不动。
const sendBtn: React.CSSProperties = {
  width: '100%', marginTop: 12, border: 0, borderRadius: 999, padding: '9px 12px',
  background: '#ec4899', color: '#fff',
  fontSize: 12, fontWeight: 700, cursor: 'pointer',
};

const CAMPAIGN_STATUS_PILL: Record<string, string> = {
  completed: 'is-healthy',
  partial: 'is-warning',
  failed: 'is-error',
  processing: 'is-waiting',
};
const CAMPAIGN_STATUS_TEXT: Record<string, string> = {
  completed: '全部已提交给服务商',
  partial: '部分提交失败',
  failed: '发送失败',
  processing: '处理中',
};

export default function AdminBulkEmail({ setMsg }: { setMsg: (s: string) => void }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // D3 液态玻璃形变胶囊：发送成功后短暂显示完成态（对勾 + 脉冲环），2.6 秒后回落。
  const [sentDone, setSentDone] = useState(false);
  useEffect(() => {
    if (!sentDone) return;
    const timer = window.setTimeout(() => setSentDone(false), 2600);
    return () => window.clearTimeout(timer);
  }, [sentDone]);
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState<Campaign[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  // wo55-258：发送记录按状态筛选。三档口径以已有记录字段为准：
  // 已发送 = 已完成且无失败（status completed）；失败 = status failed，或
  // 失败数 failed_count / 服务商失败数 provider_failure_count 大于 0（含部分
  // 失败 partial）；待发送 = status processing（处理中）。failed_count 等
  // 字段都在记录里，失败档有真实口径、不显示空口径 0。
  const [statusFilter, setStatusFilter] = useState<'all' | 'sent' | 'failed' | 'pending'>('all');
  function campaignBucket(item: Campaign): 'sent' | 'failed' | 'pending' {
    if (item.status === 'processing') return 'pending';
    if (item.status === 'failed' || item.failed_count > 0 || item.provider_failure_count > 0) return 'failed';
    return 'sent';
  }
  const statusCounts = useMemo(() => {
    const counts = { all: history.length, sent: 0, failed: 0, pending: 0 };
    history.forEach(item => { counts[campaignBucket(item)] += 1; });
    return counts;
  }, [history]);
  const filteredHistory = useMemo(
    () => statusFilter === 'all' ? history : history.filter(item => campaignBucket(item) === statusFilter),
    [history, statusFilter],
  );
  // wo55-313：发送记录按收件人数排序切换（关 / 多在前 / 少在前）；收件
  // 人数取记录已有的 selected_count，缺失（非数字）排最后；只改展示顺序，
  // 与 wo55-258 的状态筛选叠加，不改导出（导出仍按 wo55-271 的筛选后顺序）。
  const [countSort, setCountSort] = useState<'off' | 'desc' | 'asc'>('off');
  // wo55-330（顶替项）：发送记录按发送时间排序切换（最新在前 / 最早在前）。
  // 原定「按收件人搜索」做不了：admin_email_campaign_history 返回的记录只有
  // 主题、数量、状态、发送者与时间，没有逐条收件人邮箱/姓名（页底说明亦写明
  // 记录不保存正文或邮箱地址），无法按收件人匹配；不新增收件人明细表、不改
  // 记录口径。时间排序与 wo55-258 状态筛选、wo55-313 收件人数排序叠加：
  // 先按时间排，再按收件人数排（收件人数相同时保持时间顺序）；无发送时间
  // 的记录排最后，不编造时间。
  const [timeSort, setTimeSort] = useState<'desc' | 'asc'>('desc');
  const sortedHistory = useMemo(() => {
    const byTime = [...filteredHistory].sort((a, b) => {
      const ta = a.created_at ? Date.parse(a.created_at) : NaN;
      const tb = b.created_at ? Date.parse(b.created_at) : NaN;
      if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
      if (Number.isNaN(ta)) return 1;
      if (Number.isNaN(tb)) return -1;
      return timeSort === 'desc' ? tb - ta : ta - tb;
    });
    if (countSort === 'off') return byTime;
    return byTime.sort((a, b) => {
      const ca = typeof a.selected_count === 'number' ? a.selected_count : null;
      const cb = typeof b.selected_count === 'number' ? b.selected_count : null;
      if (ca === null && cb === null) return 0;
      if (ca === null) return 1;
      if (cb === null) return -1;
      return countSort === 'desc' ? cb - ca : ca - cb;
    });
  }, [filteredHistory, countSort, timeSort]);
  useEffect(() => {
    let live = true;
    supabase.from('profiles').select('id,username,display_name,real_name,created_at').order('created_at', { ascending: false }).limit(1000)
      .then(({ data, error }) => {
        if (!live) return;
        if (error) setMsg('成员列表加载失败。');
        else setPeople((data || []) as Person[]);
        setLoading(false);
      });
    return () => { live = false; };
  }, []);
  // 邮箱在登录账号里、不在 profiles 表：复用账号管理页的管理员 RPC 取邮箱，
  // 显示在名字下方；取不到时静默回退显示用户名，不影响勾选和发送。
  useEffect(() => {
    let live = true;
    supabase.rpc('admin_member_accounts').then(({ data, error }) => {
      if (!live || error || !Array.isArray(data)) return;
      const map: Record<string, string> = {};
      (data as any[]).forEach(r => { if (r?.id && r?.email) map[r.id] = r.email; });
      setEmails(map);
    });
    return () => { live = false; };
  }, []);
  async function loadHistory() {
    setHistoryLoading(true);
    const { data, error } = await supabase.rpc('admin_email_campaign_history');
    if (error) {
      setMsg('邮件历史读取失败：' + adminErrorMessage(error));
      setHistory([]);
    } else {
      setHistory(Array.isArray(data) ? data as Campaign[] : []);
    }
    setHistoryLoading(false);
  }
  useEffect(() => { void loadHistory(); }, []);
  // 收件人或内容变化时，取消待确认状态，避免误发。
  useEffect(() => { setConfirming(false); }, [selected, subject, body]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return people.filter(p => !q || [p.username,p.display_name,p.real_name,p.id,emails[p.id]].some(v => (v || '').toLowerCase().includes(q)));
  }, [people, query, emails]);
  // wo55-212 已选成员中取不到邮箱的人数（发不出去），不计入可发送数。
  const noEmailCount = useMemo(() => selected.filter(id => !emails[id]).length, [selected, emails]);
  const sendableCount = selected.length - noEmailCount;
  function toggle(id: string) { setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]); }
  function applyPreset(preset: (typeof EMAIL_PRESETS)[number]) {
    setSubject(preset.subject);
    setBody(preset.body);
    setMsg(`已套用「${preset.name}」模板，检查无误后再发送。`);
  }
  // 受众分组快选（仍取本站成员表，不另建名单库）：单次上限 100 人，超出时取最近加入的 100 人。
  function applyGroup(kind: 'all' | 'recent30') {
    const cutoff = kind === 'recent30' ? Date.now() - 30 * 24 * 60 * 60 * 1000 : 0;
    const ids = people
      .filter(p => !cutoff || new Date(p.created_at).getTime() >= cutoff)
      .map(p => p.id)
      .slice(0, 100);
    setSelected(ids);
    setMsg(kind === 'recent30'
      ? `已选近 30 天加入的 ${ids.length} 个账号${people.filter(p => new Date(p.created_at).getTime() >= cutoff).length > 100 ? '（单次上限 100 人，已取最近加入的 100 人）' : ''}。`
      : `已选全部 ${ids.length} 个账号${people.length > 100 ? '（单次上限 100 人，已取最近加入的 100 人）' : ''}。`);
  }
  function toggleVisible() {
    const ids = filtered.map(p => p.id);
    const all = ids.length > 0 && ids.every(id => selected.includes(id));
    setSelected(prev => all ? prev.filter(id => !ids.includes(id)) : [...new Set([...prev, ...ids])]);
  }
  async function send() {
    setSentDone(false);
    if (!selected.length) { setMsg('请先选择收件账号。'); return; }
    if (!subject.trim() || subject.trim().length > 160) { setMsg('邮件标题需填写，且不超过 160 个字。'); return; }
    if (!body.trim() || body.trim().length > 10000) { setMsg('邮件内容需填写，且不超过 10000 个字。'); return; }
    if (selected.length > 100) { setMsg('单次最多选择 100 个账号，请分批发送。'); return; }
    if (!confirming) {
      setConfirming(true);
      setMsg(`已选择 ${selected.length} 个账号，再点一次「确认发送」就会发出，发送后无法撤回；改动收件人或内容可取消确认。`);
      return;
    }
    setConfirming(false);
    setBusy(true); setMsg('正在发送邮件，请不要关闭页面…');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('登录状态已失效，请重新登录。');
      const { data: result, error: invokeError } = await supabase.functions.invoke('admin-bulk-email', {
        body: { userIds: selected, subject: subject.trim(), text: body.trim() },
      });
      if (invokeError) throw new Error(adminErrorMessage(invokeError, '发送失败。请检查邮件服务配置。'));
      if (result?.error) throw new Error(result.error || '发送失败。请检查邮件服务配置。');
      setMsg(`发送任务完成：已提交 ${result.sent || 0} 封，未提交 ${result.failed || 0} 封。${result.detail ? '失败原因：' + result.detail : ''}`);
      setSentDone(true);
      setSelected([]);
      await loadHistory();
    } catch (e) { setMsg(adminErrorMessage(e, '发送失败。')); }
    finally { setBusy(false); }
  }
  // wo55-271：导出当前筛选后（wo55-258 状态筛选后）的发送记录 CSV。
  // 列与发送记录展示一致：主题、状态、选中/已提交/失败/无邮箱/服务商失败
  // 人数、发送者、时间；无记录时按钮禁用（见下方 title），不导出空文件。
  function exportHistoryCsv() {
    if (!filteredHistory.length) return;
    const csvCell = (v: string) => '"' + v.replace(/"/g, '""') + '"';
    const lines = [
      ['主题', '状态', '选中人数', '已提交', '失败', '无邮箱', '服务商失败', '发送者', '时间'].map(csvCell).join(','),
      ...filteredHistory.map(item => [
        item.subject,
        CAMPAIGN_STATUS_TEXT[item.status] ?? item.status,
        String(item.selected_count),
        String(item.sent_count),
        String(item.failed_count),
        String(item.no_email_count),
        String(item.provider_failure_count),
        item.actor_name,
        item.created_at ? new Date(item.created_at).toLocaleString() : '',
      ].map(csvCell).join(',')),
    ];
    const stamp = new Date().toISOString().slice(0, 10);
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = '批量邮件发送记录-' + stamp + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setMsg('已导出当前筛选的 ' + filteredHistory.length + ' 条发送记录为 CSV。');
  }
  return <section className="admin-email-page">
    <div className="admin-pro-panel">
      <div className="admin-pro-panel-head">
        <div>
          <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>批量发送邮件</h2>
          <p className="admin-pro-panel-sub">搜索并勾选收件账号，再填写邮件标题和正文。系统会逐个发送，不会把其他收件人的邮箱地址暴露给彼此。每次最多 100 个账号。</p>
        </div>
        <span className="admin-pro-panel-count">已选择 {selected.length} 个账号</span>
      </div>
      <div className="admin-pro-actions-row">
        <span style={{ color: 'rgba(67,48,77,0.68)', fontSize: 12 }}>常用模板：</span>
        {EMAIL_PRESETS.map(preset => <button key={preset.name} type="button" className="admin-pro-chip" onClick={() => applyPreset(preset)}>{preset.name}</button>)}
      </div>
      <div className="admin-pro-actions-row">
        <span style={{ color: 'rgba(67,48,77,0.68)', fontSize: 12 }}>受众分组：</span>
        <button type="button" className="admin-pro-chip" onClick={() => applyGroup('all')}>全部成员</button>
        <button type="button" className="admin-pro-chip" onClick={() => applyGroup('recent30')}>近 30 天加入</button>
      </div>
      <div className="admin-pro-field">
        <label htmlFor="admin-email-query">搜索收件账号</label>
        <input id="admin-email-query" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索昵称、姓名或用户名…" />
      </div>
      <div className="admin-pro-actions-row">
        {/* wo55-212 已选成员中有多少人取不到邮箱（发不出去），无邮箱者不计入可发送数。 */}
        <span data-wo="wo55-212" style={{ color: 'rgba(67,48,77,0.68)', fontSize: 12 }}>
          已选择 {selected.length} 个账号 · 可发送 {sendableCount} 个
          {noEmailCount > 0 ? ` · 其中 ${noEmailCount} 人没有邮箱，发不出去` : ''}
        </span>
        <button type="button" className="mini ghost" onClick={toggleVisible}>{filtered.length && filtered.every(p => selected.includes(p.id)) ? '取消选择当前列表' : '选择当前列表'}</button>
      </div>
      <div className="admin-pro-list" style={{ maxHeight: 190, overflowY: 'auto' }}>
        {loading ? <p className="admin-pro-empty">加载成员中…</p> : filtered.map(p => <label key={p.id} className="admin-pro-list-row" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
          <strong>{p.display_name || p.real_name || p.username || '未命名账号'}</strong>
          <span style={{ fontSize: 11, color: 'rgba(67,48,77,0.68)', flexShrink: 0, overflowWrap: 'anywhere' }}>{emails[p.id] || p.username || p.id.slice(0, 8)}</span>
        </label>)}
        {!loading && !filtered.length && <p className="admin-pro-empty">没有匹配的账号。</p>}
      </div>
      <div className="admin-pro-field" style={{ marginTop: 12 }}>
        <label htmlFor="admin-email-subject">邮件标题</label>
        <input id="admin-email-subject" value={subject} onChange={e => setSubject(e.target.value)} maxLength={160} placeholder="例如：班级活动通知" />
      </div>
      <div className="admin-pro-field">
        <label htmlFor="admin-email-body">邮件内容</label>
        <textarea id="admin-email-body" value={body} onChange={e => setBody(e.target.value)} maxLength={10000} rows={6} placeholder="写下邮件正文…" style={{ width: '100%', resize: 'vertical' }} />
      </div>
      <DgLiquidPill
        phase={busy ? 'working' : sentDone ? 'done' : 'idle'}
        idleLabel={confirming ? `确认发送？将发送给 ${selected.length} 个账号` : `发送给已选择的 ${selected.length} 个账号`}
        workingLabel="发送中…"
        doneLabel="已发送"
        confirming={confirming}
        disabled={busy}
        onClick={() => void send()}
        style={{ ...sendBtn, opacity: busy ? .6 : 1 }}
      />
      <p className="admin-pro-panel-note">只向你明确勾选的账号发送；请勿发送骚扰、敏感或与社区无关的邮件。发送记录只保存邮件主题、数量和状态，不保存正文或邮箱地址。</p>
    </div>
    <div className="admin-pro-panel" style={{ marginTop: 12 }}>
      <div className="admin-pro-panel-head">
        <div>
          <h2 className="admin-pro-panel-title" style={{ fontSize: 16 }}>最近发送记录</h2>
          <p className="admin-pro-panel-sub">最近 30 次邮件任务；记录不代表收件箱最终送达。失败口径：状态为发送失败，或失败数 / 服务商失败数大于 0（含部分失败）。</p>
        </div>
        <button type="button" className="mini ghost" disabled={historyLoading} onClick={() => void loadHistory()}>{historyLoading ? '刷新中…' : '刷新'}</button>
        {/* wo55-271：导出当前筛选后的发送记录 CSV；无记录时禁用并提示。 */}
        <button type="button" className="mini ghost" data-wo="wo55-271" disabled={!filteredHistory.length}
          title={filteredHistory.length ? `导出当前筛选的 ${filteredHistory.length} 条发送记录为 CSV` : '当前筛选下暂无发送记录可导出'}
          onClick={exportHistoryCsv}>
          导出 CSV{filteredHistory.length ? `（${filteredHistory.length} 条）` : ''}
        </button>
      </div>
      {/* wo55-258：发送记录按状态筛选 chips（已发送 / 失败 / 待发送，附条数；只筛已加载记录）。 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }} role="group" aria-label="按发送状态筛选记录" data-wo="wo55-258">
        {([
          ['all', '全部', statusCounts.all],
          ['sent', '已发送', statusCounts.sent],
          ['failed', '失败', statusCounts.failed],
          ['pending', '待发送', statusCounts.pending],
        ] as const).map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            className={'admin-pro-chip' + (statusFilter === value ? ' is-active' : '')}
            aria-pressed={statusFilter === value}
            onClick={() => setStatusFilter(value)}
          >
            {label}（{count}）
          </button>
        ))}
      </div>
      {historyLoading && !history.length && <p className="admin-pro-empty">正在读取发送记录…</p>}
      {!historyLoading && !history.length && <p className="admin-pro-empty">暂无邮件发送记录。</p>}
      {!historyLoading && history.length > 0 && filteredHistory.length === 0 && <p className="admin-pro-empty">当前状态下暂无发送记录。</p>}
      {/* wo55-313：发送记录按收件人数排序切换（关 → 多在前 → 少在前 → 关）；收件人数缺失的记录排最后。 */}
      {filteredHistory.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
          <button type="button" className="mini ghost" data-wo="wo55-313" aria-pressed={countSort !== 'off'}
            onClick={() => setCountSort(v => v === 'off' ? 'desc' : v === 'desc' ? 'asc' : 'off')}
            title="按收件人数排序发送记录；收件人数缺失的记录排最后">
            {countSort === 'off' ? '收件人数排序' : countSort === 'desc' ? '收件人数多在前 ↓' : '收件人数少在前 ↑'}
          </button>
          {/* wo55-330（顶替项）：发送记录按发送时间排序切换（最新在前 ↔ 最早在前）；
              与收件人数排序叠加（人数相同时保持时间顺序）；无发送时间的记录排最后。 */}
          <button type="button" className="mini ghost" data-wo="wo55-330" aria-pressed={timeSort === 'asc'}
            onClick={() => setTimeSort(v => v === 'desc' ? 'asc' : 'desc')}
            title="按发送时间排序发送记录；无发送时间的记录排最后">
            {timeSort === 'desc' ? '发送时间最新在前 ↓' : '发送时间最早在前 ↑'}
          </button>
        </div>
      )}
      {sortedHistory.map(item => (
        <div key={item.id} className="admin-pro-feedback-item">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
            <strong style={{ fontSize: 13.5, minWidth: 0, overflowWrap: 'anywhere' }}>{item.subject}</strong>
            <span className={['admin-pro-status-pill', CAMPAIGN_STATUS_PILL[item.status] ?? 'is-waiting'].join(' ')}>{CAMPAIGN_STATUS_TEXT[item.status] ?? '处理中'}</span>
          </div>
          <div className="admin-pro-feedback-meta" style={{ marginTop: 4 }}>
            <span>#{item.id}</span>
            <span>{new Date(item.created_at).toLocaleString()}</span>
            <span>{item.actor_name}</span>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, marginTop: 6 }}>
            <span>选中 {item.selected_count}</span>
            <span style={{ color: '#389e0d' }}>已提交 {item.sent_count}</span>
            <span style={{ color: item.failed_count ? '#be123c' : 'rgba(67,48,77,0.68)' }}>失败 {item.failed_count}</span>
            {item.no_email_count > 0 && <span>无邮箱 {item.no_email_count}</span>}
            {item.provider_failure_count > 0 && <span>服务商失败 {item.provider_failure_count}</span>}
          </div>
        </div>
      ))}
    </div>
  </section>;
}
