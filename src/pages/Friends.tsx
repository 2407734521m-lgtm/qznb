import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import { useThumbSignedUrl } from '../lib/media';
import { RowSkeleton, useDelayedLoading } from '../components/fx/Skeleton';
import { AnimatedList, AnimatedListItem } from '../components/fx/AnimatedList';
import { preloadRoute } from '../lib/routePreload';
import { alertDialog, confirmDialog } from '../lib/dialog';
import { isInApp } from '../lib/installedApp';
import DmAppOnlyNotice, { DM_APP_ONLY_MESSAGE } from '../components/DmAppOnlyNotice';
import { showUndoToast } from '../components/SwipeToDelete';
import { deleteConversationForMe } from '../lib/chatDeleteConversation';
import { GlassSwipeListRow } from '../components/glass/GlassSwipeList';
import { getChatBubbleEffect, stripChatBubbleEffect } from '../lib/chatMessageEffect';
import { readCachedUserPreferences } from '../lib/userPreferences';
import { stripRichText } from '../lib/richText';
import { type PublicRoom } from '../lib/groupChat';
import NazmulThemeProvider from '../components/nazmul/NazmulThemeProvider';
import NazmulSidebar from '../components/nazmul/NazmulSidebar';
import NazmulTelegram from '../components/nazmul/NazmulTelegram';
import NazmulMenubar, { type NazmulMenuItem } from '../components/nazmul/NazmulMenubar';
import NazmulChats, { NazmulAvatar, type NazmulChatRow } from '../components/nazmul/NazmulChats';
import '../components/nazmul/nazmul.css';
import { BsBookmark, BsPerson } from 'react-icons/bs';
import { FiSettings } from 'react-icons/fi';
import { MdDoneAll, MdGroupAdd, MdOutlineMarkEmailUnread } from 'react-icons/md';

type Friend = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_path: string | null;
  created_at?: string;
};

type MemberSearchResult = Friend;
type ConversationFilter = 'all' | 'unread' | 'direct' | 'groups';

type InboxNotification = {
  id: number;
  type: string | null;
  title: string | null;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string | null;
};

type ConversationPreview = {
  conversation_id: number;
  conversation_created_at: string;
  other_profile_id: string;
  username: string;
  display_name: string | null;
  avatar_path: string | null;
  last_message_id: number | null;
  last_message_body: string | null;
  last_message_at: string | null;
  last_message_sender_id: string | null;
  last_message_deleted: boolean;
  unread_count: number;
  other_last_read_message_id: number | null;
  pinned_at: string | null;
  muted: boolean;
  is_group?: boolean;
  group_name?: string | null;
  group_avatar_path?: string | null;
  member_count?: number;
};

// 点10：已隐藏会话行（my_hidden_conversations 返回）。
type HiddenConversation = {
  conversation_id: number;
  is_group: boolean;
  title: string | null;
  avatar_path: string | null;
  hidden_at: string;
  last_message_body: string | null;
  last_message_at: string | null;
};

function hiddenPreviewText(item: HiddenConversation): string {
  const storedBody = item.last_message_body ?? '';
  const body = stripChatBubbleEffect(storedBody);
  if (body.startsWith('[[im-image:')) return '发送了一张图片';
  if (body.startsWith('[[im-audio:')) return '发送了一段语音';
  if (body.startsWith('[[im-video:')) return '发送了一段视频';
  if (body.startsWith('[[im-file:')) return '发送了一个文件';
  const plain = stripRichText(body).replace(/\s+/g, ' ').trim();
  if (plain) return plain;
  const hiddenDate = new Date(item.hidden_at);
  return Number.isNaN(hiddenDate.getTime()) ? '已隐藏' : `隐藏于 ${hiddenDate.getMonth() + 1}月${hiddenDate.getDate()}日`;
}

// 点9：置顶优先排序（置顶按 pinned_at 倒序，其余按最后消息时间倒序）。
function sortConversations(items: ConversationPreview[]): ConversationPreview[] {
  const timeOf = (item: ConversationPreview) => new Date(item.last_message_at ?? item.conversation_created_at).getTime() || 0;
  return [...items].sort((a, b) => {
    const aPinned = a.pinned_at ? new Date(a.pinned_at).getTime() || 0 : null;
    const bPinned = b.pinned_at ? new Date(b.pinned_at).getTime() || 0 : null;
    if (aPinned !== null && bPinned === null) return -1;
    if (aPinned === null && bPinned !== null) return 1;
    if (aPinned !== null && bPinned !== null && aPinned !== bPinned) return bPinned - aPinned;
    return timeOf(b) - timeOf(a);
  });
}

// 点9：会话行长按包装（400ms 触发、移动 8px 取消、长按后抑制 click，与左滑隐藏共存）。
function LongPressWrap({ onLongPress, children }: { onLongPress: () => void; children: ReactNode }) {
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const suppressUntilRef = useRef(0);
  const clear = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  return (
    <div
      onPointerDown={event => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        clear();
        startRef.current = { x: event.clientX, y: event.clientY };
        timerRef.current = window.setTimeout(() => {
          suppressUntilRef.current = Date.now() + 600;
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(10);
          onLongPress();
        }, 400);
      }}
      onPointerMove={event => {
        const start = startRef.current;
        if (!start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) clear();
      }}
      onPointerUp={clear}
      onPointerCancel={clear}
      onContextMenu={event => event.preventDefault()}
      onClickCapture={event => {
        if (Date.now() < suppressUntilRef.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {children}
    </div>
  );
}



// 与 nazmul 手机版同一断点（≤768px）：独立页手机上用 NazmulTelegram，桌面用 NazmulSidebar。
function useIsMobileList(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 768px)');
    const onChange = () => setIsMobile(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return isMobile;
}


// 点头像进对方主页（用户定规：私聊里点头像就呈现主页）。
// 用在普通行里是真按钮；嵌在整行按钮（会话行）里时用 asSpan 版，靠 stopPropagation 分流。

function formatInboxTime(value: string | null, fallback: string) {
  if (!value) return new Date(fallback).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

function previewText(item: ConversationPreview, myId: string) {
  if (!item.last_message_id) return '新的对话，发出第一条消息吧';
  if (item.last_message_deleted) return '消息已撤回';
  const storedBody = item.last_message_body ?? '';
  if (getChatBubbleEffect(storedBody) === 'invisible-ink') return '•••';
  const body = stripChatBubbleEffect(storedBody);
  if (body.startsWith('[[im-image:')) return item.last_message_sender_id === myId ? '你发送了一张图片' : '发送了一张图片';
  if (body.startsWith('[[im-audio:')) return item.last_message_sender_id === myId ? '你发送了一段语音' : '发送了一段语音';
  if (body.startsWith('[[im-video:')) return item.last_message_sender_id === myId ? '你发送了一段视频' : '发送了一段视频';
  if (body.startsWith('[[im-file:')) return item.last_message_sender_id === myId ? '你发送了一个文件' : '发送了一个文件';
  // 行内剧透 ||...|| 也要剥掉、只留 •••，不能在列表页泄露原文（回复引用/复制早就在用 stripRichText）。
  return stripRichText(body) || '消息';
}

// 点7：会话列表草稿预览（读 Chat.tsx 保存的 qz-chat-draft-{cid}，有草稿优先于最后一条消息）。
function draftPreview(conversationId: number): string {
  try {
    const raw = localStorage.getItem('qz-chat-draft-' + conversationId) ?? '';
    return stripRichText(raw).replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

function ChatInboxIcon({ name }: { name: string }) {
  const common = {
    viewBox: '0 0 24 24',
    width: 26,
    height: 26,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };
  switch (name) {
    case 'all':
      return <svg {...common}><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 4a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z" /></svg>;
    case 'unread':
      return <svg {...common}><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 4a8.4 8.4 0 0 1 3.8-.9" /><circle cx="19" cy="18.5" r="3.1" fill="currentColor" stroke="none" /></svg>;
    case 'direct':
      return <svg {...common}><circle cx="12" cy="7.2" r="4" /><path d="M4.2 21v-1.8a7.8 7.8 0 0 1 15.6 0V21z" /></svg>;
    case 'groups':
      return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M2.5 20v-1.3a6.5 6.5 0 0 1 11.2-4.4" /><circle cx="18" cy="9" r="2.3" /><path d="M16.2 14.3a5.4 5.4 0 0 1 5.3 5.4V20h-4.2" /></svg>;
    case 'requests':
      return <svg {...common}><path d="M20.5 11.3a8.5 8.5 0 0 1-8.4 8.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 12.5 3" /><path d="M15 14.5h6m-3-3 3 3-3 3" /></svg>;
    case 'settings':
      return <svg {...common}><path d="M12 2.8 14 4l2.4-.2 1 2.2 2 1.2-.3 2.4 1.2 2-1.2 2 .3 2.4-2 1.2-1 2.2L14 19l-2 1.2L10 19l-2.4.2-1-2.2-2-1.2.3-2.4-1.2-2 1.2-2-.3-2.4 2-1.2 1-2.2L10 4z" /><circle cx="12" cy="11.8" r="3" /></svg>;
    case 'read':
      return <svg {...common}><path d="M4 6h8M4 11h5M4 16l3.2 3.2L20 6.5" strokeWidth="2.2" /></svg>;
    case 'notifications':
      return <svg {...common}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></svg>;
    case 'search':
      return <svg {...common}><circle cx="10.8" cy="10.8" r="7.2" strokeWidth="2.2" /><path d="m16.2 16.2 5 5" strokeWidth="2.2" /></svg>;
    default:
      return null;
  }
}

/** 把条目插回原位（撤销 / 隐藏失败时用），下标夹在合法范围内。 */
function insertAt<T>(list: T[], item: T, index: number): T[] {
  const next = [...list];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}

export default function Friends({ embedded = false, activeConversationId = null }: {
  // Telegram 两栏：桌面会话页左侧复用同一份列表，不另起数据。
  // /chat/:cid 上没有 tab 参数，默认就是私信 tab，不用另传。
  embedded?: boolean;
  activeConversationId?: number | null;
} = {}) {
  const nav = useNavigate();
  // 2026-12-26：私信仅 App 提供——网站版不加载私信列表、不建会话、不进聊天页。
  const webDmOff = !isInApp();
  const reduceMotion = useReducedMotion();
  const [searchParams] = useSearchParams();
  const me = useAuth().session!.user.id;
  const [myAvatarPath, setMyAvatarPath] = useState<string | null>(null);
  const [myUsername, setMyUsername] = useState('');
  const { thumbUrl: myAvatarThumbUrl, fullUrl: myAvatarFullUrl } = useThumbSignedUrl('avatars', myAvatarPath, '128');
  const myAvatarUrl = myAvatarThumbUrl ?? myAvatarFullUrl;
  const [conversationFilter, setConversationFilter] = useState<ConversationFilter>('all');
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupSelectedIds, setGroupSelectedIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  // 工单 #55 第 10 批 497：发现公开群（list_public_rooms / join_public_room）。
  const [showPublicRooms, setShowPublicRooms] = useState(false);
  const [publicRooms, setPublicRooms] = useState<PublicRoom[]>([]);
  const [publicRoomsLoading, setPublicRoomsLoading] = useState(false);
  const [publicRoomsError, setPublicRoomsError] = useState('');
  const [joiningRoomId, setJoiningRoomId] = useState<number | null>(null);
  const [section, setSection] = useState<'private' | 'notifications'>(() =>
    searchParams.get('tab') === 'notifications' ? 'notifications' : 'private',
  );
  const [tab, setTab] = useState<'messages' | 'friends' | 'reqs' | 'blocked' | 'discover'>(() => {
    const requestedTab = searchParams.get('tab');
    return requestedTab === 'reqs' || requestedTab === 'discover' || requestedTab === 'blocked' || requestedTab === 'friends' ? requestedTab : 'messages';
  });
  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    if (requestedTab === 'notifications') {
      setSection('notifications');
      return;
    }
    setSection('private');
    if (requestedTab === 'reqs' || requestedTab === 'discover' || requestedTab === 'blocked' || requestedTab === 'friends') setTab(requestedTab);
  }, [searchParams]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [blockedMembers, setBlockedMembers] = useState<Friend[]>([]);
  const [reqs, setReqs] = useState<Friend[]>([]);
  const [conversations, setConversations] = useState<ConversationPreview[]>([]);
  const [msg, setMsg] = useState('');
  const [query, setQuery] = useState('');
  // 点8：切筛选统一清搜索词，避免旧词把新筛选结果过滤成空列表。
  const switchFilter = (filter: ConversationFilter) => {
    setQuery('');
    setConversationFilter(filter);
  };
  // 点9：长按操作菜单目标与置顶/免打扰乐观更新（ref 同步锁防连点，失败字段级回滚）。
  const [actionTarget, setActionTarget] = useState<ConversationPreview | null>(null);
  const pendingPrefRef = useRef<Set<number>>(new Set());
  const [pendingPrefIds, setPendingPrefIds] = useState<Set<number>>(() => new Set());
  const updateConversationPreference = async (conversation: ConversationPreview, field: 'pinned_at' | 'muted', nextValue: boolean) => {
    const id = conversation.conversation_id;
    if (pendingPrefRef.current.has(id)) return;
    pendingPrefRef.current.add(id);
    setPendingPrefIds(new Set(pendingPrefRef.current));
    const previousValue = conversation[field];
    const applyValue = (value: string | boolean | null) => {
      setConversations(prev => sortConversations(prev.map(item => (item.conversation_id === id ? { ...item, [field]: value } : item))));
      setActionTarget(prev => (prev && prev.conversation_id === id ? { ...prev, [field]: value } : prev));
    };
    applyValue(field === 'pinned_at' ? (nextValue ? new Date().toISOString() : null) : nextValue);
    const { error } = field === 'pinned_at'
      ? await supabase.rpc('set_conversation_pin', { p_conversation_id: id, p_pinned: nextValue })
      : await supabase.rpc('set_conversation_mute', { p_conversation_id: id, p_muted: nextValue });
    if (error) {
      applyValue(previousValue);
      setMsg('操作失败，请检查网络后重试。');
      console.error('conversation preference update failed', error);
    }
    pendingPrefRef.current.delete(id);
    setPendingPrefIds(new Set(pendingPrefRef.current));
  };
  // 点10：已隐藏会话管理（点开才查，序号守卫防旧请求覆盖）。
  const [showHiddenConversations, setShowHiddenConversations] = useState(false);
  const [hiddenConversations, setHiddenConversations] = useState<HiddenConversation[]>([]);
  const [hiddenLoading, setHiddenLoading] = useState(false);
  const [hiddenError, setHiddenError] = useState(false);
  const hiddenRequestIdRef = useRef(0);
  const loadHiddenConversations = async () => {
    const requestId = ++hiddenRequestIdRef.current;
    setHiddenLoading(true);
    setHiddenError(false);
    const { data, error } = await supabase.rpc('my_hidden_conversations');
    if (requestId !== hiddenRequestIdRef.current) return;
    if (error) {
      console.error('load hidden conversations failed', error);
      setHiddenError(true);
      setHiddenLoading(false);
      return;
    }
    setHiddenConversations((data ?? []) as HiddenConversation[]);
    setHiddenLoading(false);
  };
  const openHiddenConversations = () => {
    // 2026-12-26：私信仅 App 提供——网站版不打开已隐藏会话，也不拉取。
    if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    setShowHiddenConversations(true);
    void loadHiddenConversations();
  };
  const closeHiddenConversations = () => {
    hiddenRequestIdRef.current += 1;
    setShowHiddenConversations(false);
  };
  const restoreHiddenConversation = async (item: HiddenConversation): Promise<boolean> => {
    const { error } = await supabase.rpc('unhide_conversation', { p_conversation_id: item.conversation_id });
    if (error) {
      console.error('restore hidden conversation failed', error);
      setMsg('恢复失败，请检查网络后重试。');
      return false;
    }
    setHiddenConversations(prev => prev.filter(row => row.conversation_id !== item.conversation_id));
    try {
      await load();
      setMsg('会话已恢复。');
    } catch (loadError) {
      console.error('reload after restore failed', loadError);
      setMsg('会话已恢复，但列表刷新失败，请重新进入列表。');
    }
    return true;
  };
  const restoreAndOpenConversation = async (item: HiddenConversation) => {
    // 2026-12-26：私信仅 App 提供——网站版不恢复、不进会话。
    if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    const success = await restoreHiddenConversation(item);
    if (!success) return;
    closeHiddenConversations();
    nav('/chat/' + item.conversation_id, {
      state: { name: item.title ?? (item.is_group ? '群聊' : '同学'), isGroup: item.is_group },
    });
  };
  const [loading, setLoading] = useState(true);
  const showInboxSkeleton = useDelayedLoading(loading);
  // 进消息中心后空闲时预热聊天页分块：在列表里挑会话、点进去是下一步最可能的动作，
  // 提前取回来，点会话时不用等分块。网站版私信仅 App 提供，不预热。
  useEffect(() => {
    if (webDmOff) return;
    const timer = window.setTimeout(() => { preloadRoute('/chat'); }, 1200);
    return () => window.clearTimeout(timer);
  }, [webDmOff]);
  const [searchResults, setSearchResults] = useState<MemberSearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [sentRequestIds, setSentRequestIds] = useState<string[]>([]);
  const [sendRequestEmailReminder, setSendRequestEmailReminder] = useState(false);
  const [friendActionId, setFriendActionId] = useState<string | null>(null);
  const loadSequenceRef = useRef(0);
  const notificationsLoadSequenceRef = useRef(0);
  // 左滑隐藏 / 删除进行中（已从界面拿掉、5 秒撤销窗口内、还没真正提交）的会话 id：
  // 15 秒兜底刷新 / realtime 重拉会把还没提交的会话带回来，渲染时先过滤掉，别让它在撤销窗口里闪回来。
  const [pendingHiddenIds, setPendingHiddenIds] = useState<ReadonlySet<number>>(new Set());
  const [notifications, setNotifications] = useState<InboxNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(true);
  const showNotifSkeleton = useDelayedLoading(notificationsLoading);
  const [notificationsError, setNotificationsError] = useState('');
  const [notificationActionError, setNotificationActionError] = useState('');
  const [notificationActionBusy, setNotificationActionBusy] = useState(false);
  const [notificationFilter, setNotificationFilter] = useState<'all' | 'unread'>('all');
  const [notificationPrefs, setNotificationPrefs] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error } = await supabase.from('profiles')
        .select('avatar_path, username')
        .eq('id', me)
        .maybeSingle();
      if (active && !error) {
        setMyAvatarPath(data?.avatar_path ?? null);
        setMyUsername(data?.username ?? '');
      }
    })();
    return () => { active = false; };
  }, [me]);



  async function load() {
    const requestId = ++loadSequenceRef.current;
    // 2026-12-26：私信仅 App 提供——网站版跳过 my_conversations /
    // my_group_conversations，不拉私信列表；好友、请求、黑名单照常拉取。
    const [friendResult, requestResult, conversationResult, groupResult, sentRequestResult, blockedResult] = await Promise.all([
      supabase.rpc('my_friends'),
      supabase.rpc('friend_requests'),
      webDmOff
        ? Promise.resolve({ data: [] as ConversationPreview[], error: null })
        : supabase.rpc('my_conversations'),
      webDmOff
        ? Promise.resolve({ data: [] as never[], error: null })
        : supabase.rpc('my_group_conversations'),
      supabase.from('friendships').select('addressee').eq('requester', me).eq('status', 'pending'),
      supabase.rpc('my_blocked_members'),
    ]);
    // Realtime 与 15 秒兜底刷新可能重叠，只允许最后一次请求更新列表。
    if (requestId !== loadSequenceRef.current) return;
    if (friendResult.error || requestResult.error || conversationResult.error || groupResult.error) {
      console.error('inbox load failed', friendResult.error, requestResult.error, conversationResult.error, groupResult.error);
      setMsg('部分消息列表暂时无法加载，请稍后刷新。');
    } else {
      setFriends((friendResult.data ?? []) as Friend[]);
      setReqs((requestResult.data ?? []) as Friend[]);
      const directConversations = (conversationResult.data ?? []) as ConversationPreview[];
      const groupConversations = ((groupResult.data ?? []) as Array<{ conversation_id: number; conversation_created_at: string; group_name: string | null; group_avatar_path: string | null; member_count: number; last_message_id: number | null; last_message_body: string | null; last_message_at: string | null; last_message_sender_id: string | null; last_message_deleted: boolean; unread_count: number; pinned_at: string | null; muted: boolean }>).map(group => ({
        conversation_id: group.conversation_id, conversation_created_at: group.conversation_created_at,
        other_profile_id: '', username: group.group_name ?? '群聊', display_name: group.group_name ?? '群聊', avatar_path: null,
        last_message_id: group.last_message_id, last_message_body: group.last_message_body, last_message_at: group.last_message_at,
        last_message_sender_id: group.last_message_sender_id, last_message_deleted: group.last_message_deleted,
        unread_count: Number(group.unread_count) || 0, other_last_read_message_id: null,
        pinned_at: group.pinned_at ?? null, muted: group.muted ?? false,
        is_group: true, group_name: group.group_name, group_avatar_path: group.group_avatar_path, member_count: Number(group.member_count) || 0,
      }));
      // 群聊结果优先：direct 列表中与群聊 conversation_id 相同的记录丢弃，避免重复 key。
      const groupConversationIds = new Set(groupConversations.map(item => item.conversation_id));
      const uniqueConversations = [
        ...groupConversations,
        ...directConversations.filter(item => !groupConversationIds.has(item.conversation_id)),
      ];
      setConversations(sortConversations(uniqueConversations));
      setBlockedMembers((blockedResult.data ?? []) as Friend[]);
      setSentRequestIds((sentRequestResult.data ?? []).map(row => row.addressee as string));
      if (sentRequestResult.error) {
        console.warn('outgoing friend requests unavailable', sentRequestResult.error);
        setMsg('好友与消息已加载，但待发出的好友申请状态暂时无法读取。');
      } else if (blockedResult.error) {
        console.warn('blocked member list unavailable', blockedResult.error);
        setMsg('好友与消息已加载，但黑名单暂时无法读取。');
      } else {
        setMsg('');
      }
    }
    setLoading(false);
  }

  async function loadNotifications() {
    const requestId = ++notificationsLoadSequenceRef.current;
    setNotificationsError('');
    if (notifications.length === 0) setNotificationsLoading(true);
    try {
      const { data, error } = await supabase.from('notifications')
        .select('id, type, title, body, link, is_read, created_at')
        .eq('profile_id', me)
        .order('created_at', { ascending: false })
        .limit(50);
      if (requestId !== notificationsLoadSequenceRef.current) return;
      if (error) {
        setNotificationsError(error.code === '42501' || error.code === 'PGRST301'
          ? '当前账号没有读取消息的权限。'
          : '消息暂时加载失败，请稍后重试。');
      } else {
        setNotifications(data ?? []);
      }
    } catch {
      if (requestId === notificationsLoadSequenceRef.current) {
        setNotificationsError('网络暂时不可用，请检查连接后重试。');
      }
    } finally {
      if (requestId === notificationsLoadSequenceRef.current) setNotificationsLoading(false);
    }
  }

  async function markNotificationRead(id: number) {
    const item = notifications.find(entry => entry.id === id);
    if (!item || item.is_read) return true;
    const { error } = await supabase.from('notifications')
      .update({ is_read: true })
      .eq('id', id)
      .eq('profile_id', me);
    if (error) {
      setNotificationActionError('标记已读失败，请稍后重试。');
      return false;
    }
    setNotifications(current => current.map(entry => entry.id === id ? { ...entry, is_read: true } : entry));
    window.dispatchEvent(new Event('notif-read'));
    return true;
  }

  async function openSystemMessage(item: InboxNotification) {
    setNotificationActionError('');
    if (!(await markNotificationRead(item.id))) return;
    const target = typeof item.link === 'string' ? item.link.trim() : '';
    // 2026-12-26：私信仅 App 提供——通知 link 指向 /chat/（如群 @ 提醒）时，
    // 网站版不跳转，弹 App-only 提示；其他站内 link 照常跳转。
    if (webDmOff && (target === '/chat' || target.startsWith('/chat/'))) {
      await alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' });
      return;
    }
    if (target.startsWith('/') && !target.startsWith('//')) nav(target);
  }

  async function markAllNotificationsRead() {
    if (notificationActionBusy || unreadNotificationCount === 0) return;
    setNotificationActionBusy(true);
    setNotificationActionError('');
    const { error } = await supabase.from('notifications')
      .update({ is_read: true })
      .eq('profile_id', me)
      .eq('is_read', false);
    if (error) {
      setNotificationActionError('批量标记失败，请稍后重试。');
    } else {
      setNotifications(current => current.map(item => ({ ...item, is_read: true })));
      window.dispatchEvent(new Event('notif-read'));
    }
    setNotificationActionBusy(false);
  }

  useEffect(() => {
    let active = true;
    const syncLocal = () => {
      try {
        const raw = JSON.parse(localStorage.getItem('qznb_user_preferences_v1:' + me) || 'null');
        setNotificationPrefs(raw?.notifications && typeof raw.notifications === 'object' ? raw.notifications : {});
      } catch { setNotificationPrefs({}); }
    };
    const syncCloud = async () => {
      const { data, error } = await (supabase as any)
        .from('profile_notification_preferences')
        .select('preferences')
        .eq('profile_id', me)
        .maybeSingle();
      if (!active || error || !data?.preferences?.notifications) return;
      setNotificationPrefs(data.preferences.notifications);
      try {
        const raw = JSON.parse(localStorage.getItem('qznb_user_preferences_v1:' + me) || 'null');
        localStorage.setItem('qznb_user_preferences_v1:' + me, JSON.stringify({
          ...(raw && typeof raw === 'object' ? raw : {}),
          notifications: data.preferences.notifications,
        }));
      } catch { /* 云端偏好仍可用；本地缓存失败不影响消息显示 */ }
    };
    syncLocal();
    void syncCloud();
    window.addEventListener('qznb-settings-changed', syncLocal);
    window.addEventListener('focus', syncCloud);
    return () => {
      active = false;
      window.removeEventListener('qznb-settings-changed', syncLocal);
      window.removeEventListener('focus', syncCloud);
    };
  }, [me]);

  useEffect(() => {
    void load();
    void loadNotifications();
    let realtimeTimer: number | undefined;
    let notificationRealtimeTimer: number | undefined;
    const scheduleNotificationLoad = () => {
      window.clearTimeout(notificationRealtimeTimer);
      notificationRealtimeTimer = window.setTimeout(() => { void loadNotifications(); }, 180);
    };
    const scheduleLoad = () => {
      // 合并短时间内连续到达的多条消息事件，避免重复查询四组列表。
      window.clearTimeout(realtimeTimer);
      realtimeTimer = window.setTimeout(() => { void load(); }, 180);
    };
    const channelBase = supabase.channel('inbox-' + me);
    // 2026-12-26：私信仅 App 提供——网站版不订阅 messages /
    // conversation_members；好友与通知订阅保留。
    const channel = (webDmOff ? channelBase : channelBase
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, scheduleLoad)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversation_members', filter: 'profile_id=eq.' + me }, scheduleLoad))
      // friendships 的 RLS 只允许当前用户读取自己参与的关系，因此无需重复建立两条过滤订阅。
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, scheduleLoad)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: 'profile_id=eq.' + me }, scheduleNotificationLoad)
      .subscribe();
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') {
        void load();
        void loadNotifications();
      }
    };
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    // 审计第 2 批：15 秒 → 60 秒，且只在页面可见时跑。Realtime 订阅（messages /
    // conversation_members / friendships / notifications）+ focus/visibilitychange
    // 已覆盖正常同步，这支轮询只是断线兜底；60 秒仍能兜住漏掉的事件。
    const fallback = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void load(); void loadNotifications();
    }, 60000);
    return () => {
      window.clearInterval(fallback);
      window.clearTimeout(realtimeTimer);
      window.clearTimeout(notificationRealtimeTimer);
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      loadSequenceRef.current += 1;
      notificationsLoadSequenceRef.current += 1;
      void supabase.removeChannel(channel);
    };
    // The authenticated user is stable for this mounted page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const searchTerm = query.trim();
  // The result rows display usernames as @handle, so accept that same format when searching.
  const directoryQuery = searchTerm.replace(/^@+/, '').trim();
  const filteredFriends = useMemo(
    () => friends.filter(f => ((f.display_name ?? f.username ?? '').toLocaleLowerCase()).includes(normalizedQuery)
      || (f.username ?? '').toLocaleLowerCase().includes(normalizedQuery)),
    [friends, normalizedQuery],
  );
  const unhiddenConversations = useMemo(
    () => conversations.filter(c => !pendingHiddenIds.has(c.conversation_id)),
    [conversations, pendingHiddenIds],
  );
  const filteredConversations = useMemo(
    () => unhiddenConversations.filter(c => ((c.display_name ?? c.username ?? '').toLocaleLowerCase()).includes(normalizedQuery)
      || (c.username ?? '').toLocaleLowerCase().includes(normalizedQuery)
      || previewText(c, me).toLocaleLowerCase().includes(normalizedQuery)),
    [unhiddenConversations, normalizedQuery, me],
  );
  // my_conversations() exposes one other_profile_id per result, so current records are direct chats.
  // Keep the group filter visible, but do not misrepresent direct conversations as groups.
  const visibleConversations = useMemo(() => {
    if (conversationFilter === 'unread') return filteredConversations.filter(c => Number(c.unread_count) > 0);
    if (conversationFilter === 'groups') return filteredConversations.filter(c => c.is_group);
    if (conversationFilter === 'direct') return filteredConversations.filter(c => !c.is_group);
    return filteredConversations;
  }, [filteredConversations, conversationFilter]);
  // 点7：进列表页时读一次各会话草稿（草稿在聊天页增删，回到列表时重算即可，不实时同步）。
  const draftPreviewMap = useMemo(() => {
    const result = new Map<number, string>();
    for (const item of conversations) {
      const draft = draftPreview(item.conversation_id);
      if (draft) result.set(item.conversation_id, draft);
    }
    return result;
  }, [conversations]);
  const filteredRequests = useMemo(
    () => reqs.filter(f => ((f.display_name ?? f.username ?? '').toLocaleLowerCase()).includes(normalizedQuery)
      || (f.username ?? '').toLocaleLowerCase().includes(normalizedQuery)),
    [reqs, normalizedQuery],
  );
  const filteredBlocked = useMemo(
    () => blockedMembers.filter(f => ((f.display_name ?? f.username ?? '').toLocaleLowerCase()).includes(normalizedQuery)
      || (f.username ?? '').toLocaleLowerCase().includes(normalizedQuery)),
    [blockedMembers, normalizedQuery],
  );

  useEffect(() => {
    if (section !== 'private' || tab !== 'discover') {
      setSearchResults([]);
      setSearchError('');
      setSearchLoading(false);
      return;
    }
    let active = true;
    setSearchLoading(true);
    setSearchError('');
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { data, error } = await supabase.rpc('member_directory', {
            q: directoryQuery,
            lim: 20,
            skip: 0,
          });
          if (!active) return;
          if (error) {
            setSearchResults([]);
            setSearchError('成员搜索暂时不可用，请稍后重试。');
            console.error('member directory search failed', error);
          } else {
            setSearchResults(((data ?? []) as MemberSearchResult[]).filter(person => person.id !== me));
          }
        } catch (error) {
          if (active) {
            setSearchResults([]);
            setSearchError('成员搜索暂时不可用，请检查网络后重试。');
          }
          console.error('member directory search failed', error);
        } finally {
          if (active) setSearchLoading(false);
        }
      })();
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchTerm, directoryQuery, me, tab, section]);

  async function openChat(friend: Friend) {
    // 2026-12-26：私信仅 App 提供——网站版不建会话、不跳聊天页。
    if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    setMsg('');
    const { data, error } = await supabase.rpc('get_or_create_conversation', { other: friend.id });
    const conversationId = Number(data);
    if (error || !Number.isSafeInteger(conversationId) || conversationId < 1) {
      setMsg('打开聊天失败：' + (error?.message ?? '暂时无法创建对话'));
      return;
    }
    nav('/chat/' + conversationId, { state: { name: friend.display_name ?? friend.username } });
  }

  async function openConversation(conversation: ConversationPreview) {
    // 2026-12-26：私信仅 App 提供——网站版不进聊天页。
    if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    nav('/chat/' + conversation.conversation_id, {
      state: { name: conversation.group_name ?? conversation.display_name ?? conversation.username, isGroup: Boolean(conversation.is_group) },
    });
  }

  async function createGroupConversation() {
    // 2026-12-26：私信仅 App 提供——网站版不建群聊。
    if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    const cleanName = groupName.trim();
    if (!cleanName || groupSelectedIds.length < 1 || creatingGroup) return;
    setCreatingGroup(true);
    setMsg('');
    const { data, error } = await supabase.rpc('create_group_conversation', { p_group_name: cleanName, p_member_ids: groupSelectedIds });
    const conversationId = Number(data);
    if (error || !Number.isSafeInteger(conversationId) || conversationId < 1) {
      setMsg('创建群聊失败：' + (error?.message ?? '暂时无法创建群聊'));
      setCreatingGroup(false);
      return;
    }
    setShowCreateGroup(false); setGroupName(''); setGroupSelectedIds([]); setCreatingGroup(false);
    await load();
    nav('/chat/' + conversationId, { state: { name: cleanName, isGroup: true } });
  }

  // 工单 #55 第 10 批 497：发现公开群。list_public_rooms 只列未解散的
  // 公开群；加入走 join_public_room（已是成员报 22023，直接进群）。
  async function openPublicRooms() {
    // 2026-12-26：私信仅 App 提供——网站版不列公开群（加入后即进群聊）。
    if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    setShowPublicRooms(true);
    setPublicRoomsLoading(true);
    setPublicRoomsError('');
    const { data, error } = await supabase.rpc('list_public_rooms');
    if (error) {
      setPublicRoomsError('公开群列表暂时无法加载，请稍后重试。');
      setPublicRooms([]);
    } else {
      setPublicRooms((data ?? []) as PublicRoom[]);
    }
    setPublicRoomsLoading(false);
  }

  async function joinPublicRoom(room: PublicRoom) {
    // 2026-12-26：私信仅 App 提供——网站版不加入公开群。
    if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
    if (joiningRoomId !== null) return;
    setJoiningRoomId(room.room_id);
    setMsg('');
    const { error } = await supabase.rpc('join_public_room', { p_room_id: room.room_id });
    if (error && !(error.code === '22023' && /already a member/i.test(error.message ?? ''))) {
      setMsg('加入群聊失败：' + (error.message ?? '暂时无法加入'));
      setJoiningRoomId(null);
      return;
    }
    setShowPublicRooms(false);
    setJoiningRoomId(null);
    await load();
    nav('/chat/' + room.room_id, { state: { name: room.group_name, isGroup: true } });
  }

  async function markAllConversationsRead() {
    if (markingAllRead) return;
    const unread = conversations.filter(conversation => Number(conversation.unread_count) > 0);
    if (unread.length === 0) return;
    setMarkingAllRead(true);
    setMsg('');
    try {
      // 显式“全部已读”也走同一 RPC：关开关时仍调（清未读），只不发回执。
      // p_send_receipt 用本地最新偏好，与服务端库里存的开关做 AND。
      const results = await Promise.all(unread.map(conversation =>
        supabase.rpc('mark_conversation_read', {
          p_conversation_id: conversation.conversation_id,
          p_send_receipt: readCachedUserPreferences(me).chat.sendReadReceipts,
        }),
      ));
      const failed = results.filter(result => result.error);
      if (failed.length > 0) {
        setMsg(failed.length + ' 个会话标记已读失败，请检查网络后重试。');
      } else {
        await load();
        setMsg('所有私信已标记为已读。');
        window.dispatchEvent(new Event('notif-read'));
      }
    } catch (error) {
      console.error('mark all conversations read failed', error);
      setMsg('标记已读失败，请稍后重试。');
    } finally {
      setMarkingAllRead(false);
    }
  }

  /** 左滑隐藏的真正提交：只在 5 秒撤销窗口过去后调 hide_conversation。 */
  async function commitHideConversation(conversation: ConversationPreview, index: number) {
    const { error } = await supabase.rpc('hide_conversation', { p_conversation_id: conversation.conversation_id });
    setPendingHiddenIds(prev => {
      const next = new Set(prev);
      next.delete(conversation.conversation_id);
      return next;
    });
    if (error) {
      // 隐藏接口还没上生产库时也会走到这里：把行放回原位并报错，不要静默丢会话。
      setConversations(prev => insertAt(prev, conversation, index));
      setMsg('隐藏失败：' + error.message);
      return;
    }
    setMsg('已隐藏该会话。');
  }

  /**
   * 左滑隐藏（延迟提交，照我的发布同一模式）：先只在界面上拿掉；
   * 5 秒内点 toast 上的“撤销”就放回原位，不点才真正调 hide_conversation。
   * 隐藏只影响当前用户，对方不受影响；新消息进来数据库触发器会自动取消隐藏。
   */
  function swipeHideConversation(conversation: ConversationPreview, index: number) {
    setPendingHiddenIds(prev => new Set(prev).add(conversation.conversation_id));
    setConversations(prev => prev.filter(item => item.conversation_id !== conversation.conversation_id));
    showUndoToast({
      message: '已隐藏该会话',
      onUndo: () => {
        setPendingHiddenIds(prev => {
          const next = new Set(prev);
          next.delete(conversation.conversation_id);
          return next;
        });
        setConversations(prev => insertAt(prev, conversation, index));
      },
      onCommit: () => {
        void commitHideConversation(conversation, index);
      },
    });
  }

  /** 左滑删除的真正提交：只在 5 秒撤销窗口过去后调 deleteConversationForMe（先逐条仅自己删除，再 hide_conversation；只用已有 RPC，不新增接口）。 */
  async function commitDeleteConversation(conversation: ConversationPreview, index: number) {
    const kindLabel = conversation.is_group ? '群聊' : '会话';
    try {
      await deleteConversationForMe(conversation.conversation_id, {
        listMessageIds: async (conversationId, from, pageSize) => {
          const { data, error } = await supabase.from('messages').select('id')
            .eq('conversation_id', conversationId)
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
          if (error) throw new Error(error.message);
          return (data ?? []).map(row => row.id);
        },
        deleteMessageForMe: async (messageId) => {
          const { error } = await supabase.rpc('delete_chat_message_for_me', { p_message_id: messageId });
          if (error) throw new Error(error.message);
        },
        hideConversation: async (conversationId) => {
          const { error } = await supabase.rpc('hide_conversation', { p_conversation_id: conversationId });
          if (error) throw new Error(error.message);
        },
      });
      setPendingHiddenIds(prev => {
        const next = new Set(prev);
        next.delete(conversation.conversation_id);
        return next;
      });
      setMsg(`已删除该${kindLabel}。`);
    } catch (error) {
      // 提交失败：把行放回原位并报错，不要静默丢会话（已删的消息是幂等的，用户可再点一次删除重试）。
      setPendingHiddenIds(prev => {
        const next = new Set(prev);
        next.delete(conversation.conversation_id);
        return next;
      });
      setConversations(prev => insertAt(prev, conversation, index));
      setMsg('删除失败：' + (error instanceof Error ? error.message : '请稍后重试。'));
    }
  }

  /**
   * 左滑删除（与隐藏同一模式，先确认、再延迟提交）：站内确认框先问一次，
   * 点确认才从界面上拿掉；5 秒内点 toast 上的“撤销”就放回原位，不点才真正提交。
   * 删除只影响当前用户：该会话的消息记录从自己这边清除，对方 / 其他成员不受影响；
   * 新消息进来数据库触发器会取消隐藏，会话带新消息回来（旧消息仍是已删状态）。
   */
  async function swipeDeleteConversation(conversation: ConversationPreview, index: number) {
    const isGroup = conversation.is_group === true;
    const name = isGroup
      ? (conversation.group_name ?? '该群聊')
      : (conversation.display_name ?? conversation.username ?? '该会话');
    const kindLabel = isGroup ? '群聊' : '会话';
    const peerNote = isGroup ? '其他成员不受影响。' : '对方不受影响。';
    const ok = await confirmDialog(
      `删除${isGroup ? '「' + name + '」群聊' : '与「' + name + '」的会话'}？该${kindLabel}的消息记录将从你的这边清除，${peerNote}`,
      { danger: true, confirmText: '删除' + kindLabel },
    );
    if (!ok) return;
    setPendingHiddenIds(prev => new Set(prev).add(conversation.conversation_id));
    setConversations(prev => prev.filter(item => item.conversation_id !== conversation.conversation_id));
    showUndoToast({
      message: `已删除该${kindLabel}`,
      onUndo: () => {
        setPendingHiddenIds(prev => {
          const next = new Set(prev);
          next.delete(conversation.conversation_id);
          return next;
        });
        setConversations(prev => insertAt(prev, conversation, index));
      },
      onCommit: () => {
        void commitDeleteConversation(conversation, index);
      },
    });
  }

  async function withdrawRequest(person: MemberSearchResult) {
    if (friendActionId) return;
    if (!(await confirmDialog(`撤回给「${person.display_name ?? person.username}」的好友申请？`, { confirmText: '撤回申请' }))) return;
    setFriendActionId(person.id);
    setMsg('');
    try {
      const { error } = await supabase.rpc('withdraw_friend_request', { target: person.id });
      if (error) { setMsg('撤回失败：' + error.message); return; }
      setMsg('已撤回好友申请。');
      await load();
    } finally {
      setFriendActionId(null);
    }
  }

  async function respond(id: string, accept: boolean) {
    if (friendActionId) return;
    setFriendActionId(id);
    setMsg('');
    try {
      const { error } = await supabase.rpc('respond_friend_request', { req: id, accept });
      if (error) {
        setMsg('操作失败：' + error.message);
        return;
      }
      await load();
      setMsg(accept ? '已成为好友。可以开始聊天了。' : '已拒绝好友申请。');
    } catch (error) {
      console.error('respond friend request failed', error);
      setMsg('操作失败，请检查网络后重试。');
    } finally {
      setFriendActionId(null);
    }
  }

  async function addFriend(person: MemberSearchResult) {
    if (friendActionId) return;
    setFriendActionId(person.id);
    setMsg('');
    const reminderRequested = sendRequestEmailReminder;
    try {
      const { data, error } = await supabase.rpc('send_friend_request', { target: person.id });
      if (error) {
        setMsg('好友申请发送失败：' + error.message);
        return;
      }
      const outcome = String(data ?? '');
      let reminderMessage = '';
      if (outcome === 'sent' && reminderRequested) {
        // 邮件提醒仅作为额外步骤；邮件失败不能回滚已经成功创建的好友申请。
        setSendRequestEmailReminder(false);
        try {
          const { data: emailResult, error: emailError } = await supabase.functions.invoke('friend-request-email', {
            body: { target: person.id },
          });
          if (emailError) {
            console.warn('friend request email reminder failed', emailError);
            reminderMessage = '但邮件提醒暂时发送失败。';
          } else if (emailResult?.sent === true) {
            reminderMessage = '邮件提醒已提交。';
          } else if (emailResult?.reason === 'recipient_email_unavailable') {
            reminderMessage = '对方没有可用的已验证邮箱，未发送邮件。';
          } else if (emailResult?.reason === 'rate_limited') {
            reminderMessage = '邮件提醒已达到发送频率限制，未发送邮件。';
          } else {
            reminderMessage = '邮件提醒暂未发送。';
          }
        } catch (emailError) {
          console.warn('friend request email reminder failed', emailError);
          reminderMessage = '但邮件提醒暂时发送失败。';
        }
      }
      await load();
      if (outcome === 'sent') setMsg('好友申请已发送，等待对方同意。' + (reminderMessage ? ' ' + reminderMessage : ''));
      else if (outcome === 'accepted') setMsg('对方之前已向你发送申请，现在你们已成为好友。');
      else if (outcome === 'already_friends') setMsg('你们已经是好友，可以直接开始聊天。');
      else if (outcome === 'already_pending') setMsg('好友申请已经发送，请等待对方同意。');
      else setMsg('好友申请状态已更新。');
    } catch (error) {
      console.error('send friend request failed', error);
      setMsg('好友申请发送失败，请检查网络后重试。');
    } finally {
      // “仅本次申请”的选择无论成功、失败或网络异常，都不沿用到下一位成员。
      setSendRequestEmailReminder(false);
      setFriendActionId(null);
    }
  }

  async function changeRelationship(
    person: Friend,
    action: 'remove_friend' | 'block_member' | 'unblock_member',
    confirmation: string,
    successMessage: string,
  ) {
    if (friendActionId) return;
    if (!(await confirmDialog(confirmation, { danger: true, confirmText: action === 'remove_friend' ? '确认解除好友' : action === 'block_member' ? '确认拉黑' : '确认解除拉黑' }))) return;
    setFriendActionId(person.id);
    setMsg('');
    try {
      let error: { message: string } | null = null;
      if (action === 'remove_friend') {
        const result = await supabase.rpc('remove_friend', { target: person.id });
        error = result.error;
      } else if (action === 'block_member') {
        const result = await supabase.rpc('block_member', { target: person.id });
        error = result.error;
      } else {
        const result = await supabase.rpc('unblock_member', { target: person.id });
        error = result.error;
      }
      if (error) {
        setMsg('操作失败：' + error.message);
        return;
      }
      await load();
      setMsg(successMessage);
    } catch (error) {
      console.error('friend relationship action failed', error);
      setMsg('操作失败，请检查网络后重试。');
    } finally {
      setFriendActionId(null);
    }
  }

  async function removeFriend(person: Friend) {
    await changeRelationship(
      person, 'remove_friend',
      `确定解除与「${person.display_name ?? person.username}」的好友关系吗？历史消息不会删除，但双方将暂时无法继续进入这段私聊；重新成为好友后可恢复访问。`,
      '已解除好友关系。',
    );
  }

  async function blockMember(person: Friend) {
    await changeRelationship(
      person, 'block_member',
      `确定拉黑「${person.display_name ?? person.username}」吗？双方将无法互相申请好友，也无法查看或发送彼此的私聊。取消拉黑不会自动恢复好友关系。`,
      '已拉黑该成员，双方好友关系和私聊访问已停止。',
    );
  }

  async function unblockMember(person: Friend) {
    await changeRelationship(
      person, 'unblock_member',
      `确定解除对「${person.display_name ?? person.username}」的拉黑吗？解除后不会自动恢复好友关系。`,
      '已解除拉黑。需要重新发送好友申请才能恢复好友关系。',
    );
  }

  const unreadNotificationCount = notifications.filter(item =>
    !item.is_read && (item.type ? notificationPrefs[item.type] : true) !== false,
  ).length;
  const notificationTypeLabel: Record<string, string> = {
    comment: '评论提醒',
    like: '点赞提醒',
    greeting: '留言提醒',
    notice: '公告',
    love_wall: '互动提醒',
    feedback: '反馈进度',
    admin_message: '管理员消息',
    moderation: '账号警告',
    friend_request: '好友申请',
    anonymous_question: '匿名提问',
    anonymous_answer: '匿名回答',
  };
  const visibleNotifications = notifications
    .filter(item => (item.type ? notificationPrefs[item.type] : true) !== false)
    .filter(item => notificationFilter === 'unread' ? !item.is_read : true)
    .filter(item => {
      if (!normalizedQuery) return true;
      return [item.title, item.body, notificationTypeLabel[item.type ?? '']]
        .some(value => (value ?? '').toLocaleLowerCase().includes(normalizedQuery));
    });

  // nazmul 私信列表（2026-12-19，用户定原样搬 nazmul-nhb/telegram-ui-ux-nazmul）：
  // 只在私信 tab 用 nazmul 的 Menubar + Chats；桌面两栏嵌入（Chat.tsx 左侧）
  // 与独立页共用同一份列表，不另起数据。浅色默认（nazmul 自带主题，light
  // 时侧栏底 #fff、Telegram 蓝 #3390ec），深色是上游菜单里的“深色模式”开关，
  // 不再是 Roshan 的 #333 整页深色。
  const isMobileList = useIsMobileList();
  const nazmulRows: NazmulChatRow[] = useMemo(() => visibleConversations.map(conversation => {
    const draft = draftPreviewMap.get(conversation.conversation_id);
    const preview = draft ?? (conversation.last_message_sender_id === me && conversation.last_message_id ? '我：' : '') + (conversation.is_group && conversation.last_message_sender_id !== me ? '成员：' : '') + previewText(conversation, me);
    return {
      key: conversation.conversation_id,
      avatarPath: conversation.is_group ? (conversation.group_avatar_path ?? null) : conversation.avatar_path,
      avatarFallback: (conversation.group_name ?? conversation.display_name ?? conversation.username ?? '同').trim().charAt(0) || '同',
      avatarColorKey: conversation.is_group ? 'group-' + conversation.conversation_id : conversation.other_profile_id,
      isGroup: Boolean(conversation.is_group),
      name: conversation.group_name ?? conversation.display_name ?? conversation.username,
      // 草稿红色“草稿”前缀（nazmul 没有草稿，用它的行样式承载本站功能）。
      preview: draft ? (<><span style={{ color: '#e5484d' }}>草稿 </span>{draft}</>) : preview,
      time: formatInboxTime(conversation.last_message_at, conversation.conversation_created_at),
      unreadCount: Number(conversation.unread_count) || 0,
      pinned: Boolean(conversation.pinned_at),
      muted: conversation.muted,
      active: embedded && activeConversationId === conversation.conversation_id,
      onOpen: () => openConversation(conversation),
      onAvatarClick: conversation.is_group ? undefined : () => nav('/members/' + conversation.other_profile_id),
    };
  }), [visibleConversations, draftPreviewMap, me, embedded, activeConversationId, nav]);
  // 汉堡菜单只放本站真功能（nazmul 原菜单的 Saved Messages / My Stories /
  // Contacts / Settings / Animations / Telegram Features / Report Bug /
  // Switch to A version / Install App 本站没有，不假装有）。原来顶栏“全部”
  // 下拉里的筛选（全部/未读/私聊/群组）挪到这里，带 ✓ 标记当前项；
  // 原来顶栏的头像按钮（点进个人主页）挪到菜单顶部头像行。
  const nazmulMenuItems: NazmulMenuItem[] = [
    { key: 'filter-all', icon: <ChatInboxIcon name="all" />, label: '全部', checked: conversationFilter === 'all', onClick: () => { setSection('private'); setTab('messages'); switchFilter('all'); } },
    { key: 'filter-unread', icon: <ChatInboxIcon name="unread" />, label: '未读', checked: conversationFilter === 'unread', onClick: () => { setSection('private'); setTab('messages'); switchFilter('unread'); } },
    { key: 'filter-direct', icon: <ChatInboxIcon name="direct" />, label: '私聊', checked: conversationFilter === 'direct', onClick: () => { setSection('private'); setTab('messages'); switchFilter('direct'); } },
    { key: 'filter-groups', icon: <ChatInboxIcon name="groups" />, label: '群组', checked: conversationFilter === 'groups', onClick: () => { setSection('private'); setTab('messages'); switchFilter('groups'); } },
    { key: 'discover', icon: <BsPerson />, label: '找人', onClick: () => setTab('discover') },
    { key: 'create-group', icon: <MdGroupAdd />, label: '新建群聊', onClick: () => {
      // 2026-12-26：私信仅 App 提供——网站版不打开建群弹窗。
      if (webDmOff) { void alertDialog(DM_APP_ONLY_MESSAGE, { confirmText: '知道了' }); return; }
      setShowCreateGroup(true);
    } },
    { key: 'discover-groups', icon: <MdGroupAdd />, label: '发现公开群', onClick: () => { setSection('private'); setTab('messages'); switchFilter('groups'); void openPublicRooms(); } },
    {
      key: 'unread-only', icon: <MdOutlineMarkEmailUnread />, label: '仅看未读',
      toggle: (
        <button
          type="button"
          role="switch"
          aria-checked={conversationFilter === 'unread'}
          aria-label="仅看未读"
          className={`relative inline-flex h-5 w-9 flex-none items-center rounded-full ${conversationFilter === 'unread' ? 'bg-telegramChange' : 'bg-gray-300'}`}
          onClick={event => { event.stopPropagation(); switchFilter(conversationFilter === 'unread' ? 'all' : 'unread'); }}
        >
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${conversationFilter === 'unread' ? 'translate-x-4' : 'translate-x-0.5'}`} />
        </button>
      ),
    },
    { key: 'mark-all-read', icon: <MdDoneAll />, label: '全部标记为已读', onClick: () => { void markAllConversationsRead(); } },
    { key: 'hidden', icon: <BsBookmark />, label: '已隐藏的会话', onClick: openHiddenConversations },
    { key: 'settings', icon: <FiSettings />, label: '设置', onClick: () => nav('/me/settings/notifications') },
  ];
  const conversationEmptyState = (
    <div className="px-6 py-8 text-center">
      <strong className="block text-[15px] text-gray-800">{conversationFilter === 'groups' ? '还没有群聊' : conversationFilter === 'unread' ? '没有未读消息' : '还没有聊天记录'}</strong>
      <span className="mt-2 block text-xs leading-relaxed text-gray-500">{conversationFilter === 'groups' ? '创建群聊并邀请好友，就可以在这里开始多人交流。' : conversationFilter === 'unread' ? '新的未读消息会自动出现在这里。' : '和好友开启一次对话，最近消息会自动显示在这里。'}</span>
      {conversationFilter === 'groups'
        ? <div className="mt-4 flex justify-center gap-2">
            <button type="button" className="rounded-xl bg-telegramChange px-4 py-2 font-semibold text-white" onClick={() => setShowCreateGroup(true)}>创建群聊</button>
            <button type="button" className="rounded-xl border border-gray-300 bg-white px-4 py-2 font-semibold text-gray-700" onClick={() => void openPublicRooms()}>发现公开群</button>
          </div>
        : <button type="button" className="mt-4 rounded-xl bg-telegramChange px-4 py-2 font-semibold text-white" onClick={() => { setTab('friends'); switchFilter('all'); }}>选择好友开始聊天</button>}
    </div>
  );

  const menubarProps = {
    query,
    onQueryChange: setQuery,
    searchPlaceholder: section === 'private' ? '搜索聊天' : '搜索消息标题或内容',
    menuItems: nazmulMenuItems,
    profile: {
      avatarUrl: myAvatarUrl ?? null,
      avatarFallback: (myUsername || '我').slice(0, 1),
      name: myUsername || '我',
      onOpen: () => nav('/me'),
    },
  };
  // 工单 #55 第 10 批 497：群聊分组头——“群聊”分区标题 + 新建群聊 + 发现公开群。
  const listHeader = !loading && visibleConversations.length > 0 && conversationFilter === 'groups' ? (
    <div className="px-1 pb-1">
      <div className="px-2 pb-1 text-xs font-semibold text-gray-500">群聊 · {visibleConversations.length} 个</div>
      <div className="flex gap-2">
        <button type="button" className="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-telegramChange" onClick={() => setShowCreateGroup(true)}>
          <span aria-hidden="true">＋</span> 新建群聊
        </button>
        <button type="button" className="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-telegramChange" onClick={() => void openPublicRooms()}>
          发现公开群
        </button>
      </div>
    </div>
  ) : undefined;
  const listFooter = (
    <button type="button" className="w-full rounded-lg border border-gray-200 bg-white px-4 py-3 text-left" onClick={openHiddenConversations}>
      <span className="block text-sm font-semibold text-gray-800">已隐藏的会话</span>
      <span className="mt-0.5 block text-xs text-gray-500">查看并恢复之前隐藏的会话</span>
    </button>
  );
  const wrapConversationRow = (row: NazmulChatRow, rowElement: ReactNode) => (
    <LongPressWrap onLongPress={() => setActionTarget(conversations.find(item => item.conversation_id === Number(row.key)) ?? null)}>
      <GlassSwipeListRow
        mode="wrap" showToggle={false}
        actions={[{ id: 'hide', label: '隐藏', destructive: true }, { id: 'delete', label: '删除', destructive: true }]}
        onAction={action => {
          const conversation = conversations.find(item => item.conversation_id === Number(row.key));
          if (!conversation) return;
          const index = conversations.findIndex(item => item.conversation_id === conversation.conversation_id);
          if (action.id === 'hide') swipeHideConversation(conversation, index);
          else if (action.id === 'delete') void swipeDeleteConversation(conversation, index);
        }}
      >
        {rowElement}
      </GlassSwipeListRow>
    </LongPressWrap>
  );
  // 找人/好友/请求/黑名单行：nazmul 行结构（圆头像 + 名字 + 一行预览），
  // 右侧放本站的操作按钮；头像点按进对方主页（与会话行头像同规）。
  const personRow = (person: Friend, sub: string, actions: ReactNode) => (
    <div key={person.id} className="flex items-center gap-2 rounded-lg p-2 hover:bg-[#e5e5e671] transition-all duration-500">
      <button type="button" className="flex-none" aria-label={'查看' + (person.display_name ?? person.username) + '的主页'} title={'查看' + (person.display_name ?? person.username) + '的主页'} onClick={() => nav('/members/' + person.id)}>
        <NazmulAvatar avatarPath={person.avatar_path} fallback={(person.display_name ?? person.username ?? '?').slice(0, 1)} colorKey={person.id} sizeClass="w-12 h-12 text-lg" />
      </button>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">{person.display_name ?? person.username}</span>
        <span className="mt-0.5 block truncate text-xs text-[#aeb0b3]">{sub}</span>
      </span>
      <span className="flex flex-none flex-wrap items-center justify-end gap-2">{actions}</span>
    </div>
  );
  const personActionClass = 'rounded-full border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50';
  const personPrimaryClass = 'rounded-full border border-transparent bg-telegramChange px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50';
  const personDangerClass = 'rounded-full border border-[#e5b8bc] bg-white px-3 py-1.5 text-xs font-semibold text-[#c0394a] disabled:opacity-50';
  const emptyState = (title: string, copy: string) => (
    <div className="px-6 py-8 text-center">
      <strong className="block text-[15px] text-gray-800">{title}</strong>
      <span className="mt-2 block text-xs leading-relaxed text-gray-500">{copy}</span>
    </div>
  );

  const tabStrip = (
    <div className="bg-sideBG px-3">
      <div className="flex items-center gap-1 border-b border-gray-200" role="tablist" aria-label="消息分类">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'private'}
          className={`px-3 py-2 text-sm font-semibold ${section === 'private' ? 'border-b-2 border-telegramChange text-telegramChange' : 'text-gray-500'}`}
          onClick={() => { setSection('private'); setQuery(''); }}
        >
          私信
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'notifications'}
          className={`flex items-center gap-1.5 px-3 py-2 text-sm font-semibold ${section === 'notifications' ? 'border-b-2 border-telegramChange text-telegramChange' : 'text-gray-500'}`}
          onClick={() => { setSection('notifications'); setQuery(''); void loadNotifications(); }}
        >
          消息
          {unreadNotificationCount > 0 && <i className="inline-block h-2 w-2 rounded-full bg-[#d94f5c]" aria-label={unreadNotificationCount + ' 条未读消息'} />}
        </button>
      </div>
      {section === 'private' && (
        <div className="flex gap-5 overflow-x-auto py-2" role="tablist" aria-label="私信列表">
          <button type="button" role="tab" aria-selected={tab === 'discover'} className={`whitespace-nowrap pb-1 text-sm font-semibold ${tab === 'discover' ? 'border-b-2 border-telegramChange text-telegramChange' : 'text-gray-500'}`} onClick={() => setTab('discover')}>找人</button>
          <button type="button" role="tab" aria-selected={tab === 'messages'} className={`whitespace-nowrap pb-1 text-sm font-semibold ${tab === 'messages' ? 'border-b-2 border-telegramChange text-telegramChange' : 'text-gray-500'}`} onClick={() => { setTab('messages'); switchFilter('all'); }}>私信 · {loading ? '…' : visibleConversations.length}</button>
          <button type="button" role="tab" aria-selected={tab === 'friends'} className={`whitespace-nowrap pb-1 text-sm font-semibold ${tab === 'friends' ? 'border-b-2 border-telegramChange text-telegramChange' : 'text-gray-500'}`} onClick={() => setTab('friends')}>好友 · {loading ? '…' : friends.length}</button>
          <button type="button" role="tab" aria-selected={tab === 'reqs'} className={`whitespace-nowrap pb-1 text-sm font-semibold ${tab === 'reqs' ? 'border-b-2 border-telegramChange text-telegramChange' : 'text-gray-500'}`} onClick={() => setTab('reqs')}>请求{loading ? ' · …' : reqs.length > 0 ? ' · ' + reqs.length : ''}</button>
          <button type="button" role="tab" aria-selected={tab === 'blocked'} className={`whitespace-nowrap pb-1 text-sm font-semibold ${tab === 'blocked' ? 'border-b-2 border-telegramChange text-telegramChange' : 'text-gray-500'}`} onClick={() => setTab('blocked')}>黑名单 · {loading ? '…' : blockedMembers.length}</button>
        </div>
      )}
      {msg && <p className="mb-2 rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-600" role="status">{msg}</p>}
    </div>
  );

  const discoverTab = (
    <div className="flex flex-col gap-2 bg-sideBG p-2" aria-live="polite">
      <div className="flex items-baseline justify-between gap-2 px-2 pt-1 text-[13px] font-semibold text-gray-800">
        <span>{searchTerm ? '搜索站内成员' : '发现成员'}</span>
        <small className="text-[10px] font-normal text-gray-500">{searchTerm ? '支持昵称、用户名和 @用户名' : '只显示已完成加入的成员 · 最多 20 位'}</small>
      </div>
      <label className="mx-1 flex cursor-pointer items-center gap-3 rounded-2xl border border-gray-200 bg-white px-3 py-2.5">
        <input
          type="checkbox"
          checked={sendRequestEmailReminder}
          disabled={friendActionId !== null}
          onChange={event => setSendRequestEmailReminder(event.target.checked)}
          className="h-[17px] w-[17px] flex-none accent-[#3390ec]"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <strong className="text-xs font-bold text-gray-800">同时发送邮件提醒</strong>
          <small className="text-[10px] leading-snug text-gray-500">仅对下一次新好友申请生效，不会重复提醒</small>
        </span>
        <span className="flex-none rounded-full bg-gray-100 px-2 py-0.5 text-[10px] text-gray-500">可选</span>
      </label>
      {searchLoading ? (
        emptyState('正在搜索…', '正在查找匹配的昵称或用户名。')
      ) : searchError ? (
        emptyState('暂时无法搜索', searchError)
      ) : searchResults.length === 0 ? (
        emptyState(searchTerm ? '没有找到匹配成员' : '暂时没有其他可发现的成员', searchTerm
          ? '请使用对方注册时的昵称或用户名（可以带 @）。真实姓名仅管理员可见；尚未完成加入的账号不会出现在搜索结果中。'
          : '这里会列出其他已完成加入的成员。尚未完成加入的账号暂时不会出现在好友搜索中。')
      ) : searchResults.map(person => {
        const isFriend = friends.some(friend => friend.id === person.id);
        const hasIncomingRequest = reqs.some(request => request.id === person.id);
        const hasOutgoingRequest = sentRequestIds.includes(person.id);
        const isBlocked = blockedMembers.some(blocked => blocked.id === person.id);
        const busy = friendActionId === person.id;
        return personRow(person, '@' + person.username, isBlocked ? (
          <button type="button" className={personActionClass} disabled>已拉黑</button>
        ) : isFriend ? (
          <button type="button" className={personPrimaryClass} onClick={() => openChat(person)}>发消息</button>
        ) : hasIncomingRequest ? (
          <button type="button" className={personPrimaryClass} disabled={busy} onClick={() => respond(person.id, true)}>
            {busy ? '处理中…' : '接受申请'}
          </button>
        ) : hasOutgoingRequest ? (
          <button type="button" className={personActionClass} disabled={busy} onClick={() => withdrawRequest(person)}>
            {busy ? '处理中…' : '撤回申请'}
          </button>
        ) : (
          <button type="button" className={personActionClass} disabled={busy} onClick={() => addFriend(person)}>
            {busy ? '发送中…' : '添加好友'}
          </button>
        ));
      })}
    </div>
  );

  const friendsTab = (
    <div className="flex flex-col gap-2 bg-sideBG p-2">
      {filteredFriends.length === 0 ? (
        emptyState('还没有好友', '点击「找人」浏览所有已加入成员，也可以搜索对方的注册昵称或 @用户名。真实姓名仅管理员可见。')
      ) : filteredFriends.map(friend => personRow(friend, '@' + friend.username + ' · 已成为好友', (
        <>
          <button type="button" className={personActionClass} disabled={friendActionId === friend.id} onClick={() => openChat(friend)}>发消息</button>
          <button type="button" className={personDangerClass} disabled={!!friendActionId} onClick={() => void removeFriend(friend)}>解除好友</button>
          <button type="button" className={personDangerClass} disabled={!!friendActionId} onClick={() => void blockMember(friend)}>拉黑</button>
        </>
      )))}
    </div>
  );

  const blockedTab = (
    <div className="flex flex-col gap-2 bg-sideBG p-2">
      {filteredBlocked.length === 0 ? (
        emptyState('黑名单为空', '你拉黑的成员会显示在这里。解除拉黑后，需要重新添加好友才能恢复私聊。')
      ) : filteredBlocked.map(person => personRow(person, '@' + person.username + ' · 已被你拉黑', (
        <button type="button" className={personActionClass} disabled={!!friendActionId} onClick={() => void unblockMember(person)}>解除拉黑</button>
      )))}
    </div>
  );

  const reqsTab = (
    <div className="flex flex-col gap-2 bg-sideBG p-2">
      {filteredRequests.length === 0 ? (
        emptyState('暂无新的请求', '新的好友申请会显示在这里。')
      ) : filteredRequests.map(friend => personRow(friend, '@' + friend.username + ' 想加你为好友', (
        <>
          <button type="button" className={personPrimaryClass} disabled={friendActionId === friend.id} onClick={() => respond(friend.id, true)}>{friendActionId === friend.id ? '处理中…' : '接受'}</button>
          <button type="button" className={personActionClass} disabled={friendActionId === friend.id} onClick={() => respond(friend.id, false)}>拒绝</button>
        </>
      )))}
    </div>
  );

  // 2026-12-31：第 12 条（末尾）通知会被底部 Dock 盖住——Dock 是 fixed，
  // 高 56px、距底 16px + safe-area，占据视口底部约 72px；本列表没有自己的
  // 滚动容器、随页面滚动，.wrap 也没有底部留白，滚到底时末尾约 64px 永远
  // 藏在 Dock 后面、滚不上来。私信列表（NazmulChats）自带 pb-16 兜底，
  // 通知列表没有。只给本列表加底部留白：96px = Dock 56 + 16 间距 + 24 余量，
  // 再加 safe-area；不改 Dock、不改别的页与别的 tab。
  const notificationsTab = (
    <div className="flex flex-col gap-2 bg-sideBG px-2 pb-[calc(96px+env(safe-area-inset-bottom))] pt-2">
      <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
        <button type="button" className={notificationFilter === 'all' ? personPrimaryClass : personActionClass}
          onClick={() => setNotificationFilter('all')}>全部（{notificationsLoading ? '…' : notifications.length}）</button>
        <button type="button" className={notificationFilter === 'unread' ? personPrimaryClass : personActionClass}
          onClick={() => setNotificationFilter('unread')}>未读（{notificationsLoading ? '…' : unreadNotificationCount}）</button>
        <button type="button" className={personActionClass} style={{ marginLeft: 'auto' }}
          onClick={() => void markAllNotificationsRead()}
          disabled={notificationActionBusy || unreadNotificationCount === 0}>
          {notificationActionBusy ? '处理中…' : '全部标为已读'}
        </button>
        <span className="text-[11px] text-gray-500">{notificationsLoading ? '加载中…' : unreadNotificationCount ? unreadNotificationCount + ' 条未读' : '已全部读完'}</span>
      </div>
      {notificationActionError && <p className="rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-600" role="alert">{notificationActionError}</p>}
      {showNotifSkeleton && <RowSkeleton count={3} />}
      {!notificationsLoading && notificationsError && (
        <div className="px-6 py-8 text-center">
          <strong className="block text-[15px] text-gray-800">消息暂时无法显示</strong>
          <span className="mt-2 block text-xs leading-relaxed text-gray-500">{notificationsError}</span>
          <button type="button" className="mt-4 rounded-xl bg-telegramChange px-4 py-2 font-semibold text-white" onClick={() => void loadNotifications()}>重新加载</button>
        </div>
      )}
      {!notificationsLoading && !notificationsError && visibleNotifications.length === 0 && (
        emptyState(notificationFilter === 'unread' ? '没有未读消息' : '暂时没有消息', '账号提醒、管理员消息和其他系统通知会显示在这里。')
      )}
      {!notificationsLoading && !notificationsError && visibleNotifications.length > 0 && (
        <AnimatedList className="flex flex-col gap-2" aria-live="polite" reveal="onMount">
          {visibleNotifications.map((item, itemIndex) => (
            <AnimatedListItem as="article" key={item.id} index={itemIndex}
              className={'flex w-full items-start gap-3 rounded-2xl border p-3 text-left ' + (!item.is_read ? 'border-[#bcd8f5] bg-[#eef5ff]' : 'border-gray-200 bg-white')}
              role="button" tabIndex={0}
              aria-label={(item.is_read ? '' : '未读，') + (item.title || '系统消息') + '，打开消息'}
              onClick={() => void openSystemMessage(item)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  void openSystemMessage(item);
                }
              }}>
              <span className={'grid h-10 w-10 flex-none place-items-center rounded-xl text-lg ' + (item.type === 'moderation' ? 'bg-[#faf0dd] text-[#9a7420]' : 'bg-gray-100 text-gray-500')} aria-hidden="true">
                {item.type === 'moderation' ? '⚠' : item.type === 'admin_message' ? '✉' : item.type === 'notice' ? '▤' : '•'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800">
                    {item.title || (item.type === 'moderation' ? '账号提醒' : item.type === 'admin_message' ? '管理员消息' : '系统消息')}
                  </span>
                  {!item.is_read && <span className="flex-none rounded-full bg-[#e3efff] px-2 py-0.5 text-[10px] font-bold text-[#245fa6]">未读</span>}
                </span>
                {item.body && <span className="mt-1 block whitespace-pre-wrap break-words text-xs leading-relaxed text-gray-500">{item.body}</span>}
                <span className="mt-2 flex items-center justify-between gap-2 text-[10px] text-gray-400">
                  <span>{item.created_at ? new Date(item.created_at).toLocaleString('zh-CN') : ''}</span>
                  <span className="whitespace-nowrap rounded-full border border-gray-200 px-2 py-0.5">{notificationTypeLabel[item.type ?? ''] ?? '系统消息'}</span>
                </span>
              </span>
              <span className="flex-none text-xl text-gray-400" aria-hidden="true">›</span>
            </AnimatedListItem>
          ))}
        </AnimatedList>
      )}
    </div>
  );

  // 私信 tab 走 nazmul 默认 Chats；加载骨架只替列表区，不整页消失；
  // 其他 tab 用自己的列表内容替换 Chats。
  // 2026-12-26：私信仅 App 提供——网站版私信 tab 显示 App-only 提示页，
  // 不渲染会话列表；好友/找人/请求/黑名单与消息区照常。
  const messagesList = showInboxSkeleton ? (
    <div className="bg-sideBG p-2"><RowSkeleton count={4} /></div>
  ) : undefined;
  const tabBody = section === 'private'
    ? webDmOff && tab === 'messages' ? <DmAppOnlyNotice /> : tab === 'messages' ? messagesList : tab === 'discover' ? discoverTab : tab === 'friends' ? friendsTab : tab === 'blocked' ? blockedTab : reqsTab
    : notificationsTab;
  const listProps = {
    ...menubarProps,
    rows: nazmulRows,
    empty: conversationEmptyState,
    listHeader,
    listFooter,
    wrapRow: wrapConversationRow,
    middle: tabStrip,
    list: tabBody,
  };

  return (
    <NazmulThemeProvider>
      <div className="page w-full bg-sideBG">
        {embedded ? (
          <NazmulSidebar {...listProps} />
        ) : isMobileList ? (
          <NazmulTelegram {...listProps} />
        ) : (
          <div className="w-full">
            <NazmulMenubar {...menubarProps} />
            {tabStrip}
            {tabBody ?? <NazmulChats rows={nazmulRows} empty={conversationEmptyState} listHeader={listHeader} listFooter={listFooter} wrapRow={wrapConversationRow} />}
          </div>
        )}
      {createPortal(
        <AnimatePresence>
          {actionTarget && (
            <motion.div
              key="friends-action-sheet-backdrop"
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
              role="presentation"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setActionTarget(null)}
            >
              <motion.section
                className="w-full max-w-md rounded-t-2xl bg-white p-2 pb-6"
                role="dialog"
                aria-modal="true"
                aria-label="会话操作"
                initial={reduceMotion ? false : { opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                onClick={event => event.stopPropagation()}
              >
                <div className="px-4 py-3 text-center text-sm font-semibold text-gray-800">{actionTarget.group_name ?? actionTarget.display_name ?? actionTarget.username}</div>
                <button
                  type="button"
                  className="w-full rounded-xl px-4 py-3 text-center text-sm text-gray-800 hover:bg-gray-100 disabled:opacity-50"
                  disabled={pendingPrefIds.has(actionTarget.conversation_id)}
                  onClick={() => {
                    const target = actionTarget;
                    setActionTarget(null);
                    void updateConversationPreference(target, 'pinned_at', !target.pinned_at);
                  }}
                >
                  {actionTarget.pinned_at ? '取消置顶' : '置顶'}
                </button>
                <button
                  type="button"
                  className="w-full rounded-xl px-4 py-3 text-center text-sm text-gray-800 hover:bg-gray-100 disabled:opacity-50"
                  disabled={pendingPrefIds.has(actionTarget.conversation_id)}
                  onClick={() => {
                    const target = actionTarget;
                    setActionTarget(null);
                    void updateConversationPreference(target, 'muted', !target.muted);
                  }}
                >
                  {actionTarget.muted ? '取消免打扰' : '消息免打扰'}
                </button>
                <button
                  type="button"
                  className="w-full rounded-xl px-4 py-3 text-center text-sm text-[#c0394a] hover:bg-gray-100"
                  onClick={() => {
                    const target = actionTarget;
                    setActionTarget(null);
                    swipeHideConversation(target, conversations.findIndex(item => item.conversation_id === target.conversation_id));
                  }}
                >
                  隐藏会话
                </button>
                <button type="button" className="w-full rounded-xl px-4 py-3 text-center text-sm font-semibold text-gray-800 hover:bg-gray-100" onClick={() => setActionTarget(null)}>
                  取消
                </button>
              </motion.section>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
      {createPortal(
        <AnimatePresence>
          {showHiddenConversations && (
            <motion.div
              key="friends-hidden-sheet-backdrop"
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/50"
              role="presentation"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={closeHiddenConversations}
            >
              <motion.section
                className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-2 pb-6"
                role="dialog"
                aria-modal="true"
                aria-label="已隐藏的会话"
                initial={reduceMotion ? false : { opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                onClick={event => event.stopPropagation()}
              >
                <header className="flex items-center justify-between px-4 py-3">
                  <strong className="text-sm text-gray-800">已隐藏的会话</strong>
                  <button type="button" className="rounded-full px-2 text-xl text-gray-500" aria-label="关闭" onClick={closeHiddenConversations}>×</button>
                </header>
                {hiddenLoading ? (
                  <div className="px-6 py-8 text-center text-sm text-gray-500">正在加载隐藏会话…</div>
                ) : hiddenError ? (
                  <div className="px-6 py-8 text-center">
                    <p className="text-sm text-gray-500">暂时无法加载，请检查网络后重试。</p>
                    <button type="button" className="mt-4 rounded-xl bg-telegramChange px-4 py-2 font-semibold text-white" onClick={() => void loadHiddenConversations()}>重试</button>
                  </div>
                ) : hiddenConversations.length === 0 ? (
                  <div className="px-6 py-8 text-center text-sm text-gray-500">没有已隐藏的会话</div>
                ) : (
                  <div className="flex flex-col gap-1">
                    {hiddenConversations.map(item => (
                      <div
                        key={item.conversation_id}
                        className="flex cursor-pointer items-center gap-3 rounded-xl p-2 hover:bg-gray-100"
                        role="button"
                        tabIndex={0}
                        onClick={() => void restoreAndOpenConversation(item)}
                        onKeyDown={event => { if (event.key === 'Enter') void restoreAndOpenConversation(item); }}
                      >
                        <NazmulAvatar
                          avatarPath={item.avatar_path}
                          fallback={item.is_group ? '群' : (item.title ?? '同').trim().charAt(0) || '同'}
                          colorKey={'hidden-' + item.conversation_id}
                          sizeClass="w-12 h-12 text-lg"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-gray-800">{item.title ?? (item.is_group ? '群聊' : '同学')}</span>
                          <span className="mt-0.5 block truncate text-xs text-gray-500">{hiddenPreviewText(item)}</span>
                        </span>
                        <button
                          type="button"
                          className="flex-none rounded-full px-3 py-1.5 text-xs font-semibold text-telegramChange"
                          onClick={event => { event.stopPropagation(); void restoreHiddenConversation(item); }}
                        >
                          恢复
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </motion.section>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
      {showCreateGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={() => !creatingGroup && setShowCreateGroup(false)}>
          <section className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-4" role="dialog" aria-modal="true" aria-labelledby="nazmul-group-modal-title" onClick={event => event.stopPropagation()}>
            <header className="flex items-start justify-between">
              <div><strong id="nazmul-group-modal-title" className="block text-base text-gray-800">创建群聊</strong><span className="mt-0.5 block text-xs text-gray-500">选择好友加入群聊</span></div>
              <button type="button" className="rounded-full px-2 text-xl text-gray-500" aria-label="关闭" disabled={creatingGroup} onClick={() => setShowCreateGroup(false)}>×</button>
            </header>
            <label className="mt-4 block text-sm font-semibold text-gray-800">群聊名称
              <input value={groupName} maxLength={40} placeholder="给群聊起个名字" onChange={event => setGroupName(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm font-normal outline-none focus:border-[#3390ec]" />
            </label>
            <div className="mt-4 text-sm font-semibold text-gray-800">选择成员 <span className="font-normal text-gray-500">已选 {groupSelectedIds.length} 人 · 最多 49 人</span></div>
            <div className="mt-2 flex flex-col gap-1">
              {friends.length === 0 ? <p className="py-4 text-center text-sm text-gray-500">你还没有好友，请先添加好友。</p> : friends.map(friend => (
                <label key={friend.id} className="flex cursor-pointer items-center gap-3 rounded-xl p-2 hover:bg-gray-100">
                  <NazmulAvatar avatarPath={friend.avatar_path} fallback={(friend.display_name ?? friend.username ?? '?').slice(0, 1)} colorKey={friend.id} sizeClass="w-10 h-10 text-base" />
                  <span className="min-w-0 flex-1"><strong className="block truncate text-sm text-gray-800">{friend.display_name ?? friend.username}</strong><small className="block truncate text-xs text-gray-500">@{friend.username}</small></span>
                  <input type="checkbox" checked={groupSelectedIds.includes(friend.id)} disabled={creatingGroup || (!groupSelectedIds.includes(friend.id) && groupSelectedIds.length >= 49)}
                    onChange={event => setGroupSelectedIds(current => event.target.checked ? [...current, friend.id] : current.filter(id => id !== friend.id))} className="h-[18px] w-[18px] flex-none accent-[#3390ec]" />
                </label>
              ))}
            </div>
            <footer className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded-full border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 disabled:opacity-50" disabled={creatingGroup} onClick={() => setShowCreateGroup(false)}>取消</button>
              <button type="button" className="rounded-full bg-telegramChange px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={creatingGroup || !groupName.trim() || groupSelectedIds.length < 1} onClick={() => void createGroupConversation()}>{creatingGroup ? '正在创建…' : '创建群聊'}</button>
            </footer>
          </section>
        </div>
      )}
      {showPublicRooms && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation" onClick={() => joiningRoomId === null && setShowPublicRooms(false)}>
          <section className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-4" role="dialog" aria-modal="true" aria-labelledby="public-rooms-title" onClick={event => event.stopPropagation()}>
            <header className="flex items-start justify-between">
              <div><strong id="public-rooms-title" className="block text-base text-gray-800">发现公开群</strong><span className="mt-0.5 block text-xs text-gray-500">公开群任何已入班成员都可以加入</span></div>
              <button type="button" className="rounded-full px-2 text-xl text-gray-500" aria-label="关闭" disabled={joiningRoomId !== null} onClick={() => setShowPublicRooms(false)}>×</button>
            </header>
            {publicRoomsLoading ? (
              <p className="py-8 text-center text-sm text-gray-500">正在加载公开群…</p>
            ) : publicRoomsError ? (
              <div className="py-8 text-center">
                <p className="text-sm text-gray-500">{publicRoomsError}</p>
                <button type="button" className="mt-4 rounded-xl bg-telegramChange px-4 py-2 font-semibold text-white" onClick={() => void openPublicRooms()}>重试</button>
              </div>
            ) : publicRooms.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">暂时没有公开群，可以自己新建一个群聊。</p>
            ) : (
              <div className="mt-2 flex flex-col gap-1">
                {publicRooms.map(room => (
                  <div key={room.room_id} className="flex items-center gap-3 rounded-xl p-2 hover:bg-gray-100">
                    <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-[#e3efff] text-base font-bold text-[#245fa6]" aria-hidden="true">群</span>
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-sm text-gray-800">{room.group_name}</strong>
                      <small className="block truncate text-xs text-gray-500">{room.member_count} 位成员{room.last_message_at ? ' · ' + formatInboxTime(room.last_message_at, room.created_at) : ''}</small>
                    </span>
                    <button type="button" className="flex-none rounded-full bg-telegramChange px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" disabled={joiningRoomId !== null} onClick={() => void joinPublicRoom(room)}>{joiningRoomId === room.room_id ? '加入中…' : '加入'}</button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
      </div>
    </NazmulThemeProvider>
  );
}
