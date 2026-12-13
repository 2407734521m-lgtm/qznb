import { useState } from 'react';
import { useAuth } from '../../auth';
import { supabase } from '../../lib/supabase';
import { card, h3, mut } from './shared';
import { confirmDialog } from '../../lib/dialog';
import { isQQEmail } from '../../lib/validate';
import { setTestingMark, getTestingMark, clearTestingMark } from '../../lib/testSwitch';

type TA = { id: string; label: string; email: string };
type CheckStatus = 'untested' | 'pass' | 'fail';
type CheckState = { status: CheckStatus; attempts: number; note: string };
// overtrue/dashboard 的“检查项分组 + 通过率汇总 + 失败详情”呈现方式（只借版式，
// 不引其 Next.js/Refine 壳）；用例仍走本站现有 check-* 脚本与手工回归清单，
// 勾选状态只存本机 localStorage，不进数据库。
const CHECK_GROUPS: { group: string; items: { id: string; label: string; script?: string }[] }[] = [
  {
    group: '后台页签',
    items: [
      { id: 'admin-tabs', label: '后台页签注册五处一致', script: 'node scripts/check-admin-tabs.mjs' },
      { id: 'admin-styles', label: '后台样式契约', script: 'npm run check:admin-styles' },
      { id: 'admin-security', label: '后台安全检查', script: 'npm run check:admin-security' },
    ],
  },
  {
    group: '类型与构建',
    items: [
      { id: 'typecheck', label: '类型检查', script: 'npm run typecheck' },
      { id: 'build', label: '生产构建', script: 'npm run build' },
      { id: 'unit', label: '单元测试', script: 'npm run test:unit' },
    ],
  },
  {
    group: '登录与账号',
    items: [
      { id: 'login-sql', label: '用户名登录 SQL', script: 'npm run test:login-sql' },
      { id: 'secondary-pin', label: '后台二级 PIN', script: 'npm run test:admin-secondary-pin-sql' },
      { id: 'admin-account', label: '后台账号 SQL', script: 'npm run test:admin-account-sql' },
      { id: 'recruit-security', label: '招聘安全 SQL', script: 'npm run test:recruit-security-sql' },
    ],
  },
  {
    group: '手工回归',
    items: [
      { id: 'manual-mobile', label: '390px 手机端：各页签无横向滚动' },
      { id: 'manual-dialog', label: '站内弹窗：无原生 alert / confirm / select' },
      { id: 'manual-recruit', label: '招聘看板：通过 / 驳回与录用邮件' },
    ],
  },
];
const CHECK_STORAGE_KEY = 'ca_admin_regression_checks';
function loadChecks(): Record<string, CheckState> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CHECK_STORAGE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, CheckState> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const v = value as Partial<CheckState>;
      out[key] = {
        status: v.status === 'pass' || v.status === 'fail' ? v.status : 'untested',
        attempts: typeof v.attempts === 'number' ? v.attempts : 0,
        note: typeof v.note === 'string' ? v.note : '',
      };
    }
    return out;
  } catch {
    return {};
  }
}
function loadTAs(): TA[] {
  try {
    const stored = sessionStorage.getItem('ca_test_accounts') || localStorage.getItem('ca_test_accounts');
    const parsed: unknown = stored ? JSON.parse(stored) : [];
    const safe: TA[] = Array.isArray(parsed) ? parsed
      .filter((item): item is { id: string; label?: string; email: string } =>
        !!item && typeof item.id === 'string' && typeof item.email === 'string')
      .map(item => ({
        id: item.id,
        label: typeof item.label === 'string' ? item.label : '',
        email: item.email.trim(),
      })) : [];
    // 立即覆盖旧数据，移除历史版本保存在浏览器里的明文密码。
    sessionStorage.setItem('ca_test_accounts', JSON.stringify(safe));
    localStorage.removeItem('ca_test_accounts');
    return safe;
  } catch {
    try {
      sessionStorage.removeItem('ca_test_accounts');
      localStorage.removeItem('ca_test_accounts');
    } catch {}
    return [];
  }
}
export default function TestTab({ setMsg }: { setMsg: (s: string) => void }) {
  const { session } = useAuth();
  const [tas, setTas] = useState<TA[]>(loadTAs);
  const [label, setLabel] = useState(''); const [email, setEmail] = useState('');
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [switchPassword, setSwitchPassword] = useState('');
  const [checks, setChecks] = useState<Record<string, CheckState>>(loadChecks);
  const [expandedFail, setExpandedFail] = useState<string | null>(null);

  function saveChecks(next: Record<string, CheckState>) {
    setChecks(next);
    try {
      localStorage.setItem(CHECK_STORAGE_KEY, JSON.stringify(next));
    } catch { /* 本机存不下也不影响检查本身。 */ }
  }
  function markCheck(id: string, status: CheckStatus) {
    const prev = checks[id] ?? { status: 'untested', attempts: 0, note: '' };
    saveChecks({
      ...checks,
      [id]: { ...prev, status, attempts: prev.attempts + 1 },
    });
    if (status === 'fail') setExpandedFail(id);
  }
  function setCheckNote(id: string, note: string) {
    const prev = checks[id] ?? { status: 'untested', attempts: 0, note: '' };
    saveChecks({ ...checks, [id]: { ...prev, note } });
  }

  const checkItems = CHECK_GROUPS.flatMap(g => g.items);
  const passedCount = checkItems.filter(item => checks[item.id]?.status === 'pass').length;
  const failedCount = checkItems.filter(item => checks[item.id]?.status === 'fail').length;
  const decidedCount = passedCount + failedCount;
  const passRate = decidedCount === 0 ? '—' : Math.round((passedCount / decidedCount) * 100) + '%';
  function save(list: TA[]) {
    setTas(list);
    try {
      sessionStorage.setItem('ca_test_accounts', JSON.stringify(list));
      localStorage.removeItem('ca_test_accounts');
    } catch {}
  }
  async function switchTo(a: TA) {
    const password = switchPassword;
    if (!password) return setMsg('请输入测试账号密码。');
    if (!(await confirmDialog(`切换登录到 ${a.label || a.email}？`, { confirmText: '确认切换' }))) {
      setSwitchPassword('');
      setSwitchingId(null);
      return;
    }
    if (!session?.user.email) {
      setSwitchPassword('');
      return setMsg('无法读取当前账号邮箱，请先重新登录。');
    }
    setTestingMark(a.label || a.email, session.user.email);
    if (!getTestingMark()) {
      setSwitchPassword('');
      return setMsg('浏览器无法保存本次切换状态，请检查存储权限。');
    }
    setSwitchPassword('');
    setSwitchingId(null);
    const { error } = await supabase.auth.signInWithPassword({ email: a.email, password });
    if (error) {
      clearTestingMark();
      setMsg('切换失败，请检查测试账号和密码。');
    } else {
      location.reload();
    }
  }
  return (
    <div>
    <div style={card}>
      <h3 style={h3}>测试工具</h3>
      <p style={mut}>测试账号列表只保存备注名和邮箱；每次切换时临时输入密码，不会把密码写入浏览器存储。切出去后右下角有"结束测试"入口。</p>
      {tas.map(a => (
        <div key={a.id} className="row" style={{ alignItems: 'center', padding: '7px 0', borderBottom: '1px solid #ffffff0c' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>{a.label || a.email}</div>
            <div style={mut}>{a.email}</div>
          </div>
          {switchingId === a.id ? (
            <>
              <input type="password" value={switchPassword} onChange={e => setSwitchPassword(e.target.value)}
                placeholder="输入密码" autoComplete="current-password" style={{ width: 110, minWidth: 0 }} />
              <button className="mini" onClick={() => void switchTo(a)}>确认</button>
              <button className="mini ghost" onClick={() => { setSwitchPassword(''); setSwitchingId(null); }}>取消</button>
            </>
          ) : <button className="mini" onClick={() => { setSwitchingId(a.id); setSwitchPassword(''); }}>切换登录</button>}
          <button className="mini danger" onClick={() => { save(tas.filter(x => x.id !== a.id)); if (switchingId === a.id) { setSwitchPassword(''); setSwitchingId(null); } }}>删除</button>
        </div>
      ))}
      <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <input placeholder="备注名（选填）" value={label} onChange={e => setLabel(e.target.value)} style={{ flex: '1 1 90px', minWidth: 0 }} />
        <input placeholder="QQ 邮箱" value={email} onChange={e => setEmail(e.target.value)} inputMode="email" style={{ flex: '1 1 140px', minWidth: 0 }} />
        <button className="mini" onClick={() => {
          if (!email.trim()) return setMsg('请填写测试账号邮箱');
          // 邮箱只校验格式（站内 QQ 邮箱口径，见 lib/validate.ts），无效邮箱
          // 存下来切换时才报错（审计 FIX-4-6）。
          if (!isQQEmail(email)) return setMsg('测试账号邮箱格式不正确，请填写 QQ 邮箱（如 123456@qq.com）。');
          save([...tas, { id: String(Date.now()), label: label.trim(), email: email.trim() }]);
          setLabel(''); setEmail(''); setMsg('已保存测试账号资料；密码会在切换时临时输入。');
        }}>保存账号</button>
      </div>
    </div>

    <div style={card}>
      <h3 style={h3}>回归检查清单</h3>
      <p style={mut}>按页面分组的检查项：脚本类在仓库里跑对应 check-* 脚本，手工类在真机/桌面上逐项核对；点“通过/失败”即记一次检查，状态与失败说明只存在当前浏览器，不进数据库。</p>
      <div className="opsx-stat-grid" style={{ marginBottom: 10 }}>
        <div className="opsx-stat">
          <div className="opsx-stat-label">通过率（已判定的项）</div>
          <div className="opsx-stat-value">{passRate}</div>
          <div className="opsx-stat-sub">通过 {passedCount} · 失败 {failedCount} · 未测 {checkItems.length - decidedCount}</div>
        </div>
        <div className="opsx-stat">
          <div className="opsx-stat-label">检查项总数</div>
          <div className="opsx-stat-value">{checkItems.length}</div>
          <div className="opsx-stat-sub">共 {CHECK_GROUPS.length} 组 · 已检查 {decidedCount} 项</div>
        </div>
      </div>
      {CHECK_GROUPS.map(group => (
        <div key={group.group} style={{ marginBottom: 12 }}>
          <h4 style={{ fontSize: 13.5, margin: '0 0 6px' }}>{group.group}</h4>
          {group.items.map(item => {
            const state = checks[item.id] ?? { status: 'untested', attempts: 0, note: '' };
            const failed = state.status === 'fail';
            const expanded = expandedFail === item.id;
            return (
              <div key={item.id} style={{ padding: '9px 0', borderBottom: '1px solid #f8fafc' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{item.label}</div>
                    {item.script && <div className="opsx-mono" style={{ color: '#64748b', marginTop: 2 }}>{item.script}</div>}
                    <div style={{ ...mut, fontSize: 11, marginTop: 2 }}>已检查 {state.attempts} 次</div>
                  </div>
                  <span className={'opsx-badge ' + (state.status === 'pass' ? 'opsx-badge-ok' : failed ? 'opsx-badge-bad' : 'opsx-badge-mut')} style={{ marginTop: 2 }}>
                    {state.status === 'pass' ? '通过' : failed ? '失败' : '未测'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginTop: 8 }}>
                  <button type="button" className="mini" onClick={() => markCheck(item.id, 'pass')}>标记通过</button>
                  <button type="button" className="mini ghost" onClick={() => markCheck(item.id, 'fail')}>标记失败</button>
                  {failed && (
                    <button type="button" className="mini ghost" onClick={() => setExpandedFail(expanded ? null : item.id)}>
                      {expanded ? '收起失败详情' : '查看失败详情'}
                    </button>
                  )}
                </div>
                {failed && expanded && (
                  <div style={{ marginTop: 8 }}>
                    <label style={{ ...mut, display: 'block', marginBottom: 4 }}>断言信息 / 失败原因（只存本机）</label>
                    <textarea
                      value={state.note}
                      onChange={e => setCheckNote(item.id, e.target.value)}
                      rows={2}
                      maxLength={1000}
                      placeholder="例如：check:admin-styles 第 3 项不通过，报错……"
                      style={{ width: '100%', boxSizing: 'border-box', font: 'inherit', fontSize: 13, padding: '8px 10px', border: '1px solid #d5dae0', borderRadius: 10 }}
                    />
                    <div style={{ ...mut, fontSize: 11, marginTop: 4 }}>重试 {state.attempts} 次 · 改完后重新跑脚本再点“标记通过”。</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
    </div>
  );
}

/* ---------------- 活动管理 ---------------- */
