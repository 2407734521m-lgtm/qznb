import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { mut, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import AdminStatCard from '../../components/admin-pro/AdminStatCard';
import AdminProTable from '../../components/admin-pro/AdminProTable';

type Gp = { profile_id: string; game_name: string; rank: string | null; game_uid: string | null; status: string };
export default function GameTab({ setMsg }: { setMsg: (s: string) => void }) {
  const [pend, setPend] = useState<Gp[]>([]);
  const [ok, setOk] = useState<Gp[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  async function load() {
    const { data } = await supabase.from('game_profiles').select('profile_id, game_name, rank, game_uid, status').order('created_at', { ascending: false });
    const list = (data ?? []) as Gp[];
    setPend(list.filter(x => x.status === 'pending')); setOk(list.filter(x => x.status === 'approved'));
    const ids = [...new Set(list.map(x => x.profile_id))];
    if (ids.length) {
      const { data: dir } = await supabase.rpc('member_directory', { q: '', lim: 200, skip: 0 });
      const mp: Record<string, string> = {};
      ((dir ?? []) as any[]).forEach((x: any) => { if (ids.includes(x.id)) mp[x.id] = x.display_name ?? x.username; });
      setNames(mp);
    }
  }
  useEffect(() => { load(); }, []);
  async function review(pid: string, approve: boolean) {
    const { error } = await supabase.rpc('review_game_profile', { pid, approve });
    if (!error) { await alog(approve ? 'game_approve' : 'game_reject', { pid }); load(); setMsg(approve ? '已通过' : '已驳回'); }
    else setMsg('操作失败：' + adminErrorMessage(error));
  }
  async function revoke(pid: string) {
    if (!(await confirmDialog('撤销这个段位认证？', { danger: true, confirmText: '确认撤销' }))) return;
    // review_game_profile 只更新 status='pending' 的行，对已通过的行调用必定
    // 抛错（审计 FIX-4-4）；撤销直接把行改回待审核——该 RPC 除了改状态不做
    // 别的（无审计、无通知），而 gp_admin 策略允许管理员直接写这张表。
    const { data, error } = await supabase.from('game_profiles')
      .update({ status: 'pending', updated_at: new Date().toISOString() })
      .eq('profile_id', pid).eq('status', 'approved').select('profile_id').maybeSingle();
    if (error) { setMsg('操作失败：' + adminErrorMessage(error)); return; }
    if (!data) { setMsg('操作失败：该段位已不是已通过状态。'); return; }
    await alog('game_revoke', { pid }); load();
  }
  // 排行榜展示（trophyso/ui 的前三领奖台 + 排名列表思路，MIT，只借
  // 展示版式、不接 Trophy SaaS API、不引 shadcn/Tailwind）：领奖台取
  // 已通过的前三位，移动端横向三卡，排名列表单列；审核操作仍在每行末尾。
  // Pro 重做：领奖台用共享 AdminStatCard，两个队列用共享 AdminProTable
  // （react-admin List 版式：搜索 + 表格 + 行内操作），数据与操作不变。
  const podium = ok.slice(0, 3);
  const searchKeys = (g: Gp) => `${names[g.profile_id] ?? ''} ${g.game_name} ${g.rank ?? ''} ${g.game_uid ?? ''}`;
  return (
    <div>
      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">游戏段位审核</h3><p className="admin-pro-panel-sub">待审核 {pend.length} · 已通过 {ok.length} · 段位数据仍来自本站，审核操作在每行末尾。</p></div>
        </div>
      </section>

      {ok.length > 0 && (
        <div className="admin-pro-panel-grid-3" aria-label="已通过段位前三">
          {podium.map((g, i) => (
            <AdminStatCard
              key={g.profile_id}
              label={`第 ${i + 1} 名`}
              value={names[g.profile_id] || '…'}
              hint={`${g.game_name}${g.rank ? ` · ${g.rank}` : ''}`}
            />
          ))}
        </div>
      )}

      <section className="admin-pro-panel" aria-label="待审核段位">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">待审核</h3><p className="admin-pro-panel-sub">通过或驳回后即进入已通过 / 移出队列</p></div>
          <span className="admin-pro-panel-count">{pend.length} 条</span>
        </div>
        <AdminProTable<Gp>
          columns={[
            { key: 'member', label: '成员', render: g => <strong>{names[g.profile_id] || '…'}</strong> },
            { key: 'game_name', label: '游戏', text: g => g.game_name },
            {
              key: 'rank', label: '段位',
              render: g => g.rank ? <span style={{ color: '#b97e10', fontWeight: 700 }}>{g.rank}</span> : <span style={mut}>未填段位</span>,
            },
            { key: 'game_uid', label: '游戏 ID', text: g => g.game_uid ?? '—' },
            {
              key: 'actions', label: '操作',
              render: g => (
                <span style={{ display: 'inline-flex', gap: 6 }}>
                  <button className="mini" onClick={() => review(g.profile_id, true)}>通过</button>
                  <button className="mini ghost" onClick={() => review(g.profile_id, false)}>驳回</button>
                </span>
              ),
            },
          ]}
          rows={pend}
          rowKey={g => g.profile_id}
          searchKeys={searchKeys}
          searchPlaceholder="搜索成员、游戏、段位"
          emptyText="暂无待审核段位"
          ariaLabel="待审核段位"
        />
      </section>

      <section className="admin-pro-panel" aria-label="已通过段位">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">已通过</h3><p className="admin-pro-panel-sub">撤销后退回待审核队列</p></div>
          <span className="admin-pro-panel-count">{ok.length} 条</span>
        </div>
        <AdminProTable<Gp>
          columns={[
            { key: 'member', label: '成员', render: g => <strong>{names[g.profile_id] || '…'}</strong> },
            { key: 'game_name', label: '游戏', text: g => g.game_name },
            {
              key: 'rank', label: '段位',
              render: g => g.rank ? <span style={{ color: '#b97e10', fontWeight: 700 }}>{g.rank}</span> : <span style={mut}>未填段位</span>,
            },
            { key: 'game_uid', label: '游戏 ID', text: g => g.game_uid ?? '—' },
            {
              key: 'actions', label: '操作',
              render: g => <button className="mini danger" onClick={() => revoke(g.profile_id)}>撤销</button>,
            },
          ]}
          rows={ok}
          rowKey={g => g.profile_id}
          searchKeys={searchKeys}
          searchPlaceholder="搜索成员、游戏、段位"
          emptyText="暂无已通过段位"
          ariaLabel="已通过段位"
        />
      </section>
    </div>
  );
}
