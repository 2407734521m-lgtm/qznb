import { resolveBrandTitle } from './lib/brand';
import { DelayedPageSkeleton, RouteLoading } from './components/fx/Skeleton';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, useLocation } from 'react-router-dom';
const App = lazyWithRetry(() => import('./App'));
const Admin = lazyWithRetry(() => import('./pages/Admin'));
const AdminLogin = lazyWithRetry(() => import('./pages/AdminLogin'));
const IntroAnimation = lazyWithRetry(() => import('./components/IntroAnimation'));
import { AuthProvider, useAuth } from './auth';
import QianzhiIslandProvider from './components/QianzhiIslandProvider';
import { supabase } from './lib/supabase';
import { DialogHost } from './lib/dialog';
import FxToaster from './components/fx3/FxToaster';
import ErrorBoundary from './components/ErrorBoundary';
import { lazyWithRetry } from './lib/lazyWithRetry';
import TestSwitchFab from './components/TestSwitchFab';
import { detectInstalledAdminApp } from './lib/installedApp';
import { getWallpaper } from './lib/wallpaper';
import { applyWallpaperMaterial, readCachedTokens } from './lib/wallpaperTheme';
import { initColorScheme } from './lib/colorScheme';
import { applyFontSize, readFontSize } from './lib/fontSize';
import AppUpdateDialog from './components/AppUpdateDialog';
/* Global foundation and legacy compatibility sheets. Keep their order stable. */
import './styles.css';
import './styles-editorial.css';
import './styles-desktop.css';
import './styles-motion-polish.css';
import './styles-visual-rules.css';
import './styles-liquid-backdrop.css';

/* Canonical material tokens load after legacy themes and before their components. */
import './styles-ios26-tokens.css';
import './styles-ios26-liquid-glass.css';

/* Form controls intentionally refine the shared component styles last. */
import './styles-form-ux.css';

/* rdev liquid-glass dock shell overrides (must stay after ios26 + form-ux). */
import './styles-dock-rdev.css';

/* 深色残留清理：全站页头横幅与成员页搜索框统一浅色，必须最后加载。 */
import './styles-light-cleanup.css';
import './styles-fullheight-dialogs.css';

/* Canonical public-site design system; keep last to prevent legacy theme collisions. */
import './styles-quiet-premium.css';
import './styles-quiet-editorial-detail.css';
import './styles-quiet-community-detail.css';
import './styles-archive.css';
import './styles-motion-premium.css'; // Final motion layer: keep after all visual overrides.
import './styles-ui-foundation.css'; // Scoped public-page polish; leaves Dock and admin styles untouched.

/* 换壁纸 Material You 适配：必须在 quiet-premium 等视觉层之后（同特异性
   靠顺序胜出），toast 之前（Toast 纸面冷白不随壁纸变）。规则以
   html[data-wallpaper-active] 为门，纯白默认壁纸零影响。 */
import './styles-wallpaper-material.css';

/* Konsta iOS 规格层：「我的」与设置作用域，必须在壁纸层之后靠顺序胜出。 */
import './styles-konsta-me.css';
/* Konsta 第 1 批：首页/动态/发现/登录/游客统一规格，须在壁纸层之后。 */
import './styles-konsta-batch1.css';
/* Konsta 第 2 批：内容页统一规格，须在第 1 批之后。 */
import './styles-konsta-batch2.css';
/* Konsta 第 3 批：功能件（工具栏/cmdk 搜索/vaul 抽屉/PhotoSwipe 说明）。 */
import './styles-konsta-batch3.css';
/* 字体大小缩放层：zoom 内容区，Dock/灵动岛/私聊页不在作用域内。 */
import './styles-font-scale.css';
/* 编辑资料页 Konsta 规格层（.me-edit-page 作用域）。 */
import './styles-konsta-edit.css';

/* Sonner Toast 纸面冷白覆盖（最后加载，确保盖过 Toast 默认样式）。 */
import './styles-toast.css';

/* Liquid glass (bilalgursen/liquid-glass, MIT): translated Tailwind utilities the
   vendored components need, plus the real-page tint classes. Imported once here
   (not per page) because glass controls now live on home, login, guest, love-wall
   and member pages. Verified 2026-12-19: no other file in src/ uses any of these
   utility class names, so this adds no restyling outside liquid-glass components. */
import './components/liquid-glass/liquid-glass-utils.css';
import './components/liquid-glass/liquid-glass-tints.css';

// 只有精确匹配的管理员域名可以挂载后台；其他任何域名都不能加载 AdminShell。
const isAdminHost = window.location.hostname.toLowerCase() === 'admin.qianzhi.pw';

// 换壁纸 Material You 适配：首帧前同步套缓存 token，刷新不闪烁；
// 缓存未命中时由 App 动态加载分析模块补算。后台域名不套用（后台壁纸独立）。
if (!isAdminHost) {
  try { applyWallpaperMaterial(readCachedTokens(getWallpaper())); } catch { /* ignore */ }
  // 外观偏好首帧前套用（个人中心与设置作用域），刷新不闪烁。
  try { initColorScheme(); } catch { /* ignore */ }
}

// 主站不承载后台界面，也不再跳转：后台只在 admin.qianzhi.pw 上打开（用户 2026-11-07 定）。

// Sonner Toast（139 ToastStack 呈现升级在 FxToaster：最多 3 条堆叠、方向 A 白卡+色点、
// 手机底部避让 Dock；纸面冷白底色沿用 styles-toast.css）。
// 主站根部与 AdminShell 根部各挂一个；两棵树同一时间只挂载一棵，不会重复弹。
function PaperToaster() {
  return <FxToaster />;
}

function AdminShell() {
  const { session, loading } = useAuth();
  const [role, setRole] = useState<string | null>(null);
  const [verifiedUid, setVerifiedUid] = useState<string | null>(null);
  const [roleRefresh, setRoleRefresh] = useState(0);
  useEffect(() => {
    setRole(null);
    setVerifiedUid(null);
    if (!session) return;
    let live = true;
    const uid = session.user.id;
    const markUnavailable = () => {
      if (!live) return;
      setRole('');
      setVerifiedUid(uid);
    };
    const timer = setTimeout(markUnavailable, 8000);
    supabase.rpc('my_role').then(
      ({ data, error }) => {
        clearTimeout(timer);
        if (!live) return;
        setRole(error ? '' : (data ?? ''));
        setVerifiedUid(uid);
      },
      () => {
        clearTimeout(timer);
        markUnavailable();
      }
    );
    return () => { live = false; clearTimeout(timer); };
  }, [session?.user.id, session?.access_token, roleRefresh]);
  // 管理版应用（青春管理）更新：后台域名走的是本 AdminShell 而非主站 App，
  // 更新检查必须挂在这里主站那套才够不着。逻辑与主站学生版一致：进应用与
  // 切回前台时查 public_admin_app_update()，序号更高就弹更新框。
  const [adminUpdate, setAdminUpdate] = useState<any>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const adminUpdateCodeRef = useRef('');
  useEffect(() => {
    const check = () => {
      if (!detectInstalledAdminApp()) return;
      supabase.rpc('public_admin_app_update').then(({ data, error }) => {
        if (error || !data) return;
        const code = String((data as any).app_version_code || '');
        if (adminUpdateCodeRef.current && adminUpdateCodeRef.current !== code) setUpdateDismissed(false);
        adminUpdateCodeRef.current = code;
        setAdminUpdate(data);
      });
    };
    check();
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  // 网站包自检（与主站 App Shell 同款，AdminShell 此前缺这套）：定期比对线上
  // 脚本包与本页正在跑的包，不一致自动刷新一次。没有它时，管理版应用会一直
  // 躺在缓存里的旧页面上，新功能和更新框永远到不了（2026-11-08 真机实证）。
  useEffect(() => {
    let reloading = false;
    const checkFresh = async () => {
      if (reloading || document.visibilityState !== 'visible') return;
      try {
        const current = document.querySelector('script[src*="assets/index-"]')?.getAttribute('src') || '';
        const currentName = current.split('/').pop() || '';
        if (!currentName) return;
        const res = await fetch('/?fresh=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' });
        if (!res.ok) return;
        const html = await res.text();
        const found = html.match(/assets\/(index-[^"']+\.js)/);
        if (found && found[1] !== currentName) {
          const last = Number(sessionStorage.getItem('qz_admin_fresh_reload_at') || 0);
          if (Date.now() - last < 60000) return;
          sessionStorage.setItem('qz_admin_fresh_reload_at', String(Date.now()));
          reloading = true;
          location.reload();
        }
      } catch { /* 网络不稳就跳过，下次再查 */ }
    };
    const onVis = () => { void checkFresh(); };
    document.addEventListener('visibilitychange', onVis);
    const timer = window.setInterval(checkFresh, 5 * 60 * 1000);
    return () => { document.removeEventListener('visibilitychange', onVis); window.clearInterval(timer); };
  }, []);
  // 后台标签标题：跟随后台设置里的网站标题，格式为「<网站标题> · 管理后台」。
  useEffect(() => {
    let live = true;
    supabase.from('site_settings').select('key, value').in('key', ['site_title'])
      .then(({ data }) => {
        if (!live) return;
        const t = (data ?? []).find((x: any) => x.key === 'site_title')?.value;
        document.title = `${resolveBrandTitle(t)} · 管理后台`;
      });
    return () => { live = false; };
  }, []);
  // Keep AdminLogin mounted while the password + secondary PIN flow is pending.
  // The DB returns a restricted role until the current Supabase session verifies its PIN.
  if (loading) return <DelayedPageSkeleton />;
  const isAdmin = Boolean(session) && (role === 'admin' || role === 'super_admin');
  const adminApp = detectInstalledAdminApp();
  const latestAdminCode = adminUpdate ? Number(adminUpdate.app_version_code || 0) : 0;
  const adminMinCode = adminUpdate ? Number(adminUpdate.app_min_code || 0) : 0;
  const adminForced = adminUpdate?.app_force_update === 'true' || (adminMinCode > 0 && !!adminApp && adminApp.code < adminMinCode);
  let adminIgnored = false;
  try { adminIgnored = localStorage.getItem('qz_admin_app_update_ignored') === String(latestAdminCode); } catch { /* storage unavailable */ }
  const showAdminUpdate = !!adminApp && !!adminUpdate && latestAdminCode > adminApp.code
    && !!adminUpdate.app_apk_url && !updateDismissed && (adminForced || !adminIgnored);
  const ignoreAdminUpdate = () => {
    try { localStorage.setItem('qz_admin_app_update_ignored', String(latestAdminCode)); } catch { /* storage unavailable */ }
    setUpdateDismissed(true);
  };
  const adminUpdateDialog = showAdminUpdate && adminApp ? (
    <AppUpdateDialog app="admin" currentName={adminApp.name} info={{ ...adminUpdate, app_force_update: adminForced ? 'true' : 'false' }} onIgnore={ignoreAdminUpdate} />
  ) : null;
  if (!isAdmin) return (<><div className="glow" />{adminUpdateDialog}<PaperToaster /><AdminLogin showBack={false} onAuthenticated={() => setRoleRefresh(value => value + 1)} /></>);
  return (<>
    <div className="glow" />
    {adminUpdateDialog}
    <PaperToaster />
    <Admin verifiedRole={role === 'super_admin' ? 'super_admin' : 'admin'} />
  </>);
}

// 开场动画（方向一：品牌浮现）：只在主站播，后台不播；每次冷打开播一次，
// 同一标签页会话内只播一次，点按跳过。IntroAnimation 自己管淡出，
// 这里只负责挂载与会话去重。
function SiteIntro() {
  const [show, setShow] = useState<boolean>(() => {
    try { return !sessionStorage.getItem('qz_intro_seen_v1'); } catch { return true; }
  });
  function done() {
    try { sessionStorage.setItem('qz_intro_seen_v1', '1'); } catch {}
    setShow(false);
  }
  if (!show) return null;
  return (
    <Suspense fallback={null}>
      <IntroAnimation onDone={done} />
    </Suspense>
  );
}

// 字体大小设置启动时重读套用（缩放系数写 --qz-font-scale，见
// lib/fontSize.ts），否则刷新后回到默认、当次设置白调。设备级存储，
// 不并入云端同步；后台域名也套用自己的档位（与主站不同 origin、
// localStorage 不互通），但后台不写 body 字号、只靠 zoom 缩放内容区。
if (isAdminHost) applyFontSize(readFontSize(), { writeBodyFontSize: false });
else applyFontSize(readFontSize());

// A9：某页渲染崩溃后，全局 ErrorBoundary 原先一直停在报错页，切路由也不恢复，只能整页刷新。
// 按 pathname 做 key，换页即重置边界（同页重复崩仍正常显示报错，不死循环；
// 崩溃页自身的 ErrorBoundary（如各实验页）不受影响）。
function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <ErrorBoundary key={pathname}>{children}</ErrorBoundary>;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode><HashRouter><AuthProvider>
    <RouteErrorBoundary>
      <Suspense fallback={<RouteLoading />}>
        {isAdminHost ? <AdminShell /> : <QianzhiIslandProvider><App /></QianzhiIslandProvider>}
      </Suspense>
      {!isAdminHost ? <SiteIntro /> : null}
      <TestSwitchFab />
    </RouteErrorBoundary>
    {!isAdminHost ? <PaperToaster /> : null}
    <DialogHost />
  </AuthProvider></HashRouter></React.StrictMode>
);
