import { Suspense, useEffect, useState } from 'react';
import { DEFAULT_BANNER_TEXT, resolveBrandTitle, resolveBrandSubtitle } from '../lib/brand';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import GlassButton from '../components/glass/GlassButton';
import { GlassButton as LiquidGlassButton } from '../components/liquid-glass';
import BrandMark from '../components/BrandMark';
import { createPortal } from 'react-dom';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import Login from './Login';
import GuestLoveWall from './GuestLoveWall';
import DmAppOnlyNotice from '../components/DmAppOnlyNotice';
import VisitCounter from '../components/VisitCounter';
import DitherVeil from '../components/fx4/DitherVeil';
import { useScrollLock } from '../lib/useScrollLock';
import GuestPosts from './GuestPosts';
import './GuestBrowse.css';
import './Guest.cruip.css';

// 液态玻璃演示页：纯本地静态演示，不接后端、不读用户数据，游客可进。
// 与 App.tsx 里的 import 表达式指向同一模块，共用同一个分块；
// 游客壳自己的路由白名单（本文件下方 <Routes>）没有这条时，
// /liquid-glass 会落进 * 兜底，显示“需要登录后查看”。
const LiquidGlassPage = lazyWithRetry(() => import('./LiquidGlass'));

type Notice = { id?: number | string; title?: string | null; content?: string | null; created_at?: string | null };
type Props = {
  nickname: string;
  expiresAt: number;
  siteConfig: any;
  showLoveWall: boolean;
  showAnnouncements: boolean;
  // P1-5：配置未知（从未成功拿到配置又刷新失败）时为 true；与“明确关闭”区分开。
  siteConfigUnknown?: boolean;
  onRetrySiteConfig?: () => void;
  loginOpen: boolean;
  loginEnabled: boolean;
  onOpenLogin: () => void;
  onCloseLogin: () => void;
  onExit: () => void;
};

function GuestHome({ siteConfig, onLoginRequired, showLoveWall, showAnnouncements }: {
  siteConfig: any;
  onLoginRequired: () => void;
  showLoveWall: boolean;
  showAnnouncements: boolean;
}) {
  const notices = showAnnouncements && Array.isArray(siteConfig?.notices) ? siteConfig.notices as Notice[] : [];
  const title = resolveBrandTitle(siteConfig?.site_title);
  const subtitle = resolveBrandSubtitle(siteConfig?.site_subtitle);
  const configuredBanner = typeof siteConfig?.home_banner_text === 'string' ? siteConfig.home_banner_text.trim() : '';
  const banner = !configuredBanner || /^(测试|test|demo)$/i.test(configuredBanner)
    ? DEFAULT_BANNER_TEXT
    : configuredBanner;
  const bannerUrl = typeof siteConfig?.home_banner_url === 'string' && /^https?:\/\//.test(siteConfig.home_banner_url)
    ? siteConfig.home_banner_url : '';

  return (
    <main className="guest-main">
      <section className="guest-cruip-hero" aria-label={`${title} 社区介绍`}>
        <div className="guest-cruip-hero-copy">
          <span className="guest-eyebrow">{title.toUpperCase()} · OPEN COMMUNITY</span>
          <h1>{banner}</h1>
          <p>{subtitle}。浏览公开内容，发现正在发生的分享与故事。</p>
          <div className="guest-cruip-hero-actions">
            {/* 液态玻璃第一批：两个 hero 按钮换 GlassButton asChild 包 NavLink（路由不变）；
                主按钮 tinted 沿用 NavLink 自身的深色底，次按钮 clear 玻璃配白底 */}
            <LiquidGlassButton asChild size="lg" material="tinted"><NavLink to="/feed" className="guest-button guest-button-primary">浏览动态 <span aria-hidden="true">↗</span></NavLink></LiquidGlassButton>
            {showAnnouncements && <LiquidGlassButton asChild size="lg" material="clear"><NavLink to="/board" className="guest-button guest-button-secondary">查看公告</NavLink></LiquidGlassButton>}
          </div>
        </div>
        {bannerUrl ? (
          <figure
            className="guest-cruip-hero-visual"
            /* 圆角不只依赖懒加载的 Guest.cruip.css：分块晚到 / 失败时横幅图也会是直角边，
               行内写死全站卡片口径，样式表里的 20px / 移动端 16px 仍为准（同值，不冲突）。 */
            style={{ borderRadius: 'var(--kb-radius, 20px)' }}
          >
            <img src={bannerUrl} alt="" fetchPriority="high" decoding="async" />
          </figure>
        ) : null}
      </section>

      <section className="guest-quick-section" aria-label="快捷入口">
        <div className="guest-section-heading">
          <div><span className="guest-eyebrow">START EXPLORING</span><h2>从这里开始</h2><p>先看看大家正在分享什么。</p></div>
          <span className="guest-section-index">01 / EXPLORE</span>
        </div>
        <div className="guest-quick-grid">
          <NavLink to="/feed" className="guest-quick-card"><span className="guest-quick-icon">↗</span><strong>社区动态</strong><small>看看最近的新鲜事</small></NavLink>
          <NavLink to="/daily" className="guest-quick-card"><span className="guest-quick-icon">☼</span><strong>日常片段</strong><small>发现生活里的小事</small></NavLink>
          <button type="button" className="guest-quick-card is-locked" onClick={onLoginRequired}><span className="guest-quick-icon">◎</span><strong>认识成员</strong><small>登录后探索成员主页</small></button>
          {showLoveWall ? <NavLink to="/love-wall" className="guest-quick-card"><span className="guest-quick-icon">♡</span><strong>表白墙</strong><small>阅读公开的心意</small></NavLink> : <button type="button" className="guest-quick-card is-locked" onClick={onLoginRequired}><span className="guest-quick-icon">♡</span><strong>表白墙</strong><small>暂未开放游客浏览</small></button>}
        </div>
      </section>

      <div className="guest-home-layout">
        <div className="guest-home-feed">
          <GuestPosts section="all" onLoginRequired={onLoginRequired} />
        </div>

        <aside className="guest-home-aside">
          {showAnnouncements && (
            <section className="guest-panel guest-announcements">
              <header className="guest-panel-heading">
                <div><span className="guest-eyebrow">UPDATES</span><h2>最近公告</h2></div>
                <NavLink to="/board" className="guest-inline-link">全部 ↗</NavLink>
              </header>
              {notices.length ? notices.slice(0, 3).map((notice, index) => (
                <article className="guest-notice-row" key={notice.id ?? index}>
                  <span className="guest-notice-marker" />
                  <div>
                    {notice.title && <h3>{notice.title}</h3>}
                    <p>{notice.content || '查看公告详情，了解最新消息。'}</p>
                    {notice.created_at && <time>{new Date(notice.created_at).toLocaleDateString()}</time>}
                  </div>
                </article>
              )) : <p className="guest-empty-note">暂时没有新的公开公告。</p>}
            </section>
          )}

          <div className="guest-aside-note">
            <span className="guest-note-dot" />
            游客可以浏览公开内容。登录后点赞、评论与发布。
          </div>
        </aside>
      </div>

      <section className="guest-cruip-cta" aria-label="加入社区">
        <span className="guest-eyebrow">JOIN {title.toUpperCase()}</span>
        <h2>准备好加入了吗？</h2>
        <p>登录后点赞、评论与发布，认识更多同学。</p>
        <div className="guest-cruip-hero-actions">
          <button type="button" className="guest-button guest-button-primary" onClick={onLoginRequired}>登录 / 注册</button>
          <NavLink to="/feed" className="guest-button guest-button-secondary">继续浏览动态</NavLink>
        </div>
      </section>

      <footer className="guest-footer guest-cruip-footer">
        <div className="guest-cruip-footer-brand">
          <BrandMark className="guest-brand-mark" size={42} />
          <div><strong>{title}</strong><span>{subtitle}</span></div>
        </div>
        <nav className="guest-cruip-footer-nav" aria-label="游客页脚导航">
          <NavLink to="/home">首页</NavLink>
          <NavLink to="/feed">动态</NavLink>
          <NavLink to="/daily">日常</NavLink>
          {showLoveWall && <NavLink to="/love-wall">表白墙</NavLink>}
          {showAnnouncements && <NavLink to="/board">公告</NavLink>}
        </nav>
      </footer>
    </main>
  );
}

function GuestBoard({ siteConfig }: { siteConfig: any }) {
  const notices = (Array.isArray(siteConfig?.notices) ? siteConfig.notices : []) as Notice[];
  return (
    <main className="guest-cruip-board">
      <header className="guest-cruip-section-head">
        <span className="guest-eyebrow">PUBLIC ANNOUNCEMENTS</span>
        <h1>公告</h1>
        <p>仅展示网站允许公开浏览的管理员公告。</p>
      </header>
      <section className="guest-cruip-board-card">
        {notices.length ? notices.map((notice, index) => (
          <article key={notice.id ?? index} className="guest-cruip-board-row">
            {notice.title && <h2>{notice.title}</h2>}
            <p>{notice.content}</p>
            {notice.created_at && <time>{new Date(notice.created_at).toLocaleString()}</time>}
          </article>
        )) : <p className="guest-cruip-board-empty">暂时没有公开公告。</p>}
      </section>
      {/* P3-5：服务端上限 8 条不动（放宽须产品定数字），只在底下注明口径。 */}
      <p style={{ marginTop: 12, textAlign: 'center', color: '#a0a7af', fontSize: 11 }}>仅展示最近 8 条公告</p>
    </main>
  );
}

// P1-5：配置未知时的加载/重试态——不渲染 GuestUnavailable 的“管理员关闭”文案，
// 配置本身可能只是网络问题拉不到，不是真的关了。
function GuestConfigLoading({ onRetry }: { onRetry?: () => void }) {
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '36px 18px', textAlign: 'center', color: '#697386' }}>
      <div style={{ fontSize: 26, marginBottom: 8 }}>◌</div>
      <h2 style={{ color: '#303846', fontSize: 18, margin: '0 0 8px' }}>公开内容正在加载</h2>
      <p style={{ fontSize: 13, lineHeight: 1.7, margin: '0 0 16px' }}>网络好像有点问题。</p>
      <button
        type="button"
        onClick={() => onRetry?.()}
        style={{ minHeight: 39, padding: '0 16px', border: '1px solid #e5e8eb', borderRadius: 999, background: '#fff', color: '#56616c', font: 'inherit', fontSize: 12, fontWeight: 650, cursor: 'pointer' }}
      >
        重新加载
      </button>
    </main>
  );
}

function GuestUnavailable() {
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '36px 18px', textAlign: 'center', color: '#697386' }}>
      <div style={{ fontSize: 26, marginBottom: 8 }}>◌</div>
      <h2 style={{ color: '#303846', fontSize: 18, margin: '0 0 8px' }}>暂未开放游客浏览</h2>
      <p style={{ fontSize: 13, lineHeight: 1.7, margin: 0 }}>管理员暂时关闭了这部分公开内容。</p>
    </main>
  );
}

function GuestLoginPrompt({ title, message, loginEnabled, onLoginRequired }: {
  title: string;
  message?: string;
  loginEnabled: boolean;
  onLoginRequired: () => void;
}) {
  return (
    <main className="guest-login-prompt">
      <span className="guest-eyebrow">MEMBERS ONLY</span>
      <h1>{title}</h1>
      <p>{message ?? '这一页需要登录后查看。登录后点赞、评论与发布，解锁完整功能。'}</p>
      <div className="guest-cruip-hero-actions">
        {loginEnabled && <button type="button" className="guest-button guest-button-primary" onClick={onLoginRequired}>登录 / 注册</button>}
        <NavLink to="/home" className="guest-button guest-button-secondary">回首页看看</NavLink>
      </div>
    </main>
  );
}

// P3-16：离线横条——监听 online/offline 事件（与 guestPresence 的唤醒逻辑
// 同款信号源），离线时提示内容可能不是最新，恢复后消失。
function OfflineBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" style={{ padding: '8px 14px', background: '#fff7e6', borderBottom: '1px solid #f0dfba', color: '#8a6d1b', fontSize: 12, textAlign: 'center' }}>
      当前已离线，内容可能不是最新
    </div>
  );
}

export default function GuestBrowse({
  nickname, expiresAt, siteConfig, showLoveWall, showAnnouncements,
  siteConfigUnknown, onRetrySiteConfig,
  loginOpen, loginEnabled, onOpenLogin, onCloseLogin, onExit,
}: Props) {
  // P1-5：siteConfig 为空即配置未知（开关状态还不知道），不要按“已关闭”渲染。
  const configUnknown = siteConfigUnknown === true || siteConfig == null;
  // 游客登录框打开时锁住背后页面滚动（以前没锁，滑登录框会连带滑走页面）。
  useScrollLock(loginOpen);
  function requestLogin() {
    onOpenLogin();
  }
  const siteTitle = resolveBrandTitle(siteConfig?.site_title);
  const siteSubtitle = resolveBrandSubtitle(siteConfig?.site_subtitle);

  return (
    <div className="guest-shell fx4-dither-host kb1 kb1-guest">
      <OfflineBanner />
      {/* fx4 批次4（303）：背景抖动渐变幕——点阵抖动色晕缓缓流动，pointer-events none；
          游客页内容与导航零改动 */}
      <DitherVeil />
      <header className="guest-header">
        <NavLink to="/home" className="guest-brand">
          <BrandMark className="guest-brand-mark" size={42} />
          <span className="guest-brand-copy"><strong>{siteTitle}</strong><small>{siteSubtitle}</small></span>
        </NavLink>
        <div className="guest-header-status">
          <span className="guest-status-label">访客浏览</span>
          <span className="guest-status-detail">{nickname} · {new Date(expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} 后退出</span>
        </div>
        <div className="guest-header-actions">
          {loginEnabled && <button type="button" className="guest-button guest-button-primary" onClick={requestLogin}>登录 / 注册</button>}
        </div>
      </header>

      <nav className="guest-nav" aria-label="游客浏览导航">
        {[
          { to: '/home', label: '首页' },
          { to: '/feed', label: '动态' },
          { to: '/daily', label: '日常' },
          ...(showLoveWall ? [{ to: '/love-wall', label: '表白墙' }] : []),
          ...(showAnnouncements ? [{ to: '/board', label: '公告' }] : []),
        ].map(item => (
          <NavLink key={item.to} to={item.to} end={item.to === '/home'} className={({ isActive }) => isActive ? 'guest-nav-link is-active' : 'guest-nav-link'}>
            {item.label}
          </NavLink>
        ))}
      </nav>

      <Routes>
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route path="/home" element={<GuestHome siteConfig={siteConfig} onLoginRequired={requestLogin} showLoveWall={showLoveWall} showAnnouncements={showAnnouncements} />} />
        <Route path="/feed" element={<GuestPosts section="feed" onLoginRequired={requestLogin} />} />
        <Route path="/daily" element={<GuestPosts section="daily" onLoginRequired={requestLogin} />} />
        <Route path="/love-wall" element={showLoveWall ? <GuestLoveWall onLoginRequired={requestLogin} /> : configUnknown ? <GuestConfigLoading onRetry={onRetrySiteConfig} /> : <GuestUnavailable />} />
        <Route path="/board" element={showAnnouncements ? <GuestBoard siteConfig={siteConfig} /> : configUnknown ? <GuestConfigLoading onRetry={onRetrySiteConfig} /> : <GuestUnavailable />} />
        <Route path="/songs" element={<GuestLoginPrompt title="歌声墙" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
        <Route path="/timeline" element={<GuestLoginPrompt title="回忆" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
        <Route path="/timeline/:uid" element={<GuestLoginPrompt title="回忆" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
        <Route path="/events" element={<GuestLoginPrompt title="活动" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
        <Route path="/calendar" element={<GuestLoginPrompt title="日历" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
        <Route path="/me" element={<GuestLoginPrompt title="我的" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
        <Route path="/me/*" element={<GuestLoginPrompt title="我的" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
        <Route path="/liquid-glass" element={<Suspense fallback={<div style={{ padding: '36px 18px', textAlign: 'center', color: '#697386' }}>正在打开液态玻璃…</div>}><LiquidGlassPage /></Suspense>} />
        {/* P2-6：私信类深链不落 * 兜底，直接告诉游客私信只在 App 内提供。 */}
        <Route path="/chat" element={<DmAppOnlyNotice variant="guest" />} />
        <Route path="/chat/*" element={<DmAppOnlyNotice variant="guest" />} />
        <Route path="/friends" element={<DmAppOnlyNotice variant="guest" />} />
        <Route path="/friends/*" element={<DmAppOnlyNotice variant="guest" />} />
        <Route path="/messages" element={<DmAppOnlyNotice variant="guest" />} />
        <Route path="/messages/*" element={<DmAppOnlyNotice variant="guest" />} />
        <Route path="*" element={<GuestLoginPrompt title="没找到这一页" message="可能是地址不对，或这部分内容需要登录后查看。先回首页看看公开内容吧。" loginEnabled={loginEnabled} onLoginRequired={requestLogin} />} />
      </Routes>

      <div className="guest-bottom-note">
        公开内容只读 · 登录后解锁完整互动与个人功能
        <button type="button" className="guest-exit-link" onClick={onExit}>结束游客浏览</button>
      </div>
      <VisitCounter />

      {/* P3-10：登录浮层走 portal 到 body，不再依赖“祖先无 transform”才安全。 */}
      {!loginEnabled && loginOpen && createPortal((
        <div role="dialog" aria-modal="true" onClick={onCloseLogin} style={{
          position: 'fixed', inset: 0, zIndex: 1100, display: 'flex', alignItems: 'center',
          justifyContent: 'center', padding: 20, background: 'rgba(20,28,40,.42)', backdropFilter: 'blur(10px)',
          overscrollBehavior: 'contain',
        }}>
          <section onClick={event => event.stopPropagation()} style={{ maxWidth: 360, width: '100%', background: '#fff', borderRadius: 20, padding: 22, textAlign: 'center' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>登录入口暂未开放</h2>
            <p style={{ color: '#697386', fontSize: 13, lineHeight: 1.7 }}>管理员暂时关闭了登录与注册入口，请稍后再来。</p>
            <GlassButton type="button" variant="warm" onClick={onCloseLogin}>知道了</GlassButton>
          </section>
        </div>
      ), document.body)}

      {loginOpen && loginEnabled && createPortal((
        <div role="dialog" aria-modal="true" aria-label="登录或注册" onClick={onCloseLogin} style={{
          position: 'fixed', inset: 0, zIndex: 1100, overflowY: 'auto', overscrollBehavior: 'contain',
          background: 'rgba(20,28,40,.72)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
        }}>
          <button type="button" onClick={onCloseLogin} aria-label="关闭登录窗口" style={{
            position: 'fixed', top: 'max(14px, env(safe-area-inset-top))', right: 14, zIndex: 1102,
            width: 40, height: 40, borderRadius: 999, border: '1px solid #e3e7ee',
            background: 'rgba(255,255,255,.92)', color: '#303846', fontSize: 18,
          }}>×</button>
          <div onClick={event => event.stopPropagation()}>
            <Login siteTitle={siteConfig?.site_title} siteSubtitle={siteConfig?.site_subtitle} />
          </div>
        </div>
      ), document.body)}
    </div>
  );
}
