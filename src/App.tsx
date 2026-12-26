import { errorMessage } from './lib/errorMessage';
import { Suspense, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import FloatingDock from './components/FloatingDock';
import CodeInput from './components/CodeInput';
import { EASE } from './lib/motion';
import { isSiteAdmin } from './lib/roles';
import {
  pageStackCoverAnimate,
  pageStackCoverInitial,
  pageStackDuration,
  pageStackFadeAnimate,
  pageStackFadeExit,
  pageStackFadeInitial,
  pageStackRecedeExit,
  pageStackReducedExit,
} from './components/fx6/transitions/FreeFxTransitions';
import { supabase } from './lib/supabase';
import { detectInstalledApp, detectInstalledAdminApp, isBelowMinCode, isInApp, isNewerAppCode } from './lib/installedApp';
import { CallProvider } from './lib/call';
import { GroupCallProvider } from './lib/groupCall';
import { startSitePresence } from './lib/sitePresence';
import { startGuestPresence } from './lib/guestPresence';
import { clearGuestEndedReason, readGuestEndedReason, type GuestEndedReason } from './lib/guestSession';
import { useAuth } from './auth';
import { getWallpaper } from './lib/wallpaper';
import { applyWallpaperMaterial, isDefaultWhiteWallpaper, readCachedTokens, storeCachedTokens } from './lib/wallpaperTheme';
import { readCachedUserPreferences, resolveMotionReduced, useQuietHoursActive } from './lib/userPreferences';
import { useIslandActions } from './lib/island';
import { showIslandAlert } from './components/QianzhiIslandAlert';
import { createIslandAlertScheduler } from './components/islandAlertScheduler';
import { MENTION_ALERT_PRIORITY, MENTION_BANNER_TIMING, messageMentionsUser } from './components/islandMention';
import { createCountdownIslandActivity, resolveCountdownLabel } from './components/QianzhiIslandCountdownActivity';
import { haptic } from './lib/haptics';
import { createUploadIslandActivity } from './components/QianzhiIslandUploadActivity';
import { createDownloadIslandActivity } from './components/QianzhiIslandDownloadActivity';
import { createVoiceRecordingIslandActivity } from './components/QianzhiIslandVoiceRecordingActivity';
import { createPausableDismissTimer } from './components/islandTaskDismissTimer';
import type { MediaDownloadIslandEvent, MediaUploadIslandEvent } from './lib/media';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { preloadRoute, preloadRouteData, warmRoute } from './lib/routePreload';
// 只在特定时刻才出现的覆盖层/弹窗：懒加载，不占首屏包体积。
// （WelcomeOverlay、GuideCarousel、WallpaperOnboarding、LoginSuccessOverlay、
//  BroadcastPopup、AppAnnouncementDialog 首次打开时才下载对应分包。）
const WallpaperOnboarding = lazyWithRetry(() => import('./components/WallpaperOnboarding'));
const WelcomeOverlay = lazyWithRetry(() => import('./components/WelcomeOverlay'));
const GuideCarousel = lazyWithRetry(() => import('./components/GuideCarousel'));
const BroadcastPopup = lazyWithRetry(() => import('./components/BroadcastPopup'));
const AppAnnouncementDialog = lazyWithRetry(() => import('./components/AppAnnouncementDialog'));
const LoginSuccessOverlay = lazyWithRetry(() => import('./components/LoginSuccessOverlay'));
import BlurText from './components/fx/BlurText';
import ShinyText from './components/fx/ShinyText';
import { DelayedPageSkeleton, RouteTransitionSkeleton } from './components/fx/Skeleton';
import AppUpdateDialog from './components/AppUpdateDialog';
import WebSyncDialog from './components/WebSyncDialog';
import { decideWebSync, fetchLocalWebBuild, fetchRemoteWebVersion, getSyncBridge, WEB_BASE_URL, WEB_MANIFEST_URL, type WebVersionInfo } from './lib/webSync';
import bgUrl from './assets/bg.jpg';
const Login = lazyWithRetry(() => import('./pages/Login'));
const AuthAuthorize = lazyWithRetry(() => import('./pages/AuthAuthorize'));
import GuestNicknameDialog from './components/GuestNicknameDialog';
const GuestBrowse = lazyWithRetry(() => import('./pages/GuestBrowse'));
const Member = lazyWithRetry(() => import('./pages/Member'));
const MyProfile = lazyWithRetry(() => import('./pages/MyProfile'));
const Timeline = lazyWithRetry(() => import('./pages/Timeline'));
const AlbumDetail = lazyWithRetry(() => import('./pages/AlbumDetail'));
const Discover = lazyWithRetry(() => import('./pages/Discover'));
const Friends = lazyWithRetry(() => import('./pages/Friends'));
const Chat = lazyWithRetry(() => import('./pages/Chat'));
const Home = lazyWithRetry(() => import('./pages/Home'));
const Capsule = lazyWithRetry(() => import('./pages/Capsule'));
const MemoryCalendar = lazyWithRetry(() => import('./pages/MemoryCalendar'));
const Wishes = lazyWithRetry(() => import('./pages/Wishes'));
const Events = lazyWithRetry(() => import('./pages/Events'));
const Greetings = lazyWithRetry(() => import('./pages/Greetings'));
const MeHub = lazyWithRetry(() => import('./pages/MeHub'));
const MeContent = lazyWithRetry(() => import('./pages/MeContent'));
const MePosts = lazyWithRetry(() => import('./pages/MePosts'));
const MeFavorites = lazyWithRetry(() => import('./pages/MeFavorites'));
const MeGreetings = lazyWithRetry(() => import('./pages/MeGreetings'));
const MeNotifications = lazyWithRetry(() => import('./pages/MeNotifications'));
const Topics = lazyWithRetry(() => import('./pages/Topics'));
const MeFeedback = lazyWithRetry(() => import('./pages/MeFeedback'));
const MeAccount = lazyWithRetry(() => import('./pages/MeAccount'));
const MeSettings = lazyWithRetry(() => import('./pages/MeSettings'));
const MePrivacy = lazyWithRetry(() => import('./pages/MePrivacy'));
const MeDevices = lazyWithRetry(() => import('./pages/MeDevices'));
const MeGeneral = lazyWithRetry(() => import('./pages/MeGeneral'));
const MeNotifySettings = lazyWithRetry(() => import('./pages/MeNotifySettings'));
const MeGrowth = lazyWithRetry(() => import('./pages/MeGrowth'));
import ErrorBoundary from './components/ErrorBoundary';
const Board = lazyWithRetry(() => import('./pages/Board'));
const Jobs = lazyWithRetry(() => import('./pages/Jobs'));
const JobDetail = lazyWithRetry(() => import('./pages/JobDetail'));
const JobStatus = lazyWithRetry(() => import('./pages/JobStatus'));
const HotSnippets = lazyWithRetry(() => import('./pages/HotSnippets'));
const LoveWall = lazyWithRetry(() => import('./pages/LoveWall'));
const Explore = lazyWithRetry(() => import('./pages/Explore'));
const QuestionBox = lazyWithRetry(() => import('./pages/QuestionBox'));
const FateNotebook = lazyWithRetry(() => import('./pages/FateNotebook'));
const Surveys = lazyWithRetry(() => import('./pages/Surveys'));
const SurveyDetail = lazyWithRetry(() => import('./pages/SurveyDetail'));
const SongWall = lazyWithRetry(() => import('./pages/SongWall'));
const Daily = lazyWithRetry(() => import('./pages/Daily'));
const ParticleFlower = lazyWithRetry(() => import('./pages/ParticleFlower'));
const AirInk = lazyWithRetry(() => import('./pages/AirInk'));
const LiquidGlassPage = lazyWithRetry(() => import('./pages/LiquidGlass'));
import { alertDialog } from './lib/dialog';
import { DM_APP_ONLY_MESSAGE } from './components/DmAppOnlyNotice';
import { resolveApproximateRegion, resolveRegionByNetwork, saveSharedRegion } from './lib/location';
const GlobalSearch = lazyWithRetry(() => import('./components/GlobalSearch'));
import MusicIsland from './components/MusicIsland';
import { BRAND_NAME, BRAND_SUBTITLE, DEFAULT_BANNER_TEXT, resolveBrandTitle, resolveBrandSubtitle } from './lib/brand';

// Dock 保留四个高频入口：首页、发现、私聊、我的。（2026-11-15 用户定：
// 第二栏改回「发现」，取代 PR #518 的「回忆」；「回忆」入口在「我的 → 内容管理」。
// 2026-12-13 用户定：长按 Dock 的玻璃快捷面板整个删掉，只把「消息」移到私聊页。
// 「班级」取消——成员列表页已在 PR #462 下线，不恢复。
// 2026-12-26 用户定：私信仅 App 提供——网站版 Dock 不放「私聊」栏，只留三栏。
type DockKind = 'home' | 'memories' | 'explore' | 'friends' | 'me';
const TABS: { to: string; label: string; kind: DockKind }[] = [
  { to: '/home', label: '首页', kind: 'home' },
  { to: '/explore', label: '发现', kind: 'explore' },
  { to: '/friends', label: '私聊', kind: 'friends' },
  { to: '/me', label: '我的', kind: 'me' },
];

function DockIcon({ kind, unread = false }: {
  kind: DockKind;
  unread?: boolean;
}) {
  return (
    <span className="qz26-dock-icon-wrap">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
        strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {kind === 'home' && (
          <>
            <path d="m3.8 10.6 8.2-6.8 8.2 6.8v8.1a1.8 1.8 0 0 1-1.8 1.8H5.6a1.8 1.8 0 0 1-1.8-1.8v-8.1Z" />
            <path d="M9 20.5v-6.7h6v6.7" />
          </>
        )}
        {kind === 'explore' && (
          <>
            <circle cx="12" cy="12" r="8.5" />
            <path d="m15.7 8.3-2.4 5-5 2.4 2.4-5 5-2.4Z" />
          </>
        )}
        {kind === 'friends' && (
          <>
            <path d="M20 11.4a7.4 7.4 0 0 1-7.4 7.4H5l1.4-3.1A7.4 7.4 0 1 1 20 11.4Z" />
            <path d="M8.8 11.5h.1M12 11.5h.1M15.2 11.5h.1" strokeWidth="2.3" />
          </>
        )}
        {kind === 'me' && (
          <>
            <circle cx="12" cy="8" r="3.4" />
            <path d="M4.5 20c.8-3.1 3.4-4.9 7.5-4.9s6.7 1.8 7.5 4.9" />
          </>
        )}
        {kind === 'memories' && (
          <>
            <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
            <circle cx="9" cy="10" r="1.6" />
            <path d="m4.5 17.2 4.6-4.1 3.2 2.9 2.2-2 4.9 4.2" />
          </>
        )}
      </svg>
      {unread && <i className="qz26-dock-unread" />}
    </span>
  );
}

// 从 UA 里提取设备型号（如 Android 的机型标识），供管理员在成员管理里查看
function parseDevice(ua: string): string {
  const m = ua.match(/Android [\d.]+; ([^;)]+)/);
  if (m) return m[1].trim().slice(0, 40);
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Windows/.test(ua)) return 'Windows 电脑';
  if (/Mac OS/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Linux';
  return '';
}

function isTabActive(tab: string, path: string) {
  if (tab === '/home') return path.startsWith('/home') || path.startsWith('/board');
  if (tab === '/board') return path.startsWith('/board');
  // 注意：/feed 不属于发现栏——动态页是独立的一级内容页，之前把它算进发现，
  // 导致在动态页 Dock 还高亮「发现」，误导当前所在页面。
  if (tab === '/explore') return ['/explore','/albums','/hot','/greetings','/events','/capsule','/wishes','/particle-flower','/air-ink','/liquid-glass','/calendar','/love-wall','/fate-notebook','/surveys'].some(p => path.startsWith(p));
  if (tab === '/friends') return ['/friends','/chat'].some(p => path.startsWith(p));
  if (tab === '/me') return path.startsWith('/me') && !path.startsWith('/me/notifications');
  return path === tab;
}

// 私聊红点：任一会话有未读数即亮。复用私聊页同一 RPC，不新增表与字段。
// 岛上未读角标还要总数，所以这里返回计数，红点用 count > 0。
async function fetchMessageUnreadCount(client: typeof supabase, uid: string): Promise<number> {
  try {
    const { data, error } = await client.rpc('my_conversations');
    if (error) return 0;
    const conversations = (data ?? []) as Array<Record<string, unknown>>;
    // 点9：免打扰会话的未读不亮 Dock 红点，也不计入岛上未读角标。
    return conversations.reduce(
      (sum, item) => sum + (item.muted === true ? 0 : Math.max(0, Number(item.unread_count ?? 0) || 0)),
      0,
    );
  } catch {
    return 0;
  }
}

// 切页回顶：点链接进新页面时回到顶部；浏览器前进/后退（POP）时保持原来的滚动位置，
// 比如从动态详情返回列表时还停在刚才那条附近。没有这个，/feed、/me 等页从别处跳过来会停在半中间。
// 回顶跟显示中的路由走（不是地址刚变的瞬间），否则旧页还在屏幕上时就会先被顶到顶部。
function ScrollToTopOnPush({ pathname }: { pathname: string }) {
  const navType = useNavigationType();
  useEffect(() => {
    if (navType !== 'POP') window.scrollTo(0, 0);
  }, [pathname, navType]);
  return null;
}

// 密码重置：从重置邮件点链接回来（URL 带 code），在这里设置新密码
function ResetPassword({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ok, setOk] = useState(false);
  const [totpNeeded, setTotpNeeded] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  async function doReset() {
    if (pw.length < 8) return setErr('密码至少 8 位');
    if (pw !== pw2) return setErr('两次输入的密码不一致');
    setErr(''); setBusy(true);
    try {
      // 账号绑了身份验证器时，重置链接的会话还要再过动态码，服务端才允许改密码。
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
        if (!/^\d{6}$/.test(totpCode.trim())) {
          setTotpNeeded(true);
          setErr('这个账号已开启身份验证器，请输入验证器上的 6 位动态码完成重设。');
          return;
        }
        const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
        if (factorsError) throw factorsError;
        const factor = (factors?.totp ?? []).find((item) => item.status === 'verified');
        if (!factor) throw new Error('totp factor missing');
        const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: factor.id });
        if (challengeError || !challenge?.id) throw challengeError ?? new Error('challenge failed');
        const { error: verifyError } = await supabase.auth.mfa.verify({
          factorId: factor.id,
          challengeId: challenge.id,
          code: totpCode.trim(),
        });
        if (verifyError) {
          setTotpCode('');
          setErr('动态码不正确或已过期，请用最新动态码重试。');
          return;
        }
      }
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) {
        if (/aal2|insufficient_aal/i.test(error.message)) {
          setTotpNeeded(true);
          setErr('这个账号已开启身份验证器，请输入验证器上的 6 位动态码完成重设。');
          return;
        }
        throw error;
      }
      setOk(true);
    } catch (resetError) {
      setErr('设置失败：' + errorMessage(resetError, '网络错误') + '（链接可能过期了，重新发一封重置邮件吧）');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ minHeight: '72vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="login-card">
        <h1 style={{ fontSize: 20 }}>重置密码</h1>
        <p className="sub">设 置 新 密 码</p>
        {ok ? (<>
          <p className="priv-note">✓ 密码已重置，下次用新密码登录</p>
          <button className="pri" onClick={onDone}>进入 {BRAND_NAME}</button>
        </>) : (<>
          <label>新密码</label>
          <input type="password" value={pw} onChange={e => setPw(e.target.value)} placeholder="至少 8 位"
            autoComplete="new-password" onKeyDown={e => e.key === 'Enter' && doReset()} />
          <label>确认新密码</label>
          <input type="password" value={pw2} onChange={e => setPw2(e.target.value)} placeholder="再输一次"
            autoComplete="new-password" onKeyDown={e => e.key === 'Enter' && doReset()} />
          {totpNeeded && (<>
            <label>身份验证器动态码</label>
            <CodeInput value={totpCode} onChange={setTotpCode} onEnter={doReset} />
            <p className="priv-note">这个账号已开启身份验证器，重置链接之外还要动态码才能设置新密码。</p>
          </>)}
          {err && <p className="err">{err}</p>}
          <button className="pri" disabled={busy} onClick={doReset}>{busy ? '设置中…' : '设置新密码'}</button>
        </>)}
      </div>
    </div>
  );
}

// 维护订阅确认 / 退订落地页（wo55-409/410）：维护模式下也要能打开，
// 不经过登录页与 MaintenanceScreen 的拦截，由 Shell 的 early return 直接放行。
function MaintenanceLinkPage({ mode }: { mode: 'confirm' | 'unsubscribe' }) {
  const [searchParams] = useSearchParams();
  const nav = useNavigate();
  const [status, setStatus] = useState<'loading' | 'ok' | 'already' | 'invalid'>('loading');
  const [serverMsg, setServerMsg] = useState('');
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token = searchParams.get('token') || '';
      if (!token) { if (!cancelled) setStatus('invalid'); return; }
      const rpcName = mode === 'confirm' ? 'public_confirm_maintenance_subscription' : 'public_unsubscribe_maintenance';
      // 新 RPC 尚未进生成的 database.types.ts，仓内同类调用一律用 as any。
      const { data, error } = await supabase.rpc(rpcName as any, { p_token: token });
      if (cancelled) return;
      if (error) { setStatus('invalid'); return; }
      const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? data as Record<string, unknown>
        : {};
      if (payload.ok === true) {
        setStatus(payload.already === true || typeof payload.already === 'string' ? 'already' : 'ok');
      } else {
        if (typeof payload.error === 'string' && payload.error) setServerMsg(payload.error);
        setStatus('invalid');
      }
    })();
    return () => { cancelled = true; };
  }, [mode, searchParams]);
  const title = mode === 'confirm' ? '确认订阅' : '退订通知';
  const text = status === 'loading' ? '正在处理，请稍候…'
    : mode === 'confirm'
      ? status === 'ok' ? '邮箱已确认，网站恢复后会发邮件通知你'
      : status === 'already' ? '这个邮箱已经确认过了'
      : serverMsg || '链接无效或已过期，请在维护页重新登记'
    : status === 'ok' ? '已退订，不会再收到恢复通知'
    : status === 'already' ? '你已经退订过了'
    : serverMsg || '链接无效，请检查链接是否完整';
  return (<><div className="glow" /><div style={{ minHeight: '72vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
    <div className="login-card" style={{ textAlign: 'center', width: '100%', maxWidth: 430 }}>
      <h1 style={{ fontSize: 22 }}>{title}</h1>
      <p className="sub">{BRAND_NAME} — {BRAND_SUBTITLE}</p>
      <p style={{ fontSize: 15, lineHeight: 1.8, margin: '18px 0 22px' }}>{text}</p>
      {status !== 'loading' && <button className="pri" onClick={() => nav('/')}>返回首页</button>}
    </div>
  </div></>);
}

// 一键下线落地页（wo55-418/420）：新设备邮件里的链接点开就是这一页。
// 点一下按钮才真的下线（不用 GET 直接吊销，避免邮件预取/爬虫误触发）；
// token 单次有效、24 小时过期，兑换走公开 RPC public_revoke_sessions_with_token。
function RevokeSessionsPage() {
  const [searchParams] = useSearchParams();
  const nav = useNavigate();
  const [status, setStatus] = useState<'idle' | 'busy' | 'ok' | 'invalid'>('idle');
  const [serverMsg, setServerMsg] = useState('');
  const token = searchParams.get('token') || '';
  async function revoke() {
    if (!token || status === 'busy') return;
    setStatus('busy'); setServerMsg('');
    // 新 RPC 尚未进生成的 database.types.ts，仓内同类调用一律用 as any。
    const { data, error } = await supabase.rpc('public_revoke_sessions_with_token' as any, { p_token: token });
    if (error) { setStatus('invalid'); return; }
    const payload = data && typeof data === 'object' && !Array.isArray(data)
      ? data as Record<string, unknown>
      : {};
    if (payload.ok === true) {
      setStatus('ok');
    } else {
      if (typeof payload.error === 'string' && payload.error) setServerMsg(payload.error);
      setStatus('invalid');
    }
  }
  const text = status === 'idle'
    ? '点下面的按钮，会把这个账号在全部设备上的登录全部下线，之后每台设备都要重新登录。'
    : status === 'busy' ? '正在下线全部会话，请稍候…'
    : status === 'ok' ? '已下线全部会话。如果刚才那次登录不是你本人操作的，账号已经安全了；请用新密码重新登录。'
    : serverMsg || '链接无效或已过期（链接只能用一次，24 小时内有效）。如果还需要下线全部会话，请去新设备邮件里点最新的链接，或联系管理员。';
  return (<><div className="glow" /><div style={{ minHeight: '72vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
    <div className="login-card" style={{ textAlign: 'center', width: '100%', maxWidth: 430 }}>
      <h1 style={{ fontSize: 22 }}>下线全部会话</h1>
      <p className="sub">{BRAND_NAME} — {BRAND_SUBTITLE}</p>
      <p style={{ fontSize: 15, lineHeight: 1.8, margin: '18px 0 22px' }}>{text}</p>
      {status === 'idle' && <button className="pri" disabled={!token} onClick={() => void revoke()}>确认下线全部会话</button>}
      {!token && status === 'idle' && <p style={{ fontSize: 14, lineHeight: 1.7, marginTop: 12 }}>链接里没有凭证，请检查链接是否完整。</p>}
      {status !== 'idle' && status !== 'busy' && <button className="pri" onClick={() => nav('/')}>返回首页</button>}
    </div>
  </div></>);
}

// 维护模式：主站默认显示维护页；管理员可进入 /admin，持有有效临时通行码的访客可临时绕过此页。
function MaintenanceScreen({ title, msg, allowCode, hasSession, onLogout, onAccessGranted }: { title: string; msg: string; allowCode: boolean; hasSession: boolean; onLogout: () => void; onAccessGranted: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [subBusy, setSubBusy] = useState(false);
  const [subNote, setSubNote] = useState('');
  const [subDone, setSubDone] = useState(false);
  const [subDoneMsg, setSubDoneMsg] = useState('已登记，请去邮箱点确认链接，确认后网站恢复时才会收到通知');
  async function subscribe() {
    const em = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { setSubNote('请填写正确的邮箱地址'); return; }
    setSubBusy(true); setSubNote('');
    try {
      const { data, error } = await supabase.functions.invoke('maintenance-subscribe', { body: { email: em } });
      if (error) throw error;
      const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? data as Record<string, unknown>
        : {};
      if (payload.ok === true) {
        setSubDoneMsg(payload.already === true ? '这个邮箱已经登记过了，请去邮箱点确认链接' : '已登记，请去邮箱点确认链接，确认后网站恢复时才会收到通知');
        setSubDone(true);
      } else {
        setSubNote(typeof payload.error === 'string' && payload.error ? payload.error : '登记失败，请稍后重试');
      }
    } catch {
      setSubNote('登记失败，请稍后重试');
    } finally { setSubBusy(false); }
  }
  async function redeem() {
    if (code.length !== 6 || [...code].some(ch => ch < '0' || ch > '9')) { setError('请输入完整的六位数验证码'); return; }
    setBusy(true); setError('');
    try {
      const { data, error: rpcError } = await supabase.rpc('maintenance_redeem_code', { p_code: code });
      if (rpcError) throw rpcError;
      const payload = data && typeof data === 'object' && !Array.isArray(data)
        ? data as Record<string, unknown>
        : {};
      if (payload.ok !== true || typeof payload.token !== 'string' || !payload.token) {
        setError(typeof payload.message === 'string' ? payload.message : '验证码无效、已过期或已撤销');
        return;
      }
      try { sessionStorage.setItem('ca_maintenance_access', payload.token); } catch {}
      setCode('');
      onAccessGranted();
    } catch (e) {
      setError(errorMessage(e, '验证失败，请稍后重试'));
    } finally { setBusy(false); }
  }
  return (<><div className="glow" /><div style={{ minHeight: '72vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
    <div className="login-card" style={{ textAlign: 'center', width: '100%', maxWidth: 430 }}>
      <h1 style={{ fontSize: 22 }}>{title || '系统维护中'}</h1>
      <p className="sub">{BRAND_NAME} — {BRAND_SUBTITLE}</p>
      <p style={{ fontSize: 15, lineHeight: 1.8, margin: '18px 0 22px' }}>{msg || '系统维护中，稍后再来'}</p>
      {allowCode ? <>
        <label style={{ display: 'block', textAlign: 'left', marginBottom: 7 }}>临时访问码</label>
        <CodeInput value={code} onChange={v => { setCode(v); setError(''); }} onEnter={() => void redeem()} disabled={busy} />
        {error && <p className="err" role="alert">{error}</p>}
        <button className="pri" disabled={busy || code.length !== 6} onClick={() => void redeem()}>{busy ? '验证中…' : '验证并进入'}</button>
      </> : <p style={{ fontSize: 13, lineHeight: 1.7, color: 'var(--mut)', margin: '16px 0' }}>
        维护期间暂不开放访客临时进入。你可以登记邮箱，网站恢复后会收到通知。
      </p>}
      <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid #ffffff14' }}>
        <p style={{ fontSize: 13, color: 'var(--mut)', margin: '0 0 10px', lineHeight: 1.7 }}>{allowCode ? '没有临时访问码？留下邮箱，登记后请去邮箱点确认链接，确认后网站恢复时我们会发邮件通知你。' : '想知道网站何时恢复？留下邮箱，登记后请去邮箱点确认链接，确认后网站恢复时我们会发邮件通知你。'}</p>
        {subDone ? <p style={{ fontSize: 13.5, color: '#7ee2a8', margin: 0 }}>{subDoneMsg}</p> : (<>
          <input type="email" value={email} onChange={e => { setEmail(e.target.value); setSubNote(''); }} placeholder="填写您的邮箱地址" autoComplete="email" />
          {subNote && <p className="err" role="alert">{subNote}</p>}
          <button className="mini" style={{ marginTop: 10 }} disabled={subBusy} onClick={() => void subscribe()}>{subBusy ? '登记中…' : '恢复后邮件通知我'}</button>
        </>)}
      </div>
      {hasSession && <button className="mini ghost" style={{ marginTop: 12 }} onClick={onLogout}>退出登录</button>}
    </div>
  </div></>);
}

function LoginClosedScreen({ onGuestLogin, showGuestEntry }: { onGuestLogin: () => void; showGuestEntry: boolean }) {
  const nav = useNavigate();
  return (<><div className="glow" /><div style={{ minHeight: '78vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
    <section className="login-card" style={{ width: '100%', maxWidth: 430, textAlign: 'center' }}>
      <div style={{ fontSize: 11, letterSpacing: 3, color: '#7a8494' }}>ACCESS NOTICE</div>
      <h1 style={{ fontSize: 23, margin: '12px 0' }}>登录入口暂未开放</h1>
      <p style={{ color: 'var(--mut)', lineHeight: 1.8, fontSize: 14 }}>管理员暂时关闭了登录与注册入口，请稍后再来。</p>
      {showGuestEntry && <button className="pri" style={{ marginTop: 12 }} onClick={onGuestLogin}>游客登录（仅浏览）</button>}
    </section>
  </div></>);
}

function PublicLanding({ data, onLogin, onGuestLogin, showGuestEntry }: { data: any; onLogin: () => void; onGuestLogin: () => void; showGuestEntry: boolean }) {
  const nav = useNavigate();
  const notices = Array.isArray(data?.notices) ? data.notices : [];
  const title = resolveBrandTitle(data?.site_title);
  const subtitle = resolveBrandSubtitle(data?.site_subtitle);
  const bannerText = data?.home_banner_text || DEFAULT_BANNER_TEXT; // P2-1: 默认文案走 brand.ts
  const bannerUrl = typeof data?.home_banner_url === 'string' && (data.home_banner_url.startsWith('https://') || data.home_banner_url.startsWith('http://')) ? data.home_banner_url : '';
  const heroImg = bannerUrl;
  return (<><div className="glow" /><main style={{ width: 'min(100% - 28px, 820px)', margin: '0 auto', padding: '22px 0 48px', color: '#202632' }}>
    <header style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
      <div style={{ flex: 1 }}><div style={{ fontSize: 11, letterSpacing: 3, color: '#7b8492' }}>OUR CLASS · PUBLIC SPACE</div><h1 style={{ margin: '6px 0 0', fontSize: 24 }}>{title}</h1><p style={{ margin: '4px 0 0', color: '#737b89', fontSize: 13 }}><ShinyText text={subtitle} /></p></div>
      {data?.close_login_entry !== 'true' && <button className="pri" style={{ width: 'auto', padding: '10px 16px', whiteSpace: 'nowrap' }} onClick={onLogin}>登录 / 注册</button>}
    </header>
    <section style={{ aspectRatio: '16 / 9', width: '100%', position: 'relative', overflow: 'hidden', borderRadius: 22, marginBottom: 18, background: '#e9edf3', border: '1px solid #e5e8ee', boxShadow: '0 12px 34px #202a3d0c' }}>
      {heroImg && <img src={heroImg} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
      <div style={{ position: 'absolute', inset: 0, padding: 'clamp(18px,5vw,30px)', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', background: heroImg ? 'linear-gradient(90deg,#10182873,transparent 70%)' : 'linear-gradient(145deg,#f7f9fc,#e9eef5)' }}>
        <div className="landing-hero-glass qz-liquid-glass-strong">
          <div style={{ fontSize: 10, letterSpacing: 2, color: heroImg ? '#fff' : 'var(--qz26-muted)' }}>ANNOUNCEMENTS</div>
          <h2 style={{ margin: '8px 0 0', color: heroImg ? '#fff' : 'var(--qz26-ink)', fontSize: 'clamp(20px,5vw,30px)', lineHeight: 1.3 }}><BlurText key={bannerText} text={bannerText} /></h2>
        </div>
      </div>
    </section>
    <section style={{ background: '#fff', border: '1px solid #e9ebf0', borderRadius: 20, padding: '18px clamp(14px,4vw,22px)', boxShadow: '0 8px 28px #202a3d0a' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}><h2 style={{ margin: 0, fontSize: 18 }}>校园公告</h2><span style={{ fontSize: 11, color: '#87909d' }}>公开内容</span></div>
      {notices.length ? notices.map((n: any, i: number) => <article key={n.id ?? i} style={{ padding: '13px 0', borderTop: '1px solid #edf0f4' }}>
        {n.title && <h3 style={{ margin: '0 0 6px', fontSize: 15 }}>{n.title}</h3>}
        <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.8, fontSize: 14, color: '#4b5563' }}>{n.content}</p>
        {n.created_at && <div style={{ marginTop: 7, color: '#9aa2ae', fontSize: 11 }}>{new Date(n.created_at).toLocaleString()}</div>}
      </article>) : <p style={{ color: '#87909d', fontSize: 13 }}>暂时没有公开公告。</p>}
    </section>
    <footer style={{ textAlign: 'center', padding: '22px 0 0', color: '#929aa6', fontSize: 12 }}>访客浏览模式 · 登录后可使用完整社区功能</footer>
    <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 14 }}>
      {showGuestEntry && <button className="mini ghost" onClick={onGuestLogin}>游客登录</button>}
      {data?.close_login_entry !== 'true' && <button className="mini ghost" onClick={onLogin}>进入账号</button>}
    </div>
  </main></>);
}

function Shell() {
  const { session, loading, guest, enterGuest, leaveGuest } = useAuth();
  const islandApi = useIslandActions();
  const quietHoursActive = useQuietHoursActive(session?.user.id);
  const quietHoursActiveRef = useRef(quietHoursActive);
  quietHoursActiveRef.current = quietHoursActive;
  const [role, setRole] = useState('');
  const loc = useLocation();
  const currentLocationRef = useRef({ pathname: loc.pathname, search: loc.search });
  currentLocationRef.current = { pathname: loc.pathname, search: loc.search };
  // 切页保留旧内容：地址变了先不换路由，等目标分块 + 首屏数据都就绪再切过去。
  // 等待期间旧页完整留在屏幕上，只在顶部露一条细进度条，不闪整页骨架。
  // 同一路径只换了 state（搜索、聚焦某条帖子）：页已挂载，直接切。
  // 最多等 1200ms，超时也切（走原来的 Suspense 逻辑），不把用户卡在旧页上。
  const displayLocRef = useRef(loc);
  const [displayLoc, setDisplayLoc] = useState(loc);
  const [routePending, setRoutePending] = useState(false);
  useEffect(() => {
    if (loc === displayLocRef.current) return;
    if (loc.pathname === displayLocRef.current.pathname) {
      displayLocRef.current = loc;
      setDisplayLoc(loc);
      return;
    }
    let cancelled = false;
    setRoutePending(true);
    const target = loc;
    const switchToTarget = () => {
      if (cancelled) return;
      displayLocRef.current = target;
      setDisplayLoc(target);
      setRoutePending(false);
    };
    const timer = window.setTimeout(switchToTarget, 1200);
    // 分块和数据一起等：只等分块不等数据的话，页一挂上还是骨架。
    // 数据已在缓存里时立刻兑现；分块/数据任一失败也兑现，不卡切页。
    void Promise.all([warmRoute(target.pathname), preloadRouteData(target.pathname)]).then(() => {
      window.clearTimeout(timer);
      switchToTarget();
    });
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [loc]);
  // 安卓应用更新：应用壳在 UA 里带 QianzhiApp/版本名 (序号)，与后台最新版本比对后弹更新框。
  // 1.0 旧壳没有这个标识，但系统 WebView 的 UA 带「; wv)」记号，detectInstalledApp 会把它按 1.0 认出来。
  const [appUpdate, setAppUpdate] = useState<any>(null);
  const [appAnnouncements, setAppAnnouncements] = useState<Array<{ id: number; title: string; body: string; created_at: string }>>([]);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const appUpdateCodeRef = useRef('');
  const appUpdateRequestRef = useRef(0);
  const fetchAppUpdate = async () => {
    // 管理版继续使用独立更新通道；学生版才接收软件专属公告。
    const adminApp = detectInstalledAdminApp();
    const appInfo = detectInstalledApp();
    if (!adminApp && !appInfo) return;
    const requestId = ++appUpdateRequestRef.current;
    const uid = session?.user.id;

    // Presence 上报只是统计信息，失败不能阻断版本检查和更新公告。
    // 但 public_app_update 要求 member_presence 有 mobile 行：新装首次启动时
    // 必须等这一行写完再调 RPC，否则本次查不到更新、不弹框（审计 FIX-5-7）。
    if (appInfo && uid) {
      const device = parseDevice(navigator.userAgent || '');
      try {
        await supabase.from('member_presence').upsert({
          profile_id: uid,
          device: device || null,
          client_platform: 'mobile',
          app_version_name: appInfo.name,
          app_version_code: appInfo.code,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'profile_id' });
      } catch { /* 统计写入失败不影响更新检查 */ }
    }

    const [updateResult, announcementResult] = await Promise.all([
      supabase.rpc(adminApp ? 'public_admin_app_update' : 'public_app_update'),
      appInfo && uid
        ? supabase.rpc('public_app_announcements')
        : Promise.resolve({ data: [], error: null }),
    ]);
    // 页面切前后台或账号切换时可能并发触发检查，只应用最后一次结果。
    if (requestId !== appUpdateRequestRef.current) return;
    if (!updateResult.error && updateResult.data) {
      const code = String((updateResult.data as any).app_version_code || '');
      if (appUpdateCodeRef.current && appUpdateCodeRef.current !== code) setUpdateDismissed(false);
      appUpdateCodeRef.current = code;
      setAppUpdate(updateResult.data);
    }
    if (!announcementResult.error) {
      setAppAnnouncements((announcementResult.data ?? []) as Array<{ id: number; title: string; body: string; created_at: string }>);
    }
  };
  useEffect(() => { void fetchAppUpdate(); }, [session?.user.id]);
  // 网站更新同步（2026-12-12 定规）：小修静默同步、明显更新弹窗可稍后、
  // 不兼容必须同步。只在 App 壳内（有同步桥）检查，浏览器打开网站本身即最新。
  const [webSyncPrompt, setWebSyncPrompt] = useState<{ info: WebVersionInfo; forced: boolean } | null>(null);
  useEffect(() => {
    const bridge = getSyncBridge();
    if (!bridge || (!detectInstalledApp() && !detectInstalledAdminApp())) return;
    let cancelled = false;
    void (async () => {
      const [local, remote] = await Promise.all([fetchLocalWebBuild(), fetchRemoteWebVersion()]);
      if (cancelled || !remote) return;
      const decision = decideWebSync(local, remote);
      if (decision === 'silent') {
        try { bridge.syncWeb(remote.build, WEB_MANIFEST_URL, WEB_BASE_URL); } catch { /* 静默失败下次再试 */ }
      } else if (decision === 'prompt' || decision === 'forced') {
        let later = false;
        try { later = localStorage.getItem('qz_web_sync_later') === remote.build; } catch { /* ignore */ }
        if (decision === 'forced' || !later) setWebSyncPrompt({ info: remote, forced: decision === 'forced' });
      }
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') void fetchAppUpdate(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [session?.user.id]);

  // 空闲时预热 Dock 另外三栏的分块：用户在当前页停留时把常去的页面取回来，
  // 点 Dock 切页时分块已在缓存里。登录后跑一次；当前页的分块已在，不重复取。
  useEffect(() => {
    if (!session?.user.id) return;
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      for (const tab of TABS) {
        if (tab.to !== loc.pathname) preloadRoute(tab.to);
      }
    };
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const handle = w.requestIdleCallback
      ? w.requestIdleCallback(warm, { timeout: 3000 })
      : window.setTimeout(warm, 2000);
    return () => {
      cancelled = true;
      if (w.cancelIdleCallback) w.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
    // 只在登录态就绪时跑一次：当前页是挂载那一刻的页，之后切页由 pointerdown 预热接手。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.id]);

  // 网站自身也要保鲜：定期比对线上脚本包与本页正在跑的包，不一致就自动刷新一次，
  // 免得旧页面在应用里躺着、永远收不到新功能和更新框（60 秒内不重复刷新，防抖）。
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
          const last = Number(sessionStorage.getItem('qz_fresh_reload_at') || 0);
          if (Date.now() - last < 60000) return;
          sessionStorage.setItem('qz_fresh_reload_at', String(Date.now()));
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
  const systemReduce = useReducedMotion();
  const [motionPreference, setMotionPreference] = useState<'system' | 'reduce' | 'full'>(() => {
    try { return (localStorage.getItem('qznb_motion_preference_v1') as 'system' | 'reduce' | 'full') || 'system'; } catch { return 'system'; }
  });
  const reduce = resolveMotionReduced(motionPreference, !!systemReduce);
  useEffect(() => {
    const syncMotion = () => {
      try { setMotionPreference((localStorage.getItem('qznb_motion_preference_v1') as 'system' | 'reduce' | 'full') || 'system'); } catch { setMotionPreference('system'); }
    };
    window.addEventListener('qznb-settings-changed', syncMotion);
    return () => window.removeEventListener('qznb-settings-changed', syncMotion);
  }, []);
  const isAdmin = isSiteAdmin(role); // P1-2: 站点角色，见 src/lib/roles.ts
  // 招聘页对外公开：未登录游客也能打开 /jobs 看职位、应聘、查进度。
  const isJobsPage = loc.pathname === '/jobs' || loc.pathname.startsWith('/jobs/');
  const isAuthAuthorizePage = loc.pathname === '/auth/authorize';
  // 维护订阅确认/退订落地页：维护模式下也要能打开，不经过登录页与维护页拦截。
  const isMaintenanceLinkPage = loc.pathname === '/maintenance/confirm' || loc.pathname === '/maintenance/unsubscribe';
  // wo55-418/420：一键下线落地页（邮件里的链接）：不论是否登录、维护是否开启都直接渲染。
  const isRevokeSessionsPage = loc.pathname === '/revoke-sessions';
  const isChatPage = loc.pathname.startsWith('/chat/');
  const isBloomPage = loc.pathname === '/particle-flower';
  const isAirInkPage = loc.pathname === '/air-ink';
  const isMusicPage = loc.pathname === '/music';
  const isImmersivePage = isBloomPage || isAirInkPage || isMusicPage;
  const nav = useNavigate();
  const [dockCollapsed, setDockCollapsed] = useState(() => {
    try { return localStorage.getItem('ca_dock_collapsed') === '1'; } catch { return false; }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  // 软键盘弹起时隐藏 dock：dock 按 100dvh 定位会骑到键盘上方，
  // 盖住表单底部的确认勾选与提交按钮（命运笔记真机录屏实锤）。
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => setKeyboardOpen(window.innerHeight - vv.height > 120);
    onResize();
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);
  // Dock 点按预热：手指按下（或桌面悬停）时就开始取目标页的分块，
  // 切页的退出动画 300ms 内分块多半已在路上，Suspense 不用从零等。
  // Dock 按钮没有路由属性，用 aria-label 对回 TABS 找目标页。
  // glisse 透镜态的栏位没有 aria-label（只有文字），按文字兜底。
  const preloadDockTabFromEvent = (event: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>) => {
    const target = (event.target as HTMLElement | null)?.closest?.('.qz-floating-dock-tab, .lg-tab');
    const label = target?.getAttribute('aria-label') ?? target?.textContent?.trim();
    const tab = TABS.find((t) => t.label === label);
    if (tab) {
      preloadRoute(tab.to);
      preloadRouteData(tab.to);
    }
  };
  // 搜索入口已从 dock 移到首页：首页搜索条发这个事件打开全站搜索。
  useEffect(() => {
    const open = (event: Event) => {
      const query = (event as CustomEvent<{ query?: unknown }>).detail?.query;
      setSearchInitialQuery(typeof query === 'string' ? query : '');
      setSearchOpen(true);
    };
    window.addEventListener('qznb:open-search', open);
    return () => window.removeEventListener('qznb:open-search', open);
  }, []);
  const [dockSide, setDockSide] = useState<'left' | 'right'>(() => {
    try { return localStorage.getItem('ca_dock_side') === 'left' ? 'left' : 'right'; } catch { return 'right'; }
  });
  useEffect(() => {
    try {
      localStorage.setItem('ca_dock_collapsed', dockCollapsed ? '1' : '0');
      localStorage.setItem('ca_dock_side', dockSide);
    } catch { /* 偏好保存失败不影响导航 */ }
  }, [dockCollapsed, dockSide]);
  // 公告红点：有未读管理员公告时显示
  const [boardUnread, setBoardUnread] = useState(false);
  useEffect(() => {
    if (!session) { setBoardUnread(false); return; }
    let alive = true;
    (async () => {
      try {
        const { data: r } = await supabase.from('board_reads').select('last_seen_at').eq('profile_id', session.user.id).maybeSingle();
        const lastSeen = (r as any)?.last_seen_at as string | undefined;
        const nowIso = new Date().toISOString();
        let q = supabase.from('board_messages').select('id', { count: 'exact', head: true }).eq('is_admin_msg', true)
          .or(`publish_at.is.null,publish_at.lte.${nowIso}`);
        // 定时公告按发布时间算未读：到时发布后才亮红点。
        if (lastSeen) q = q.or(`and(publish_at.is.null,created_at.gt.${lastSeen}),publish_at.gt.${lastSeen}`);
        const { count } = await q;
        if (alive) setBoardUnread((count ?? 0) > 0);
      } catch { /* 忽略，红点不影响主流程 */ }
    })();
    return () => { alive = false; };
  }, [session, loc.pathname]);
  useEffect(() => {
    const h = () => setBoardUnread(false);
    window.addEventListener('board-read', h);
    return () => window.removeEventListener('board-read', h);
  }, []);
  // 私聊红点：有未读私信时显示；切页与新消息到达时都刷新。计数同时供岛上未读角标用。
  // 2026-12-26：私信仅 App 提供——网站版不拉私信未读，计数恒为 0。
  const [messageUnreadCount, setMessageUnreadCount] = useState(0);
  const messageUnread = messageUnreadCount > 0;
  useEffect(() => {
    if (!session || !isInApp()) { setMessageUnreadCount(0); return; }
    let alive = true;
    (async () => {
      try {
        const count = await fetchMessageUnreadCount(supabase, session.user.id);
        if (alive) setMessageUnreadCount(count);
      } catch { /* 忽略，红点不影响主流程 */ }
    })();
    return () => { alive = false; };
  }, [session, loc.pathname]);
  // 站内通知红点（计数供岛上未读角标用）
  const [notifUnreadCount, setNotifUnreadCount] = useState(0);
  const notifUnread = notifUnreadCount > 0;
  useEffect(() => {
    if (!session) { setNotifUnreadCount(0); return; }
    let alive = true;
    (async () => {
      try {
        const { count } = await supabase.from('notifications').select('id', { count: 'exact', head: true })
          .eq('profile_id', session.user.id).eq('is_read', false);
        if (alive) setNotifUnreadCount(count ?? 0);
      } catch (error) {
        // 审计第 6 批 D-04：通知未读数拉取失败此前静默、红点停在旧值；只记一条日志，
        // 不弹错、不改流程（下次切页/刷新红点时再拉）。
        console.warn('notification unread count load failed', error);
      }
    })();
    return () => { alive = false; };
  }, [session, loc.pathname]);
  // 岛上未读角标：私信未读 + 站内通知未读，变化时广播给灵动岛宿主。
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('qz-island-unread-count', {
      detail: { count: messageUnreadCount + notifUnreadCount },
    }));
  }, [messageUnreadCount, notifUnreadCount]);
  useEffect(() => {
    if (!session) { setNotifUnreadCount(0); return; }
    let alive = true;
    const uid = session.user.id;
    const seenNotificationIds = new Set<string>();
    const seenMessageIds = new Set<string>();
    // One short-lived notification surface: alerts are merged or queued, never silently dropped.
    const alertScheduler = createIslandAlertScheduler({
      show: input => {
        haptic('alert');
        return showIslandAlert(islandApi, input);
      },
      canShow: () => alive && !quietHoursActiveRef.current && document.visibilityState === 'visible',
    });
    // Swiping up on a heads-up closes just that alert (see QianzhiMusicIslandActivity).
    window.addEventListener('qznb-island-alert-dismiss', alertScheduler.dismiss);

    const refreshBadge = async () => {
      try {
        const { count, error } = await supabase.from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('profile_id', uid).eq('is_read', false);
        if (alive && !error) setNotifUnreadCount(count ?? 0);
      } catch {
        // 请求失败时保留上次红点状态。
      }
    };

    const onNotificationInsert = (payload: any) => {
      const row = payload?.new as Record<string, any> | undefined;
      if (payload?.eventType === 'INSERT' && row && row.id != null && row.is_read !== true) {
        const notificationId = String(row.id);
        if (!seenNotificationIds.has(notificationId)) {
          seenNotificationIds.add(notificationId);
          if (seenNotificationIds.size > 120) {
            const oldest = seenNotificationIds.values().next().value;
            if (oldest) seenNotificationIds.delete(oldest);
          }
          const type = typeof row.type === 'string' ? row.type : '';
          const preferences = readCachedUserPreferences(uid).notifications;
          const location = currentLocationRef.current;
          const viewingNotifications = location.pathname === '/friends' && location.search.includes('tab=notifications');
          const viewingFriendRequests = location.pathname === '/friends' && location.search.includes('tab=reqs');
          const categoryDisabled = type ? preferences[type] === false : false;
          const alreadyOnTarget = viewingNotifications || (type === 'friend_request' && viewingFriendRequests);

          if (!categoryDisabled && !alreadyOnTarget && !quietHoursActiveRef.current && document.visibilityState === 'visible') {
            const isFriendRequest = type === 'friend_request';
            const isInteraction = ['comment', 'like', 'greeting', 'love_wall', 'anonymous_question', 'anonymous_answer'].includes(type);
            const kind = isFriendRequest ? 'friend' : isInteraction ? 'interaction' : 'system';
            const title = isFriendRequest
              ? '收到新的好友申请'
              : String(row.title || (isInteraction ? '收到新的互动' : '收到新通知')).slice(0, 72);
            // Friend-request notification bodies include account identifiers; show only a generic
            // prompt because profile names and avatars are private by default.
            const body = isFriendRequest
              ? '有人想添加你为好友'
              : '打开消息中心查看详情';
            const href = typeof row.link === 'string' && row.link.startsWith('/') && !row.link.startsWith('//')
              ? row.link
              : isFriendRequest ? '/friends?tab=reqs' : '/friends?tab=notifications';

            alertScheduler.enqueue({
              id: notificationId,
              kind,
              title,
              body,
              priority: isFriendRequest ? 46 : isInteraction ? 28 : 36,
              alert: !isInteraction,
              // 2026-12-26：私信仅 App 提供——通知 link 指向 /chat/（如群 @ 提醒）时，
              // 网站版不跳转，弹 App-only 提示；好友请求与消息中心入口不受影响。
              onPress: () => {
                if (!isInApp() && (href === '/chat' || href.startsWith('/chat/'))) {
                  void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' });
                  return;
                }
                nav(href);
              },
            });
          }
        }
      }
      void refreshBadge();
    };

    const onIncomingMessage = async (payload: any) => {
      if (payload?.eventType !== 'INSERT') return;
      const message = payload?.new as Record<string, any> | undefined;
      if (!message || message.id == null || message.sender_id === uid) return;
      // 2026-12-26：私信仅 App 提供——网站版不拉私信未读、不调 my_conversations
      // 解析发件人、不跳 /chat/、不提供快捷回复；只按通知偏好给一条通用提醒，
      // 不展示发件人姓名与正文，点按弹 App-only 提示。
      if (!isInApp()) {
        if (document.visibilityState !== 'visible' || quietHoursActiveRef.current) return;
        if (readCachedUserPreferences(uid).notifications.message === false) return;
        const webMessageId = String(message.id);
        if (seenMessageIds.has(webMessageId)) return;
        seenMessageIds.add(webMessageId);
        if (seenMessageIds.size > 160) {
          const oldest = seenMessageIds.values().next().value;
          if (oldest) seenMessageIds.delete(oldest);
        }
        alertScheduler.enqueue({
          id: webMessageId,
          kind: 'message',
          title: '收到新私信',
          body: '私信仅在 App 内提供',
          priority: 55,
          alert: true,
          durationMs: 9000,
          onPress: () => { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); },
        });
        return;
      }
      // 新私信一到就刷新 Dock 红点，不等切页；提醒弹窗本身仍按通知偏好走。
      void (async () => {
        try {
          const count = await fetchMessageUnreadCount(supabase, uid);
          if (alive) setMessageUnreadCount(count);
        } catch { /* 忽略，红点不影响主流程 */ }
      })();
      if (document.visibilityState !== 'visible' || quietHoursActiveRef.current) return;

      const messageId = String(message.id);
      if (seenMessageIds.has(messageId)) return;
      const conversationId = Number(message.conversation_id);
      if (!Number.isFinite(conversationId) || conversationId <= 0) return;
      const location = currentLocationRef.current;
      if (location.pathname === '/chat/' + conversationId) return;
      if (readCachedUserPreferences(uid).notifications.message === false) return;

      // Resolve the sender through the existing membership-aware RPC. Never display the message
      // body in the island, so private text cannot appear over another page or a shared screen.
      const { data, error } = await supabase.rpc('my_conversations');
      if (!alive || error) return;
      const conversations = (data ?? []) as Array<Record<string, any>>;
      const conversation = conversations.find(item => Number(item.conversation_id) === conversationId);
      if (!conversation || Number(conversation.unread_count ?? 0) <= 0) return;
      // 点9：先登记已见再判免打扰，避免取消免打扰后旧消息补弹。
      seenMessageIds.add(messageId);
      if (conversation.muted === true) return;
      if (seenMessageIds.size > 160) {
        const oldest = seenMessageIds.values().next().value;
        if (oldest) seenMessageIds.delete(oldest);
      }

      const senderName = String(conversation.display_name || conversation.username || '好友').slice(0, 32);

      // @我：群聊里 @ 了我走专属条幅（800ms 合并窗口、停留 3 秒、点按进会话），
      // 不与普通私信提醒混排。正文只用于识别 @ 标记，绝不显示在岛上。
      if (messageMentionsUser(message.body, uid)) {
        alertScheduler.enqueueMention({
          id: messageId,
          kind: 'message',
          title: senderName + ' @ 了你',
          body: '点击打开会话查看',
          priority: MENTION_ALERT_PRIORITY,
          alert: true,
          mention: true,
          durationMs: MENTION_BANNER_TIMING.holdMs,
          onPress: () => nav('/chat/' + conversationId),
        });
        return;
      }

      alertScheduler.enqueue({
        id: messageId,
        kind: 'message',
        title: senderName + ' 发来新私信',
        body: '点击打开私聊查看',
        priority: 55,
        alert: true,
        durationMs: 9000,
        onPress: () => nav('/chat/' + conversationId),
        onQuickReply: async body => {
          const messageBody = body.trim().slice(0, 2000);
          if (!messageBody) throw new Error('消息内容不能为空');
          // Re-check the active account before sending; Supabase RLS remains the authority
          // for conversation membership and insert permissions.
          const { data: authData, error: authError } = await supabase.auth.getUser();
          if (authError || authData.user?.id !== uid) throw new Error('登录状态已变化');
          const { error: sendError } = await supabase.from('messages')
            .insert({ conversation_id: conversationId, sender_id: uid, body: messageBody })
            .select('id').single();
          if (sendError) throw new Error('消息发送失败');
        },
      });
    };

    const channel = supabase.channel('notification-badge-' + uid)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'profile_id=eq.' + uid }, onNotificationInsert)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: 'profile_id=eq.' + uid }, () => { void refreshBadge(); })
      // Messages are visible only to conversation members under the existing RLS policy.
      // Membership-aware my_conversations() then resolves the permitted peer name and unread state.
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, onIncomingMessage)
      .subscribe();

    window.addEventListener('notif-read', refreshBadge);
    return () => {
      alive = false;
      window.removeEventListener('qznb-island-alert-dismiss', alertScheduler.dismiss);
      alertScheduler.dispose();
      window.removeEventListener('notif-read', refreshBadge);
      void supabase.removeChannel(channel);
    };
  }, [session, islandApi]);

  // 班级事件倒计时：复用 events 表（日历页同一数据源），一周内的下一场事件
  // 以最低优先级占一个空药丸；有音乐/通话/提醒时自动让位。事件过了就撤。
  useEffect(() => {
    if (!session) { islandApi.end('qz-event-countdown'); return; }
    let alive = true;
    let nextEvent: { title: string; event_at: string; location: string | null } | null = null;

    const render = () => {
      if (!alive) return;
      const label = nextEvent ? resolveCountdownLabel(nextEvent.event_at, Date.now()) : null;
      if (!nextEvent || !label) {
        islandApi.end('qz-event-countdown');
        return;
      }
      islandApi.start(createCountdownIslandActivity({
        title: nextEvent.title,
        eventAt: nextEvent.event_at,
        location: nextEvent.location,
        onPress: () => nav('/calendar'),
      }, label));
    };

    const load = async () => {
      try {
        const { data, error } = await supabase.from('events')
          .select('title, event_at, location')
          .gt('event_at', new Date().toISOString())
          .order('event_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (!alive || error) return;
        nextEvent = data && data.event_at
          ? { title: String(data.title || '班级活动'), event_at: String(data.event_at), location: data.location ? String(data.location) : null }
          : null;
        render();
      } catch { /* 倒计时读不到就不显示，不影响主流程 */ }
    };

    void load();
    // Wording ticks locally every minute; the source row refetches hourly
    // and whenever the page comes back to the foreground.
    const tick = window.setInterval(render, 60_000);
    const refetch = window.setInterval(() => { void load(); }, 3_600_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(tick);
      window.clearInterval(refetch);
      document.removeEventListener('visibilitychange', onVisible);
      islandApi.end('qz-event-countdown');
    };
  }, [session, islandApi, nav]);

  // Mirror chat voice recording into the island. The recording clock ticks inside the activity
  // component so one-second updates do not churn the shared activity store.
  useEffect(() => {
    let activeConversationId: number | null = null;
    const onVoiceRecording = (event: Event) => {
      const detail = (event as CustomEvent<{
        phase?: 'start' | 'stop';
        conversationId?: number;
        startedAt?: number;
      }>).detail;
      if (!detail) return;
      const conversationId = Number(detail.conversationId);
      if (!Number.isFinite(conversationId) || conversationId <= 0) return;
      if (detail.phase === 'stop') {
        if (activeConversationId !== null && activeConversationId !== conversationId) return;
        activeConversationId = null;
        islandApi.end('qz-voice-recording');
        return;
      }
      const startedAt = Number(detail.startedAt);
      if (detail.phase !== 'start' || !Number.isFinite(startedAt) || startedAt <= 0) return;
      // Recording and a call fight over the microphone: during a call the island
      // says so plainly (as a banner over the call) instead of showing a
      // recording pill that silently loses the mic.
      const callActive = islandApi.activities.some(activity => activity.id === 'qz-call-session' || activity.id === 'qz-group-call-session');
      if (callActive) {
        showIslandAlert(islandApi, {
          id: 'voice-recording-blocked-' + conversationId,
          kind: 'system',
          title: '通话中无法录音',
          body: '结束通话后再录制语音',
          priority: 60,
          durationMs: 4000,
        });
        window.dispatchEvent(new CustomEvent('qz-island-voice-recording-blocked', { detail: { conversationId } }));
        return;
      }
      activeConversationId = conversationId;
      islandApi.start(createVoiceRecordingIslandActivity({
        startedAt,
        // 2026-12-26：私信仅 App 提供——录音岛点按进会话只在 App 内做；
        // 该事件只由聊天页发出，网站版聊天页已门控，此处只是防御。
        onPress: () => { if (isInApp()) nav('/chat/' + conversationId); },
      }));
    };
    window.addEventListener('qz-island-voice-recording', onVoiceRecording);
    return () => {
      window.removeEventListener('qz-island-voice-recording', onVoiceRecording);
      activeConversationId = null;
      islandApi.end('qz-voice-recording');
    };
  }, [islandApi, nav]);

  // Aggregate storage upload events into one activity so concurrent uploads never create a stack of pills.
  useEffect(() => {
    const activeUploads = new Map<string, { progress: number | null; label: string }>();
    let failedDuringUploadBatch = false;

    const renderActiveUploads = () => {
      const values = [...activeUploads.values()];
      if (!values.length) return;
      const measured = values.map(item => item.progress).filter((value): value is number => typeof value === 'number');
      const progress = measured.length
        ? Math.round(measured.reduce((total, value) => total + value, 0) / measured.length)
        : null;
      const label = values.length > 1 ? '正在上传 ' + values.length + ' 项' : values[0].label;
      islandApi.start(createUploadIslandActivity({
        count: values.length,
        progress,
        status: 'uploading',
        label,
        items: values.map(item => ({ label: item.label, progress: item.progress })),
      }));
    };

    const terminalTimer = createPausableDismissTimer(() => {
      if (activeUploads.size) renderActiveUploads();
      else islandApi.end('qz-upload-progress');
    });
    const clearTerminalTimer = () => terminalTimer.cancel();
    const onDrawerVisibility = (event: Event) => {
      const open = (event as CustomEvent<{ open?: boolean }>).detail?.open === true;
      if (open) terminalTimer.pause();
      else terminalTimer.resume();
    };

    const showTerminalState = (status: 'completed' | 'failed') => {
      islandApi.start(createUploadIslandActivity({ count: 0, progress: status === 'completed' ? 100 : null, status }));
      // C-mix: the completed pop holds 900ms, then the pill settles away.
      terminalTimer.restart(status === 'failed' ? 5000 : 900);
    };

    const onUploadEvent = (event: Event) => {
      const detail = (event as CustomEvent<MediaUploadIslandEvent>).detail;
      if (!detail || typeof detail.id !== 'string' || !detail.id) return;
      clearTerminalTimer();

      if (detail.phase === 'start') {
        if (activeUploads.size === 0) failedDuringUploadBatch = false;
        activeUploads.set(detail.id, { progress: detail.progress, label: detail.label || '正在上传文件' });
        renderActiveUploads();
        return;
      }
      if (detail.phase === 'progress') {
        const current = activeUploads.get(detail.id) ?? { progress: null, label: detail.label || '正在上传文件' };
        activeUploads.set(detail.id, { ...current, progress: detail.progress });
        renderActiveUploads();
        return;
      }

      activeUploads.delete(detail.id);
      if (detail.phase === 'error') failedDuringUploadBatch = true;
      if (activeUploads.size) {
        renderActiveUploads();
      } else {
        showTerminalState(failedDuringUploadBatch ? 'failed' : 'completed');
        failedDuringUploadBatch = false;
      }
    };

    window.addEventListener('qz-island-upload', onUploadEvent);
    window.addEventListener('qz-island-task-drawer-visibility', onDrawerVisibility);
    return () => {
      terminalTimer.dispose();
      window.removeEventListener('qz-island-task-drawer-visibility', onDrawerVisibility);
      window.removeEventListener('qz-island-upload', onUploadEvent);
      islandApi.end('qz-upload-progress');
    };
  }, [islandApi]);
  // Aggregate browser-readable download streams into one activity. Unknown content length
  // stays indeterminate rather than inventing a percentage.
  useEffect(() => {
    const activeDownloads = new Map<string, { progress: number | null; label: string }>();
    let failedDuringDownloadBatch = false;

    const renderActiveDownloads = () => {
      const values = [...activeDownloads.values()];
      if (!values.length) return;
      const measured = values.map(item => item.progress).filter((value): value is number => typeof value === 'number');
      const progress = measured.length === values.length && values.length
        ? Math.round(measured.reduce((total, value) => total + value, 0) / values.length)
        : null;
      const label = values.length > 1 ? '正在下载 ' + values.length + ' 项' : values[0].label;
      islandApi.start(createDownloadIslandActivity({
        count: values.length,
        progress,
        status: 'downloading',
        label,
        items: values.map(item => ({ label: item.label, progress: item.progress })),
      }));
    };

    const terminalTimer = createPausableDismissTimer(() => {
      if (activeDownloads.size) renderActiveDownloads();
      else islandApi.end('qz-download-progress');
    });
    const clearTerminalTimer = () => terminalTimer.cancel();
    const onDrawerVisibility = (event: Event) => {
      const open = (event as CustomEvent<{ open?: boolean }>).detail?.open === true;
      if (open) terminalTimer.pause();
      else terminalTimer.resume();
    };

    const showTerminalState = (status: 'completed' | 'failed') => {
      islandApi.start(createDownloadIslandActivity({ count: 0, progress: status === 'completed' ? 100 : null, status }));
      // C-mix: the completed pop holds 900ms, then the pill settles away.
      terminalTimer.restart(status === 'failed' ? 5000 : 900);
    };

    const onDownloadEvent = (event: Event) => {
      const detail = (event as CustomEvent<MediaDownloadIslandEvent>).detail;
      if (!detail || typeof detail.id !== 'string' || !detail.id) return;
      clearTerminalTimer();

      if (detail.phase === 'start') {
        if (activeDownloads.size === 0) failedDuringDownloadBatch = false;
        activeDownloads.set(detail.id, { progress: detail.progress, label: detail.label || '正在下载文件' });
        renderActiveDownloads();
        return;
      }
      if (detail.phase === 'progress') {
        const current = activeDownloads.get(detail.id) ?? { progress: null, label: detail.label || '正在下载文件' };
        activeDownloads.set(detail.id, { ...current, progress: detail.progress });
        renderActiveDownloads();
        return;
      }

      activeDownloads.delete(detail.id);
      if (detail.phase === 'error') failedDuringDownloadBatch = true;
      if (activeDownloads.size) renderActiveDownloads();
      else {
        showTerminalState(failedDuringDownloadBatch ? 'failed' : 'completed');
        failedDuringDownloadBatch = false;
      }
    };

    window.addEventListener('qz-island-download', onDownloadEvent);
    window.addEventListener('qz-island-task-drawer-visibility', onDrawerVisibility);
    return () => {
      terminalTimer.dispose();
      window.removeEventListener('qz-island-task-drawer-visibility', onDrawerVisibility);
      window.removeEventListener('qz-island-download', onDownloadEvent);
      islandApi.end('qz-download-progress');
    };
  }, [islandApi]);

  // 登录弹窗公告：按后台设置的次数弹出（1/2/3次或每次）
  const [loginPop, setLoginPop] = useState<any>(null);
  useEffect(() => {
    if (!session) { setLoginPop(null); return; }
    let alive = true;
    (async () => {
      try {
        // 兼容旧版 seen 数组
        let counts: Record<string, number> = {};
        try {
          counts = JSON.parse(localStorage.getItem('ca_popup_counts') || '{}');
          const oldSeen: number[] = JSON.parse(localStorage.getItem('ca_popup_seen') || '[]');
          oldSeen.forEach(id => { if (!(String(id) in counts)) counts[String(id)] = 1; });
        } catch { /* 本地计数损坏就按空计数继续，不挡公告加载 */ }
        const now = new Date().toISOString();
        const { data } = await supabase.from('board_messages')
          // select('*')：is_draft 列随迁移上线，迁移前行里没有该字段也能正常读；
          // 草稿由后端 bm_sel 拦住（成员直连也弹不到），这里再滤一层是防管理
          // 员本人在登录弹窗里看到自己的草稿。
          .select('*')
          .eq('is_admin_msg', true).eq('popup_on_login', true)
          .in('audience', isInApp() ? ['all', 'app'] : ['all'])
          .is('deleted_at', null)
          .or(`expires_at.is.null,expires_at.gt.${now}`)
          .or(`publish_at.is.null,publish_at.lte.${now}`)
          .order('created_at', { ascending: false }).limit(10);
        const fresh = ((data ?? []) as any[]).filter(a => !a.is_draft && (counts[String(a.id)] || 0) < (a.popup_times ?? 1));
        if (alive && fresh.length) setLoginPop(fresh[0]);
      } catch (error) {
        // 审计第 6 批 D-04：登录弹窗公告拉取失败此前静默无弹窗；只记一条日志，
        // 不弹错、不改流程（下次登录再拉）。
        console.warn('login popup announcement load failed', error);
      }
    })();
    return () => { alive = false; };
  }, [session]);
  function closeLoginPop() {
    if (loginPop) {
      try {
        const counts: Record<string, number> = JSON.parse(localStorage.getItem('ca_popup_counts') || '{}');
        counts[String(loginPop.id)] = Math.min((counts[String(loginPop.id)] || 0) + 1, 999);
        localStorage.setItem('ca_popup_counts', JSON.stringify(counts));
      } catch {}
    }
    setLoginPop(null);
  }

  // 全站壁纸（登录后的 onboarding 可改）
  const [wp, setWp] = useState(getWallpaper);
  useEffect(() => {
    const h = () => setWp(getWallpaper());
    window.addEventListener('ca:wallpaper', h);
    return () => window.removeEventListener('ca:wallpaper', h);
  }, []);

  // Material You 全套适配：界面配色跟着壁纸走（styles-wallpaper-material.css）。
  // 纯白默认不启用；有缓存同步套用不闪烁；缓存未命中才动态加载分析模块
  // （material-color-utilities 不进首屏包），分析只在换壁纸时跑一次。
  useEffect(() => {
    if (isDefaultWhiteWallpaper(wp)) {
      applyWallpaperMaterial(null);
      return;
    }
    const cached = readCachedTokens(wp);
    if (cached) {
      applyWallpaperMaterial(cached);
      return;
    }
    let live = true;
    import('./lib/wallpaperMaterial')
      .then(({ analyzeWallpaper }) => analyzeWallpaper(wp, bgUrl))
      .then((tokens) => {
        if (!live || !tokens) return;
        storeCachedTokens(wp, tokens);
        applyWallpaperMaterial(tokens);
      })
      .catch(() => { /* 分析失败保持原界面，不挡使用 */ });
    return () => { live = false; };
  }, [wp]);

  // 注册带邀请码：欢迎动画要在 App 层播（登录页验证通过会直接卸载，来不及播）
  const [welcome, setWelcome] = useState<string | null>(null);
  const [loginSuccess, setLoginSuccess] = useState<{ realName: string; durationMs: number } | null>(null);
  const [gpsOffer, setGpsOffer] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsResult, setGpsResult] = useState<string | null>(null);
  const [gpsManualLocation, setGpsManualLocation] = useState('');
  const [gpsNetworkCandidate, setGpsNetworkCandidate] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState('');
  const [gpsLocateLabel, setGpsLocateLabel] = useState('');
  const [pwReset, setPwReset] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).has('code')
        || /[?&#]type=recovery/.test(window.location.search + window.location.hash);
    } catch { return false; }
  });
  // 登录后首次：欢迎动画。壁纸不再登录后自动弹，改由「我的」换壁纸手动打开
  const [showWp, setShowWp] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  function consumeGpsOffer() {
    try {
      if (sessionStorage.getItem('ca_gps_offer') === '1') {
        sessionStorage.removeItem('ca_gps_offer');
        setGpsOffer(true);
      }
    } catch {}
  }
  function guideDone() {
    try { localStorage.setItem('qz_guide_seen_v1', '1'); } catch {}
    setShowGuide(false);
    consumeGpsOffer();
  }
  useEffect(() => {
    if (!session) return;
    let nick: string | null = null;
    try { nick = sessionStorage.getItem('ca_welcome_nick'); sessionStorage.removeItem('ca_welcome_nick'); } catch {}
    if (nick !== null) {
      setWelcome(nick);
      setLoginSuccess(null);
      return;
    }
    // 新注册引导：注册完成时 Login 写下 ca_guide_pending，本机没看过才展示（优先于登录成功弹窗）
    let guidePending = false;
    try {
      guidePending = sessionStorage.getItem('ca_guide_pending') === '1';
      sessionStorage.removeItem('ca_guide_pending');
    } catch {}
    if (guidePending) {
      let seen = false;
      try { seen = !!localStorage.getItem('qz_guide_seen_v1'); } catch {}
      if (!seen) {
        setShowGuide(true);
        setLoginSuccess(null);
        return;
      }
    }
    let shouldShowLoginSuccess = false;
    try {
      shouldShowLoginSuccess = sessionStorage.getItem('ca_login_success') === '1';
      sessionStorage.removeItem('ca_login_success');
    } catch {}
    if (shouldShowLoginSuccess) {
      // The start timestamp is written before the auth request begins. Read it
      // here, after the session arrives, so AuthProvider timing cannot race a
      // post-login write from the Login component.
      let durationMs = 0;
      try {
        const startedAt = Number(sessionStorage.getItem('ca_login_started_at') || 0);
        sessionStorage.removeItem('ca_login_started_at');
        // Remove the previous implementation's value in case an older tab left it behind.
        sessionStorage.removeItem('ca_login_elapsed_ms');
        if (Number.isFinite(startedAt) && startedAt > 0) {
          durationMs = Math.max(0, Date.now() - startedAt);
        }
      } catch {}
      const metadata = session.user.user_metadata as Record<string, unknown> | undefined;
      const realName = typeof metadata?.real_name === 'string' ? metadata.real_name.trim() : '';
      setLoginSuccess({ realName, durationMs });
    } else {
      // Do not let an abandoned/failed attempt affect a later session.
      try {
        sessionStorage.removeItem('ca_login_started_at');
        sessionStorage.removeItem('ca_login_elapsed_ms');
      } catch {}
    }
    // 新注册后只显示一次自愿分享说明；浏览器定位仅在用户点击授权按钮后请求。
    consumeGpsOffer();
  }, [session]);
  useEffect(() => {
    const open = () => setShowWp(true);
    window.addEventListener('ca:wallpaper:open', open);
    return () => window.removeEventListener('ca:wallpaper:open', open);
  }, []);
  function welcomeDone() {
    setWelcome(null);
    consumeGpsOffer();
  }


  useEffect(() => {
    if (session) supabase.rpc('my_role').then(({ data }) => setRole(data ?? ''), () => setRole(''));
    else setRole('');
  }, [session]);

  // 公共站点配置由受限 RPC 返回：只暴露访客首页所需字段，不开放成员表读取。
  const [siteConfig, setSiteConfig] = useState<any>(null);
  const [siteConfigLoading, setSiteConfigLoading] = useState(true);
  // P1-5：配置从未成功拿到过、刷新又出错时为 true（“配置未知”，与“明确关闭”区分开）。
  const [siteConfigError, setSiteConfigError] = useState(false);
  // P1-5：刷新函数存进 ref，供游客页“重新加载”与重试回调用。
  const refreshSiteConfigRef = useRef<(() => void) | null>(null);
  // P1-4：游客会话结束原因（过期/撤销），登录页顶部提示条读它，只显示一次。
  const [guestEndedReason, setGuestEndedReason] = useState<GuestEndedReason | null>(() => readGuestEndedReason());
  // P1-5：手动进游客时配置重试失败，登录页顶部显示网络错误（与 P1-4 提示条共用位置）。
  const [guestEntryError, setGuestEntryError] = useState<string | null>(null);
  // 配置拿到过一次之后，切页/定时刷新只在后台静默更新，不再亮整页骨架。
  // 之前这里每次 pathname 变化都先 setSiteConfigLoading(true)，切页必闪白屏，
  // 再加上分块与数据等待，就是基线里首页→动态 5.1 秒、切页 2.5 秒骨架的根因之一。
  const siteConfigReadyRef = useRef(false);
  const [showLogin, setShowLogin] = useState(false);
  const [guestEntryOpen, setGuestEntryOpen] = useState(false);
  const [maintenanceAccess, setMaintenanceAccess] = useState(false);
  // P1-4/P1-7（2026-12-20）：优先读 RPC 新字段（guest 对象 / maintenance_effective），
  // 旧扁平字段只作一版兼容回退；旧版 RPC（未部署新迁移）仍能工作。
  const guestCfg = siteConfig?.guest ?? null;
  const guestBrowseAvailable = guestCfg?.browse_available ?? siteConfig?.guest_browse_available;
  const guestEntryVisible = guestCfg?.entry_visible ?? siteConfig?.guest_entry_visible;
  const guestSessionMinutes = guestCfg?.session_minutes ?? siteConfig?.guest_session_minutes;
  const guestSessionEpoch = guestCfg?.session_epoch ?? siteConfig?.guest_session_epoch;
  const guestShowLoveWall = guestCfg?.show_love_wall ?? siteConfig?.guest_show_love_wall;
  const guestShowAnnouncements = guestCfg?.show_announcements ?? siteConfig?.guest_show_announcements;
  const maintenanceActive = siteConfig?.maintenance_effective === true
    ? true
    : siteConfig?.maintenance_effective === false
      ? false
      : siteConfig?.maintenance === 'true'; // 旧版 RPC 回退：只有字符串字段
  // A visitor enters guest browse once per tab. Do not silently restart an expired or revoked session.
  const guestAutoEntryStarted = useRef(false);

  // 临时通行权保存在当前标签页，并由服务端每 30 秒复核（另见 focus/visibility 即时复核）；撤销后会自动退回维护页。
  useEffect(() => {
    if (!maintenanceActive || siteConfig?.maintenance_access_codes_enabled !== true) { setMaintenanceAccess(false); return; }
    let alive = true;
    let checking = false;
    const validate = async () => {
      if (checking) return;
      checking = true;
      let token = '';
      try { token = sessionStorage.getItem('ca_maintenance_access') || ''; } catch {}
      if (!token) { if (alive) setMaintenanceAccess(false); checking = false; return; }
      try {
        const { data, error } = await supabase.rpc('maintenance_validate_access', { p_token: token });
        if (!alive) return;
        const valid = !error && data === true;
        setMaintenanceAccess(valid);
        if (!valid) { try { sessionStorage.removeItem('ca_maintenance_access'); } catch {} }
      } catch {
        if (alive) setMaintenanceAccess(false);
      } finally { checking = false; }
    };
    void validate();
    // 审计第 2 批：5 秒 → 30 秒。无 token 时 validate() 不发请求（只读 sessionStorage），
    // 有 token 时 30 秒才复核一次；切回页面时 focus/visibilitychange 会立即再验一次，
    // 维护权限被收回后最长 30 秒踢出，仍在可接受范围。
    const timer = window.setInterval(() => { void validate(); }, 30 * 1000);
    const onFocus = () => { void validate(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onFocus); };
  }, [maintenanceActive, siteConfig?.maintenance_access_codes_enabled, loc.pathname]);
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    // 只有首屏第一次拉配置才亮骨架；之后切页/定时刷新走后台静默更新，
    // 否则每次切页整站都会先闪成 DelayedPageSkeleton 再回来。
    if (!siteConfigReadyRef.current) setSiteConfigLoading(true);
    const refreshSiteConfig = async (initial = false) => {
      if (inFlight) return;
      inFlight = true;
      try {
        const { data, error } = await supabase.rpc('public_guest_landing');
        if (alive && !error) {
          setSiteConfig(data ?? null);
          siteConfigReadyRef.current = true;
          setSiteConfigError(false);
        } else if (alive && error && !siteConfigReadyRef.current) {
          // P1-5：从未成功拿到配置又出错，是“配置未知”不是“明确关闭”。
          setSiteConfigError(true);
        }
      } catch {
        // 保留上一次成功配置；短暂网络故障不应让维护页闪烁。
        // P1-5：从未成功拿到配置时记一次未知态，游客页不再按“已关闭”渲染。
        if (alive && !siteConfigReadyRef.current) setSiteConfigError(true);
      } finally {
        inFlight = false;
        if (alive && initial) setSiteConfigLoading(false);
      }
    };
    refreshSiteConfigRef.current = () => { void refreshSiteConfig(false); };
    void refreshSiteConfig(true);
    // 定时维护由数据库按当前时间计算；每 60 秒刷新，使已打开页面也能准时切换。
    // 审计第 2 批：15 秒 → 60 秒。定时维护的切换、游客会话 epoch 变化最长晚 60 秒生效；
    // 切页时 effect 会重新拉一次，focus 时维护校验另有 30 秒轮询兜底。
    const timer = window.setInterval(() => { void refreshSiteConfig(false); }, 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [loc.pathname]);
  // P2-8：配置未知（首屏拉取失败、siteConfig 为空）时加快重试到 15 秒一次，
  // 拿到配置即停；与上面 60 秒定时刷新并行，refreshSiteConfig 内有 inFlight
  // 守卫不会并发。登录页顶部的“正在加载公开配置，稍后再试”靠它自动消失，
  // 不用用户一直手动点“重新加载”。
  useEffect(() => {
    if (siteConfig != null || siteConfigLoading) return;
    const timer = window.setInterval(() => { refreshSiteConfigRef.current?.(); }, 15_000);
    return () => window.clearInterval(timer);
  }, [siteConfig, siteConfigLoading]);
  useEffect(() => { setShowLogin(false); }, [session]);

  // Public-first entry: once the public site settings are available, create a tab-scoped
  // guest browsing identity automatically. No nickname form or login gate on first visit.
  // P2-9 口径（2026-12-26 定）：guest_entry_visible=false 含“不自动入场”——
  // 只控制手动入口按钮是不够的，管理员关掉入口可见性时期望游客不再被自动拉进来。
  // 后台文案如仍写“仅控制登录页上的游客入口按钮”须同步改（后台在 qznb-admin 仓，不在本仓改）。
  useEffect(() => {
    if (guest) {
      guestAutoEntryStarted.current = true;
      return;
    }
    if (session || loading || siteConfigLoading || !siteConfig) return;
    if (maintenanceActive) return;
    if (guestBrowseAvailable !== true || guestEntryVisible !== true || guestAutoEntryStarted.current) return;

    guestAutoEntryStarted.current = true;
    enterGuest(
      '游客',
      Number(guestSessionMinutes || 60),
      String(guestSessionEpoch || '1')
    );
  }, [
    guest, session?.user.id, loading, siteConfigLoading,
    maintenanceActive, guestBrowseAvailable, guestEntryVisible,
    guestSessionMinutes, guestSessionEpoch,
    enterGuest,
  ]);

  // 管理员关闭游客模式、结束计划或清退会话版本变化时，当前游客会被撤销。
  useEffect(() => {
    if (!guest || siteConfigLoading || !siteConfig) return;
    const available = guestBrowseAvailable === true;
    const currentEpoch = String(guestSessionEpoch ?? '1');
    if (!available || guest.sessionEpoch !== currentEpoch) {
      leaveGuest('revoked');
      setShowLogin(false);
    }
  }, [guest, siteConfigLoading, guestBrowseAvailable, guestSessionEpoch]);

  // P1-4：会话结束标志是 leaveGuest('expired' | 'revoked') 在游客态写下的，
  // 当时登录页尚未挂载（useState 初始化读不到）；游客态一结束就读一次并显示。
  // 进入游客成功后清掉，不再提示。
  useEffect(() => {
    if (guest) { setGuestEndedReason(null); return; }
    if (session || loading) return;
    const reason = readGuestEndedReason();
    if (reason) setGuestEndedReason(reason);
  }, [guest, session, loading]);

  // 每个已登录站点会话仅持有一个匿名 Presence 连接。
  useEffect(() => {
    if (!session?.user.id) return;
    return startSitePresence();
  }, [session?.user.id]);

  // 未登录访客（游客模式与登录页访客）单独记一条匿名 Presence 连接，与登录
  // 人数区分开：只发 { online: true }，不含任何账号或个人信息。登录会话一到
  // 就停用，避免同一个人同时计入两边；会话还在加载时先不启动，避免刚恢复
  // 登录的会话被短暂计为游客。
  useEffect(() => {
    if (loading || session?.user.id) return;
    return startGuestPresence();
  }, [loading, session?.user.id]);


  // 浏览器标签/阅读模式标题跟随后台「网站标题/副标题」设置（site_settings）：
  // 公共配置一到手就同步 document.title；index.html 里的静态标题只作首屏兜底。
  useEffect(() => {
    if (!siteConfig) return;
    const savedTitle = String(siteConfig.site_title || '').trim();
    const savedSubtitle = String(siteConfig.site_subtitle || '').trim();
    const t = resolveBrandTitle(savedTitle);
    const s = resolveBrandSubtitle(savedSubtitle);
    document.title = s ? `${t} — ${s}` : t;
  }, [siteConfig]);

  // 在线心跳：仅在页面可见且近 5 分钟内有交互时续期；管理员只读取聚合人数。
  useEffect(() => {
    if (!session) return;
    const uid = session.user.id;
    const device = parseDevice(navigator.userAgent || '');
    const appInfo = detectInstalledApp();
    const adminAppInfo = detectInstalledAdminApp();
    const clientTag = adminAppInfo ? 'admin:' + adminAppInfo.name : appInfo ? 'app:' + appInfo.name : 'web';
    let alive = true;
    let lastActivity = Date.now();
    let inFlight = false;

    const markActivity = () => { lastActivity = Date.now(); };
    const heartbeat = async () => {
      if (!alive || inFlight || document.visibilityState !== 'visible') return;
      if (Date.now() - lastActivity > 5 * 60 * 1000) return;
      inFlight = true;
      try {
        await supabase.from('member_presence').upsert(
          {
            profile_id: uid,
            device: device || null,
            client: clientTag,
            client_platform: appInfo ? 'mobile' : 'web',
            app_version_name: appInfo?.name ?? null,
            app_version_code: appInfo?.code ?? null,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'profile_id' });
      } catch { /* 心跳失败不影响正常使用 */ }
      finally { inFlight = false; }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        markActivity();
        void heartbeat();
      }
    };

    void heartbeat();
    const timer = window.setInterval(() => { void heartbeat(); }, 60 * 1000);
    window.addEventListener('pointerdown', markActivity, { passive: true });
    window.addEventListener('keydown', markActivity);
    window.addEventListener('touchstart', markActivity, { passive: true });
    window.addEventListener('scroll', markActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', markActivity);
      window.removeEventListener('keydown', markActivity);
      window.removeEventListener('touchstart', markActivity);
      window.removeEventListener('scroll', markActivity);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [session?.user.id]);

  function closeGpsOffer() {
    setGpsOffer(false);
    setGpsResult(null);
    setGpsManualLocation('');
    setGpsNetworkCandidate(null);
    setGpsError('');
    setGpsLocateLabel('');
    setGpsBusy(false);
  }

  async function shareDeviceRegion() {
    if (!session) return;
    setGpsBusy(true);
    setGpsError('');
    setGpsLocateLabel('正在定位…');
    setGpsNetworkCandidate(null);
    try {
      const region = await resolveApproximateRegion(progress => {
        setGpsLocateLabel(`正在定位…当前估算误差约 ${progress.totalErrorMeters} 米`);
      });
      setGpsLocateLabel('正在识别地区…');
      const saved = await saveSharedRegion(region);
      setGpsResult(saved);
      setGpsManualLocation('');
    } catch (error) {
      setGpsError(error instanceof Error ? error.message : '分享失败，请稍后重试或手动填写城市/地区。');
    } finally {
      setGpsBusy(false);
      setGpsLocateLabel('');
    }
  }

  async function detectNetworkRegion() {
    if (!session) return;
    setGpsBusy(true);
    setGpsError('');
    try {
      // 网络位置按上网地址估算，可能不准：先给本人看，确认了才保存。
      setGpsNetworkCandidate(await resolveRegionByNetwork());
    } catch (error) {
      setGpsError(error instanceof Error ? error.message : '网络位置识别失败，请手动填写城市/地区。');
    } finally {
      setGpsBusy(false);
    }
  }

  async function confirmNetworkRegion() {
    if (!session || !gpsNetworkCandidate) return;
    setGpsBusy(true);
    setGpsError('');
    try {
      const saved = await saveSharedRegion(gpsNetworkCandidate);
      setGpsResult(saved);
      setGpsNetworkCandidate(null);
      setGpsManualLocation('');
    } catch (error) {
      setGpsError(error instanceof Error ? error.message : '保存失败，请检查城市/地区名称。');
    } finally {
      setGpsBusy(false);
    }
  }

  async function shareManualRegion() {
    if (!session) return;
    setGpsBusy(true);
    setGpsError('');
    try {
      const saved = await saveSharedRegion(gpsManualLocation);
      setGpsResult(saved);
      setGpsManualLocation('');
    } catch (error) {
      setGpsError(error instanceof Error ? error.message : '保存失败，请检查城市/地区名称。');
    } finally {
      setGpsBusy(false);
    }
  }

  async function logout() { await supabase.auth.signOut({ scope: 'local' }); }

  if (loading) return <DelayedPageSkeleton />;
  // 维护订阅确认/退订落地页：不论是否登录、维护是否开启都直接渲染，
  // 放在所有登录分支与维护 early return 之前，绕过 MaintenanceScreen。
  if (isMaintenanceLinkPage) return <MaintenanceLinkPage mode={loc.pathname === '/maintenance/unsubscribe' ? 'unsubscribe' : 'confirm'} />;
  // wo55-418/420：一键下线落地页，放在所有登录分支与维护 early return 之前。
  if (isRevokeSessionsPage) return <RevokeSessionsPage />;
  // 招聘公开页：未登录（包括游客模式）直接渲染招聘路由，不经过登录页。
  // 维护模式下仍显示维护页，与登录分支口径一致。
  if (!session && isJobsPage) {
    if (siteConfigLoading) return <DelayedPageSkeleton />;
    if (maintenanceActive && !maintenanceAccess) return <MaintenanceScreen title={siteConfig.maintenance_title || ''} msg={siteConfig.maintenance_msg || ''} allowCode={siteConfig?.maintenance_access_codes_enabled === true} hasSession={false} onLogout={logout} onAccessGranted={() => setMaintenanceAccess(true)} />;
    return (
      <div style={{ minHeight: '100dvh', background: '#ffffff' }}>
        <Routes>
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/jobs/status" element={<JobStatus />} />
          <Route path="/jobs/:id" element={<JobDetail />} />
          <Route path="*" element={<Navigate to="/jobs" replace />} />
        </Routes>
      </div>
    );
  }
  // 音乐下载 App 一键登录：授权确认页未登录也直接渲染，页内内嵌本站登录；
  // 登录成功后会话一到，同一地址直接变成授权确认页，授权参数不丢失。
  // 主路由区的 /auth/authorize 只负责已登录情形；未登录时 Shell 的登录
  // 早退分支会在路由之前拦截，所以这里要像招聘页一样单独放行。
  if (!session && isAuthAuthorizePage) {
    if (siteConfigLoading) return <DelayedPageSkeleton />;
    if (maintenanceActive && !maintenanceAccess) return <MaintenanceScreen title={siteConfig.maintenance_title || ''} msg={siteConfig.maintenance_msg || ''} allowCode={siteConfig?.maintenance_access_codes_enabled === true} hasSession={false} onLogout={logout} onAccessGranted={() => setMaintenanceAccess(true)} />;
    return (
      <div style={{ minHeight: '100dvh', background: '#ffffff' }}>
        <Routes>
          <Route path="/auth/authorize" element={<AuthAuthorize />} />
          <Route path="*" element={<Navigate to="/auth/authorize" replace />} />
        </Routes>
      </div>
    );
  }
  // 从重置密码邮件回来：优先显示设置新密码页。
  if (pwReset) return (<><div className="glow" /><ResetPassword onDone={() => {
    setPwReset(false);
    try { window.history.replaceState(null, '', window.location.pathname + window.location.hash); } catch {}
  }} /></>);
  if (!session && guest) {
    if (siteConfigLoading) return <DelayedPageSkeleton />;
    if (maintenanceActive && !maintenanceAccess) return <MaintenanceScreen title={siteConfig.maintenance_title || ''} msg={siteConfig.maintenance_msg || ''} allowCode={siteConfig?.maintenance_access_codes_enabled === true} hasSession={false} onLogout={() => { leaveGuest(); }} onAccessGranted={() => setMaintenanceAccess(true)} />;
    return <GuestBrowse
      nickname={guest.nickname}
      expiresAt={guest.expiresAt}
      siteConfig={siteConfig}
      siteConfigUnknown={siteConfigError}
      onRetrySiteConfig={() => refreshSiteConfigRef.current?.()}
      loginOpen={showLogin}
      loginEnabled={siteConfig?.close_login_entry !== 'true'}
      onOpenLogin={() => setShowLogin(true)}
      onCloseLogin={() => setShowLogin(false)}
      showLoveWall={guestShowLoveWall === true}
      showAnnouncements={guestShowAnnouncements === true}
      onExit={() => { setShowLogin(false); leaveGuest(); }}
    />;
  }
  if (!session) {
    if (siteConfigLoading) return <DelayedPageSkeleton />;
    if (maintenanceActive && !maintenanceAccess) return <MaintenanceScreen title={siteConfig.maintenance_title || ''} msg={siteConfig.maintenance_msg || ''} allowCode={siteConfig?.maintenance_access_codes_enabled === true} hasSession={false} onLogout={logout} onAccessGranted={() => setMaintenanceAccess(true)} />;
    // P2-9：自动入场要求 entry_visible=true（见上），骨架等待条件须与之对齐——
    // 否则 entry_visible=false 时这里会一直等一个永远不会发生的自动入场，白屏卡死。
    if (guestBrowseAvailable === true && guestEntryVisible === true && !guestAutoEntryStarted.current) {
      return <DelayedPageSkeleton />;
    }
    // P2-8：配置拉不到（siteConfig 为空）时不再默认显示游客入口——与服务端
    // fail-closed 缺省对齐（键缺失即 false，见 20261122153000_sync_permissions.sql）。
    // 旧逻辑 `!siteConfig` 默认开启是 fail-open 表象：入口明明开了，点进去却是
    // 空动态 +“暂未开放”提示（P1-5 叠加）。配置未知时入口隐藏，登录页顶部显示
    // “正在加载公开配置，稍后再试”并自动重试（见下 loginTopNotice 与配置未知重试 effect）；
    // 明确关闭（配置已拿到、browse/entry 为 false）时同样不显示。P1-5 的“配置未知”
    // 区分（siteConfigError）与本处衔接，不做两套冲突逻辑：未知态只影响入口显隐
    // 与提示文案，不改 GuestBrowse 里的 GuestConfigLoading/GuestUnavailable 分流。
    const showGuestEntry = siteConfig != null
      && guestBrowseAvailable === true && guestEntryVisible === true;
    const openGuestEntry = () => setGuestEntryOpen(true);
    const finishGuestEntry = async (nickname: string) => {
      if (!siteConfig) {
        // P1-5：配置为空时先直接重试一次 public_guest_landing；成功则用回包值进入，
        // 失败则不进入、关对话框并在登录页顶部显示网络错误。
        try {
          const { data, error } = await supabase.rpc('public_guest_landing');
          if (error || !data) throw error ?? new Error('guest landing failed');
          setSiteConfig(data);
          siteConfigReadyRef.current = true;
          setSiteConfigError(false);
          const cfg = data as any;
          enterGuest(nickname, Number(cfg?.guest?.session_minutes ?? cfg?.guest_session_minutes ?? 60), String(cfg?.guest?.session_epoch ?? cfg?.guest_session_epoch ?? '1'));
          setGuestEntryOpen(false);
          clearGuestEndedReason();
          setGuestEndedReason(null);
          setGuestEntryError(null);
          return;
        } catch {
          setGuestEntryOpen(false);
          setGuestEntryError('网络连接失败，暂时无法进入游客浏览，请检查网络后重试。');
          return;
        }
      }
      enterGuest(nickname, Number(guestSessionMinutes || 60), String(guestSessionEpoch || '1'));
      setGuestEntryOpen(false);
      clearGuestEndedReason();
      setGuestEndedReason(null);
      setGuestEntryError(null);
    };
    // P1-4/P1-5：登录页顶部提示条（白色简洁风），四个 !session 变体共用。
    // 会话结束原因只显示一次；“重新进入游客浏览”打开昵称对话框，
    // 进入游客成功或点“不再提示”后清除标志。
    const dismissLoginTopNotice = () => {
      clearGuestEndedReason();
      setGuestEndedReason(null);
      setGuestEntryError(null);
    };
    const guestEndedText = guestEndedReason === 'expired'
      ? '游客浏览已结束，会话到期了，可以重新进入游客浏览，或登录账号。'
      : guestEndedReason === 'revoked'
        ? '游客浏览已结束，管理员关闭了游客浏览或更新了会话，可以重新进入游客浏览，或登录账号。'
        : null;
    // P2-8：配置未知时在登录页顶部显示加载提示（不是“管理员关闭”），带手动重试；
    // 自动重试见上面的 15 秒 effect，配置一到本条自动消失。
    const configUnknownText = !siteConfig && siteConfigError ? '正在加载公开配置，稍后再试。' : null;
    const loginTopNotice = (guestEndedText || guestEntryError || configUnknownText) ? (
      <div role="status" style={{ position: 'relative', zIndex: 950, margin: '12px 14px 0', padding: '12px 14px', background: '#fff', border: '1px solid #e5e8eb', borderRadius: 14, color: '#303846', fontSize: 13, lineHeight: 1.7, boxShadow: '0 8px 24px rgba(20,35,55,.08)' }}>
        {guestEndedText && <p style={{ margin: 0 }}>{guestEndedText}</p>}
        {guestEntryError && <p style={{ margin: guestEndedText ? '6px 0 0' : 0 }}>{guestEntryError}</p>}
        {configUnknownText && <p style={{ margin: (guestEndedText || guestEntryError) ? '6px 0 0' : 0 }}>{configUnknownText}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {guestEndedText && <button type="button" onClick={openGuestEntry} style={{ minHeight: 36, padding: '0 14px', border: 'none', borderRadius: 999, background: '#303846', color: '#fff', font: 'inherit', fontSize: 13, fontWeight: 650, cursor: 'pointer' }}>重新进入游客浏览</button>}
          {configUnknownText && <button type="button" onClick={() => refreshSiteConfigRef.current?.()} style={{ minHeight: 36, padding: '0 14px', border: 'none', borderRadius: 999, background: '#303846', color: '#fff', font: 'inherit', fontSize: 13, fontWeight: 650, cursor: 'pointer' }}>重新加载</button>}
          {(guestEndedText || guestEntryError) && <button type="button" onClick={dismissLoginTopNotice} style={{ minHeight: 36, padding: '0 14px', border: '1px solid #e5e8eb', borderRadius: 999, background: '#fff', color: '#56616c', font: 'inherit', fontSize: 13, fontWeight: 650, cursor: 'pointer' }}>不再提示</button>}
        </div>
      </div>
    ) : null;
    // P2-10：“返回公开首页”只在 skip_login_screen 模式下才是真返回（回到 PublicLanding）；
    // 默认配置下点它只会 setShowLogin(false) 又渲染同一个 <Login>，按钮消失、页面一字不变。
    // 默认配置改为“返回游客浏览”：setShowLogin(false) + 配置允许时直接进游客态（昵称“游客”，
    // 与自动入场同款；guestAutoEntryStarted 置 true，过期后不静默重进，与 P1-4 口径一致）。
    // 配置不允许进游客时不渲染任何返回按钮。
    const canReturnToGuest = guestBrowseAvailable === true && guestEntryVisible === true;
    const returnToGuest = () => {
      guestAutoEntryStarted.current = true;
      enterGuest('游客', Number(guestSessionMinutes || 60), String(guestSessionEpoch || '1'));
      clearGuestEndedReason();
      setGuestEndedReason(null);
      setGuestEntryError(null);
      setShowLogin(false);
    };
    const backButtonStyle = { position: 'fixed', top: 'calc(env(safe-area-inset-top) + 12px)', right: 14, zIndex: 900 } as const;
    const loginBackButton = siteConfig?.skip_login_screen === 'true'
      ? <button className="mini ghost" style={backButtonStyle} onClick={() => setShowLogin(false)}>返回公开首页</button>
      : canReturnToGuest
        ? <button className="mini ghost" style={backButtonStyle} onClick={returnToGuest}>返回游客浏览</button>
        : null;
    if (showLogin && siteConfig?.close_login_entry !== 'true') return <>{loginTopNotice}<div className="glow" /><Login siteTitle={siteConfig?.site_title} siteSubtitle={siteConfig?.site_subtitle} onGuestLogin={showGuestEntry ? openGuestEntry : undefined} />{loginBackButton}<GuestNicknameDialog open={guestEntryOpen} onClose={() => setGuestEntryOpen(false)} onConfirm={finishGuestEntry} /></>;
    if (siteConfig?.skip_login_screen === 'true') return <>{loginTopNotice}<PublicLanding data={siteConfig} onLogin={() => setShowLogin(true)} onGuestLogin={openGuestEntry} showGuestEntry={showGuestEntry} /><GuestNicknameDialog open={guestEntryOpen} onClose={() => setGuestEntryOpen(false)} onConfirm={finishGuestEntry} /></>;
    if (siteConfig?.close_login_entry === 'true') return <>{loginTopNotice}<LoginClosedScreen onGuestLogin={openGuestEntry} showGuestEntry={showGuestEntry} /><GuestNicknameDialog open={guestEntryOpen} onClose={() => setGuestEntryOpen(false)} onConfirm={finishGuestEntry} /></>;
    return <>{loginTopNotice}<div className="glow" /><Login siteTitle={siteConfig?.site_title} siteSubtitle={siteConfig?.site_subtitle} onGuestLogin={showGuestEntry ? openGuestEntry : undefined} /><GuestNicknameDialog open={guestEntryOpen} onClose={() => setGuestEntryOpen(false)} onConfirm={finishGuestEntry} /></>;
  }
  // 维护模式：后台开关开着时，主站所有人只显示维护页。
  if (maintenanceActive && !maintenanceAccess) {
    return <MaintenanceScreen title={siteConfig.maintenance_title || ''} msg={siteConfig.maintenance_msg || ''} allowCode={siteConfig?.maintenance_access_codes_enabled === true} hasSession={!!session} onLogout={logout} onAccessGranted={() => setMaintenanceAccess(true)} />;
  }

  // Build the Dock items without a Hook here. This code is below
  // several intentional early returns (loading, login, maintenance), so using
  // useMemo here would change the Hook order between renders and crash App.
  // Dock 栏位固定按 TABS 顺序（首页/发现/私聊/我的）：抖动拖拽换位已删，
  // 不再读本机存的自定义顺序。
  // 2026-12-26：私信仅 App 提供——网站版 Dock 不放「私聊」栏，只留三栏。
  const dockTabs = isInApp() ? TABS : TABS.filter((tab) => tab.kind !== 'friends');
  const dockItems = dockTabs.map((tab) => ({
    id: tab.to,
    label: tab.label,
    icon: (
      <DockIcon
        kind={tab.kind}
        unread={
          tab.to === '/home' ? boardUnread
            : tab.to === '/friends' ? messageUnread
              : tab.to === '/me' ? notifUnread
                : false
        }
      />
    ),
  }));
  // 没有任何一栏匹配时（比如 /feed 动态页）不默认高亮首页：没有高亮比错误高亮诚实。
  const activeDockItem = dockTabs.find((tab) => isTabActive(tab.to, loc.pathname))?.to ?? '';
  const installedApp = detectInstalledAdminApp() ?? detectInstalledApp();
  const latestAppCode = appUpdate ? Number(appUpdate.app_version_code || 0) : 0;
  const appForce = appUpdate?.app_force_update === 'true';
  const appMinCode = appUpdate ? Number(appUpdate.app_min_code || 0) : 0;
  const appForced = appForce || (!!installedApp && isBelowMinCode(installedApp.code, appMinCode));
  let appIgnored = false;
  try { appIgnored = localStorage.getItem('qz_app_update_ignored') === String(latestAppCode); } catch { /* storage unavailable */ }
  const showAppUpdate = !!installedApp && !!appUpdate && isNewerAppCode(installedApp.code, latestAppCode)
    && !!appUpdate.app_apk_url && !updateDismissed && (appForced || !appIgnored);
  const dismissAppAnnouncement = async (id: number) => {
    const { error } = await supabase.rpc('mark_app_announcement_read', { p_announcement_id: id });
    if (!error) setAppAnnouncements(current => current.filter(item => item.id !== id));
  };
  const ignoreAppUpdate = () => {
    try { localStorage.setItem('qz_app_update_ignored', String(latestAppCode)); } catch { /* storage unavailable */ }
    setUpdateDismissed(true);
  };

  return (
    <div className="qz-ios26-scene">
      <ScrollToTopOnPush pathname={displayLoc.pathname} />
      <>
      <div className="glow" />
      <div className="app-bg qz-ios26-backdrop" style={wp.kind === 'grad'
        ? { background: wp.src, filter: `blur(${wp.blur}px) brightness(${100 - wp.dark}%)` }
        : { backgroundImage: `url(${wp.src === 'default' ? bgUrl : wp.src})`, filter: `blur(${wp.blur}px) brightness(${100 - wp.dark}%)` }} />
      {/* Material You 自动遮罩：浓淡按壁纸 tone 生成，与手动 blur/dark 叠加；
          纯白默认时 CSS 隐藏，像素级不变。 */}
      <div className="app-bg-scrim" aria-hidden="true" />
      <MusicIsland />
      {!showAppUpdate && webSyncPrompt && (
        <WebSyncDialog
          notes={webSyncPrompt.info.notes || ''}
          forced={webSyncPrompt.forced}
          onSync={() => { try { getSyncBridge()?.syncWeb(webSyncPrompt.info.build, WEB_MANIFEST_URL, WEB_BASE_URL); } catch { /* 弹窗内显示失败 */ } }}
          onLater={() => {
            try { localStorage.setItem('qz_web_sync_later', webSyncPrompt.info.build); } catch { /* ignore */ }
            setWebSyncPrompt(null);
          }}
        />
      )}
      {showAppUpdate && installedApp && appUpdate && (
        <AppUpdateDialog app={detectInstalledAdminApp() ? 'admin' : 'main'} currentName={installedApp.name} info={{ ...appUpdate, app_force_update: appForced ? 'true' : 'false' }} onIgnore={ignoreAppUpdate} />
      )}
      {!showAppUpdate && detectInstalledApp() && appAnnouncements.length > 0 && (
        <Suspense fallback={null}>
          <AppAnnouncementDialog announcement={appAnnouncements[0]} onDismiss={id => void dismissAppAnnouncement(id)} />
        </Suspense>
      )}
      {session && (
        <Suspense fallback={null}>
          <BroadcastPopup uid={session.user.id} />
        </Suspense>
      )}
      {/* 审计第 4 批：桌面顶栏玻璃已整体撤掉——.qz-ios26-topnav-glass 在桌面与手机
          两个媒体查询里都是 display:none，里面的 LiquidGlass WebGL 实例却一直在
          首屏初始化。链接与 Dock 完全重复，搜索入口已移到首页搜索条
          （qznb:open-search 事件），退出在「我的」页，整块不再挂载。 */}

      <div className={isChatPage ? "wrap chat-shell" : loc.pathname === '/friends' ? "wrap inbox-shell" : "wrap"}>
        {routePending && <div className="qz-route-progress" role="status" aria-label="正在打开…" />}
        {/*
          页面层叠滑动（fx6 第 4 批）：popLayout 把退场页按实测尺寸弹出文档流、
          新页立即进流盖上来——旧页原地缩小淡出（退后），新页从下方滑入（覆盖）。
          不用手写 absolute：手写 left/right 0 会按 .wrap 的 padding 盒定宽，
          退场页瞬间变宽约 28px 导致文字重排；popLayout 用实测盒定位，无重排。
          全屏页保持纯淡入淡出；减弱动效保持原有无位移行为。
        */}
        <AnimatePresence mode="popLayout">
          <motion.div key={displayLoc.pathname}
            className={isImmersivePage ? "qz-route-transition qz-route-transition--fullscreen" : "qz-route-transition"}
            initial={reduce ? false : isImmersivePage ? pageStackFadeInitial : pageStackCoverInitial}
            animate={isImmersivePage ? pageStackFadeAnimate : pageStackCoverAnimate}
            exit={reduce ? pageStackReducedExit : isImmersivePage ? pageStackFadeExit : pageStackRecedeExit}
            transition={{ duration: reduce ? 0 : pageStackDuration, ease: EASE }}>
            <Suspense fallback={<RouteTransitionSkeleton pathname={displayLoc.pathname} />}>
            <Routes location={displayLoc}>
              <Route path="/" element={<Navigate to="/home" replace />} />
              <Route path="/board" element={<Board />} />
              <Route path="/auth/authorize" element={<AuthAuthorize />} />
              <Route path="/jobs" element={<Jobs />} />
              <Route path="/jobs/status" element={<JobStatus />} />
              <Route path="/jobs/:id" element={<JobDetail />} />
              <Route path="/explore" element={<Explore />} />
              {/* P1-6（2026-12-20 复核结论：不要改成外跳重定向）：这个空 div 是有意的锚点，
                  音乐页本身由 MusicIsland 的全屏 iframe（music.qianzhi.pw）渲染：
                  isMusicPage=true 时挂载/前置 iframe、握手 HELLO、续播会话；
                  改成 Navigate 外跳会摧毁站内播放器、续播与灵动岛。独立打开见
                  MusicIsland 连接失败后的“在新页面打开音乐空间”链接。 */}
              <Route path="/music" element={<div className="qz-music-route-anchor" aria-hidden="true" />} />
              <Route path="/topics" element={<Topics />} />
              <Route path="/surveys" element={<Surveys />} />
              <Route path="/surveys/:id" element={<SurveyDetail />} />
              <Route path="/fate-notebook" element={<ErrorBoundary><FateNotebook /></ErrorBoundary>} />
              <Route path="/particle-flower" element={<ErrorBoundary><ParticleFlower /></ErrorBoundary>} />
              <Route path="/air-ink" element={<ErrorBoundary><AirInk /></ErrorBoundary>} />
              <Route path="/liquid-glass" element={<ErrorBoundary><LiquidGlassPage /></ErrorBoundary>} />
              <Route path="/love-wall" element={<LoveWall />} />
              <Route path="/questions" element={<QuestionBox />} />
              <Route path="/questions/:id" element={<QuestionBox />} />
              <Route path="/songs" element={<SongWall />} />
              <Route path="/daily" element={<Daily
                searchQuery={typeof (displayLoc.state as any)?.searchQuery === 'string' ? (displayLoc.state as any).searchQuery : ''}
                focusPostId={typeof (displayLoc.state as any)?.focusPostId === 'number' ? (displayLoc.state as any).focusPostId : null}
              />} />
              <Route path="/members/:id" element={<Member />} />
              <Route path="/feed" element={<Discover />} />
              <Route path="/albums" element={<Navigate to="/feed" replace state={{ openTab: "albums" }} />} />
              <Route path="/albums/:id" element={<AlbumDetail />} />
              <Route path="/friends" element={<Friends />} />
              <Route path="/messages" element={<Navigate to="/friends" replace />} />
              <Route path="/chat/:cid" element={<Chat />} />
              <Route path="/timeline" element={<Timeline />} />
              <Route path="/timeline/:uid" element={<Timeline />} />
              <Route path="/me" element={<MeHub />} />
              <Route path="/me/content" element={<MeContent />} />
              <Route path="/me/edit" element={<div className="me-compact"><MyProfile /></div>} />
              <Route path="/me/posts" element={<MePosts />} />
              <Route path="/me/favorites" element={<MeFavorites />} />
              <Route path="/me/greetings" element={<MeGreetings />} />
              <Route path="/me/notifications" element={<MeNotifications />} />
              <Route path="/me/feedback" element={<MeFeedback />} />
              <Route path="/me/account" element={<MeAccount />} />
              <Route path="/me/settings" element={<MeSettings />} />
              <Route path="/me/settings/passkey" element={<Navigate to="/me/settings" replace />} />
              <Route path="/me/settings/privacy" element={<MePrivacy />} />
              <Route path="/me/settings/devices" element={<MeDevices />} />
              <Route path="/me/settings/general" element={<MeGeneral />} />
              <Route path="/me/settings/notifications" element={<MeNotifySettings />} />
              <Route path="/me/growth" element={<MeGrowth />} />
              <Route path="/greetings" element={<Greetings />} />
              <Route path="/home" element={<Home />} />
                            <Route path="/capsule" element={<Capsule />} />
              <Route path="/calendar" element={<MemoryCalendar />} />
              <Route path="/wishes" element={<Wishes />} />
              <Route path="/events" element={<Events />} />
              <Route path="/hot" element={<HotSnippets />} />
              <Route path="*" element={<Navigate to="/home" replace />} />
            </Routes>
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </div>

      {!isChatPage && !isImmersivePage && !keyboardOpen && (
        <div
          className={`qz-ios26-dock-host dock-side-${dockSide}`}
          onPointerDown={preloadDockTabFromEvent}
          onMouseOver={preloadDockTabFromEvent}
        >
          {dockCollapsed ? (
            <button
              type="button"
              className={`qz-ios26-dock-collapsed dock-side-${dockSide}`}
              aria-label="展开 Dock"
              title="展开 Dock"
              onClick={() => setDockCollapsed(false)}
            >＋</button>
          ) : (
            <FloatingDock
              items={dockItems}
              activeItem={activeDockItem}
              onItemChange={(id) => {
                const target = TABS.find((tab) => tab.to === id);
                if (target && !isTabActive(target.to, loc.pathname)) nav(target.to);
              }}
              reducedMotion={reduce}
            />
          )}
        </div>
      )}
      {searchOpen && (
        <Suspense fallback={null}>
          <GlobalSearch open={searchOpen} initialQuery={searchInitialQuery} onClose={() => setSearchOpen(false)} />
        </Suspense>
      )}
      {gpsOffer && session && (
        <div role="dialog" aria-modal="true" aria-labelledby="gps-consent-title" onClick={closeGpsOffer} style={{
          position: 'fixed', inset: 0, zIndex: 700,
          background: 'radial-gradient(ellipse at 16% 12%, rgba(82,107,140,.10), transparent 44%), rgba(246,247,249,.56)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18,
          backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
        }}>
          <section onClick={e => e.stopPropagation()} style={{
            width: '100%', maxWidth: 520, maxHeight: '86vh', overflowY: 'auto',
            padding: 'clamp(20px,4vw,26px)', borderRadius: 26, color: '#202733',
            background: 'rgba(255,255,255,.96)',
            border: '1px solid #e7eaee',
            boxShadow: '0 24px 76px rgba(23,43,66,.14)',
            backdropFilter: 'blur(22px)', WebkitBackdropFilter: 'blur(22px)',
          }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 7,
              marginBottom: 10, padding: '5px 10px', borderRadius: 999,
              background: '#eef2f7', color: '#526b8c',
              fontSize: 10, fontWeight: 800, letterSpacing: 1.2,
            }}>
              <span aria-hidden>⌖</span> OPTIONAL LOCATION SHARING
            </div>
            <h2 id="gps-consent-title" style={{ margin: '0 0 10px', fontSize: 22, letterSpacing: '-.3px', color: '#202733' }}>
              分享你所在的城市 / 地区
            </h2>
            <p style={{ margin: '0 0 14px', lineHeight: 1.75, color: '#737d8b', fontSize: 14 }}>
              这是自愿功能。分享后，你所在的镇级地区会显示在管理员后台的成员管理中，帮助管理员识别成员的大致所在地。
            </p>
            <div style={{
              padding: '14px 15px', borderRadius: 17,
              background: '#f8f9fa', // P2-3: 近白渐变改单色
              border: '1px solid #e7eaee',
            }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#202733', marginBottom: 8 }}>分享前请了解</div>
              <ul style={{ margin: 0, paddingLeft: 19, lineHeight: 1.75, color: '#737d8b', fontSize: 13 }}>
                <li>只有点击“用设备定位获取并分享”后，浏览器才会请求一次设备定位；你可以在系统权限提示中拒绝。</li>
                <li>发送给地区识别服务前，定位点会先粗化到约 1 公里级别，并只在估算误差不超过 1000 米时才采用；识别服务（本站服务端、BigDataCloud 或 OpenStreetMap）只会收到这个粗化后的点。</li>
                <li>定位用不了时可以改用网络位置识别：按上网地址估算所在城市，误差可能超过 1000 米，不需要定位授权，识别结果会先让你确认，确认后才保存。</li>
                <li>本站只保存识别出的镇级地区文字，不保存原始 GPS 坐标、街道或门牌号。</li>
                <li>该地区仅在管理员后台成员管理中向超级管理员显示，其他普通成员看不到；拒绝分享不影响网站功能。</li>
                <li>你可以随时到“我的 → 隐私设置”撤回分享，撤回后会删除已保存的地区。</li>
              </ul>
            </div>
            {gpsError && (
              <p role="alert" style={{
                margin: '12px 0 0', padding: '10px 12px', borderRadius: 12,
                color: '#a33f48', background: '#fff2f2', border: '1px solid #f3d7da', lineHeight: 1.6,
              }}>{gpsError}</p>
            )}
            {gpsResult && (
              <div style={{
                marginTop: 12, padding: 13, borderRadius: 14,
                background: '#f0faf4', border: '1px solid #d3eadb',
                color: '#315b43', lineHeight: 1.8, overflowWrap: 'anywhere', fontSize: 13,
              }}>
                <b>已保存分享地区</b><br />
                {gpsResult}<br />
                <small style={{ color: '#668574' }}>你可以在隐私设置中随时撤回。</small>
              </div>
            )}
            {!gpsResult && (
              <>
                <button className="pri" disabled={gpsBusy} onClick={() => void shareDeviceRegion()} style={{
                  width: '100%', marginTop: 14, padding: 13, borderRadius: 14,
                  background: 'linear-gradient(135deg,#de8f3e,#bf671f)', color: '#fff',
                  boxShadow: '0 8px 22px rgba(191,103,31,.28)',
                }}>
                  {gpsBusy ? gpsLocateLabel || '正在处理…' : '用设备定位获取并分享'}
                </button>
                {gpsNetworkCandidate ? (
                  <div style={{
                    marginTop: 10, padding: '12px 13px', borderRadius: 14,
                    background: '#f6f7f9', border: '1px solid #e7eaee', color: '#202733',
                  }}>
                    <div style={{ fontSize: 13, lineHeight: 1.6 }}>网络位置识别到：<b>{gpsNetworkCandidate}</b></div>
                    <div style={{ marginTop: 3, fontSize: 12, color: '#737d8b' }}>这是按上网地址估算的，可能不准。是你所在的地区吗？</div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 9 }}>
                      <button className="pri" disabled={gpsBusy} onClick={() => void confirmNetworkRegion()} style={{
                        flex: 1, padding: 11, borderRadius: 12,
                        background: 'linear-gradient(135deg,#de8f3e,#bf671f)', color: '#fff',
                      }}>
                        是，确认分享
                      </button>
                      <button className="ghost" disabled={gpsBusy} onClick={() => setGpsNetworkCandidate(null)} style={{
                        padding: '11px 16px', borderRadius: 12,
                        border: '1px solid #d9dee5', background: '#fff', color: '#4d5969',
                      }}>
                        不是
                      </button>
                    </div>
                  </div>
                ) : (
                  <button className="ghost" disabled={gpsBusy} onClick={() => void detectNetworkRegion()} style={{
                    width: '100%', marginTop: 8, padding: 12, borderRadius: 14,
                    border: '1px solid #d9dee5', background: '#f6f7f9', color: '#4d5969',
                  }}>
                    定位用不了？改用网络位置识别
                  </button>
                )}
                <div style={{ marginTop: 13, paddingTop: 13, borderTop: '1px solid #e7eaee' }}>
                  <label htmlFor="gps-manual-region" style={{ display: 'block', color: '#4d5969', fontSize: 12, fontWeight: 700, marginBottom: 7 }}>
                    也可以手动填写城市 / 地区
                  </label>
                  <input id="gps-manual-region" value={gpsManualLocation} onChange={event => setGpsManualLocation(event.target.value)}
                    maxLength={80} placeholder="例如：四川省巴中市" autoComplete="off"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 12, border: '1px solid #d9dee5', background: '#fff', color: '#202733' }} />
                  <button className="ghost" disabled={gpsBusy || gpsManualLocation.trim().length < 2}
                    onClick={() => void shareManualRegion()} style={{
                      width: '100%', marginTop: 8, padding: 11, borderRadius: 12,
                      border: '1px solid #d9dee5', background: '#f6f7f9', color: '#4d5969',
                    }}>
                    {gpsBusy ? '正在保存…' : '保存填写的地区'}
                  </button>
                </div>
              </>
            )}
            <p style={{ margin: '10px 0 0', textAlign: 'center', color: '#737d8b', fontSize: 11, lineHeight: 1.5 }}>
              地区识别：BigDataCloud、<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={{ color: '#526b8c' }}>© OpenStreetMap contributors</a>
            </p>
            <button className="ghost" disabled={gpsBusy} onClick={closeGpsOffer} style={{
              width: '100%', marginTop: 8, padding: 12, borderRadius: 14,
              border: '1px solid #d9dee5', background: '#f6f7f9', color: '#4d5969',
            }}>
              {gpsResult ? '完成' : '暂不分享，直接进入网站'}
            </button>
          </section>
        </div>
      )}
      {showWp && (
        <Suspense fallback={null}>
          <WallpaperOnboarding onDone={() => setShowWp(false)} />
        </Suspense>
      )}
      {loginSuccess && (
        <Suspense fallback={null}>
          <LoginSuccessOverlay realName={loginSuccess.realName} durationMs={loginSuccess.durationMs} onDone={() => setLoginSuccess(null)} />
        </Suspense>
      )}
      {welcome !== null && (
        <Suspense fallback={null}>
          <WelcomeOverlay nick={welcome} onDone={welcomeDone} />
        </Suspense>
      )}
      {showGuide && (
        <motion.div role="dialog" aria-modal="true" aria-label="班级网站功能引导"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}
          style={{ position: 'fixed', inset: 0, zIndex: 500, overflow: 'hidden', background: 'radial-gradient(ellipse at 50% 35%, #202b48 0%, #0a0d15 58%, #05060a 100%)' }}>
          <Suspense fallback={null}>
            <GuideCarousel onDone={guideDone} />
          </Suspense>
        </motion.div>
      )}
      {loginPop && (
        <div onClick={closeLoginPop} style={{
          position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(24,20,16,.5)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
          backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
        }}>
          <div onClick={e => e.stopPropagation()} style={{
            width: '100%', maxWidth: 380, borderRadius: 18, padding: 20,
            background: '#fffdf9',
            border: '1px solid #e8dfd3', boxShadow: '0 20px 60px rgba(20,16,8,.35)',
          }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: '#80513c', marginBottom: 6 }}>班级公告</div>
            {loginPop.title && <div style={{ fontSize: 16, fontWeight: 800, color: '#2b2823', marginBottom: 8 }}>{loginPop.title}</div>}
            <div style={{ fontSize: 15, lineHeight: 1.8, whiteSpace: 'pre-wrap', color: '#45403a' }}>{loginPop.content}</div>
            <div style={{ color: '#948a7c', fontSize: 11.5, marginTop: 10 }}>
              {(loginPop.created_at || '').slice(0, 16).replace('T', ' ')}
            </div>
            <button onClick={closeLoginPop} style={{
              marginTop: 14, width: '100%', padding: '11px 0', borderRadius: 999, border: 0,
              background: 'linear-gradient(135deg,#de8f3e,#bf671f)', color: '#fff',
              fontSize: 14, fontWeight: 700, cursor: 'pointer',
            }}>知道了</button>
          </div>
        </div>
      )}
      </>
    </div>
  );
}

// main.tsx 已提供 <HashRouter><AuthProvider>，这里只返回 Shell（重复嵌套路由会直接崩溃黑屏）。
export default function App() {
  return (
    <CallProvider>
      <GroupCallProvider>
        <Shell />
      </GroupCallProvider>
    </CallProvider>
  );
}
