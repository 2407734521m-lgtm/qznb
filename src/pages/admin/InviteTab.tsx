import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { card, h3, mut, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import OptionSheet from '../../components/OptionSheet';

const INVITE_EXP_OPTIONS = [
  { value: '0', label: '不过期' },
  { value: '1', label: '1 天（一次性）' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
];

type Ic = { id: number; code: string; nickname: string | null; active: boolean; created_at: string; expires_at: string | null };

// 邀请状态机（借 better-auth organization 邀请周期 + Wizarr 有效期分级思路，
// 只用现有字段派生，不新增后端字段）：创建 → 可使用 → 已过期 / 已停用（作废）。
// 注册时服务端校验邀请码有效性；使用次数与绑定角色当前表里没有字段，见页底说明。
type InviteStatus = 'usable' | 'expired' | 'disabled';
function inviteStatus(ic: Ic): InviteStatus {
  if (!ic.active) return 'disabled';
  if (ic.expires_at && new Date(ic.expires_at).getTime() < Date.now()) return 'expired';
  return 'usable';
}
const INVITE_STATUS_LABEL: Record<InviteStatus, string> = { usable: '可使用', expired: '已过期', disabled: '已停用' };
function remainingDays(ic: Ic): string {
  if (!ic.expires_at) return '不过期';
  const diff = Math.ceil((new Date(ic.expires_at).getTime() - Date.now()) / 864e5);
  if (diff < 0) return '已过期 ' + Math.abs(diff) + ' 天';
  if (diff === 0) return '今天过期';
  return '剩余 ' + diff + ' 天';
}
export default function InviteTab({ isSuper, setMsg }: { isSuper: boolean; setMsg: (s: string) => void }) {
  const [ics, setIcs] = useState<Ic[]>([]);
  const [newCode, setNewCode] = useState('');
  const [newNick, setNewNick] = useState('');
  const [newExp, setNewExp] = useState('0');
  const [batchBusy, setBatchBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | InviteStatus>('all');
  async function load() {
    const { data } = await supabase.from('invite_codes').select('id, code, nickname, active, created_at, expires_at').order('created_at');
    setIcs((data ?? []) as Ic[]);
  }
  useEffect(() => { load(); }, []);
  async function batchCodes(n: number) {
    if (!(await confirmDialog(`一次生成 ${n} 个随机邀请码？`, { confirmText: '确认生成' }))) return;
    setBatchBusy(true);
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let ok = 0;
    for (let i = 0; i < n; i++) {
      let code = '';
      for (let j = 0; j < 6; j++) code += chars[Math.floor(Math.random() * chars.length)];
      const { error } = await supabase.rpc('create_invite_code', { new_code: code, nick: '' });
      if (!error) ok++;
    }
    setBatchBusy(false); setMsg(`已生成 ${ok} 个邀请码`); load();
    await alog('invite_batch', { n: ok });
  }
  async function addIc() {
    const c = newCode.trim(); if (!c) return setMsg('请填写邀请码');
    const { error } = await supabase.rpc('create_invite_code', { new_code: c, nick: newNick.trim() });
    if (error) { setMsg('添加失败：' + adminErrorMessage(error)); return; }
    const days = parseInt(newExp, 10);
    if (days > 0) await supabase.from('invite_codes').update({ expires_at: new Date(Date.now() + days * 864e5).toISOString() }).eq('code', c);
    await alog('invite_add', { code: c });
    setMsg('邀请码已添加'); setNewCode(''); setNewNick(''); setNewExp('0'); load();
  }
  async function toggleIc(id: number, a: boolean) {
    const { error } = await supabase.rpc('set_invite_code_active', { cid: id, active: !a });
    if (!error) { await alog('invite_toggle', { id, active: !a }); load(); } else setMsg('操作失败：' + adminErrorMessage(error));
  }
  async function delIc(id: number) {
    if (!(await confirmDialog('删除这个邀请码？', { danger: true, confirmText: '确认删除' }))) return;
    const { error } = await supabase.rpc('delete_invite_code', { cid: id });
    if (!error) { await alog('invite_delete', { id }); load(); } else setMsg('删除失败：' + adminErrorMessage(error));
  }
  async function copyIc(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setMsg('邀请码已复制。');
    } catch {
      setMsg('复制失败，请长按邀请码手动复制。');
    }
  }
  const statusCounts = ics.reduce((acc, ic) => {
    acc[inviteStatus(ic)]++;
    return acc;
  }, { usable: 0, expired: 0, disabled: 0 } as Record<InviteStatus, number>);
  const shownIcs = statusFilter === 'all' ? ics : ics.filter(ic => inviteStatus(ic) === statusFilter);
  return (
    <div style={card}>
      <h3 style={h3}>邀请码管理</h3>
      <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span style={mut}>批量生成：</span>
        <button className="mini" disabled={batchBusy} onClick={() => batchCodes(10)}>10 个</button>
        <button className="mini" disabled={batchBusy} onClick={() => batchCodes(20)}>20 个</button>
        <button className="mini" disabled={batchBusy} onClick={() => batchCodes(50)}>50 个</button>
      </div>
      {isSuper ? (<>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {([['all', '全部 ' + ics.length], ['usable', '可使用 ' + statusCounts.usable], ['expired', '已过期 ' + statusCounts.expired], ['disabled', '已停用 ' + statusCounts.disabled]] as const).map(([value, label]) => (
            <button key={value} className={'mini' + (statusFilter === value ? '' : ' ghost')} aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>{label}</button>
          ))}
        </div>
        <p style={mut}>邀请周期：创建 → 可使用 → 已过期 / 已停用（作废）。停用即作废，重新启用可恢复；过期后需重新生成，注册时由服务端校验有效性。</p>
        {shownIcs.map(ic => {
          const status = inviteStatus(ic);
          return (
          <div key={ic.id} style={{ padding: '8px 0', borderBottom: '1px solid #ffffff0c', opacity: status === 'usable' ? 1 : 0.55 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>{ic.code}</div>
              <span style={{ flexShrink: 0, fontSize: 11, padding: '3px 8px', borderRadius: 999, fontWeight: 700,
                color: status === 'usable' ? '#067647' : status === 'expired' ? '#a16207' : '#64748b',
                background: status === 'usable' ? '#4ade8015' : status === 'expired' ? '#f59e0b18' : '#f8fafc',
                border: '1px solid #ffffff18' }}>{INVITE_STATUS_LABEL[status]}</span>
            </div>
            <div style={mut}>
              欢迎动画：「{ic.nickname || 'xxx'} — Welcome to Class 13!」
              {' · '}{remainingDays(ic)}
              {ic.expires_at && <> · 过期：{ic.expires_at.slice(0, 16).replace('T', ' ')}</>}
              {' · '}创建：{ic.created_at.slice(0, 10)}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button className="mini ghost" onClick={() => void copyIc(ic.code)}>复制邀请码</button>
              <button className="mini ghost" onClick={() => toggleIc(ic.id, ic.active)}>{ic.active ? '停用' : '启用'}</button>
              <button className="mini danger" onClick={() => delIc(ic.id)}>删除</button>
            </div>
          </div>
          );
        })}
        {shownIcs.length === 0 && <p style={mut}>{ics.length === 0 ? '还没有邀请码，添加一个吧' : '这个状态下没有邀请码。'}</p>}
        <label style={{ marginTop: 10 }}>新邀请码</label>
        <input value={newCode} onChange={e => setNewCode(e.target.value)} placeholder="如：zhangsan" maxLength={40} />
        <label style={{ marginTop: 8 }}>欢迎昵称（这个码专属）</label>
        <input value={newNick} onChange={e => setNewNick(e.target.value)} placeholder="如：张三" maxLength={30} style={{ maxWidth: 220 }} />
        <label style={{ marginTop: 8 }}>有效期</label>
        <div>
          <OptionSheet title="邀请码有效期" value={newExp} options={INVITE_EXP_OPTIONS} onChange={setNewExp}
            buttonText={INVITE_EXP_OPTIONS.find(o => o.value === newExp)?.label ?? '不过期'}
            buttonStyle={{ minWidth: 160, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
        </div>
        <div style={{ marginTop: 8 }}>
          <button className="pri" style={{ width: 'auto', padding: '10px 24px' }} onClick={addIc}>添加邀请码</button>
        </div>
        <p style={{ ...mut, marginTop: 12 }}>未接通项（需后端迁移，本页不伪装）：当前 invite_codes 表没有使用次数、剩余次数与绑定角色字段，邀请码以明文存 code 列；单次 / 限次使用、哈希存储与按角色发码需权限审计线出迁移后才能启用。生成与核销现走服务端函数 create_invite_code / 注册校验。</p>
      </>) : <p style={mut}>邀请码仅超级管理员可管理</p>}
    </div>
  );
}
