import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog, promptDialog } from '../lib/dialog';
import { isMissingFunctionError } from '../lib/dbColumns';
import { timeAgo } from '../lib/time';

type Item = {
  id: string; profile_id: string; request_date: string; request_type: string;
  description: string; contact: string | null; status: string; created_at: string;
  resolution_note?: string | null;
};
const LABEL: Record<string, string> = {
  selected: '今日处理中', pending: '候选中', not_found: '未找到', completed: '已完成', closed: '今日名额已用完',
};
// 审批流状态划分（yile2020/fastapi-react-admin 的待办/已办/抄送思路，
// MIT，只借状态划分与待办列表版式，不搬 FastAPI 后端与样式）：
// 待办 = selected + pending；已办 = completed + not_found + closed。
const TODO = new Set(['selected', 'pending']);

export default function AdminAuthorizedRequests({ setMsg }: { setMsg: (s: string) => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'todo' | 'done'>('todo');

  async function load() {
    // select('*')：resolution_note 列随迁移上线，迁移前行里没有该字段也
    // 能正常读（undefined 视为无备注），不因缺列整表报错。
    const { data, error: e } = await (supabase as any).from('authorized_request_queue')
      .select('*')
      .order('created_at', { ascending: true }).limit(100);
    if (e) setError('读取队列失败：' + adminErrorMessage(e));
    else { setError(''); setItems((data || []) as Item[]); }
  }
  useEffect(() => { void load(); }, []);

  const counts = useMemo(() => ({
    all: items.length,
    todo: items.filter(i => TODO.has(i.status)).length,
    done: items.filter(i => !TODO.has(i.status)).length,
  }), [items]);
  const shown = filter === 'all' ? items : items.filter(i => filter === 'todo' ? TODO.has(i.status) : !TODO.has(i.status));

  async function resolve(item: Item, found: boolean) {
    // 通过/驳回需二次确认并留备注：先填备注（可留空），再二次确认。
    const note = await promptDialog(found ? '标记为已完成，可留备注（申请人可见的处理说明）：' : '标记为未找到并通知申请人、递补下一位，可留备注：', {
      placeholder: '备注（可留空）',
      confirmText: found ? '下一步' : '下一步',
    });
    if (note === null) return;
    const prompt = found ? '确认将这项申请标记为已完成？' : '确认标记为未找到，并通知申请人、递补下一位？';
    if (!(await confirmDialog(prompt, { danger: !found, confirmText: found ? '确认完成' : '确认未找到' }))) return;
    setBusy(item.id); setError('');
    // 备注随新签名落库；迁移未执行时新签名不存在（PGRST202），退回旧签
    // 名先完成处理，并如实告诉管理员备注没存上（不静默丢备注）。
    const trimmedNote = note.trim().slice(0, 500) || null;
    let result = await (supabase as any).rpc('admin_resolve_authorized_request', {
      p_request_id: item.id, p_found: found, p_note: trimmedNote,
    });
    let noteDropped = false;
    if (result.error && isMissingFunctionError(result.error)) {
      noteDropped = trimmedNote !== null;
      result = await (supabase as any).rpc('admin_resolve_authorized_request', {
        p_request_id: item.id, p_found: found,
      });
    }
    const { data, error: e } = result;
    setBusy(null);
    if (e) { setError('处理失败：' + adminErrorMessage(e)); return; }
    setMsg((data?.message || (found ? '申请已完成。' : '已标记未找到并处理递补。'))
      + (noteDropped ? '（备注未保存：数据库迁移尚未执行，请执行迁移后重新备注。）' : ''));
    await load();
  }

  return <section style={{ display: 'grid', gap: 12 }}>
    <div className="rv-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>开盒申请队列</h2>
          <p className="rv-muted" style={{ margin: '5px 0 0' }}>按申请时间排序 · 每日最多完成一项 · 通过/驳回需二次确认并留备注</p>
        </div>
        <button className="mini ghost" onClick={() => void load()}>刷新</button>
      </div>
      <div className="rv-filter-row" style={{ marginTop: 10 }}>
        {([['todo', '待办'], ['done', '已办'], ['all', '全部']] as const).map(([v, l]) => (
          <button key={v} className={'mini' + (filter === v ? '' : ' ghost')} aria-pressed={filter === v} onClick={() => setFilter(v)}>
            {l}（{counts[v]}）
          </button>
        ))}
      </div>
    </div>
    {error && <p role="alert" style={{ color: '#b42318', fontSize: 12 }}>{error}</p>}
    {shown.length === 0 && !error && <div className="rv-card"><p className="rv-muted" style={{ margin: 0 }}>暂无申请。</p></div>}
    {shown.map(item => <article key={item.id} className="rv-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13 }}>{item.request_type}</strong>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className={'rv-badge ' + (TODO.has(item.status) ? 'is-warn' : 'is-ok')}>{LABEL[item.status] || item.status}</span>
          {TODO.has(item.status) && <span className="rv-wait">已等待 {timeAgo(item.created_at)}</span>}
        </span>
      </div>
      <div style={{ fontSize: 12, lineHeight: 1.7, whiteSpace: 'pre-wrap', marginTop: 8 }}>{item.description}</div>
      {item.resolution_note && <div style={{ fontSize: 12, lineHeight: 1.7, marginTop: 8, padding: '8px 10px', borderRadius: 10, background: '#f4f7fb' }}>处理备注：{item.resolution_note}</div>}
      <div className="rv-muted" style={{ marginTop: 8, lineHeight: 1.6 }}>
        提交：{new Date(item.created_at).toLocaleString()} · 日期：{item.request_date}<br />
        申请人：{item.profile_id.slice(0, 8)}…{item.contact ? ' · 联系方式：' + item.contact : ''}
      </div>
      {item.status === 'selected' && <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <button className="mini ghost" disabled={busy === item.id} onClick={() => void resolve(item, false)}>未找到 / 递补</button>
        <button className="mini" disabled={busy === item.id} onClick={() => void resolve(item, true)}>标记完成</button>
      </div>}
    </article>)}
  </section>;
}
