import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { mut, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import { isMissingFunctionError, tableHasColumn } from '../../lib/dbColumns';
import OptionSheet from '../../components/OptionSheet';
import AdminProTable from '../../components/admin-pro/AdminProTable';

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
const INVITE_STATUS_PILL: Record<InviteStatus, string> = {
  usable: 'is-healthy', expired: 'is-warning', disabled: 'is-waiting', used_up: 'is-error',
};
function remainingDays(ic: Ic): string {
  if (!ic.expires_at) return '不过期';
  const diff = Math.ceil((new Date(ic.expires_at).getTime() - Date.now()) / 864e5);
  if (diff < 0) return '已过期 ' + Math.abs(diff) + ' 天';
  if (diff === 0) return '今天过期';
  return '剩余 ' + diff + ' 天';
}
type InviteRow = Ic & { status: InviteStatus };
export default function InviteTab({ isSuper, setMsg }: { isSuper: boolean; setMsg: (s: string) => void }) {
  const [ics, setIcs] = useState<Ic[]>([]);
  const [newCode, setNewCode] = useState('');
  const [newNick, setNewNick] = useState('');
  const [newExp, setNewExp] = useState('0');
  const [newUses, setNewUses] = useState('0');
  const [newRole, setNewRole] = useState('member');
  const [batchBusy, setBatchBusy] = useState(false);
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
  // Pro 重做：邀请码列表用共享 AdminProTable（react-admin List 版式：
  // 搜索 + 状态筛选药丸 + 分页 + 行内操作），状态机与操作不变。
  const rows: InviteRow[] = ics.map(ic => ({ ...ic, status: inviteStatus(ic) }));
  return (
    <div>
      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">邀请码管理</h3><p className="admin-pro-panel-sub">邀请周期：创建 → 可使用 → 已过期 / 已停用（作废）{inviteV2 ? ' / 已用完（次数耗尽）' : ''}。停用即作废，重新启用可恢复；过期后需重新生成，注册时由服务端校验有效性。</p></div>
          <span className="admin-pro-panel-count">共 {ics.length} 个</span>
        </div>
        {justCreated.length > 0 && (
          <div className="admin-pro-callout">
            <div className="admin-pro-callout-title">刚创建的邀请码（只显示一次，请复制保存，关掉后无法找回）</div>
            {justCreated.map(code => (
              <div key={code} className="admin-pro-callout-row">
                <span className="admin-pro-callout-code">{code}</span>
                <button className="mini ghost" onClick={() => void copyIc(code)}>复制</button>
              </div>
            ))}
            <div style={{ marginTop: 8 }}>
              <button className="mini ghost" onClick={() => setJustCreated([])}>我已保存，关掉</button>
            </div>
          </div>
        )}
        <div className="admin-pro-actions-row">
          <span style={mut}>批量生成：</span>
          <button className="mini" disabled={batchBusy} onClick={() => batchCodes(10)}>10 个</button>
          <button className="mini" disabled={batchBusy} onClick={() => batchCodes(20)}>20 个</button>
          <button className="mini" disabled={batchBusy} onClick={() => batchCodes(50)}>50 个</button>
        </div>
        {isSuper ? (
          <AdminProTable<InviteRow>
            columns={[
              {
                key: 'code', label: '邀请码',
                render: ic => <strong>{inviteV2 ? `邀请码 #${ic.id}` : ic.code}</strong>,
              },
              {
                key: 'status', label: '状态',
                render: ic => <span className={['admin-pro-status-pill', INVITE_STATUS_PILL[ic.status]].join(' ')}>{INVITE_STATUS_LABEL[ic.status]}</span>,
              },
              {
                key: 'nickname', label: '欢迎昵称',
                render: ic => <span style={mut}>「{ic.nickname || 'xxx'} — Welcome to Class 13!」</span>,
              },
              {
                key: 'expires', label: '有效期',
                render: ic => <span>{remainingDays(ic)}{ic.expires_at ? ` · ${ic.expires_at.slice(0, 16).replace('T', ' ')}` : ''}</span>,
              },
              {
                key: 'usage', label: '使用',
                render: ic => inviteV2
                  ? <span>{INVITE_ROLE_LABEL[ic.role ?? 'member'] ?? '成员'} · 已用 {ic.use_count ?? 0} 次{ic.max_uses != null ? ` / 限 ${ic.max_uses} 次` : ' / 不限次'}</span>
                  : <span style={mut}>—</span>,
              },
              { key: 'created_at', label: '创建', text: ic => ic.created_at.slice(0, 10) },
              {
                key: 'actions', label: '操作',
                render: ic => (
                  <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                    {!inviteV2 && ic.code && <button className="mini ghost" onClick={() => void copyIc(ic.code!)}>复制邀请码</button>}
                    <button className="mini ghost" onClick={() => toggleIc(ic.id, ic.active)}>{ic.active ? '停用' : '启用'}</button>
                    <button className="mini danger" onClick={() => delIc(ic.id)}>删除</button>
                  </span>
                ),
              },
            ]}
            rows={rows}
            rowKey={ic => ic.id}
            searchKeys={ic => `${ic.code ?? ''} ${ic.nickname ?? ''} #${ic.id}`}
            searchPlaceholder="搜索邀请码、昵称"
            filters={[{
              key: 'status', label: '状态',
              options: [
                { value: 'usable', label: `可使用 ${statusCounts.usable}` },
                { value: 'expired', label: `已过期 ${statusCounts.expired}` },
                { value: 'disabled', label: `已停用 ${statusCounts.disabled}` },
                { value: 'used_up', label: `已用完 ${statusCounts.used_up}` },
              ],
            }]}
            emptyText={ics.length === 0 ? '还没有邀请码，添加一个吧' : '这个状态下没有邀请码。'}
            ariaLabel="邀请码列表"
          />
        ) : <p style={mut}>邀请码仅超级管理员可管理</p>}
        {inviteV2 ? (
          <p className="admin-pro-panel-note" style={{ marginTop: 12 }}>已接通：邀请码只存 sha256 哈希，后台列表不再展示明文；新建的码只在创建成功后展示一次，请当场复制保存。使用次数、绑定角色与核销校验走服务端函数 create_invite_code / join_with_code（核销扣次、已入班者重复核销不扣次、管理员码只给成员升管理员）。全局码同样只存哈希。</p>
        ) : (
          <p className="admin-pro-panel-note" style={{ marginTop: 12 }}>未接通项（需后端迁移，本页不伪装）：当前 invite_codes 表没有使用次数、剩余次数与绑定角色字段，邀请码以明文存 code 列；单次 / 限次使用、哈希存储与按角色发码需权限审计线出迁移后才能启用。生成与核销现走服务端函数 create_invite_code / 注册校验。</p>
        )}
      </section>

      {isSuper && (
        <section className="admin-pro-panel" aria-label="新建邀请码">
          <div className="admin-pro-panel-head">
            <div><h3 className="admin-pro-panel-title">新建邀请码</h3><p className="admin-pro-panel-sub">新码创建成功后只展示一次，请当场复制保存</p></div>
          </div>
          <div className="admin-pro-field">
            <label htmlFor="invite-new-code">新邀请码</label>
            <input id="invite-new-code" value={newCode} onChange={e => setNewCode(e.target.value)} placeholder="如：zhangsan" maxLength={40} />
          </div>
          <div className="admin-pro-field">
            <label htmlFor="invite-new-nick">欢迎昵称（这个码专属）</label>
            <input id="invite-new-nick" value={newNick} onChange={e => setNewNick(e.target.value)} placeholder="如：张三" maxLength={30} />
          </div>
          <div className="admin-pro-field">
            <label>有效期</label>
            <OptionSheet title="邀请码有效期" value={newExp} options={INVITE_EXP_OPTIONS} onChange={setNewExp}
              buttonText={INVITE_EXP_OPTIONS.find(o => o.value === newExp)?.label ?? '不过期'}
              buttonStyle={{ minWidth: 160, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
          </div>
          {inviteV2 && (<>
            <div className="admin-pro-field">
              <label>使用次数</label>
              <OptionSheet title="邀请码使用次数" value={newUses} options={INVITE_USES_OPTIONS} onChange={setNewUses}
                buttonText={INVITE_USES_OPTIONS.find(o => o.value === newUses)?.label ?? '不限次'}
                buttonStyle={{ minWidth: 160, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
            </div>
            <div className="admin-pro-field">
              <label>绑定角色（用这个码入班后得到的角色）</label>
              <OptionSheet title="邀请码绑定角色" value={newRole} options={INVITE_ROLE_OPTIONS} onChange={setNewRole}
                buttonText={INVITE_ROLE_OPTIONS.find(o => o.value === newRole)?.label ?? '成员'}
                buttonStyle={{ minWidth: 160, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
            </div>
          </>)}
          <div style={{ marginTop: 12 }}>
            <button className="pri" style={{ width: 'auto', padding: '10px 24px' }} onClick={addIc}>添加邀请码</button>
          </div>
        </section>
      )}
    </div>
  );
}
