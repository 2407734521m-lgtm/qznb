// 网站更新同步到 App（用户 2026-12-12 定规）：
// 内容数据直接同步不弹窗；小修静默同步下次打开生效；明显更新弹窗可稍后；
// 登录/接口不兼容必须同步不可跳过；软件本身变更走 APK 更新弹窗（AppUpdateDialog）。
// 标记文件由部署脚本生成：/app/web-version.json { build, level, notes }，
// level: minor（默认小修）| major（明显更新）| breaking（必须同步）。
export type WebUpdateLevel = 'minor' | 'major' | 'breaking';
export type WebVersionInfo = { build: string; level: WebUpdateLevel; notes?: string };

export type WebSyncDecision = 'none' | 'silent' | 'prompt' | 'forced';

export function decideWebSync(localBuild: string | null, remote: WebVersionInfo | null): WebSyncDecision {
  if (!localBuild || !remote || !remote.build || remote.build === localBuild) return 'none';
  if (remote.level === 'breaking') return 'forced';
  if (remote.level === 'major') return 'prompt';
  return 'silent';
}

type SyncBridge = { syncWeb: (build: string, manifestUrl: string, baseUrl: string) => void; syncedBuild: () => string };

export const WEB_MANIFEST_URL = 'https://qianzhi.pw/app/web-manifest.json';
export const WEB_BASE_URL = 'https://qianzhi.pw';

export function getSyncBridge(): SyncBridge | null {
  const bridge = (window as unknown as { QianzhiSync?: SyncBridge }).QianzhiSync;
  return bridge && typeof bridge.syncWeb === 'function' ? bridge : null;
}

// 本地打包版本：assets/www/web-build.json（部署脚本写入 dist，同步后壳优先读同步目录）。
export async function fetchLocalWebBuild(): Promise<string | null> {
  try {
    const res = await fetch('/web-build.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.build === 'string' ? data.build : null;
  } catch { return null; }
}

// 线上标记：/app/ 不打包进 App，请求走网络拿最新。
export async function fetchRemoteWebVersion(): Promise<WebVersionInfo | null> {
  try {
    const res = await fetch('https://qianzhi.pw/app/web-version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (typeof data?.build !== 'string') return null;
    const level: WebUpdateLevel = data.level === 'major' || data.level === 'breaking' ? data.level : 'minor';
    return { build: data.build, level, notes: typeof data.notes === 'string' ? data.notes : '' };
  } catch { return null; }
}
