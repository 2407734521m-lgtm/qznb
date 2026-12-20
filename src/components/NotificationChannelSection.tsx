import { useEffect, useState } from 'react';
import BellToggle from './fx4/BellToggle';
import {
  DEFAULT_NOTIFICATION_CHANNELS,
  NOTIFICATION_CHANNEL_KEYS,
  NOTIFICATION_CHANNEL_LABELS,
  loadMyNotificationChannels,
  saveMyNotificationChannels,
  type NotificationChannelKey,
  type NotificationChannels,
} from '../lib/notificationChannels';

/**
 * 通知设置页的“通知渠道”区（工单 #55 第 13 批 528）：
 * 读/写只走后端契约的两个 RPC，不走本页整份偏好 JSONB 直写——
 * 直写会绕过 RPC 的键白名单与 in_app 不可改校验。
 * 站内信始终送达、没有开关；邮件/微信/QQ 默认全关，由成员自己打开。
 * 微信 / QQ 渠道目前未配置（契约 §5：停用、无 webhook），勾选后也可能
 * 收不到，界面上写清状态，不做假开关。
 */
export default function NotificationChannelSection({ onSaved }: { onSaved?: () => void }) {
  const [channels, setChannels] = useState<NotificationChannels | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [savingKey, setSavingKey] = useState<NotificationChannelKey | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setLoadError(false);
    const { channels: next, error } = await loadMyNotificationChannels();
    setChannels(next);
    setLoading(false);
    if (error) setLoadError(true);
  }

  useEffect(() => {
    void load();
  }, []);

  async function toggle(key: NotificationChannelKey, next: boolean) {
    if (savingKey !== null || channels === null) return;
    const prev = channels;
    const optimistic: NotificationChannels = { ...channels, [key]: next };
    setChannels(optimistic);
    setSavingKey(key);
    setNotice(null);
    const { channels: saved, error } = await saveMyNotificationChannels(optimistic);
    setSavingKey(null);
    if (error) {
      setChannels(prev);
      setNotice('保存失败，请稍后重试。');
      return;
    }
    setChannels(saved);
    setNotice('已保存。');
    // 本页另有一份整份偏好的内存副本（useUserPreferences），会定时整份推云端；
    // 渠道刚经 RPC 写过，立刻让它重读一次云端，否则下次整份推送会把旧渠道值盖回去。
    onSaved?.();
  }

  return (
    <div className="qz-settings-subsection">
      <p><b>通知渠道</b></p>
      <p>选好后，重要通知会按你勾的渠道送达；站内信始终送达，不可关闭。外部渠道默认全部关闭，须自己打开。</p>
      {loading ? (
        <div className="fx-skel-wrap" role="status" aria-label="正在读取通知渠道偏好" style={{ width: 200, height: 13 }}>
          <div className="fx-skel" style={{ width: '100%', height: '100%' }} />
        </div>
      ) : (
        <>
          <label className="qz-sub-row"><span>{NOTIFICATION_CHANNEL_LABELS.in_app}</span><span>始终开启</span></label>
          {NOTIFICATION_CHANNEL_KEYS.map(key => (
            <label key={key} className="qz-sub-row"><span>{NOTIFICATION_CHANNEL_LABELS[key]}</span>
              <BellToggle
                checked={channels?.[key] ?? DEFAULT_NOTIFICATION_CHANNELS[key]}
                disabled={savingKey !== null}
                onChange={e => void toggle(key, e.target.checked)}
                ariaLabel={`${NOTIFICATION_CHANNEL_LABELS[key]}通知渠道`}
              />
            </label>
          ))}
          <p className="qz-settings-row-note">微信 / QQ 渠道目前未配置：勾选后也可能收不到，等管理员配好并打开渠道开关后才会真正送达。邮件按你账号绑定的邮箱发送。</p>
          {loadError && (
            <div className="qz-settings-choice">
              <button type="button" onClick={() => void load()}>重新读取</button>
            </div>
          )}
          {notice && <p>{notice}</p>}
        </>
      )}
    </div>
  );
}
