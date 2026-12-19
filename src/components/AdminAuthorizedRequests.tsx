import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog, promptDialog } from '../lib/dialog';
import { isMissingFunctionError } from '../lib/dbColumns';
import { timeAgo } from '../lib/time';
import AdminProTable from './admin-pro/AdminProTable';
import AdminStatCard from './admin-pro/AdminStatCard';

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
// Pro 重做：待办 / 已办改共享 AdminStatCard（点卡切换），队列改共享
// AdminProTable（NocoBase 约 25k stars 的待办列表版式：状态分区 +
// 行内处理；react-admin List 的搜索 + 分页照此排）。处理与备注回退口径不变。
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

  return (
    <div>
      <div className="admin-pro-stat-grid">
        <AdminStatCard label="待办" value={counts.todo} unit="项" hint="今日处理中 + 候选中" onClick={() => setFilter('todo')} />
        <AdminStatCard label="已办" value={counts.done} unit="项" hint="已完成 / 未找到 / 名额已用完" onClick={() => setFilter('done')} />
        <AdminStatCard label="全部" value={counts.all} unit="项" hint="按申请时间排序，最多 100 项" onClick={() => setFilter('all')} />
      </div>

      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div>
            <h3 className="admin-pro-panel-title">开盒申请队列</h3>
            <p className="admin-pro-panel-sub">按申请时间排序 · 每日最多完成一项 · 通过/驳回需二次确认并留备注</p>
          </div>
          <button className="mini ghost" onClick={() => void load()}>刷新</button>
        </div>

        {error && <p role="alert" style={{ color: '#cf1322', fontSize: 12 }}>{error}</p>}
        <AdminProTable<Item>
          columns={[
            { key: 'request_type', label: '类型', render: item => <strong>{item.request_type}</strong> },
            {
              key: 'description', label: '申请内容',
              render: item => <span className="admin-pro-cell-text">{item.description}</span>,
            },
            {
              key: 'status', label: '状态',
              render: item => <span className={['admin-pro-status-pill', TODO.has(item.status) ? 'is-warning' : 'is-healthy'].join(' ')}>{LABEL[item.status] || item.status}</span>,
            },
            { key: 'profile_id', label: '申请人', render: item => <span>{item.profile_id.slice(0, 8)}…{item.contact ? ` · ${item.contact}` : ''}</span> },
            {
              key: 'created_at', label: '提交',
              render: item => (
                <span>
                  <span style={{ whiteSpace: 'nowrap' }}>{new Date(item.created_at).toLocaleString()}</span>
                  {TODO.has(item.status) && <span className="admin-pro-cell-sub">已等待 {timeAgo(item.created_at)}</span>}
                  <span className="admin-pro-cell-sub">日期：{item.request_date}</span>
                </span>
              ),
            },
            {
              key: 'resolution_note', label: '处理备注',
              render: item => item.resolution_note
                ? <span className="admin-pro-cell-text">{item.resolution_note}</span>
                : <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5 }}>—</span>,
            },
            {
              key: 'actions', label: '操作',
              render: item => item.status === 'selected' ? (
                <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                  <button className="mini ghost" disabled={busy === item.id} onClick={() => void resolve(item, false)}>未找到 / 递补</button>
                  <button className="mini" disabled={busy === item.id} onClick={() => void resolve(item, true)}>标记完成</button>
                </span>
              ) : <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: 12.5 }}>{item.status === 'pending' ? '候选中，等待排到今日处理' : '—'}</span>,
            },
          ]}
          rows={shown}
          rowKey={item => item.id}
          searchKeys={item => `${item.request_type} ${item.description} ${item.profile_id} ${item.contact ?? ''}`}
          searchPlaceholder="搜索申请类型、内容、申请人…"
          emptyText={items.length === 0 ? '暂无申请。' : '这个筛选下没有申请。'}
          ariaLabel="开盒申请队列"
        />
      </section>
    </div>
  );
}
