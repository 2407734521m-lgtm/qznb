import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { BROADCAST_WAKE_CHANNEL, BROADCAST_WAKE_EVENT } from '../lib/broadcastWake';
import { isInApp } from '../lib/installedApp';
import { LocationError, resolveApproximateRegion, resolveRegionByNetwork, saveSharedRegion } from '../lib/location';
import './BroadcastPopup.css';
import FreeFxLoader from './fx6/loaders/FreeFxLoaders';
import { useScrollLock } from '../lib/useScrollLock';

type BroadcastKind = 'popup' | 'location' | 'vote' | 'form' | 'signup' | 'refresh' | 'app_update';
// 成员端 visual_style：后台线复用同一套 bc-card--<style> class 名。
type BroadcastVisualStyle = 'standard' | 'highlight' | 'compact' | 'update' | 'hero' | 'urgent' | 'celebration' | 'glass';
type Broadcast = {
  id: number;
  kind: BroadcastKind;
  title: string;
  body: string;
  button_label: string;
  audience: string;
  created_at: string;
  expires_at: string | null;
  options: unknown;
  starts_at: string | null;
  poke_at: string | null;
  poke_count: number;
  image_url: string | null;
  action_url: string | null;
  action_label: string;
  visual_style: BroadcastVisualStyle;
  max_impressions: number;
  repeat_interval_hours: number;
  delivery_view_count: number;
  delivery_last_viewed_at: string | null;
  poke_target_matches: boolean;
  // app_update 专属：服务端算好返回，前端只读，不自己判断是否强制。
  release_version_name: string | null;
  release_version_code: number | null;
  release_apk_url: string | null;
  release_notes: string | null;
  is_forced: boolean;
};

const KICKER: Record<BroadcastKind, string> = {
  popup: '管理员广播',
  location: '位置共享',
  vote: '投票征集',
  form: '信息征集',
  signup: '活动报名',
  refresh: '远程刷新',
  app_update: '应用更新',
};
const DEFAULT_TITLE: Record<BroadcastKind, string> = {
  popup: '管理员消息',
  location: '位置共享邀请',
  vote: '投票征集',
  form: '信息征集',
  signup: '活动报名',
  refresh: '远程刷新',
  app_update: '发现新版本',
};

// 服务端 visual_style 可能是旧值或任意串：只认白名单，其余回落 standard，
// 避免拼出未知的 bc-card--xxx class。
const VISUAL_STYLES: ReadonlySet<string> = new Set([
  'standard', 'highlight', 'compact', 'update', 'hero', 'urgent', 'celebration', 'glass',
]);
function styleClass(b: Broadcast): BroadcastVisualStyle {
  return VISUAL_STYLES.has(b.visual_style) ? b.visual_style : 'standard';
}

// apk 只允许 https（与 AppUpdateDialog 同口径）；否则更新按钮禁用，不跳转。
function appUpdateUrl(b: Broadcast): string {
  if (!b.release_apk_url) return '';
  try {
    const parsed = new URL(b.release_apk_url, window.location.href);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch { return ''; }
}


function voteOptions(b: Broadcast): string[] {
  if (!Array.isArray(b.options)) return [];
  return b.options.filter((o): o is string => typeof o === 'string' && o.trim().length > 0);
}

// 弥散玻璃改版（2026-12-05 用户选 B）：按类型给一个图标牌，纯视觉，不影响回执逻辑。
const KIND_ICON: Record<BroadcastKind, ReactNode> = {
  popup: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11l18-7-4 16-5-6-9-3z" /><path d="M12 14l3 6" /></svg>
  ),
  vote: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" /></svg>
  ),
  signup: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
  ),
  form: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
  ),
  location: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21s-7-5.5-7-11a7 7 0 0114 0c0 5.5-7 11-7 11z" /><circle cx="12" cy="10" r="2.6" /></svg>
  ),
  refresh: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 11-2.6-6.4" /><path d="M21 3v6h-6" /></svg>
  ),
  app_update: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V5m0 0-4 4m4-4 4 4" /><path d="M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V17" /></svg>
  ),
};

function SuccessBlock({ children }: { children: ReactNode }) {
  return (
    <div className="bc-success-wrap">
      <div className="bc-check-ring" aria-hidden="true">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#23845b" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg>
      </div>
      <p className="bc-success">{children}</p>
    </div>
  );
}

// 管理员广播弹窗：后台「弹窗广播」发布后，成员端在主站 Shell 里轮询领取。
// - popup：普通弹窗，展示次数和重复间隔由管理员配置，并记录查看、点击与关闭事件。
// - location：位置征集，必须本人点同意才走定位；只保存镇级地区文字
//   （坐标在定位工具里先粗化到约 1 公里网格，估算误差不超过 1000 米才采用），
//   拒绝/未授权也会回执给后台统计。
// - vote：投票征集，选项来自 options，选一项提交，回执 status=voted、answer=选项原文。
// - form：填写征集，填文字提交，回执 status=submitted、answer=填写内容。
// - signup：报名征集，参加回执 joined、不参加回执 not_joined。
// - refresh：远程刷新，不弹窗，领到后先写回执再刷新页面（sessionStorage 防重复刷新）。
// - app_update：应用更新，大版本号 + Build 序号 + 更新说明 + 下载按钮；
//   release_* 与 is_forced 由服务端算好返回，前端只读，不自己判断是否强制；
//   apk 只允许 https，非强制可点「稍后」（回执 declined，管理员催办仍可重弹），
//   强制时不渲染关闭/忽略按钮，Esc 与点灰区也不关；不走 popup 的 action_url 逻辑。
// - 受众 selected：服务端只返回当前账号的收件记录，成员端不会接收到其他人的定向广播。
// - 定时发布：starts_at 在未来的广播对成员不可见，到点自动生效。
// - 催办重弹：管理员点「催办」后（poke_at 晚于本人 declined 回执），之前选了
//   「暂不参与」的人会被重新弹一次；其他已有回执的人仍不重复弹。refresh 不参与。
//   定向催办（poke_target_ids 非空）只重弹给名单内的人；位置征集里系统未授权
//   （denied）也可被催办重弹。重弹时弹窗顶上会写明「再次提醒 · 第 N 次」。
// 三种征集都可以点「暂不参与」跳过（回执 declined），之后不再重复弹。
export default function BroadcastPopup({ uid }: { uid: string }) {
  const [current, setCurrent] = useState<Broadcast | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const [networkCandidate, setNetworkCandidate] = useState<string | null>(null);
  const [busyLabel, setBusyLabel] = useState('');
  const [sharedRegion, setSharedRegion] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [formText, setFormText] = useState('');
  const [answered, setAnswered] = useState<string | null>(null);
  const [pokeTimes, setPokeTimes] = useState<number | null>(null);
  const currentRef = useRef<Broadcast | null>(null);
  currentRef.current = current;
  // 位置征集等广播弹窗打开时锁住背后页面滚动（以前没锁，滑弹窗会连带滑走页面）。
  useScrollLock(current !== null);
  // 本次会话已处理过的广播 id → 处理时刻；轮询据此跳过，避免关掉后立刻重弹。
  const actedRef = useRef<Map<number, number>>(new Map());

  const poll = useCallback(async () => {
    if (currentRef.current) return;
    try {
      const platform = isInApp() ? 'mobile' : 'web';
      const { data, error: loadError } = await supabase.rpc('member_active_broadcasts', {
        p_client_platform: platform,
      });
      if (loadError || !data?.length) return;
      const visible = data as Broadcast[];
      if (!visible.length) return;
      const ids = visible.map(d => d.id);
      const { data: mine } = await supabase.from('broadcast_receipts')
        .select('broadcast_id, status, updated_at')
        .eq('user_id', uid)
        .in('broadcast_id', ids);
      const mineMap = new Map((mine ?? []).map(r => [r.broadcast_id, r]));
      const next = visible.find(d => {
        const r = mineMap.get(d.id);
        const canRepeat = d.kind === 'popup'
          && d.delivery_view_count < d.max_impressions
          && (!d.delivery_last_viewed_at
            || Date.now() - new Date(d.delivery_last_viewed_at).getTime() >= d.repeat_interval_hours * 60 * 60 * 1000);
        if (!r) return canRepeat || d.kind !== 'popup';
        // 普通弹窗按后台配置的展示次数和间隔控制重复显示；
        // 征集类仍按一次提交/暂不参与的回执规则处理。
        const isPokeDue = d.kind !== 'refresh'
          && (r.status === 'declined' || (d.kind === 'location' && r.status === 'denied'))
          && !!d.poke_at
          && new Date(d.poke_at).getTime() > new Date(r.updated_at).getTime()
          && d.poke_target_matches;
        // 本次会话里已经处理过的弹窗不再弹（催办在处理之后到达的除外），
        // 防止关闭后 800ms 的复查轮询抢在服务端状态落定前把它又弹出来。
        const actedAt = actedRef.current.get(d.id);
        if (actedAt !== undefined && !(d.poke_at && new Date(d.poke_at).getTime() > actedAt)) return false;
        // 普通弹窗点了「知道了」/行动按钮（回执 seen）就是处理完毕，永不再弹；
        // 展示次数只管没点过任何按钮就离开的被动重弹。
        if (d.kind === 'popup' && r.status === 'seen') return false;
        return isPokeDue || canRepeat;
      });
      if (next && next.kind === 'refresh') {
        // 远程刷新：不弹窗。先写回执（刷新后靠回执排除），再用 sessionStorage 守卫防循环。
        const guardKey = `bc_refresh_done_${next.id}`;
        try {
          await supabase.from('broadcast_receipts').upsert({
            broadcast_id: next.id,
            user_id: uid,
            status: 'seen',
            region: null,
            answer: null,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'broadcast_id,user_id' });
        } catch { /* 回执失败也继续靠守卫避免死循环 */ }
        if (!window.sessionStorage.getItem(guardKey)) {
          window.sessionStorage.setItem(guardKey, '1');
          window.location.reload();
        }
        return;
      }
      if (next) {
        const mine = mineMap.get(next.id);
        const isPokeReshow = !!mine
          && !!next.poke_at
          && new Date(next.poke_at).getTime() > new Date(mine.updated_at).getTime()
          && (mine.status === 'declined' || (next.kind === 'location' && mine.status === 'denied'));
        setPokeTimes(isPokeReshow ? (next.poke_count ?? 1) : null);
        setSharedRegion(null);
        setError('');
        setManual('');
        setNetworkCandidate(null);
        setBusyLabel('');
        setSelected('');
        setFormText('');
        setAnswered(null);
        setCurrent(next as Broadcast);
      }
    } catch { /* 轮询失败不打扰使用 */ }
  }, [uid]);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void poll();
    }, 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') void poll(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [poll]);

  // 叫醒信号：后台发布新广播后往 broadcast-wake 频道发一条轻信号
  // （只有事件名和时间戳，不带任何广播内容），收到就立刻跑一次 poll()，
  // 不用等下一轮 60 秒定时。60 秒轮询 + visibilitychange 全部保留当兜底；
  // Realtime 断线由客户端自己重连，重连不上就靠轮询。订阅失败静默，不打扰用户。
  // ref 守卫防重复订阅：StrictMode 下 effect 跑两次也只订一次。
  const wakeChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  useEffect(() => {
    if (wakeChannelRef.current) return;
    const channel = supabase.channel(BROADCAST_WAKE_CHANNEL, {
      config: { broadcast: { self: false } },
    });
    wakeChannelRef.current = channel;
    channel
      .on('broadcast', { event: BROADCAST_WAKE_EVENT }, () => { void poll(); })
      .subscribe();
    return () => {
      wakeChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [poll]);

  const currentId = current?.id;
  useEffect(() => {
    if (currentId === undefined) return;
    // supabase-js 的 rpc 构建器是惰性 thenable：不 await/then 就不会发请求，
    // 之前用 void 直接丢弃导致 view 事件从未落库、展示次数一直是 0。
    void supabase.rpc('record_broadcast_delivery_event', {
      p_broadcast_id: currentId,
      p_event: 'view',
    }).then(() => undefined, () => undefined);
  }, [currentId]);

  async function receipt(status: 'seen' | 'declined' | 'shared' | 'denied' | 'voted' | 'submitted' | 'joined' | 'not_joined', region?: string, answer?: string) {
    if (!current) return;
    try {
      await supabase.from('broadcast_receipts').upsert({
        broadcast_id: current.id,
        user_id: uid,
        status,
        region: region ?? null,
        answer: answer ?? null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'broadcast_id,user_id' });
    } catch { /* 回执失败不阻塞关闭 */ }
  }

  function close() {
    if (current) {
      actedRef.current.set(current.id, Date.now());
      void supabase.rpc('record_broadcast_delivery_event', {
        p_broadcast_id: current.id,
        p_event: 'dismiss',
      }).then(() => undefined, () => undefined);
    }
    setCurrent(null);
    setPokeTimes(null);
    setBusy(false);
    setBusyLabel('');
    setError('');
    setManual('');
    setNetworkCandidate(null);
    setSharedRegion(null);
    setSelected('');
    setFormText('');
    setAnswered(null);
    window.setTimeout(() => void poll(), 800);
  }

  // Esc / 点灰区可关——强制更新弹窗除外（is_forced 为真时不注册、不响应）。
  const isForcedUpdate = current?.kind === 'app_update' && current.is_forced === true;
  useEffect(() => {
    if (!current || isForcedUpdate) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [current, isForcedUpdate]);

  function onOverlayClick(e: ReactMouseEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;
    if (isForcedUpdate) return;
    close();
  }

  async function openPopupAction() {
    if (!current?.action_url || !current.action_url.startsWith('/') || current.action_url.startsWith('//')) return;
    const destination = current.action_url;
    setBusy(true);
    await supabase.rpc('record_broadcast_delivery_event', {
      p_broadcast_id: current.id,
      p_event: 'click',
    });
    await receipt('seen');
    setBusy(false);
    close();
    window.location.assign(destination);
  }

  // app_update 不走 popup 的 action_url 逻辑：只认 release_apk_url（https 才可用）。
  async function openAppUpdate() {
    if (!current || current.kind !== 'app_update') return;
    const url = appUpdateUrl(current);
    if (!url) return;
    setBusy(true);
    // 先记 click 回执，再跳转（跳转后页面卸载，后面的 receipt/close 不再重要，
    // 但顺序上 click 必须先落库）。
    await supabase.rpc('record_broadcast_delivery_event', {
      p_broadcast_id: current.id,
      p_event: 'click',
    });
    await receipt('seen');
    setBusy(false);
    close();
    window.location.assign(url);
  }

  // 非强制更新的「稍后」：记 declined 而不是 seen——本次不再弹，
  // 管理员催办（poke）仍可重弹；记 seen 会永久不再弹。
  async function dismissAppUpdate() {
    await receipt('declined');
    close();
  }

  async function confirmPopup() {
    await receipt('seen');
    close();
  }

  async function declineLocation() {
    await receipt('declined');
    close();
  }

  async function skipCollect() {
    await receipt('declined');
    close();
  }

  async function submitVote() {
    if (!selected) return;
    setBusy(true);
    await receipt('voted', undefined, selected);
    setBusy(false);
    setAnswered(`你投了「${selected}」，谢谢参与。`);
  }

  async function submitForm() {
    const text = formText.trim();
    if (!text) return;
    setBusy(true);
    await receipt('submitted', undefined, text);
    setBusy(false);
    setAnswered('已提交，谢谢填写。');
  }

  async function submitSignup(join: boolean) {
    setBusy(true);
    await receipt(join ? 'joined' : 'not_joined', undefined, join ? '参加' : '不参加');
    setBusy(false);
    setAnswered(join ? '已报名，活动见。' : '已记下：这次不参加。');
  }

  async function shareDevice() {
    if (!current) return;
    setBusy(true);
    setBusyLabel('正在定位并识别地区…');
    setError('');
    setNetworkCandidate(null);
    try {
      const region = await resolveApproximateRegion(progress => {
        setBusyLabel(`正在定位…当前估算误差约 ${progress.totalErrorMeters} 米`);
      });
      setBusyLabel('正在识别地区…');
      const saved = await saveSharedRegion(region);
      await receipt('shared', saved);
      setSharedRegion(saved);
    } catch (e) {
      const message = e instanceof Error ? e.message : '分享失败，请稍后重试或手动填写城市/地区。';
      setError(message);
      // 系统权限被明确拒绝时先记一笔，之后改网络识别或手动填写成功会覆盖为 shared。
      if (e instanceof LocationError && e.kind === 'denied') void receipt('denied');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }

  async function shareNetwork() {
    if (!current) return;
    setBusy(true);
    setBusyLabel('正在用网络位置识别…');
    setError('');
    try {
      // 网络位置按上网地址估算，可能不准：先给成员看，确认了才保存。
      setNetworkCandidate(await resolveRegionByNetwork());
    } catch (e) {
      setError(e instanceof Error ? e.message : '网络位置识别失败，请手动填写城市/地区。');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }

  async function confirmNetwork() {
    if (!current || !networkCandidate) return;
    setBusy(true);
    setBusyLabel('正在保存…');
    setError('');
    try {
      const saved = await saveSharedRegion(networkCandidate);
      await receipt('shared', saved);
      setSharedRegion(saved);
      setNetworkCandidate(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请手动填写城市/地区。');
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }

  async function shareManual() {
    if (!current) return;
    setBusy(true);
    setError('');
    try {
      const saved = await saveSharedRegion(manual);
      await receipt('shared', saved);
      setSharedRegion(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败，请检查城市/地区名称。');
    } finally {
      setBusy(false);
    }
  }

  if (!current) return null;

  const kind = current.kind;
  const isLocation = kind === 'location';
  const isAppUpdate = kind === 'app_update';
  const title = current.title.trim() || DEFAULT_TITLE[kind];
  const options = kind === 'vote' ? voteOptions(current) : [];
  // 成功态与效果图一致：只显示对勾环 + 成功文字 + 完成按钮，不再带图标牌/标题/正文。
  const showSuccess = answered !== null || (isLocation && !!sharedRegion);
  // app_update 没指定样式时默认走 update 卡；其余 kind 按 visual_style。
  const visualStyle = isAppUpdate && styleClass(current) === 'standard' ? 'update' : styleClass(current);
  const updateUrl = isAppUpdate ? appUpdateUrl(current) : '';
  const updateNotes = (current.release_notes || '').trim();

  // shadcn Dialog 思路：卡片分滚动区（bc-scroll）与固定底部（bc-foot），
  // 长内容只有中间滚，底部按钮初打开就可见，不会被截在首屏外。
  return (
    <div className="bc-overlay" role="dialog" aria-modal="true" aria-label={title} onClick={onOverlayClick}>
      <div className={`bc-card bc-card--${visualStyle}`}>
        <div className="bc-scroll">
          {!showSuccess && (
            <>
              {current.image_url && (
                <div className="bc-hero">
                  <img src={current.image_url} alt="" loading="lazy" />
                  <span className="bc-hero-cap">CLASS MEMORY</span>
                </div>
              )}
              {isAppUpdate ? (
                <div className="bc-update-head">
                  <div className="bc-medallion" aria-hidden="true">{KIND_ICON[kind]}</div>
                  {isForcedUpdate && <span className="bc-update-forced">强制更新</span>}
                </div>
              ) : (
                <div className="bc-medallion" aria-hidden="true">{KIND_ICON[kind]}</div>
              )}
              <span className="bc-kicker">{KICKER[kind]}</span>
              {pokeTimes !== null && (
                <>
                  <p className="bc-poke">再次提醒 · 第 {pokeTimes} 次</p>
                  <p className="bc-poke-note">管理员再次提醒，这条之前弹过一次，请抽空处理一下。</p>
                </>
              )}
              <h2 className="bc-title">{title}</h2>
              {current.body.trim() && <p className="bc-body">{current.body}</p>}
              {isAppUpdate && (
                <div className="bc-update-version">
                  {current.release_version_name && (
                    <span className="bc-update-name">{current.release_version_name}</span>
                  )}
                  {current.release_version_code !== null && current.release_version_code !== undefined && (
                    <span className="bc-update-build">Build {current.release_version_code}</span>
                  )}
                </div>
              )}
              {isAppUpdate && updateNotes && (
                <div className="bc-update-notes" tabIndex={0}>{updateNotes}</div>
              )}
            </>
          )}

          {answered !== null && (
            <SuccessBlock>{answered}</SuccessBlock>
          )}

          {answered === null && kind === 'vote' && (
            <>
              <div className="bc-vote">
                {options.map(opt => (
                  <button
                    key={opt}
                    type="button"
                    className={selected === opt ? 'bc-vote-opt bc-vote-opt-on' : 'bc-vote-opt'}
                    aria-pressed={selected === opt}
                    onClick={() => setSelected(opt)}
                  >
                    <span className="bc-vote-radio" aria-hidden="true" />
                    <span className="bc-vote-label">{opt}</span>
                    <span className="bc-vote-tick" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12.5l5 5L20 6.5" /></svg>
                    </span>
                  </button>
                ))}
              </div>
              {options.length === 0 && <p className="bc-error">这条投票没有设置选项，请联系管理员。</p>}
            </>
          )}

          {answered === null && kind === 'form' && (
            <textarea
              className="bc-form-input"
              value={formText}
              onChange={e => setFormText(e.target.value)}
              placeholder="在这里填写…"
              maxLength={500}
              rows={3}
            />
          )}

          {answered === null && isLocation && !sharedRegion && (
            <>
              <p className="bc-note">
                有两种获取方式，都只保存镇级地区（设备定位）或城市（网络位置识别），不保存精确位置和街道地址。设备定位会弹出系统授权，会等定位估算误差不超过 1000 米才采用，坐标先粗化到约 1 公里再识别到镇；网络位置识别不用定位授权，按上网地址估算所在城市，误差可能超过 1000 米，识别结果会先给你确认。不同意也不会有任何影响。
              </p>
              {error && <p className="bc-error">{error}</p>}
              <div className="bc-network">
                {networkCandidate ? (
                  <div className="bc-network-candidate">
                    <p>网络位置识别到：<b>{networkCandidate}</b></p>
                    <p className="bc-network-hint">这是按上网地址估算的，可能不准。是你所在的地区吗？</p>
                    <div className="bc-network-actions">
                      <button type="button" className="bc-primary" disabled={busy} onClick={() => void confirmNetwork()}>
                        {busy ? busyLabel || '正在保存…' : '是，确认分享'}
                      </button>
                      <button type="button" className="bc-ghost" disabled={busy} onClick={() => setNetworkCandidate(null)}>
                        不是
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="bc-ghost" disabled={busy} onClick={() => void shareNetwork()}>
                    {busy ? busyLabel || '正在处理…' : '定位用不了？改用网络位置识别'}
                  </button>
                )}
              </div>
              <div className="bc-manual">
                <label htmlFor="bc-manual-input">定位用不了时，也可以自己填写城市 / 地区</label>
                <div className="bc-manual-row">
                  <input
                    id="bc-manual-input"
                    value={manual}
                    onChange={e => setManual(e.target.value)}
                    placeholder="例如：平昌县 · 四川省 · 中国"
                    maxLength={80}
                  />
                  <button
                    type="button"
                    className="bc-ghost"
                    disabled={busy || manual.trim().length < 2}
                    onClick={() => void shareManual()}
                  >
                    保存
                  </button>
                </div>
              </div>
            </>
          )}

          {answered === null && isLocation && sharedRegion && (
            <SuccessBlock>已分享：{sharedRegion}<br />谢谢配合，随时可以在「我的 · 隐私设置」里撤回。</SuccessBlock>
          )}
        </div>

        <div className="bc-foot">
          {answered !== null && (
            <div className="bc-actions">
              <button type="button" className="bc-primary" onClick={close}>完成</button>
            </div>
          )}

          {answered === null && kind === 'popup' && (
            <div className="bc-actions">
              {current.action_url && (
                <button type="button" className="bc-primary" disabled={busy} onClick={() => void openPopupAction()}>
                  {busy ? '正在打开…' : current.action_label.trim() || '查看详情'}
                  {!busy && <span className="bc-btn-chev" aria-hidden="true">›</span>}
                </button>
              )}
              <button type="button" className={current.action_url ? 'bc-ghost' : 'bc-primary'} onClick={() => void confirmPopup()}>
                {current.action_url ? '知道了' : (current.button_label.trim() || '知道了')}
              </button>
            </div>
          )}

          {answered === null && kind === 'vote' && (
            <div className="bc-actions">
              <button type="button" className="bc-primary" disabled={busy || !selected} onClick={() => void submitVote()}>
                {busy ? '提交中…' : '提交投票'}
              </button>
              <button type="button" className="bc-ghost" disabled={busy} onClick={() => void skipCollect()}>
                暂不参与
              </button>
            </div>
          )}

          {answered === null && kind === 'form' && (
            <div className="bc-actions">
              <button type="button" className="bc-primary" disabled={busy || formText.trim().length === 0} onClick={() => void submitForm()}>
                {busy ? '提交中…' : '提交'}
              </button>
              <button type="button" className="bc-ghost" disabled={busy} onClick={() => void skipCollect()}>
                暂不填写
              </button>
            </div>
          )}

          {answered === null && kind === 'signup' && (
            <div className="bc-actions">
              <button type="button" className="bc-primary" disabled={busy} onClick={() => void submitSignup(true)}>
                {busy ? '提交中…' : '报名参加'}
              </button>
              <button type="button" className="bc-ghost" disabled={busy} onClick={() => void submitSignup(false)}>
                不参加
              </button>
            </div>
          )}

          {answered === null && isAppUpdate && (
            <div className="bc-actions">
              <button type="button" className="bc-primary" disabled={busy || !updateUrl} onClick={() => void openAppUpdate()}>
                {busy ? '正在打开…' : (updateUrl ? '下载并更新' : '更新链接暂不可用')}
              </button>
              {!isForcedUpdate && (
                <button type="button" className="bc-ghost" disabled={busy} onClick={() => void dismissAppUpdate()}>
                  稍后
                </button>
              )}
            </div>
          )}

          {answered === null && isLocation && !sharedRegion && (
            <div className="bc-actions">
              <button type="button" className="bc-primary" disabled={busy} onClick={() => void shareDevice()}>
                {busy ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {busyLabel ? <FreeFxLoader variant="pulse" size={14} decorative /> : null}
                    {busyLabel || '正在处理…'}
                  </span>
                ) : '用设备定位分享所在地区'}
              </button>
              <button type="button" className="bc-ghost" disabled={busy} onClick={() => void declineLocation()}>
                暂不分享
              </button>
            </div>
          )}

          {answered === null && isLocation && sharedRegion && (
            <div className="bc-actions">
              <button type="button" className="bc-primary" onClick={close}>完成</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
