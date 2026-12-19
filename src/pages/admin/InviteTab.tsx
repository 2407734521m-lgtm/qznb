import { adminErrorMessage } from '../../lib/errorMessage';
import { useEffect, useMemo, useState } from 'react';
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
// wo55-129 邀请码使用状态三档（用已有 use_count / expires_at 字段，前端派生，
// 与上面的 inviteStatus 状态机不同：这里只看用没用过、过没过期，不看停用与
// 次数上限。已过期优先于已用/未用，三档互斥：已过期的码即使被用过也只进「已过期」）。
type InviteUsageKey = 'unused' | 'used' | 'expired';
function inviteUsage(ic: Ic): InviteUsageKey {
  if (ic.expires_at && new Date(ic.expires_at).getTime() < Date.now()) return 'expired';
  return (ic.use_count ?? 0) > 0 ? 'used' : 'unused';
}
function remainingDays(ic: Ic): string {
  if (!ic.expires_at) return '不过期';
  const diff = Math.ceil((new Date(ic.expires_at).getTime() - Date.now()) / 864e5);
  if (diff < 0) return '已过期 ' + Math.abs(diff) + ' 天';
  if (diff === 0) return '今天过期';
  return '剩余 ' + diff + ' 天';
}
type InviteRow = Ic & { status: InviteStatus; usage: InviteUsageKey };
export default function InviteTab({ isSuper, setMsg }: { isSuper: boolean; setMsg: (s: string) => void }) {
  const [ics, setIcs] = useState<Ic[]>([]);
  const [newCode, setNewCode] = useState('');
  const [newNick, setNewNick] = useState('');
  const [newExp, setNewExp] = useState('0');
  const [newUses, setNewUses] = useState('0');
  const [newRole, setNewRole] = useState('member');
  const [batchBusy, setBatchBusy] = useState(false);
  // wo55-095 批量生成（带参数版）：数量 1~20、统一角色、有效天数（空=不过期）、每码使用次数上限（默认 1）。
  const [woBatchCount, setWoBatchCount] = useState('5');
  const [woBatchRole, setWoBatchRole] = useState('member');
  const [woBatchExpDays, setWoBatchExpDays] = useState('');
  const [woBatchUses, setWoBatchUses] = useState('1');
  const [woBatchBusy, setWoBatchBusy] = useState(false);
  const [woBatchResults, setWoBatchResults] = useState<Array<{ code: string; nick: string; ok: boolean; reason?: string }>>([]);
  // wo55-096 清理过期未用邀请码。
  const [cleanupBusy, setCleanupBusy] = useState(false);
  // wo55-130 邀请码创建时间排序：asc 最早在前（默认，与 load() 的 order 一致）/ desc 最新在前。
  const [createdSort, setCreatedSort] = useState<'asc' | 'desc'>('asc');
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
  // wo55-095 批量生成（带参数版）：8 位大小写字母+数字，批内去重；单码失败记原因并继续生成其余码。
  const WO_BATCH_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  function randomWoBatchCode(seen: Set<string>): string {
    let code = '';
    do {
      code = '';
      for (let i = 0; i < 8; i++) code += WO_BATCH_CODE_CHARS[Math.floor(Math.random() * WO_BATCH_CODE_CHARS.length)];
    } while (seen.has(code));
    seen.add(code);
    return code;
  }
  // 与 createOne 同一套 RPC 调用（新签名优先、缺函数退回旧签名），但失败时返回原因而不弹全局提示，供批量逐个收集。
  async function createOneQuiet(code: string, nick: string, uses: number, role: string, expDays: number): Promise<{ code: string; legacy: boolean } | { error: string }> {
    const maxUses = uses > 0 ? uses : null;
    let legacy = false;
    let result = await supabase.rpc('create_invite_code', {
      new_code: code, nick, p_max_uses: maxUses, p_role: role, p_expires_at: expiryIso(expDays),
    });
    if (result.error && isMissingFunctionError(result.error)) {
      legacy = true;
      result = await supabase.rpc('create_invite_code', { new_code: code, nick });
      if (!result.error && expDays > 0) {
        await (supabase as any).from('invite_codes').update({ expires_at: expiryIso(expDays) }).eq('code', code);
      }
    }
    if (result.error) return { error: adminErrorMessage(result.error) };
    return { code: typeof result.data === 'string' && result.data ? result.data : code, legacy };
  }
  async function runWoBatch() {
    const n = parseInt(woBatchCount, 10);
    if (!Number.isInteger(n) || n < 1 || n > 20) { setMsg('批量数量请填写 1–20 的整数。'); return; }
    const uses = Math.max(1, parseInt(woBatchUses, 10) || 1);
    const expDays = woBatchExpDays.trim() === '' ? 0 : Math.max(0, parseInt(woBatchExpDays, 10) || 0);
    setWoBatchBusy(true);
    const seen = new Set<string>();
    const results: Array<{ code: string; nick: string; ok: boolean; reason?: string }> = [];
    let okCount = 0;
    let legacy = false;
    for (let i = 1; i <= n; i++) {
      const code = randomWoBatchCode(seen);
      const nick = `批量-${i}`;
      const made = await createOneQuiet(code, nick, uses, woBatchRole, expDays);
      if ('error' in made) results.push({ code, nick, ok: false, reason: made.error });
      else { okCount++; if (made.legacy) legacy = true; results.push({ code: made.code, nick, ok: true }); }
    }
    setWoBatchBusy(false);
    setWoBatchResults(results);
    setMsg(`批量生成完成：成功 ${okCount} 个，失败 ${n - okCount} 个${legacy ? '（次数/角色待数据库迁移执行后才生效）' : ''}。`);
    load();
    await alog('invite_batch_params', { n, ok: okCount, role: woBatchRole, expDays, uses });
  }
  // wo55-096 清理过期未用邀请码：只删已过期且 use_count=0 的码，执行前站内确认写明数量。
  async function cleanupExpiredUnused() {
    const targets = ics.filter(ic => ic.expires_at && new Date(ic.expires_at).getTime() < Date.now() && (ic.use_count ?? 0) === 0);
    if (targets.length === 0) { setMsg('没有已过期且未使用的邀请码需要清理。'); return; }
    if (!(await confirmDialog(`将删除 ${targets.length} 个已过期且未使用的邀请码，已使用过的和未过期的不受影响。删除后无法恢复。`, { danger: true, confirmText: '确认清理' }))) return;
    setCleanupBusy(true);
    let deleted = 0;
    for (const ic of targets) {
      const { error } = await supabase.rpc('delete_invite_code', { cid: ic.id });
      if (!error) deleted++;
    }
    setCleanupBusy(false);
    await alog('invite_cleanup_expired', { requested: targets.length, deleted });
    setMsg(deleted === targets.length ? `已清理 ${deleted} 个过期未用邀请码。` : `已清理 ${deleted} 个过期未用邀请码，${targets.length - deleted} 个删除失败。`);
    load();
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
  // wo55-096 过期未用邀请码数量（已过期且 use_count=0），供清理按钮展示与确认。
  const expiredUnusedCount = ics.filter(ic => ic.expires_at && new Date(ic.expires_at).getTime() < Date.now() && (ic.use_count ?? 0) === 0).length;
  const statusCounts = ics.reduce((acc, ic) => {
    acc[inviteStatus(ic)]++;
    return acc;
  }, { usable: 0, expired: 0, disabled: 0, used_up: 0 } as Record<InviteStatus, number>);
  // wo55-129 使用状态三档计数（与 inviteUsage 同一口径）。
  const usageCounts = ics.reduce((acc, ic) => {
    acc[inviteUsage(ic)]++;
    return acc;
  }, { unused: 0, used: 0, expired: 0 } as Record<InviteUsageKey, number>);
  // Pro 重做：邀请码列表用共享 AdminProTable（react-admin List 版式：
  // 搜索 + 状态筛选药丸 + 分页 + 行内操作），状态机与操作不变。
  // wo55-129 使用状态字段供 AdminProTable 的 filters 按行属性筛选；
  // wo55-130 行按创建时间排序（默认升序）。
  const rows: InviteRow[] = useMemo(
    () => ics
      .map(ic => ({ ...ic, status: inviteStatus(ic), usage: inviteUsage(ic) }))
      .sort((a, b) => createdSort === 'asc'
        ? a.created_at.localeCompare(b.created_at)
        : b.created_at.localeCompare(a.created_at)),
    [ics, createdSort],
  );
  return (
    <div>
      <section className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <div><h3 className="admin-pro-panel-title">邀请码管理</h3><p className="admin-pro-panel-sub">邀请周期：创建 → 可使用 → 已过期 / 已停用（作废）{inviteV2 ? ' / 已用完（次数耗尽）' : ''}。停用即作废，重新启用可恢复；过期后需重新生成，注册时由服务端校验有效性。</p></div>
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="admin-pro-panel-count">共 {ics.length} 个</span>
            {/* wo55-130 创建时间排序切换：升序最早在前 / 降序最新在前。 */}
            <button type="button" className="mini ghost" onClick={() => setCreatedSort(v => v === 'asc' ? 'desc' : 'asc')}>
              创建时间 {createdSort === 'asc' ? '↑ 最早在前' : '↓ 最新在前'}
            </button>
          </span>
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
                // wo55-096 过期提醒：7 天内到期标「即将过期」黄标、已过期标「已过期」红标、不过期显示「永不过期」。
                render: ic => {
                  if (!ic.expires_at) return <span>永不过期</span>;
                  const msLeft = new Date(ic.expires_at).getTime() - Date.now();
                  const expired = msLeft < 0;
                  const soon = !expired && msLeft <= 7 * 864e5;
                  return (
                    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <span>{remainingDays(ic)}{` · ${ic.expires_at.slice(0, 16).replace('T', ' ')}`}</span>
                      {expired && <span className="admin-pro-status-pill is-error">已过期</span>}
                      {soon && <span className="admin-pro-status-pill is-warning">即将过期</span>}
                    </span>
                  );
                },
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
            },
            // wo55-129 按使用状态筛选：未用 / 已用 / 已过期（前端过滤，与状态筛选可叠加）。
            {
              key: 'usage', label: '使用状态',
              options: [
                { value: 'unused', label: `未用 ${usageCounts.unused}` },
                { value: 'used', label: `已用 ${usageCounts.used}` },
                { value: 'expired', label: `已过期 ${usageCounts.expired}` },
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

      {/* wo55-095 批量生成邀请码（带参数版）+ wo55-096 清理过期未用邀请码：仅超管。 */}
      {isSuper && (
        <section className="admin-pro-panel" aria-label="批量生成邀请码">
          <div className="admin-pro-panel-head">
            <div><h3 className="admin-pro-panel-title">批量生成邀请码</h3><p className="admin-pro-panel-sub">一次生成 1–20 个 8 位随机邀请码（大小写字母+数字），昵称按「批量-序号」自动编号；生成后当场复制保存，关掉后无法找回。</p></div>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            <div className="admin-pro-field">
              <label htmlFor="invite-batch-count">数量（1–20）</label>
              <input id="invite-batch-count" value={woBatchCount} onChange={e => setWoBatchCount(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" maxLength={2} style={{ minHeight: 44 }} />
            </div>
            <div className="admin-pro-field">
              <label>统一角色（用这个码入班后得到的角色）</label>
              <OptionSheet title="批量邀请码绑定角色" value={woBatchRole} options={INVITE_ROLE_OPTIONS} onChange={setWoBatchRole}
                buttonText={INVITE_ROLE_OPTIONS.find(o => o.value === woBatchRole)?.label ?? '成员'}
                buttonStyle={{ minWidth: 160, padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' }} />
            </div>
            <div className="admin-pro-field">
              <label htmlFor="invite-batch-exp">有效天数（留空=不过期）</label>
              <input id="invite-batch-exp" value={woBatchExpDays} onChange={e => setWoBatchExpDays(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" maxLength={4} placeholder="留空=不过期" style={{ minHeight: 44 }} />
            </div>
            <div className="admin-pro-field">
              <label htmlFor="invite-batch-uses">每码使用次数上限</label>
              <input id="invite-batch-uses" value={woBatchUses} onChange={e => setWoBatchUses(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" maxLength={3} style={{ minHeight: 44 }} />
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <button className="pri" style={{ width: 'auto', padding: '10px 24px' }} disabled={woBatchBusy} onClick={() => void runWoBatch()}>{woBatchBusy ? '生成中…' : '批量生成'}</button>
          </div>
          {woBatchResults.length > 0 && (
            <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
              <div className="admin-pro-panel-sub" style={{ margin: 0 }}>本次生成 {woBatchResults.length} 个，成功 {woBatchResults.filter(r => r.ok).length} 个，失败 {woBatchResults.filter(r => !r.ok).length} 个。成功的码只显示一次，请当场复制保存。</div>
              {woBatchResults.map(result => (
                <div key={result.nick} className="admin-pro-callout-row" style={{ borderTop: '1px solid rgba(43,33,19,.08)', paddingTop: 9 }}>
                  <span style={{ fontSize: 13.5 }}>{result.nick}：</span>
                  {result.ok
                    ? <><span className="admin-pro-callout-code">{result.code}</span><button className="mini ghost" onClick={() => void copyIc(result.code)}>复制</button></>
                    : <span style={{ color: '#b42336', fontSize: 13 }}>生成失败：{result.reason ?? '未知原因'}</span>}
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 16, borderTop: '1px solid rgba(43,33,19,.08)', paddingTop: 12 }}>
            <div className="admin-pro-panel-sub" style={{ marginTop: 0 }}>只清理已过期且一次都没用过的邀请码，已使用过的和未过期的不受影响。</div>
            <button className="mini danger" style={{ minHeight: 44, padding: '10px 16px' }} disabled={cleanupBusy || expiredUnusedCount === 0} onClick={() => void cleanupExpiredUnused()}>
              {cleanupBusy ? '清理中…' : `清理过期未用邀请码${expiredUnusedCount > 0 ? `（${expiredUnusedCount} 个）` : ''}`}
            </button>
          </div>
        </section>
      )}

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
