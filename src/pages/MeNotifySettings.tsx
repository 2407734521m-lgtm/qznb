import { useAuth } from '../auth';
import { useUserPreferences } from '../lib/useUserPreferences';
import SettingsShell from '../components/SettingsShell';
import NotificationChannelSection from '../components/NotificationChannelSection';
import OptionSheet from '../components/OptionSheet';
import BellToggle from '../components/fx4/BellToggle';

type NotificationKey = 'comment' | 'like' | 'greeting' | 'notice' | 'feedback' | 'love_wall' | 'admin_message' | 'moderation' | 'friend_request' | 'message';
const LABELS: Record<NotificationKey, string> = { comment: '评论与回复', like: '点赞提醒', greeting: '留言提醒', notice: '公告提醒', feedback: '反馈处理进度', love_wall: '表白墙提醒', admin_message: '管理员私信', moderation: '纪律处理通知', friend_request: '好友申请提醒', message: '私信提醒' };

// 免打扰时间用站内选择（半小时一档），不用系统时间选择器。
const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const t = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
  return { value: t, label: t };
});

/** 通知设置：独立子页（原为设置页内展开面板，2026-11-07 拆出） */
export default function MeNotifySettings() {
  const uid = useAuth().session!.user.id;
  const { prefs, setPrefs, syncState, reloadPreferences } = useUserPreferences(uid);

  return (
    <SettingsShell title="通知设置">
      <p>关闭某类提醒后，通知中心和灵动岛都不会显示该类别；历史记录不会删除。私信提醒只显示对方称呼，不展示私信正文。</p>
      {(Object.keys(LABELS) as NotificationKey[]).map(key => (
        <label key={key} className="qz-sub-row"><span>{LABELS[key]}</span>
          <BellToggle checked={prefs.notifications[key] !== false} onChange={e => setPrefs(old => ({ ...old, notifications: { ...old.notifications, [key]: e.target.checked } }))} ariaLabel={LABELS[key]} />
        </label>
      ))}
      {/* 通知渠道（工单 #55 第 13 批 528）：只走偏好渠道 RPC；保存后立刻让本页的
          整份偏好 hook 重读云端，避免它下次整份推送把旧渠道值盖回去。 */}
      <NotificationChannelSection onSaved={reloadPreferences} />
      <div className="qz-settings-subsection">
        <p><b>免打扰时段</b></p>
        {/* 免打扰开关回到站内 BellToggle：上游 Switch 的开启轨道是单色平铺
            （drawTrack 直接 fill accent），#B44355 下是实心深红一块，旋钮是
            81×51 横椭圆、又没有铃铛图标，放在 10 个浅粉半透明带铃铛的
            BellToggle 旁边格格不入；只去掉 color 会变成实心蓝，仍对不上。
            这一行与同页开关保持一致最重要，玻璃落点留给演示页与隐私页。 */}
        <label className="qz-sub-row"><span>启用未读角标免打扰</span>
          <BellToggle checked={prefs.quietHours.enabled} onChange={e => setPrefs(old => ({ ...old, quietHours: { ...old.quietHours, enabled: e.target.checked } }))} ariaLabel="启用未读角标免打扰" />
        </label>
        <div className="qz-sub-time-row"><span>开始时间</span>
          <OptionSheet title="开始时间" value={prefs.quietHours.start} options={TIME_OPTIONS} buttonText={prefs.quietHours.start}
            onChange={v => setPrefs(old => ({ ...old, quietHours: { ...old.quietHours, start: v } }))} />
        </div>
        <div className="qz-sub-time-row"><span>结束时间</span>
          <OptionSheet title="结束时间" value={prefs.quietHours.end} options={TIME_OPTIONS} buttonText={prefs.quietHours.end}
            onChange={v => setPrefs(old => ({ ...old, quietHours: { ...old.quietHours, end: v } }))} />
        </div>
        <p className="qz-settings-row-note">按设备当地时间生效，只隐藏网站未读角标；消息仍会正常接收并保存在通知中心。开始和结束时间相同时，表示全天免打扰。时间按半小时一档选择，如需更精确的时间请告诉开发者。</p>
      </div>
      {syncState === 'loading' ? <div className="fx-skel-wrap" role="status" aria-label="正在读取账号级偏好" style={{ width: 200, height: 13 }}><div className="fx-skel" style={{ width: '100%', height: '100%' }} /></div> : <p>{syncState === 'saved' ? '设置已同步到账号。' : '云端同步暂不可用；当前设备仍保留本地设置。'}</p>}
    </SettingsShell>
  );
}
