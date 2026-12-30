import { RouteLoading } from './components/fx/Skeleton';
import React, { Suspense, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, useLocation } from 'react-router-dom';
const App = lazyWithRetry(() => import('./App'));
const IntroAnimation = lazyWithRetry(() => import('./components/IntroAnimation'));
import { AuthProvider, useAuth } from './auth';
import { DialogHost } from './lib/dialog';
import FxToaster from './components/fx3/FxToaster';
import ErrorBoundary from './components/ErrorBoundary';
import { lazyWithRetry } from './lib/lazyWithRetry';
import TestSwitchFab from './components/TestSwitchFab';
import { getWallpaper } from './lib/wallpaper';
import { applyWallpaperMaterial, readCachedTokens } from './lib/wallpaperTheme';
import { initColorScheme } from './lib/colorScheme';
import { applyFontSize, readFontSize } from './lib/fontSize';
import { initPerfMonitor } from './lib/perfMonitor';

// 前端监控（RUM + 报错上报，免费/开源，见 src/lib/perfMonitor.ts）：
// 只采指标数值与脱敏路由/报错，不采隐私数据；上报失败不影响页面。
try { initPerfMonitor(); } catch { /* ignore */ }
/* Global foundation and legacy compatibility sheets. Keep their order stable. */
/* mobile-polish was previously linked from index.html ahead of the bundle CSS;
   it is now the first import so it stays ahead in the single inlined bundle. */
import './mobile-polish.css';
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

import './styles-fullheight-dialogs.css';

/* Canonical public-site design system; keep last to prevent legacy theme collisions. */
import './styles-quiet-premium.css';
import './styles-quiet-editorial-detail.css';
import './styles-quiet-community-detail.css';
import './styles-archive.css';
import './styles-motion-premium.css'; // Final motion layer: keep after all visual overrides.
import './styles-ui-foundation.css'; // Scoped public-page polish; leaves Dock and admin styles untouched.
/* 去 AI 味第 1 批：DESIGN.md §3 令牌落到 :root（只定义变量，不改任何现有样式）。 */
import './styles-deai.css';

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
/* 字体大小缩放层：zoom 内容区，Dock/私聊页不在作用域内。 */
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

// 换壁纸 Material You 适配：首帧前同步套缓存 token，刷新不闪烁；
// 缓存未命中时由 App 动态加载分析模块补算。
try { applyWallpaperMaterial(readCachedTokens(getWallpaper())); } catch { /* ignore */ }
// 外观偏好首帧前套用（个人中心与设置作用域），刷新不闪烁。
try { initColorScheme(); } catch { /* ignore */ }

// Sonner Toast（139 ToastStack 呈现升级在 FxToaster：最多 3 条堆叠、方向 A 白卡+色点、
// 手机底部避让 Dock；纸面冷白底色沿用 styles-toast.css）。
// 主站根部挂一个。
function PaperToaster() {
  return <FxToaster />;
}

// 开场动画（方向一：品牌浮现）：每次冷打开播一次，
// 同一标签页会话内只播一次，点按跳过。IntroAnimation 自己管淡出，
// 这里只负责挂载与会话去重。
function SiteIntro() {
  const { guest } = useAuth();
  const [show, setShow] = useState<boolean>(() => {
    try { return !sessionStorage.getItem('qz_intro_seen_v1'); } catch { return true; }
  });
  function done() {
    try { sessionStorage.setItem('qz_intro_seen_v1', '1'); } catch {}
    setShow(false);
  }
  // P1-8：游客自动入站成功（guest 一出现）就立即结束开场动画，不挡游客首屏；
  // 其余逻辑不动：同一标签页只播一次、点按跳过、减弱动效跳过、成员正常播放。
  useEffect(() => {
    if (guest) done();
  }, [guest]);
  if (!show) return null;
  return (
    <Suspense fallback={null}>
      <IntroAnimation onDone={done} />
    </Suspense>
  );
}

// 字体大小设置启动时重读套用（缩放系数写 --qz-font-scale，见
// lib/fontSize.ts），否则刷新后回到默认、当次设置白调。设备级存储，
// 不并入云端同步。
applyFontSize(readFontSize());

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
        <App />
      </Suspense>
      <SiteIntro />
      <TestSwitchFab />
    </RouteErrorBoundary>
    <PaperToaster />
    <DialogHost />
  </AuthProvider></HashRouter></React.StrictMode>
);
