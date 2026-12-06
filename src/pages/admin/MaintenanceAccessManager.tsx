import { adminErrorMessage } from '../../lib/errorMessage';
import { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { card, h3, mut, alog } from './shared';
import { confirmDialog } from '../../lib/dialog';
import OptionSheet from '../../components/OptionSheet';

const MINUTE_OPTIONS = [
  { value: '5', label: '5 分钟' },
  { value: '15', label: '15 分钟' },
  { value: '30', label: '30 分钟' },
  { value: '60', label: '1 小时' },
  { value: '360', label: '6 小时' },
  { value: '1440', label: '24 小时' },
];
const USES_OPTIONS = [
  { value: '1', label: '1 次' },
  { value: '3', label: '3 次' },
  { value: '5', label: '5 次' },
  { value: '10', label: '10 次' },
  { value: '30', label: '30 次' },
  { value: '100', label: '100 次' },
];
const SHEET_BTN = { padding: '8px 10px', borderRadius: 10, border: '1px solid rgba(34,49,74,.25)', background: '#fff', color: '#22314a', fontSize: 13.5, justifyContent: 'space-between' } as const;

export default function MaintenanceAccessManager({ setMsg }: { setMsg: (s: string) => void }) {
  const [minutes, setMinutes] = useState('15');
  const [maxUses, setMaxUses] = useState('1');
  const [code, setCode] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [busy, setBusy] = useState(false);

  async function generate() {
    setBusy(true); setCode('');
    const { data, error } = await supabase.rpc('admin_create_maintenance_code', {
      p_valid_minutes: Number(minutes), p_max_uses: Number(maxUses),
    });
    setBusy(false);
    const payload = data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : {};
    if (error || typeof payload.code !== 'string' || !payload.code) {
      setMsg('验证码生成失败：' + adminErrorMessage(error, '请检查数据库迁移是否已执行'));
      return;
    }
    setCode(payload.code);
    setExpiresAt(typeof payload.expires_at === 'string' ? payload.expires_at : '');
    setMsg('临时通行码已生成。请及时复制并发送给需要进入的人。');
    await alog('maintenance_code_created', { valid_minutes: Number(minutes), max_uses: Number(maxUses) });
  }

  async function copyCode() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setMsg('验证码已复制。');
        return;
      }
      throw new Error('clipboard api unavailable');
    } catch {
      // 内置浏览器常没有 Clipboard API：用临时 textarea + execCommand 回退
      try {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        setMsg(ok ? '验证码已复制。' : '复制失败，请照着数字手动输入。');
      } catch {
        setMsg('复制失败，请照着数字手动输入。');
      }
    }
  }

  async function revoke() {
    if (!(await confirmDialog('立即撤销当前所有临时通行码？已通过该码进入的访问会话也会失效。', { danger: true, confirmText: '确认撤销' }))) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('admin_revoke_maintenance_codes');
    setBusy(false);
    if (error) { setMsg('撤销失败：' + adminErrorMessage(error)); return; }
    setCode(''); setExpiresAt('');
    const payload = data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : {};
    setMsg(payload.ok === true ? '已立即撤销，相关临时访问会话也已失效。' : '当前没有有效通行码。');
    await alog('maintenance_codes_revoked', {});
  }

  return <div style={card}>
    <h3 style={h3}>六位数临时通行码</h3>
    <p style={{ ...mut, margin: '0 0 12px' }}>独立于管理员登录。仅绕过维护页面，不授予管理员权限；撤销后已进入的临时会话也会失效。</p>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
      <label style={{ ...mut, display: 'flex', alignItems: 'center', gap: 6 }}>有效期
        <OptionSheet title="通行码有效期" value={minutes} options={MINUTE_OPTIONS} onChange={setMinutes}
          buttonText={MINUTE_OPTIONS.find(o => o.value === minutes)?.label ?? ''} buttonStyle={{ ...SHEET_BTN, minWidth: 112 }} />
      </label>
      <label style={{ ...mut, display: 'flex', alignItems: 'center', gap: 6 }}>可使用次数
        <OptionSheet title="可使用次数" value={maxUses} options={USES_OPTIONS} onChange={setMaxUses}
          buttonText={USES_OPTIONS.find(o => o.value === maxUses)?.label ?? ''} buttonStyle={{ ...SHEET_BTN, minWidth: 100 }} />
      </label>
    </div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <button className="pri" style={{ width: 'auto' }} disabled={busy} onClick={() => void generate()}>{busy ? '处理中…' : '生成六位数验证码'}</button>
      <button className="mini ghost" disabled={busy} onClick={() => void revoke()}>立即撤销</button>
    </div>
    {code && <div style={{ marginTop: 14, padding: 14, borderRadius: 12, background: '#202632', border: '1px solid #202632' }}>
      <div style={{ fontSize: 12.5, color: '#ffffffa6', marginBottom: 6 }}>新验证码（仅本次显示）</div>
      <div className="row" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 30, letterSpacing: 8, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{code}</strong>
        <button className="mini" onClick={() => void copyCode()}>复制</button>
      </div>
      {expiresAt && <p style={{ fontSize: 12.5, color: '#ffffffa6', margin: '8px 0 0' }}>有效期至：{new Date(expiresAt).toLocaleString()}</p>}
    </div>}
  </div>;
}
