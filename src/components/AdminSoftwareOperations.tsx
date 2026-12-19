import { adminErrorMessage } from '../lib/errorMessage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { confirmDialog } from '../lib/dialog';
import OptionSheet from './OptionSheet';
import DateTimeField from './DateTimeField';

type ClientMember = {
  id: string;
  username: string;
  display_name: string | null;
  client_platform: 'mobile' | 'web' | 'unknown';
  device: string | null;
  app_version_name: string | null;
  app_version_code: number | null;
  presence_updated_at: string | null;
};
type Announcement = {
  id: number;
  title: string;
  body: string;
  show_popup: boolean;
  is_published: boolean;
  published_at: string | null;
  expires_at: string | null;
  created_at: string;
  // 以下 5 个字段由 DB 线给 admin_list_app_announcements() 加的新列；
  // 迁移落地前 RPC 不返回它们，全部按缺失处理。
  visual_style?: string | null;
  image_url?: string | null;
  action_url?: string | null;
  action_label?: string | null;
  starts_at?: string | null;
};
type Release = {
  id: number;
  version_name: string;
  version_code: number;
  update_notes: string;
  force_update: boolean;
  min_code: number;
  published_at: string;
};
type Filter = 'all' | 'mobile' | 'web' | 'unknown';

const control: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', border: '1px solid #dce3ed',
  borderRadius: 11, padding: '10px 12px', background: '#f8fafc',
  color: 'rgba(0,0,0,0.88)', fontSize: 13, outline: 'none',
};
const action: React.CSSProperties = {
  border: '1px solid #dce3ed', borderRadius: 10,
  padding: '8px 11px', background: '#f8fafc',
  color: 'rgba(0,0,0,0.88)', fontSize: 12, fontWeight: 650, cursor: 'pointer',
};
const label: React.CSSProperties = { display: 'block', color: 'rgba(0,0,0,0.65)', fontSize: 11.5, fontWeight: 650, marginBottom: 6 };
const small: React.CSSProperties = { color: 'rgba(0,0,0,0.65)', fontSize: 11.5, lineHeight: 1.6 };
const when = (value?: string | null) => value ? new Date(value).toLocaleString() : '暂无记录';

const VISUAL_STYLE_OPTIONS = [
  { value: 'standard', label: '标准样式' },
  { value: 'highlight', label: '重点提醒' },
  { value: 'compact', label: '紧凑样式' },
  { value: 'update', label: '版本更新' },
  { value: 'hero', label: '大图横幅' },
  { value: 'urgent', label: '紧急提醒' },
  { value: 'celebration', label: '庆祝' },
  { value: 'glass', label: '毛玻璃' },
];
const VISUAL_STYLE_LABEL: Record<string, string> = {
  standard: '标准样式', highlight: '重点提醒', compact: '紧凑样式', update: '版本更新',
  hero: '大图横幅', urgent: '紧急提醒', celebration: '庆祝', glass: '毛玻璃',
};
const EXP_OPTIONS = [
  { value: '0', label: '不过期' },
  { value: '1', label: '1 天' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
];
const WHEN_OPTIONS = [
  { value: 'now', label: '立即发布' },
  { value: 'later', label: '定时发布' },
];

function platformName(value: ClientMember['client_platform']) {
  return value === 'mobile' ? '移动端软件' : value === 'web' ? '网页版' : '待识别';
}
function platformStyle(value: ClientMember['client_platform']) {
  return value === 'mobile'
    ? { color: '#178a68', background: '#178a6812', border: '#178a6835' }
    : value === 'web'
      ? { color: '#4567a9', background: '#4567a912', border: '#4567a935' }
      : { color: '#8b6b35', background: '#8b6b3512', border: '#8b6b3535' };
}

export default function AdminSoftwareOperations({ setMsg }: { setMsg: (message: string) => void }) {
  const [members, setMembers] = useState<ClientMember[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [releases, setReleases] = useState<Release[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [popup, setPopup] = useState(true);
  const [visualStyle, setVisualStyle] = useState('standard');
  const [imageUrl, setImageUrl] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [actionLabel, setActionLabel] = useState('查看详情');
  const [whenMode, setWhenMode] = useState('now');
  const [startAt, setStartAt] = useState('');
  const [expDays, setExpDays] = useState('0');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const [memberResult, announcementResult, releaseResult] = await Promise.all([
      supabase.rpc('admin_client_platform_members'),
      supabase.rpc('admin_list_app_announcements'),
      supabase.rpc('admin_list_app_releases'),
    ]);
    setMembers((memberResult.data ?? []) as ClientMember[]);
    setAnnouncements((announcementResult.data ?? []) as Announcement[]);
    setReleases((releaseResult.data ?? []) as Release[]);
    setLoading(false);
    const errors = [memberResult.error, announcementResult.error, releaseResult.error].filter(Boolean);
    if (errors.length) setMsg('软件管理数据读取失败：' + errors.map(error => adminErrorMessage(error)).join('；'));
  }, [setMsg]);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => ({
    mobile: members.filter(item => item.client_platform === 'mobile').length,
    web: members.filter(item => item.client_platform === 'web').length,
    unknown: members.filter(item => item.client_platform === 'unknown').length,
  }), [members]);
  const visibleMembers = useMemo(
    () => filter === 'all' ? members : members.filter(item => item.client_platform === filter),
    [filter, members],
  );

  // wo55-217 软件待更新成员清单：软件成员 app_version_code 低于已发布版本
  // 最高 version_code 者单独成组并计数；只展示、不改数据。未上报版本号
  // （null）的成员无法比较，不计入；无版本记录时写「未统计」。
  const latestVersionCode = useMemo(
    () => releases.length ? Math.max(...releases.map(r => r.version_code)) : null,
    [releases],
  );
  const outdatedMembers = useMemo(
    () => latestVersionCode === null ? [] : members.filter(item =>
      item.client_platform === 'mobile'
      && item.app_version_code !== null
      && item.app_version_code < latestVersionCode),
    [members, latestVersionCode],
  );

  const nowDate = new Date();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const nowLocalMin = `${nowDate.getFullYear()}-${pad2(nowDate.getMonth() + 1)}-${pad2(nowDate.getDate())}T${pad2(nowDate.getHours())}:${pad2(nowDate.getMinutes())}`;

  async function publish() {
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || cleanTitle.length > 100) return setMsg('公告标题需要在 1～100 个字符之间。');
    if (!cleanBody || cleanBody.length > 3000) return setMsg('公告内容需要在 1～3000 个字符之间。');
    let startsAtIso: string | null = null;
    if (whenMode === 'later') {
      if (!startAt) return setMsg('定时发布要先选发布时间。');
      const at = new Date(startAt);
      if (isNaN(at.getTime()) || at.getTime() <= Date.now()) return setMsg('发布时间要晚于现在。');
      startsAtIso = at.toISOString();
    }
    if (imageUrl.trim() && !/^https:\/\//i.test(imageUrl.trim())) return setMsg('图片地址必须使用 HTTPS。');
    if (actionUrl.trim() && (!actionUrl.trim().startsWith('/') || actionUrl.trim().startsWith('//'))) return setMsg('跳转地址只能填写站内路径，例如 /discover。');
    const days = Number(expDays);
    // 有效期从发布时间起算：定时发布按预约时间往后数天，立即发布按现在往后数天。
    const baseTime = startsAtIso ? new Date(startsAtIso).getTime() : Date.now();
    const expiresAtIso = days > 0 ? new Date(baseTime + days * 864e5).toISOString() : undefined;
    const ok = await confirmDialog(
      '这条公告仅发给最近使用移动端软件的正式成员。当前识别到 ' + counts.mobile + ' 位'
        + (startsAtIso ? '，将于 ' + when(startsAtIso) + ' 定时发布' : '')
        + '，确认发布吗？',
      { confirmText: '发布给软件成员' },
    );
    if (!ok) return;

    setBusy(true);
    // 新参数（p_visual_style / p_image_url / p_action_url / p_action_label / p_starts_at）
    // 由 DB 线给 admin_create_app_announcement 加，全部可选；这里先把整包组装成变量
    // 再传（非字面量不触发多余属性检查），database.types.ts 重生成后无需改动这里。
    const args = {
      p_title: cleanTitle,
      p_body: cleanBody,
      p_show_popup: popup,
      p_expires_at: expiresAtIso,
      p_visual_style: visualStyle,
      p_image_url: imageUrl.trim() || undefined,
      p_action_url: actionUrl.trim() || undefined,
      p_action_label: actionLabel.trim() || undefined,
      p_starts_at: startsAtIso ?? undefined,
    };
    const { data, error } = await supabase.rpc('admin_create_app_announcement', args);
    setBusy(false);
    if (error) return setMsg('发布失败：' + adminErrorMessage(error));
    const result = data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : {};
    const recipientCount = typeof result.recipient_count === 'number' ? result.recipient_count : 0;
    setTitle('');
    setBody('');
    setVisualStyle('standard');
    setImageUrl('');
    setActionUrl('');
    setActionLabel('查看详情');
    setWhenMode('now');
    setStartAt('');
    setExpDays('0');
    await load();
    setMsg(startsAtIso
      ? '软件公告已预约，将于 ' + when(startsAtIso) + ' 发布。'
      : '软件公告已发布，已向 ' + recipientCount + ' 位软件成员发送站内消息。');
  }

  async function setStatus(item: Announcement) {
    const next = !item.is_published;
    const ok = await confirmDialog(
      next ? '重新发布这条软件公告？' : '撤下这条公告？撤下后软件端不再显示弹窗。',
      { confirmText: next ? '重新发布' : '撤下公告', danger: !next },
    );
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc('admin_set_app_announcement_status', {
      p_announcement_id: item.id,
      p_is_published: next,
    });
    setBusy(false);
    if (error) return setMsg('公告状态更新失败：' + adminErrorMessage(error));
    setMsg(next ? '公告已重新发布。' : '公告已撤下。');
    await load();
  }

  return <div style={{ display: 'grid', gap: 12 }}>
    <section className="admin-pro-panel">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <h3 className="admin-pro-panel-title">软件成员与平台</h3>
          <p style={{ ...small, margin: 0 }}>显示每位成员最近一次登录时使用的客户端类型。</p>
        </div>
        <button style={action} disabled={loading || busy} onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 7, marginTop: 12 }}>
        {([
          ['移动端软件', counts.mobile, '#178a68'],
          ['网页版', counts.web, '#4567a9'],
          ['待识别', counts.unknown, '#8b6b35'],
        ] as const).map(([name, count, color]) => <div key={name} style={{ background: '#f8fafc', border: '1px solid #e5eaf2', borderRadius: 11, padding: 9 }}>
          <div style={{ ...small, color }}>{name}</div>
          <strong style={{ display: 'block', fontSize: 21, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{count}</strong>
        </div>)}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '12px 0 4px' }}>
        {([
          ['all', '全部'],
          ['mobile', '移动端软件'],
          ['web', '网页版'],
          ['unknown', '待识别'],
        ] as const).map(([value, name]) => <button key={value} style={{
          ...action,
          borderColor: filter === value ? '#8aa5e8' : undefined,
          color: filter === value ? '#315ca8' : undefined,
          background: filter === value ? '#edf3ff' : undefined,
        }} aria-pressed={filter === value} onClick={() => setFilter(value)}>{name}</button>)}
      </div>
      {/* wo55-217 软件待更新成员清单：只展示、不改数据；与上方平台筛选无关，始终按全部软件成员统计。 */}
      <div data-wo="wo55-217" style={{ marginTop: 12, border: '1px solid #e5eaf2', borderRadius: 11, padding: 10, background: '#fffbeb' }}>
        <div style={{ fontSize: 12.5, fontWeight: 750 }}>
          待更新成员（低于最新版 #{latestVersionCode ?? '未统计'}）· {latestVersionCode === null ? '未统计' : outdatedMembers.length + ' 位'}
        </div>
        {latestVersionCode === null
          ? <p style={{ ...small, margin: '6px 0 0' }}>暂无已发布版本记录，无法判断哪些成员待更新。</p>
          : outdatedMembers.length === 0
            ? <p style={{ ...small, margin: '6px 0 0' }}>全部已上报版本的软件成员都已是最新版。</p>
            : <div style={{ marginTop: 6 }}>
              {outdatedMembers.map(member => (
                <div key={member.id} style={{ ...small, padding: '4px 0', borderTop: '1px solid #fef3c7' }}>
                  {member.display_name || member.username} · 当前 {member.app_version_name || '旧版 / 未上报'} #{member.app_version_code} → 最新 #{latestVersionCode}
                </div>
              ))}
            </div>}
      </div>
      {visibleMembers.map(member => {
        const tone = platformStyle(member.client_platform);
        return <div key={member.id} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '10px 0', borderTop: '1px solid #eef2f7' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13.5, fontWeight: 750, overflowWrap: 'anywhere' }}>{member.display_name || member.username}</div>
            <div style={small}>@{member.username} · {member.device || '设备信息待采集'}</div>
            <div style={small}>最近活动：{when(member.presence_updated_at)}</div>
            {member.client_platform === 'mobile' && <div style={small}>软件版本：{member.app_version_name || '旧版 / 未上报'} · {member.app_version_code ?? '—'}</div>}
          </div>
          <span style={{ flexShrink: 0, fontSize: 10.5, padding: '5px 8px', borderRadius: 999, border: '1px solid ' + tone.border, background: tone.background, color: tone.color, fontWeight: 750 }}>{platformName(member.client_platform)}</span>
        </div>;
      })}
      {!loading && visibleMembers.length === 0 && <p style={small}>当前筛选下没有成员。</p>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">发布软件公告</h3>
      <p style={{ ...small, marginTop: -3 }}>公告只发送给最近使用移动端软件的正式成员；网页版用户不会收到这类软件专属公告。</p>
      <label style={label}>公告标题</label>
      <input style={control} value={title} maxLength={100} onChange={event => setTitle(event.target.value)} placeholder="例如：移动端新版本已开放" />
      <label style={{ ...label, marginTop: 11 }}>公告内容</label>
      <textarea style={{ ...control, minHeight: 120, resize: 'vertical' }} value={body} maxLength={3000} onChange={event => setBody(event.target.value)} placeholder="填写公告内容…" />
      <button type="button" style={{ ...action, marginTop: 10, color: popup ? '#315ca8' : undefined, borderColor: popup ? '#8aa5e8' : undefined }} onClick={() => setPopup(value => !value)}>
        {popup ? '弹窗提醒：开启' : '弹窗提醒：关闭（仅消息通知）'}
      </button>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
        <OptionSheet value={visualStyle} options={VISUAL_STYLE_OPTIONS} onChange={setVisualStyle} buttonText={VISUAL_STYLE_LABEL[visualStyle] ?? '标准样式'} title="弹窗样式" buttonStyle={action} />
        <OptionSheet value={expDays} options={EXP_OPTIONS} onChange={setExpDays} buttonText={EXP_OPTIONS.find(o => o.value === expDays)?.label ?? '不过期'} title="有效期" buttonStyle={action} />
        <OptionSheet value={whenMode} options={WHEN_OPTIONS} onChange={setWhenMode} buttonText={whenMode === 'later' ? '定时发布' : '立即发布'} title="发布时间" buttonStyle={action} />
      </div>
      {whenMode === 'later' && (
        <div style={{ marginTop: 10 }}>
          <label style={label}>发布时间</label>
          <DateTimeField
            value={startAt}
            onChange={setStartAt}
            mode="datetime"
            min={nowLocalMin}
            placeholder="选择日期和时间"
            style={{ ...control, margin: 0 }}
          />
          <p style={{ ...small, margin: '6px 0 0' }}>到点自动发出，不用守着。</p>
        </div>
      )}
      <label style={{ ...label, marginTop: 11 }}>图片 HTTPS 地址（可选）</label>
      <input style={control} value={imageUrl} maxLength={1000} onChange={event => setImageUrl(event.target.value)} placeholder="https://…" />
      <label style={{ ...label, marginTop: 11 }}>跳转站内路径（可选）</label>
      <input style={control} value={actionUrl} maxLength={300} onChange={event => setActionUrl(event.target.value)} placeholder="/discover" />
      {actionUrl.trim() && <>
        <label style={{ ...label, marginTop: 11 }}>跳转按钮文字</label>
        <input style={control} value={actionLabel} maxLength={20} onChange={event => setActionLabel(event.target.value)} placeholder="查看详情" />
      </>}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="mini" disabled={busy} onClick={() => void publish()}>{busy ? '发布中…' : '发布给软件成员'}</button>
      </div>
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">软件公告记录</h3>
      {announcements.length ? announcements.map(item => <article key={item.id} style={{ borderTop: '1px solid #eef2f7', padding: '10px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 13.5 }}>{item.title}</strong>
          <span style={{ color: item.is_published ? '#178a68' : '#8a6470', fontSize: 10.5 }}>{item.is_published ? '已发布' : '已撤下'}</span>
        </div>
        <div style={small}>{when(item.published_at || item.created_at)} · {item.show_popup ? '弹窗公告' : '普通消息'}{item.visual_style ? ` · ${VISUAL_STYLE_LABEL[item.visual_style] ?? item.visual_style}` : ''}{item.starts_at ? ` · 定时 ${when(item.starts_at)}` : ''}</div>
        {item.image_url && <div style={small}>含图片</div>}
        {item.action_url && <div style={small}>跳转：{item.action_url}</div>}
        <p style={{ fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', margin: '7px 0', overflowWrap: 'anywhere' }}>{item.body}</p>
        <button style={action} disabled={busy} onClick={() => void setStatus(item)}>{item.is_published ? '撤下公告' : '重新发布'}</button>
      </article>) : <p style={small}>暂无软件公告。</p>}
    </section>

    <section className="admin-pro-panel">
      <h3 className="admin-pro-panel-title">软件版本发布历史</h3>
      {releases.length ? releases.map(item => <div key={item.id} style={{ borderTop: '1px solid #eef2f7', padding: '10px 0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <strong style={{ fontSize: 13.5 }}>{item.version_name} · #{item.version_code}</strong>
          <span style={small}>{when(item.published_at)}</span>
        </div>
        <div style={small}>{item.force_update ? '强制更新' : '普通更新'} · 最低版本 {item.min_code}</div>
        <div style={{ ...small, whiteSpace: 'pre-wrap' }}>{item.update_notes || '无更新说明'}</div>
      </div>) : <p style={small}>暂无通过新版发布操作生成的记录。</p>}
    </section>
  </div>;
}
