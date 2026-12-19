import { PERMISSION_ERROR_MESSAGE, adminErrorMessage } from '../lib/errorMessage';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { ADMIN_WALLPAPER_KEY, getAdminWallpaperBackground, parseAdminWallpaper, type AdminWallpaper } from '../lib/adminWallpaper';
import { startSitePresence } from '../lib/sitePresence';
import { detectInstalledAdminApp } from '../lib/installedApp';
import { useAuth } from '../auth';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import '../styles-admin-cinematic.css';
import '../styles-admin-unified.css';
import '../styles-admin-scaffold.css';
import '../styles-admin-ops.css';
import '../styles-admin-tokens.css';
import '../styles-admin-pages.css';
import '../styles-admin-contrast.css';
import '../styles-admin-paper.css';
import '../styles-admin-overview-mosaic.css'; // 总览 Mosaic 版式：只覆盖总览页，最后引入
import '../styles-admin-shadcn-shell.css'; // 后台整套壳 shadcn-admin 版式移植（冷白纸面）：只覆盖壳层，最后引入
import '../styles-admin-antd-pro.css'; // 后台整套壳 Ant Design Pro 版式移植：保留作为基础层
import '../styles-admin-reference-second.css'; // 第二张参考图：浅色工作台、暖黄重点与真实数据面板
import '../styles-admin-wallpaper.css'; // 后台壁纸承载与旧深色背景最终清理，必须最后加载
import '../styles-admin-reference-match.css'; // 按用户参考图重做顶部导航与总览结构，最终样式层
import '../styles-admin-reference-glass.css'; // 总览毛玻璃通透层：只覆盖总览页，必须最后引入
import '../styles-admin-reference-polish.css'; // 第 6 步收尾打磨：动效与按压反馈层，只覆盖总览页 + 后台小按钮，必须最后引入
import '../styles-admin-reference-motion.css'; // 全站动效层：切页过渡、全部页面入场 stagger、导航按压反馈，必须最后引入
import '../styles-admin-reference-mobile.css'; // 手机端清理 + 按钮统一：390px 顶栏去重、主键统一琥珀药丸、标题防切，必须最最后引入
import '../styles-admin-overview-grove.css';
import '../styles-admin-grove.css'; // 总览 Grove 改版：只覆盖总览页，必须最后引入
import '../styles-admin-ops-studio.css'; // 运营指挥台与全后台偏好
import '../styles-admin-pro.css'; // 看板组 Pro 改版层（总览/指挥台/数据分析/点击统计/主壳）：Grove 配色，只覆盖本组 4 个功能 + 壳
import '../styles-admin-organize.css'; // 后台导航整理与界面统一：最终覆盖层
import '../styles-admin-konsta-batch4.css'; // 第4批统一收尾：表格/筛选/弹窗/命令面板/toast 规格，必须最后引入
import '../styles-admin-ops-misc.css'; // 运维杂项组 10 功能共用样式（自研 CSS，Grove 浅色）
import '../styles-admin-revamp-content.css'; // 内容组改版共用层：只覆盖 9 个内容页签，最后引入
import AdminWorkspace, { ADMIN_EXTERNAL_LINKS } from '../components/AdminWorkspace';
import AdminAccessDenied from '../components/admin-pro/AdminAccessDenied';
import AdminGuestAccess from '../components/AdminGuestAccess';
import AdminSystemCenter from '../components/AdminSystemCenter';
import AdminAnalyticsCenter from '../components/AdminAnalyticsCenter';
import AdminBackupCenter from '../components/AdminBackupCenter';
import AdminReleaseCenter from '../components/AdminReleaseCenter';
import AdminSecurityCenter from '../components/AdminSecurityCenter';
import AdminApprovalCenter from '../components/AdminApprovalCenter';
import AdminLoveWall from '../components/AdminLoveWall';
import AdminReviewCenter from '../components/AdminReviewCenter';
import AdminAppCenter from '../components/AdminAppCenter';
import AdminNativeAppCenter from '../components/AdminNativeAppCenter';
import AdminAppClickStats from '../components/AdminAppClickStats';
import AdminRecruit from '../components/AdminRecruit';
import AdminAuthorizedRequests from '../components/AdminAuthorizedRequests';
import AdminSongWall from '../components/AdminSongWall';
import AdminMusicDownloads from '../components/AdminMusicDownloads';
import AdminMusicShared from '../components/AdminMusicShared';
import AdminBulkEmail from '../components/AdminBulkEmail';
import AdminBroadcast from '../components/AdminBroadcast';
import AdminCardsEntry from '../components/AdminCardsEntry';
import AdminAccountManagement from '../components/AdminAccountManagement';
import AdminCommunicationCenter from '../components/AdminCommunicationCenter';
import AdminNotificationCenter from '../components/AdminNotificationCenter';
import AdminSecondaryPassword from '../components/AdminSecondaryPassword';
import AdminOpsStudio from '../components/AdminOpsStudio';
import {
  ADMIN_PREFERENCES_EVENT,
  loadAdminPreferences,
  type AdminPreferences,
} from '../lib/adminPreferences';
import Logs from './admin/Logs';
import InviteTab from './admin/InviteTab';
import FeedbackTab from './admin/FeedbackTab';
import ZhiWorkOrdersTab from './admin/ZhiWorkOrdersTab';
import CoupleQuizTab from './admin/CoupleQuizTab';
import GameTab from './admin/GameTab';
import TestTab from './admin/TestTab';
import EventTab from './admin/EventTab';
import Moderate from './admin/Moderate';
import AdminContentManager from '../components/AdminContentManager';
import Settings from './admin/Settings';
import Overview from './admin/Overview';
import BoardMgr from './admin/BoardMgr';

/**
 * Dedicated admin console. The host route verifies the role once before mounting this page.
 */

const TABS_ALL: [string, string, boolean][] = [
  ['overview', '总览', false],
  ['opsStudio', '运营指挥台', false],
  ['analytics', '数据分析', true],
  ['backups', '备份与恢复', true],
  ['release', '版本发布', true],
  ['appCenter', '应用管理', false],
  ['nativeAppCenter', '原生版发布管理', false],
  ['appClickStats', '软件点击统计', false],
  ['recruit', '招聘管理', true],
  ['accounts', '账号管理', true],
  ['invite', '邀请码', false],
  ['moderate', '审核', false],
  ['reviewCenter', '审核中心', false],
  ['contentManager', '内容管理', false],
  ['loveWall', '表白墙', false],
  ['authorizedRequests', '开盒队列', false],
  ['songWall', '歌声墙', false],
  ['musicDownloads', '音乐下载记录', false],
  ['musicShared', '音乐共享账号', false],
  ['bulkEmail', '批量邮件', false],
  ['communication', '沟通中心', false],
  ['broadcast', '广播', false],
  ['notifications', '通知中心', false],
  ['feedback', '反馈', false],
  ['zhiOrders', '给栀的工单', true], // 仅超管：超管的改站指令，提交后须二次确认才执行
  ['coupleQuiz', '情侣问答', true], // 仅超管：小陈想问答题记录（答案+每题停留），只读
  ['cardsAdmin', '圣诞贺卡后台', true], // 仅超管：外部入口，新窗口打开 cards.qianzhi.pw/admin，本页不渲染内容
  ['game', '段位', false],
  ['board', '公告', false],
  ['events', '活动', false],
  ['logs', '日志', false],
  ['mySecurity', '账户安全', false],
  ['security', '安全防护', true],
  ['approvals', '审批中心', true],
  ['system', '安全与监控', true],
  ['guestAccess', '游客管理', false],
  ['settings', '设置', true], // 仅超管
  ['test', '测试', true], // 仅超管
];


export default function Admin({ verifiedRole }: { verifiedRole: 'admin' | 'super_admin' }) {
  const { session } = useAuth();
  const reduceMotion = useReducedMotion();
  const me = session?.user.id ?? '';
  const isDedicatedAdminHost = window.location.hostname.split('.')[0].toLowerCase() === 'admin';

  // 独立 admin 子域名不会加载主站 App，因此在此补充管理员后台的在线心跳。
  // 与总览监听器共享同一 Presence channel，避免管理员自身重复计数。
  useEffect(() => {
    if (!isDedicatedAdminHost || !session?.user.id) return;
    return startSitePresence();
  }, [isDedicatedAdminHost, session?.user.id]);


  useEffect(() => {
    if (!isDedicatedAdminHost || !session) return;
    const uid = session.user.id;
    const device = /Android/.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/.test(navigator.userAgent) ? 'iOS' : 'Desktop';
    const adminAppInfo = detectInstalledAdminApp();
    const client = adminAppInfo ? 'admin:' + adminAppInfo.name : 'web';
    let alive = true;
    let lastActivity = Date.now();
    let inFlight = false;
    const markActivity = () => { lastActivity = Date.now(); };
    // 2026-11-21 用户令取消：后台不再因 20 分钟无操作自动退出。
    // 只保留在线心跳；超过 5 分钟无操作时暂停上报在线状态，不登出。
    const heartbeat = async () => {
      if (!alive) return;
      if (inFlight || document.visibilityState !== 'visible' || Date.now() - lastActivity > 5 * 60 * 1000) return;
      inFlight = true;
      try {
        await supabase.from('member_presence').upsert(
          { profile_id: uid, device, client, updated_at: new Date().toISOString() },
          { onConflict: 'profile_id' }
        );
      } catch { /* 在线统计失败不影响后台操作 */ }
      finally { inFlight = false; }
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      markActivity();
      void heartbeat();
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
  }, [isDedicatedAdminHost, session?.user.id]);
  const [tab, setTab] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('tab') || 'overview';
    } catch {
      return 'overview';
    }
  });
  const [adminPreferences, setAdminPreferences] = useState<AdminPreferences>(loadAdminPreferences);
  useEffect(() => {
    const onPreferencesChanged = (event: Event) => {
      const detail = (event as CustomEvent<AdminPreferences>).detail;
      if (detail) setAdminPreferences(detail);
    };
    const onPopState = () => {
      try {
        setTab(new URLSearchParams(window.location.search).get('tab') || 'overview');
      } catch {
        setTab('overview');
      }
    };
    window.addEventListener(ADMIN_PREFERENCES_EVENT, onPreferencesChanged);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener(ADMIN_PREFERENCES_EVENT, onPreferencesChanged);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);
  const [toast, setToast] = useState<{ id: number; text: string; kind: 'success' | 'error' | 'info'; undoAuditId?: number; relogin?: boolean } | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const toastTimer = useRef<number | null>(null);
  const toastSequence = useRef(0);
  const isErrorMessage = (text: string) => /失败|错误|异常|无效|拒绝|中止|无法|请检查|未能|请填写|请先|请选择|必须|暂不能|尚未|权限不足|无权|不存在|不支持|不一致|超过|未登录|不完整/.test(text);
  function setMsg(text: string) {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    if (!text.trim()) {
      setToast(null);
      toastTimer.current = null;
      return;
    }
    const id = ++toastSequence.current;
    const kind = isErrorMessage(text) ? 'error' : /正在|处理中|导出中/.test(text) ? 'info' : 'success';
    // 权限类错误（多为二级验证过期）：附「重新登录」按钮并延长停留时间
    const relogin = text.includes(PERMISSION_ERROR_MESSAGE);
    setToast({ id, text, kind, relogin });
    toastTimer.current = window.setTimeout(() => {
      setToast(current => current?.id === id ? null : current);
      toastTimer.current = null;
    }, relogin ? 15000 : kind === 'error' ? 9000 : kind === 'info' ? 12000 : 5200);
  }
  // 可撤销的成功提示：带「撤销」按钮，显示约 8 秒；点后按审计 id 回滚上一步
  // 审核/置顶操作，并重挂当前页签刷新数据。普通 setMsg 行为不变。
  function setUndoableMsg(text: string, auditId: number) {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    const id = ++toastSequence.current;
    setToast({ id, text, kind: 'success', undoAuditId: auditId });
    toastTimer.current = window.setTimeout(() => {
      setToast(current => current?.id === id ? null : current);
      toastTimer.current = null;
    }, 8000);
  }
  async function undoFromToast(auditId: number) {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = null;
    setToast(null);
    const { error } = await supabase.rpc('admin_undo_moderation', { p_audit_id: auditId });
    if (error) { setMsg('撤销失败：' + adminErrorMessage(error)); return; }
    setRefreshNonce(current => current + 1);
    setMsg('已撤销上一步操作。');
  }
  useEffect(() => () => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
  }, []);
  const [q0, setQ0] = useState('');
  // 后台独立密码未设置提示：登录时由 AdminLogin 写入 sessionStorage 标记，
  // 进入后台后显示一条可关闭横幅，引导到账户安全设置；设置成功或手动
  // 关闭后清除标记，本次会话不再出现。
  const [separatePwHint, setSeparatePwHint] = useState(() => {
    try { return sessionStorage.getItem('qz_admin_separate_pw_hint') === '1'; } catch { return false; }
  });
  function dismissSeparatePwHint() {
    try { sessionStorage.removeItem('qz_admin_separate_pw_hint'); } catch { /* 忽略存储失败 */ }
    setSeparatePwHint(false);
  }
  const [adminWallpaper, setAdminWallpaper] = useState<AdminWallpaper>({ type: 'none' });
  const isSuper = verifiedRole === 'super_admin';

  useEffect(() => {
    let alive = true;
    const loadWallpaper = async () => {
      const { data, error } = await supabase
        .from('site_settings')
        .select('value')
        .eq('key', ADMIN_WALLPAPER_KEY)
        .maybeSingle();
      if (!alive || error) return;
      setAdminWallpaper(parseAdminWallpaper(data?.value));
    };
    void loadWallpaper();
    const onWallpaperChanged = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      setAdminWallpaper(parseAdminWallpaper(detail));
    };
    window.addEventListener('qz:admin-wallpaper-changed', onWallpaperChanged);
    return () => {
      alive = false;
      window.removeEventListener('qz:admin-wallpaper-changed', onWallpaperChanged);
    };
  }, []);

  const adminWallpaperBackground = getAdminWallpaperBackground(adminWallpaper);
  const adminWallpaperStyle = adminWallpaperBackground
    ? ({ '--admin-wallpaper-image': adminWallpaperBackground } as CSSProperties)
    : undefined;
  const tabs = TABS_ALL.filter(([, , sup]) => !sup || isSuper);

  // switchTab 是所有入口（侧栏、命令面板、收藏、总览药丸、系统中心按钮）
  // 的唯一切页点：在这里拦住不存在的 id 与当前角色无权访问的超管页签，
  // 否则内容区只剩空白（审计 FIX-4-2）。被拦时留在当前页并给提示。
  function switchTab(id: string) {
    const def = TABS_ALL.find(([tabId]) => tabId === id);
    if (!def) { setMsg('这个管理功能不存在或已被移除。'); return; }
    if (def[2] && !isSuper) { setMsg('需要超级管理员权限才能打开这个功能。'); return; }
    // 外部入口不切页签：新窗口打开，避免切到无内容渲染的 id 出现空白页。
    const externalHref = ADMIN_EXTERNAL_LINKS[id];
    if (externalHref) { window.open(externalHref, '_blank', 'noopener,noreferrer'); return; }
    setTab(id); setMsg('');
    try {
      const url = new URL(window.location.href);
      if (id === 'overview') url.searchParams.delete('tab');
      else url.searchParams.set('tab', id);
      window.history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch { /* URL 状态写入失败不影响切页 */ }
    // 全局 quiet-premium.css 把 html 设了 scroll-behavior: smooth，裸
    // scrollTo 会变成约 300ms 的滑动，切页中途标题正好一半藏在 sticky
    // 顶栏下（用户手机截图同款）。显式 instant 立即归零。
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // 当前页签若因角色变化不再可达（例如收藏里存了旧的超管页签），
  // 同样显示提示而不是空白。
  const activeTabDef = TABS_ALL.find(([tabId]) => tabId === tab);
  const activeTabForbidden = Boolean(activeTabDef?.[2] && !isSuper);
  const activeTabUnknown = !activeTabDef;

  function signOut() {
    void supabase.auth.signOut({ scope: 'local' }).then(({ error }) => {
      if (error) {
        console.error('管理员退出当前设备失败：', error);
        return;
      }
      location.reload();
    }).catch(error => console.error('管理员退出当前设备失败：', error));
  }

  if (!session) {
    return <div className="center" style={{ minHeight: '60vh' }}>登录会话已失效，请返回管理员登录页重新登录。</div>;
  }
  return (
    <div
      className="admin-shell-v3"
      data-has-admin-wallpaper={adminWallpaperBackground ? "true" : undefined}
      data-admin-density={adminPreferences.density}
      data-admin-large-text={adminPreferences.largeText ? 'true' : 'false'}
      data-admin-high-contrast={adminPreferences.highContrast ? 'true' : 'false'}
      data-admin-reduce-motion={adminPreferences.reduceMotion ? 'true' : 'false'}
      data-admin-focus-mode={adminPreferences.focusMode ? 'true' : 'false'}
      data-admin-privacy-mask={adminPreferences.privacyMask ? 'true' : 'false'}
      style={adminWallpaperStyle}
    >
      <AdminWorkspace
        tabs={tabs}
        activeTab={tab}
        onSelect={switchTab}
        onLogout={signOut}
        isSuper={isSuper}
        memberSearch={q0}
        onMemberSearchChange={setQ0}
        onMemberSearchSubmit={() => switchTab('accounts')}
        onRefresh={() => setRefreshNonce(value => value + 1)}
      >
        {toast && typeof document !== 'undefined' && createPortal(
          <div key={toast.id} className={`admin-toast admin-toast--${toast.kind}`}
            role={toast.kind === 'error' ? 'alert' : 'status'} aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}>
            <span className="admin-toast-icon" aria-hidden="true">
              {toast.kind === 'error' ? '!' : toast.kind === 'info' ? '…' : '✓'}
            </span>
            <div className="admin-toast-copy">
              <strong>{toast.kind === 'error' ? '操作未完成' : toast.kind === 'info' ? '正在处理' : '操作成功'}</strong>
              <span>{toast.text}</span>
            </div>
            {toast.undoAuditId != null && (
              <button type="button" className="admin-toast-undo" onClick={() => void undoFromToast(toast.undoAuditId!)}>
                撤销
              </button>
            )}
            {toast.relogin && (
              <button type="button" className="admin-toast-undo" onClick={signOut}>
                重新登录
              </button>
            )}
            <button type="button" className="admin-toast-close" aria-label="关闭提示" onClick={() => {
              if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
              toastTimer.current = null;
              setToast(null);
            }}>×</button>
          </div>,
          document.body,
        )}
        {separatePwHint && tab !== 'mySecurity' && (
          <div role="status" style={{
            display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap',
            margin: '0 0 12px', padding: '12px 14px', borderRadius: 14,
            border: '1px solid #ffe58f', background: '#fffbe6',
          }}>
            <span style={{ fontSize: 13.5, flex: '1 1 220px' }}>
              你还没设置独立后台密码，现在后台和主站共用一个密码。设置后两个密码分开，主站密码将不能登录后台。
            </span>
            <button type="button" className="mini" onClick={() => { dismissSeparatePwHint(); switchTab('mySecurity'); }}>
              去设置
            </button>
            <button type="button" className="mini ghost" aria-label="关闭提示" onClick={dismissSeparatePwHint}>
              关闭
            </button>
          </div>
        )}
        {/* popLayout：新页签立即入场、旧页签淡出时脱离布局，不留 mode="wait" 的空白档（切页签约 1 秒白屏）。 */}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            className="admin-content"
            key={tab + ':' + refreshNonce}
            data-tab={tab}
            aria-live="polite"
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4, transition: { duration: 0.12, ease: [0.22, 1, 0.36, 1] } }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
          {tab === 'overview' && <Overview setMsg={setMsg} go={switchTab} isSuper={isSuper} />}
          {tab === 'opsStudio' && <AdminOpsStudio setMsg={setMsg} go={switchTab} isSuper={isSuper} tabs={TABS_ALL} />}
          {tab === 'analytics' && isSuper && <AdminAnalyticsCenter setMsg={setMsg} />}
          {tab === 'backups' && isSuper && <AdminBackupCenter setMsg={setMsg} />}
          {tab === 'release' && isSuper && <AdminReleaseCenter />}
          {tab === 'appCenter' && <AdminAppCenter setMsg={setMsg} />}
          {tab === 'nativeAppCenter' && <AdminNativeAppCenter setMsg={setMsg} />}
          {tab === 'appClickStats' && <AdminAppClickStats setMsg={setMsg} />}
          {tab === 'recruit' && isSuper && <AdminRecruit setMsg={setMsg} />}
          {tab === 'accounts' && isSuper && <AdminAccountManagement me={me} isSuper={isSuper} setMsg={setMsg} extQ={q0} />}
          {tab === 'moderate' && <Moderate setMsg={setMsg} setUndoableMsg={setUndoableMsg} />}
          {tab === 'reviewCenter' && <AdminReviewCenter me={me} isSuper={isSuper} setMsg={setMsg} go={switchTab} />}
          {tab === 'contentManager' && <AdminContentManager setMsg={setMsg} setUndoableMsg={setUndoableMsg} />}
          {tab === 'loveWall' && <AdminLoveWall setMsg={setMsg} />}
          
          {tab === 'authorizedRequests' && <AdminAuthorizedRequests setMsg={setMsg} />}
          {tab === 'songWall' && <AdminSongWall setMsg={setMsg} />}
          {tab === 'musicDownloads' && <AdminMusicDownloads setMsg={setMsg} />}
          {tab === 'musicShared' && <AdminMusicShared setMsg={setMsg} />}
          {tab === 'bulkEmail' && <AdminBulkEmail setMsg={setMsg} />}
          {tab === 'communication' && <AdminCommunicationCenter me={me} isSuper={isSuper} setMsg={setMsg} />}
          {tab === 'broadcast' && <AdminBroadcast me={me} setMsg={setMsg} />}
          {tab === 'notifications' && <AdminNotificationCenter setMsg={setMsg} />}
          {tab === 'board' && <BoardMgr me={me} setMsg={setMsg} isSuper={isSuper} />}
          {tab === 'events' && <EventTab me={me} setMsg={setMsg} />}
          {tab === 'logs' && <Logs />}
          {tab === 'mySecurity' && <AdminSecondaryPassword />}
          {tab === 'security' && isSuper && <AdminSecurityCenter session={session} setMsg={setMsg} setUndoableMsg={setUndoableMsg} />}
          {tab === 'approvals' && isSuper && <AdminApprovalCenter setMsg={setMsg} me={me} />}
          {tab === 'system' && isSuper && <AdminSystemCenter setMsg={setMsg} go={switchTab} />}
          {tab === 'guestAccess' && <AdminGuestAccess setMsg={setMsg} />}
          {tab === 'settings' && isSuper && <Settings me={me} setMsg={setMsg} />}
          {tab === 'invite' && <InviteTab isSuper={isSuper} setMsg={setMsg} />}
          {tab === 'feedback' && <FeedbackTab me={me} isSuper={isSuper} setMsg={setMsg} />}
          {tab === 'zhiOrders' && isSuper && <ZhiWorkOrdersTab me={me} isSuper={isSuper} setMsg={setMsg} />}
          {tab === 'coupleQuiz' && isSuper && <CoupleQuizTab setMsg={setMsg} />}
          {tab === 'game' && <GameTab setMsg={setMsg} />}
          {tab === 'test' && isSuper && <TestTab setMsg={setMsg} />}
          {tab === 'cardsAdmin' && isSuper && <AdminCardsEntry />}
          {!activeTabUnknown && !activeTabForbidden && tab !== 'cardsAdmin' && ADMIN_EXTERNAL_LINKS[tab] && (
            <div className="center" style={{ minHeight: '40vh', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0 }}>是外部后台，在新窗口打开，本页不显示内容。</p>
              <button type="button" className="mini" onClick={() => window.open(ADMIN_EXTERNAL_LINKS[tab], '_blank', 'noopener,noreferrer')}>在新窗口打开</button>
            </div>
          )}
          {(activeTabUnknown || activeTabForbidden) && (
            <AdminAccessDenied
              title={activeTabForbidden ? '需要超级管理员权限' : '这个管理功能不存在或已被移除'}
              description={
                activeTabForbidden
                  ? '这个功能只有超级管理员能打开。你可以先回总览，继续处理其他待办。'
                  : '这个管理功能不存在或已被移除。你可以先回总览，从导航里重新进入。'
              }
              onBack={() => switchTab('overview')}
            />
          )}
          </motion.div>
        </AnimatePresence>
      </AdminWorkspace>
    </div>
  );
}
