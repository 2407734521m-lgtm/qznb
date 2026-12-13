import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { card, h3, mut, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import { isMissingFunctionError, tableHasColumn } from '../../lib/dbColumns';
import OptionSheet from '../../components/OptionSheet';

const INVITE_EXP_OPTIONS = [
  { value: '0', label: '不过期' },
  { value: '1', label: '1 天（一次性）' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
];
const INVITE_USES_OPTIONS = [
  { value: '0', label: '不限次' },
  { value: '1', label: '1 次' },
  { value: '5', label: '5 次' },
  { value: '10', label: '10 次' },
];
const INVITE_ROLE_OPTIONS = [
  { value: 'member', label: '成员' },
  { value: 'admin', label: '管理员' },
];
const INVITE_ROLE_LABEL: Record<string, string> = { member: '成员', admin: '管理员' };

// 迁移后 invite_codes 不再有明文 code 列；select('*') 让迁移前后都能读，
// 新字段缺失时按旧语义回落（use_count 0、max_uses 不限、role 成员）。
type Ic = {
  id: number; code?: string; code_hash?: string | null; nickname: string | null;
  active: boolean; created_at: string; expires_at: string | null;
  max_uses?: number | null; use_count?: number | null; role?: string | null;
};

// 邀请状态机（借 better-auth organization 邀请周期 + Wizarr 有效期分级思路，
// 只用现有字段派生，不新增后端字段）：创建 → 可使用 → 已过期 / 已停用（作废）
// / 已用完（次数耗尽）。注册时服务端校验邀请码有效性。
type InviteStatus = 'usable' | 'expired' | 'disabled' | 'used_up';
function inviteStatus(ic: Ic): InviteStatus {
  if (!ic.active) return 'disabled';
  if (ic.expires_at && new Date(ic.expires_at).getTime() < Date.now()) return 'expired';
  if (ic.max_uses != null && (ic.use_count ?? 0) >= ic.max_uses) return 'used_up';
  return 'usable';
}
const INVITE_STATUS_LABEL: Record<InviteStatus, string> = { usable: '可使用', expired: '已过期', disabled: '已停用', used_up: '已用完' };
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
  const [newUses, setNewUses] = useState('0');
  const [newRole, setNewRole] = useState('member');
  const [batchBusy, setBatchBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | InviteStatus>('all');
  // 哈希存储随迁移上线：迁移前按旧模式（列表展示明文码、无次数/角色），
  // 迁移后按新模式（列表不展示明文码，新码只在创建成功后展示一次）。
  const [inviteV2, setInviteV2] = useState<boolean | null>(null);
  // 刚创建的邀请码（只显示一次，请当场复制保存；后台不再存明文，关掉即无法找回）。
  const [justCreated, setJustCreated] = useState<string[]>([]);
  async function load() {
    // select('*')：新列随迁移上线，迁移前行里没有这些字段也能正常读。
    const { data } = await supabase.from('invite_codes').select('*').order('created_at');
    setIcs((data ?? []) as Ic[]);
  }
  useEffect(() => { load(); void tableHasColumn('invite_codes', 'code_hash').then(setInviteV2); }, []);
  function expiryIso(days: number): string | null {
    return days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null;
  }
  // 建一个码：新签名写哈希 + 次数 + 角色 + 过期时间；迁移未执行时新签名
  // 不存在（PGRST202），退回旧签名建码（不带次数/角色），调用方如实提示。
  async function createOne(code: string, nick: string, uses: number, role: string, expDays: number): Promise<{ code: string; legacy: boolean } | null> {
    const maxUses = uses > 0 ? uses : null;
    let legacy = false;
    let result = await supabase.rpc('create_invite_code', {
      new_code: code, nick, p_max_uses: maxUses, p_role: role, p_expires_at: expiryIso(expDays),
    });
    if (result.error && isMissingFunctionError(result.error)) {
      legacy = true;
      result = await supabase.rpc('create_invite_code', { new_code: code, nick });
      if (!result.error && expDays > 0) {
        // 旧表仍有明文 code 列，按码补过期时间（新表无此列，走 RPC 参数）。
        await (supabase as any).from('invite_codes').update({ expires_at: expiryIso(expDays) }).eq('code', code);
      }
    }
    if (result.error) { setMsg('添加失败：' + adminErrorMessage(result.error)); return null; }
    // 新签名返回明文码供展示一次；旧签名返回 void，用本地生成的码。
    return { code: typeof result.data === 'string' && result.data ? result.data : code, legacy };
  }
  async function batchCodes(n: number) {
    if (!(await confirmDialog(`一次生成 ${n} 个随机邀请码？`, { confirmText: '确认生成' }))) return;
    setBatchBusy(true);
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let ok = 0;
    let legacy = false;
    const created: string[] = [];
    for (let i = 0; i < n; i++) {
      let code = '';
      for (let j = 0; j < 6; j++) code += chars[Math.floor(Math.random() * chars.length)];
      // 批量码默认不限次、成员角色、不过期。
      const made = legacy
        ? await (async () => {
            const r = await supabase.rpc('create_invite_code', { new_code: code, nick: '' });
            return r.error ? null : { code, legacy: true };
          })()
        : await createOne(code, '', 0, 'member', 0);
      if (made) { ok++; created.push(made.code); if (made.legacy) legacy = true; }
    }
    setBatchBusy(false);
    if (created.length) setJustCreated(created);
    setMsg(`已生成 ${ok} 个邀请码${legacy ? '（次数/角色待数据库迁移执行后才生效）' : ''}`);
    load();
    await alog('invite_batch', { n: ok });
  }
  async function addIc() {
    const c = newCode.trim(); if (!c) return setMsg('请填写邀请码');
    const made = await createOne(c, newNick.trim(), parseInt(newUses, 10), newRole, parseInt(newExp, 10));
    if (!made) return;
    await alog('invite_add', { max_uses: parseInt(newUses, 10) || null, role: newRole });
    setJustCreated([made.code]);
    setMsg(made.legacy ? '邀请码已添加（次数/角色待数据库迁移执行后才生效）' : '邀请码已添加，请复制保存下方只显示一次的邀请码');
    setNewCode(''); setNewNick(''); setNewExp('0'); setNewUses('0'); setNewRole('member'); load();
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
  }, { usable: 0, expired: 0, disabled: 0, used_up: 0 } as Record<InviteStatus, number>);
  const shownIcs = statusFilter === 'all' ? ics : ics.filter(ic => inviteStatus(ic) === statusFilter);
  return (
    <div style={card}>
      <h3 style={h3}>邀请码管理</h3>
      {justCreated.length > 0 && (
        <div style={{ padding: 10, marginBottom: 10, borderRadius: 10, background: '#fff7e8', border: '1px solid #f0d9a8' }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>刚创建的邀请码（只显示一次，请复制保存，关掉后无法找回）</div>
          {justCreated.map(code => (
            <div key={code} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 6 }}>
              <span style={{ fontSize: 14.5, fontWeight: 700 }}>{code}</span>
              <button className="mini ghost" onClick={() => void copyIc(code)}>复制</button>
            </div>
          ))}
          <div style={{ marginTop: 8 }}>
            <button className="mini ghost" onClick={() => setJustCreated([])}>我已保存，关掉</button>
          </div>
        </div>
      )}
      <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
        <span style={mut}>批量生成：</span>
        <button className="mini" disabled={batchBusy} onClick={() => batchCodes(10)}>10 个</button>
        <button className="mini" disabled={batchBusy} onClick={() => batchCodes(20)}>20 个</button>
        <button className="mini" disabled={batchBusy} onClick={() => batchCodes(50)}>50 个</button>
      </div>
      {isSuper ? (<>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {([['all', '全部 ' + ics.length], ['usable', '可使用 ' + statusCounts.usable], ['expired', '已过期 ' + statusCounts.expired], ['disabled', '已停用 ' + statusCounts.disabled], ['used_up', '已用完 ' + statusCounts.used_up]] as const).map(([value, label]) => (
            <button key={value} className={'mini' + (statusFilter === value ? '' : ' ghost')} aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}>{label}</button>
          ))}
        </div>
        <p style={mut}>邀请周期：创建 → 可使用 → 已过期 / 已停用（作废）{inviteV2 ? ' / 已用完（次数耗尽）' : ''}。停用即作废，重新启用可恢复；过期后需重新生成，注册时由服务端校验有效性。</p>
        {shownIcs.map(ic => {
          const status = inviteStatus(ic);
          return (
          <div key={ic.id} style={{ padding: '8px 0', borderBottom: '1px solid #ffffff0c', opacity: status === 'usable' ? 1 : 0.55 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>{inviteV2 ? `邀请码 #${ic.id}` : ic.code}</div>
              <span style={{ flexShrink: 0, fontSize: 11, padding: '3px 8px', borderRadius: 999, fontWeight: 700,
                color: status === 'usable' ? '#067647' : status === 'expired' ? '#a16207' : status === 'used_up' ? '#b42318' : '#64748b',
                background: status === 'usable' ? '#4ade8015' : status === 'expired' ? '#f59e0b18' : status === 'used_up' ? '#fee4e2' : '#f8fafc',
                border: '1px solid #ffffff18' }}>{INVITE_STATUS_LABEL[status]}</span>
            </div>
            <div style={mut}>
              欢迎动画：「{ic.nickname || 'xxx'} — Welcome to Class 13!」
              {' · '}{remainingDays(ic)}
              {ic.expires_at && <> · 过期：{ic.expires_at.slice(0, 16).replace('T', ' ')}</>}
              {' · '}创建：{ic.created_at.slice(0, 10)}
              {inviteV2 && <> · 角色：{INVITE_ROLE_LABEL[ic.role ?? 'member'] ?? '成员'} · 已用 {ic.use_count ?? 0} 次{ic.max_uses != null ? ` / 限 ${ic.max_uses} 次` : ' / 不限次'}</>}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              {!inviteV2 && ic.code && <button className="mini ghost" onClick={() => void copyIc(ic.code!)}>复制邀请码</button>}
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
        {inviteV2 && (<>
          <label style={{ marginTop: 8 }}>使用次数</label>
          <div>
            <OptionSheet title="邀请码使用次数" value={newUses} options={INVITE_USES_OPTIONS} onChange={setNewUses}
              buttonText={INVITE_USES_OPTIONS.find(o => o.value === newUses)?.label ?? '不限次'}
              buttonStyle={{ minWidth: 160, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
          </div>
          <label style={{ marginTop: 8 }}>绑定角色（用这个码入班后得到的角色）</label>
          <div>
            <OptionSheet title="邀请码绑定角色" value={newRole} options={INVITE_ROLE_OPTIONS} onChange={setNewRole}
              buttonText={INVITE_ROLE_OPTIONS.find(o => o.value === newRole)?.label ?? '成员'}
              buttonStyle={{ minWidth: 160, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
          </div>
        </>)}
        <div style={{ marginTop: 8 }}>
          <button className="pri" style={{ width: 'auto', padding: '10px 24px' }} onClick={addIc}>添加邀请码</button>
        </div>
        {inviteV2 ? (
          <p style={{ ...mut, marginTop: 12 }}>已接通：邀请码只存 sha256 哈希，后台列表不再展示明文；新建的码只在创建成功后展示一次，请当场复制保存。使用次数、绑定角色与核销校验走服务端函数 create_invite_code / join_with_code（核销扣次、已入班者重复核销不扣次、管理员码只给成员升管理员）。全局码同样只存哈希。</p>
        ) : (
          <p style={{ ...mut, marginTop: 12 }}>未接通项（需后端迁移，本页不伪装）：当前 invite_codes 表没有使用次数、剩余次数与绑定角色字段，邀请码以明文存 code 列；单次 / 限次使用、哈希存储与按角色发码需权限审计线出迁移后才能启用。生成与核销现走服务端函数 create_invite_code / 注册校验。</p>
        )}
      </>) : <p style={mut}>邀请码仅超级管理员可管理</p>}
    </div>
  );
}
