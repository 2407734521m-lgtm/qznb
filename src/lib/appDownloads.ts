// 设置页「App 下载与更新」的数据层：网页端给下载按钮，App 内给检查更新。
//
// 规则（用户定）：所有 App 的下载统一放在设置里；在浏览器打开本站时按钮是
// 「下载 App」，已经在某个 App 里打开本站（壳 UA 带标识）时，那个 App 的
// 按钮变成「检查更新」，点它走该 App 已有的更新通道比对版本。
//
// 版本数据来源：
//  - 主站 / 管理版：后台「应用管理」写 site_settings 的 app_* / admin_app_*
//    键。site_settings 的 SELECT 策略只放行管理员会话与标题键，普通成员
//    直读不到版本键，设置页经 public_app_downloads() 读取（仅已入班成员，
//    管理版字段仅管理员角色）；RPC 无数据时回退直读。手动检查更新时优先
//    走 public_app_update() / public_admin_app_update() 这条既有更新通道，
//    读不到再用已加载的版本值比对。
//  - 千栀音乐下载：/app/musicdl-version.json 版本文件（与它自己的更新
//    检查同一份）。
// 安装包地址只接受 HTTPS；配置缺失时回退到随站发布的固定地址
// （public/app/ 下的三个 APK），回退地址同样过 HTTPS 校验。

import { detectInstalledAdminApp, detectInstalledApp, isBelowMinCode, isNewerAppCode } from './installedApp';
import { isSiteAdmin } from './roles';

export type AppDownloadId = 'main' | 'admin' | 'musicdl' | 'music';

export interface CurrentApp {
  id: AppDownloadId;
  name: string;
  code: number;
}

export interface AppEntry {
  id: AppDownloadId;
  name: string;
  description: string;
  /** 后台配置的最新版本号（展示用），读不到时为空串。 */
  latestName: string;
  /** 后台配置的最新版本序号（比对用），读不到时为 0。 */
  latestCode: number;
  /** HTTPS 校验后的安装包地址，空串表示暂不可下载。 */
  apkUrl: string;
  notes: string;
  force: boolean;
  minCode: number;
  /** 当前正用这个 App 打开本站。 */
  isCurrent: boolean;
  currentName: string;
  currentCode: number;
}

export interface MusicDlVersion {
  versionName: string;
  versionCode: number;
  apkUrl: string;
  notes: string;
}

/** 千栀音乐（音乐站壳）版本文件：与音乐下载同款四字段。 */
export type MusicVersion = MusicDlVersion;

export const MUSICDL_VERSION_URL = 'https://qianzhi.pw/app/musicdl-version.json';

export const MUSIC_VERSION_URL = 'https://qianzhi.pw/app/music-version.json';

export const FALLBACK_APK_URLS: Record<AppDownloadId, string> = {
  main: 'https://qianzhi.pw/app/qingchun-dangan.apk',
  admin: 'https://qianzhi.pw/app/qingchun-dangan-admin.apk',
  musicdl: 'https://qianzhi.pw/app/qianzhi-musicdl.apk',
  music: 'https://qianzhi.pw/app/qianzhi-music.apk',
};

export const APP_SETTINGS_KEYS = [
  'app_version_name', 'app_version_code', 'app_apk_url', 'app_update_notes', 'app_force_update', 'app_min_code',
  'admin_app_version_name', 'admin_app_version_code', 'admin_app_apk_url', 'admin_app_update_notes', 'admin_app_force_update', 'admin_app_min_code',
];

/** 音乐下载壳的 UA 标识：QianzhiMusicDL/版本名 (序号)，与壳源码一致。 */
export function detectMusicDlApp(ua: string): { name: string; code: number } | null {
  const m = ua.match(/QianzhiMusicDL\/([0-9.]+) \((\d+)\)/);
  if (m) return { name: m[1], code: Number(m[2]) };
  if (ua.includes('QianzhiMusicDL/')) {
    const nameM = ua.match(/QianzhiMusicDL\/([0-9.]+)/);
    return { name: nameM ? nameM[1] : '1.0', code: 1 };
  }
  return null;
}

/** 千栀音乐壳的 UA 标识：QianzhiMusic/版本名 (序号)，与壳源码一致。 */
export function detectMusicApp(ua: string): { name: string; code: number } | null {
  const m = ua.match(/QianzhiMusic\/([0-9.]+) \((\d+)\)/);
  if (m) return { name: m[1], code: Number(m[2]) };
  if (ua.includes('QianzhiMusic/')) {
    const nameM = ua.match(/QianzhiMusic\/([0-9.]+)/);
    return { name: nameM ? nameM[1] : '1.0', code: 1 };
  }
  return null;
}

/**
 * 认出当前在哪个 App 里打开本站；返回 null 表示在浏览器里，全部显示下载。
 * 管理版壳不带学生版标识，先认管理版再认学生版，避免误认。
 */
export function detectCurrentApp(ua: string = navigator.userAgent): CurrentApp | null {
  const admin = detectInstalledAdminApp(ua);
  if (admin) return { id: 'admin', name: admin.name, code: admin.code };
  // 音乐下载的 UA 也带系统 WebView 的「; wv)」记号，必须先认它的专属标记，
  // 否则会被学生版的 1.0 旧壳兜底误认成主站 App。
  const musicdl = detectMusicDlApp(ua);
  if (musicdl) return { id: 'musicdl', name: musicdl.name, code: musicdl.code };
  // 千栀音乐壳同样带「; wv)」记号，先认专属标记再认主站兜底。
  const music = detectMusicApp(ua);
  if (music) return { id: 'music', name: music.name, code: music.code };
  const main = detectInstalledApp(ua);
  if (main) return { id: 'main', name: main.name, code: main.code };
  return null;
}

/** 只放行 HTTPS 地址，与 AppUpdateDialog 的校验口径一致。 */
export function safeHttpsUrl(raw: string | undefined | null, base?: string): string {
  const value = (raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value, base);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function toCode(raw: string | undefined): number {
  const n = Number((raw || '').trim());
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

export function parseMusicDlVersion(value: unknown): MusicDlVersion | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.versionCode !== 'number' || !Number.isFinite(v.versionCode)) return null;
  const apkUrl = safeHttpsUrl(typeof v.apkUrl === 'string' ? v.apkUrl : '');
  if (!apkUrl) return null;
  return {
    versionName: typeof v.versionName === 'string' ? v.versionName : '',
    versionCode: Math.trunc(v.versionCode),
    apkUrl,
    notes: typeof v.notes === 'string' ? v.notes : '',
  };
}

export async function fetchMusicDlVersion(fetchImpl: typeof fetch = fetch): Promise<MusicDlVersion | null> {
  const res = await fetchImpl(MUSICDL_VERSION_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error(`版本文件请求失败 (${res.status})`);
  const parsed = parseMusicDlVersion(await res.json());
  if (!parsed) throw new Error('版本文件格式不对');
  return parsed;
}

/** 千栀音乐版本文件：与音乐下载同款四字段、同一校验。 */
export function parseMusicVersion(value: unknown): MusicVersion | null {
  return parseMusicDlVersion(value);
}

export async function fetchMusicVersion(fetchImpl: typeof fetch = fetch): Promise<MusicVersion | null> {
  const res = await fetchImpl(MUSIC_VERSION_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error(`版本文件请求失败 (${res.status})`);
  const parsed = parseMusicVersion(await res.json());
  if (!parsed) throw new Error('版本文件格式不对');
  return parsed;
}

function entryFromSettings(
  id: 'main' | 'admin',
  name: string,
  description: string,
  settings: Record<string, string>,
  current: CurrentApp | null,
  base?: string,
): AppEntry {
  const prefix = id === 'main' ? 'app_' : 'admin_app_';
  const apkUrl = safeHttpsUrl(settings[prefix + 'apk_url'], base) || safeHttpsUrl(FALLBACK_APK_URLS[id]);
  return {
    id,
    name,
    description,
    latestName: (settings[prefix + 'version_name'] || '').trim(),
    latestCode: toCode(settings[prefix + 'version_code']),
    apkUrl,
    notes: (settings[prefix + 'update_notes'] || '').trim(),
    force: settings[prefix + 'force_update'] === 'true',
    minCode: toCode(settings[prefix + 'min_code']),
    isCurrent: current?.id === id,
    currentName: current?.id === id ? current.name : '',
    currentCode: current?.id === id ? current.code : 0,
  };
}

/**
 * 组装设置页要展示的 App 列表。管理版只对管理员角色（或正用管理版打开
 * 本站时）展示，普通成员的设置里不放用不上的管理包。
 */
export function buildAppEntries(input: {
  settings?: Record<string, string>;
  musicdl?: MusicDlVersion | null;
  music?: MusicVersion | null;
  current?: CurrentApp | null;
  role?: string;
  base?: string;
}): AppEntry[] {
  const settings = input.settings ?? {};
  const current = input.current ?? null;
  const entries: AppEntry[] = [
    entryFromSettings('main', 'Class Memory（主站 App）', '班级档案主站，动态、表白墙、私聊都在里面。', settings, current, input.base),
  ];
  entries.push({
    id: 'musicdl',
    name: '千栀音乐下载',
    description: '下载网易云音乐到手机，支持 NCM 转 MP3。',
    latestName: input.musicdl?.versionName ?? '',
    latestCode: input.musicdl?.versionCode ?? 0,
    apkUrl: input.musicdl?.apkUrl || safeHttpsUrl(FALLBACK_APK_URLS.musicdl),
    notes: input.musicdl?.notes ?? '',
    force: false,
    minCode: 0,
    isCurrent: current?.id === 'musicdl',
    currentName: current?.id === 'musicdl' ? current.name : '',
    currentCode: current?.id === 'musicdl' ? current.code : 0,
  });
  entries.push({
    id: 'music',
    name: '千栀音乐',
    description: '音乐站 App，搜歌、播放、歌词、扫码登录都在里面。',
    latestName: input.music?.versionName ?? '',
    latestCode: input.music?.versionCode ?? 0,
    apkUrl: input.music?.apkUrl || safeHttpsUrl(FALLBACK_APK_URLS.music),
    notes: input.music?.notes ?? '',
    force: false,
    minCode: 0,
    isCurrent: current?.id === 'music',
    currentName: current?.id === 'music' ? current.name : '',
    currentCode: current?.id === 'music' ? current.code : 0,
  });
  const isAdminRole = isSiteAdmin(input.role);
  if (isAdminRole || current?.id === 'admin') {
    entries.push(entryFromSettings('admin', '青春管理（管理版 App）', '管理后台 App，审核、广播、成员管理都在里面。', settings, current, input.base));
  }
  return entries;
}

export type UpdateVerdict = 'latest' | 'update' | 'force';

/** 手动检查更新的结论：没新版 / 有新版 / 强制更新（force 标记或低于最低序号）。 */
export function evaluateUpdate(entry: Pick<AppEntry, 'currentCode' | 'latestCode' | 'force' | 'minCode'>): UpdateVerdict {
  if (!isNewerAppCode(entry.currentCode, entry.latestCode)) return 'latest';
  if (entry.force || isBelowMinCode(entry.currentCode, entry.minCode)) return 'force';
  return 'update';
}

export interface AppDownloadsRpcData {
  settings: Record<string, string>;
  isAdmin: boolean;
}

/**
 * public_app_downloads() 的返回解析：字段名与 site_settings 的 app_* /
 * admin_app_* 键一致，is_admin 表示调用者是管理员角色（管理版字段仅
 * 管理员可读）。返回 null 表示 RPC 无数据，调用方回退直读。
 */
export function parseAppDownloadsRpc(data: unknown): AppDownloadsRpcData | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const settings: Record<string, string> = {};
  for (const key of APP_SETTINGS_KEYS) {
    if (typeof d[key] === 'string') settings[key] = d[key] as string;
  }
  if (!Object.keys(settings).length) return null;
  return { settings, isAdmin: d.is_admin === true };
}

/** 更新通道 RPC 返回的版本字段并入条目（RPC 字段名与 AppUpdateInfo 一致）。 */
export function mergeRpcUpdate(entry: AppEntry, data: unknown): AppEntry {
  if (!data || typeof data !== 'object') return entry;
  const d = data as Record<string, unknown>;
  const str = (key: string) => (typeof d[key] === 'string' ? (d[key] as string) : '');
  const apkUrl = safeHttpsUrl(str('app_apk_url')) || entry.apkUrl;
  return {
    ...entry,
    latestName: str('app_version_name').trim() || entry.latestName,
    latestCode: toCode(str('app_version_code')) || entry.latestCode,
    apkUrl,
    notes: str('app_update_notes').trim() || entry.notes,
    force: str('app_force_update') === 'true',
    minCode: toCode(str('app_min_code')),
  };
}
