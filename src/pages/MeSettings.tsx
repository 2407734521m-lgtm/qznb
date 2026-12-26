import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { alertDialog, confirmDialog } from '../lib/dialog';
import FeedbackModal from '../components/FeedbackModal';
import IslandAlignOverlay from '../components/IslandAlignOverlay';
import SettingIcon, { SETTING_ICON_TONES, type SettingIconName } from '../components/SettingIcon';
import SponsorModal from '../components/SponsorModal';
import ElasticSlider from '../components/fx/ElasticSlider';
import { RangeSlider } from '../components/liquid-glass/controls/RangeSlider';
import { useUserPreferences } from '../lib/useUserPreferences';
import { applyFontSize, readFontSize, type FontSize } from '../lib/fontSize';
import { DEFAULT_ISLAND_PREFERENCE } from '../lib/userPreferences';
import { ISLAND_TRACK_EVENT, readIslandLastTrack, type IslandLastTrack } from '../lib/islandLastTrack';
import { islandPreviewSensorWidth } from '../lib/island/qianzhi-metrics';
import Disclosure from '../components/fx3/Disclosure';
import GlassPanelPro from '../components/fx5/GlassPanelPro';
import { GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger } from '../components/liquid-glass/glass-accordion';
import GlassSwitch from '../components/glass/GlassSwitch';
import DgSegmentedCapsule from '../components/dg/DgSegmentedCapsule';
import { disclosureChevronDeg, toggleDisclosureKey } from '../components/fx3/fx3ControlsHelpers';
import { supabase } from '../lib/supabase';
import { fetchMyFeed } from '../lib/myFeed';
import {
  APP_SETTINGS_KEYS,
  buildAppEntries,
  detectCurrentApp,
  evaluateUpdate,
  fetchMusicDlVersion,
  mergeRpcUpdate,
  parseAppDownloadsRpc,
  type AppDownloadId,
  type AppEntry,
} from '../lib/appDownloads';
import { isInApp } from '../lib/installedApp';

type PanelKey = 'font' | 'search' | 'chat' | 'island' | 'apps' | 'appearance' | 'storage' | 'about';
// 392 GlassPanelPro 光泽呼应序号：按面板在设置页的出现顺序（灵动岛→私聊→字体→搜索→应用）。
const PANEL_ORDER: PanelKey[] = ['appearance', 'island', 'chat', 'font', 'search', 'apps', 'storage', 'about'];

type AppCheckState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'latest'; version: string }
  | { status: 'update'; version: string; notes: string }
  | { status: 'force'; version: string; notes: string }
  | { status: 'error'; text: string };
type IconName = SettingIconName;

function readSearchHistory(uid: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('qznb_search_history_v2:' + uid) || '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 6) : [];
  } catch { return []; }
}

type SettingRow = { icon: IconName; label: string; panel?: PanelKey; path?: string; action?: 'feedback' | 'sponsor' | 'profile' | 'export'; value?: string; searchTerms?: string };
const GROUPS: { title: string; rows: SettingRow[] }[] = [
  { title: '账号', rows: [
    { icon: 'account', label: '账号与安全', path: '/me/account', searchTerms: '邮箱 密码 登录' },
    { icon: 'device', label: '登录设备管理', path: '/me/settings/devices', searchTerms: '设备 会话 退出登录' },
    { icon: 'account', label: '我的主页', action: 'profile', searchTerms: '个人主页 名片 别人看到的样子' },
    { icon: 'settings', label: '编辑资料', path: '/me/edit?sec=base', searchTerms: '昵称 签名 兴趣爱好 修改资料' },
  ]},
  { title: '隐私与安全', rows: [
    { icon: 'lock', label: '隐私设置', path: '/me/settings/privacy', searchTerms: '姓名 年龄 头像 联系方式 社交资料 公开范围 表白墙匿名' },
  ]},
  { title: '通用', rows: [
    { icon: 'settings', label: '通用设置', path: '/me/settings/general', searchTerms: '动画 动效 页面体验' },
    { icon: 'device', label: '灵动岛', panel: 'island', searchTerms: '动态胶囊 灵动岛 位置 水平 垂直 宽度 高度 尺寸' },
    { icon: 'bell', label: '通知设置', path: '/me/settings/notifications', searchTerms: '评论 点赞 留言 公告 表白墙 管理员私信 纪律处理 提醒 免打扰' },
    { icon: 'chat', label: '私聊与已读回执', panel: 'chat', searchTerms: '聊天 私聊 已读 回执 隐私' },
    { icon: 'wallpaper', label: '主页主题与壁纸', path: '/me/edit?sec=look', searchTerms: '动态壁纸 背景 颜色 布局 主页装扮' },
    { icon: 'palette', label: '外观', panel: 'appearance', searchTerms: '深色 浅色 黑暗模式 跟随系统 主题 颜色' },
    { icon: 'font', label: '字体大小', panel: 'font', searchTerms: '字号 显示 阅读' },
  ]},
  { title: '内容与记录', rows: [
    { icon: 'content', label: '我的内容管理', path: '/me/content', searchTerms: '动态 照片 评论 投稿 收藏' },
    { icon: 'history', label: '最近搜索记录', panel: 'search', searchTerms: '清除 搜索历史 记录' },
    { icon: 'content', label: '我的相册', path: '/albums', searchTerms: '照片 影像 分类' },
    { icon: 'play', label: '活动', path: '/events', searchTerms: '近期活动 安排 报名' },
    { icon: 'history', label: '内容日历', path: '/calendar', searchTerms: '日期 回看 动态 公告' },
    { icon: 'palette', label: '热门特效', path: '/hot', searchTerms: '互动效果 特效 好玩' },
    { icon: 'chat', label: '我的留言', path: '/me/greetings', searchTerms: '留言 收到 问候' },
    { icon: 'palette', label: '我的收藏', path: '/me/favorites', searchTerms: '收藏 同学 帖子 喜欢' },
    { icon: 'lock', label: '黑名单', path: '/friends?tab=blocked', searchTerms: '拉黑 屏蔽 黑名单 解除' },
    { icon: 'chat', label: '聊天草稿', path: '/friends', searchTerms: '草稿 未发送 私聊' },
  ]},
  { title: '应用', rows: [
    { icon: 'download', label: 'App 下载与更新', panel: 'apps', searchTerms: '下载 app 软件 安卓 apk 安装 更新 检查更新 版本 主站 管理版 音乐下载' },
    { icon: 'device', label: '存储与缓存', panel: 'storage', searchTerms: '缓存 存储 空间 清理 占用' },
    { icon: 'content', label: '我的数据导出', action: 'export', searchTerms: '导出 数据 下载 备份 我的资料' },
    { icon: 'help', label: '关于 Class Memory', panel: 'about', searchTerms: '关于 版本 检查更新 介绍' },
  ]},
  { title: '帮助与支持', rows: [
    { icon: 'help', label: '问题反馈', action: 'feedback', searchTerms: '联系开发者 帮助 建议 bug' },
    { icon: 'content', label: '我的反馈进度', path: '/me/feedback', searchTerms: '反馈 回复 处理状态' },
    { icon: 'help', label: '赞助网站', action: 'sponsor', searchTerms: '赞助 支持 维护 捐赠' },
  ]},
];

export default function MeSettings() {
  const nav = useNavigate();
  const { session } = useAuth();
  const uid = session!.user.id;
  const { prefs, setPrefs } = useUserPreferences(uid);
  const [aligning, setAligning] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [sponsorOpen, setSponsorOpen] = useState(false);
  const [searchHistory, setSearchHistory] = useState<string[]>(() => readSearchHistory(uid));
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<PanelKey | null>(null);
  const islandStageRef = useRef<HTMLDivElement | null>(null);
  // ElasticSlider 预览只写预览药丸 DOM 与数值标签；useUserPreferences 每
  // setPrefs 即写 localStorage，故拖动中不调 setPrefs，松手提交才落盘。
  // 设置打开时真岛 chrome 本就隐藏（data-qz-island-settings-open），
  // 预览药丸即唯一预览面，拖动观感不变。
  const islandPreviewRef = useRef<HTMLSpanElement | null>(null);
  const islandPreviewGapRef = useRef<HTMLSpanElement | null>(null);
  // F1：预览空档宽度与真岛同公式，见 islandPreviewSensorWidth
  //（src/lib/island/qianzhi-metrics.ts，默认宽 104 时为 28px）。
  const islandValsRef = useRef({ offsetX: prefs.island.offsetX, offsetY: prefs.island.offsetY, width: prefs.island.width, height: prefs.island.height });
  islandValsRef.current = { offsetX: prefs.island.offsetX, offsetY: prefs.island.offsetY, width: prefs.island.width, height: prefs.island.height };
  const islandLabelRefs = {
    offsetX: useRef<HTMLElement | null>(null),
    offsetY: useRef<HTMLElement | null>(null),
    width: useRef<HTMLElement | null>(null),
    height: useRef<HTMLElement | null>(null),
  };
  const applyIslandPreview = () => {
    const el = islandPreviewRef.current;
    if (!el) return;
    const v = islandValsRef.current;
    el.style.width = `${v.width}px`;
    el.style.height = `${v.height}px`;
    el.style.top = `${20.5 + v.offsetY}px`;
    el.style.transform = `translateX(calc(-50% + ${v.offsetX}px))`;
    const gap = islandPreviewGapRef.current;
    if (gap) gap.style.width = `${islandPreviewSensorWidth(v.width)}px`;
  };
  // 液态玻璃第二批：上游 RangeSlider 只有连续 onChange、没有松手提交事件；
  // 预览/提交分离沿用 ElasticSlider 的口径（见 111 行注释）：拖动中只写
  // 预览 DOM 与数值标签，松手/按键弹起/失焦时才 setPrefs 落盘（同值去重）。
  const commitIslandOffsetX = () => {
    const v = islandValsRef.current.offsetX;
    if (v !== prefs.island.offsetX) setPrefs(old => ({ ...old, island: { ...old.island, offsetX: v } }));
  };
  // The preview pill shows the last song the island played (or a sample title
  // when nothing has played yet on this device), so it reads like the real
  // island instead of a bare dot-and-line placeholder.
  const [previewTrack, setPreviewTrack] = useState<IslandLastTrack | null>(() => readIslandLastTrack());
  // App 下载与更新面板：网页端显示「下载 App」，在某个 App 里打开本站时
  // 那个 App 显示「检查更新」。版本数据在面板第一次展开时拉取。
  const [currentApp] = useState(() => detectCurrentApp());
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota: number; caches: number } | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageNote, setStorageNote] = useState('');
  const [exportBusy, setExportBusy] = useState(false);
  const [draftCount] = useState(() => {
    try {
      let count = 0;
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key?.startsWith('qz-chat-draft-') && (localStorage.getItem(key) ?? '').trim()) count += 1;
      }
      return count;
    } catch { return 0; }
  });
  const [appEntries, setAppEntries] = useState<AppEntry[] | null>(null);
  const [appLoadError, setAppLoadError] = useState('');
  const [appChecks, setAppChecks] = useState<Partial<Record<AppDownloadId, AppCheckState>>>({});
  const appLoadStartedRef = useRef(false);

  useEffect(() => {
    const onTrack = (event: Event) => {
      const detail = (event as CustomEvent<IslandLastTrack>).detail;
      if (detail && typeof detail.title === 'string' && detail.title.trim()) {
        setPreviewTrack({ title: detail.title, artist: typeof detail.artist === 'string' ? detail.artist : '' });
      }
    };
    window.addEventListener(ISLAND_TRACK_EVENT, onTrack);
    return () => window.removeEventListener(ISLAND_TRACK_EVENT, onTrack);
  }, []);
  const [fontSize, setFontSize] = useState<FontSize>(() => readFontSize());

  useEffect(() => {
    // 写 --qz-font-scale 缩放内容区（旧版只写 body 字号、全站 px 写死故无效）
    applyFontSize(fontSize);
    window.dispatchEvent(new Event('qznb-font-size-changed'));
  }, [fontSize]);

  // While the island panel is open, the live island chrome at the top of the
  // viewport would sit on top of the in-panel preview and read as a second,
  // misaligned capsule. Hide it; the preview is the thing being adjusted.
  // The drag-align overlay needs the real island visible, so it is excluded.
  useEffect(() => {
    const open = expanded === 'island' && !aligning;
    if (!open) return;
    document.documentElement.dataset.qzIslandSettingsOpen = 'true';
    return () => { delete document.documentElement.dataset.qzIslandSettingsOpen; };
  }, [expanded, aligning]);

  // The panel-open flag alone cannot cover the scrolled-to-top position: when
  // the preview stage's top edge meets the viewport top, the live island sits
  // exactly on the preview pill. Hide the live chrome whenever the stage is
  // inside the viewport-top band (120px), not only while the panel is open.
  // Same drag-align exclusion as above: while aligning, the real island must
  // stay visible so there is something to line up.
  useEffect(() => {
    const open = expanded === 'island' && !aligning;
    const stage = islandStageRef.current;
    if (!open || !stage) return;
    const TOP_BAND_PX = 120;
    const sync = () => {
      const rect = stage.getBoundingClientRect();
      if (rect.top < TOP_BAND_PX && rect.bottom > 0) {
        document.documentElement.dataset.qzIslandStageNearTop = 'true';
      } else {
        delete document.documentElement.dataset.qzIslandStageNearTop;
      }
    };
    sync();
    window.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync);
    return () => {
      window.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      delete document.documentElement.dataset.qzIslandStageNearTop;
    };
  }, [expanded, aligning]);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const rowValue = (row: SettingRow): string | undefined => {
    if (row.panel === 'appearance') return prefs.colorScheme === 'dark' ? '深色' : prefs.colorScheme === 'light' ? '浅色' : '跟随系统';
    if (row.panel === 'font') return fontSize === 13 ? '小' : fontSize === 14 ? '标准' : fontSize === 16 ? '大' : '特大';
    if (row.label === '聊天草稿') return draftCount > 0 ? `${draftCount} 条` : undefined;
    if (row.action === 'export' && exportBusy) return '导出中…';
    return row.value;
  };
  const visibleGroups = GROUPS.map(group => ({
    ...group,
    // 2026-12-26：私信仅 App 提供——网站版隐藏「聊天草稿」入口（它指向私信列表）。
    rows: group.rows.filter(row => (isInApp() || row.label !== '聊天草稿') && (!normalizedQuery || (group.title + row.label + (row.searchTerms || '')).toLocaleLowerCase().includes(normalizedQuery))),
  })).filter(group => group.rows.length > 0);

  function openRow(row: SettingRow) {
    if (row.action === 'feedback') { setFeedbackOpen(true); return; }
    if (row.action === 'sponsor') { setSponsorOpen(true); return; }
    if (row.action === 'profile') { nav('/members/' + uid); return; }
    if (row.action === 'export') { void exportMyData(); return; }
    if (row.panel) setExpanded(old => toggleDisclosureKey(old, row.panel!));
    else if (row.path) nav(row.path);
  }

  // 面板第一次展开时拉版本数据：主站/管理版走 public_app_downloads()
  // （site_settings 的 SELECT 策略只放行管理员会话与标题键，普通成员
  // 直读不到 app_* 键），RPC 无数据时回退直读 + my_role；音乐下载拉
  // 版本文件。任一路失败都回退固定下载地址，不让下载入口跟着挂掉。
  useEffect(() => {
    if (expanded !== 'apps' || appLoadStartedRef.current) return;
    appLoadStartedRef.current = true;
    let live = true;
    void (async () => {
      const [rpcResult, musicdl] = await Promise.all([
        supabase.rpc('public_app_downloads'),
        fetchMusicDlVersion().catch(() => null),
      ]);
      if (!live) return;
      const fromRpc = rpcResult.error ? null : parseAppDownloadsRpc(rpcResult.data);
      let settings: Record<string, string> = {};
      let role = '';
      let loadFailed = false;
      if (fromRpc) {
        settings = fromRpc.settings;
        role = fromRpc.isAdmin ? 'super_admin' : 'member';
      } else {
        const [settingsResult, roleResult] = await Promise.all([
          supabase.from('site_settings').select('key, value').in('key', APP_SETTINGS_KEYS),
          supabase.rpc('my_role'),
        ]);
        if (!live) return;
        (settingsResult.data ?? []).forEach((row: { key: string; value: string }) => { settings[row.key] = row.value ?? ''; });
        role = typeof roleResult.data === 'string' ? roleResult.data : '';
        loadFailed = Boolean(settingsResult.error) || !Object.keys(settings).length;
      }
      setAppEntries(buildAppEntries({
        settings,
        musicdl,
        current: currentApp,
        role,
        base: window.location.href,
      }));
      if (loadFailed && !musicdl) setAppLoadError('最新版本暂时没拉到，下面先给固定下载地址，稍后重开面板会再拉一次。');
      // F2：加载失败不锁死 appLoadStartedRef，重开面板可再拉一次；失败时
      // 各 App 的「检查更新」按钮仍是手动重试入口。
      if (loadFailed) appLoadStartedRef.current = false;
    })().catch(() => {
      // 任一路抛错（如断网）也不能把面板钉在「正在拉取…」：先给固定下载
      // 地址保底，并复位 ref 让重开面板重试。
      if (!live) return;
      setAppEntries(buildAppEntries({
        settings: {},
        musicdl: null,
        current: currentApp,
        role: '',
        base: window.location.href,
      }));
      setAppLoadError('最新版本暂时没拉到，下面先给固定下载地址，稍后重开面板会再拉一次。');
      appLoadStartedRef.current = false;
    });
    return () => { live = false; };
  }, [expanded, currentApp]);

  function setAppCheck(id: AppDownloadId, state: AppCheckState) {
    setAppChecks(old => ({ ...old, [id]: state }));
  }

  // 手动检查更新：主站/管理版优先走既有更新通道 RPC（与自动更新框同一条），
  // 音乐下载重拉版本文件；比对结论分已最新 / 有新版 / 强制更新三档。
  async function checkAppUpdate(entry: AppEntry) {
    setAppCheck(entry.id, { status: 'checking' });
    try {
      let fresh = entry;
      if (entry.id === 'musicdl') {
        const version = await fetchMusicDlVersion();
        if (version) fresh = { ...entry, latestName: version.versionName, latestCode: version.versionCode, apkUrl: version.apkUrl, notes: version.notes };
      } else {
        const { data, error } = await supabase.rpc(entry.id === 'admin' ? 'public_admin_app_update' : 'public_app_update');
        // 查不到最新版本时必须报失败，绝不能拿旧数据比对出「已是最新版」
        // （App v3.0 接口钥匙错误时检查更新恒显最新版的教训）。
        if (error || !data) throw new Error('没查到最新版本，请检查网络后重试');
        fresh = mergeRpcUpdate(entry, data);
        if (!fresh.latestCode) throw new Error('没查到最新版本，请检查网络后重试');
      }
      setAppEntries(old => (old ?? []).map(item => item.id === fresh.id ? fresh : item));
      const verdict = evaluateUpdate(fresh);
      const version = fresh.latestName || fresh.currentName;
      if (verdict === 'latest') setAppCheck(entry.id, { status: 'latest', version });
      else setAppCheck(entry.id, { status: verdict, version, notes: fresh.notes });
    } catch (error) {
      setAppCheck(entry.id, { status: 'error', text: error instanceof Error ? error.message : '检查失败，请稍后再试' });
    }
  }

  function downloadApp(entry: AppEntry) {
    if (entry.apkUrl) window.location.assign(entry.apkUrl);
  }

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / 1024 ** index).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
  }

  async function refreshStorage() {
    try {
      const estimate = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
      const cacheNames = 'caches' in window ? await caches.keys() : [];
      setStorageInfo({ usage: estimate.usage ?? 0, quota: estimate.quota ?? 0, caches: cacheNames.length });
    } catch {
      setStorageInfo({ usage: 0, quota: 0, caches: 0 });
    }
  }

  useEffect(() => {
    if (expanded === 'storage') void refreshStorage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  // 清缓存只清 Cache Storage 与 sessionStorage：不清登录态、不清偏好与草稿。
  async function clearCache() {
    if (!(await confirmDialog('清理本站缓存？登录状态、设置和聊天草稿不会被清掉，下次打开页面会重新加载资源。', { confirmText: '确认清理' }))) return;
    setStorageBusy(true);
    try {
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.map(name => caches.delete(name)));
      }
      try { sessionStorage.clear(); } catch { /* ignore */ }
      setStorageNote('缓存已清理。');
      await refreshStorage();
    } catch {
      setStorageNote('清理失败，请稍后再试。');
    } finally {
      setStorageBusy(false);
    }
  }

  // 导出本人数据：资料 + 偏好 + 我的发布 + 收藏，全部走现有查询与 RLS，只含本人行。
  async function exportMyData() {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const [profileResult, favoritesResult, feed] = await Promise.all([
        supabase.from('profiles').select('display_name, username, avatar_path, profile_title, created_at').eq('id', uid).maybeSingle(),
        supabase.from('favorites').select('target_type, target_id, created_at').eq('profile_id', uid).order('created_at', { ascending: false }),
        fetchMyFeed(uid).catch(() => []),
      ]);
      const payload = {
        exportedAt: new Date().toISOString(),
        account: { id: uid, email: session?.user.email ?? null },
        profile: profileResult.data ?? null,
        preferences: prefs,
        myFeed: feed,
        favorites: favoritesResult.data ?? [],
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `class-memory-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      await alertDialog('导出失败，请检查网络后重试。');
    } finally {
      setExportBusy(false);
    }
  }

  async function clearSearchHistory() {
    if (!(await confirmDialog('清空最近搜索记录？此操作不会删除动态、帖子或其他内容。', { confirmText: '确认清空' }))) return;
    try { localStorage.removeItem('qznb_search_history_v2:' + uid); } catch {}
    setSearchHistory([]);
  }

  return (
    <main className="page qz-settings-page">
      <style>{`
        .qz-settings-page{box-sizing:border-box;min-height:100dvh;width:100%;max-width:none;margin:0 auto;padding:calc(env(safe-area-inset-top,0px) + 4px) 0 24px!important;background:transparent;color:#2b2823}
        .qz-settings-page *{box-sizing:border-box}
        body:has(.qz-settings-page){color-scheme:light;background:#f5f1e9!important;color:#2b2823!important}
        html:not([data-wallpaper-active]) body:has(.qz-settings-page) .glow,html:not([data-wallpaper-active]) body:has(.qz-settings-page) .app-bg{display:none!important}
        body:has(.qz-settings-page) .wrap{padding-bottom:calc(150px + env(safe-area-inset-bottom))!important}
        body:has(.qz-settings-page) .topnav{background:rgba(250,247,240,.96)!important;border-bottom:1px solid #e8dfd3!important;color:#29251f!important}
        body:has(.qz-settings-page) .topnav .brand{color:#29251f!important}
        body:has(.qz-settings-page) .topnav a,body:has(.qz-settings-page) .topnav button{color:#6d6256!important}
        body:has(.qz-settings-page) .topnav a.on{color:#704632!important;background:#f1e7dc!important;box-shadow:none!important}
        .qz-settings-top{height:64px;display:flex;align-items:center;justify-content:center;position:relative;margin:0 0 18px}
        .qz-settings-top h1{font-size:22px;font-weight:500;letter-spacing:.02em;margin:0;color:#2b2823}
        .qz-settings-back{position:absolute;left:-7px;top:50%;transform:translateY(-50%);width:42px;height:42px;display:grid;place-items:center;border:0;background:transparent;color:#2b2823;cursor:pointer;padding:0}
        .qz-settings-group{margin:0 0 30px}
        /* 液态玻璃第三批：「帮助与支持」组的手风琴内容区默认是 70% 透明字
           （上游 tiles 内容样式），行标签会比其他组暗；钉回全色。 */
        .qz-acc-help-content{color:#2b2823 !important}
        .qz-settings-group-title{font-size:15px;color:#786f63;font-weight:400;margin:0 0 10px 16px}
        .qz-settings-card{background:#fff;border:0;border-radius:16px;overflow:hidden;box-shadow:none}
        .qz-setting-row{width:100%;min-height:56px;padding:0 18px 0 18px;display:flex;align-items:center;gap:16px;text-align:left;border:0;background:transparent;color:inherit;cursor:pointer;font:inherit}
        .qz-setting-row+.qz-setting-row{position:relative}
        .qz-setting-row+.qz-setting-row:before{content:"";position:absolute;top:0;left:50px;right:0;height:1px;background:#e9e1d6}
        .qz-setting-row:active{background:#f8f4ee}
        .qz-setting-icon{width:24px;height:24px;flex:0 0 24px;display:grid;place-items:center;color:#302b24}
        .qz-setting-label{min-width:0;flex:1;font-size:16px;font-weight:400;letter-spacing:0;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
        .qz-setting-chevron{font-size:28px;font-weight:300;color:#8c8174;line-height:1;margin-top:-2px}
        .qz-settings-search{position:fixed;z-index:90;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 88px);width:min(680px,calc(100vw - 28px));max-width:680px;height:52px;border:1px solid #e5dccf;border-radius:18px;background:rgba(255,255,255,.94);box-shadow:0 2px 10px rgba(0,0,0,.035);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);display:flex;align-items:center;gap:10px;padding:0 16px}
        .qz-settings-search svg{width:22px;height:22px;flex:0 0 22px;color:#8c8174}
        .qz-settings-search input{width:100%;min-width:0;border:0!important;outline:0!important;background:transparent!important;box-shadow:none!important;font:inherit;font-size:15px;color:#302b24;padding:0!important}
        .qz-settings-search input::placeholder{color:#81776b;opacity:1}
        .qz-settings-panel{padding:12px 18px 16px 58px;border-top:1px solid #e9e1d6;background:#fff}
        .qz-settings-panel p{font-size:12px;line-height:1.65;color:#786f63;margin:7px 0}
        .qz-settings-panel label{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid #eee7dd;font-size:14px}
        .qz-settings-panel input[type=checkbox]{width:18px;height:18px;accent-color:#9b654b;flex:0 0 auto}
        .qz-settings-choice{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px}
        .qz-settings-choice button{border:1px solid #e6dccf;border-radius:999px;background:#fff;color:#39332c;padding:8px 12px;font:inherit;font-size:13px}
        .qz-settings-choice button.active{border-color:#9b654b;background:#f4e9df;color:#80513c}
        .qz-settings-row-note{font-size:11px;color:#83786c;margin-top:8px}
        .qz-settings-subsection{margin-top:16px;padding-top:10px;border-top:1px solid #e9e1d6}
        .qz-settings-time-row{display:flex;gap:14px;flex-wrap:wrap}
        .qz-settings-time-row label{flex:1;min-width:118px}
        .qz-settings-time-input{width:auto;min-width:112px;max-width:100%;margin:0;padding:7px 8px;border:1px solid #e6dccf!important;border-radius:9px;background:#fff!important;color:#302b24!important}
        .qz-settings-history{display:flex;gap:7px;flex-wrap:wrap;margin:10px 0}
        .qz-settings-history button{padding:6px 10px;border:0;border-radius:999px;background:#f1ebe2;color:#5f564c;font:inherit;font-size:12px;cursor:pointer}
        .qz-app-list{display:flex;flex-direction:column}
        .qz-app-item{padding:12px 0;border-bottom:1px solid #eee7dd}
        .qz-app-item:last-child{border-bottom:0}
        .qz-app-row{display:flex;align-items:center;gap:12px}
        .qz-app-meta{min-width:0;flex:1}
        .qz-app-name{font-size:14px;font-weight:600;color:#302b24;line-height:1.4}
        .qz-app-current{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;background:#eef5ee;color:#3d6b3d;font-size:11px;font-weight:600;vertical-align:1px}
        .qz-app-desc{font-size:12px;line-height:1.6;color:#786f63;margin:2px 0 0}
        .qz-app-version{font-size:11.5px;color:#83786c;margin-top:3px;font-variant-numeric:tabular-nums}
        .qz-app-btn{flex:0 0 auto;border:1px solid #80513c;border-radius:999px;background:#80513c;color:#fff;padding:8px 14px;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
        .qz-app-btn:disabled{opacity:.45;cursor:default}
        .qz-app-btn:focus-visible{outline:2px solid #80513c;outline-offset:2px}
        .qz-app-btn-ghost{background:#fff;color:#80513c;border-color:#e6dccf}
        .qz-settings-choice button.qz-app-btn{background:#80513c;color:#fff;border-color:#80513c}
        .qz-app-result{font-size:12px;line-height:1.65;margin:8px 0 0;color:#5f564c}
        .qz-app-result-ok{color:#3d6b3d}
        .qz-app-result-force{color:#a33b2e;font-weight:600}
        .qz-app-result-err{color:#a33b2e}
        .qz-app-notes{white-space:pre-line}
        .qz-island-settings-stage{height:160px;margin:12px 0 14px;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:14px;background:#efebe6 /* P2-3: 装饰渐变改单色 */}
        .qz-island-settings-stage:before{content:"";position:absolute;top:0;left:0;right:0;height:3px;background:rgba(5,5,6,.35)}
        .qz-island-settings-preview{position:absolute;left:50%;display:flex;align-items:center;justify-content:flex-start;padding:0 10px;overflow:hidden;border-radius:999px;background:#050506;box-shadow:0 5px 14px rgba(0,0,0,.2);transition:width .14s ease,height .14s ease,top .14s ease,transform .14s ease}
        .qz-island-settings-preview-dot{flex:0 0 auto;color:rgba(255,255,255,.9);font-size:10px;line-height:1;margin-right:6px}
        .qz-island-settings-preview-title{display:block;flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:rgba(255,255,255,.92);font-size:10px;line-height:1.2;text-align:left}
        .qz-island-settings-preview-gap{flex:0 0 auto;background:transparent}
        .qz-island-settings-preview-eq{flex:0 0 auto;display:flex;align-items:flex-end;gap:2px;height:12px;margin-left:6px}
        .qz-island-settings-preview-eq i{display:block;width:2px;border-radius:1px;background:rgba(255,255,255,.85)}
        .qz-island-range{display:block!important;padding:11px 0!important;border-bottom:1px solid #eee7dd}
        .qz-island-range>span{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:14px;color:#302b24}
        .qz-island-range b{font-size:12px;font-weight:600;color:#80513c;font-variant-numeric:tabular-nums}
        .qz-island-range input[type=range]{display:block;width:100%;height:26px;margin:7px 0 0;padding:0!important;accent-color:#80513c;touch-action:pan-y}
        .qz-island-perf-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 0;border-bottom:1px solid #eee7dd;font-size:14px;color:#302b24}
        .qz-island-perf-options{display:flex;gap:6px}
        .qz-island-perf-options button{appearance:none;border:1px solid #e3d9c8;background:#fffdf8;color:#5c5344;border-radius:999px;padding:5px 12px;font-size:12.5px;font-weight:600;cursor:pointer}
        .qz-island-perf-options button.is-selected{background:#80513c;border-color:#80513c;color:#fff}
        .qz-island-settings-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
        .qz-island-settings-actions button{border:1px solid #e6dccf;border-radius:999px;background:#fff;color:#80513c;padding:8px 13px;font:inherit;font-size:13px}
        @media(min-width:700px){
          .qz-settings-page{max-width:900px;padding:24px 0 24px!important}
          .qz-settings-top{margin-bottom:22px}
          .qz-settings-group{margin-bottom:28px}
          .qz-setting-row{min-height:64px;padding:0 24px;gap:18px}
          .qz-setting-row+.qz-setting-row:before{left:66px}
          .qz-settings-search{position:relative;left:auto;bottom:auto;transform:none;margin:26px auto 0}
        }
        @media(prefers-reduced-motion:no-preference){.qz-setting-row{transition:background .14s ease}}
      `}</style>

      <header className="qz-settings-top">
        <button className="qz-settings-back" aria-label="返回" onClick={() => nav('/me')}>
          <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <h1>设置</h1>
      </header>

      {visibleGroups.map(group => (
        <section className="qz-settings-group" key={group.title}>
          {group.title === '帮助与支持' ? (
            <GlassAccordion variant="tiles" defaultValue={['help']}>
              <GlassAccordionItem value="help">
                <GlassAccordionTrigger>帮助与支持</GlassAccordionTrigger>
                <GlassAccordionContent className="qz-acc-help-content">
                  <div className="qz-settings-card">
                    {group.rows.map(row => (
                      <div key={row.label}>
                        <button type="button" onClick={() => openRow(row)} className="qz-setting-row">
                          <span className="qz-setting-icon" style={{ background: SETTING_ICON_TONES[row.icon] }}><SettingIcon name={row.icon} /></span>
                          <span className="qz-setting-label">{row.label}</span>
                          {rowValue(row) && <span className="qz-setting-value">{rowValue(row)}</span>}
                          <span className="qz-setting-chevron" aria-hidden="true">›</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </GlassAccordionContent>
              </GlassAccordionItem>
            </GlassAccordion>
          ) : (
            <>
          <h2 className="qz-settings-group-title">{group.title}</h2>
          <div className="qz-settings-card">
            {group.rows.map(row => (
              <div key={row.label} data-setting-panel={row.panel}>
                <button type="button" onClick={() => openRow(row)} className="qz-setting-row" aria-expanded={row.panel ? expanded === row.panel : undefined}>
                  <span className="qz-setting-icon" style={{ background: SETTING_ICON_TONES[row.icon] }}><SettingIcon name={row.icon} /></span>
                  <span className="qz-setting-label">{row.label}</span>
                  {rowValue(row) && <span className="qz-setting-value">{rowValue(row)}</span>}
                  <span className={row.panel ? 'qz-setting-chevron fx3-disclosure-chevron' : 'qz-setting-chevron'} aria-hidden="true"
                    style={row.panel ? { transform: `rotate(${disclosureChevronDeg(expanded === row.panel)}deg)` } : undefined}>›</span>
                </button>
                {row.panel && (
                  <Disclosure open={expanded === row.panel}>
                  {/* 392 GlassPanelPro：只换玻璃材质，展开逻辑与面板内容零改动 */}
                  <GlassPanelPro open={expanded === row.panel} index={PANEL_ORDER.indexOf(row.panel)}>
                  <div className="qz-settings-panel">
                    {row.panel === 'island' && <>
                      <p>调整灵动岛在页面中的位置和胶囊尺寸。下面的框就是屏幕顶部，位置与外尺寸与真机一致，内部按音乐药丸示意；预览里的歌名是最近一次播放的歌，没播过歌时显示示例；改动会即时预览，并同步到当前账号。</p>
                      <div className="qz-island-settings-stage" ref={islandStageRef} aria-label="灵动岛位置预览（屏幕顶部，等比）">
                        <span
                          ref={islandPreviewRef}
                          className="qz-island-settings-preview"
                          style={{
                            width: prefs.island.width,
                            height: prefs.island.height,
                            // 与真机上同一个公式：锚点 18px + 引擎 shape-top 12.5px +（垂直偏移 - 10px 提供方上抬）。
                            top: 20.5 + prefs.island.offsetY,
                            transform: `translateX(calc(-50% + ${prefs.island.offsetX}px))`,
                          }}
                        >
                          <span className="qz-island-settings-preview-dot" aria-hidden="true">♫</span>
                          <span className="qz-island-settings-preview-title">{previewTrack?.title ?? '流沙'}</span>
                          <span ref={islandPreviewGapRef} className="qz-island-settings-preview-gap" aria-hidden="true" style={{ width: islandPreviewSensorWidth(prefs.island.width) }} />
                          <span className="qz-island-settings-preview-eq" aria-hidden="true"><i style={{ height: 5 }} /><i style={{ height: 10 }} /><i style={{ height: 7 }} /></span>
                        </span>
                      </div>
                      {/* 液态玻璃第二批：只换第 1 个滑杆（水平位置）。上游 RangeSlider
                          没有松手提交事件，onChange 只做预览（写 islandValsRef +
                          预览药丸 + 数值标签），提交走外层 label 的 pointerup /
                          keyup / blur（与原来 ElasticSlider 的 onCommit 同口径，
                          同值去重）；label="" + showValue={false} 藏掉它自带的
                          标题/数值行，行里的标题与 <b> 数值仍由上面这行负责。 */}
                      <label className="qz-island-range"
                        onPointerUp={() => commitIslandOffsetX()}
                        onKeyUp={() => commitIslandOffsetX()}
                        onBlur={() => commitIslandOffsetX()}>
                        <span><span>水平位置</span><b ref={islandLabelRefs.offsetX}>{`${prefs.island.offsetX > 0 ? '+' : ''}${prefs.island.offsetX} px`}</b></span>
                        <RangeSlider min={-90} max={90} step={1} value={prefs.island.offsetX} label="" showValue={false}
                          onChange={value => {
                            islandValsRef.current.offsetX = value;
                            applyIslandPreview();
                            const lab = islandLabelRefs.offsetX.current;
                            if (lab) lab.textContent = `${value > 0 ? '+' : ''}${value} px`;
                          }} />
                      </label>
                      <label className="qz-island-range">
                        <span><span>垂直位置</span><b ref={islandLabelRefs.offsetY}>{`${prefs.island.offsetY > 0 ? '+' : ''}${prefs.island.offsetY} px`}</b></span>
                        <ElasticSlider min={-30} max={90} step={1} value={prefs.island.offsetY} ariaLabel="灵动岛垂直位置"
                          labelRef={islandLabelRefs.offsetY} formatLabel={value => `${value > 0 ? '+' : ''}${value} px`}
                          onPreview={value => { islandValsRef.current.offsetY = value; applyIslandPreview(); }}
                          onCommit={value => setPrefs(old => ({ ...old, island: { ...old.island, offsetY: value } }))} />
                      </label>
                      <label className="qz-island-range">
                        <span><span>胶囊长度</span><b ref={islandLabelRefs.width}>{`${prefs.island.width} px`}</b></span>
                        <ElasticSlider min={88} max={144} step={1} value={prefs.island.width} ariaLabel="灵动岛胶囊长度"
                          labelRef={islandLabelRefs.width} formatLabel={value => `${value} px`}
                          onPreview={value => { islandValsRef.current.width = value; applyIslandPreview(); }}
                          onCommit={value => setPrefs(old => ({ ...old, island: { ...old.island, width: value } }))} />
                      </label>
                      <label className="qz-island-range">
                        <span><span>胶囊高度</span><b ref={islandLabelRefs.height}>{`${prefs.island.height} px`}</b></span>
                        <ElasticSlider min={28} max={42} step={0.5} value={prefs.island.height} ariaLabel="灵动岛胶囊高度"
                          labelRef={islandLabelRefs.height} formatLabel={value => `${value} px`}
                          onPreview={value => { islandValsRef.current.height = value; applyIslandPreview(); }}
                          onCommit={value => setPrefs(old => ({ ...old, island: { ...old.island, height: value } }))} />
                      </label>
                      <label><span>触感反馈</span><GlassSwitch checked={prefs.island.haptics} onChange={e => setPrefs(old => ({ ...old, island: { ...old.island, haptics: e.target.checked } }))} ariaLabel="触感反馈" /></label>
                      <div className="qz-island-perf-row">
                        <span>动画性能</span>
                        <DgSegmentedCapsule
                          className="dg-seg--in-row"
                          ariaLabel="灵动岛动画性能"
                          value={prefs.island.perfTier}
                          onChange={value => setPrefs(old => ({ ...old, island: { ...old.island, perfTier: value } }))}
                          options={[
                            { value: 'auto', label: '自动' },
                            { value: 'p1', label: '流畅' },
                            { value: 'p2', label: '均衡' },
                            { value: 'p3', label: '省电' },
                          ] as const}
                        />
                      </div>
                      <p className="qz-settings-row-note">自动会按实际帧率在三档间切换：卡顿时自动降低模糊与弹性，流畅时恢复。手动选择后固定该档。</p>
                      <div className="qz-island-settings-actions">
                        <button type="button" onClick={() => setAligning(true)}>拖动对准</button>
                        <button type="button" onClick={() => setPrefs(old => ({ ...old, island: { ...DEFAULT_ISLAND_PREFERENCE } }))}>恢复默认</button>
                      </div>
                      {aligning && (
                        <IslandAlignOverlay
                          offsetX={prefs.island.offsetX}
                          offsetY={prefs.island.offsetY}
                          onSave={(x, y) => setPrefs(old => ({ ...old, island: { ...old.island, offsetX: x, offsetY: y } }))}
                          onClose={() => setAligning(false)}
                        />
                      )}
                      <p className="qz-settings-row-note">提示：位置是相对默认居中位置的偏移；尺寸会同步影响收起和展开状态。轻触顶部露出的玻璃边缘即可重新展开。触感反馈需要手机支持振动。</p>
                    </>}
                    {row.panel === 'chat' && <>
                      <p>你可以决定是否向好友发送自己的已读状态，以及是否在聊天气泡下显示对方的已读状态。</p>
                      <label><span>发送已读回执</span><GlassSwitch checked={prefs.chat.sendReadReceipts} onChange={e => setPrefs(old => ({ ...old, chat: { ...old.chat, sendReadReceipts: e.target.checked } }))} ariaLabel="发送已读回执" /></label>
                      <label><span>显示对方已读状态</span><GlassSwitch checked={prefs.chat.showReadReceipts} onChange={e => setPrefs(old => ({ ...old, chat: { ...old.chat, showReadReceipts: e.target.checked } }))} ariaLabel="显示对方已读状态" /></label>
                      <p className="qz-settings-row-note">关闭发送回执不会影响收件箱未读计数；重新开启后，下一次打开聊天时恢复更新回执。</p>
                    </>}
                    {row.panel === 'font' && <>
                      <p>调整全站字号，切换后立刻生效。首页、发现、私聊和底部 Dock 标签都跟着变；灵动岛保持原样。</p>
                      <DgSegmentedCapsule
                        ariaLabel="字体大小"
                        value={String(fontSize)}
                        onChange={value => setFontSize(Number(value) as FontSize)}
                        options={[
                          { value: '13', label: '小' },
                          { value: '14', label: '标准' },
                          { value: '16', label: '大' },
                          { value: '18', label: '特大' },
                        ]}
                      />
                      <p className="qz-settings-row-note">保存在这台设备上，刷新后保留；换设备需重新选。</p>
                    </>}
                    {row.panel === 'search' && <>
                      <p>最近搜索仅保存在当前账号使用的这台设备中，最多保留 6 条，不会公开给其他成员。</p>
                      {searchHistory.length ? <div className="qz-settings-history">{searchHistory.map(term => <button type="button" key={term} onClick={() => window.dispatchEvent(new CustomEvent('qznb:open-search', { detail: { query: term } }))}>{term}</button>)}</div> : <p>暂时没有搜索记录。</p>}
                      <div className="qz-settings-choice"><button type="button" disabled={!searchHistory.length} onClick={() => void clearSearchHistory()}>清空最近搜索记录</button></div>
                    </>}
                    {row.panel === 'appearance' && <>
                      <p>选择个人中心与设置页的外观。跟随系统会按手机的深浅模式自动切换；其他页面继续跟随你选的壁纸配色。</p>
                      <DgSegmentedCapsule
                        ariaLabel="外观"
                        value={prefs.colorScheme}
                        onChange={value => setPrefs(old => ({ ...old, colorScheme: value }))}
                        options={[
                          { value: 'system', label: '跟随系统' },
                          { value: 'light', label: '浅色' },
                          { value: 'dark', label: '深色' },
                        ] as const}
                      />
                      <p className="qz-settings-row-note">选择会同步到你的账号，换设备登录后自动套用。</p>
                    </>}
                    {row.panel === 'storage' && <>
                      <p>本站在这台设备上占用的存储（页面资源缓存等）。清理缓存不会退出登录，也不会清掉设置和聊天草稿。</p>
                      <label><span>已占用</span><span className="qz-setting-value">{storageInfo ? formatBytes(storageInfo.usage) : '读取中…'}</span></label>
                      <label><span>缓存组</span><span className="qz-setting-value">{storageInfo ? `${storageInfo.caches} 组` : '读取中…'}</span></label>
                      {storageNote && <p className="qz-app-result qz-app-result-ok" role="status">{storageNote}</p>}
                      <div className="qz-settings-choice">
                        <button type="button" disabled={storageBusy} onClick={() => void clearCache()}>{storageBusy ? '清理中…' : '清理缓存'}</button>
                      </div>
                    </>}
                    {row.panel === 'about' && <>
                      <p>Class Memory 是班级专属的私密社区：动态、表白墙、相册、活动、私聊都在这里。</p>
                      <label><span>当前环境</span><span className="qz-setting-value">{currentApp ? 'App 内打开' : '浏览器打开'}</span></label>
                      <label><span>外观</span><span className="qz-setting-value">{prefs.colorScheme === 'dark' ? '深色' : prefs.colorScheme === 'light' ? '浅色' : '跟随系统'}</span></label>
                      <div className="qz-settings-choice">
                        <button type="button" onClick={() => {
                          setQuery('');
                          setExpanded('apps');
                          window.setTimeout(() => document.querySelector('[data-setting-panel="apps"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
                        }}>检查更新</button>
                        <button type="button" onClick={() => setFeedbackOpen(true)}>问题反馈</button>
                      </div>
                    </>}
                    {row.panel === 'apps' && <>
                      <p>{currentApp
                        ? '你正在 App 里打开本站，对应 App 的按钮是「检查更新」，点它会比对后台最新版本；其他 App 可以直接下载。'
                        : '在浏览器里打开本站时，这里可以直接下载 App。装好后在 App 里打开本站，这个按钮会变成「检查更新」。'}</p>
                      {appLoadError && <p className="qz-app-result qz-app-result-err">{appLoadError}</p>}
                      {!appEntries && <p>正在拉取最新版本…</p>}
                      {appEntries && (
                        <div className="qz-app-list">
                          {appEntries.map(entry => {
                            const check = appChecks[entry.id] ?? { status: 'idle' as const };
                            return (
                              <div className="qz-app-item" key={entry.id}>
                                <div className="qz-app-row">
                                  <div className="qz-app-meta">
                                    <div className="qz-app-name">{entry.name}{entry.isCurrent && <span className="qz-app-current">你正在用这个 App</span>}</div>
                                    <p className="qz-app-desc">{entry.description}</p>
                                    <div className="qz-app-version">
                                      {entry.isCurrent
                                        ? `当前版本 v${entry.currentName}${entry.latestName ? ` · 最新版 v${entry.latestName}` : ''}`
                                        : entry.latestName ? `最新版 v${entry.latestName} · 安卓安装包` : '安卓安装包'}
                                    </div>
                                  </div>
                                  {entry.isCurrent ? (
                                    <button type="button" className="qz-app-btn" disabled={check.status === 'checking'} onClick={() => void checkAppUpdate(entry)}>
                                      {check.status === 'checking' ? '检查中…' : '检查更新'}
                                    </button>
                                  ) : (
                                    <button type="button" className="qz-app-btn" disabled={!entry.apkUrl} onClick={() => downloadApp(entry)}>
                                      {entry.apkUrl ? '下载 App' : '暂不可用'}
                                    </button>
                                  )}
                                </div>
                                {check.status === 'latest' && <p className="qz-app-result qz-app-result-ok">已是最新版（v{check.version}），不用更新。</p>}
                                {(check.status === 'update' || check.status === 'force') && (
                                  <div className="qz-app-result">
                                    <span className={check.status === 'force' ? 'qz-app-result-force' : undefined}>
                                      {check.status === 'force' ? `检测到强制更新：新版 v${check.version}，请先完成更新。` : `发现新版 v${check.version}。`}
                                    </span>
                                    {check.notes && <span className="qz-app-notes">{`\n${check.notes}`}</span>}
                                    <div className="qz-settings-choice">
                                      <button type="button" className="qz-app-btn" disabled={!entry.apkUrl} onClick={() => downloadApp(entry)}>下载并更新</button>
                                    </div>
                                  </div>
                                )}
                                {check.status === 'error' && <p className="qz-app-result qz-app-result-err" role="alert">{check.text}，可以再点一次「检查更新」重试。</p>}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <p className="qz-settings-row-note">安装包是安卓版：下载后点开安装包，按手机提示允许安装即可；更新会覆盖旧版，账号和数据不会丢。iPhone / iPad 装不了安卓包，可以把本站添加到主屏幕使用。</p>
                    </>}
                  </div>
                  </GlassPanelPro>
                  </Disclosure>
                )}
              </div>
            ))}
          </div>
            </>
          )}
        </section>
      ))}

      {!visibleGroups.length && <div style={{ padding: 28, textAlign: 'center', color: '#92949a' }}>没有找到相关设置</div>}
      {feedbackOpen && <FeedbackModal kind="general" onClose={() => setFeedbackOpen(false)} />}
      {sponsorOpen && <SponsorModal onClose={() => setSponsorOpen(false)} />}

      <div className="qz-settings-search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="7.2"/><path d="m16.2 16.2 5 5"/></svg>
        <input aria-label="搜索设置" value={query} onChange={e => setQuery(e.target.value)} placeholder="可以问我设置相关的问题" />
      </div>
    </main>
  );
}
