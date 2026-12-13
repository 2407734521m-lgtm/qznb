import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { card, h3, mut, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';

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
  const podium = ok.slice(0, 3);
  return (
    <div>
      <div className="rv-card">
        <h3 style={h3}>游戏段位审核</h3>
        <p style={{ ...mut, margin: '0 0 4px' }}>待审核 {pend.length} · 已通过 {ok.length} · 段位数据仍来自本站，审核操作在每行末尾。</p>
      </div>

      {ok.length > 0 && (
        <div className="rv-podium" aria-label="已通过段位前三">
          {podium.map((g, i) => (
            <div key={g.profile_id} className={'rv-podium-card' + (i === 0 ? ' is-first' : '')}>
              <div className="rv-podium-rank">#{i + 1}</div>
              <div className="rv-podium-name">{names[g.profile_id] || '…'}</div>
              <div className="rv-podium-game">{g.game_name}{g.rank ? ` · ${g.rank}` : ''}</div>
            </div>
          ))}
        </div>
      )}

      <div style={card}>
        {pend.length === 0 && ok.length === 0 && <p style={mut}>暂无提交</p>}
        {pend.length > 0 && <>
          <p style={mut}>待审核（{pend.length}）</p>
          {pend.map(g => (
            <div key={g.profile_id} className="rv-rank-row">
              <span className="rv-rank-no">待</span>
              <div className="rv-rank-body">
                <div style={{ fontSize: 13.5 }}><b>{names[g.profile_id] || '…'}</b> · {g.game_name}
                  {g.rank ? <> · <span style={{ color: '#b97e10' }}>{g.rank}</span></> : <span style={mut}>（未填段位）</span>}
                  {g.game_uid && <span style={mut}> · ID: {g.game_uid}</span>}</div>
              </div>
              <div className="rv-rank-actions">
                <button className="mini" onClick={() => review(g.profile_id, true)}>通过</button>
                <button className="mini ghost" onClick={() => review(g.profile_id, false)}>驳回</button>
              </div>
            </div>
          ))}
        </>}
        {ok.length > 0 && <>
          <p style={{ ...mut, marginTop: 10 }}>已通过（{ok.length}）</p>
          {ok.map((g, i) => (
            <div key={g.profile_id} className="rv-rank-row">
              <span className="rv-rank-no">{i + 1}</span>
              <div className="rv-rank-body">
                <span style={{ fontSize: 13 }}>{names[g.profile_id] || '…'} · {g.game_name}{g.rank ? ` · ${g.rank}` : ''}</span>
              </div>
              <div className="rv-rank-actions">
                <button className="mini danger" onClick={() => revoke(g.profile_id)}>撤销</button>
              </div>
            </div>
          ))}
        </>}
      </div>
    </div>
  );
}
