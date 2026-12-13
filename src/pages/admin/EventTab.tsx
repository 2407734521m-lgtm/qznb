import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { card, h3, mut, rowBtn, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import DateTimeField from '../../components/DateTimeField';
import { tableHasColumn } from '../../lib/dbColumns';
import { parseCapacityInput } from '../../components/fx5/fx5ProHelpers';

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

// 活动状态（satwikgeddada/event-hub 的活动列表结构思路，MIT，只借页面
// 结构、不搬代码与 Firebase 后端）：已结束按有效结束时间判定
//（ends_at 为空的旧活动回落到 event_at，不编造已结束状态）；未到结束
// 时间视为即将开始，开始时间与结束时间都为空视为时间待定。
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
// ISO 时间转站内日期选择器的本地输入格式（YYYY-MM-DDTHH:mm）。
function toInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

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
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'past' | 'unscheduled'>('all');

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

  async function exportCsv(e: any) {
    setBusyKey('csv-' + e.id);
    const data = signupData[e.id] ?? (await fetchSignups(e.id));
    setBusyKey('');
    if (!data) return;
    const rows = data.signups ?? [];
    if (!rows.length) return setMsg('这个活动还没有报名记录');
    const exportRows = [
      ['姓名', '用户名', '状态', '报名时间', '签到时间'],
      ...rows.map(r => [
        r.display_name || r.username || '',
        r.username || '',
        statusLabel(r),
        r.created_at ? new Date(r.created_at).toLocaleString() : '',
        r.checked_in_at ? new Date(r.checked_in_at).toLocaleString() : '',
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
    setMsg('已导出 ' + rows.length + ' 条报名记录');
    void alog('event_signups_export', { event_id: e.id, count: rows.length });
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
  const filteredList = list.filter(e => {
    if (filter === 'all') return true;
    if (filter === 'unscheduled') return !e.event_at && !e.ends_at;
    const end = eventEnd(e);
    if (!end) return false;
    const future = new Date(end).getTime() > Date.now();
    return filter === 'upcoming' ? future : !future;
  });
  return (
    <div>
      <div className="rv-card">
        <h3 style={h3}>活动管理</h3>
        <div className="rv-event-stats" style={{ marginBottom: 10 }}>
          <span>共 <strong>{list.length}</strong> 个活动</span>
          <span>即将开始 <strong>{list.filter(e => { const end = eventEnd(e); return end && new Date(end).getTime() > Date.now(); }).length}</strong></span>
          <span>已结束 <strong>{list.filter(e => { const end = eventEnd(e); return end && new Date(end).getTime() <= Date.now(); }).length}</strong></span>
        </div>
        <div className="rv-filter-row" style={{ marginBottom: 12 }}>
          {([['all', '全部'], ['upcoming', '即将开始'], ['past', '已结束'], ['unscheduled', '时间待定']] as const).map(([v, l]) => (
            <button key={v} className={'mini' + (filter === v ? '' : ' ghost')} aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}</button>
          ))}
        </div>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="活动标题，如：毕业聚餐" maxLength={60} style={{ marginBottom: 8 }} />
      <textarea value={desc} onChange={e => setDesc(e.target.value)} placeholder="活动介绍…" rows={2} maxLength={500} style={{ width: '100%', marginBottom: 8 }} />
      <div className="row" style={{ gap: 8, marginBottom: 8 }}>
        <DateTimeField value={at} onChange={setAt} style={{ flex: 1, margin: 0 }} />
        {endsReady && <DateTimeField value={end} onChange={setEnd} placeholder="结束时间（可选）" style={{ flex: 1, margin: 0 }} />}
        <input value={loc} onChange={e => setLoc(e.target.value)} placeholder="地点" style={{ flex: 1 }} />
        <input value={cap} onChange={e => setCap(e.target.value)} placeholder="名额（可选）" inputMode="numeric"
          aria-label="名额（可选，不填不限）" style={{ flex: 1, minWidth: 0 }} />
      </div>
      <button className="pri" style={{ width: 'auto', minHeight: 44, padding: '10px 26px' }} onClick={add}>发布活动</button>
      </div>
      <div style={card}>
        {filteredList.map(e => {
          const c = counts[e.id] || { registered: 0, checked_in: 0 };
          const open = openId === e.id;
          const data = signupData[e.id];
          const st = eventStatus(e);
          return (
            <div key={e.id} style={{ padding: '8px 0', borderBottom: '1px solid #ffffff0c' }}>
              <div className="rv-event-head">
                <div style={{ fontSize: 14, fontWeight: 700 }}>{e.title}</div>
                <span className={'rv-badge ' + st.cls}>{st.label}</span>
              </div>
              <div style={mut}>{e.event_at ? new Date(e.event_at).toLocaleString() : '时间待定'}{e.ends_at ? ` ～ ${new Date(e.ends_at).toLocaleString()}` : ''}{e.location ? ` · ${e.location}` : ''}</div>
              <div className="rv-event-stats" style={{ marginTop: 4 }}>
                <span>已报名 <strong>{c.registered}</strong> 人</span>
                <span>已签到 <strong>{c.checked_in}</strong> 人</span>
                <span>{e.capacity != null ? `名额 ${e.capacity} 人` : '不限名额'}</span>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 6, alignItems: 'center' }}>
                <input
                  value={capEdits[e.id] ?? (e.capacity != null ? String(e.capacity) : '')}
                  onChange={ev => setCapEdits(prev => ({ ...prev, [e.id]: ev.target.value }))}
                  placeholder="名额（可选）" inputMode="numeric" aria-label={`${e.title} 名额（可选，清空不限）`}
                  style={{ width: 130, minHeight: 44 }} />
                <button className="mini ghost" style={{ minHeight: 44, padding: '8px 16px' }}
                  disabled={busyKey === 'cap-' + e.id} onClick={() => saveCapacity(e)}>
                  {busyKey === 'cap-' + e.id ? '保存中…' : '保存名额'}
                </button>
              </div>
              {endsReady && (
                <div className="row" style={{ gap: 8, marginTop: 6, alignItems: 'center' }}>
                  <DateTimeField
                    value={endEdits[e.id] ?? toInputValue(e.ends_at)}
                    onChange={v => setEndEdits(prev => ({ ...prev, [e.id]: v }))}
                    placeholder="结束时间（可选）" style={{ flex: 1, margin: 0, minWidth: 0 }} />
                  <button className="mini ghost" style={{ minHeight: 44, padding: '8px 16px' }}
                    disabled={busyKey === 'end-' + e.id} onClick={() => saveEnd(e)}>
                    {busyKey === 'end-' + e.id ? '保存中…' : '保存结束时间'}
                  </button>
                </div>
              )}
              <div style={rowBtn}>
                <button className="mini" style={{ minHeight: 44, padding: '8px 16px' }} onClick={() => toggleOpen(e.id)}>
                  {open ? '收起名单' : '报名名单'}
                </button>
                <button className="mini ghost" style={{ minHeight: 44, padding: '8px 16px' }} disabled={busyKey === 'csv-' + e.id} onClick={() => exportCsv(e)}>
                  {busyKey === 'csv-' + e.id ? '导出中…' : '导出 CSV'}
                </button>
                <button className="mini danger" style={{ minHeight: 44, padding: '8px 16px' }} onClick={() => del(e.id)}>删除</button>
              </div>
              {open && (
                <div style={{ marginTop: 8 }}>
                  {busyKey === 'load-' + e.id && <p style={mut}>正在读取名单…</p>}
                  {data && (
                    <>
                      <div style={mut}>
                        报名 {data.stats.registered} 人 · 已签到 {data.stats.checked_in} 人 · 已取消 {data.stats.cancelled} 人
                      </div>
                      {(data.signups ?? []).map(r => (
                        <div key={r.profile_id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '6px 0', borderBottom: '1px solid #ffffff08' }}>
                          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{r.display_name || r.username || '成员'}</span>
                          {r.username && r.display_name && <span style={mut}>@{r.username}</span>}
                          <span style={{
                            fontSize: 11.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999,
                            color: r.status === 'cancelled' ? '#8a97a8' : r.checked_in_at ? '#1c7c4d' : '#2f6fed',
                            background: r.status === 'cancelled' ? '#eef1f5' : r.checked_in_at ? '#e6f4ec' : '#e9f0fe',
                          }}>{statusLabel(r)}</span>
                          <span style={mut}>报名 {new Date(r.created_at).toLocaleString()}</span>
                          {r.checked_in_at && <span style={mut}>签到 {new Date(r.checked_in_at).toLocaleString()}</span>}
                          {r.status === 'registered' && (
                            <button
                              className={r.checked_in_at ? 'mini ghost' : 'mini'}
                              style={{ minHeight: 44, padding: '8px 16px', marginLeft: 'auto' }}
                              disabled={busyKey === 'checkin-' + e.id + '-' + r.profile_id}
                              onClick={() => toggleCheckin(e.id, r)}>
                              {busyKey === 'checkin-' + e.id + '-' + r.profile_id ? '处理中…' : r.checked_in_at ? '取消签到' : '签到'}
                            </button>
                          )}
                        </div>
                      ))}
                      {(data.signups ?? []).length === 0 && <p style={mut}>还没有人报名</p>}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {filteredList.length === 0 && <p style={mut}>{list.length === 0 ? '暂无活动' : '这个筛选下没有活动'}</p>}
      </div>
    </div>
  );
}
