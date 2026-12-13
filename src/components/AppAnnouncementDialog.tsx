import { useEffect, type MouseEvent as ReactMouseEvent } from 'react';
import './AppAnnouncementDialog.css';
import './BroadcastPopup.css';
import { useScrollLock } from '../lib/useScrollLock';

export type AppAnnouncement = {
  id: number;
  title: string;
  body: string;
  created_at: string;
  visual_style?: string;
  image_url?: string | null;
  action_url?: string | null;
  action_label?: string;
};

// 与 BroadcastPopup 同一套 visual_style 白名单与 bc-card--<style> class 名。
const VISUAL_STYLES: ReadonlySet<string> = new Set([
  'standard', 'highlight', 'compact', 'update', 'hero', 'urgent', 'celebration', 'glass',
]);

function styleClass(a: AppAnnouncement): string {
  return a.visual_style && VISUAL_STYLES.has(a.visual_style) ? a.visual_style : 'standard';
}

// action_url 只允许站内路径（/ 开头、非 //），其余一律不渲染跳转按钮。
function safeActionUrl(a: AppAnnouncement): string {
  if (!a.action_url) return '';
  return a.action_url.startsWith('/') && !a.action_url.startsWith('//') ? a.action_url : '';
}

// 软件公告：卡片结构与 BroadcastPopup 共用一套（bc-overlay / bc-card /
// bc-scroll / bc-foot），按 visual_style 渲染；title/body/starts_at/expires_at
// 由后端 RPC 控，前端只渲染传入的 announcement 对象。
export default function AppAnnouncementDialog({
  announcement,
  onDismiss,
}: {
  announcement: AppAnnouncement;
  onDismiss: (id: number) => void;
}) {
  useScrollLock(true);
  const style = styleClass(announcement);
  const actionUrl = safeActionUrl(announcement);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onDismiss(announcement.id); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [announcement.id, onDismiss]);
  function onOverlayClick(e: ReactMouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget) onDismiss(announcement.id);
  }
  return (
    <div className="bc-overlay" role="presentation" onClick={onOverlayClick}>
      <section className={`bc-card bc-card--${style}`} role="dialog" aria-modal="true" aria-labelledby="qz-app-notice-title">
        <div className="bc-scroll">
          {announcement.image_url && (
            <div className="bc-hero">
              <img src={announcement.image_url} alt="" loading="lazy" />
              <span className="bc-hero-cap">CLASS MEMORY</span>
            </div>
          )}
          <div className="qz-app-notice-kicker"><span /> 软件公告</div>
          <h2 id="qz-app-notice-title" className="bc-title">{announcement.title}</h2>
          <div className="qz-app-notice-body">{announcement.body}</div>
          <div className="qz-app-notice-time">{new Date(announcement.created_at).toLocaleString()}</div>
        </div>
        <div className="bc-foot">
          <div className="bc-actions">
            {actionUrl && (
              <button
                type="button"
                className="bc-primary"
                onClick={() => { onDismiss(announcement.id); window.location.assign(actionUrl); }}
              >
                {announcement.action_label?.trim() || '查看详情'}
                <span className="bc-btn-chev" aria-hidden="true">›</span>
              </button>
            )}
            <button type="button" className={actionUrl ? 'bc-ghost' : 'bc-primary'} onClick={() => onDismiss(announcement.id)}>
              我知道了
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
