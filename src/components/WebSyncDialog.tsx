import { useEffect, useState } from 'react';
import './AppUpdateDialog.css';

// 明显更新/必须同步弹窗：与 APK 更新框同款样式，主按钮暖橙渐变。
// 点「立即同步」调壳桥下载新网页文件，同步完成壳回报 __qzSyncEvent('done') 后刷新生效；
// breaking 不可稍后/关闭。
export default function WebSyncDialog({ notes, forced, onSync, onLater }: {
  notes: string;
  forced: boolean;
  onSync: () => void;
  onLater: () => void;
}) {
  const [syncing, setSyncing] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const w = window as unknown as { __qzSyncEvent?: (type: string) => void };
    w.__qzSyncEvent = (type: string) => {
      if (type === 'done') window.location.reload();
      if (type === 'failed') { setSyncing(false); setFailed(true); }
    };
    return () => { delete w.__qzSyncEvent; };
  }, []);
  return (
    <div className="qz-update-overlay" role="dialog" aria-modal="true" aria-label="网站更新同步">
      <div className="qz-update-card">
        <div className="qz-update-head">
          <span className="qz-update-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="qz-update-title">{forced ? '需要同步更新' : '网站有明显更新'}</span>
          {!forced && <button type="button" className="qz-update-close" aria-label="关闭" onClick={onLater}>×</button>}
        </div>
        <div className="qz-update-notes">
          {notes || '网站界面有明显更新，同步后在 App 里就能看到新版，不用重装软件。'}
          {failed ? '\n同步失败，检查网络后再试一次。' : ''}
        </div>
        <div className="qz-update-actions">
          <button
            type="button"
            className="qz-update-go"
            disabled={syncing}
            onClick={() => { setSyncing(true); setFailed(false); onSync(); }}
          >{syncing ? '正在同步…' : '立即同步'}</button>
          {!forced && <button type="button" className="qz-update-skip" onClick={onLater}>稍后</button>}
        </div>
      </div>
    </div>
  );
}
