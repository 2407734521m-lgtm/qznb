import { describe, expect, it } from 'vitest';
import {
  buildAppEntries,
  detectCurrentApp,
  detectMusicApp,
  detectMusicDlApp,
  evaluateUpdate,
  mergeRpcUpdate,
  parseAppDownloadsRpc,
  parseMusicDlVersion,
  parseMusicVersion,
  safeHttpsUrl,
} from '../appDownloads';

const ANDROID_WEB_UA = 'Mozilla/5.0 (Linux; Android 14; V2220A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const MAIN_APP_UA = 'Mozilla/5.0 (Linux; Android 14; V2220A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 QianzhiApp/1.7 (12)';
const OLD_SHELL_UA = 'Mozilla/5.0 (Linux; Android 13; V2220A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/110.0.0.0 Mobile Safari/537.36';
const WECHAT_UA = 'Mozilla/5.0 (Linux; Android 14; V2220A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.40';
const ADMIN_APP_UA = 'Mozilla/5.0 (Linux; Android 14; V2220A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 QianzhiAdmin/1.2 (3)';
const MUSICDL_UA = 'Mozilla/5.0 (Linux; Android 14; V2220A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 QianzhiMusicDL/1.2.2 (5)';
const MUSIC_UA = 'Mozilla/5.0 (Linux; Android 14; V2220A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 QianzhiMusic/1.0 (1)';

describe('detectCurrentApp', () => {
  it('浏览器里打开认不出 App，全部走下载', () => {
    expect(detectCurrentApp(ANDROID_WEB_UA)).toBeNull();
  });

  it('主站 App 壳带版本名与序号', () => {
    expect(detectCurrentApp(MAIN_APP_UA)).toEqual({ id: 'main', name: '1.7', code: 12 });
  });

  it('1.0 旧壳按 wv 记号认成主站 1.0，微信内置浏览器不误认', () => {
    expect(detectCurrentApp(OLD_SHELL_UA)).toEqual({ id: 'main', name: '1.0', code: 1 });
    expect(detectCurrentApp(WECHAT_UA)).toBeNull();
  });

  it('管理版与音乐下载各认各的标记', () => {
    expect(detectCurrentApp(ADMIN_APP_UA)).toEqual({ id: 'admin', name: '1.2', code: 3 });
    expect(detectCurrentApp(MUSICDL_UA)).toEqual({ id: 'musicdl', name: '1.2.2', code: 5 });
    expect(detectMusicDlApp(ANDROID_WEB_UA)).toBeNull();
  });

  it('千栀音乐壳认 QianzhiMusic 标记，不被主站 1.0 兜底误认', () => {
    expect(detectCurrentApp(MUSIC_UA)).toEqual({ id: 'music', name: '1.0', code: 1 });
    expect(detectMusicApp(MUSIC_UA)).toEqual({ name: '1.0', code: 1 });
    expect(detectMusicApp(ANDROID_WEB_UA)).toBeNull();
  });
});

describe('safeHttpsUrl', () => {
  it('只放行 https', () => {
    expect(safeHttpsUrl('https://qianzhi.pw/app/a.apk')).toBe('https://qianzhi.pw/app/a.apk');
    expect(safeHttpsUrl('http://qianzhi.pw/app/a.apk')).toBe('');
    expect(safeHttpsUrl('javascript:alert(1)')).toBe('');
    expect(safeHttpsUrl('')).toBe('');
    expect(safeHttpsUrl(undefined)).toBe('');
  });
});

describe('buildAppEntries', () => {
  const settings = {
    app_version_name: '1.7',
    app_version_code: '12',
    app_apk_url: 'https://qianzhi.pw/app/qingchun-dangan.apk',
    app_update_notes: '修了几个小问题',
    app_force_update: 'false',
    app_min_code: '0',
    admin_app_version_name: '1.2',
    admin_app_version_code: '3',
    admin_app_apk_url: 'https://qianzhi.pw/app/qingchun-dangan-admin.apk',
    admin_app_update_notes: '',
    admin_app_force_update: 'false',
    admin_app_min_code: '0',
  };

  it('网页端：普通成员看到主站、音乐下载与千栀音乐，按钮走下载', () => {
    const entries = buildAppEntries({ settings, musicdl: { versionName: '1.2.2', versionCode: 5, apkUrl: 'https://qianzhi.pw/app/qianzhi-musicdl.apk', notes: '' }, music: { versionName: '1.0', versionCode: 1, apkUrl: 'https://qianzhi.pw/app/qianzhi-music.apk', notes: '' }, current: null, role: 'member' });
    expect(entries.map(e => e.id)).toEqual(['main', 'musicdl', 'music']);
    expect(entries[0].latestName).toBe('1.7');
    expect(entries[0].latestCode).toBe(12);
    expect(entries[0].isCurrent).toBe(false);
    expect(entries[1].latestCode).toBe(5);
    expect(entries[2].latestCode).toBe(1);
    expect(entries[2].apkUrl).toBe('https://qianzhi.pw/app/qianzhi-music.apk');
  });

  it('App 内：当前 App 标记 isCurrent 并带当前版本', () => {
    const entries = buildAppEntries({ settings, current: { id: 'main', name: '1.6', code: 11 }, role: 'member' });
    expect(entries[0].isCurrent).toBe(true);
    expect(entries[0].currentName).toBe('1.6');
    expect(entries[0].currentCode).toBe(11);
    expect(entries[1].isCurrent).toBe(false);
  });

  it('管理员角色能看到管理版；配置缺失时回退固定下载地址', () => {
    const entries = buildAppEntries({ settings: {}, current: null, role: 'super_admin' });
    expect(entries.map(e => e.id)).toEqual(['main', 'musicdl', 'music', 'admin']);
    expect(entries[0].apkUrl).toBe('https://qianzhi.pw/app/qingchun-dangan.apk');
    expect(entries[3].apkUrl).toBe('https://qianzhi.pw/app/qingchun-dangan-admin.apk');
    expect(entries[0].latestCode).toBe(0);
  });

  it('正用管理版打开时普通角色也显示管理版条目', () => {
    const entries = buildAppEntries({ settings, current: { id: 'admin', name: '1.2', code: 3 }, role: 'member' });
    expect(entries.map(e => e.id)).toContain('admin');
  });
});

describe('evaluateUpdate', () => {
  it('同版或回滚是已最新', () => {
    expect(evaluateUpdate({ currentCode: 12, latestCode: 12, force: false, minCode: 0 })).toBe('latest');
    expect(evaluateUpdate({ currentCode: 12, latestCode: 0, force: false, minCode: 0 })).toBe('latest');
  });

  it('有新版走 update，force 标记或低于最低序号走 force', () => {
    expect(evaluateUpdate({ currentCode: 11, latestCode: 12, force: false, minCode: 0 })).toBe('update');
    expect(evaluateUpdate({ currentCode: 11, latestCode: 12, force: true, minCode: 0 })).toBe('force');
    expect(evaluateUpdate({ currentCode: 9, latestCode: 12, force: false, minCode: 10 })).toBe('force');
  });
});

describe('parseAppDownloadsRpc', () => {
  it('解析 RPC 返回的版本键与管理员标记', () => {
    const parsed = parseAppDownloadsRpc({
      app_version_name: '1.7', app_version_code: '8', app_apk_url: 'https://qianzhi.pw/app/qingchun-dangan.apk',
      admin_app_version_name: '1.2', is_admin: true, unrelated: 'x',
    });
    expect(parsed?.isAdmin).toBe(true);
    expect(parsed?.settings.app_version_name).toBe('1.7');
    expect(parsed?.settings.admin_app_version_name).toBe('1.2');
    expect(parsed?.settings.unrelated).toBeUndefined();
  });

  it('空返回与非对象回退直读', () => {
    expect(parseAppDownloadsRpc(null)).toBeNull();
    expect(parseAppDownloadsRpc({})).toBeNull();
    expect(parseAppDownloadsRpc('nope')).toBeNull();
  });
});

describe('parseMusicDlVersion / parseMusicVersion / mergeRpcUpdate', () => {
  it('版本文件校验', () => {
    expect(parseMusicDlVersion({ versionName: '1.2.2', versionCode: 5, apkUrl: 'https://qianzhi.pw/app/qianzhi-musicdl.apk', notes: 'n' }))
      .toEqual({ versionName: '1.2.2', versionCode: 5, apkUrl: 'https://qianzhi.pw/app/qianzhi-musicdl.apk', notes: 'n' });
    expect(parseMusicDlVersion({ versionCode: '5', apkUrl: 'https://x' })).toBeNull();
    expect(parseMusicDlVersion(null)).toBeNull();
  });

  it('千栀音乐版本文件与音乐下载同款校验', () => {
    expect(parseMusicVersion({ versionName: '1.0', versionCode: 1, apkUrl: 'https://qianzhi.pw/app/qianzhi-music.apk', notes: 'n' }))
      .toEqual({ versionName: '1.0', versionCode: 1, apkUrl: 'https://qianzhi.pw/app/qianzhi-music.apk', notes: 'n' });
    expect(parseMusicVersion({ versionCode: 1, apkUrl: 'http://qianzhi.pw/app/qianzhi-music.apk' })).toBeNull();
    expect(parseMusicVersion(null)).toBeNull();
  });

  it('RPC 返回覆盖条目版本，空返回不改条目', () => {
    const [main] = buildAppEntries({ settings: {}, current: { id: 'main', name: '1.6', code: 11 }, role: 'member' });
    const merged = mergeRpcUpdate(main, { app_version_name: '1.7', app_version_code: '12', app_apk_url: 'https://qianzhi.pw/app/qingchun-dangan.apk', app_update_notes: '新版说明', app_force_update: 'true', app_min_code: '10' });
    expect(merged.latestName).toBe('1.7');
    expect(merged.latestCode).toBe(12);
    expect(merged.force).toBe(true);
    expect(merged.minCode).toBe(10);
    expect(mergeRpcUpdate(main, null)).toBe(main);
  });
});
