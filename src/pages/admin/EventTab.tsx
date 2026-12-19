import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { mut, rowBtn, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import DateTimeField from '../../components/DateTimeField';
import { tableHasColumn } from '../../lib/dbColumns';
import { parseCapacityInput } from '../../components/fx5/fx5ProHelpers';
import AdminProTable from '../../components/admin-pro/AdminProTable';
import AdminStatCard from '../../components/admin-pro/AdminStatCard';

type SignupRow = {
  profile_id: string;
  display_name: string | null;
  username: string | null;
  status: string;
  created_at: string;
  checked_in_at: string | null;
};
type SignupData = {
  event_id: number;
  stats: { registered: number; checked_in: number; cancelled: number };
  signups: SignupRow[];
};

function statusLabel(r: SignupRow) {
  if (r.status === 'cancelled') return '已取消';
  return r.checked_in_at ? '已签到' : '已报名';
}

// wo55-108 报名名单状态筛选口径：与上面 statusLabel 一致（已取消按 status，
// 已签到按 checked_in_at，其余为已报名）。
type SignupFilterKey = 'all' | 'registered' | 'checked_in' | 'cancelled';
function signupStatusKey(r: SignupRow): Exclude<SignupFilterKey, 'all'> {
  if (r.status === 'cancelled') return 'cancelled';
  return r.checked_in_at ? 'checked_in' : 'registered';
}

// 活动状态（satwikgeddada/event-hub 的活动列表结构思路，MIT，只借页面
// 结构、不搬代码与 Firebase 后端）：已结束按有效结束时间判定
//（ends_at 为空的旧活动回落到 event_at，不编造已结束状态）；未到结束
// 时间视为即将开始，开始时间与结束时间都为空视为时间待定。
// Pro 重做：活动列表改共享 AdminProTable（Cal.com 约 50k stars 的活动 +
// 报名名单结构：活动表 + 点开看报名名单 / 签到 / 导出），新建表单与名额 /
// 结束时间编辑改 Pro 面板；报名、签到、导出 CSV 与删除口径不变。
function eventEnd(e: any): string | null {
  return e.ends_at ?? e.event_at ?? null;
}
function eventStatus(e: any): { label: string; cls: string } {
  const end = eventEnd(e);
  if (!end) return { label: '时间待定', cls: 'is-muted' };
  return new Date(end).getTime() > Date.now()
    ? { label: '即将开始', cls: 'is-info' }
    : { label: '已结束', cls: 'is-muted' };
}
type EventStatusKey = 'upcoming' | 'past' | 'unscheduled';
function eventStatusKey(e: any): EventStatusKey {
  if (!e.event_at && !e.ends_at) return 'unscheduled';
  const end = eventEnd(e);
  if (!end) return 'unscheduled';
  return new Date(end).getTime() > Date.now() ? 'upcoming' : 'past';
}
const EVENT_STATUS_PILL: Record<string, string> = { 'is-info': 'is-info', 'is-muted': 'is-waiting' };
// ISO 时间转站内日期选择器的本地输入格式（YYYY-MM-DDTHH:mm）。
function toInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

type EventRow = any & { statusKey: EventStatusKey };

export default function EventTab({ me, setMsg }: { me: string; setMsg: (s: string) => void }) {
  const [list, setList] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [at, setAt] = useState('');
  const [end, setEnd] = useState('');
  const [loc, setLoc] = useState('');
  const [cap, setCap] = useState('');
  const [capEdits, setCapEdits] = useState<Record<number, string>>({});
  const [endEdits, setEndEdits] = useState<Record<number, string>>({});
  // 结束时间字段随迁移上线：迁移前列不存在，结束时间入口先隐藏（探测到
  // 列才显示），避免按不存在的列写库。
  const [endsReady, setEndsReady] = useState(false);
  const [counts, setCounts] = useState<Record<number, { registered: number; checked_in: number }>>({});
  const [openId, setOpenId] = useState<number | null>(null);
  const [signupData, setSignupData] = useState<Record<number, SignupData>>({});
  const [busyKey, setBusyKey] = useState('');
  // wo55-106~108 报名批量签到/取消签到 + 状态筛选。
  const [selectedSignups, setSelectedSignups] = useState<string[]>([]);
  // wo55-186：只看未开始开关（只显示 event_at 在未来的活动；不改报名名单展开状态 openId）。
  const [onlyUpcoming, setOnlyUpcoming] = useState(false);
  const [signupFilter, setSignupFilter] = useState<SignupFilterKey>('all');
  // wo55-237：报名名单按报名时间排序（asc = 最早报名在前，默认；desc = 最新报名在前；只切展示顺序）。
  const [signupOrder, setSignupOrder] = useState<'asc' | 'desc'>('asc');
  const [signupBatchBusy, setSignupBatchBusy] = useState(false);
  const [signupBatchResult, setSignupBatchResult] = useState<{
    title: string; ok: number;
    failed: { name: string; reason: string }[];
    skipped: { name: string; reason: string }[];
  } | null>(null);

  async function loadCounts() {
    const { data } = await supabase.from('event_regs').select('event_id,status,checked_in_at');
    const mp: Record<number, { registered: number; checked_in: number }> = {};
    (data ?? []).forEach((r: any) => {
      if (r.status !== 'registered') return;
      const c = mp[r.event_id] || (mp[r.event_id] = { registered: 0, checked_in: 0 });
      c.registered++;
      if (r.checked_in_at) c.checked_in++;
    });
    setCounts(mp);
  }
  async function load() {
    const { data } = await supabase.from('events').select('*').order('event_at', { ascending: true }).limit(30);
    setList(data ?? []);
    loadCounts();
  }
  useEffect(() => { load(); void tableHasColumn('events', 'ends_at').then(setEndsReady); }, []);

  async function fetchSignups(eventId: number): Promise<SignupData | null> {
    const { data, error } = await supabase.rpc('admin_event_signups', { p_event_id: eventId });
    if (error) { setMsg('读取报名名单失败：' + adminErrorMessage(error)); return null; }
    const parsed = data as unknown as SignupData;
    setSignupData(prev => ({ ...prev, [eventId]: parsed }));
    return parsed;
  }

  async function toggleOpen(eventId: number) {
    if (openId === eventId) { setOpenId(null); return; }
    setOpenId(eventId);
    // wo55-106~108 换活动时清空上一个活动的勾选、筛选与批量结果。
    setSelectedSignups([]);
    setSignupFilter('all');
    setSignupBatchResult(null);
    if (!signupData[eventId]) {
      setBusyKey('load-' + eventId);
      await fetchSignups(eventId);
      setBusyKey('');
    }
  }

  async function toggleCheckin(eventId: number, row: SignupRow) {
    const key = 'checkin-' + eventId + '-' + row.profile_id;
    setBusyKey(key);
    const { error } = await supabase.rpc('admin_event_checkin', {
      p_event_id: eventId, p_profile_id: row.profile_id, p_checked: !row.checked_in_at,
    });
    setBusyKey('');
    if (error) return setMsg('签到操作失败：' + adminErrorMessage(error));
    await fetchSignups(eventId);
    loadCounts();
    setMsg(row.checked_in_at ? '已取消签到' : '已签到');
  }

  // wo55-106 批量签到 / wo55-107 批量取消签到：执行前站内二次确认；逐条调
  // admin_event_checkin（取消签到是同一 RPC 的 p_checked=false 反向调用，
  // 与上面单条 toggleCheckin 一致），不新造 RPC；已取消报名的人不参与，
  // 已是目标状态的跳过并在结果里说明。
  async function batchCheckin(eventId: number, checked: boolean) {
    const data = signupData[eventId];
    if (!data) return;
    const rows = (data.signups ?? []).filter(r => selectedSignups.includes(r.profile_id));
    if (!rows.length) { setMsg('先勾选要操作的报名人'); return; }
    const action = checked ? '批量签到' : '批量取消签到';
    const ok = await confirmDialog(
      `${action}已选的 ${rows.length} 人？${checked ? '已经签到的人会跳过' : '还没签到的人会跳过'}，已取消报名的人不参与。`,
      { confirmText: action },
    );
    if (!ok) return;
    setSignupBatchBusy(true);
    setSignupBatchResult(null);
    let done = 0;
    const failed: { name: string; reason: string }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const row of rows) {
      const name = row.display_name || row.username || '成员';
      if (row.status === 'cancelled') { skipped.push({ name, reason: '已取消报名' }); continue; }
      if (checked && row.checked_in_at) { skipped.push({ name, reason: '已签到' }); continue; }
      if (!checked && !row.checked_in_at) { skipped.push({ name, reason: '未签到' }); continue; }
      const { error } = await supabase.rpc('admin_event_checkin', {
        p_event_id: eventId, p_profile_id: row.profile_id, p_checked: checked,
      });
      if (error) { failed.push({ name, reason: adminErrorMessage(error) }); continue; }
      done += 1;
    }
    setSignupBatchBusy(false);
    setSelectedSignups([]);
    setSignupBatchResult({ title: action, ok: done, failed, skipped });
    setMsg(`${action}完成：成功 ${done} 人，失败 ${failed.length} 人，跳过 ${skipped.length} 人`);
    await fetchSignups(eventId);
    loadCounts();
  }

  // wo55-106 报名勾选：单条切换 / 全选当前筛选下的名单。
  function toggleSignupSelect(profileId: string) {
    setSelectedSignups(prev => prev.includes(profileId) ? prev.filter(x => x !== profileId) : [...prev, profileId]);
  }
  function toggleSignupAll(filtered: SignupRow[]) {
    setSelectedSignups(prev =>
      filtered.length > 0 && filtered.every(r => prev.includes(r.profile_id))
        ? prev.filter(id => !filtered.some(r => r.profile_id === id))
        : [...new Set([...prev, ...filtered.map(r => r.profile_id)])]);
  }

  // wo55-238：签到用时（小时），已签到行填（签到时间 − 报名时间）/ 3600000
  // 保留 1 位小数；未签到 / 已取消 / 时间缺失或无效时留空，不编造。
  function checkinHours(r: SignupRow): string {
    if (r.status === 'cancelled' || !r.checked_in_at || !r.created_at) return '';
    const ms = new Date(r.checked_in_at).getTime() - new Date(r.created_at).getTime();
    return Number.isFinite(ms) && ms >= 0 ? (ms / 3600000).toFixed(1) : '';
  }

  async function exportCsv(e: any) {
    setBusyKey('csv-' + e.id);
    const data = signupData[e.id] ?? (await fetchSignups(e.id));
    setBusyKey('');
    if (!data) return;
    const rows = data.signups ?? [];
    if (!rows.length) return setMsg('这个活动还没有报名记录');
    const exportRows = [
      ['姓名', '用户名', '状态', '报名时间', '签到时间', '签到用时（小时）'],
      ...rows.map(r => [
        r.display_name || r.username || '',
        r.username || '',
        statusLabel(r),
        r.created_at ? new Date(r.created_at).toLocaleString() : '',
        r.checked_in_at ? new Date(r.checked_in_at).toLocaleString() : '',
        checkinHours(r),
      ]),
    ];
    const csv = '\uFEFF' + exportRows.map(row => row.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    const safeTitle = String(e.title || '活动').replace(/[\\/:*?"<>|]/g, '').slice(0, 30) || '活动';
    link.download = '活动报名-' + safeTitle + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    URL.revokeObjectURL(url);
    setMsg('已导出 ' + rows.length + ' 条报名记录（含签到用时（小时）列）');
    void alog('event_signups_export', { event_id: e.id, count: rows.length });
  }

  // wo55-128 活动签到名单导出 CSV：只含姓名、报名状态、签到状态三列，供现场
  // 签到核对用；与上面已有的 exportCsv（姓名/用户名/状态/报名时间/签到时间/
  // 签到用时（小时）六列全量导出）不同。复用已有报名列表数据（signupData），不新查。
  // 报名状态：已报名 / 已取消；签到状态：已签到 / 未签到，已取消报名的签到状态记「—」。
  async function exportSignupCheckinCsv(e: any) {
    setBusyKey('wo55-128-' + e.id);
    const data = signupData[e.id] ?? (await fetchSignups(e.id));
    setBusyKey('');
    if (!data) return;
    const rows = data.signups ?? [];
    if (!rows.length) return setMsg('这个活动还没有报名记录');
    const signupStatus = (r: SignupRow) => r.status === 'cancelled' ? '已取消' : '已报名';
    const checkinStatus = (r: SignupRow) => r.status === 'cancelled' ? '—' : r.checked_in_at ? '已签到' : '未签到';
    const exportRows = [
      ['姓名', '报名状态', '签到状态'],
      ...rows.map(r => [
        r.display_name || r.username || '',
        signupStatus(r),
        checkinStatus(r),
      ]),
    ];
    const csv = '\uFEFF' + exportRows.map(row => row.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    const safeTitle = String(e.title || '活动').replace(/[\\/:*?"<>|]/g, '').slice(0, 30) || '活动';
    link.download = '签到名单-' + safeTitle + '-' + new Date().toISOString().slice(0, 10) + '.csv';
    link.click();
    URL.revokeObjectURL(url);
    setMsg('已导出签到名单 ' + rows.length + ' 条（姓名、报名状态、签到状态）');
    void alog('event_signup_checkin_export', { event_id: e.id, count: rows.length });
  }

  async function add() {
    if (!title.trim()) return setMsg('先写活动标题');
    const capacity = parseCapacityInput(cap);
    if (capacity === undefined) return setMsg('名额要填正整数，不填表示不限名额');
    const startIso = at ? new Date(at).toISOString() : null;
    const endIso = endsReady && end ? new Date(end).toISOString() : null;
    if (startIso && endIso && new Date(endIso).getTime() < new Date(startIso).getTime()) return setMsg('结束时间不能早于开始时间');
    const { error } = await supabase.from('events').insert({
      title: title.trim().slice(0, 60), description: desc.trim().slice(0, 500) || null,
      event_at: startIso, ...(endsReady && endIso ? { ends_at: endIso } : {}), location: loc.trim() || null, created_by: me,
      capacity,
    });
    if (error) setMsg('发布失败：' + adminErrorMessage(error));
    else { await alog('event_add', { title: title.trim(), capacity }); setTitle(''); setDesc(''); setAt(''); setEnd(''); setLoc(''); setCap(''); load(); setMsg('活动已发布'); }
  }
  async function saveEnd(e: any) {
    const raw = endEdits[e.id] ?? toInputValue(e.ends_at);
    const endIso = raw ? new Date(raw).toISOString() : null;
    if (endIso && e.event_at && new Date(endIso).getTime() < new Date(e.event_at).getTime()) return setMsg('结束时间不能早于开始时间');
    setBusyKey('end-' + e.id);
    const { error } = await supabase.from('events').update({ ends_at: endIso }).eq('id', e.id);
    setBusyKey('');
    if (error) return setMsg('结束时间保存失败：' + adminErrorMessage(error));
    await alog('event_end_update', { event_id: e.id, ends_at: endIso });
    setEndEdits(prev => { const next = { ...prev }; delete next[e.id]; return next; });
    load();
    setMsg(endIso == null ? '已清除结束时间（按开始时间判定是否结束）' : '结束时间已保存');
  }
  async function saveCapacity(e: any) {
    const raw = capEdits[e.id] ?? (e.capacity != null ? String(e.capacity) : '');
    const capacity = parseCapacityInput(raw);
    if (capacity === undefined) return setMsg('名额要填正整数，清空表示不限名额');
    setBusyKey('cap-' + e.id);
    const { error } = await supabase.from('events').update({ capacity }).eq('id', e.id);
    setBusyKey('');
    if (error) return setMsg('名额保存失败：' + adminErrorMessage(error));
    await alog('event_capacity_update', { event_id: e.id, capacity });
    setCapEdits(prev => { const next = { ...prev }; delete next[e.id]; return next; });
    load();
    setMsg(capacity == null ? '已改为不限名额' : `名额已设为 ${capacity} 人`);
  }
  async function del(id: number) {
    if (!(await confirmDialog('删除这个活动？报名数据一起删除。', { danger: true, confirmText: '确认删除' }))) return;
    const { error } = await supabase.from('events').delete().eq('id', id);
    if (!error) { await alog('event_delete', { id }); if (openId === id) setOpenId(null); load(); } else setMsg('删除失败：' + adminErrorMessage(error));
  }

  const upcomingCount = list.filter(e => { const end = eventEnd(e); return end && new Date(end).getTime() > Date.now(); }).length;
  const pastCount = list.filter(e => { const end = eventEnd(e); return end && new Date(end).getTime() <= Date.now(); }).length;
  // wo55-186：未开始活动计数（event_at 在未来；event_at 为空的活动不算未开始，
  // 与开关的过滤口径一致）。开关只过滤列表展示，不动 openId（报名名单展开状态）。
  const notStartedCount = list.filter(e => e.event_at && new Date(e.event_at).getTime() > Date.now()).length;
  const visibleList = onlyUpcoming ? list.filter(e => e.event_at && new Date(e.event_at).getTime() > Date.now()) : list;
  const rows: EventRow[] = visibleList.map(e => ({ ...e, statusKey: eventStatusKey(e) }));
  const openEvent = openId != null ? list.find(e => e.id === openId) ?? null : null;
  const openData = openId != null ? signupData[openId] : undefined;
  // wo55-108 报名名单按状态筛选后的行（筛选只影响展示，不改数据）。
  // wo55-237：再按报名时间（created_at）排序，只切展示顺序（默认最早报名在前）。
  const filteredSignups = (openData?.signups ?? []).filter(
    r => signupFilter === 'all' || signupStatusKey(r) === signupFilter,
  ).sort((a, b) => {
    const ta = Date.parse(a.created_at) || 0;
    const tb = Date.parse(b.created_at) || 0;
    return signupOrder === 'asc' ? ta - tb : tb - ta;
  });

  return (
    <div>
      <div className="admin-pro-stat-grid">
        <AdminStatCard label="活动" value={list.length} unit="个" hint="最近 30 个活动，按开始时间排序" />
        <AdminStatCard label="即将开始" value={upcomingCount} unit="个" hint="未到结束时间的活动" />
        <AdminStatCard label="已结束" value={pastCount} unit="个" hint="已过结束时间的活动" />
      </div>

      <section className="admin-pro-panel" aria-label="新建活动" style={{ marginBottom: 12 }}>
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">新建活动</h3>
            <p className="admin-pro-panel-sub">发布后成员即可报名；名额与结束时间不填表示不限 / 待定。</p>
          </div>
        </div>
        <div className="admin-pro-field">
          <label htmlFor="event-new-title">活动标题</label>
          <input id="event-new-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="活动标题，如：毕业聚餐" maxLength={60} />
        </div>
        <div className="admin-pro-field">
          <label htmlFor="event-new-desc">活动介绍</label>
          <textarea id="event-new-desc" value={desc} onChange={e => setDesc(e.target.value)} placeholder="活动介绍…" rows={2} maxLength={500} style={{ width: '100%' }} />
        </div>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          <DateTimeField value={at} onChange={setAt} style={{ flex: 1, margin: 0 }} />
          {endsReady && <DateTimeField value={end} onChange={setEnd} placeholder="结束时间（可选）" style={{ flex: 1, margin: 0 }} />}
          <input value={loc} onChange={e => setLoc(e.target.value)} placeholder="地点" style={{ flex: 1 }} />
          <input value={cap} onChange={e => setCap(e.target.value)} placeholder="名额（可选）" inputMode="numeric"
            aria-label="名额（可选，不填不限）" style={{ flex: 1, minWidth: 0 }} />
        </div>
        <button className="pri" style={{ width: 'auto', minHeight: 44, padding: '10px 26px' }} onClick={add}>发布活动</button>
      </section>

      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">活动列表</h3>
            <p className="admin-pro-panel-sub">点“报名名单”展开签到与名额 / 结束时间编辑；删除会连报名数据一起删，需二次确认。</p>
          </div>
          <span className="admin-pro-panel-count">共 {list.length} 个</span>
        </div>
        {/* wo55-186：只看未开始开关（只显示 event_at 在未来的活动；开关旁显示
            未开始活动计数）。切换只过滤列表，不改报名名单展开状态。 */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }} data-wo="wo55-186">
          <button type="button" className={onlyUpcoming ? 'mini' : 'mini ghost'} aria-pressed={onlyUpcoming}
            onClick={() => setOnlyUpcoming(v => !v)} title={onlyUpcoming ? '点按恢复看全部活动' : '点按只看未开始的活动'}>
            {onlyUpcoming ? '✓ 只看未开始' : '只看未开始'}
          </button>
          <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>未开始 {notStartedCount} 个</span>
        </div>

        <AdminProTable<EventRow>
          columns={[
            {
              key: 'title', label: '活动',
              render: e => (
                <span>
                  <strong>{e.title}</strong>
                  {e.description && <span className="admin-pro-cell-sub">{String(e.description).slice(0, 80)}</span>}
                </span>
              ),
            },
            {
              key: 'time', label: '时间',
              render: e => <span style={{ whiteSpace: 'nowrap' }}>{e.event_at ? new Date(e.event_at).toLocaleString() : '时间待定'}{e.ends_at ? ` ～ ${new Date(e.ends_at).toLocaleString()}` : ''}</span>,
            },
            { key: 'location', label: '地点', render: e => <span>{e.location || '—'}</span> },
            { key: 'registered', label: '已报名', numeric: true, render: e => <span>{(counts[e.id] || { registered: 0 }).registered} 人</span> },
            { key: 'checked_in', label: '已签到', numeric: true, render: e => <span>{(counts[e.id] || { checked_in: 0 }).checked_in} 人</span> },
            { key: 'capacity', label: '名额', render: e => <span>{e.capacity != null ? `${e.capacity} 人` : '不限名额'}</span> },
            {
              key: 'statusKey', label: '状态',
              render: e => {
                const st = eventStatus(e);
                return <span className={['admin-pro-status-pill', EVENT_STATUS_PILL[st.cls] ?? 'is-waiting'].join(' ')}>{st.label}</span>;
              },
            },
            {
              key: 'actions', label: '操作',
              render: e => (
                <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className="mini" onClick={() => toggleOpen(e.id)}>{openId === e.id ? '收起名单' : '报名名单'}</button>
                  <button className="mini ghost" disabled={busyKey === 'csv-' + e.id} onClick={() => exportCsv(e)}>
                    {busyKey === 'csv-' + e.id ? '导出中…' : '导出 CSV'}
                  </button>
                  <button className="mini danger" onClick={() => del(e.id)}>删除</button>
                </span>
              ),
            },
          ]}
          rows={rows}
          rowKey={e => e.id}
          searchKeys={e => `${e.title ?? ''} ${e.location ?? ''} ${e.description ?? ''}`}
          searchPlaceholder="搜索活动标题、地点…"
          filters={[{
            key: 'statusKey', label: '状态',
            options: [
              { value: 'upcoming', label: `即将开始 ${upcomingCount}` },
              { value: 'past', label: `已结束 ${pastCount}` },
              { value: 'unscheduled', label: `时间待定 ${rows.filter(e => e.statusKey === 'unscheduled').length}` },
            ],
          }]}
          emptyText={list.length === 0 ? '暂无活动' : '这个筛选下没有活动'}
          ariaLabel="活动列表"
        />

        {openEvent && (
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid rgba(0,0,0,.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <strong style={{ fontSize: 14 }}>{openEvent.title} · 报名名单</strong>
              <button className="mini ghost" onClick={() => setOpenId(null)}>收起</button>
            </div>
            {busyKey === 'load-' + openEvent.id && <p style={mut}>正在读取名单…</p>}
            {openData && (
              <>
                <p style={{ ...mut, margin: '8px 0 0' }}>
                  报名 {openData.stats.registered} 人 · 已签到 {openData.stats.checked_in} 人 · 已取消 {openData.stats.cancelled} 人
                </p>
                {/* wo55-108 报名名单状态筛选 chips：点选即筛，不用原生 select。 */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }} role="group" aria-label="按报名状态筛选">
                  {([
                    ['all', `全部 ${(openData.signups ?? []).length}`],
                    ['registered', `已报名 ${(openData.signups ?? []).filter(r => signupStatusKey(r) === 'registered').length}`],
                    ['checked_in', `已签到 ${(openData.signups ?? []).filter(r => signupStatusKey(r) === 'checked_in').length}`],
                    ['cancelled', `已取消 ${(openData.signups ?? []).filter(r => signupStatusKey(r) === 'cancelled').length}`],
                  ] as [SignupFilterKey, string][]).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={signupFilter === key ? 'mini' : 'mini ghost'}
                      aria-pressed={signupFilter === key}
                      onClick={() => setSignupFilter(key)}
                    >{label}</button>
                  ))}
                </div>
                {/* wo55-237：报名名单按报名时间排序切换（最早报名在前 / 最新报名在前，默认最早在前；只切展示顺序）。 */}
                <div data-wo="wo55-237" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }} role="group" aria-label="按报名时间排序">
                  {([
                    ['asc', '最早报名在前'],
                    ['desc', '最新报名在前'],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={signupOrder === key ? 'mini' : 'mini ghost'}
                      aria-pressed={signupOrder === key}
                      onClick={() => setSignupOrder(key)}
                    >{label}</button>
                  ))}
                </div>
                {/* wo55-106/107 报名批量操作栏：勾选后出现批量签到 / 批量取消签到。 */}
                {(openData.signups ?? []).length > 0 && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'rgba(0,0,0,0.88)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={filteredSignups.length > 0 && filteredSignups.every(r => selectedSignups.includes(r.profile_id))}
                        onChange={() => toggleSignupAll(filteredSignups)}
                        aria-label="全选当前筛选的报名人"
                      />
                      全选当前筛选
                    </label>
                    <span style={{ fontSize: 12.5, color: 'rgba(0,0,0,0.65)' }}>已选 {selectedSignups.length} 人</span>
                    {selectedSignups.length > 0 && (
                      <>
                        <button type="button" className="mini ghost" disabled={signupBatchBusy} onClick={() => void batchCheckin(openEvent.id, true)}>批量签到</button>
                        <button type="button" className="mini ghost" disabled={signupBatchBusy} onClick={() => void batchCheckin(openEvent.id, false)}>批量取消签到</button>
                        <button type="button" className="mini ghost" onClick={() => setSelectedSignups([])}>取消选择</button>
                      </>
                    )}
                  </div>
                )}
                {/* wo55-106/107 批量签到结果汇总：成功/失败数 + 失败名单（姓名+原因）+ 跳过的人。 */}
                {signupBatchResult && (
                  <div style={{ border: '1px solid rgba(0,0,0,.15)', borderRadius: 10, padding: '10px', marginTop: 10, background: '#fff' }}>
                    <strong style={{ fontSize: 13, color: 'rgba(0,0,0,0.88)' }}>
                      {signupBatchResult.title}结果：成功 {signupBatchResult.ok} 人
                      {signupBatchResult.failed.length > 0 ? ` · 失败 ${signupBatchResult.failed.length} 人` : ''}
                      {signupBatchResult.skipped.length > 0 ? ` · 跳过 ${signupBatchResult.skipped.length} 人` : ''}
                    </strong>
                    {signupBatchResult.failed.map((f, i) => (
                      <p key={`wo55-106-fail-${i}`} style={{ ...mut, margin: '4px 0 0' }}>失败：{f.name} —— {f.reason}</p>
                    ))}
                    {signupBatchResult.skipped.map((s, i) => (
                      <p key={`wo55-106-skip-${i}`} style={{ ...mut, margin: '4px 0 0' }}>跳过：{s.name} —— {s.reason}</p>
                    ))}
                    <div style={{ marginTop: 6 }}>
                      <button type="button" className="mini ghost" onClick={() => setSignupBatchResult(null)}>关闭</button>
                    </div>
                  </div>
                )}
                <div className="admin-pro-inline-editor">
                  <input
                    value={capEdits[openEvent.id] ?? (openEvent.capacity != null ? String(openEvent.capacity) : '')}
                    onChange={ev => setCapEdits(prev => ({ ...prev, [openEvent.id]: ev.target.value }))}
                    placeholder="名额（可选）" inputMode="numeric" aria-label={`${openEvent.title} 名额（可选，清空不限）`}
                    style={{ width: 130, minHeight: 44 }} />
                  <button className="mini ghost" style={{ minHeight: 44, padding: '8px 16px' }}
                    disabled={busyKey === 'cap-' + openEvent.id} onClick={() => saveCapacity(openEvent)}>
                    {busyKey === 'cap-' + openEvent.id ? '保存中…' : '保存名额'}
                  </button>
                </div>
                {endsReady && (
                  <div className="admin-pro-inline-editor">
                    <DateTimeField
                      value={endEdits[openEvent.id] ?? toInputValue(openEvent.ends_at)}
                      onChange={v => setEndEdits(prev => ({ ...prev, [openEvent.id]: v }))}
                      placeholder="结束时间（可选）" style={{ flex: 1, margin: 0, minWidth: 0 }} />
                    <button className="mini ghost" style={{ minHeight: 44, padding: '8px 16px' }}
                      disabled={busyKey === 'end-' + openEvent.id} onClick={() => saveEnd(openEvent)}>
                      {busyKey === 'end-' + openEvent.id ? '保存中…' : '保存结束时间'}
                    </button>
                  </div>
                )}
                <div style={{ marginTop: 10 }}>
                  <AdminProTable<SignupRow>
                    columns={[
                      // wo55-106 报名多选勾选。
                      {
                        key: 'select', label: '',
                        render: r => (
                          <input
                            type="checkbox"
                            checked={selectedSignups.includes(r.profile_id)}
                            onChange={() => toggleSignupSelect(r.profile_id)}
                            aria-label={`选择 ${r.display_name || r.username || '成员'}`}
                          />
                        ),
                      },
                      { key: 'name', label: '姓名', render: r => <strong>{r.display_name || r.username || '成员'}</strong> },
                      { key: 'username', label: '用户名', render: r => <span>{r.username ? `@${r.username}` : '—'}</span> },
                      {
                        key: 'status', label: '状态',
                        render: r => <span className={['admin-pro-status-pill', r.status === 'cancelled' ? 'is-waiting' : r.checked_in_at ? 'is-healthy' : 'is-info'].join(' ')}>{statusLabel(r)}</span>,
                      },
                      { key: 'created_at', label: '报名时间', render: r => <span style={{ whiteSpace: 'nowrap' }}>{new Date(r.created_at).toLocaleString()}</span> },
                      { key: 'checked_in_at', label: '签到时间', render: r => <span style={{ whiteSpace: 'nowrap' }}>{r.checked_in_at ? new Date(r.checked_in_at).toLocaleString() : '—'}</span> },
                      {
                        key: 'actions', label: '操作',
                        render: r => r.status === 'registered' ? (
                          <button
                            className={r.checked_in_at ? 'mini ghost' : 'mini'}
                            disabled={busyKey === 'checkin-' + openEvent.id + '-' + r.profile_id}
                            onClick={() => toggleCheckin(openEvent.id, r)}>
                            {busyKey === 'checkin-' + openEvent.id + '-' + r.profile_id ? '处理中…' : r.checked_in_at ? '取消签到' : '签到'}
                          </button>
                        ) : <span style={mut}>—</span>,
                      },
                    ]}
                    rows={filteredSignups}
                    rowKey={r => r.profile_id}
                    searchKeys={r => `${r.display_name ?? ''} ${r.username ?? ''}`}
                    searchPlaceholder="搜索报名人…"
                    emptyText={signupFilter === 'all' ? '还没有人报名' : '这个状态下没有报名人'}
                    ariaLabel="报名名单"
                  />
                </div>
                <div style={rowBtn}>
                  <button className="mini ghost" disabled={busyKey === 'csv-' + openEvent.id} onClick={() => exportCsv(openEvent)}>
                    {busyKey === 'csv-' + openEvent.id ? '导出中…' : '导出 CSV'}
                  </button>
                  {/* wo55-128 签到名单导出 CSV：姓名、报名状态、签到状态三列。 */}
                  <button className="mini ghost" disabled={busyKey === 'wo55-128-' + openEvent.id} onClick={() => exportSignupCheckinCsv(openEvent)}>
                    {busyKey === 'wo55-128-' + openEvent.id ? '导出中…' : '导出签到名单 CSV'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
