import { supabase } from './supabase';
import type { SitePresenceSnapshot } from './sitePresence';

/**
 * 未登录访客的 Presence 通道，与登录用户的 `site-presence` 完全分开。
 *
 * - 主题：`site-presence-guest`（独立主题，登录通道的 RLS 不动）。
 * - 访客侧（`startGuestPresence`）：订阅并上报 `{ online: true }`，仅此而已——
 *   不含账号、昵称、邮箱、设备或任何个人信息；Supabase 按连接生成匿名 key。
 * - 管理侧（`subscribeGuestPresence`）：只订阅、不上报，管理员自身的连接不计入游客数。
 * - 访客侧不需要 Supabase 会话，因此不做 `realtime.setAuth` 的令牌同步；
 *   匿名访问由 `supabase/migrations/*_site_presence_guest.sql` 的
 *   `realtime.messages` 策略放行（anon 仅可 INSERT 本主题的 presence 消息，
 *   管理员仅可 SELECT 本主题做计数）。
 * - 若匿名私有通道在生产被拒（CHANNEL_ERROR），按 2s→30s 退避重试，与登录通道
 *   同款兜底；计数停在 null，后台显示“—”，不伪装成数字。
 */
export const GUEST_PRESENCE_TOPIC = 'site-presence-guest';

type Listener = (snapshot: SitePresenceSnapshot) => void;
type PresenceChannel = ReturnType<typeof supabase.channel>;

type GuestPresenceConnection = {
  start: (listener?: Listener) => () => void;
};

function createGuestPresenceConnection(track: boolean): GuestPresenceConnection {
  let channel: PresenceChannel | null = null;
  let opening = false;
  let references = 0;
  let snapshot: SitePresenceSnapshot = {
    status: 'closed',
    online: null,
    updatedAt: null,
  };
  const listeners = new Set<Listener>();
  let retryTimer: number | null = null;
  let retryDelay = 2000;
  let generation = 0;

  function publish(next: SitePresenceSnapshot) {
    snapshot = next;
    listeners.forEach(listener => listener(next));
  }

  function clearRetry() {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function scheduleRetry() {
    if (retryTimer !== null || references === 0) return;
    const delay = retryDelay;
    retryDelay = Math.min(retryDelay * 2, 30000);
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      if (references === 0 || channel || opening) return;
      publish({ status: 'connecting', online: null, updatedAt: null });
      openChannel();
    }, delay);
  }

  function failChannel(current: PresenceChannel) {
    if (channel !== current) return;
    channel = null;
    generation += 1;
    publish({ ...snapshot, status: 'error' });
    void supabase.removeChannel(current);
    scheduleRetry();
  }

  function openChannel() {
    if (opening) return;
    opening = true;
    const gen = generation;
    void (async () => {
      if (gen !== generation || references === 0 || channel) {
        opening = false;
        return;
      }
      const current = supabase.channel(GUEST_PRESENCE_TOPIC, {
        config: {
          private: true,
          // 与登录通道一致：不设共享 Presence key，Supabase 按连接生成匿名 key。
        },
      });
      channel = current;
      opening = false;

      current.on('presence', { event: 'sync' }, () => {
        if (channel !== current) return;
        const online = Object.values(current.presenceState())
          .reduce((total, metas) => total + metas.length, 0);
        retryDelay = 2000;
        publish({
          status: 'connected',
          online,
          updatedAt: new Date().toISOString(),
        });
      });

      current.subscribe(status => {
        if (channel !== current) return;

        if (status === 'SUBSCRIBED') {
          retryDelay = 2000;
          publish({ ...snapshot, status: 'connected' });
          if (!track) return;
          void (async () => {
            try {
              const result = await current.track({ online: true });
              if (String(result) !== 'ok') failChannel(current);
            } catch {
              failChannel(current);
            }
          })();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          failChannel(current);
        }
      });
    })();
  }

  // 网络恢复或页面回到前台时，若连接已断开就立刻重建，不等退避计时。
  if (typeof window !== 'undefined') {
    const wake = () => {
      if (references === 0 || channel || opening) return;
      if (snapshot.status === 'connected') return;
      clearRetry();
      retryDelay = 2000;
      publish({ status: 'connecting', online: null, updatedAt: null });
      openChannel();
    };
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') wake();
    });
  }

  function start(listener?: Listener): () => void {
    references += 1;
    if (listener) listeners.add(listener);

    if (!channel && !opening) {
      publish({ status: 'connecting', online: null, updatedAt: null });
      openChannel();
    }
    if (listener) listener(snapshot);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (listener) listeners.delete(listener);
      references = Math.max(0, references - 1);

      if (references === 0) {
        clearRetry();
        retryDelay = 2000;
        generation += 1;
        opening = false;
        if (channel) {
          const previous = channel;
          channel = null;
          void supabase.removeChannel(previous);
        }
        publish({ status: 'closed', online: null, updatedAt: null });
      }
    };
  }

  return { start };
}

// 访客侧：订阅 + 上报（每个未登录会话持有一条连接）。
const guestTrackConnection = createGuestPresenceConnection(true);
// 管理侧：只订阅、不上报（管理员自身不计入游客数）。
const guestReadConnection = createGuestPresenceConnection(false);

export function startGuestPresence(listener?: Listener): () => void {
  return guestTrackConnection.start(listener);
}

export function subscribeGuestPresence(listener?: Listener): () => void {
  return guestReadConnection.start(listener);
}
