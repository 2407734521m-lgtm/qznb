import { adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog } from '../lib/dialog';
import { WEB_BASE_URL } from '../lib/webSync';
import DateTimeField from './DateTimeField';

const SESSION_DURATIONS = [
  { value: 15, label: '15 分钟' },
  { value: 30, label: '30 分钟' },
  { value: 60, label: '1 小时' },
  { value: 120, label: '2 小时' },
  { value: 240, label: '4 小时' },
  { value: 480, label: '8 小时' },
  { value: 720, label: '12 小时' },
  { value: 1440, label: '24 小时' },
] as const;

function toLocalDateTimeInput(value: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

type GuestSettings = Record<string, string>;

export default function AdminGuestAccess({ setMsg }: { setMsg: (message: string) => void }) {
  const [settings, setSettings] = useState<GuestSettings>({
    guest_browse_enabled: 'false',
    guest_entry_visible: 'false',
    guest_session_minutes: '60',
    guest_session_epoch: '1',
    guest_show_love_wall: 'false',
    guest_show_announcements: 'false',
    guest_schedule: '{"enabled":false,"start_at":null,"end_at":null}',
  });
  const [scheduleStart, setScheduleStart] = useState('');
  const [scheduleEnd, setScheduleEnd] = useState('');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);

  async function load() {
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_get_guest_access_settings' as any);
    setLoading(false);
    if (error || !data || typeof data !== 'object') {
      setMsg('读取游客访问设置失败：' + adminErrorMessage(error, '返回数据无效'));
      return;
    }
    const next = { ...settings, ...(data as Record<string, string>) };
    setSettings(next);
    try {
      const plan = JSON.parse(next.guest_schedule || '{}');
      setScheduleStart(toLocalDateTimeInput(plan.start_at || ''));
      setScheduleEnd(toLocalDateTimeInput(plan.end_at || ''));
      setScheduleEnabled(plan.enabled === true);
    } catch {
      setScheduleStart('');
      setScheduleEnd('');
      setScheduleEnabled(false);
      setMsg('游客定时计划格式异常，请重新设置。');
    }
  }

  useEffect(() => { void load(); }, []);

  async function save(key: string, value: string, successMessage?: string) {
    setBusy(key);
    const { error } = await supabase.rpc('admin_save_guest_access_setting' as any, {
      p_key: key,
      p_value: value,
    });
    setBusy(null);
    if (error) {
      setMsg('保存游客设置失败：' + adminErrorMessage(error));
      return false;
    }
    setSettings(current => ({ ...current, [key]: value }));
    if (successMessage) setMsg(successMessage);
    return true;
  }

  async function saveGuestSchedule() {
    if (!scheduleStart || !scheduleEnd) return setMsg('请同时设置游客开放开始和结束时间。');
    const start = new Date(scheduleStart);
    const end = new Date(scheduleEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return setMsg('游客开放时间格式无效，请重新选择。');
    if (end <= start) return setMsg('游客开放结束时间必须晚于开始时间。');
    if (end <= new Date()) return setMsg('游客开放结束时间必须晚于当前时间。');
    const value = JSON.stringify({ enabled: true, start_at: start.toISOString(), end_at: end.toISOString() });
    const ok = await save('guest_schedule', value, '游客开放计划已保存；仅在设定时间段内允许游客进入。');
    if (ok) setScheduleEnabled(true);
  }

  async function clearGuestSchedule() {
    if (!(await confirmDialog('取消游客定时开放计划？游客入口将改为由总开关控制。'))) return;
    const value = JSON.stringify({ enabled: false, start_at: null, end_at: null });
    const ok = await save('guest_schedule', value, '游客定时开放计划已取消。');
    if (ok) {
      setScheduleEnabled(false);
      setScheduleStart('');
      setScheduleEnd('');
    }
  }

  async function revokeGuestSessions() {
    if (!(await confirmDialog(
      '立即结束所有游客会话？已进入的游客会在下一次配置刷新时退出，最迟约 15 秒；今后仍可按设置重新进入。',
      { danger: true, confirmText: '立即清退' }
    ))) return;
    const currentEpoch = Math.max(1, Number.parseInt(settings.guest_session_epoch || '1', 10) || 1);
    const nextEpoch = currentEpoch + 1;
    setRevokeBusy(true);
    const { error } = await supabase.rpc('admin_save_guest_access_setting' as any, {
      p_key: 'guest_session_epoch',
      p_value: String(nextEpoch),
    });
    setRevokeBusy(false);
    if (error) {
      setMsg('清退游客失败：' + adminErrorMessage(error));
      return;
    }
    setSettings(current => ({ ...current, guest_session_epoch: String(nextEpoch) }));
    setMsg('清退指令已生效，当前游客会话将在配置刷新后自动结束。');
  }

  // wo55-306 复制游客入口链接：本站没有单独的游客路由（游客入口是主站
  // 登录页上的「游客登录」按钮，见 App.tsx 的 onGuestLogin；也没有 ?guest
  // 这类入口参数），所以入口地址就是主站首页（站内已有 WEB_BASE_URL 口径，
  // 与 AdminOpsStudio 的「入口：https://qianzhi.pw/」一致，不编造新路由）；
  // 剪贴板不可用时用临时文本域兜底（复用 wo55-018 写法）。
  const guestEntryUrl = WEB_BASE_URL + '/';
  async function copyGuestEntryLink() {
    try {
      await navigator.clipboard.writeText(guestEntryUrl);
      setMsg('已复制游客入口链接');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = guestEntryUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setMsg('已复制游客入口链接');
      } catch {
        setMsg('复制失败：当前浏览器不允许访问剪贴板，请手动复制。');
      }
      ta.remove();
    }
  }

  const switches = [
    { key: 'guest_browse_enabled', label: '游客浏览总开关', detail: '关闭后停止新的游客进入，并让现有游客会话自动退出。' },
    { key: 'guest_entry_visible', label: '显示「游客登录」按钮', detail: '关闭后隐藏登录页、公开首页和登录入口关闭页中的游客按钮。' },
    { key: 'guest_show_love_wall', label: '允许游客查看表白墙', detail: '关闭后游客无法读取表白内容、评论数量及表白墙附件。' },
    { key: 'guest_show_announcements', label: '允许游客查看公告', detail: '关闭后游客首页不再显示公开公告，也无法打开公告列表。' },
  ];

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="admin-pro-panel">
        <div className="admin-pro-panel-head">
          <h3 className="admin-pro-panel-title" style={{ fontSize: 16 }}>游客访问管理</h3>
          <span className="admin-pro-panel-count">只读访问 · 不计入成员</span>
        </div>
        <p className="admin-pro-panel-sub">游客无需邮箱和密码，只能查看你允许公开的内容。昵称只保存在当前浏览器标签页，不创建正式账号，也不会计入成员人数或在线成员统计。</p>
        <p className="admin-pro-panel-sub" style={{ fontSize: 11.5, margin: '6px 0 0' }}>未单独设置过的开关按「关闭」生效；上面显示的就是当前实际生效的值。</p>
        {/* 访客统计（InsightFlare 的统计卡片与时序图版式，只借版式）：
            本站没有访客量/独立访客/实时访客的数据源（无访客会话统计表），
            这里只展示现有设置聚合出的真实值，不编造访问数字；
            时序图待后端补访客会话聚合后再接。 */}
        <div className="opsx-stat-grid" style={{ marginTop: 12 }}>
          <div className="opsx-stat">
            <div className="opsx-stat-label">游客入口</div>
            <div className="opsx-stat-value">{settings.guest_browse_enabled !== 'false' ? '开放中' : '已关闭'}</div>
            <div className="opsx-stat-sub">{settings.guest_entry_visible !== 'false' ? '登录页显示游客按钮' : '游客按钮已隐藏'}</div>
          </div>
          <div className="opsx-stat">
            <div className="opsx-stat-label">会话有效期</div>
            <div className="opsx-stat-value">{SESSION_DURATIONS.find(x => x.value === Number(settings.guest_session_minutes || 60))?.label || '1 小时'}</div>
            <div className="opsx-stat-sub">到期自动退出 · 浏览期间不延长</div>
          </div>
          <div className="opsx-stat">
            <div className="opsx-stat-label">公开内容</div>
            <div className="opsx-stat-value">{(settings.guest_show_love_wall !== 'false' ? 1 : 0) + (settings.guest_show_announcements !== 'false' ? 1 : 0)} / 2 项</div>
            <div className="opsx-stat-sub">
              {settings.guest_show_love_wall !== 'false' ? '表白墙可见' : '表白墙不可见'}
              {' · '}
              {settings.guest_show_announcements !== 'false' ? '公告可见' : '公告不可见'}
            </div>
          </div>
          <div className="opsx-stat">
            <div className="opsx-stat-label">定时开放计划</div>
            <div className="opsx-stat-value">{scheduleEnabled ? '已启用' : '未启用'}</div>
            <div className="opsx-stat-sub">{scheduleEnabled && scheduleStart ? new Date(scheduleStart).toLocaleString() + ' 起' : '由总开关控制'}</div>
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 2 }}>会话时长档位</div>
          <div className="opsx-note">当前档位以蓝色标出；会话时长取会话聚合口径——游客从进入开始计时，到期退出。</div>
          <div className="opsx-bars" role="img" aria-label={'当前游客会话有效期为' + (SESSION_DURATIONS.find(x => x.value === Number(settings.guest_session_minutes || 60))?.label || '1 小时')}>
            {SESSION_DURATIONS.map(option => {
              const current = Number(settings.guest_session_minutes || 60) === option.value;
              const heightPct = Math.round((Math.log(option.value) / Math.log(1440)) * 100);
              return (
                <div key={option.value} className={'opsx-bar-col' + (current ? ' is-current' : '')}>
                  <i style={{ height: Math.max(12, heightPct) + '%' }} />
                  <span>{option.label}</span>
                </div>
              );
            })}
          </div>
          <p className="opsx-note" style={{ margin: '8px 0 0' }}>访问量、独立访客与实时访客时序图暂无数据源：本站不做 Cookie 追踪、也无访客会话统计表，待后端补聚合后再接，此处不展示编造数字。</p>
        </div>
        {/* wo55-306 复制游客入口链接：入口地址是主站首页（见上方函数注释的口径）；
            打开后点登录页上的「游客登录」即可进入，需先开启游客浏览总开关并显示游客按钮。 */}
        <div style={{ marginTop: 12, padding: 12, borderRadius: 12, background: '#ffffff', border: '1px solid rgba(236,72,153,.12)' }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 5 }}>游客入口链接</div>
          <p className="admin-pro-panel-sub" style={{ margin: '0 0 10px' }}>把这个地址发给同学，打开主站首页后点「游客登录」即可进入。</p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{guestEntryUrl}</span>
            <button type="button" className="mini ghost" data-wo="wo55-306" onClick={() => void copyGuestEntryLink()}>复制游客入口链接</button>
          </div>
        </div>
        {loading ? <p className="admin-pro-panel-sub">正在读取游客设置…</p> : (
          <>
            <div style={{ display: 'grid', gap: 9 }}>
              {switches.map(item => {
                const enabled = settings[item.key] !== 'false';
                return <div key={item.key} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                  padding: '11px 12px', borderRadius: 12, border: '1px solid rgba(236,72,153,.12)', background: '#ffffff',
                }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>{item.label}</div>
                    <div className="admin-pro-panel-sub" style={{ fontSize: 11.5 }}>{item.detail}</div>
                    <div style={{ fontSize: 10.5, marginTop: 3, color: enabled ? '#178a68' : '#a33f48' }}>{enabled ? '已开启' : '已关闭'}</div>
                  </div>
                  <button type="button" className={enabled ? 'mini ghost' : 'mini'}
                    disabled={busy !== null || revokeBusy}
                    style={{ minWidth: 74, flexShrink: 0 }}
                    onClick={async () => {
                      const next = !enabled;
                      if (!next && !(await confirmDialog(
                        item.key === 'guest_browse_enabled'
                          ? '关闭游客浏览后，游客将不能继续浏览；正式账号不受影响。确定关闭？'
                          : `关闭「${item.label}」后，游客将无法再看到对应入口或内容。确定继续？`,
                        { danger: true }
                      ))) return;
                      void save(item.key, String(next), `${item.label}已${next ? '开启' : '关闭'}。`);
                    }}>
                    {busy === item.key ? '保存中…' : enabled ? '关闭' : '开启'}
                  </button>
                </div>;
              })}
            </div>

            <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: '#ffffff', border: '1px solid rgba(236,72,153,.12)' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 5 }}>游客会话有效期</div>
              <p className="admin-pro-panel-sub" style={{ margin: '0 0 9px' }}>从游客进入时开始计时，到期自动退出；浏览期间不会自动延长。关闭浏览器标签页也会结束本次游客身份。</p>
              <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                {SESSION_DURATIONS.map(option => {
                  const active = Number(settings.guest_session_minutes || 60) === option.value;
                  return <button key={option.value} type="button"
                    className={active ? 'mini' : 'mini ghost'}
                    disabled={busy !== null || revokeBusy}
                    onClick={() => void save('guest_session_minutes', String(option.value), `游客会话有效期已设置为${option.label}。`)}
                    style={{ minWidth: 72 }}>
                    {option.label}
                  </button>;
                })}
              </div>
              <p className="admin-pro-panel-sub" style={{ margin: '8px 0 0' }}>当前有效期：{SESSION_DURATIONS.find(x => x.value === Number(settings.guest_session_minutes || 60))?.label || '1 小时'}</p>
            </div>

            <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: '#ffffff', border: '1px solid rgba(236,72,153,.12)' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 5 }}>定时开放游客入口</div>
              <p className="admin-pro-panel-sub" style={{ margin: '0 0 10px' }}>按当前设备时区设置。计划启用后，只有在开始与结束时间之间允许游客进入；到期自动关闭，不需要管理员在线。</p>
              <label className="admin-pro-panel-sub">开放开始时间</label>
              <DateTimeField value={scheduleStart} onChange={setScheduleStart} style={{ margin: '5px 0 10px' }} />
              <label className="admin-pro-panel-sub">开放结束时间</label>
              <DateTimeField value={scheduleEnd} onChange={setScheduleEnd} style={{ margin: '5px 0 10px' }} />
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button className="pri" style={{ width: 'auto' }} disabled={busy !== null || revokeBusy} onClick={() => void saveGuestSchedule()}>
                  {busy === 'guest_schedule' ? '保存中…' : '保存并启用计划'}
                </button>
                <button className="mini ghost" disabled={busy !== null || revokeBusy || !scheduleEnabled} onClick={() => void clearGuestSchedule()}>
                  取消定时计划
                </button>
              </div>
              {scheduleEnabled && <p className="admin-pro-panel-sub" style={{ margin: '9px 0 0', color: '#178a68' }}>
                定时计划已启用 · {scheduleStart ? new Date(scheduleStart).toLocaleString() : '未设置'} 至 {scheduleEnd ? new Date(scheduleEnd).toLocaleString() : '未设置'}
              </p>}
            </div>

            <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: '#fff7f7', border: '1px solid #f2dddd' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: '#963f4a', marginBottom: 5 }}>紧急清退游客</div>
              <p className="admin-pro-panel-sub" style={{ margin: '0 0 10px' }}>立即撤销所有当前游客会话。清退后游客需要重新输入昵称进入；不会影响正式成员或管理员。</p>
              <button type="button" className="mini" disabled={revokeBusy || busy !== null} onClick={() => void revokeGuestSessions()}>
                {revokeBusy ? '正在清退…' : '立即结束全部游客会话'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
