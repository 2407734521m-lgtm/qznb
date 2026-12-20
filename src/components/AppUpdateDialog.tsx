import { useEffect, useRef, useState } from 'react';
import { useScrollLock } from '../lib/useScrollLock';
import { logAppClick, type AppClickApp } from '../lib/appClicks';
import { DownloadArrowIcon } from './fx6/icons/FreeFxIcons';
import './AppUpdateDialog.css';

export type AppUpdateInfo = {
  app_version_name?: string;
  app_version_code?: string;
  app_update_notes?: string;
  app_apk_url?: string;
  app_force_update?: string;
};

type UpdateBridge = {
  startUpdate: (url: string, force: string, versionName: string) => void;
};

function getUpdateBridge(): UpdateBridge | null {
  const bridge = (window as unknown as { QianzhiUpdate?: UpdateBridge }).QianzhiUpdate;
  return bridge && typeof bridge.startUpdate === 'function' ? bridge : null;
}

// 安卓应用更新：只在应用壳内（UA 带 QianzhiApp / QianzhiAdmin 标识）且后台
// 版本更高时由 App Shell 挂载。两段式：先弹版本卡（说明 + 更新/忽略，强制
// 更新时没有忽略与关闭），点更新后切到全屏下载页（灰底 + 应用图标 + 白卡片
// 进度条，照用户 2026-12-05 给的参考图）。
// 新版壳（主站 1.7+ / 管理版 1.2+）带 QianzhiUpdate 桥：原生全屏页盖在上面
// 显示系统下载器的真百分比，取消/失败由原生页处理并通过 __qzUpdateEvent
// 回报；旧壳没有桥，走下载监听兜底，网页下载页显示不确定进度动画，
// 下载完成后壳仍会自动拉起安装。
// app 区分主站 / 管理版：弹框、点更新、点忽略各记一次（软件点击统计）。
export default function AppUpdateDialog({ currentName, info, onIgnore, app }: {
  currentName: string;
  info: AppUpdateInfo;
  onIgnore: () => void;
  app: AppClickApp;
}) {
  const force = info.app_force_update === 'true';
  const notes = (info.app_update_notes || '').trim() || '修复了一些问题，体验更流畅了。';
  const [phase, setPhase] = useState<'prompt' | 'downloading'>('prompt');
  useScrollLock(true);
  const [showRetry, setShowRetry] = useState(false);
  const retryTimerRef = useRef<number | null>(null);
  const redirectTimerRef = useRef<number | null>(null);
  const shownRef = useRef(false);
  useEffect(() => {
    if (shownRef.current) return;
    shownRef.current = true;
    logAppClick(app, 'update_prompt_shown', 'update_dialog', {
      appVersionName: info.app_version_name,
      appVersionCode: info.app_version_code ? Number(info.app_version_code) : undefined,
    });
  }, [app, info.app_version_name, info.app_version_code]);
  const logIgnored = () => logAppClick(app, 'update_ignored', 'update_dialog', {
    appVersionName: info.app_version_name,
    appVersionCode: info.app_version_code ? Number(info.app_version_code) : undefined,
  });
  // 原生下载页回报：cancelled = 用户在原生页取消/返回，回到版本卡；
  // failed/done 时原生页自己有重试与安装流程，网页保持下载页垫底即可。
  useEffect(() => {
    const w = window as unknown as { __qzUpdateEvent?: (type: string) => void };
    w.__qzUpdateEvent = (type: string) => {
      if (type === 'cancelled') {
        setPhase('prompt');
        setShowRetry(false);
      }
    };
    return () => { delete w.__qzUpdateEvent; };
  }, []);
  useEffect(() => () => {
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    if (redirectTimerRef.current !== null) window.clearTimeout(redirectTimerRef.current);
  }, []);
  // APK 地址来自后台配置，只允许 HTTPS，避免错误或不安全协议触发跳转。
  let updateUrl = '';
  try {
    const parsed = new URL(info.app_apk_url || '', window.location.href);
    if (parsed.protocol === 'https:') updateUrl = parsed.href;
  } catch { /* Invalid update URL: keep the action disabled. */ }
  const startDownload = () => {
    if (!updateUrl) return;
    logAppClick(app, 'update_click', 'update_dialog', {
      appVersionName: info.app_version_name,
      appVersionCode: info.app_version_code ? Number(info.app_version_code) : undefined,
    });
    setPhase('downloading');
    setShowRetry(false);
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    // 旧壳兜底时网页拿不到下载成败：停留太久就给出重新下载入口，避免卡死无路。
    retryTimerRef.current = window.setTimeout(() => setShowRetry(true), 20000);
    const bridge = getUpdateBridge();
    if (bridge) {
      try {
        bridge.startUpdate(updateUrl, force ? '1' : '0', info.app_version_name || '');
        return;
      } catch { /* 桥调用失败就落回下载监听兜底 */ }
    }
    // 先让下载页画出来，再触发下载监听（页面不会真跳转，壳会接住 .apk）。
    // 定时器须记下来：卸载时清掉，否则测试环境拆掉 jsdom 后它再触发，
    // 回调里的 window 已不存在，会报 ReferenceError（PR #1180 CI 实测）。
    redirectTimerRef.current = window.setTimeout(() => { window.location.assign(updateUrl); }, 60);
  };
  if (phase === 'downloading') {
    return (
      <div className="qz-update-download" role="dialog" aria-modal="true" aria-label="正在更新">
        <div className="qz-update-download-main">
          <img className="qz-update-download-icon" src="/logo.svg" alt="" aria-hidden="true" />
          <div className="qz-update-download-card">
            <div className="qz-update-download-title"><DownloadArrowIcon downloading size={18} className="fx6-gap-m" />正在更新</div>
            <div className="qz-update-download-bar" role="progressbar" aria-label="正在下载更新包">
              <div className="qz-update-download-fill" />
            </div>
            <div className="qz-update-download-status" aria-live="polite">正在下载更新包，请稍候…</div>
            <div className="qz-update-download-version">{currentName} → {info.app_version_name || '新版本'}</div>
            {(showRetry || !force) && (
              <div className="qz-update-download-actions">
                {showRetry && (
                  <button type="button" className="qz-update-download-retry" onClick={startDownload}>重新下载</button>
                )}
                {!force && (
                  <button type="button" className="qz-update-download-back" onClick={() => setPhase('prompt')}>先返回</button>
                )}
              </div>
            )}
          </div>
        </div>
        <div className={force ? 'qz-update-download-bottom is-force' : 'qz-update-download-bottom'}>
          {force ? '检测到强制更新，请先完成更新' : '下载完成后会自动打开安装'}
        </div>
      </div>
    );
  }
  return (
    <div className="qz-update-overlay" role="dialog" aria-modal="true" aria-label="版本更新">
      <div className="qz-update-card">
        <div className="qz-update-head">
          <span className="qz-update-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path d="M12 16V5m0 0-4 4m4-4 4 4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V17" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </span>
          <span className="qz-update-title">版本更新</span>
          {!force && <button type="button" className="qz-update-close" aria-label="关闭" onClick={() => { logIgnored(); onIgnore(); }}>×</button>}
        </div>
        <div className="qz-update-versions">{currentName} → {info.app_version_name || '新版本'}{info.app_version_code ? ` · Build ${info.app_version_code}` : ''}</div>
        <div className="qz-update-notes">{notes}</div>
        <div className="qz-update-actions">
          <button type="button" className="qz-update-go" disabled={!updateUrl} onClick={startDownload}>{updateUrl ? '下载并更新' : '更新链接暂不可用'}</button>
          {!force && <button type="button" className="qz-update-skip" onClick={() => { logIgnored(); onIgnore(); }}>忽略</button>}
        </div>
      </div>
    </div>
  );
}
