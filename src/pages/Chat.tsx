import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, memo } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import MessageList from '@chatscope/chat-ui-kit-react/dist/es/MessageList';
import Message from '@chatscope/chat-ui-kit-react/dist/es/Message';
import MessageGroup from '@chatscope/chat-ui-kit-react/dist/es/MessageGroup';
import MessageSeparator from '@chatscope/chat-ui-kit-react/dist/es/MessageSeparator';
import TypingIndicator from '@chatscope/chat-ui-kit-react/dist/es/TypingIndicator';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { useAuth } from '../auth';
import { downscaleImage, downloadMediaWithProgress, makeThumbFile, thumbPathFor, uploadMediaWithProgress, uploadThumbBestEffort, useSignedUrl, useThumbSignedUrl, useThumbSignedUrls } from '../lib/media';
import SmoothProgress from '../components/fx/SmoothProgress';
import VoiceGlow, { resolveVoiceGlow } from '../components/fx/VoiceGlow';
import { useDelayedLoading } from '../components/fx/Skeleton';
import BlurImg from '../components/fx/BlurImg';
import DgImageMagnifier from '../components/dg/DgImageMagnifier';
import { useCall } from '../lib/call';
import { groupRoleLabel, isGroupAdmin, parseGroupRole } from '../lib/roles';
import { insertAtMention, parseAtQuery, roomSendErrorText, type RoomReadEntry } from '../lib/groupChat';
import { useScrollLock } from '../lib/useScrollLock';
import { useGroupCall } from '../lib/groupCall';
import { goBackOr } from '../components/BackButton';
import DmAppOnlyNotice from '../components/DmAppOnlyNotice';
import { isInApp } from '../lib/installedApp';
import { confirmDialog } from '../lib/dialog';
import { toast } from 'sonner';
import LinkDialog from '../components/LinkDialog';
import GlassSearch from '../components/glass/GlassSearch';
import { formatTodayZh, renderRichText, shortenUrlForDisplay, stripRichText, unwrapRichText, INVISIBLE_SPOILER_OPEN, INVISIBLE_SPOILER_CLOSE } from '../lib/richText';
import OptionSheet from '../components/OptionSheet';
import { GlassSelect } from '../components/liquid-glass/glass-select';
import { GlassButtonGroup, GlassButtonGroupItem } from '../components/liquid-glass/glass-button-group';
import { GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem, GlassDropdownMenuTrigger } from '../components/liquid-glass/glass-dropdown-menu';
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverTrigger } from '../components/liquid-glass/glass-popover';
import DisappearingCustomDialog, { formatDisappearingDuration } from '../components/DisappearingCustomDialog';
import type { ChatMessage } from '../types/message';
import { MESSAGE_COLUMNS } from '../types/message';
import { useUserPreferences } from '../lib/userPreferences';
import { SPRING_SNAPPY } from '../lib/motion';
import { createChatVideoPoster, isChatVideoFile, resolveChatVideoMime } from '../lib/chatMedia';
import ChatAudioWaveform from '../components/ChatAudioWaveform';
import ChatVoiceDraftPreview from '../components/ChatVoiceDraftPreview';
import ChatVideoPlayer from '../components/ChatVideoPlayer';
import AvatarCropper from '../components/AvatarCropper';
import MessageEffectsPicker from '../components/MessageEffectsPicker';
import AppealButton from '../components/AppealButton';
import ScreenEffectCanvas from '../components/ScreenEffectCanvas';
import { getChatBubbleEffect, getScreenEffectKind, stripChatBubbleEffect, withChatBubbleEffect, type ChatBubbleEffect, type ScreenEffectKind } from '../lib/chatMessageEffect';
import { formatChatTypingLabel, parseChatTypingPayload } from '../lib/chatTyping';
import { IMESSAGE_TAPBACKS } from '../lib/imessageTapbacks';
import { canLongPressMessage, getSwipeReplyVisual, isSwipeToReply } from '../lib/chatGestures';
import { createChatForwardAttachmentPlan } from '../lib/chatForwarding';
import { findNextChatMediaMessageId } from '../lib/chatPlayback';
import { formatVoiceDuration, getVoiceCancelProgress, MAX_VOICE_RECORDING_SECONDS, resolveVoiceRecordingFormat } from '../lib/chatVoiceRecording';
import { parseChatDateOnlyLabel } from '../lib/chatDateSeparator';
import { normalizeStandaloneNumericUnderline } from '../lib/chatMessagePresentation';
import { disintegrateElement, prepareDisintegrate, prepareDisintegrateFor } from '../lib/disintegrate';
import '@chatscope/chat-ui-kit-styles/dist/default/styles.min.css';
import './Chat.polish.core.css';
import './Chat.polish.bubbles.css';
import './Chat.polish.composer.css';
import './Chat.polish.media.css';
import './Chat.polish.wallpaper.css';
import './Chat.polish.sync.css';
import './Chat.polish.refine.css';
import './Chat.polish.tail.css';
import '../styles-chat-telegram.css';
import Friends from './Friends';

type ChatReaction = { message_id: number; profile_id: string; reaction: string; created_at: string };
type ChatPeer = { id: string; username: string; display_name: string | null; avatar_path: string | null };

// F4：与私聊发送相关的受限类型。文案与 MeHub.tsx restrictionCopy 同款
// （只取与私聊相关的两项），改文案时两处同步。
type ChatRestriction = {
  action_type: 'chat_mute' | 'interaction_suspend';
  reason: string;
  expires_at: string | null;
};
const CHAT_RESTRICTION_COPY: Record<ChatRestriction['action_type'], { title: string; detail: string }> = {
  chat_mute: {
    title: '私聊功能已禁用',
    detail: '暂时无法发送私聊消息。',
  },
  interaction_suspend: {
    title: '全站互动功能已受限',
    detail: '动态、评论、私聊等互动功能暂不可用。',
  },
};
function formatChatRestrictionExpiry(value: string | null) {
  if (!value) return '期限：长期，直到管理员解除';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return `期限：${date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })}`;
}

// 主线同步：内容未变时复用旧数组引用，避免无谓重渲染。
function areChatMessagesUnchanged(previous: ChatMessage[], next: ChatMessage[]): boolean {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  for (let index = 0; index < previous.length; index += 1) {
    const oldRow = previous[index] as unknown as Record<string, unknown>;
    const newRow = next[index] as unknown as Record<string, unknown>;
    const oldKeys = Object.keys(oldRow);
    const newKeys = Object.keys(newRow);
    if (oldKeys.length !== newKeys.length) return false;
    for (const key of newKeys) if (oldRow[key] !== newRow[key]) return false;
  }
  return true;
}

function areChatReactionsUnchanged(previous: ChatReaction[], next: ChatReaction[]): boolean {
  if (previous === next) return true;
  if (previous.length !== next.length) return false;
  const keyOf = (row: ChatReaction) => `${row.message_id}:${row.profile_id}:${row.reaction}`;
  const indexed = new Map<string, string>();
  for (const row of previous) indexed.set(keyOf(row), row.created_at);
  return next.every(row => indexed.get(keyOf(row)) === row.created_at);
}
type ForwardDestination = {
  conversationId: number;
  label: string;
  isGroup: boolean;
  memberCount?: number;
  lastMessageAt: string | null;
};
type TapbackAnchor = { left: number; top: number; width: number; dockLeft: number; dockTop: number; menuLeft: number; menuTop: number };
const CHAT_EFFECT_LABELS: Record<ChatBubbleEffect, string> = {
  slam: '撞击', loud: '放大', gentle: '轻柔', 'invisible-ink': '隐形墨水',
  'screen-echo': '回声', 'screen-spotlight': '聚光灯', 'screen-balloons': '气球',
  'screen-confetti': '彩纸', 'screen-love': '爱心', 'screen-lasers': '激光',
  'screen-fireworks': '烟花', 'screen-celebration': '庆祝',
};


function MessageImagePreview({ url, fullUrl }: { url: string; fullUrl?: string }) {
  const [opened, setOpened] = useState(false);
  const reduceMotion = Boolean(useReducedMotion());
  // D3 液态玻璃轨道放大镜：被放大的图片元素引用，镜片层据此定位。
  const previewImgRef = useRef<HTMLImageElement | null>(null);

  // 图片预览打开时锁住背后页面滚动（以前只写 body 的 overflow，锁不住；见 useScrollLock）。
  useScrollLock(opened);

  useEffect(() => {
    if (!opened) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpened(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [opened]);

  return (
    <>
      <button type="button" className="im-photo-trigger" aria-label="放大查看聊天图片" onClick={() => setOpened(true)}>
        <BlurImg className="im-photo" src={url} fallbackSrc={fullUrl} alt="聊天图片" />
      </button>
      <AnimatePresence>
        {opened && (
          <motion.div
            className="im-image-viewer"
            role="dialog"
            aria-modal="true"
            aria-label="图片预览"
            onClick={() => setOpened(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.01 : 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <motion.button
              type="button"
              className="im-image-viewer-close"
              aria-label="关闭图片预览"
              onClick={event => { event.stopPropagation(); setOpened(false); }}
              initial={false}
              whileTap={reduceMotion ? undefined : { scale: 0.92 }}
            >×</motion.button>
            <motion.img
              ref={previewImgRef}
              className="dg-magnifier-target"
              src={fullUrl ?? url}
              alt="聊天图片"
              onClick={event => event.stopPropagation()}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.975, y: 8 }}
              transition={reduceMotion
                ? { duration: 0.01 }
                : { type: 'spring', stiffness: 280, damping: 27, mass: 0.8 }}
            />
            <DgImageMagnifier imgRef={previewImgRef} src={fullUrl ?? url} />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
  return (bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '') + ' MB';
}

function fileExtLabel(name: string) {
  const ext = (name.split('.').pop() || '').toUpperCase();
  return ext && ext.length <= 5 ? ext : '文件';
}

// 隐形消息与富文本：||...|| 仍走自写 InvisibleInk（iMessage 式滑动擦除），
// 其余格式（**加粗** __斜体__ `等宽` ~~删除线~~ ++下划线++ [链接](url) @[提及](id)
// 行首 "> " 引用）都在 src/lib/richText.tsx 里解析与剥离；未配对的标记原样显示。
const MessageContent = memo(function MessageContent({ body, onMentionClick, messageId, autoPlayMedia = false, onMediaEnded, onMediaAutoplayBlocked }: { body: string; onMentionClick?: (profileId: string) => void; messageId?: number; autoPlayMedia?: boolean; onMediaEnded?: (messageId: number) => void; onMediaAutoplayBlocked?: (messageId: number) => void }) {
  const bubbleEffect = getChatBubbleEffect(body);
  const contentBody = stripChatBubbleEffect(body);
  const normalizedContentBody = normalizeStandaloneNumericUnderline(contentBody);
  const renderBody = bubbleEffect === 'invisible-ink' && !contentBody.startsWith('[[')
    ? `||${unwrapRichText(contentBody)}||`
    : normalizedContentBody;
  const imagePath = contentBody.startsWith('[[im-image:') && contentBody.endsWith(']]') ? contentBody.slice(11, -2) : null;
  const audioPath = contentBody.startsWith('[[im-audio:') && contentBody.endsWith(']]') ? contentBody.slice(11, -2) : null;
  const videoParts = contentBody.startsWith('[[im-video:') && contentBody.endsWith(']]') ? contentBody.slice(11, -2).split('|') : null;
  const videoPath = videoParts?.[0] ?? null;
  const posterPath = videoParts?.[1] ?? null;
  const fileParts = contentBody.startsWith('[[im-file:') && contentBody.endsWith(']]') ? contentBody.slice(10, -2).split('|') : null;
  const filePath = fileParts ? fileParts[0] : null;
  const fileName = fileParts && fileParts[1] ? fileParts[1] : '文件';
  const fileSize = fileParts && fileParts[2] ? Number(fileParts[2]) : 0;
  const { thumbUrl: imageThumbUrl, fullUrl: imageFullUrl } = useThumbSignedUrl('chat-media', imagePath, '480');
  const url = useSignedUrl('chat-media', audioPath ?? videoPath ?? filePath);
  const imageUrl = imageThumbUrl ?? imageFullUrl;
  const posterUrl = useSignedUrl('chat-media', posterPath);
  const [downloading, setDownloading] = useState(false);
  const handleDownload = async (event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!url || downloading) return;
    setDownloading(true);
    try {
      await downloadMediaWithProgress(url, fileName);
      toast.success('文件下载已完成');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '下载失败，请重试');
    } finally {
      setDownloading(false);
    }
  };
  if (imagePath) return imageUrl ? <MessageImagePreview url={imageUrl} fullUrl={imageFullUrl ?? undefined} /> : <div className="fx-skel-wrap" role="status" aria-label="图片加载中"><div className="fx-skel" style={{ width: 220, height: 140, maxWidth: '68vw', borderRadius: 14 }} /></div>;
  if (videoPath) return url ? (
    <ChatVideoPlayer
      url={url}
      posterUrl={posterUrl}
      messageId={messageId}
      autoPlay={autoPlayMedia}
      onEnded={onMediaEnded}
      onAutoplayBlocked={onMediaAutoplayBlocked}
    />
  ) : <div className="fx-skel-wrap" role="status" aria-label="视频加载中"><div className="fx-skel" style={{ width: 260, height: 154, maxWidth: '72vw', borderRadius: 14 }} /></div>;
  if (filePath) return url ? (
    <div className="im-file-download-row">
      <a className="im-file-card" href={url} target="_blank" rel="noreferrer">
        <span className="im-file-icon" aria-hidden="true">{fileExtLabel(fileName)}</span>
        <span className="im-file-main">
          <span className="im-file-name">{fileName}</span>
          <span className="im-file-meta">{[formatFileSize(fileSize), '点按打开'].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="im-file-open" aria-hidden="true">›</span>
      </a>
      <button type="button" className="im-file-download-action" onClick={handleDownload}
        disabled={downloading} aria-label={downloading ? '正在下载文件' : '下载文件'}>
        {downloading ? '…' : '下载'}
      </button>
    </div>
  ) : <div className="fx-skel-wrap" role="status" aria-label="文件加载中"><div className="fx-skel" style={{ width: 200, height: 44, maxWidth: '68vw', borderRadius: 12 }} /></div>;
  if (audioPath) return url ? <ChatAudioWaveform url={url} messageId={messageId} autoPlay={autoPlayMedia} onEnded={onMediaEnded} onAutoplayBlocked={onMediaAutoplayBlocked} /> : <div className="fx-skel-wrap" role="status" aria-label="语音加载中"><div className="fx-skel" style={{ width: 240, height: 60, maxWidth: '68vw', borderRadius: 12 }} /></div>;
  // 空内容守卫（2026-12-06）：剥掉效果标记/富文本标记后为空、又没有媒体的
  // 消息会渲染成只剩内边距的空白蓝气泡；给一行弱化占位文案，气泡不再空白。
  const hasMedia = Boolean(imagePath || audioPath || videoPath || filePath);
  const plainContent = stripRichText(contentBody).trim();
  if (!hasMedia && (!plainContent || contentBody.startsWith('[[im-'))) {
    return <span className="im-empty-msg">这条消息没有内容</span>;
  }
  if (isSingleEmoji(body)) return <span className="im-single-emoji">{renderRichText(renderBody, { onMentionClick })}</span>;
  return <>{renderRichText(renderBody, { onMentionClick })}</>;
});

function messageTimeLabel(value: string | number) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

// 日期分隔文案（对标参考图的“今天 22:07”）：今天/昨天直接说今天/昨天，
// 更早的才写“11月18日周三 · 11:30”——2026-11-18 确实是周三。
function dayLabelWithTime(date: Date, time: string) {
  if (Number.isNaN(date.getTime())) return time;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const daysAgo = Math.round((startOfToday - startOfDay) / 86400000);
  if (daysAgo === 0) return '今天 ' + time;
  if (daysAgo === 1) return '昨天 ' + time;
  return date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }) + ' · ' + time;
}

function dayLabelOnly(date: Date) {
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const daysAgo = Math.round((startOfToday - startOfDay) / 86400000);
  if (daysAgo === 0) return '今天';
  if (daysAgo === 1) return '昨天';
  return date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
}

function canShowInlineMeta(body: string, hasReply: boolean) {
  const content = stripChatBubbleEffect(body).trim();
  // 隐形墨水未揭示时气泡内已有「滑动擦除 · 点按显示」提示，时间再塞进
  // 气泡内会与提示挤在一起被裁（2026-12-06 录屏 07:45 那条）；隐形消息
  // 的时间一律走气泡下方页脚。
  // Telegram 风格：纯文本的时间一律贴气泡右下角（浮在末行右侧），
  // 不再只限 4–18 字单行；媒体/回复消息仍走气泡下方页脚。
  if (getChatBubbleEffect(body) === 'invisible-ink') return false;
  return Boolean(content)
    && !hasReply
    && !content.startsWith('[[im-image:')
    && !content.startsWith('[[im-audio:')
    && !content.startsWith('[[im-video:')
    && !content.startsWith('[[im-file:');
}

// 单个 emoji 放大显示（B8）：用 Intl.Segmenter 切分字素簇，不引新库。
// 当前 tsconfig lib 未含 es2022 Segmenter 类型，用本地守卫类型访问，运行时不支持则回退 false。
type GraphemeSegmenter = new (locale: string, options: { granularity: 'grapheme' }) => {
  segment(input: string): Iterable<{ segment: string }>;
};
function isSingleEmoji(body: string): boolean {
  const content = stripChatBubbleEffect(body).trim();
  if (!content || content.startsWith('[[')) return false;
  try {
    const SegmenterCtor = (Intl as unknown as { Segmenter?: GraphemeSegmenter }).Segmenter;
    if (!SegmenterCtor) return false;
    const segments = Array.from(new SegmenterCtor('zh', { granularity: 'grapheme' }).segment(content));
    if (segments.length !== 1) return false;
    return /\p{Extended_Pictographic}/u.test(segments[0].segment);
  } catch {
    return false;
  }
}

function ClockIcon() {
  return (<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.4" /><path d="M12 7v5l3.2 2" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>);
}

function SentIcon() {
  return (<svg width="17" height="13" viewBox="0 0 28 24" fill="none" aria-hidden="true"><path d="M2.5 13.5 8 19 18.5 6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /><path d="M13.5 13.5 19 19 25 11" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>);
}

// 本地秒发队列：消息先以本地条目上屏（时钟），服务器确认后换双勾，
// 服务器副本经 load() 回来后本地条目无缝退场；失败则留在原地变红重试。
type OutboxEntry = {
  tempKey: string;
  body: string;
  replyToId: number | null;
  replySummary: string | null;
  createdAtMs: number;
  phase: 'sending' | 'sent' | 'failed';
  realId: number | null;
};

// 消失的私信：关闭 / 看完 30 秒后消失 / 按发送时间消失（时长自己填，30 秒～30 天）。
// 定时模式的过期时间由后端触发器在发送时写，看完模式由 mark_conversation_read 在全部收件人
// 看完时写。过期消息前端直接过滤、不再上屏。
type DisappearingMode = 'off' | 'after_read' | 'timed';
const DISAPPEARING_OPTIONS = [
  { value: 'off', label: '关闭' },
  { value: 'after_read', label: '对方看完 30 秒后消失' },
  { value: 'timed:3600', label: '发送 1 小时后消失' },
  { value: 'timed:86400', label: '发送 24 小时后消失' },
  { value: 'timed:604800', label: '发送 7 天后消失' },
  { value: 'custom', label: '自定义时间…' },
];
// 当前模式在选项里的值：定时模式只有 1 小时 / 24 小时 / 7 天三个预设才对应选项，
// 自己填的时长落在“自定义时间…”上。
function disappearingOptionValue(mode: DisappearingMode, seconds: number | null): string {
  if (mode === 'timed') {
    return seconds === 3600 || seconds === 86400 || seconds === 604800 ? `timed:${seconds}` : 'custom';
  }
  return mode;
}
function disappearingButtonLabel(mode: DisappearingMode, seconds: number | null): string {
  if (mode === 'after_read') return '看完后消失';
  if (mode === 'timed') return `${formatDisappearingDuration(seconds ?? 0)}后消失`;
  return '关闭';
}
function isDisappearingMode(value: string): value is DisappearingMode {
  return value === 'off' || value === 'after_read' || value === 'timed';
}
function isExpiredMessage(message: ChatMessage): boolean {
  return Boolean(message.expires_at) && new Date(message.expires_at as string).getTime() <= Date.now();
}

export default function Chat() {
  const { cid } = useParams();
  // 2026-12-26：私信仅 App 提供——网站版不挂载会话页，直接显示 App 下载提示。
  if (!isInApp()) return <DmAppOnlyNotice />;
  // cid 变化时整页重挂载：防止草稿/消息/outbox/引用串到另一个会话（审计 R1）。
  return <ChatInner key={cid ?? ''} />;
}

function ChatInner() {
  const reduceMotion = Boolean(useReducedMotion());
  const { cid } = useParams();
  const me = useAuth().session!.user.id;
  // F4：私信页与「我的」同口径读一次账号状态；命中私聊禁言 / 全站互动
  // 受限时输入区置灰并显示同款文案与原因。发送拦截以后端 RLS 为准，
  // 前端只做提示与防误触，不代替后端。
  const [chatRestriction, setChatRestriction] = useState<ChatRestriction | null>(null);
  const chatBlocked = chatRestriction !== null;
  const userPreferences = useUserPreferences(me);
  // 回执开关在 markReadSoon 的定时器回调里读：闭包会拿到旧值；ref 与偏好同步更新（与 isGroupRef 同一模式）。
  const userPreferencesRef = useRef(userPreferences);
  useEffect(() => { userPreferencesRef.current = userPreferences; }, [userPreferences]);
  const nav = useNavigate();
  // @提及点开进对方主页（群聊点成员、1:1 点对方都一样）。
  const openMemberPage = useCallback((profileId: string) => nav('/members/' + profileId), [nav]);
  const loc = useLocation() as { state?: { name?: string; isGroup?: boolean } };
  const [name, setName] = useState(loc.state?.name ?? '聊天');
  const [peer, setPeer] = useState<ChatPeer | null>(null);
  const [isGroup, setIsGroup] = useState(Boolean(loc.state?.isGroup));
  // 回执计算在异步回调里读 isGroup，闭包会拿到旧值；ref 与状态同步更新。
  const isGroupRef = useRef(Boolean(loc.state?.isGroup));
  const [groupMembers, setGroupMembers] = useState<Array<{ id: string; username: string; display_name: string | null; avatar_path: string | null; role: string; joined_at: string }>>([]);
  const [myGroupRole, setMyGroupRole] = useState('member');
  const [groupActionBusy, setGroupActionBusy] = useState(false);
  const [groupRenameValue, setGroupRenameValue] = useState('');
  const [showGroupInvitePicker, setShowGroupInvitePicker] = useState(false);
  const [groupInviteFriends, setGroupInviteFriends] = useState<ChatPeer[]>([]);
  const [groupInviteSelectedIds, setGroupInviteSelectedIds] = useState<string[]>([]);
  const [groupInviteBusy, setGroupInviteBusy] = useState(false);
  // 工单 #55 第 10 批群聊：解散态（get_group_conversation_details 的
  // dissolved_at）、群禁言态（is_room_muted）、逐条已读数（495）。
  const [groupVisibility, setGroupVisibility] = useState('private');
  const [groupDissolvedAt, setGroupDissolvedAt] = useState<string | null>(null);
  const [roomMuted, setRoomMuted] = useState(false);
  const [roomReadCounts, setRoomReadCounts] = useState<Record<number, number>>({});
  const roomReadFetchedRef = useRef(new Set<number>());
  const roomReadRefreshTimerRef = useRef<number | null>(null);
  // @ 选择器（496）：输入框里打 @ 弹出群成员，选中插入 `@用户名 `（末尾
  // 补空格，后端解析才认；@全体成员 提醒除自己外全体成员）。
  const [mentionPicker, setMentionPicker] = useState<{ start: number; query: string } | null>(null);
  const [mentionPickerIndex, setMentionPickerIndex] = useState(0);
  // “谁已读”小窗（495）：点某条自己消息的“已读 N 人”打开。
  const [readersSheet, setReadersSheet] = useState<{ messageId: number; entries: RoomReadEntry[]; loading: boolean } | null>(null);
  // 工单 #55 第 10 批：群聊输入锁——已解散群只读、被群禁言不可发言，
  // 与站内全站禁言 chatBlocked 并列；后端 RPC/RLS 再拦一次，前端只做
  // 提示与防误触，不代替后端。
  const groupComposerLocked = isGroup && (groupDissolvedAt !== null || roomMuted);
  const composerLocked = chatBlocked || groupComposerLocked;
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [autoPlayMediaId, setAutoPlayMediaId] = useState<number | null>(null);
  const activeMediaIdRef = useRef<number | null>(null);
  const msgsRef = useRef(msgs);
  useEffect(() => { msgsRef.current = msgs; }, [msgs]);
  // 点3：当前会话 Ref，异步闭包按它过滤，防切会话串话。
  const cidRef = useRef(cid);
  useEffect(() => { cidRef.current = cid; }, [cid]);
  // F4：挂载时调一次 my_account_status（与 MeHub 同口径），只取与私聊
  // 相关的 chat_mute / interaction_suspend；读失败就当未受限，不挡聊天。
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data, error } = await (supabase as any).rpc('my_account_status');
        if (!alive || error || !data) return;
        const restrictions = Array.isArray((data as { restrictions?: unknown }).restrictions)
          ? (data as { restrictions: Array<Record<string, unknown>> }).restrictions
          : [];
        const hit = restrictions.find(item =>
          item?.action_type === 'chat_mute' || item?.action_type === 'interaction_suspend');
        if (!hit) return;
        setChatRestriction({
          action_type: hit.action_type as 'chat_mute' | 'interaction_suspend',
          reason: typeof hit.reason === 'string' ? hit.reason : '',
          expires_at: typeof hit.expires_at === 'string' ? hit.expires_at : null,
        });
      } catch { /* 读不到状态就不提示，不挡聊天 */ }
    })();
    return () => { alive = false; };
  }, [me]);
  const pendingReactionIdsRef = useRef(new Set<number>());
  const incrementalInFlightRef = useRef(false);
  const incrementalQueuedRef = useRef(false);
  useEffect(() => {
    const onMediaPlay = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: number | null }>).detail;
      const id = detail?.id;
      activeMediaIdRef.current = typeof id === 'number' && Number.isFinite(id) ? id : null;
      // A deliberate tap on another player cancels any pending autoplay target
      // that has not started loading/playing yet.
      setAutoPlayMediaId(current => current === id ? current : null);
    };
    window.addEventListener('qz-chat-media-play', onMediaPlay);
    return () => window.removeEventListener('qz-chat-media-play', onMediaPlay);
  }, []);
  useEffect(() => {
    setAutoPlayMediaId(null);
    activeMediaIdRef.current = null;
    setVoiceDraft(null);
    setRecordCancelProgress(0);
    if (recorderRef.current || recordStartPendingRef.current) cancelRecording();
  }, [cid]);
  const [loadingMsgs, setLoadingMsgs] = useState(true);
  const showMsgsSkeleton = useDelayedLoading(loadingMsgs);
  const [text, setText] = useState('');
  const [effectsPickerOpen, setEffectsPickerOpen] = useState(false);
  const [effectsPickerSelection, setEffectsPickerSelection] = useState<ChatBubbleEffect | null>(null);
  const [effectsPickerMode, setEffectsPickerMode] = useState<'text' | 'attachment'>('text');
  const [pendingAttachmentEffect, setPendingAttachmentEffect] = useState<ChatBubbleEffect | null>(null);
  const [activeScreenEffect, setActiveScreenEffect] = useState<{ kind: ScreenEffectKind; messageId: string; replay: number } | null>(null);
  const screenEffectReplayRef = useRef(0);
  const sendHoldTimerRef = useRef<number | null>(null);
  const sendHoldTriggeredRef = useRef(false);
  const attachmentHoldTriggeredRef = useRef(false);
  // 输入框是否聚焦：只决定底部语音光晕亮不亮，不改任何发送逻辑。
  const [inputFocused, setInputFocused] = useState(false);
  // 格式栏：输入框里有选中的文字才出现（长按选中、拖蓝柄都算）。
  // composerSelRef 随时记着最新选区——点「链接」「创建@」会弹站内框、输入框失焦，
  // 但选区还在，回来照样能往选区里贴。
  const [composerSel, setComposerSel] = useState<{ start: number; end: number } | null>(null);
  const composerSelRef = useRef<{ start: number; end: number } | null>(null);
  // 格式栏钉住：点输入框里的 B 按钮打开后一直开着，不用选中文字也能按；
  // 没钉住时只有选中文字才出栏。发完消息收起来，录音时不显示（在栏的渲染处判断）。
  const [formatPanelPinned, setFormatPanelPinned] = useState(false);
  const [formatMoreOpen, setFormatMoreOpen] = useState(false);
  const showFormatPanel = !!composerSel || formatPanelPinned;
  // 「纯文本」可点条件：有选区时选区里有标记可拆；没选区时整段草稿
  // 有标记可拆（点按清整段）。旧口径只看有没有选区，钉住格式栏后
  // 没选区就灰掉，用户看着像坏了。
  const plainClearable = composerSel
    ? unwrapRichText(text.slice(composerSel.start, composerSel.end)) !== text.slice(composerSel.start, composerSel.end)
    : unwrapRichText(text) !== text;
  // 贴完格式后要恢复的选区（setText 是异步的，靠这个 effect 在渲染完再拨回去）。
  const pendingSelRef = useRef<{ start: number; end: number } | null>(null);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [outbox, setOutbox] = useState<OutboxEntry[]>([]);
  const outboxRef = useRef(outbox);
  outboxRef.current = outbox;
  const outboxSeqRef = useRef(0);
  const swappedIdsRef = useRef<Set<number>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [upPct, setUpPct] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordCancelProgress, setRecordCancelProgress] = useState(0);
  const [voiceDraft, setVoiceDraft] = useState<{ blob: Blob; durationMs: number } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);
  const recordingConversationIdRef = useRef<number | null>(null);
  const recordStartedAtMsRef = useRef<number | null>(null);
  const recordStartPendingRef = useRef(false);
  const cancelRecordingRef = useRef(false);
  const voicePointerRef = useRef<{ pointerId: number; startX: number; cancelled: boolean; released: boolean } | null>(null);
  const micPointerHandledRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const gifRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const attachmentButtonRef = useRef<HTMLButtonElement>(null);
  const attachmentTrayRef = useRef<HTMLDivElement>(null);
  const { startCall, busy: callBusy } = useCall();
  const { joinGroupCall, watchConversation, activeConversationId, activeParticipantCount, currentConversationId, busy: groupCallBusy } = useGroupCall();
  // 群语音：打开群聊时订阅该群的通话状态（有人在聊时资料页显示“进行中”）；切走时取消订阅。
  useEffect(() => {
    if (isGroup && cid) {
      watchConversation(Number(cid));
      return () => watchConversation(null);
    }
    watchConversation(null);
  }, [cid, isGroup, watchConversation]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  // 点9：本会话置顶/免打扰状态（进页取一次，切换走 RPC 乐观更新+失败回滚）。
  const [conversationPinned, setConversationPinned] = useState(false);
  const [conversationMuted, setConversationMuted] = useState(false);
  const prefPendingRef = useRef(false);
  useEffect(() => {
    if (!cid || !me) return;
    let alive = true;
    void (async () => {
      const { data, error } = isGroup
        ? await supabase.rpc('my_group_conversations')
        : await supabase.rpc('my_conversations');
      if (!alive || error) return;
      const found = ((data ?? []) as Array<{ conversation_id: number; pinned_at: string | null; muted: boolean }>)
        .find(item => Number(item.conversation_id) === Number(cid));
      if (!found) return;
      setConversationPinned(Boolean(found.pinned_at));
      setConversationMuted(Boolean(found.muted));
    })();
    return () => { alive = false; };
  }, [cid, isGroup, me]);
  const toggleConversationPreference = async (field: 'pin' | 'mute') => {
    if (!cid || prefPendingRef.current) return;
    prefPendingRef.current = true;
    const next = field === 'pin' ? !conversationPinned : !conversationMuted;
    if (field === 'pin') setConversationPinned(next); else setConversationMuted(next);
    const { error } = field === 'pin'
      ? await supabase.rpc('set_conversation_pin', { p_conversation_id: Number(cid), p_pinned: next })
      : await supabase.rpc('set_conversation_mute', { p_conversation_id: Number(cid), p_muted: next });
    if (error) {
      if (field === 'pin') setConversationPinned(!next); else setConversationMuted(!next);
      toast.error('操作失败，请检查网络后重试。');
    }
    prefPendingRef.current = false;
  };
  // 点10：会话内搜索（防抖+序号守卫，结果点按复用 jumpToMessage）。
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [messageSearchQuery, setMessageSearchQuery] = useState('');
  const [messageSearchResults, setMessageSearchResults] = useState<Array<{ message_id: number; body: string; sender_id: string; created_at: string }>>([]);
  const [messageSearchLoading, setMessageSearchLoading] = useState(false);
  const [messageSearchError, setMessageSearchError] = useState(false);
  const messageSearchRequestIdRef = useRef(0);
  const messageSearchInputRef = useRef<HTMLInputElement>(null);
  const closeMessageSearch = () => {
    messageSearchRequestIdRef.current += 1;
    setShowMessageSearch(false);
    setMessageSearchLoading(false);
  };
  async function runMessageSearch(query: string, presetRequestId?: number) {
    if (!cid) return;
    const requestId = presetRequestId ?? ++messageSearchRequestIdRef.current;
    setMessageSearchLoading(true);
    setMessageSearchError(false);
    const { data, error } = await supabase.rpc('search_conversation_messages', {
      p_conversation_id: Number(cid),
      p_query: query,
      p_limit: 30,
    });
    if (requestId !== messageSearchRequestIdRef.current) return;
    if (error) {
      console.error('search conversation messages failed', error);
      setMessageSearchError(true);
      setMessageSearchResults([]);
      setMessageSearchLoading(false);
      return;
    }
    setMessageSearchResults((data ?? []) as Array<{ message_id: number; body: string; sender_id: string; created_at: string }>);
    setMessageSearchLoading(false);
  }
  useEffect(() => {
    if (!showMessageSearch) return;
    const frame = requestAnimationFrame(() => messageSearchInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [showMessageSearch]);
  useEffect(() => {
    if (!showMessageSearch) return;
    const query = messageSearchQuery.trim();
    if (!query) {
      messageSearchRequestIdRef.current += 1;
      setMessageSearchResults([]);
      setMessageSearchLoading(false);
      setMessageSearchError(false);
      return;
    }
    // 输入一变就进「搜索中」并让旧请求失效，防抖只延迟发请求，
    // 避免防抖窗口里闪现「没有找到相关消息」。
    const requestId = ++messageSearchRequestIdRef.current;
    setMessageSearchLoading(true);
    setMessageSearchError(false);
    const timer = window.setTimeout(() => { void runMessageSearch(query, requestId); }, 300);
    return () => window.clearTimeout(timer);
  }, [messageSearchQuery, showMessageSearch, cid]);
  const searchSenderName = (senderId: string) => {
    if (senderId === me) return '我';
    if (isGroup) {
      const member = groupMembers.find(item => item.id === senderId);
      return member?.display_name ?? member?.username ?? '成员';
    }
    return name;
  };
  const searchSummary = (body: string, query: string) => {
    // 隐形墨水在搜索摘要里只露占位符，原文不进摘要（审计 R3）。
    if (getChatBubbleEffect(body) === 'invisible-ink') return '•••';
    const plain = stripRichText(stripChatBubbleEffect(body)).replace(/\s+/g, ' ').trim();
    const keyword = query.trim().toLocaleLowerCase();
    const index = keyword ? plain.toLocaleLowerCase().indexOf(keyword) : -1;
    if (index < 0) return plain.length > 90 ? plain.slice(0, 90) + '…' : plain;
    const start = Math.max(0, index - 24);
    const slice = plain.slice(start, start + 90);
    return (start > 0 ? '…' : '') + slice + (start + 90 < plain.length ? '…' : '');
  };
  const renderSearchHighlight = (text: string, query: string) => {
    const keyword = query.trim();
    if (!keyword) return text;
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
    return parts.map((part, index) => (
      part.toLocaleLowerCase() === keyword.toLocaleLowerCase()
        ? <mark key={index} className="im-search-mark">{part}</mark>
        : part
    ));
  };
  const [disappearingMode, setDisappearingMode] = useState<DisappearingMode>('off');
  const [disappearingSeconds, setDisappearingSeconds] = useState<number | null>(null);
  const [showCustomDuration, setShowCustomDuration] = useState(false);
  const [modeSaving, setModeSaving] = useState(false);
  // 消失动画（Telegram 式）：消息到期先淡出缩小，再把整行高度收到 0，
  // 下面的消息随正常流回流滑上来；减动效时直接移除。
  // 两个时长要和 Chat.polish.core.css 里的 .im-msg-vanishing 过渡（.26s）保持一致。
  const VANISH_FADE_MS = 260;
  const VANISH_COLLAPSE_MS = 220;
  const [vanishingIds, setVanishingIds] = useState<ReadonlySet<number>>(new Set());
  const vanishingIdsRef = useRef<ReadonlySet<number>>(new Set());
  const sharedMediaRef = useRef<HTMLElement | null>(null);
  const [showStickers, setShowStickers] = useState(false);
  const [showStickerEmojis, setShowStickerEmojis] = useState(false);
  const [chatBackground, setChatBackground] = useState('default');
  const [backgroundSaving, setBackgroundSaving] = useState(false);
  const [typingMembers, setTypingMembers] = useState<Record<string, string>>({});
  const typingTimersRef = useRef<Map<string, number>>(new Map());
  const typingContextRef = useRef({ isGroup, name, groupMembers });
  useEffect(() => {
    typingContextRef.current = { isGroup, name, groupMembers };
  }, [isGroup, name, groupMembers]);
  const [actionFor, setActionFor] = useState<number | null>(null);
  const [tapbackAnchor, setTapbackAnchor] = useState<TapbackAnchor | null>(null);
  const [forwardingMessageId, setForwardingMessageId] = useState<number | null>(null);
  const [forwardTargets, setForwardTargets] = useState<ForwardDestination[]>([]);
  const [forwardSearch, setForwardSearch] = useState('');
  const [selectedForwardIds, setSelectedForwardIds] = useState<number[]>([]);
  const [forwardTargetsLoading, setForwardTargetsLoading] = useState(false);
  const [forwardBusy, setForwardBusy] = useState(false);
  const [forwardProgress, setForwardProgress] = useState('');
  const backgroundFileRef = useRef<HTMLInputElement>(null);
  const wallpaperSectionRef = useRef<HTMLElement | null>(null);
  // 我的头像（只换自己的）：复用个人中心同一套 AvatarCropper + avatars 桶。
  const [myAvatarPath, setMyAvatarPath] = useState<string | null>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const myAvatarFileRef = useRef<HTMLInputElement>(null);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const messageTouchRef = useRef<{
    messageId: number;
    element: HTMLElement;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    mode: 'pending' | 'swipe' | 'scroll' | 'blocked';
    canSwipe: boolean;
    canLongPress: boolean;
    mine: boolean;
  } | null>(null);
  const typingReadyRef = useRef(false);
  const typingActiveRef = useRef(false);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [reactions, setReactions] = useState<ChatReaction[]>([]);
  const reactionsRef = useRef(reactions);
  reactionsRef.current = reactions;
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [otherLastReadMessageId, setOtherLastReadMessageId] = useState<number | null>(null);
  const [groupReadMemberCount, setGroupReadMemberCount] = useState(0);
  const firstRef = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const loadSequenceRef = useRef(0);
  const backgroundPath = chatBackground.startsWith('image:') ? chatBackground.slice(6) : null;
  const { thumbUrl: peerAvatarThumbUrl, fullUrl: peerAvatarFullUrl } = useThumbSignedUrl('avatars', peer?.avatar_path, '128');
  const peerAvatarUrl = peerAvatarThumbUrl ?? peerAvatarFullUrl;
  const { thumbUrl: myAvatarThumbUrl, fullUrl: myAvatarFullUrl } = useThumbSignedUrl('avatars', myAvatarPath, '128');
  const myAvatarUrl = myAvatarThumbUrl ?? myAvatarFullUrl;
  const sharedImageMessages = useMemo(
    () => msgs.filter(message => !message.deleted_at && stripChatBubbleEffect(message.body).startsWith('[[im-image:')),
    [msgs],
  );
  // 「创建@」的候选人：群聊是全体成员（除掉自己），1:1 只有对方。
  const mentionOptions = useMemo(() => {
    const members = isGroup
      ? groupMembers.filter(member => member.id !== me)
      : peer ? [{ id: peer.id, username: peer.username, display_name: peer.display_name }] : [];
    return members.map(member => ({ value: member.id, label: member.display_name ?? member.username }));
  }, [isGroup, groupMembers, peer, me]);
  // 工单 #55 第 10 批 496：输入框打 @ 的候选人（群成员除自己 + 全体成员）。
  // 与格式栏「创建@」的 @[名字](id) 不同：这里插的是纯文本 @用户名 + 空格，
  // 只有这种写法后端解析才认、被 @ 的人才收到提醒。
  const mentionCandidates = useMemo(() => {
    if (!isGroup || !mentionPicker) return [];
    const query = mentionPicker.query.trim().toLowerCase();
    const members = groupMembers
      .filter(member => member.id !== me)
      .filter(member => !query
        || member.username.toLowerCase().includes(query)
        || (member.display_name ?? '').toLowerCase().includes(query));
    const list: Array<{ key: string; label: string; username: string }> = [];
    if (!query || '全体成员'.includes(query) || 'all'.includes(query)) {
      list.push({ key: 'all', label: '全体成员', username: '全体成员' });
    }
    members.slice(0, 8).forEach(member => list.push({
      key: member.id,
      label: member.display_name ?? member.username,
      username: member.username,
    }));
    return list;
  }, [isGroup, groupMembers, me, mentionPicker]);
  function applyMentionCandidate(candidate: { username: string }) {
    if (!mentionPicker) return;
    const cursor = readComposerRange()?.end ?? text.length;
    const next = insertAtMention(text, mentionPicker.start, cursor, candidate.username);
    setText(next.text);
    notifyTyping(next.text);
    pendingSelRef.current = { start: next.cursor, end: next.cursor };
    setMentionPicker(null);
    setMentionPickerIndex(0);
    inputRef.current?.focus({ preventScroll: true });
  }
  const sharedFileMessages = useMemo(
    () => msgs.filter(message => !message.deleted_at && stripChatBubbleEffect(message.body).startsWith('[[im-file:')),
    [msgs],
  );
  const sharedAudioMessages = useMemo(
    () => msgs.filter(message => !message.deleted_at && stripChatBubbleEffect(message.body).startsWith('[[im-audio:')),
    [msgs],
  );
  const sharedVideoMessages = useMemo(
    () => msgs.filter(message => !message.deleted_at && stripChatBubbleEffect(message.body).startsWith('[[im-video:')),
    [msgs],
  );
  const sharedLinkItems = useMemo(() => msgs.flatMap(message => {
    if (message.deleted_at) return [];
    const body = stripChatBubbleEffect(message.body);
    if (body.startsWith('[[')) return [];
    const urls = body.match(/https?:\/\/[^\s<>"']+/g) ?? [];
    return urls.map((url, index) => ({ key: message.id + '-' + index, url }));
  }), [msgs]);
  const sharedMediaCount = sharedImageMessages.length + sharedFileMessages.length + sharedAudioMessages.length + sharedVideoMessages.length + sharedLinkItems.length;

  // chatscope 渲染骨架（2026-12-06 重做）：MessageList 正常流排版，
  // 不再用虚拟列表估算行高（估错即气泡重叠，是本次重做的根因）。
  // 滚动容器是 MessageList 内部的 PerfectScrollbar 元素（带
  // data-cs-message-list），feedRef 指向它供顶栏收缩/贴底判定读取。
  const feedRef = useRef<HTMLElement | null>(null);
  const listWrapRef = useRef<HTMLDivElement | null>(null);
  // MessageList 的命令式句柄只有 scrollToBottom；其类型声明把 ref 写成
  // HTMLDivElement，这里按句柄真实形状收窄后在挂载处断言。
  const messageListRef = useRef<{ scrollToBottom: (behavior?: ScrollBehavior) => void } | null>(null);
  useEffect(() => {
    feedRef.current = listWrapRef.current?.querySelector<HTMLElement>('[data-cs-message-list]') ?? null;
  }, []);
  // 按消息 id 定位行节点（Message 的 section 带 data-message-id）：
  // 消失动画、菜单坐标重算、引用跳转都走这里，不再维护行 ref 表。
  const findMessageEl = useCallback((messageId: number) => (
    listWrapRef.current?.querySelector<HTMLElement>(`[data-message-id="${messageId}"]`) ?? null
  ), []);
  const findBubbleEl = useCallback((messageId: number) => (
    findMessageEl(messageId)?.querySelector<HTMLElement>('.im-bubble') ?? null
  ), [findMessageEl]);
  // 新消息只保留一个透明度淡入（不做位移/缩放，避免影响行高测量与滚动锚点）。
  const prevMsgsLenRef = useRef(0);
  const [freshId, setFreshId] = useState<number | null>(null);

  useEffect(() => {
    prevMsgsLenRef.current = 0;
    const activeTouch = messageTouchRef.current;
    if (activeTouch) {
      activeTouch.element.classList.remove('im-swipe-active');
      activeTouch.element.style.transform = '';
      activeTouch.element.style.removeProperty('--im-swipe-progress');
    }
    messageTouchRef.current = null;
    if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
    longPressTriggeredRef.current = false;
    setFreshId(null);
    setActiveScreenEffect(null);
    setEffectsPickerOpen(false);
    setEffectsPickerSelection(null);
    setPendingAttachmentEffect(null);
  }, [cid]);
  const stickToBottomRef = useRef(true);
  const scrollToBottomRef = useRef<((behavior?: ScrollBehavior) => void) | null>(null);
  // A2/A3/A4：分页游标、增量水位、未读新消息计数与顶栏收缩状态。
  const [pendingNewCount, setPendingNewCount] = useState(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const composerRef = useRef<HTMLFormElement | null>(null);
  const contextSheetRef = useRef<HTMLElement | null>(null);
  // 点2：角标计数统一入口，Ref 守卫避免 onScroll 高频重复清零。
  const pendingNewCountRef = useRef(0);
  const updatePendingNewCount = useCallback((updater: (current: number) => number) => {
    setPendingNewCount(current => {
      const next = Math.max(0, updater(current));
      pendingNewCountRef.current = next;
      return next;
    });
  }, []);
  const clearPendingNewCount = useCallback(() => {
    if (pendingNewCountRef.current !== 0) updatePendingNewCount(() => 0);
  }, [updatePendingNewCount]);
  const [headerCompact, setHeaderCompact] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const hasMoreOlderRef = useRef(hasMoreOlder);
  hasMoreOlderRef.current = hasMoreOlder;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const [wallpaperTone, setWallpaperTone] = useState<'light' | 'dark'>('light');
  const [forceLightBubbles, setForceLightBubbles] = useState<boolean>(() => {
    try { return localStorage.getItem('qz-chat-force-light-bubbles') === '1'; } catch { return false; }
  });
  const loadingOlderRef = useRef(false);
  const oldestCursorRef = useRef<{ created_at: string; id: number } | null>(null);
  const watermarkRef = useRef<{ created_at: string; id: number } | null>(null);
  const channelJoinedRef = useRef(false);
  const membersRef = useRef<Array<{ profile_id: string; last_receipt_message_id: number | null }>>([]);
  const markReadTimerRef = useRef<number | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const headerCompactRef = useRef(false);
  const headerExpandTimerRef = useRef<number | null>(null);
  const headerLastToggleAtRef = useRef(0);
  const [capsuleMounted, setCapsuleMounted] = useState(false);
  const groupAvatarUrls = useThumbSignedUrls('avatars', groupMembers.map(member => member.avatar_path), '128');
  const groupAvatarUrlById = useMemo(() => {
    const map = new Map<string, string>();
    groupMembers.forEach(member => {
      const entry = member.avatar_path ? groupAvatarUrls[member.avatar_path] : undefined;
      const url = entry?.thumb ?? entry?.full;
      if (url) map.set(member.id, url);
    });
    return map;
  }, [groupMembers, groupAvatarUrls]);
  // 渲染期 O(n²) 查找改为 O(1)：回复父消息与每条消息的回应分组各建一次索引。
  const msgsById = useMemo(() => new Map(msgs.map(m => [m.id, m])), [msgs]);
  const reactionsByMessage = useMemo(() => {
    const map = new Map<number, Array<{ reaction: string; items: ChatReaction[] }>>();
    for (const item of reactions) {
      let groups = map.get(item.message_id);
      if (!groups) {
        groups = IMESSAGE_TAPBACKS.map(({ reaction }) => ({ reaction, items: [] as ChatReaction[] }));
        map.set(item.message_id, groups);
      }
      groups.find(group => group.reaction === item.reaction)?.items.push(item);
    }
    for (const [id, groups] of map) map.set(id, groups.filter(group => group.items.length > 0));
    return map;
  }, [reactions]);

  // 消息是否移除只看这条消息自己的 expires_at，不依赖会话当前开关状态。
  // 关闭自动消失后，已经开始倒计时的消息仍会按原定时间消失。
  function finishVanish(ids: number[]) {
    const expiredIds = new Set(
      msgsRef.current
        .filter(message => ids.includes(message.id) && isExpiredMessage(message))
        .map(message => message.id),
    );

    ids.forEach(id => {
      if (expiredIds.has(id)) return;
      const el = findMessageEl(id);
      if (el) {
        el.style.height = '';
        el.style.overflow = '';
        el.style.marginTop = '';
        el.style.marginBottom = '';
        el.style.paddingTop = '';
        el.style.paddingBottom = '';
      }
    });

    if (expiredIds.size > 0) {
      // P2-5：本地只做展示过滤；真正删除只走这一条 RPC 权威链路（幂等，
      // 按 expires_at 删除）。加载时若发现过期行也会调同一次 RPC 补删。
      setMsgs(prev => prev.filter(message => !expiredIds.has(message.id)));
      if (cid) {
        void supabase.rpc('cleanup_expired_messages', { p_conversation_id: Number(cid) })
          .then(({ error: cleanupError }) => {
            if (cleanupError) console.error('cleanup expired messages failed', cleanupError);
          });
      }
    }

    const next = new Set(vanishingIdsRef.current);
    ids.forEach(id => next.delete(id));
    vanishingIdsRef.current = next;
    setVanishingIds(next);
  }

  function startVanish(ids: number[]) {
    const next = new Set([...vanishingIdsRef.current, ...ids]);
    vanishingIdsRef.current = next;
    setVanishingIds(next);
    const fadeMs = reduceMotion ? 0 : VANISH_FADE_MS;
    const collapseMs = reduceMotion ? 0 : VANISH_COLLAPSE_MS;
    window.setTimeout(() => {
      const els = ids
        .map(id => findMessageEl(id))
        .filter((el): el is HTMLElement => Boolean(el));
      if (collapseMs === 0) {
        finishVanish(ids);
        return;
      }
      // 收起高度：正常流里直接写行高+上下边距，下面的消息随回流顺滑
      // 上滑；内容已淡出，收起时只剩空白高度在缩。
      const startBoxes = new Map(els.map(el => {
        const style = getComputedStyle(el);
        return [el, {
          height: el.offsetHeight,
          marginTop: Number.parseFloat(style.marginTop) || 0,
          marginBottom: Number.parseFloat(style.marginBottom) || 0,
          paddingTop: Number.parseFloat(style.paddingTop) || 0,
          paddingBottom: Number.parseFloat(style.paddingBottom) || 0,
        }];
      }));
      els.forEach(el => { el.style.overflow = 'hidden'; });
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / collapseMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        els.forEach(el => {
          const box = startBoxes.get(el);
          if (!box) return;
          const rest = 1 - eased;
          el.style.height = Math.max(0, box.height * rest) + 'px';
          el.style.marginTop = Math.max(0, box.marginTop * rest) + 'px';
          el.style.marginBottom = Math.max(0, box.marginBottom * rest) + 'px';
          el.style.paddingTop = Math.max(0, box.paddingTop * rest) + 'px';
          el.style.paddingBottom = Math.max(0, box.paddingBottom * rest) + 'px';
        });
        if (progress < 1) {
          requestAnimationFrame(tick);
        } else {
          // 最后一帧把高度写死到 0，避免收尾帧的残值留一条细缝。
          els.forEach(el => { el.style.height = '0px'; });
          finishVanish(ids);
        }
      };
      requestAnimationFrame(tick);
    }, fadeMs);
  }

  // 消失动画只根据单条消息自己的 expires_at 工作。
  // 即使会话开关后来被关闭，已经进入倒计时的消息也不会被取消。
  useEffect(() => {
    const now = Date.now();
    const upcoming = msgs.filter(m => m.expires_at
      && new Date(m.expires_at as string).getTime() > now
      && !vanishingIds.has(m.id));
    if (!upcoming.length) return;
    const nextAt = Math.min(...upcoming.map(m => new Date(m.expires_at as string).getTime()));
    const timer = window.setTimeout(() => {
      const expiredIds = msgs
        .filter(m => m.expires_at && new Date(m.expires_at as string).getTime() <= Date.now())
        .map(m => m.id)
        .filter(id => !vanishingIdsRef.current.has(id));
      if (expiredIds.length) startVanish(expiredIds);
    }, Math.max(0, nextAt - now));
    return () => window.clearTimeout(timer);
  }, [msgs, vanishingIds]);

  // 点4：高度只认 VisualViewport 一个来源（--im-viewport-height 由 CSS 消费）；
  // rAF 合并高频事件；键盘开合时仅贴底补位，上翻阅读不接管滚动。
  useEffect(() => {
    const viewport = window.visualViewport;
    let rafId = 0;
    let previousKeyboardOpen = false;
    const updateHeight = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const visualHeight = viewport?.height ?? window.innerHeight;
        const keyboard = window.innerHeight - visualHeight > 120;
        pageRef.current?.style.setProperty('--im-viewport-height', Math.round(visualHeight) + 'px');
        setKeyboardOpen(current => (current === keyboard ? current : keyboard));
        if (previousKeyboardOpen !== keyboard) {
          previousKeyboardOpen = keyboard;
          if (stickToBottomRef.current) {
            requestAnimationFrame(() => {
              if (stickToBottomRef.current) scrollToBottomRef.current?.('auto');
            });
          }
        }
      });
    };
    updateHeight();
    viewport?.addEventListener('resize', updateHeight);
    viewport?.addEventListener('scroll', updateHeight);
    window.addEventListener('resize', updateHeight);
    window.addEventListener('orientationchange', updateHeight);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      viewport?.removeEventListener('resize', updateHeight);
      viewport?.removeEventListener('scroll', updateHeight);
      window.removeEventListener('resize', updateHeight);
      window.removeEventListener('orientationchange', updateHeight);
    };
  }, []);

  // Leaving the chat must release microphone resources immediately.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelRecordingRef.current = true;
      recordStartPendingRef.current = false;
      recordStartedAtMsRef.current = null;
      if (recordingStartedAtRef.current !== null) {
        emitVoiceRecordingIslandEvent(
          'stop',
          recordingStartedAtRef.current,
          recordingConversationIdRef.current ?? Number(cid),
        );
        recordingStartedAtRef.current = null;
        recordingConversationIdRef.current = null;
      }
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch { /* Tracks are stopped below. */ }
        }
        recorderRef.current = null;
      }
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    };
  }, []);

  // 通话中录音互斥（灵动岛批次 1）：岛侧检测到通话活动时会派发 blocked 事件，
  // 这里真正停掉录音（岛侧已给出「通话中无法录音」条幅提示）。
  useEffect(() => {
    const onRecordingBlocked = () => {
      cancelRecordingRef.current = true;
      recordStartPendingRef.current = false;
      recordStartedAtMsRef.current = null;
      recordingStartedAtRef.current = null;
      recordingConversationIdRef.current = null;
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch { /* Tracks are stopped below. */ }
        }
        recorderRef.current = null;
      }
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      setRecording(false);
    };
    window.addEventListener('qz-island-voice-recording-blocked', onRecordingBlocked);
    return () => window.removeEventListener('qz-island-voice-recording-blocked', onRecordingBlocked);
  }, []);

  // A3/A4 数据层：首屏游标分页（最近 50 条）+ Realtime 定向合并 + 断线增量兜底。
  // 不再全量 select、不再整表重拉、不再 12 秒轮询。
  const PAGE_SIZE = 50;
  type MsgCursor = { created_at: string; id: number };
  const cursorOf = (message: ChatMessage): MsgCursor => ({ created_at: message.created_at, id: message.id });
  const compareMsgs = (a: ChatMessage, b: ChatMessage) =>
    a.created_at === b.created_at ? a.id - b.id : (a.created_at < b.created_at ? -1 : 1);

  function refreshCursors(list: ChatMessage[]) {
    if (!list.length) { oldestCursorRef.current = null; watermarkRef.current = null; return; }
    oldestCursorRef.current = cursorOf(list[0]);
    watermarkRef.current = cursorOf(list[list.length - 1]);
  }

  function mergeMessages(incoming: ChatMessage[]) {
    // 点3：只合并当前会话的消息，旧会话的异步结果一律丢弃。
    const conversationId = Number(cidRef.current);
    const valid = incoming.filter(message => message.conversation_id === conversationId);
    if (!valid.length) return;
    setMsgs(prev => {
      const byId = new Map(prev
        .filter(message => message.conversation_id === conversationId)
        .map(message => [message.id, message]));
      for (const message of valid) byId.set(message.id, message);
      const merged = [...byId.values()]
        .filter(message => !isExpiredMessage(message) || vanishingIdsRef.current.has(message.id))
        .sort(compareMsgs);
      refreshCursors(merged);
      // 主线同步：合并结果与现列表逐字段一致时复用旧引用，避免无谓重渲染。
      return areChatMessagesUnchanged(prev, merged) ? prev : merged;
    });
  }

  function removeMessageById(id: number) {
    setMsgs(prev => {
      const next = prev.filter(message => message.id !== id);
      refreshCursors(next);
      return next;
    });
    setReactions(prev => prev.filter(item => item.message_id !== id));
  }

  async function fetchReactionsFor(ids: number[]) {
    if (!ids.length) return;
    const { data: reactionRows, error: reactionError } = await supabase
      .from('message_reactions').select('message_id,profile_id,reaction,created_at')
      .in('message_id', ids);
    if (reactionError) return;
    const idSet = new Set(ids);
    setReactions(prev => {
      const next = [
        ...prev.filter(item => !idSet.has(item.message_id)),
        ...((reactionRows ?? []) as ChatReaction[]),
      ];
      return areChatReactionsUnchanged(prev, next) ? prev : next;
    });
  }

  // 主线同步：断线期间的兜底刷新——只拉已加载消息的 reactions，不整表重拉。
  async function refreshReactions() {
    const currentMessages = msgsRef.current;
    if (!currentMessages.length) {
      setReactions(previous => previous.length ? [] : previous);
      return;
    }
    const { data, error: reactionRefreshError } = await supabase
      .from('message_reactions')
      .select('message_id,profile_id,reaction,created_at')
      .in('message_id', currentMessages.map(message => message.id));
    if (reactionRefreshError) return;
    const nextReactions = (data ?? []) as ChatReaction[];
    setReactions(previous => areChatReactionsUnchanged(previous, nextReactions) ? previous : nextReactions);
  }

  // 点3：消息补载后，把期间攒下的未加载 reaction 事件按库里现状态刷新一遍。
  async function drainPendingReactions(loadedIds: number[]) {
    const pending = loadedIds.filter(id => pendingReactionIdsRef.current.has(id));
    if (!pending.length) return;
    pending.forEach(id => pendingReactionIdsRef.current.delete(id));
    await fetchReactionsFor(pending);
  }

  function recomputeReceipts(members: Array<{ profile_id: string; last_receipt_message_id: number | null }>) {
    membersRef.current = members;
    const group = isGroupRef.current;
    const otherMembers = members.filter(member => member.profile_id !== me);
    const otherMember = group ? null : otherMembers[0];
    setOtherLastReadMessageId(otherMember?.last_receipt_message_id ?? null);
    const latestOutgoingId = [...msgsRef.current].reverse().find(message => message.sender_id === me)?.id ?? null;
    const readMemberCount = group && latestOutgoingId !== null
      ? otherMembers.filter(member => Number(member.last_receipt_message_id ?? 0) >= latestOutgoingId).length
      : 0;
    setGroupReadMemberCount(readMemberCount);
  }
  // 群聊判定（isGroup）、回执成员表、消息列表是三条异步线：loadMeta
  // 可能赶在 isGroup 落定前用单聊口径算回执，也可能赶在消息落定前
  // 算（msgsRef 还空、群已读人数停在 0）。isGroup 或消息任一落定后
  // 都按已缓存的成员表重算一次，不等下一次成员事件。
  useEffect(() => {
    if (membersRef.current.length) recomputeReceipts(membersRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGroup, msgs]);

  function markReadSoon() {
    if (!cid || document.visibilityState !== 'visible') return;
    if (markReadTimerRef.current !== null) window.clearTimeout(markReadTimerRef.current);
    markReadTimerRef.current = window.setTimeout(() => {
      markReadTimerRef.current = null;
      // 关开关时仍要调 RPC：服务端只清调用者未读、不写回执位；跳过调用会把
      // 未读角标一起冻住（与设置页“关闭发送回执不会影响收件箱未读计数”冲突）。
      // p_send_receipt 用本地最新偏好，堵住“关开关后立即打开聊天、云端还没
      // 同步”的竞态；服务端再与库里存的开关做 AND，任一为 false 都不发回执。
      void supabase.rpc('mark_conversation_read', {
        p_conversation_id: Number(cid),
        p_send_receipt: userPreferencesRef.current.chat.sendReadReceipts,
      })
        .then(({ error: readError }) => { if (readError) console.error('mark conversation read failed', readError); });
    }, 400);
  }

  // 工单 #55 第 10 批 495：逐条已读回执。水位式回执（mark_conversation_read）
  // 一字不动；这里额外按条记：最新一条他人消息标已读、自己最近 10 条取
  // 已读数。mark_room_message_read 对自己的消息不写行、只返回人数；关掉
  // 「发送已读回执」时服务端不写行、人数不涨（与水位口径一致）。窗口不可
  // 见时不标（与 markReadSoon 同款门），失败静默，不挡聊天。
  function refreshRoomReadCounts() {
    if (!isGroupRef.current || !cid || document.visibilityState !== 'visible') return;
    const list = msgsRef.current.filter(message => !message.deleted_at);
    if (list.length === 0) return;
    const latest = list[list.length - 1];
    const ownIds = list.filter(message => message.sender_id === me).slice(-10).map(message => message.id);
    const targets = new Set<number>(ownIds);
    if (latest && latest.sender_id !== me) targets.add(latest.id);
    const pending = [...targets].filter(id => !roomReadFetchedRef.current.has(id));
    if (pending.length === 0) return;
    pending.forEach(id => roomReadFetchedRef.current.add(id));
    void Promise.all(pending.map(async id => {
      const { data, error } = await supabase.rpc('mark_room_message_read', { p_message_id: id });
      return { id, count: !error && typeof data === 'number' ? data : null };
    })).then(results => {
      const next: Record<number, number> = {};
      results.forEach(({ id, count }) => { if (count !== null) next[id] = count; });
      if (Object.keys(next).length > 0) setRoomReadCounts(prev => ({ ...prev, ...next }));
    });
  }
  function scheduleRoomReadRefresh() {
    if (roomReadRefreshTimerRef.current !== null) window.clearTimeout(roomReadRefreshTimerRef.current);
    roomReadRefreshTimerRef.current = window.setTimeout(() => {
      roomReadRefreshTimerRef.current = null;
      refreshRoomReadCounts();
    }, 600);
  }

  async function loadMeta(conversationId: number, requestId: number) {
    const { data: members } = await supabase.from('conversation_members')
      .select('profile_id,last_receipt_message_id')
      .eq('conversation_id', conversationId);
    if (requestId !== loadSequenceRef.current) return;
    recomputeReceipts((members ?? []) as Array<{ profile_id: string; last_receipt_message_id: number | null }>);

    const { data: conversationRow } = await supabase.from('conversations').select('disappearing_mode,disappearing_seconds')
      .eq('id', conversationId).maybeSingle();
    if (requestId !== loadSequenceRef.current) return;
    if (conversationRow && isDisappearingMode(conversationRow.disappearing_mode)) {
      setDisappearingMode(conversationRow.disappearing_mode);
      setDisappearingSeconds(typeof conversationRow.disappearing_seconds === 'number' ? conversationRow.disappearing_seconds : null);
    }
    markReadSoon();
  }

  async function loadInitial() {
    const requestId = ++loadSequenceRef.current;
    if (!cid || !Number.isFinite(Number(cid))) { setLoadingMsgs(false); return; }
    const conversationId = Number(cid);
    const { data, error: loadError } = await supabase.from('messages').select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(PAGE_SIZE);
    if (requestId !== loadSequenceRef.current) return;
    if (!data) {
      if (loadError) setError('消息加载失败，请检查网络后重试。');
      setLoadingMsgs(false);
      return;
    }
    const rows = [...(data as ChatMessage[])].reverse();
    const visible = rows.filter(message => !isExpiredMessage(message) || vanishingIdsRef.current.has(message.id));
    setMsgs(visible);
    refreshCursors(visible);
    setHasMoreOlder(rows.length === PAGE_SIZE);
    clearPendingNewCount();
    setError('');
    if (rows.some(message => !message.deleted_at && isExpiredMessage(message))) {
      void supabase.rpc('cleanup_expired_messages', { p_conversation_id: conversationId })
        .then(({ error: cleanupError }) => { if (cleanupError) console.error('cleanup expired messages failed', cleanupError); });
    }
    await fetchReactionsFor(visible.map(message => message.id));
    await drainPendingReactions(visible.map(message => message.id));
    if (requestId !== loadSequenceRef.current) return;
    setLoadingMsgs(false);
    await loadMeta(conversationId, requestId);
    scheduleRoomReadRefresh();
  }

  async function loadOlder() {
    const cursor = oldestCursorRef.current;
    // 首屏滚底完成前不拉更早页：MessageList 挂载时 scrollTop=0 会
    // 触发 onYReachStart，无守卫会白拉一页并扰动首屏落位。
    if (!cid || !cursor || loadingOlderRef.current || !hasMoreOlderRef.current || firstRef.current) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      const { data, error: loadError } = await supabase.from('messages').select(MESSAGE_COLUMNS)
        .eq('conversation_id', Number(cid))
        .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(PAGE_SIZE);
      if (loadError || !data) return;
      const rows = [...(data as ChatMessage[])].reverse();
      setHasMoreOlder(rows.length === PAGE_SIZE);
      if (!rows.length) return;
      // 保锚点（点2）：MessageList 在末条元素不变时按距底距离补偿
      // scrollTop，prepend 后可视消息原地不动，不再手动恢复锚点。
      mergeMessages(rows);
      await fetchReactionsFor(rows.map(message => message.id));
      await drainPendingReactions(rows.map(message => message.id));
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }

  async function loadIncremental() {
    if (!cid || !Number.isFinite(Number(cid))) return;
    // 点3：单飞 + 会话守卫 + 未追平续拉。并发触发只排队一次。
    if (incrementalInFlightRef.current) { incrementalQueuedRef.current = true; return; }
    incrementalInFlightRef.current = true;
    const sequence = loadSequenceRef.current;
    const stillCurrent = () => sequence === loadSequenceRef.current && Number(cidRef.current) === Number(cid);
    try {
      const watermark = watermarkRef.current;
      if (!watermark) { await loadInitial(); return; }
      const conversationId = Number(cid);
      let cursor = watermark;
      let hitRoundLimit = false;
      for (let round = 0; round < 5; round += 1) {
        const { data, error: loadError } = await supabase.from('messages').select(MESSAGE_COLUMNS)
          .eq('conversation_id', conversationId)
          .or(`created_at.gt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.gt.${cursor.id})`)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .limit(200);
        if (!stillCurrent()) return;
        if (loadError || !data || !data.length) break;
        const rows = data as ChatMessage[];
        mergeMessages(rows);
        await fetchReactionsFor(rows.map(message => message.id));
        if (!stillCurrent()) return;
        cursor = cursorOf(rows[rows.length - 1]);
        if (rows.length < 200) break;
        if (round === 4) hitRoundLimit = true;
      }
      if (hitRoundLimit) incrementalQueuedRef.current = true;
      const { data: members } = await supabase.from('conversation_members')
        .select('profile_id,last_receipt_message_id')
        .eq('conversation_id', conversationId);
      if (!stillCurrent()) return;
      if (members) recomputeReceipts(members as Array<{ profile_id: string; last_receipt_message_id: number | null }>);
      if (stickToBottomRef.current) markReadSoon();
      if (stickToBottomRef.current) scheduleRoomReadRefresh();
    } finally {
      incrementalInFlightRef.current = false;
      if (incrementalQueuedRef.current && stillCurrent()) {
        incrementalQueuedRef.current = false;
        queueMicrotask(() => { void loadIncremental(); });
      } else {
        incrementalQueuedRef.current = false;
      }
    }
  }

  async function refreshMessageById(id: number) {
    const { data } = await supabase.from('messages').select(MESSAGE_COLUMNS).eq('id', id).maybeSingle();
    if (data) mergeMessages([data as ChatMessage]);
    else removeMessageById(id);
  }

  function handleRealtimeMessage(payload: { eventType: string; new: unknown; old: unknown }) {
    if (payload.eventType === 'DELETE') {
      const oldId = (payload.old as { id?: number } | null)?.id;
      if (typeof oldId === 'number') removeMessageById(oldId);
      return;
    }
    const row = payload.new as ChatMessage | null;
    if (!row || typeof row.id !== 'number') return;
    const isNew = !msgsRef.current.some(message => message.id === row.id);
    // 窗口外旧消息的 UPDATE（编辑/撤回）不合并：否则会把最旧游标挪走、
    // 在历史里留下一段永远加载不到的缺口（审计 R2）。新消息走 INSERT/增量拉取。
    if (payload.eventType === 'UPDATE' && isNew) return;
    mergeMessages([row]);
    // 点3：角标只由 msgs effect 计数，handler 不再直接 +1，避免双计。
    if (payload.eventType === 'INSERT' && isNew && row.sender_id !== me && stickToBottomRef.current) {
      markReadSoon();
      scheduleRoomReadRefresh();
    }
    if (payload.eventType === 'INSERT' && isNew) void fetchReactionsFor([row.id]);
  }

  useEffect(() => {
    loadInitial();
    // 切会话时复位群聊态，避免上一个群的解散/禁言/已读数串到新会话。
    setGroupVisibility('private');
    setGroupDissolvedAt(null);
    setRoomMuted(false);
    setRoomReadCounts({});
    roomReadFetchedRef.current = new Set();
    setMentionPicker(null);
    setReadersSheet(null);
    let peerLookupActive = true;
    void (async () => {
      const { data: groupRows, error: groupError } = await supabase.rpc('get_group_conversation_details', { p_conversation_id: Number(cid) });
      const group = !groupError && Array.isArray(groupRows) ? groupRows[0] : null;
      if (group) {
        if (!peerLookupActive) return;
        isGroupRef.current = true;
        setIsGroup(true);
        setName(group.group_name ?? loc.state?.name ?? '群聊');
        setGroupRenameValue(group.group_name ?? '');
        setMyGroupRole(parseGroupRole(group.my_role));
        setGroupMembers(Array.isArray(group.members) ? group.members as unknown as Array<{ id: string; username: string; display_name: string | null; avatar_path: string | null; role: string; joined_at: string }> : []);
        setGroupVisibility(typeof group.visibility === 'string' ? group.visibility : 'private');
        setGroupDissolvedAt(typeof group.dissolved_at === 'string' ? group.dissolved_at : null);
        setPeer(null);
        // 群禁言态：读失败就当未禁言，不挡聊天；真禁言时发送 RPC 再拦一次。
        void supabase.rpc('is_room_muted', { p_room_id: Number(cid) }).then(({ data, error }) => {
          if (peerLookupActive && !error && typeof data === 'boolean') setRoomMuted(data);
        });
        return;
      }
      isGroupRef.current = false;
      setIsGroup(false);
      const { data: members } = await supabase.from('conversation_members').select('profile_id').eq('conversation_id', Number(cid));
      const other = ((members ?? []) as Array<{ profile_id: string }>).map(x => x.profile_id).find(x => x !== me);
      if (!other) return;
      const { data: friends } = await supabase.rpc('my_friends');
      const found = ((friends ?? []) as ChatPeer[]).find(item => item.id === other);
      if (peerLookupActive && found) { setPeer(found); setName(found.display_name ?? found.username ?? loc.state?.name ?? '聊天'); }
    })();
    const channel = supabase.channel('chat-' + cid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'conversation_id=eq.' + cid }, (payload) => {
        handleRealtimeMessage(payload as { eventType: string; new: unknown; old: unknown });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: 'conversation_id=eq.' + cid }, (payload) => {
        const row = payload.new as { profile_id?: string; last_receipt_message_id?: number | null } | null;
        if (!row?.profile_id) return;
        // 自己 mark-read 的回声不触发回执重算，避免 Realtime→mark-read→Realtime 循环。
        if ((payload.new as { profile_id?: string } | null)?.profile_id !== me) {
          const next = membersRef.current.some(member => member.profile_id === row.profile_id)
            ? membersRef.current.map(member => member.profile_id === row.profile_id
              ? { ...member, last_receipt_message_id: row.last_receipt_message_id ?? member.last_receipt_message_id }
              : member)
            : [...membersRef.current, { profile_id: row.profile_id, last_receipt_message_id: row.last_receipt_message_id ?? null }];
          recomputeReceipts(next);
        }
      })
      // message_reactions 没有 conversation_id：全局订阅后按已加载消息 id 本地过滤，
      // 只合并单行，不整表重拉。
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (payload) => {
        const loadedIds = new Set(msgsRef.current.map(message => message.id));
        if (payload.eventType === 'DELETE') {
          const old = payload.old as Partial<ChatReaction> | null;
          if (old?.message_id !== undefined && !loadedIds.has(old.message_id)) {
            pendingReactionIdsRef.current.add(old.message_id);
          } else if (old?.message_id !== undefined) {
            setReactions(prev => prev.filter(item => !(item.message_id === old.message_id && item.profile_id === old.profile_id && item.reaction === old.reaction)));
          }
          return;
        }
        const row = payload.new as ChatReaction | null;
        // 点3：未加载消息的 reaction 事件先记下，消息补载后按库里现状态刷新。
        if (!row) return;
        if (!loadedIds.has(row.message_id)) { pendingReactionIdsRef.current.add(row.message_id); return; }
        setReactions(prev => prev.some(item => item.message_id === row.message_id && item.profile_id === row.profile_id && item.reaction === row.reaction)
          ? prev
          : [...prev, row]);
      })
      .subscribe((status, subscribeError) => {
        const joined = status === 'SUBSCRIBED';
        const wasJoined = channelJoinedRef.current;
        channelJoinedRef.current = joined;
        // 断线重连后只拉水位之后的增量，不整表重拉。
        if (joined && !wasJoined && watermarkRef.current) void loadIncremental();
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.error('chat realtime subscription failed', status, subscribeError);
        }
      });
    // 主线同步：Realtime 健康时不轮询；断开时 15 秒兜底拉增量 + reactions。
    const fallback = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!channelJoinedRef.current) {
        void loadIncremental();
        void refreshReactions();
      }
    }, 15000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void loadIncremental();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      peerLookupActive = false;
      window.clearInterval(fallback);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      loadSequenceRef.current += 1;
      channelJoinedRef.current = false;
      if (markReadTimerRef.current !== null) window.clearTimeout(markReadTimerRef.current);
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cid]);

  useEffect(() => {
    let active = true;
    setChatBackground('default');
    if (!cid || !Number.isFinite(Number(cid))) return () => { active = false; };
    supabase.from('conversation_members').select('chat_background')
      .eq('conversation_id', Number(cid)).eq('profile_id', me).maybeSingle()
      .then(({ data }) => {
        if (active) setChatBackground(data?.chat_background ?? 'default');
      });
    return () => { active = false; };
  }, [cid, me]);

  // 我的头像路径（只读自己的，供会话资料里“我的头像”更换入口回显）。
  useEffect(() => {
    let active = true;
    supabase.from('profiles').select('avatar_path').eq('id', me).maybeSingle()
      .then(({ data }) => {
        if (active) setMyAvatarPath(data?.avatar_path ?? null);
      });
    return () => { active = false; };
  }, [me]);

  useEffect(() => {
    if (!cid || !Number.isFinite(Number(cid))) return;
    typingReadyRef.current = false;
    typingActiveRef.current = false;

    const removeTypingMember = (profileId: string) => {
      const timer = typingTimersRef.current.get(profileId);
      if (timer !== undefined) window.clearTimeout(timer);
      typingTimersRef.current.delete(profileId);
      setTypingMembers(current => {
        if (!(profileId in current)) return current;
        const next = { ...current };
        delete next[profileId];
        return next;
      });
    };

    const channel = supabase.channel('chat-typing:' + cid, {
      config: { private: true, broadcast: { ack: false, self: false } },
    }).on('broadcast', { event: 'typing' }, ({ payload }) => {
      const signal = parseChatTypingPayload(payload);
      if (!signal || signal.profileId === me) return;
      const context = typingContextRef.current;
      // Older clients sent only { typing }; retain a short-lived fallback entry for them.
      const senderId = signal.profileId ?? (context.isGroup ? 'legacy-group-member' : 'peer');
      if (!signal.typing) {
        removeTypingMember(senderId);
        return;
      }

      const member = signal.profileId
        ? context.groupMembers.find(item => item.id === signal.profileId)
        : null;
      const label = context.isGroup
        ? (member?.display_name ?? member?.username ?? '群成员')
        : context.name;
      setTypingMembers(current => ({ ...current, [senderId]: label }));

      const existingTimer = typingTimersRef.current.get(senderId);
      if (existingTimer !== undefined) window.clearTimeout(existingTimer);
      const timer = window.setTimeout(() => removeTypingMember(senderId), 2400);
      typingTimersRef.current.set(senderId, timer);
    }).subscribe(status => {
      typingReadyRef.current = status === 'SUBSCRIBED';
    });
    typingChannelRef.current = channel;
    return () => {
      if (typingActiveRef.current && typingReadyRef.current) {
        void channel.send({
          type: 'broadcast',
          event: 'typing',
          payload: { typing: false, profileId: me },
        });
      }
      typingTimersRef.current.forEach(timer => window.clearTimeout(timer));
      typingTimersRef.current.clear();
      if (typingStopTimerRef.current !== null) window.clearTimeout(typingStopTimerRef.current);
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      if (sendHoldTimerRef.current !== null) window.clearTimeout(sendHoldTimerRef.current);
      sendHoldTimerRef.current = null;
      typingStopTimerRef.current = null;
      longPressTimerRef.current = null;
      typingActiveRef.current = false;
      typingReadyRef.current = false;
      typingChannelRef.current = null;
      setTypingMembers({});
      void supabase.removeChannel(channel);
    };
  }, [cid, me]);

  // A2：仅贴底（距底 ≤96px）或自己发送时滚底；上翻读历史时新消息只累计计数，
  // 由黑色圆形↓钮提示，不再把人拽走。
  const prevLastIdRef = useRef<number | null>(null);
  const prevOutboxLenRef = useRef(0);
  // PerfectScrollbar 容器上原生 smooth scrollBy/scrollIntoView 不动
  // （实测），平滑滚动改 rAF 手动推进 scrollTop，用户触摸/滚轮立即取消。
  const scrollAnimRef = useRef<number | null>(null);
  const animateFeedScroll = useCallback((targetTop: number, behavior: ScrollBehavior) => {
    const feed = feedRef.current;
    if (!feed) return;
    if (scrollAnimRef.current !== null) cancelAnimationFrame(scrollAnimRef.current);
    const maxTop = Math.max(0, feed.scrollHeight - feed.clientHeight);
    const target = Math.min(Math.max(0, targetTop), maxTop);
    if (behavior !== 'smooth' || reduceMotion) {
      feed.scrollTop = target;
      scrollAnimRef.current = null;
      return;
    }
    const startTop = feed.scrollTop;
    const distance = target - startTop;
    if (Math.abs(distance) < 2) {
      feed.scrollTop = target;
      scrollAnimRef.current = null;
      return;
    }
    const cancel = () => {
      if (scrollAnimRef.current !== null) cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    };
    feed.addEventListener('touchstart', cancel, { once: true, passive: true });
    feed.addEventListener('wheel', cancel, { once: true, passive: true });
    const duration = 280;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      feed.scrollTop = startTop + distance * eased;
      scrollAnimRef.current = progress < 1 ? requestAnimationFrame(tick) : null;
    };
    scrollAnimRef.current = requestAnimationFrame(tick);
  }, [reduceMotion]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    // outbox 气泡同在列表内，滚到真实底部一次到位，不再需要虚拟
    // 列表时代的二次补滚（审计 Y3 等价行为）。
    const feed = feedRef.current;
    if (feed) animateFeedScroll(feed.scrollHeight, behavior);
    else messageListRef.current?.scrollToBottom('auto');
    clearPendingNewCount();
    stickToBottomRef.current = true;
    markReadSoon();
  }, [animateFeedScroll, clearPendingNewCount]);
  scrollToBottomRef.current = scrollToBottom;

  // 输入区长高（多行/格式栏）时贴底补滚 + 回底钮避让变量（体检 3-A/3-B）。
  useEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;
    const observer = new ResizeObserver(() => {
      pageRef.current?.style.setProperty('--im-composer-h', `${composer.offsetHeight}px`);
      if (stickToBottomRef.current) {
        requestAnimationFrame(() => scrollToBottomRef.current?.('auto'));
      }
    });
    observer.observe(composer);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const last = msgs[msgs.length - 1] ?? null;
    const lastId = last?.id ?? null;
    const grew = lastId !== null && prevLastIdRef.current !== null && lastId !== prevLastIdRef.current
      && msgs.length > 0 && (prevLastIdRef.current === null || lastId > prevLastIdRef.current);
    const ownSent = outbox.length > prevOutboxLenRef.current;
    if (firstRef.current) {
      if (msgs.length > 0) {
        messageListRef.current?.scrollToBottom('auto');
        firstRef.current = false;
      }
    } else if (ownSent) {
      scrollToBottom('smooth');
    } else if (grew && last) {
      if (last.sender_id === me || stickToBottomRef.current) {
        scrollToBottom('smooth');
      } else {
        const prevIdx = msgs.findIndex(message => message.id === prevLastIdRef.current);
        const freshOthers = msgs.slice(prevIdx + 1).filter(message => message.sender_id !== me).length;
        if (freshOthers > 0) updatePendingNewCount(count => count + freshOthers);
      }
    }
    prevLastIdRef.current = lastId;
    prevOutboxLenRef.current = outbox.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgs, outbox.length]);

  // 胶囊层双层交叉淡化：收缩时挂载，展开时先淡出 240ms 再卸载，
  // 展开层常驻淡入，避免节点重挂载造成的重影/瞬变。
  useEffect(() => {
    // 首次收缩后常驻挂载：展开时靠 --leaving 淡出隐藏，不再卸载，
    // 避免反复新建 LiquidGlass 泄漏 WebGL context（审计 Y4）。
    if (headerCompact) setCapsuleMounted(true);
  }, [headerCompact]);

  // 键盘弹起或输入聚焦时顶栏强制收缩（B4）。
  useEffect(() => {
    if (keyboardOpen || inputFocused) {
      headerCompactRef.current = true;
      headerLastToggleAtRef.current = Date.now();
      setHeaderCompact(true);
    } else {
      // 键盘收起后主动复评一次：贴底则展开。只等 scroll 事件时，Android
      // 下滑收键盘不失焦、贴底 scrollToIndex 又可能不发 scroll 事件，
      // 顶栏会停在收缩态（审计 Y1）。
      const feed = feedRef.current;
      if (feed) {
        const d = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
        if (d < 12 && headerCompactRef.current) {
          headerCompactRef.current = false;
          headerLastToggleAtRef.current = Date.now();
          setHeaderCompact(false);
        }
      }
    }
  }, [keyboardOpen, inputFocused]);

  // 顶栏在流内（重做后）：展开/收缩改变列表高度，贴底补位由
  // MessageList 的 resize 补偿与 visualViewport effect 负责，这里不再补。

  // 只有条数变多且不是首次加载时，才把最后一条记为“新消息”做淡入动画。
  useEffect(() => {
    if (prevMsgsLenRef.current > 0 && msgs.length > prevMsgsLenRef.current) {
      const newest = msgs[msgs.length - 1];
      setFreshId(newest?.id ?? null);
      if (newest && newest.sender_id !== me) {
        const kind = getScreenEffectKind(newest.body);
        if (kind) {
          setActiveScreenEffect({ kind, messageId: String(newest.id), replay: ++screenEffectReplayRef.current });
        }
      }
    }
    prevMsgsLenRef.current = msgs.length;
  }, [msgs, me]);

  // 滚动监听挂在消息列表外壳（listWrap）上、捕获阶段收消息区内任何
  // 后代的 scroll 事件：贴底判定（≤96px）、回底钮、顶栏收缩滞回、
  // 上翻加载更早消息。内容高度变化时的贴底补位由 MessageList 自身
  // 的 sticky 补偿负责，上翻读历史不拽底。
  // 2026-12-19 缺陷 5：旧版只在 effect 跑的那一刻 query 一次
  // [data-cs-message-list] 就绑死在那个节点上；Telegram 两栏布局下
  // 一旦该容器节点被替换（或挂载时机错过），监听就悄悄失效、顶栏
  // 永不收缩。外壳节点是 ChatInner 自己渲染的、不会被替换，捕获监听
  // 不依赖容器节点的身份；滚动元素从事件 target 取，滞回逻辑一字不动。
  useEffect(() => {
    const wrap = listWrapRef.current;
    if (!wrap) return;
    const feed = wrap.querySelector<HTMLElement>('[data-cs-message-list]');
    if (feed) feedRef.current = feed;
    const onScroll = (event: Event) => {
      const el = (event.target instanceof HTMLElement ? event.target : null) ?? feedRef.current;
      if (!el) return;
      feedRef.current = el;
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      stickToBottomRef.current = distanceFromBottom <= 96;
      setShowScrollBottom(distanceFromBottom > 240);
      if (stickToBottomRef.current) {
        clearPendingNewCount();
        markReadSoon();
      }
      // B4 顶栏收缩滞回：离底 >48px 收；贴底（<12px）稳定 140ms 后才展开；
      // 每次切换后 280ms 冷却期内不响应反向切换。顶栏在流内、高度变化会
      // 改变列表高度，MessageList 的 resize 补偿保住距底距离不翻转，
      // 这套滞回再防惯性滚动在阈值附近来回翻。
      const now = Date.now();
      const cooling = now - headerLastToggleAtRef.current < 280;
      if (distanceFromBottom > 48) {
        if (headerExpandTimerRef.current !== null) { window.clearTimeout(headerExpandTimerRef.current); headerExpandTimerRef.current = null; }
        if (cooling && !headerCompactRef.current && headerExpandTimerRef.current === null) {
          // 冷却期吞掉的收缩在冷却结束后复评，避免惯性恰停在冷却内时
          // 顶栏停在展开态（审计 Y12）。
          headerExpandTimerRef.current = window.setTimeout(() => {
            headerExpandTimerRef.current = null;
            const el = feedRef.current;
            if (!el || headerCompactRef.current) return;
            const d = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (d > 48) {
              headerCompactRef.current = true;
              headerLastToggleAtRef.current = Date.now();
              setHeaderCompact(true);
            }
          }, 300);
        }
        if (!cooling && !headerCompactRef.current) {
          headerCompactRef.current = true;
          headerLastToggleAtRef.current = now;
          setHeaderCompact(true);
        }
      } else if (distanceFromBottom < 12 && !keyboardOpen && !inputFocused) {
        if (headerCompactRef.current && headerExpandTimerRef.current === null) {
          headerExpandTimerRef.current = window.setTimeout(() => {
            headerExpandTimerRef.current = null;
            const el = feedRef.current;
            if (!el) return;
            const d = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (d < 16 && headerCompactRef.current) {
              headerCompactRef.current = false;
              headerLastToggleAtRef.current = Date.now();
              setHeaderCompact(false);
            }
          }, 140);
        }
      } else if (headerExpandTimerRef.current !== null) {
        window.clearTimeout(headerExpandTimerRef.current);
        headerExpandTimerRef.current = null;
      }
      if (el.scrollTop < 240) void loadOlder();
    };
    wrap.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => wrap.removeEventListener('scroll', onScroll, { capture: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboardOpen, inputFocused]);

  // 服务器副本已随 load() 回来、且本地条目已翻成「已发送」时，本地条目退场，
  // 位置由服务器行接替；接替行记入 swappedIds 不再重播入场动画，避免跳一下。
  // 依赖必须含 outbox：服务器行可能赶在 phase 翻成 sent 之前就已进 msgs
  //（Realtime 回声快、或另一条发送的增量顺带带回），只看 msgs 会错过退场
  // 时机、本地条目与服务器行同屏重复。
  useEffect(() => {
    setOutbox(prev => {
      const done = prev.filter(e => e.phase === 'sent' && e.realId !== null && msgs.some(m => m.id === e.realId));
      if (!done.length) return prev;
      done.forEach(e => { if (e.realId !== null) swappedIdsRef.current.add(e.realId); });
      return prev.filter(e => !done.includes(e));
    });
  }, [msgs, outbox]);

  function notifyTyping(value: string) {
    const channel = typingChannelRef.current;
    if (!channel || !typingReadyRef.current) return;
    if (typingStopTimerRef.current !== null) window.clearTimeout(typingStopTimerRef.current);
    const wantsTyping = Boolean(value.trim());
    if (wantsTyping && !typingActiveRef.current) {
      typingActiveRef.current = true;
      void channel.send({ type: 'broadcast', event: 'typing', payload: { typing: true, profileId: me } });
    }
    if (!wantsTyping && typingActiveRef.current) {
      typingActiveRef.current = false;
      void channel.send({ type: 'broadcast', event: 'typing', payload: { typing: false, profileId: me } });
      return;
    }
    if (wantsTyping) {
      typingStopTimerRef.current = window.setTimeout(() => {
        typingStopTimerRef.current = null;
        if (typingActiveRef.current && typingChannelRef.current && typingReadyRef.current) {
          typingActiveRef.current = false;
          void typingChannelRef.current.send({ type: 'broadcast', event: 'typing', payload: { typing: false, profileId: me } });
        }
      }, 1500);
    }
  }

  function openMessageActions(messageId: number, element?: HTMLElement) {
    // 菜单打开就预热粒子分块 + 预抓该气泡的快照：用户随后点撤回确认时
    // 分块和快照都已在手里，detach（真删点）不用等下载和现抓（现抓实测
    // 约 1 秒，是上轮“点确认后气泡 1 秒不动”的根因），消息才能在点
    // 确认那一刻就消失。尺寸变了（旋转/键盘）会重算坐标并重抓。
    prepareDisintegrate();
    prepareDisintegrateFor(element);
    const rect = element?.getBoundingClientRect();
    if (rect) {
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const dockWidth = Math.min(316, Math.max(220, viewportWidth - 24));
      const dockLeft = Math.max(12, Math.min(
        rect.left + rect.width / 2 - dockWidth / 2,
        viewportWidth - dockWidth - 12,
      ));
      const dockTop = rect.top >= 76
        ? rect.top - 62
        : Math.min(viewportHeight - 58, rect.bottom + 10);
      const menuWidth = Math.min(244, viewportWidth - 24);
      // 动作区是纵向列表（每行 39px + 1px 间隔，卡片上下内边距共
      // 12px）：6 项高 251px、4 项 171px、撤回消息仅取消 51px。
      // 整卡高度按内容自适应（CSS 已去掉内部滚动上限），估高必须
      // 与实测一致，否则菜单压在反应 dock 上（FAIL 1 结构修法）；
      // 挂载后仍有实测钳制兜底（审计 Y8/4-A）。
      const targetMsg = msgsRef.current.find(item => item.id === messageId);
      const actionCount = !targetMsg || targetMsg.deleted_at ? 1 : (targetMsg.sender_id === me ? 6 : 4);
      const menuHeight = 12 + actionCount * 40;
      const menuBelowTop = dockTop >= rect.bottom ? dockTop + 58 : rect.bottom + 12;
      const menuTop = menuBelowTop + menuHeight <= viewportHeight - 12
        ? menuBelowTop
        : Math.max(12, dockTop - menuHeight - 8);
      const menuLeft = rect.left + rect.width / 2 < viewportWidth / 2
        ? Math.max(12, Math.min(rect.left, viewportWidth - menuWidth - 12))
        : Math.max(12, Math.min(rect.right - menuWidth, viewportWidth - menuWidth - 12));
      setTapbackAnchor({
        left: Math.max(8, Math.min(rect.left, viewportWidth - Math.max(1, rect.width) - 8)),
        top: Math.max(8, Math.min(rect.top, viewportHeight - Math.max(1, rect.height) - 8)),
        width: Math.min(rect.width, viewportWidth - 16),
        dockLeft,
        dockTop,
        menuLeft,
        menuTop,
      });
    } else {
      setTapbackAnchor(null);
    }
    setActionFor(messageId);
  }

  function startMessagePress(
    messageId: number,
    element: HTMLElement,
    event: React.TouchEvent<HTMLDivElement>,
    mine: boolean,
  ) {
    if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    longPressTriggeredRef.current = false;
    const touch = event.touches.length === 1 ? event.touches[0] : null;
    const target = event.target instanceof Element ? event.target : null;
    const mediaSurface = target?.closest(
      '.im-photo-trigger,.im-video-player,.im-audio-card,.im-file-card',
    );
    const mediaControl = target?.closest(
      '.im-audio-symbol,.im-audio-fallback,.im-video-controls,.im-video-big-play,' +
      '.im-video-play-toggle,.im-video-seek,.im-video-fullscreen,input[type="range"]',
    );
    const protectedSurface = target?.closest('.im-ink');
    const interactive = target?.closest(
      'a,button,input,textarea,select,audio,video,[contenteditable="true"]',
    );

    // Media cards participate in long-press actions, but their actual play/seek
    // controls remain interactive. Invisible ink owns its own swipe-to-reveal gesture.
    const canLongPress = Boolean(touch && canLongPressMessage({
      interactive: Boolean(interactive),
      mediaSurface: Boolean(mediaSurface),
      mediaControl: Boolean(mediaControl),
      protectedSurface: Boolean(protectedSurface),
    }));
    // Keep reply swipes on plain message content. Swiping a photo/player/control
    // must never accidentally open or seek the media.
    const canSwipe = Boolean(touch && !interactive && !mediaSurface && !protectedSurface);
    messageTouchRef.current = touch ? {
      messageId,
      element,
      startX: touch.clientX,
      startY: touch.clientY,
      currentX: touch.clientX,
      currentY: touch.clientY,
      mode: canSwipe || canLongPress ? 'pending' : 'blocked',
      canSwipe,
      canLongPress,
      mine,
    } : null;
    if (!touch || !canLongPress) return;
    longPressTimerRef.current = window.setTimeout(() => {
      const state = messageTouchRef.current;
      if (!state || state.messageId !== messageId || state.mode !== 'pending' || !state.canLongPress) return;
      state.mode = 'blocked';
      longPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }
      openMessageActions(messageId, element);
      longPressTimerRef.current = null;
    }, 400);
  }

  function moveMessagePress(event: React.TouchEvent<HTMLDivElement>) {
    const state = messageTouchRef.current;
    if (!state) return;
    if (event.touches.length !== 1) {
      state.mode = 'blocked';
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
      return;
    }
    const touch = event.touches[0];
    state.currentX = touch.clientX;
    state.currentY = touch.clientY;
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (state.mode === 'pending') {
      // B9：移动超过 8px 即取消长按；横向占优且朝中心才转滑动回复。
      if (Math.hypot(dx, dy) > 8) {
        const towardCenter = state.mine ? dx < -8 : dx > 8;
        if (state.canSwipe && towardCenter && Math.abs(dx) > Math.abs(dy) * 1.15) {
          state.mode = 'swipe';
          state.element.classList.add('im-swipe-active');
        } else {
          state.mode = 'scroll';
        }
      }
      if (state.mode !== 'pending' && longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }

    if (state.mode !== 'swipe') return;
    const visual = getSwipeReplyVisual(dx, state.mine ? 'mine' : 'theirs');
    state.element.style.transform = `translate3d(${visual.offset}px,0,0)`;
    state.element.style.setProperty('--im-swipe-progress', String(visual.progress));
  }

  function finishMessagePress(
    event: React.TouchEvent<HTMLDivElement>,
    message: ChatMessage,
    allowReply = true,
  ) {
    const state = messageTouchRef.current;
    if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
    messageTouchRef.current = null;

    if (state?.mode === 'swipe') {
      const shouldReply = allowReply && isSwipeToReply(
        { x: state.startX, y: state.startY },
        { x: state.currentX, y: state.currentY },
        state.mine ? 'mine' : 'theirs',
      );
      state.element.classList.remove('im-swipe-active');
      state.element.style.transform = '';
      state.element.style.removeProperty('--im-swipe-progress');
      if (shouldReply) {
        event.preventDefault();
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(10);
        beginReply(message);
      }
      return;
    }
    if (longPressTriggeredRef.current) {
      event.preventDefault();
      longPressTriggeredRef.current = false;
    }
  }

  async function saveChatBackground(value: string) {
    if (!cid || backgroundSaving) return;
    setBackgroundSaving(true);
    setError('');
    try {
      const { error: saveError } = await supabase.rpc('set_chat_background', {
        p_conversation_id: Number(cid),
        p_background: value,
      });
      if (saveError) throw saveError;
      setChatBackground(value);
    } catch (saveError) {
      console.error('chat background save failed', saveError);
      setError('聊天背景保存失败，请重试。');
    } finally {
      setBackgroundSaving(false);
    }
  }

  async function saveDisappearing(mode: DisappearingMode, seconds: number | null) {
    if (!cid || modeSaving || (mode === disappearingMode && seconds === disappearingSeconds)) return;
    setModeSaving(true);
    const { error: saveError } = await supabase.rpc('set_disappearing_mode', {
      p_conversation_id: Number(cid),
      p_mode: mode,
      p_seconds: seconds === null ? undefined : seconds,
    });
    if (saveError) {
      toast.error('设置失败：' + saveError.message);
    } else {
      setDisappearingMode(mode);
      setDisappearingSeconds(seconds);
      toast.success(mode === 'off' ? '已关闭消失的私信，消息会一直保留。' : '已开启消失的私信，之后的消息会按这个规则消失。');
      await loadIncremental();
    }
    setModeSaving(false);
  }

  async function saveDisappearingOption(value: string) {
    // 自定义时间不在选项里直接保存，打开输入框让用户填。
    if (value === 'custom') {
      setShowCustomDuration(true);
      return;
    }
    if (value.startsWith('timed:')) {
      const seconds = Number(value.slice('timed:'.length));
      if (Number.isInteger(seconds) && seconds > 0) {
        await saveDisappearing('timed', seconds);
        return;
      }
    }
    if (value === 'after_read' || value === 'off') {
      await saveDisappearing(value, null);
    }
  }

  async function uploadChatBackground(file?: File) {
    if (!file || !cid || backgroundSaving) return;
    if (!file.type.startsWith('image/')) { setError('请选择图片文件。'); return; }
    if (file.size > 15 * 1024 * 1024) { setError('背景照片不能超过 15 MB。'); return; }
    setBackgroundSaving(true);
    setError('');
    let path: string | null = null;
    try {
      const compact = await downscaleImage(file, 1800, 0.84);
      path = await uploadMediaWithProgress('chat-media', compact, Number(cid) + '/' + me);
      const { error: saveError } = await supabase.rpc('set_chat_background', {
        p_conversation_id: Number(cid),
        p_background: 'image:' + path,
      });
      if (saveError) throw saveError;
      setChatBackground('image:' + path);
    } catch (e) {
      console.error('chat background upload failed', e);
      if (path) await supabase.storage.from('chat-media').remove([path]);
      setError('背景照片上传失败，请检查网络后重试。');
    } finally {
      setBackgroundSaving(false);
      if (backgroundFileRef.current) backgroundFileRef.current.value = '';
    }
  }

  // + 号菜单里的“聊天背景”快捷入口：直接打开会话资料并滚到壁纸区。
  // 换壁纸本身复用已有的 saveChatBackground / uploadChatBackground，
  // 存在 conversation_members.chat_background，仅对自己生效，不通知对方。
  function openWallpaperSettings() {
    setShowStickers(false);
    setShowDetails(true);
    window.setTimeout(() => {
      wallpaperSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 150);
  }

  // 换自己的头像：选图 → AvatarCropper 裁剪（和个人中心同一套）→ 上传 avatars 桶
  // → profiles.avatar_path。只改自己的，不动对方头像。
  function pickMyAvatar(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast.error('头像仅支持 JPG / PNG / WebP'); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error('头像图片不能超过 2MB'); return; }
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(URL.createObjectURL(file));
  }
  function closeCrop() {
    if (cropSrc) URL.revokeObjectURL(cropSrc);
    setCropSrc(null);
  }
  async function uploadCroppedAvatar({ full, thumb }: { full: Blob; thumb: Blob | null }) {
    closeCrop();
    if (avatarSaving) return;
    setAvatarSaving(true);
    try {
      const path = me + '/' + crypto.randomUUID() + '.jpg';
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, full, { contentType: 'image/jpeg' });
      if (uploadError) throw uploadError;
      // 小图尽力上传：失败不阻塞，原图仍可用、列表回落原图。
      await uploadThumbBestEffort('avatars', path, thumb, '128');
      const { error: saveError } = await supabase.from('profiles').update({ avatar_path: path }).eq('id', me);
      if (saveError) throw saveError;
      const previous = myAvatarPath;
      setMyAvatarPath(path);
      if (previous) {
        const oldThumb = thumbPathFor(previous, '128');
        await supabase.storage.from('avatars').remove(oldThumb ? [previous, oldThumb] : [previous]);
      }
      toast.success('头像已更新');
    } catch (error) {
      console.error('avatar upload failed', error);
      toast.error('头像上传失败，请重试。');
    } finally {
      setAvatarSaving(false);
      if (myAvatarFileRef.current) myAvatarFileRef.current.value = '';
    }
  }

  async function persistMediaMessage(body: string, effect: ChatBubbleEffect | null, cleanupPaths: string[] = []) {
    // F4：受限时不落库；调用方会把这条错误显示出来。
    if (chatBlocked) throw new Error('私聊功能已禁用，暂时无法发送消息。');
    // 工单 #55 第 10 批：媒体仍走直接 INSERT（契约规定），已解散群与群禁言
    // 由 RLS 策略拦；这里先给人话，免得只剩存储层报错。
    if (isGroup && groupDissolvedAt !== null) throw new Error('该群已解散，无法发送消息。');
    if (isGroup && roomMuted) throw new Error('你已被禁言，暂时无法在本群发言。');
    if (!cid) throw new Error('聊天已关闭，无法发送媒体。');
    const decoratedBody = withChatBubbleEffect(body, effect);
    const { data: inserted, error: sendError } = await supabase.from('messages').insert({
      conversation_id: Number(cid), sender_id: me, body: decoratedBody, reply_to_id: replyTarget?.id ?? null,
    }).select('id').single();
    if (sendError) {
      if (cleanupPaths.length) void supabase.storage.from('chat-media').remove(cleanupPaths);
      throw sendError;
    }
    setReplyTarget(null);
    setPendingAttachmentEffect(null);
    setShowStickers(false);
    setShowStickerEmojis(false);
    await loadIncremental();
    const screenKind = getScreenEffectKind(decoratedBody);
    if (screenKind) {
      setActiveScreenEffect({ kind: screenKind, messageId: String(inserted.id), replay: ++screenEffectReplayRef.current });
    }
  }

  async function sendImage(file?: File) {
    if (!file || uploading || !cid) return;
    if (!file.type.startsWith('image/')) { setError('请选择图片文件。'); return; }
    if (file.size > 15 * 1024 * 1024) { setError('图片不能超过 15 MB。'); return; }
    setUploading(true); setError('');
    try {
      const compact = await downscaleImage(file, 1440, 0.82);
      setUpPct(0);
      const path = await uploadMediaWithProgress('chat-media', compact, Number(cid) + '/' + me, pct => setUpPct(pct));
      // 气泡小图尽力上传：失败不阻塞发送，气泡回落原图。
      await uploadThumbBestEffort('chat-media', path, await makeThumbFile(compact, 480), '480');
      await persistMediaMessage('[[im-image:' + path + ']]', pendingAttachmentEffect, [path]);
    } catch (e) {
      console.error('chat image upload failed', e);
      setError('图片发送失败。请确认聊天媒体存储策略已启用，然后重试。');
    } finally {
      setUploading(false); setUpPct(null);
      if (imageRef.current) imageRef.current.value = '';
      if (cameraRef.current) cameraRef.current.value = '';
    }
  }

  async function sendGif(file?: File) {
    if (!file || uploading || !cid) return;
    if (file.type !== 'image/gif' && !/\.gif$/i.test(file.name)) {
      setError('请选择 GIF 动图文件。');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError('GIF 动图不能超过 15 MB。');
      return;
    }
    setUploading(true);
    setError('');
    try {
      setUpPct(0);
      // Some Android document providers report a generic/empty MIME type for .gif files.
      // Normalize only the MIME metadata; keep the original bytes so animation frames survive.
      const uploadFile = file.type === 'image/gif'
        ? file
        : new File([file], /\.gif$/i.test(file.name) ? file.name : 'animation.gif', {
            type: 'image/gif',
            lastModified: file.lastModified,
          });
      const path = await uploadMediaWithProgress('chat-media', uploadFile, Number(cid) + '/' + me, pct => setUpPct(pct));
      await persistMediaMessage('[[im-image:' + path + ']]', pendingAttachmentEffect, [path]);
    } catch (e) {
      console.error('chat GIF upload failed', e);
      setError('GIF 动图发送失败，请重试。');
    } finally {
      setUploading(false);
      setUpPct(null);
      if (gifRef.current) gifRef.current.value = '';
    }
  }

  async function sendFile(file?: File) {
    if (!file || uploading || !cid) return;
    if (isChatVideoFile(file)) { await sendVideo(file); return; }
    if (file.size > 50 * 1024 * 1024) { setError('文件不能超过 50 MB。'); return; }
    if (/\.(exe|apk|bat|cmd|sh|com|msi|scr)$/i.test(file.name)) { setError('这类程序文件不能发送。'); return; }
    setUploading(true); setError('');
    try {
      setUpPct(0);
      const path = await uploadMediaWithProgress('chat-media', file, Number(cid) + '/' + me, pct => setUpPct(pct));
      const safeName = file.name.replace(/[|\]]/g, '_').slice(0, 80) || '文件';
      const body = '[[im-file:' + path + '|' + safeName + '|' + file.size + ']]';
      await persistMediaMessage(body, pendingAttachmentEffect, [path]);
    } catch (e) {
      console.error('chat file upload failed', e);
      setError('文件发送失败，请重试。');
    } finally {
      setUploading(false); setUpPct(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function sendVideo(file?: File) {
    if (!file || uploading || !cid) return;
    const mime = resolveChatVideoMime(file);
    if (!mime) { setError('视频格式暂不支持，请选择 MP4、WebM、MOV 或 3GP。'); return; }
    if (file.size > 50 * 1024 * 1024) { setError('视频不能超过 50 MB。'); return; }
    const uploadFile = file.type === mime ? file : new File([file], file.name, { type: mime, lastModified: file.lastModified });
    setUploading(true); setError('');
    try {
      setUpPct(0);
      const folder = Number(cid) + '/' + me;
      const path = await uploadMediaWithProgress('chat-media', uploadFile, folder, pct => setUpPct(pct));
      let posterPath = '';
      try {
        const poster = await createChatVideoPoster(uploadFile);
        if (poster) {
          const posterFile = new File([poster], 'video-cover-' + Date.now() + '.jpg', { type: 'image/jpeg' });
          posterPath = await uploadMediaWithProgress('chat-media', posterFile, folder);
        }
      } catch (posterError) {
        console.info('video poster generation skipped', posterError);
      }
      await persistMediaMessage('[[im-video:' + path + (posterPath ? '|' + posterPath : '') + ']]', pendingAttachmentEffect, posterPath ? [path, posterPath] : [path]);
    } catch (e) {
      console.error('chat video upload failed', e);
      setError('视频发送失败，请检查视频格式、大小和聊天媒体存储策略后重试。');
    } finally {
      setUploading(false); setUpPct(null);
      if (videoRef.current) videoRef.current.value = '';
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function emitVoiceRecordingIslandEvent(
    phase: 'start' | 'stop',
    startedAt: number,
    conversationIdOverride?: number,
  ) {
    const conversationId = conversationIdOverride === undefined ? Number(cid) : conversationIdOverride;
    if (!Number.isFinite(conversationId) || conversationId <= 0) return;
    window.dispatchEvent(new CustomEvent('qz-island-voice-recording', {
      detail: { phase, conversationId, startedAt },
    }));
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      if (recordStartPendingRef.current) cancelRecordingRef.current = true;
      return;
    }
    setRecording(false);
    const recordingStartedAt = recordingStartedAtRef.current;
    if (recordingStartedAt !== null) {
      emitVoiceRecordingIslandEvent('stop', recordingStartedAt, recordingConversationIdRef.current ?? Number(cid));
      recordingStartedAtRef.current = null;
      recordingConversationIdRef.current = null;
    }
    if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
    recorder.stop();
  }

  function cancelRecording() {
    cancelRecordingRef.current = true;
    setRecording(false);
    setRecordCancelProgress(0);
    const recordingStartedAt = recordingStartedAtRef.current;
    if (recordingStartedAt !== null) {
      emitVoiceRecordingIslandEvent('stop', recordingStartedAt, recordingConversationIdRef.current ?? Number(cid));
      recordingStartedAtRef.current = null;
      recordingConversationIdRef.current = null;
    }
    if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else if (!recordStartPendingRef.current) {
      cancelRecordingRef.current = false;
      setRecordSeconds(0);
      chunksRef.current = [];
    }
  }

  function startVoicePointer(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (uploading || voiceDraft) return;
    event.preventDefault();
    micPointerHandledRef.current = true;
    const session = {
      pointerId: event.pointerId,
      startX: event.clientX,
      cancelled: false,
      released: false,
    };
    voicePointerRef.current = session;
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional. */ }
    if (!recording && !recordStartPendingRef.current) void startRecording();
  }

  function moveVoicePointer(event: React.PointerEvent<HTMLButtonElement>) {
    const session = voicePointerRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const progress = getVoiceCancelProgress(session.startX, event.clientX);
    session.cancelled = progress >= 1;
    setRecordCancelProgress(progress);
  }

  function endVoicePointer(event: React.PointerEvent<HTMLButtonElement>) {
    const session = voicePointerRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    session.released = true;
    const shouldCancel = session.cancelled || getVoiceCancelProgress(session.startX, event.clientX) >= 1;
    voicePointerRef.current = null;
    setRecordCancelProgress(0);
    micPointerHandledRef.current = true;
    if (shouldCancel) cancelRecording();
    else stopRecording();
  }

  function cancelVoicePointer(event: React.PointerEvent<HTMLButtonElement>) {
    const session = voicePointerRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    session.released = true;
    session.cancelled = true;
    voicePointerRef.current = null;
    setRecordCancelProgress(0);
    micPointerHandledRef.current = false;
    cancelRecording();
  }

  function handleVoiceMicClick(event: React.MouseEvent<HTMLButtonElement>) {
    if (event.detail !== 0 && micPointerHandledRef.current) {
      micPointerHandledRef.current = false;
      return;
    }
    if (recording || recordStartPendingRef.current) stopRecording();
    else if (!voiceDraft) void startRecording();
  }

  function discardVoiceDraft() {
    setVoiceDraft(null);
    setRecordSeconds(0);
    setError('');
  }

  async function sendVoiceDraft() {
    const draft = voiceDraft;
    if (!draft || uploading || !cid) return;
    setUploading(true);
    setUpPct(0);
    setError('');
    try {
      const format = resolveVoiceRecordingFormat(draft.blob.type);
      const file = new File(
        [draft.blob],
        'voice-' + Date.now() + '.' + format.extension,
        { type: format.mime },
      );
      const path = await uploadMediaWithProgress(
        'chat-media',
        file,
        Number(cid) + '/' + me,
        pct => setUpPct(pct),
      );
      await persistMediaMessage('[[im-audio:' + path + ']]', pendingAttachmentEffect, [path]);
      setVoiceDraft(null);
      setRecordSeconds(0);
    } catch (e) {
      console.error('chat voice upload failed', e);
      setError('语音发送失败。试听草稿已保留，请检查网络或媒体存储策略后重试。');
    } finally {
      setUploading(false);
      setUpPct(null);
    }
  }

  async function startRecording() {
    if (recording || recordStartPendingRef.current || uploading || voiceDraft) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('当前浏览器不支持语音录制，请更新浏览器后重试。');
      return;
    }
    recordStartPendingRef.current = true;
    cancelRecordingRef.current = false;
    const pointerSession = voicePointerRef.current;
    try {
      setError('');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // A fast release/cancel while the permission prompt is open must not leave a
      // microphone stream running after the gesture has already ended.
      if (
        !mountedRef.current ||
        cancelRecordingRef.current ||
        (pointerSession && (pointerSession.released || voicePointerRef.current !== pointerSession))
      ) {
        stream.getTracks().forEach(track => track.stop());
        recordStartPendingRef.current = false;
        cancelRecordingRef.current = false;
        return;
      }
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        const endedAt = Date.now();
        const durationMs = Math.max(0, endedAt - (recordStartedAtMsRef.current ?? endedAt));
        recordStartedAtMsRef.current = null;
        const wasCancelled = cancelRecordingRef.current;
        cancelRecordingRef.current = false;
        try {
          if (wasCancelled) {
            setRecordSeconds(0);
            chunksRef.current = [];
            return;
          }
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 1000) {
            setRecordSeconds(0);
            setError('录音时间太短，请重新录制。');
            return;
          }
          setRecordSeconds(Math.min(MAX_VOICE_RECORDING_SECONDS, Math.max(1, Math.round(durationMs / 1000))));
          setVoiceDraft({ blob, durationMs });
        } finally {
          setRecording(false);
          setRecordCancelProgress(0);
          recordStartPendingRef.current = false;
          recorderRef.current = null;
          chunksRef.current = [];
        }
      };
      recorder.start();
      recordStartPendingRef.current = false;
      const startedAt = Date.now();
      recordStartedAtMsRef.current = startedAt;
      recordingStartedAtRef.current = startedAt;
      const recordingConversationId = Number(cid);
      recordingConversationIdRef.current = recordingConversationId;
      emitVoiceRecordingIslandEvent('start', startedAt, recordingConversationId);
      setRecordSeconds(0);
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        const elapsedMs = Date.now() - startedAt;
        const elapsed = Math.min(MAX_VOICE_RECORDING_SECONDS, Math.floor(elapsedMs / 1000));
        setRecordSeconds(elapsed);
        if (elapsedMs >= MAX_VOICE_RECORDING_SECONDS * 1000) stopRecording();
      }, 1000);
    } catch (e) {
      const cancelledBeforePermission = cancelRecordingRef.current;
      recordStartPendingRef.current = false;
      const startedAt = recordingStartedAtRef.current;
      if (startedAt !== null) {
        emitVoiceRecordingIslandEvent('stop', startedAt, recordingConversationIdRef.current ?? Number(cid));
        recordingStartedAtRef.current = null;
        recordingConversationIdRef.current = null;
      }
      console.error('microphone permission failed', e);
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch { /* Tracks are stopped below. */ }
        }
      }
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      recorderRef.current = null;
      recordStartedAtMsRef.current = null;
      cancelRecordingRef.current = false;
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
      if (mountedRef.current) {
        setRecording(false);
        if (!cancelledBeforePermission) {
          setError('无法使用麦克风。请允许浏览器访问麦克风后重试。');
        }
      }
    }
  }

  // 秒发：条目已在本地上屏，这里只管把内容送到服务器。
  // 成功也要至少展示约 1.2 秒时钟再换双勾，让状态变化看得见（按交互规格的模拟延迟）；
  // 失败不弹窗，条目原地变浅红并给出「点击重试」。
  function dispatch(entry: OutboxEntry) {
    const startedAt = Date.now();
    (async () => {
      try {
        let realId: number;
        if (isGroupRef.current) {
          // 工单 #55 第 10 批 494：群文字走 send_room_message（成员身份、
          // 全站禁言、群禁言、解散、@ 解析都在服务端做）。气泡特效标记以
          // [[im- 开头，后端会当成媒体体拒掉，先剥掉再发、只留正文。
          const plainBody = stripChatBubbleEffect(entry.body);
          if (plainBody !== entry.body) toast.info('群聊消息暂不支持气泡特效，已按普通文本发送。');
          const { data, error: sendError } = await supabase.rpc('send_room_message', {
            p_room_id: Number(cid),
            p_body: plainBody,
            p_reply_to_id: entry.replyToId ?? undefined,
          });
          if (sendError) throw sendError;
          realId = data as number;
        } else {
          const { data, error: sendError } = await supabase.from('messages')
            .insert({ conversation_id: Number(cid), sender_id: me, body: entry.body, reply_to_id: entry.replyToId })
            .select('id').single();
          if (sendError) throw sendError;
          realId = (data as { id: number }).id;
        }
        const wait = Math.max(0, 1200 - (Date.now() - startedAt));
        window.setTimeout(() => {
          if (!mountedRef.current) return;
          setOutbox(prev => prev.map(e => e.tempKey === entry.tempKey ? { ...e, phase: 'sent', realId } : e));
          setActiveScreenEffect(current => current?.messageId === entry.tempKey
            ? { ...current, messageId: String(realId) }
            : current);
          void loadIncremental();
        }, wait);
      } catch (err) {
        console.error('chat send failed', err);
        if (!mountedRef.current) return;
        if (isGroupRef.current) {
          // 群发送失败按后端错误码给人话，并把禁言/解散态同步到输入区。
          const mapped = roomSendErrorText(err as { code?: string; message?: string });
          if (mapped) setError(mapped);
          const message = (err as { message?: string })?.message ?? '';
          if (/muted in this group/i.test(message)) setRoomMuted(true);
          if (/group is dissolved/i.test(message)) setGroupDissolvedAt(new Date().toISOString());
        }
        setOutbox(prev => prev.map(e => e.tempKey === entry.tempKey ? { ...e, phase: 'failed' } : e));
        setActiveScreenEffect(current => current?.messageId === entry.tempKey ? null : current);
      }
    })();
  }

  function retryEntry(tempKey: string) {
    const entry = outbox.find(e => e.tempKey === tempKey);
    if (!entry || entry.phase !== 'failed') return;
    setOutbox(prev => prev.map(e => e.tempKey === tempKey ? { ...e, phase: 'sending' } : e));
    dispatch(entry);
  }

  function queueOutgoing(body: string, effect: ChatBubbleEffect | null = null) {
    const entry: OutboxEntry = {
      tempKey: 'tmp-' + (++outboxSeqRef.current),
      body: withChatBubbleEffect(body, effect),
      replyToId: replyTarget?.id ?? null,
      replySummary: replyTarget ? messageSummary(replyTarget) : null,
      createdAtMs: Date.now(),
      phase: 'sending',
      realId: null,
    };
    setOutbox(prev => [...prev, entry]);
    setReplyTarget(null);
    setError('');
    dispatch(entry);
    return entry;
  }

  function sendSticker(sticker: string) {
    if (uploading || !cid || chatBlocked) return;
    queueOutgoing(sticker);
    setShowStickers(false);
  }

  // 文本改变后自适应高度；同时恢复格式化后的选区，让 Android 选区手柄继续可用。
  // 上限 112px（约 4 行，2026-12-19 录屏：旧的 156px 让一次长粘贴把输入框
  // 顶成高大空框；超长粘贴框内滚动，不再顶高整条输入区）。
  useEffect(() => {
    const el = inputRef.current;
    if (el) {
      const maxHeight = 112;
      el.style.height = 'auto';
      el.style.height = `${Math.max(48, Math.min(el.scrollHeight, maxHeight))}px`;
      el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
    }
    const sel = pendingSelRef.current;
    if (!sel) return;
    pendingSelRef.current = null;
    if (!el) return;
    el.focus({ preventScroll: true });
    try { el.setSelectionRange(sel.start, sel.end); } catch {}
  }, [text]);

  // 格式菜单支持 Esc 收起，不改变选区。
  useEffect(() => {
    if (!formatMoreOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setFormatMoreOpen(false);
      inputRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [formatMoreOpen]);

  // 读输入框当前选区（没有选中文字返回 null）。
  function readComposerSelection() {
    const el = inputRef.current;
    if (!el) return null;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    return start !== end ? { start, end } : null;
  }

  // 读输入框当前范围（没选中时 start===end，就是光标位置）。
  function readComposerRange() {
    const el = inputRef.current;
    if (!el) return null;
    return { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0 };
  }

  // 点格式按钮前先快照选区：Android 上点栏里按钮那一下，输入框的选区会先
  // 塌掉再触发 click，等 click 时重读就只剩光标、读不到之前选中的词。
  // 快照只记真实选区（start!==end），塌掉的光标不覆盖它。
  function snapshotComposerSel() {
    const sel = readComposerSelection();
    if (sel) composerSelRef.current = sel;
    return composerSelRef.current;
  }

  // 取光标处的整个词：从光标向两边扩到空白为止（连续非空白字符，中文也算，
  // 中文词之间没空格时会扩到整段连续汉字）。光标在空白处或输入框为空时返回 null。
  function wordAtCursor() {
    const cursor = readComposerRange();
    if (!cursor) return null;
    const pos = cursor.start;
    if (pos !== cursor.end) return { start: cursor.start, end: cursor.end };
    let start = pos;
    while (start > 0 && !/\s/.test(text[start - 1])) start -= 1;
    let end = pos;
    while (end < text.length && !/\s/.test(text[end])) end += 1;
    return start !== end ? { start, end } : null;
  }

  // 把选区 [start, end) 换成 replacement，并把选区拨到 selectAfter（默认选中整段换好的文字，
  // 这样可以连着再套一层格式；传收起来的选区就是把光标挪过去）。
  function replaceComposerRange(start: number, end: number, replacement: string, selectAfter?: { start: number; end: number }) {
    const next = (text.slice(0, start) + replacement + text.slice(end)).slice(0, 2000);
    setText(next);
    notifyTyping(next);
    const sel = selectAfter ?? { start, end: start + replacement.length };
    const clamped = { start: Math.min(sel.start, 2000), end: Math.min(sel.end, 2000) };
    pendingSelRef.current = clamped;
    const visible = clamped.start !== clamped.end ? clamped : null;
    setComposerSel(visible);
    composerSelRef.current = visible;
  }

  // 包一层标记（加粗/斜体/等宽/删除线/下划线/剧透都走这里）：再点一次拆掉，
  // 选区正好在一对标记里面时也把外面的标记拆掉。
  // 没选中文字时先看光标处有没有词：点一下之前的字只是挪光标，格式要套到
  // 那个词上——取光标处的整个词选中再包。光标在空白处/输入框为空时，
  // 只有 Aa 钉住的打字模式才插一对标记（接着打字就是带格式的）；没钉住
  // 就什么都不做，不插看不见的标记（剧透的标记本身就是不可见字符）。
  function applyWrap(open: string, close: string) {
    let sel = readComposerSelection();
    if (sel) {
      composerSelRef.current = sel;
    } else {
      // 点格式按钮那一下选区可能已被 Android 弄丢：光标若还在上次选区里，
      // 用快照（不要重读已塌掉的选区）；光标已挪到别处就按光标处的词来。
      const cursor = readComposerRange();
      const snapshot = composerSelRef.current;
      if (snapshot && cursor && cursor.start >= snapshot.start && cursor.end <= snapshot.end) {
        sel = snapshot;
      } else {
        sel = wordAtCursor();
      }
    }
    if (!sel) {
      if (!formatPanelPinned) return;
      const cursor = readComposerRange();
      if (!cursor) return;
      const pair = open + close;
      replaceComposerRange(cursor.start, cursor.end, pair,
        { start: cursor.start + open.length, end: cursor.start + open.length });
      return;
    }
    const selected = text.slice(sel.start, sel.end);
    if (selected.length > open.length + close.length && selected.startsWith(open) && selected.endsWith(close)) {
      const inner = selected.slice(open.length, selected.length - close.length);
      replaceComposerRange(sel.start, sel.end, inner, { start: sel.start, end: sel.start + inner.length });
      return;
    }
    if (text.slice(0, sel.start).endsWith(open) && text.slice(sel.end).startsWith(close)) {
      replaceComposerRange(sel.start - open.length, sel.end + close.length, selected,
        { start: sel.start - open.length, end: sel.end - open.length });
      return;
    }
    const wrapped = open + selected + close;
    replaceComposerRange(sel.start, sel.end, wrapped, { start: sel.start, end: sel.start + wrapped.length });
  }

  // 引用：给选区/光标所在行加/去行首 "> "（输入框是单行，粘贴的多行也能按行处理）。
  // 没选中时光标挪到 "> " 后面，接着打字就是引用。
  function applyQuote() {
    const range = readComposerSelection() ?? composerSelRef.current ?? readComposerRange();
    if (!range) return;
    const collapsed = range.start === range.end;
    const lineStart = text.lastIndexOf('\n', range.start - 1) + 1;
    const nextBreak = text.indexOf('\n', range.end);
    const lineEnd = nextBreak === -1 ? text.length : nextBreak;
    if (text.slice(lineStart, lineEnd).startsWith('> ')) {
      replaceComposerRange(lineStart, lineStart + 2, '',
        collapsed
          ? { start: Math.max(lineStart, range.start - 2), end: Math.max(lineStart, range.start - 2) }
          : { start: lineStart, end: lineEnd - 2 });
    } else {
      replaceComposerRange(lineStart, lineStart, '> ',
        collapsed
          ? { start: range.start + 2, end: range.start + 2 }
          : { start: lineStart, end: lineEnd + 2 });
    }
  }

  // 纯文本：把选区里的标记全拆掉、字留下来（剧透的字也留下来，不变 •••）。
  // 没选中文字时拆整段草稿的标记，与其他格式项「没选区也能按」的口径一致。
  function applyPlain() {
    const sel = readComposerSelection() ?? composerSelRef.current;
    if (!sel) {
      const plain = unwrapRichText(text);
      if (plain === text) return;
      replaceComposerRange(0, text.length, plain, { start: 0, end: plain.length });
      return;
    }
    const selected = text.slice(sel.start, sel.end);
    const plain = unwrapRichText(selected);
    if (plain === selected) return;
    replaceComposerRange(sel.start, sel.end, plain, { start: sel.start, end: sel.start + plain.length });
  }

  // 日期：在选区处插今天（2026年11月17日），光标挪到日期后面。
  // 没选中时直接插在光标处。
  function applyDate() {
    const range = readComposerSelection() ?? composerSelRef.current ?? readComposerRange();
    if (!range) return;
    const date = formatTodayZh();
    replaceComposerRange(range.start, range.end, date, { start: range.start + date.length, end: range.start + date.length });
  }

  // 链接：把选中的文字变成 [文字](网址)，选中整段方便再套格式。
  // 没选中时把 [文字](网址) 插在光标处、选中整段。
  function applyLink(label: string, url: string) {
    setLinkDialogOpen(false);
    const range = composerSelRef.current ?? readComposerSelection() ?? readComposerRange();
    if (!range) return;
    const linked = `[${label}](${url})`;
    replaceComposerRange(range.start, range.end, linked, { start: range.start, end: range.start + linked.length });
  }

  // 创建@：选中的文字变成 @[文字](成员id)，点开进对方主页。
  // 没选中时用成员名字做文字、插在光标处。
  function applyMention(memberId: string) {
    const range = composerSelRef.current ?? readComposerSelection() ?? readComposerRange();
    if (!range) return;
    const selected = range.start !== range.end ? text.slice(range.start, range.end) : null;
    const label = selected ?? mentionOptions.find(option => option.value === memberId)?.label ?? '成员';
    const mention = `@[${label}](${memberId})`;
    replaceComposerRange(range.start, range.end, mention, { start: range.start, end: range.start + mention.length });
  }

  function openMessageEffectsPicker(mode: 'text' | 'attachment' = 'text') {
    if (effectsPickerOpen || uploading || recording || (mode === 'text' && !text.trim())) return;
    if (mode === 'attachment') setShowStickers(false);
    setEffectsPickerMode(mode);
    setEffectsPickerSelection(null);
    setEffectsPickerOpen(true);
  }

  function startAttachmentButtonPress(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    attachmentHoldTriggeredRef.current = false;
    if (sendHoldTimerRef.current !== null) window.clearTimeout(sendHoldTimerRef.current);
    sendHoldTimerRef.current = window.setTimeout(() => {
      sendHoldTimerRef.current = null;
      attachmentHoldTriggeredRef.current = true;
      openMessageEffectsPicker('attachment');
    }, 480);
  }

  function endAttachmentButtonPress() {
    if (sendHoldTimerRef.current !== null) window.clearTimeout(sendHoldTimerRef.current);
    sendHoldTimerRef.current = null;
  }

  function handleAttachmentButtonClick() {
    if (attachmentHoldTriggeredRef.current) {
      attachmentHoldTriggeredRef.current = false;
      return;
    }
    setShowStickers(value => !value);
    setShowStickerEmojis(false);
  }

  function startSendButtonPress(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    sendHoldTriggeredRef.current = false;
    if (sendHoldTimerRef.current !== null) window.clearTimeout(sendHoldTimerRef.current);
    sendHoldTimerRef.current = window.setTimeout(() => {
      sendHoldTimerRef.current = null;
      sendHoldTriggeredRef.current = true;
      openMessageEffectsPicker();
    }, 480);
  }

  function endSendButtonPress() {
    if (sendHoldTimerRef.current !== null) window.clearTimeout(sendHoldTimerRef.current);
    sendHoldTimerRef.current = null;
  }

  function handleSendButtonClick() {
    if (sendHoldTriggeredRef.current) {
      sendHoldTriggeredRef.current = false;
      return;
    }
    send();
  }

  // B7 草稿持久化：按会话存 localStorage，防抖保存、进会话恢复、发送成功清除。
  useEffect(() => {
    if (!cid) return;
    try {
      const draft = localStorage.getItem('qz-chat-draft-' + cid);
      if (draft) setText(draft);
    } catch { /* 本地存储不可用时静默 */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cid]);

  useEffect(() => {
    if (!cid) return;
    if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current);
    draftTimerRef.current = window.setTimeout(() => {
      try {
        if (text) localStorage.setItem('qz-chat-draft-' + cid, text);
        else localStorage.removeItem('qz-chat-draft-' + cid);
      } catch { /* 静默 */ }
    }, 300);
    return () => { if (draftTimerRef.current !== null) window.clearTimeout(draftTimerRef.current); };
  }, [text, cid]);

  function send(effect: ChatBubbleEffect | null = null) {
    // F4：受限时不入队（输入区已置灰，这里是防键盘/特效面板绕过）。
    if (chatBlocked) return;
    // 工单 #55 第 10 批 499/498：已解散群只读、被群禁言不可发言。
    if (isGroup && groupDissolvedAt !== null) { setError('该群已解散，无法发送消息。'); return; }
    if (isGroup && roomMuted) { setError('你已被禁言，暂时无法在本群发言。'); return; }
    const b = text.trim();
    if (!b || !cid) return;
    try { localStorage.removeItem('qz-chat-draft-' + cid); } catch { /* 静默 */ }
    notifyTyping('');
    const effectLength = effect ? withChatBubbleEffect('', effect).length : 0;
    const maxBodyLength = 2000 - effectLength;
    const normalizedBody = Array.from(b).slice(0, maxBodyLength).join('');
    if (normalizedBody.length < b.length) toast.info('这条特效消息已按 2000 字符上限截短。');
    const entry = queueOutgoing(normalizedBody, effect);
    if (effect?.startsWith('screen-')) {
      setActiveScreenEffect({ kind: effect.slice(7) as ScreenEffectKind, messageId: entry.tempKey, replay: ++screenEffectReplayRef.current });
    }
    setText('');
    setComposerSel(null);
    composerSelRef.current = null;
    setFormatPanelPinned(false);
    setFormatMoreOpen(false);
    inputRef.current?.focus();
  }

  async function toggleReaction(messageId: number, reaction: string) {
    const matchesCurrent = (item: ChatReaction) =>
      item.message_id === messageId && item.profile_id === me && item.reaction === reaction;
    const existing = reactions.find(matchesCurrent);
    const optimisticRow: ChatReaction = {
      message_id: messageId,
      profile_id: me,
      reaction,
      created_at: new Date().toISOString(),
    };

    // Reflect the Tapback immediately instead of reloading the entire conversation first.
    setReactions(current => {
      if (existing) return current.filter(item => !matchesCurrent(item));
      if (current.some(matchesCurrent)) return current;
      return [...current, optimisticRow];
    });

    const { error: writeError } = existing
      ? await supabase.from('message_reactions').delete()
          .eq('message_id', messageId).eq('profile_id', me).eq('reaction', reaction)
      : await supabase.from('message_reactions').insert({
          message_id: messageId, profile_id: me, reaction,
        });

    if (writeError) {
      // Roll back only this Tapback; leave unrelated reaction updates untouched.
      setReactions(current => {
        if (existing) return current.some(matchesCurrent) ? current : [...current, existing];
        return current.filter(item => !(matchesCurrent(item) && item.created_at === optimisticRow.created_at));
      });
      setError((existing ? '取消回应失败：' : '发送回应失败：') + writeError.message);
      return;
    }

    // Refresh only this message's reactions, not messages, read receipts and conversation settings.
    const { data: rows, error: refreshError } = await supabase
      .from('message_reactions')
      .select('message_id,profile_id,reaction,created_at')
      .eq('message_id', messageId);
    if (!refreshError) {
      setReactions(current => [
        ...current.filter(item => item.message_id !== messageId),
        ...((rows ?? []) as ChatReaction[]),
      ]);
    }
  }

  async function saveEdit(messageId: number) {
    const body = editingText.trim();
    if (!body) { setError('消息内容不能为空。'); return; }
    const original = msgs.find(message => message.id === messageId);
    const originalEffect = original ? getChatBubbleEffect(original.body) : null;
    const effectLength = originalEffect ? withChatBubbleEffect('', originalEffect).length : 0;
    const normalizedBody = Array.from(body).slice(0, 2000 - effectLength).join('');
    const preservedBody = withChatBubbleEffect(normalizedBody, originalEffect);
    const { error: editError } = await supabase.rpc('edit_chat_message', {
      p_message_id: messageId, p_body: preservedBody,
    });
    if (editError) { setError('编辑失败：' + editError.message); return; }
    setEditingId(null);
    setEditingText('');
    await refreshMessageById(messageId);
  }

  async function withdrawMessage(messageId: number) {
    // 工单 #55 第 10 批 500：群消息走 recall_room_message（本人、群主、
    // 群管、站管可撤；行不删，只清正文打撤回标记）；私聊仍走 delete_chat_message。
    const inGroup = isGroupRef.current;
    const ok = await confirmDialog(inGroup ? '确定撤回这条群消息吗？撤回后群成员都无法再查看原内容。' : '确定撤回这条消息吗？撤回后对话双方都无法再查看原内容。', { confirmText: '确认撤回', danger: true });
    if (!ok) return;
    // 点确认即真删（2026-12-20 云浏览器实测复查：上轮只靠 onCommit 不够——
    // 库的 detach 在动画开始时调没错，但“动画开始”在现抓快照之后，现抓
    // 实测约 1 秒，点确认后气泡像素 1 秒纹丝不动。所以这里分三步走，
    // 一步都不等快照和动画：
    // 1) 点确认瞬间行先隐身（视觉上消息立刻没了），RPC 同一刻发出；
    // 2) detach 时把消息从列表拿掉，粒子用删除前抓的快照在原位飞散 1100ms；
    // 3) 动画播完再结算 RPC：失败把原消息插回原位并报错，成功拉回占位。
    // 行隐身必须可验证（2026-12-20 第二轮复验：慢的那组采样像素纹丝
    // 不动，静态读代码找不到还原机制）：隐身后立即读一次 computed
    // opacity，没隐掉就直接把消息从列表拿掉，别等 detach 和动画——
    // detach 晚（现抓约 1 秒）就全晚。拿掉后 RPC 失败仍按下面逻辑插回
    // 原位，不丢消息；粒子没了也认——消息立刻消失优先于粒子。
    // 占位必须等动画播完才拉回：早拉的话实时 UPDATE 会先把占位并进
    // 隐身的行里，detach 再把它拿掉，占位就再也回不来了。
    // RPC 失败时把原消息插回原位，只报失败，不丢消息。
    const original = msgsRef.current.find(item => item.id === messageId);
    const bubble = findBubbleEl(messageId)
      ?? document.querySelector<HTMLElement>(`.im-bubble[data-message-id="${messageId}"]`);
    const rowEl = findMessageEl(messageId);
    if (rowEl) {
      rowEl.style.opacity = '0';
      let hidden = false;
      try {
        hidden = window.getComputedStyle(rowEl).opacity === '0';
      } catch {
        hidden = false;
      }
      if (!hidden) {
        console.warn('[disintegrate] row hide failed');
        removeMessageById(messageId);
      }
    }
    const recall = inGroup
      ? supabase.rpc('recall_room_message', { p_message_id: messageId })
      : supabase.rpc('delete_chat_message', { p_message_id: messageId });
    const recallError = recall.then(
      ({ error }) => error ?? null,
      (caught: unknown) => (caught instanceof Error ? caught : new Error(String(caught))),
    );
    await disintegrateElement(bubble, { onCommit: () => removeMessageById(messageId) });
    const deleteError = await recallError;
    if (deleteError) {
      if (original) mergeMessages([original]);
      setError('撤回失败：' + deleteError.message);
      return;
    }
    await refreshMessageById(messageId);
  }

  async function copyMessage(message: ChatMessage) {
    const content = message.deleted_at ? '消息已撤回' : messageSummary(message);
    try {
      await navigator.clipboard.writeText(content);
      setActionFor(null);
      toast.success('已复制');
    } catch {
      toast.error('复制失败，请检查浏览器剪贴板权限。');
    }
  }

  // 工单 #55 第 10 批 495：点“已读 N 人”看谁已读（get_room_message_reads）。
  async function openReadersSheet(messageId: number) {
    setReadersSheet({ messageId, entries: [], loading: true });
    const { data, error } = await supabase.rpc('get_room_message_reads', { p_message_id: messageId });
    if (error) {
      setReadersSheet(null);
      toast.error('读取已读名单失败，请稍后重试。');
      return;
    }
    setReadersSheet({ messageId, entries: (data ?? []) as RoomReadEntry[], loading: false });
  }

  async function openForwardPicker(message: ChatMessage) {
    if (message.deleted_at || (message.expires_at && new Date(message.expires_at).getTime() <= Date.now())) {
      toast.info('这条消息已撤回或过期，无法转发。');
      return;
    }
    setActionFor(null);
    setTapbackAnchor(null);
    setForwardingMessageId(message.id);
    setForwardTargets([]);
    setSelectedForwardIds([]);
    setForwardSearch('');
    setForwardProgress('');
    setForwardTargetsLoading(true);

    try {
      const [directResult, groupResult] = await Promise.all([
        supabase.rpc('my_conversations'),
        supabase.rpc('my_group_conversations'),
      ]);
      if (directResult.error) throw directResult.error;
      if (groupResult.error) throw groupResult.error;

      const directTargets = ((directResult.data ?? []) as Array<{
        conversation_id: number;
        username: string | null;
        display_name: string | null;
        last_message_at: string | null;
        conversation_created_at: string;
      }>).map(item => ({
        conversationId: Number(item.conversation_id),
        label: item.display_name?.trim() || item.username?.trim() || '私聊',
        isGroup: false,
        lastMessageAt: item.last_message_at ?? item.conversation_created_at ?? null,
      }));

      const groupTargets = ((groupResult.data ?? []) as Array<{
        conversation_id: number;
        group_name: string | null;
        member_count: number;
        last_message_at: string | null;
        conversation_created_at: string;
      }>).map(item => ({
        conversationId: Number(item.conversation_id),
        label: item.group_name?.trim() || '群聊',
        isGroup: true,
        memberCount: Number(item.member_count) || 0,
        lastMessageAt: item.last_message_at ?? item.conversation_created_at ?? null,
      }));

      const targets = [...directTargets, ...groupTargets]
        .filter(item => Number.isSafeInteger(item.conversationId) && item.conversationId > 0
          && item.conversationId !== Number(cid))
        .sort((a, b) => new Date(b.lastMessageAt ?? 0).getTime() - new Date(a.lastMessageAt ?? 0).getTime());
      setForwardTargets(targets);
      if (targets.length === 0) toast.info('暂时没有其他可转发的会话。');
    } catch (loadError) {
      console.error('load forwarding targets failed', loadError);
      toast.error('会话列表加载失败，请稍后重试。');
      setForwardingMessageId(null);
    } finally {
      setForwardTargetsLoading(false);
    }
  }

  function closeForwardPicker() {
    if (forwardBusy) return;
    setForwardingMessageId(null);
    setForwardSearch('');
    setSelectedForwardIds([]);
    setForwardProgress('');
  }

  function toggleForwardTarget(conversationId: number) {
    setSelectedForwardIds(current => {
      if (current.includes(conversationId)) return current.filter(id => id !== conversationId);
      if (current.length >= 5) {
        toast.info('一次最多转发到 5 个会话。');
        return current;
      }
      return [...current, conversationId];
    });
  }

  async function sendForwardedMessage() {
    if (forwardBusy || forwardingMessageId === null || selectedForwardIds.length === 0) return;
    const source = msgsById.get(forwardingMessageId);
    if (!source || source.deleted_at) {
      toast.error('原消息已不可用，无法转发。');
      closeForwardPicker();
      return;
    }
    const targets = selectedForwardIds
      .map(id => forwardTargets.find(target => target.conversationId === id))
      .filter((target): target is ForwardDestination => Boolean(target));
    if (!targets.length) return;

    setForwardBusy(true);
    setForwardProgress('正在检查原消息…');
    let attachmentPlan: ReturnType<typeof createChatForwardAttachmentPlan>;
    const downloadedAssets: Array<{ blob: Blob; fileName: string; mimeType: string }> = [];

    try {
      attachmentPlan = createChatForwardAttachmentPlan(source.body, source.conversation_id);
      if (attachmentPlan) {
        setForwardProgress('正在读取原附件…');
        for (const path of attachmentPlan.sourcePaths) {
          const { data, error: downloadError } = await supabase.storage.from('chat-media').download(path);
          if (downloadError || !data) throw downloadError ?? new Error('原附件暂时无法读取。');
          const fileName = path.split('/').pop() || 'forwarded-file';
          downloadedAssets.push({
            blob: data,
            fileName,
            mimeType: data.type || 'application/octet-stream',
          });
        }
      }
    } catch (prepareError) {
      console.error('prepare forwarded message failed', prepareError);
      toast.error(prepareError instanceof Error ? prepareError.message : '原消息准备失败，请重试。');
      setForwardBusy(false);
      setForwardProgress('');
      return;
    }

    const failures: Array<{ id: number; label: string; reason: string }> = [];
    let succeeded = 0;

    for (let index = 0; index < targets.length; index += 1) {
      const target = targets[index];
      const uploadedPaths: string[] = [];
      try {
        let forwardedMediaBody: string | null = null;
        if (attachmentPlan) {
          const destinationPaths: string[] = [];
          for (let assetIndex = 0; assetIndex < downloadedAssets.length; assetIndex += 1) {
            const asset = downloadedAssets[assetIndex];
            setForwardProgress(`正在复制附件：${target.label}（${index + 1}/${targets.length}）`);
            const forwardedFile = new File([asset.blob], asset.fileName, { type: asset.mimeType });
            const newPath = await uploadMediaWithProgress(
              'chat-media',
              forwardedFile,
              `${target.conversationId}/${me}`,
            );
            uploadedPaths.push(newPath);
            destinationPaths.push(newPath);
          }
          forwardedMediaBody = attachmentPlan.buildBody(destinationPaths);
        }

        setForwardProgress(`正在发送到：${target.label}（${index + 1}/${targets.length}）`);
        const { error: forwardError } = await supabase.rpc('forward_chat_message', {
          p_source_message_id: source.id,
          p_target_conversation_id: target.conversationId,
          p_forwarded_media_body: forwardedMediaBody ?? undefined,
        });
        if (forwardError) throw forwardError;
        succeeded += 1;
      } catch (forwardError) {
        console.error('forward message failed', target.conversationId, forwardError);
        if (uploadedPaths.length) {
          const { error: cleanupError } = await supabase.storage.from('chat-media').remove(uploadedPaths);
          if (cleanupError) console.warn('forwarded media cleanup failed', cleanupError);
        }
        failures.push({
          id: target.conversationId,
          label: target.label,
          reason: forwardError instanceof Error ? forwardError.message : '发送失败',
        });
      }
    }

    setForwardBusy(false);
    setForwardProgress('');
    if (succeeded > 0) toast.success(`已成功转发到 ${succeeded} 个会话。`);
    if (failures.length > 0) {
      setSelectedForwardIds(failures.map(item => item.id));
      toast.error(`有 ${failures.length} 个会话转发失败，请检查后重试。`);
      return;
    }
    closeForwardPicker();
  }

  function beginReply(message: ChatMessage) {
    setReplyTarget(message);
    inputRef.current?.focus();
  }

  // B6 引用点跳：定位原消息并高亮 1.2s；不在已加载范围时逐页补载到该消息。
  async function jumpToMessage(targetId: number) {
    const locate = () => {
      const el = findMessageEl(targetId);
      const feed = feedRef.current;
      if (!el || !feed) return false;
      const elRect = el.getBoundingClientRect();
      const feedRect = feed.getBoundingClientRect();
      const target = feed.scrollTop + (elRect.top - feedRect.top) - (feed.clientHeight - elRect.height) / 2;
      animateFeedScroll(target, reduceMotion ? 'auto' : 'smooth');
      setHighlightId(targetId);
      window.setTimeout(() => setHighlightId(current => (current === targetId ? null : current)), 1200);
      return true;
    };
    if (locate()) return;
    for (let round = 0; round < 60; round += 1) {
      if (!hasMoreOlderRef.current) break;
      await loadOlder();
      await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
      if (locate()) return;
      const oldest = msgsRef.current[0];
      if (oldest && oldest.id <= targetId && !msgsRef.current.some(message => message.id === targetId)) break;
    }
    toast.info('原消息不在已加载范围内，可能已被撤回或太久远。');
  }

  // 菜单实测钳制：估高不准时把最后一项推出视口裁掉（体检 4-A），挂载后实测钳回。
  useEffect(() => {
    if (actionFor === null || !tapbackAnchor) return;
    const raf = requestAnimationFrame(() => {
      const sheet = contextSheetRef.current;
      if (!sheet) return;
      const rect = sheet.getBoundingClientRect();
      const vh = window.innerHeight;
      const vw = window.innerWidth;
      let { menuTop, menuLeft } = tapbackAnchor;
      // 菜单不得压住反应 dock：纵向重叠时整卡挪到 dock 的另一侧。
      const dock = document.querySelector('.im-tapback-dock');
      if (dock) {
        const dockRect = dock.getBoundingClientRect();
        const overlapsDock = rect.bottom > dockRect.top - 8 && rect.top < dockRect.bottom + 8
          && rect.right > dockRect.left && rect.left < dockRect.right;
        if (overlapsDock) {
          menuTop = rect.top < dockRect.top
            ? dockRect.top - 8 - rect.height
            : dockRect.bottom + 8;
        }
      }
      if (rect.bottom > vh - 12) menuTop -= rect.bottom - (vh - 12);
      if (rect.top < 12) menuTop += 12 - rect.top;
      if (rect.right > vw - 12) menuLeft -= rect.right - (vw - 12);
      if (rect.left < 12) menuLeft += 12 - rect.left;
      if (menuTop !== tapbackAnchor.menuTop || menuLeft !== tapbackAnchor.menuLeft) {
        setTapbackAnchor({ ...tapbackAnchor, menuTop, menuLeft });
      }
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFor]);

  // B9：长按菜单打开期间，旋转/键盘变化时按消息元素重算坐标。
  useEffect(() => {
    if (actionFor === null) return;
    const recompute = () => {
      const el = findBubbleEl(actionFor);
      if (el) openMessageActions(actionFor, el);
    };
    window.addEventListener('resize', recompute);
    window.visualViewport?.addEventListener('resize', recompute);
    return () => {
      window.removeEventListener('resize', recompute);
      window.visualViewport?.removeEventListener('resize', recompute);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionFor]);

  const handleMediaEnded = useCallback((messageId: number) => {
    // Ignore delayed ended events from a player that has already been replaced by another.
    if (activeMediaIdRef.current !== null && activeMediaIdRef.current !== messageId) return;
    activeMediaIdRef.current = null;
    // 用户已上翻读历史时不自动滚到下一条媒体（审计 O8）。
    if (!stickToBottomRef.current) return;

    const currentMessages = msgsRef.current;
    const nextMessageId = findNextChatMediaMessageId(currentMessages, messageId);
    if (nextMessageId === null) {
      setAutoPlayMediaId(null);
      return;
    }
    setAutoPlayMediaId(nextMessageId);
    const el = findMessageEl(nextMessageId);
    const feed = feedRef.current;
    if (el && feed) {
      const elRect = el.getBoundingClientRect();
      const feedRect = feed.getBoundingClientRect();
      const target = feed.scrollTop + (elRect.top - feedRect.top) - (feed.clientHeight - elRect.height) / 2;
      animateFeedScroll(target, reduceMotion ? 'auto' : 'smooth');
    }
  }, [findMessageEl, animateFeedScroll, reduceMotion]);

  const handleMediaAutoplayBlocked = useCallback((messageId: number) => {
    setAutoPlayMediaId(current => current === messageId ? null : current);
    toast.info('浏览器限制了自动连续播放，点按播放即可继续。');
  }, []);

  function messageSummary(message?: ChatMessage | null) {
    if (!message || message.deleted_at) return '消息已撤回';
    // 隐形墨水在引用条/复制/转发摘要里只露占位符（审计 R3）。
    if (getChatBubbleEffect(message.body) === 'invisible-ink') return '•••';
    const body = stripChatBubbleEffect(message.body);
    if (body.startsWith('[[im-image:')) return '图片';
    if (body.startsWith('[[im-audio:')) return '语音';
    if (body.startsWith('[[im-video:')) return '视频';
    if (body.startsWith('[[im-file:')) return '文件';
    return stripRichText(body);
  }

  const dateLabel = (value: string, previous?: string) => {
    const current = new Date(value);
    const time = current.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    if (!previous) return dayLabelWithTime(current, time);
    const prior = new Date(previous);
    if (prior.toDateString() !== current.toDateString()) return dayLabelWithTime(current, time);
    // 同一天内的消息不再单独插时间药丸：时间只在气泡内/气泡下显示一次，
    // 避免时间药丸和气泡时间重复出现、把对话撑散。
    return '';
  };

  useEffect(() => {
    if (!showDetails && actionFor === null && !showStickers && forwardingMessageId === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowDetails(false);
        setShowStickers(false);
        setShowStickerEmojis(false);
        setActionFor(null);
        setTapbackAnchor(null);
        if (forwardingMessageId !== null && !forwardBusy) {
          setForwardingMessageId(null);
          setForwardSearch('');
          setSelectedForwardIds([]);
          setForwardProgress('');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showDetails, showStickers, actionFor, forwardingMessageId, forwardBusy]);

  useEffect(() => {
    if (!showStickers) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (attachmentTrayRef.current?.contains(target) || attachmentButtonRef.current?.contains(target)) return;
      setShowStickers(false);
      setShowStickerEmojis(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
  }, [showStickers]);

  useEffect(() => {
    if (showDetails) {
      setShowStickers(false);
      setShowStickerEmojis(false);
    }
  }, [showDetails]);

  const latestOutgoingMessageId = useMemo(() => {
    for (let index = msgs.length - 1; index >= 0; index -= 1) {
      if (msgs[index].sender_id === me) return msgs[index].id;
    }
    return null;
  }, [msgs, me]);
  const typingNames = Object.values(typingMembers);
  const groupMemberById = useMemo(() => new Map(groupMembers.map(member => [member.id, member])), [groupMembers]);
  const typingLabel = formatChatTypingLabel(typingNames, isGroup);
  useEffect(() => {
    if (typingLabel && stickToBottomRef.current) {
      requestAnimationFrame(() => scrollToBottomRef.current?.('auto'));
    }
  }, [typingLabel]);
  const typingDisplayLabel = isGroup ? typingLabel : (typingLabel ? `${name} 正在输入…` : '');
  // Telegram 风格顶栏状态行：正在输入优先；本站没有在线/最后上线数据，
  // 不编造“在线”，1 对 1 显示 @用户名、群聊显示成员数。
  const headerStatus = typingDisplayLabel
    || (isGroup
      ? (groupMembers.length > 0 ? groupMembers.length + ' 位成员' : '')
      : (peer?.username ? '@' + peer.username : ''));
  const forwardSourceMessage = forwardingMessageId === null ? null : msgsById.get(forwardingMessageId) ?? null;
  const normalizedForwardSearch = forwardSearch.trim().toLocaleLowerCase();
  const filteredForwardTargets = forwardTargets.filter(target =>
    target.label.toLocaleLowerCase().includes(normalizedForwardSearch)
      || (target.isGroup ? '群聊' : '私聊').includes(normalizedForwardSearch),
  );

  const wallpaperUrl = useSignedUrl('chat-media', backgroundPath);
  const chatWallpaper = backgroundPath && wallpaperUrl
    ? `linear-gradient(180deg, rgba(6,18,28,.24) 0%, rgba(6,18,28,.08) 48%, rgba(6,18,28,.16) 100%), url("${wallpaperUrl}") center / cover no-repeat`
    : ({
        default: '#ffffff',
        sky: 'linear-gradient(155deg,#f5faff 0%,#eaf3ff 52%,#f9fbff 100%)',
        lavender: 'radial-gradient(ellipse at 78% 18%,rgba(207,195,245,.34),transparent 42%),linear-gradient(145deg,#fff 0%,#f5f1ff 100%)',
        mint: 'radial-gradient(ellipse at 18% 80%,rgba(181,225,211,.28),transparent 42%),linear-gradient(145deg,#fff 0%,#eef9f5 100%)',
        sunset: 'radial-gradient(ellipse at 88% 16%,rgba(255,211,190,.28),transparent 42%),linear-gradient(145deg,#fff 0%,#fff3ed 100%)',
        night: 'radial-gradient(ellipse at 50% -6%,rgba(64,156,255,.5),transparent 46%),radial-gradient(ellipse at 88% 34%,rgba(38,190,190,.22),transparent 40%),linear-gradient(180deg,#0a2a4a 0%,#06182e 55%,#030a19 100%)',
      } as Record<string, string>)[chatBackground] ?? '#ffffff';

  // A6 壁纸亮度自适应：预设标注亮度，自定义照片 canvas 采样平均亮度，
  // 阈值 0.65 切 data-wallpaper-tone，气泡/顶栏/输入区 token 整套切换。
  useEffect(() => {
    const presetLuminance: Record<string, number> = {
      default: 0.98, sky: 0.95, lavender: 0.93, mint: 0.94, sunset: 0.9, night: 0.08,
    };
    if (!backgroundPath) {
      setWallpaperTone((presetLuminance[chatBackground] ?? 0.98) > 0.65 ? 'light' : 'dark');
      return;
    }
    // 签名 URL 未就绪时壁纸回退为白色，先按浅色 tone 渲染，避免旧的深色
    // tone 残留在白背景上（黑条开关/深气泡/灰玻璃与白背景打架）。
    if (!wallpaperUrl) { setWallpaperTone('light'); return; }
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(wallpaperUrl);
        if (!response.ok) throw new Error('wallpaper fetch failed');
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('wallpaper decode failed'));
          img.src = objectUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 16, 16);
        URL.revokeObjectURL(objectUrl);
        const pixels = ctx.getImageData(0, 0, 16, 16).data;
        let total = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          total += (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) / 255;
        }
        const luminance = total / (pixels.length / 4);
        if (alive) setWallpaperTone(luminance * 0.84 > 0.65 ? 'light' : 'dark');
      } catch {
        if (alive) setWallpaperTone('light');
      }
    })();
    return () => { alive = false; };
  }, [chatBackground, backgroundPath, wallpaperUrl]);

  // Paint the active conversation wallpaper on the full-screen shell as well as
  // the chat surface, so safe-area and viewport-height differences never expose
  // the app's underlying black canvas above or below the conversation.
  useEffect(() => {
    const page = pageRef.current;
    const shell = page?.closest<HTMLElement>('.chat-shell');
    if (!shell) return;
    const previous = {
      background: shell.style.background,
      backgroundSize: shell.style.backgroundSize,
      backgroundPosition: shell.style.backgroundPosition,
      backgroundRepeat: shell.style.backgroundRepeat,
    };
    shell.style.background = chatWallpaper;
    shell.style.backgroundSize = 'cover';
    shell.style.backgroundPosition = 'center 56%';
    shell.style.backgroundRepeat = 'no-repeat';
    return () => {
      shell.style.background = previous.background;
      shell.style.backgroundSize = previous.backgroundSize;
      shell.style.backgroundPosition = previous.backgroundPosition;
      shell.style.backgroundRepeat = previous.backgroundRepeat;
    };
  }, [chatWallpaper]);

  // Telegram 风格：输入区改扁平白条，不再用 WebGL 液态玻璃折射胶囊；
  // 顶栏收缩、壁纸、气泡逻辑不受影响。

  // chatscope 渲染：按 5 分钟连组规则把消息攒成 MessageGroup，
  // 日期分隔与纯日期系统行用 MessageSeparator；气泡本体仍是本站
  // .im-bubble（反应/引用/隐形墨水/媒体全在 CustomContent 里）。
  const buildMessageListItems = () => {
    const items: React.ReactNode[] = [];
    let group: { key: string; direction: 'outgoing' | 'incoming'; nodes: React.ReactNode[] } | null = null;
    const flushGroup = () => {
      if (!group) return;
      const current = group;
      items.push(
        <MessageGroup key={current.key} direction={current.direction}>
          <MessageGroup.Messages>{current.nodes}</MessageGroup.Messages>
        </MessageGroup>,
      );
      group = null;
    };
    msgs.forEach((m, i) => {
      const parent = m.reply_to_id ? msgsById.get(m.reply_to_id) ?? null : null;
      const groups = reactionsByMessage.get(m.id) ?? [];
      const mine = m.sender_id === me;
      const previousMessage = msgs[i - 1];
      const nextMessage = msgs[i + 1];
      // 主线同步：纯日期消息按系统分隔行渲染，不参与气泡连组。
      const previousIsDateOnly = previousMessage
        ? parseChatDateOnlyLabel(previousMessage.body, previousMessage.created_at) !== null
        : false;
      const nextIsDateOnly = nextMessage
        ? parseChatDateOnlyLabel(nextMessage.body, nextMessage.created_at) !== null
        : false;
      const samePrevious = Boolean(previousMessage
        && !previousIsDateOnly
        && previousMessage.sender_id === m.sender_id
        && !dateLabel(m.created_at, previousMessage.created_at)
        && new Date(m.created_at).getTime() - new Date(previousMessage.created_at).getTime() <= 300000);
      const sameNext = Boolean(nextMessage
        && !nextIsDateOnly
        && nextMessage.sender_id === m.sender_id
        && !dateLabel(nextMessage.created_at, m.created_at)
        && new Date(nextMessage.created_at).getTime() - new Date(m.created_at).getTime() <= 300000);
      const deleted = Boolean(m.deleted_at);
      // 正在消失的消息即使已被清理打上 deleted_at，也继续显示原文，不中途变成“撤回”。
      const displayBody = deleted && !vanishingIds.has(m.id) ? (mine ? '你撤回了一条消息' : '对方撤回了一条消息') : m.body;
      const dateOnlyLabel = !deleted && editingId !== m.id
        ? parseChatDateOnlyLabel(m.body, m.created_at)
        : null;
      if (dateOnlyLabel) {
        flushGroup();
        items.push(<MessageSeparator key={'day-' + m.id} className="im-day im-day-system">{dateOnlyLabel}</MessageSeparator>);
        return;
      }
      // 日期分隔行已带时间时，气泡内不再重复显示。
      const dateSeparatorLabel = dateLabel(m.created_at, msgs[i - 1]?.created_at);
      if (dateSeparatorLabel) {
        flushGroup();
        items.push(<MessageSeparator key={'sep-' + m.id} className="im-day">{dateSeparatorLabel}</MessageSeparator>);
      }
      const showTime = !samePrevious && !dateSeparatorLabel;
      const inlineMeta = editingId !== m.id && showTime && canShowInlineMeta(displayBody, Boolean(m.reply_to_id));
      // 工单 #55 第 10 批 495：群聊逐条已读数（mark_room_message_read 返回值），
      // 有数就按条显示；没数时最新一条回落到水位式已读人数，不编造。
      const perMessageReadCount = isGroup ? roomReadCounts[m.id] : undefined;
      const groupReadCount = isGroup && mine
        ? (perMessageReadCount !== undefined ? perMessageReadCount : (m.id === latestOutgoingMessageId ? groupReadMemberCount : undefined))
        : undefined;
      const receiptLabel = mine && userPreferences.chat.showReadReceipts
        ? (isGroup
          ? (groupReadCount !== undefined ? (groupReadCount > 0 ? `已读 ${groupReadCount} 人` : '已送达') : '')
          : (m.id === latestOutgoingMessageId
            ? (otherLastReadMessageId !== null && otherLastReadMessageId >= m.id ? '已读' : '已送达')
            : ''))
        : '';
      // Telegram 双勾：每条自己消息都带，读过变实色；群聊只有最新一条能按
      // 已读人数判定，其余按已送达显示（服务端不给逐条已读数，不编造）。
      // 关掉「已读回执」偏好时不画双勾，与原文字回执同一开关。
      const isRead = mine && userPreferences.chat.showReadReceipts && (isGroup
        ? (groupReadCount !== undefined && groupReadCount > 0)
        : (otherLastReadMessageId !== null && otherLastReadMessageId >= m.id));
      const position = samePrevious && sameNext ? 'normal' : samePrevious ? 'last' : sameNext ? 'first' : 'single';
      const senderName = mine ? '我' : isGroup
        ? (groupMemberById.get(m.sender_id)?.display_name ?? groupMemberById.get(m.sender_id)?.username ?? '群成员')
        : name;
      const node = (
        <Message
          key={m.id}
          model={{ direction: mine ? 'outgoing' : 'incoming', position, sender: senderName, sentTime: messageTimeLabel(m.created_at) }}
          className={'im-msg' + (freshId === m.id ? ' im-msg-fresh' : '') + (highlightId === m.id ? ' im-msg-highlight' : '') + (swappedIdsRef.current.has(m.id) ? ' im-msg-static' : '') + (vanishingIds.has(m.id) ? ' im-msg-vanishing' : '')}
          data-message-id={m.id}
          onAnimationEnd={() => { if (freshId === m.id) setFreshId(null); }}
          onContextMenu={event => { const bubble = event.currentTarget.querySelector<HTMLElement>('.im-bubble'); if (bubble && !bubble.contains(event.target as Node)) { event.preventDefault(); openMessageActions(m.id, bubble); } }}
        >
          <Message.CustomContent>
            <div className={'im-message-column ' + (mine ? 'mine' : 'theirs')}>
              {isGroup && !mine && !samePrevious && <span className="chatcn-group-sender-name">{groupMemberById.get(m.sender_id)?.display_name ?? groupMemberById.get(m.sender_id)?.username ?? '群成员'}</span>}
              {isGroup && !mine && <span className="im-group-avatar" aria-hidden="true">{!samePrevious && (groupAvatarUrlById.get(m.sender_id) ? <img src={groupAvatarUrlById.get(m.sender_id)} alt="" /> : (groupMemberById.get(m.sender_id)?.display_name ?? groupMemberById.get(m.sender_id)?.username ?? '群').trim().charAt(0))}</span>}
              <div className={'im-bubble ' + (mine ? 'mine' : 'theirs') + (samePrevious ? ' im-bubble-grouped-prev' : '') + (sameNext ? ' im-bubble-grouped-next' : '')}
                data-im-effect={getChatBubbleEffect(m.body) ?? undefined}
                data-message-id={m.id}
                onTouchStart={event => startMessagePress(m.id, event.currentTarget, event, mine)}
                onTouchMove={moveMessagePress}
                onTouchEnd={event => finishMessagePress(event, m, true)}
                onTouchCancel={event => finishMessagePress(event, m, false)}
                onContextMenu={event => { event.preventDefault(); openMessageActions(m.id, event.currentTarget); }}>
                {!deleted && m.forwarded_from_name && <div className="im-forwarded-label"><span aria-hidden="true">↗</span> 转发自 {m.forwarded_from_name}</div>}
                {m.reply_to_id && <button type="button" className="im-reply-quote im-reply-quote-btn" aria-label="定位到原消息" onClick={event => { event.stopPropagation(); void jumpToMessage(m.reply_to_id as number); }}>回复：{messageSummary(parent)}</button>}
                {editingId === m.id ? (
                  <>
                    <textarea className="im-edit-box" value={editingText} maxLength={2000} onChange={event => setEditingText(event.target.value)} aria-label="编辑消息" />
                    <div className="im-edit-actions">
                      <button type="button" className="im-action-btn" onClick={() => saveEdit(m.id)}>保存</button>
                      <button type="button" className="im-action-btn" onClick={() => { setEditingId(null); setEditingText(''); }}>取消</button>
                    </div>
                  </>
                ) : (
                  <MessageContent onMentionClick={openMemberPage} body={displayBody} messageId={m.id} autoPlayMedia={autoPlayMediaId === m.id} onMediaEnded={handleMediaEnded} onMediaAutoplayBlocked={handleMediaAutoplayBlocked} />
                )}
                {inlineMeta && <span className={'im-inline-meta ' + (mine ? 'mine' : 'theirs')}>{messageTimeLabel(m.created_at)}{mine && userPreferences.chat.showReadReceipts && <span className={'tg-checks' + (isRead ? ' is-read' : '')} aria-label={isRead ? '已读' : '已送达'}><SentIcon /></span>}{mine && isGroup && groupReadCount !== undefined && groupReadCount > 0 && <button type="button" className="tg-read-count tg-read-count-btn" onClick={event => { event.stopPropagation(); void openReadersSheet(m.id); }}> · 已读 {groupReadCount} 人</button>}</span>}
                {m.edited_at && !deleted && <div className="im-edited-mark">已编辑</div>}
                {groups.length > 0 && <div className="im-reaction-groups">
                  {groups.map(groupItem => {
                    const mineReacted = groupItem.items.some(item => item.profile_id === me);
                    return <button key={groupItem.reaction} type="button" className={'im-reaction-chip' + (mineReacted ? ' mine' : '')} onClick={() => toggleReaction(m.id, groupItem.reaction)}>{groupItem.reaction} {groupItem.items.length}</button>;
                  })}
                </div>}
              </div>
              {!inlineMeta && (showTime || receiptLabel) && <div className={'im-message-footer ' + (mine ? 'mine' : 'theirs')}>
                {showTime && <span>{messageTimeLabel(m.created_at)}</span>}
                {mine && userPreferences.chat.showReadReceipts && <span className={'tg-checks' + (isRead ? ' is-read' : '')} aria-label={isRead ? '已读' : '已送达'}><SentIcon /></span>}
                {receiptLabel && (mine && isGroup && groupReadCount !== undefined && groupReadCount > 0
                  ? <button type="button" className="tg-read-count-btn" onClick={event => { event.stopPropagation(); void openReadersSheet(m.id); }}>{receiptLabel}</button>
                  : <span>{receiptLabel}</span>)}
              </div>}
            </div>
          </Message.CustomContent>
        </Message>
      );
      if (!group || !samePrevious) {
        flushGroup();
        group = { key: 'g-' + m.id, direction: mine ? 'outgoing' : 'incoming', nodes: [] };
      }
      group.nodes.push(node);
    });
    flushGroup();
    return items;
  };

  // 输入框药丸共用内容：＋ ｜ Aa ｜ 输入框 ｜ 计时器 ｜ 麦克风/发送。
  // 玻璃分支与无玻璃回退分支共用同一份，两边行为永远一致。
  const composerInner = (
    <>
            <button
              ref={attachmentButtonRef}
              type="button"
              className="im-plus"
              aria-label={showStickers ? '关闭附件菜单' : '打开附件菜单'}
              aria-expanded={showStickers}
              aria-controls="chat-attachment-tray"
              disabled={uploading || recording || composerLocked}
              onPointerDown={startAttachmentButtonPress}
              onPointerUp={endAttachmentButtonPress}
              onPointerCancel={endAttachmentButtonPress}
              onPointerLeave={endAttachmentButtonPress}
              onContextMenu={event => { event.preventDefault(); openMessageEffectsPicker('attachment'); }}
              onClick={handleAttachmentButtonClick}
              title={pendingAttachmentEffect ? `下一条媒体：${CHAT_EFFECT_LABELS[pendingAttachmentEffect]}；长按修改` : '单击打开附件，长按设置媒体特效'}
            >{showStickers ? '×' : '＋'}{pendingAttachmentEffect && <span className="im-attachment-effect-indicator" aria-hidden="true">✦</span>}</button>
            <button type="button" className={'im-format-btn' + (showFormatPanel ? ' im-format-btn--on' : '')}
              aria-label={showFormatPanel ? '收起文字格式' : '打开文字格式'} aria-expanded={showFormatPanel}
              title="文字格式" disabled={uploading || recording || composerLocked}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
              onClick={event => {
                // This control only opens/closes the format toolbar. It never applies
                // bold/spoiler formatting and must not pass a click into message content.
                event.stopPropagation();
                if (showFormatPanel) {
                  setFormatPanelPinned(false);
                  setFormatMoreOpen(false);
                  const sel = readComposerSelection() ?? composerSelRef.current;
                  if (sel) {
                    setComposerSel(null);
                    composerSelRef.current = null;
                    inputRef.current?.setSelectionRange(sel.end, sel.end);
                  }
                } else {
                  setFormatPanelPinned(true);
                }
                inputRef.current?.focus({ preventScroll: true });
              }}>Aa</button>
            <textarea ref={inputRef} className="im-input" rows={1} enterKeyHint="send"
              value={text} onChange={e => {
                const next = e.target.value;
                setText(next);
                notifyTyping(next);
                // 工单 #55 第 10 批 496：群聊里打 @ 弹出成员选择器。
                if (isGroup) {
                  const cursor = e.target.selectionStart ?? next.length;
                  setMentionPicker(parseAtQuery(next, cursor));
                  setMentionPickerIndex(0);
                } else if (mentionPicker) {
                  setMentionPicker(null);
                }
              }}
              onKeyDown={event => {
                // @ 选择器开着时：上下键换人、回车选人、Esc 收起，不触发发送。
                if (mentionPicker && isGroup) {
                  if (event.key === 'Escape') { event.preventDefault(); setMentionPicker(null); return; }
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    setMentionPickerIndex(current => {
                      const total = mentionCandidates.length;
                      if (total === 0) return 0;
                      return event.key === 'ArrowDown' ? (current + 1) % total : (current - 1 + total) % total;
                    });
                    return;
                  }
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    const candidate = mentionCandidates[mentionPickerIndex];
                    if (candidate) { event.preventDefault(); applyMentionCandidate(candidate); return; }
                  }
                }
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                send();
              }}
              onPointerDown={() => setFormatMoreOpen(false)}
              onSelect={event => {
                const sel = readComposerSelection();
                setComposerSel(sel);
                // 只记真实选区：点一下之前的字只是挪光标，栏要收起来（composerSel
                // 置 null），但快照不能清——点格式按钮时 Android 会先把选区弄丢，
                // 快照是那一下的唯一依据。
                if (sel) composerSelRef.current = sel;
                // 光标挪动也重算 @ 选择器（点选 @ 段内再打字能继续筛）。
                if (isGroup) {
                  const el = event.currentTarget;
                  setMentionPicker(parseAtQuery(el.value, el.selectionStart ?? el.value.length));
                }
              }}
              onFocus={() => setInputFocused(true)} onBlur={() => setInputFocused(false)}
              placeholder={chatBlocked ? '私聊功能已禁用' : isGroup && groupDissolvedAt !== null ? '该群已解散，仅可查看历史消息' : isGroup && roomMuted ? '你已被禁言，暂时无法在本群发言' : recording ? '正在录音…' : voiceDraft ? '语音已录好，可试听后发送' : uploading ? '正在发送媒体…' : '消息'} disabled={composerLocked || recording || Boolean(voiceDraft) || uploading} maxLength={2000} autoComplete="off" aria-label="输入消息"></textarea>
            {!isGroup && (
              <OptionSheet
                value={disappearingOptionValue(disappearingMode, disappearingSeconds)}
                title="消失的私信"
                buttonContent={
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /><path d="M17.5 3.5 20 6" />
                  </svg>
                }
                buttonAriaLabel={disappearingMode === 'off' ? '设置消失的私信' : `消失的私信：${disappearingButtonLabel(disappearingMode, disappearingSeconds)}`}
                buttonClassName={'im-timer' + (disappearingMode !== 'off' ? ' im-timer--on' : '')}
                buttonStyle={{ justifyContent: 'center', padding: 0 }}
                options={DISAPPEARING_OPTIONS}
                onChange={value => void saveDisappearingOption(value)}
              />
            )}
    </>
  );

  // 通话先站内确认再拨出（2026-12-19 缺陷 2）：顶栏电话图标一点就直接
  // 呼叫，改成 confirmDialog（站内弹窗，绝不用浏览器原生 confirm）
  // 确认后才拨。返回 true 表示已拨出（调用方据此决定是否关资料页）。
  // 已在本次群语音里时点按是“回到通话”，不是新拨出，不弹确认。
  const requestVoiceCall = useCallback(async (): Promise<boolean> => {
    if (!cid) return false;
    if (isGroup) {
      if (groupCallBusy && currentConversationId === Number(cid)) {
        void joinGroupCall(Number(cid), name);
        return true;
      }
      const ok = await confirmDialog(`加入「${name}」的群语音吗？`, { confirmText: '加入' });
      if (!ok) return false;
      void joinGroupCall(Number(cid), name);
      return true;
    }
    if (!peer) return false;
    const ok = await confirmDialog(`给「${name}」打语音电话吗？`, { confirmText: '拨打' });
    if (!ok) return false;
    startCall({ id: peer.id, name, avatarUrl: peerAvatarUrl }, Number(cid));
    return true;
  }, [cid, isGroup, name, peer, peerAvatarUrl, startCall, joinGroupCall, groupCallBusy, currentConversationId]);

  // Telegram 布局：麦克风/发送键不在输入框里，独立放在输入条右侧；
  // 有文字时显示蓝圆发送键（纸飞机），无文字时显示麦克风。逻辑与原来一致。
  const composerTrailing = (
    <>
            {!text.trim() && !voiceDraft && <button
              type="button"
              className={'im-mic' + (recording ? ' recording' : '') + (recordCancelProgress >= 1 ? ' cancel-armed' : '')}
              aria-label={recording ? '松开发送前试听，向左滑动取消' : '按住录音，松开发送前试听'}
              title="按住录音，松开发送前试听；向左滑动取消"
              disabled={uploading || composerLocked}
              onPointerDown={startVoicePointer}
              onPointerMove={moveVoicePointer}
              onPointerUp={endVoicePointer}
              onPointerCancel={cancelVoicePointer}
              onClick={handleVoiceMicClick}
            >
              {recording ? '■' : <svg width="15" height="18" viewBox="0 0 18 22" fill="none" aria-hidden="true"><rect x="6" y="1" width="6" height="13" rx="3" stroke="currentColor" strokeWidth="1.7" /><path d="M3 10.5v1a6 6 0 0 0 12 0v-1M9 17.5V21M6 21h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>}
            </button>}
            {text.trim() && <button type="button" className="im-send" aria-label="发送消息；长按选择发送特效" title="长按选择发送特效"
              disabled={uploading || recording || composerLocked}
              onPointerDown={startSendButtonPress} onPointerUp={endSendButtonPress}
              onPointerCancel={endSendButtonPress}
              onContextMenu={event => { event.preventDefault(); openMessageEffectsPicker(); }}
              onClick={handleSendButtonClick}><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15.96l-2.72 12.81c-.19.91-1.2 1.13-1.99.71l-5.2-3.87z" /></svg></button>}
    </>
  );

  return (
    <div ref={pageRef} className={'im-page tg-dm' + (headerCompact ? ' im-page--compact' : '')} data-wallpaper-tone={forceLightBubbles ? 'light' : wallpaperTone} style={{
      '--im-wallpaper': chatWallpaper,
    } as React.CSSProperties}>
      {/* Telegram 两栏：桌面左侧复用同一份会话列表（Friends embedded），
          手机上列表隐藏、只留会话页，走原有 /friends ↔ /chat/:cid 切换。 */}
      <aside className="tg-dm-list" aria-label="会话列表">
        <Friends embedded activeConversationId={cid ? Number(cid) : null} />
      </aside>
      <div className="tg-dm-conv">
      <header className={'im-head' + (headerCompact ? ' im-head--compact' : '')}>
        <button className="im-back" aria-label="返回会话列表" onClick={() => goBackOr(nav, '/friends')}>
          <span aria-hidden="true">‹</span>
        </button>
        <button type="button" className="im-contact-stack" aria-label="查看会话资料" onClick={() => setShowDetails(true)}>
          <span className="im-stack-layer im-stack-expanded" aria-hidden={headerCompact}>
          <span className="im-avatar">
            {!isGroup && peerAvatarUrl ? <img src={peerAvatarUrl} alt="" onError={event => { const el = event.currentTarget; if (peerAvatarFullUrl && el.src !== peerAvatarFullUrl) el.src = peerAvatarFullUrl; else el.style.display = 'none'; }} /> : (isGroup ? '群' : (name.trim().charAt(0).toUpperCase() || '友'))}
          </span>
          <span className="im-contact-name-pill">
            <span className="im-title">{name}</span>
            {conversationMuted && (
              <svg className="im-contact-muted-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-label="消息免打扰">
                <path d="M18 9a6 6 0 0 0-11.8-1.5M5 17h14l-1.5-2v-4a5.5 5.5 0 0 0-.7-2.7M10 21h4M3 3l18 18" />
              </svg>
            )}
            <span className="im-contact-chevron" aria-hidden="true">›</span>
          </span>
          <span className="im-encryption-meta" aria-label="私信信息，消息经本站服务器转发">
            <span className="im-encryption-title">私信信息</span>
            <span className="im-encryption-status"><span className="im-encryption-dot" aria-hidden="true" />经本站服务器转发</span>
          </span>
          {headerStatus && <span className={'im-sub' + (typingLabel ? ' is-typing' : '')}>{headerStatus}</span>}
          </span>
          {capsuleMounted && (
            <span className={'im-stack-layer im-stack-capsule im-capsule-bare' + (headerCompact ? '' : ' im-stack-capsule--leaving')}>
          <span className="im-avatar">
            {!isGroup && peerAvatarUrl ? <img src={peerAvatarUrl} alt="" onError={event => { const el = event.currentTarget; if (peerAvatarFullUrl && el.src !== peerAvatarFullUrl) el.src = peerAvatarFullUrl; else el.style.display = 'none'; }} /> : (isGroup ? '群' : (name.trim().charAt(0).toUpperCase() || '友'))}
          </span>
          <span className="im-contact-name-pill">
            <span className="im-title">{name}</span>
            {conversationMuted && (
              <svg className="im-contact-muted-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-label="消息免打扰">
                <path d="M18 9a6 6 0 0 0-11.8-1.5M5 17h14l-1.5-2v-4a5.5 5.5 0 0 0-.7-2.7M10 21h4M3 3l18 18" />
              </svg>
            )}
            <span className="im-contact-chevron" aria-hidden="true">›</span>
          </span>
          {headerStatus && <span className={'im-sub' + (typingLabel ? ' is-typing' : '')}>{headerStatus}</span>}
            </span>
          )}
        </button>
        <button type="button" className="im-icon im-video-call im-voice-call" aria-label={isGroup ? '加入群语音' : '语音通话'} title={isGroup ? '加入群语音' : '语音通话'}
          disabled={isGroup ? (groupCallBusy && currentConversationId !== Number(cid)) : (!peer || callBusy)}
          onClick={() => { void requestVoiceCall(); }}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a14 14 0 0 1-6-6l2-2Z" />
          </svg>
        </button>
      </header>
      {showMessageSearch && (
        <div className="im-message-search" role="dialog" aria-modal="true" aria-label="查找聊天记录">
          <div className="im-message-search-bar">
            {/* LiquidGlass 第一批：会话内搜索输入换成 GlassSearch（过滤模式，无下拉；
                防抖 + 序号守卫的 runMessageSearch 逻辑不动，只换输入框呈现）。 */}
            <GlassSearch
              query={messageSearchQuery}
              onQueryChange={nextQuery => {
                // 在 React 提交新状态前先废弃旧请求，避免旧结果抢先写回。
                messageSearchRequestIdRef.current += 1;
                setMessageSearchQuery(nextQuery);
                if (nextQuery.trim()) {
                  setMessageSearchLoading(true);
                  setMessageSearchError(false);
                } else {
                  setMessageSearchLoading(false);
                  setMessageSearchError(false);
                  setMessageSearchResults([]);
                }
              }}
              label="搜索关键词"
              placeholder="搜索当前会话中的消息"
              inputRef={messageSearchInputRef}
              className="glass-force-light"
              style={{ flex: 1, minWidth: 0 }}
            />
            <button type="button" className="im-message-search-cancel" onClick={closeMessageSearch}>取消</button>
          </div>
          {!messageSearchQuery.trim() ? (
            <div className="im-search-empty">输入关键词，查找当前会话中的消息</div>
          ) : messageSearchLoading ? (
            <div className="im-search-empty">正在搜索…</div>
          ) : messageSearchError ? (
            <div className="im-search-empty">
              搜索失败，请检查网络后重试
              <button type="button" className="im-search-retry" onClick={() => void runMessageSearch(messageSearchQuery.trim())}>重试</button>
            </div>
          ) : messageSearchResults.length === 0 ? (
            <div className="im-search-empty">没有找到相关消息</div>
          ) : (
            <div className="im-search-results">
              {messageSearchResults.length >= 30 && <div className="im-search-empty">只显示最近 30 条，换个关键词可以缩小范围</div>}
              {messageSearchResults.map(result => {
                const created = new Date(result.created_at);
                const timeText = Number.isNaN(created.getTime()) ? '' : `${created.getMonth() + 1}月${created.getDate()}日 ${messageTimeLabel(result.created_at)}`;
                return (
                  <button
                    type="button"
                    key={result.message_id}
                    className="im-search-result"
                    onClick={() => {
                      closeMessageSearch();
                      requestAnimationFrame(() => { void jumpToMessage(result.message_id); });
                    }}
                  >
                    <span className="im-search-result-top">
                      <span className="im-search-sender">{searchSenderName(result.sender_id)}</span>
                      <time>{timeText}</time>
                    </span>
                    <span className="im-search-summary">{renderSearchHighlight(searchSummary(result.body, messageSearchQuery), messageSearchQuery)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {showDetails && <div className="im-profile-overlay" role="presentation" onClick={() => setShowDetails(false)}>
        <section className="im-profile-sheet" role="dialog" aria-modal="true" aria-label="会话资料"
          onClick={event => event.stopPropagation()}>
          <header className="im-profile-header">
            <button type="button" className="im-profile-close" onClick={() => setShowDetails(false)} aria-label="返回聊天">←</button>
            <span className="im-profile-header-spacer" aria-hidden="true" />
            <button
              type="button"
              className="im-profile-done"
              aria-label={isGroup ? '编辑群聊资料' : '编辑联系人备注'}
              title={isGroup ? '编辑群聊资料' : '编辑联系人备注'}
              onClick={() => {
                if (isGroup) {
                  document.querySelector<HTMLInputElement>('.chatcn-chat-group-rename input')?.focus();
                } else {
                  toast.info('联系人备注编辑功能暂未开放。');
                }
              }}
            >
              <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z" />
              </svg>
            </button>
          </header>
          <div className="im-profile-scroll">
            <div className="im-profile-hero">
              <button type="button" className="im-profile-avatar im-profile-avatar-btn" aria-label={isGroup ? '群聊资料' : '查看' + name + '的主页'}
                onClick={() => { setShowDetails(false); if (peer && !isGroup) nav('/members/' + peer.id); }}>
                {!isGroup && peerAvatarUrl ? <img src={peerAvatarUrl} alt="" onError={event => { const el = event.currentTarget; if (peerAvatarFullUrl && el.src !== peerAvatarFullUrl) el.src = peerAvatarFullUrl; else el.style.display = 'none'; }} /> : <span>{isGroup ? '群' : (name.trim().charAt(0).toUpperCase() || '友')}</span>}
              </button>
              <div className="im-profile-name">{peer?.display_name ?? name}</div>
              <div className="im-profile-username">{isGroup ? groupMembers.length + ' 位成员 · 群聊' + (groupDissolvedAt !== null ? ' · 已解散' : '') + (groupVisibility === 'public' ? ' · 公开群' : '') : peer?.username ? '@' + peer.username : '一对一私密会话'}</div>
              {!isGroup && (
                <GlassDropdownMenu>
                  <GlassButtonGroup aria-label="联系人快捷操作">
                    <GlassButtonGroupItem disabled={!peer || callBusy}
                      onClick={() => {
                        void (async () => {
                          // 先确认、确认后才关资料页拨出；取消则资料页保持打开。
                          if (await requestVoiceCall()) setShowDetails(false);
                        })();
                      }}>
                      {/* 图标不用旧的 .im-profile-action-icon：它是 64px 大圆，会从 32px 高的玻璃药丸里上下溢出、压住按钮边缘；图标尺寸走组件自带的 [&_svg]:size-4。 */}
                      <span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a14 14 0 0 1-6-6l2-2Z" />
                        </svg>
                      </span>
                      <span>电话</span>
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem disabled={!peer}
                      onClick={() => { if (peer) { setShowDetails(false); nav('/members/' + peer.id); } }}>
                      <span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="7" r="4" /><path d="M4.5 21v-1.5a7.5 7.5 0 0 1 15 0V21Z" />
                        </svg>
                      </span>
                      <span>个人资料</span>
                    </GlassButtonGroupItem>
                    <GlassDropdownMenuTrigger asChild>
                      <GlassButtonGroupItem aria-label="更多">
                        <span>
                          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
                          </svg>
                        </span>
                        <span>更多</span>
                      </GlassButtonGroupItem>
                    </GlassDropdownMenuTrigger>
                  </GlassButtonGroup>
                  <GlassDropdownMenuContent align="end">
                    <GlassDropdownMenuItem onSelect={() => {
                      if (!peer?.username || !navigator.clipboard?.writeText) {
                        toast.error('当前浏览器暂不支持复制用户名。');
                      } else {
                        void navigator.clipboard.writeText('@' + peer.username)
                          .then(() => toast.success('已复制用户名'))
                          .catch(() => toast.error('复制失败，请重试。'));
                      }
                    }}>复制用户名</GlassDropdownMenuItem>
                    <GlassDropdownMenuItem onSelect={() => {
                      setShowDetails(false);
                      if (peer) nav('/members/' + peer.id);
                    }}>打开公开主页</GlassDropdownMenuItem>
                  </GlassDropdownMenuContent>
                </GlassDropdownMenu>
              )}
              {isGroup && <div className="im-profile-actions" role="group" aria-label="群语音">
                <button type="button" className="im-profile-action" disabled={groupCallBusy && currentConversationId !== Number(cid)}
                  onClick={() => {
                    void (async () => {
                      // 先确认、确认后才关资料页加入；取消则资料页保持打开。
                      if (await requestVoiceCall()) setShowDetails(false);
                    })();
                  }}>
                  <span className="im-profile-action-icon">
                    <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9.5" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M15.5 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </span>
                  <span>{currentConversationId === Number(cid) && groupCallBusy ? '回到群语音' : activeConversationId === Number(cid) ? `加入群语音（${activeParticipantCount} 人在聊）` : '加入群语音'}</span>
                </button>
              </div>}
              <section className="im-profile-section" aria-label="会话偏好">
                <button type="button" className={'im-force-light-toggle' + (conversationPinned ? ' on' : '')} aria-pressed={conversationPinned} onClick={() => void toggleConversationPreference('pin')}>
                  <span>置顶聊天</span>
                  <span className="im-force-light-state">{conversationPinned ? '开' : '关'}</span>
                </button>
                <button type="button" className={'im-force-light-toggle' + (conversationMuted ? ' on' : '')} aria-pressed={conversationMuted} onClick={() => void toggleConversationPreference('mute')}>
                  <span>消息免打扰</span>
                  <span className="im-force-light-state">{conversationMuted ? '开' : '关'}</span>
                </button>
                <button type="button" className="im-force-light-toggle" onClick={() => {
                  setShowDetails(false);
                  setMessageSearchQuery('');
                  setMessageSearchResults([]);
                  setMessageSearchError(false);
                  setShowMessageSearch(true);
                }}>
                  <span>查找聊天记录</span>
                  <span className="im-force-light-state">›</span>
                </button>
              </section>
              {isGroup && <section className="im-profile-section">
                <div className="im-profile-section-heading">群成员（{groupMembers.length}）
                  {(myGroupRole === 'owner' || myGroupRole === 'admin') && <button type="button" className="chatcn-group-add-trigger" disabled={groupInviteBusy} onClick={async () => {
                    setGroupInviteBusy(true);
                    const { data, error } = await supabase.rpc('my_friends');
                    if (error) setError('加载好友列表失败：' + error.message);
                    else {
                      const currentIds = new Set(groupMembers.map(member => member.id));
                      setGroupInviteFriends(((data ?? []) as ChatPeer[]).filter(friend => !currentIds.has(friend.id)));
                      setGroupInviteSelectedIds([]);
                      setShowGroupInvitePicker(true);
                    }
                    setGroupInviteBusy(false);
                  }}>{groupInviteBusy ? '加载中…' : '添加成员'}</button>}
                </div>
                <div className="chatcn-chat-group-members">
                  {groupMembers.map(member => <div className="chatcn-chat-group-member" key={member.id}>
                    <span className="chatcn-chat-group-member-avatar">{member.display_name?.slice(0, 1) ?? member.username.slice(0, 1)}</span>
                    <span><strong>{member.display_name ?? member.username}</strong><small>@{member.username}</small></span>
                    <em>{groupRoleLabel(member.role)}</em> // P1-2: 群聊角色，与站点角色分开
                    {myGroupRole === 'owner' && member.id !== me && <button type="button" className="chatcn-group-member-action" disabled={groupActionBusy} onClick={async () => {
                      setGroupActionBusy(true);
                      const { error } = await supabase.rpc('transfer_group_ownership', { p_conversation_id: Number(cid), p_new_owner: member.id });
                      if (error) setError('转让群主失败：' + error.message);
                      else { setMyGroupRole('member'); setGroupMembers(current => current.map(item => ({ ...item, role: item.id === member.id ? 'owner' : item.id === me ? 'member' : item.role }))); }
                      setGroupActionBusy(false);
                    }}>转让</button>}
                    {(myGroupRole === 'owner' || (myGroupRole === 'admin' && member.role === 'member')) && member.id !== me && member.role !== 'owner' && <button type="button" className="chatcn-group-member-action danger" disabled={groupActionBusy} onClick={async () => {
                      setGroupActionBusy(true);
                      const { error } = await supabase.rpc('remove_group_member', { p_conversation_id: Number(cid), p_target_profile_id: member.id });
                      if (error) setError('移除成员失败：' + error.message);
                      else setGroupMembers(current => current.filter(item => item.id !== member.id));
                      setGroupActionBusy(false);
                    }}>移除</button>}
                  </div>)}
                </div>
                {showGroupInvitePicker && <div className="chatcn-group-invite">
                  {groupInviteFriends.length === 0 ? <p>没有可邀请的新好友。</p> : groupInviteFriends.map(friend => <label key={friend.id}>
                    <span className="chatcn-group-invite-avatar">{friend.display_name?.slice(0,1) ?? friend.username.slice(0,1)}</span>
                    <span>{friend.display_name ?? friend.username}<small>@{friend.username}</small></span>
                    <input type="checkbox" checked={groupInviteSelectedIds.includes(friend.id)} onChange={event => setGroupInviteSelectedIds(current => event.target.checked ? [...current, friend.id] : current.filter(id => id !== friend.id))} />
                  </label>)}
                  <div className="chatcn-group-invite-actions">
                    <button type="button" onClick={() => setShowGroupInvitePicker(false)}>取消</button>
                    <button type="button" disabled={groupInviteBusy || groupInviteSelectedIds.length === 0} onClick={async () => {
                      setGroupInviteBusy(true);
                      const { error } = await supabase.rpc('add_group_members', { p_conversation_id: Number(cid), p_member_ids: groupInviteSelectedIds });
                      if (error) setError('邀请成员失败：' + error.message);
                      else {
                        const { data: refreshed } = await supabase.rpc('get_group_conversation_details', { p_conversation_id: Number(cid) });
                        if (refreshed?.[0]) setGroupMembers(Array.isArray(refreshed[0].members) ? refreshed[0].members as unknown as Array<{ id: string; username: string; display_name: string | null; avatar_path: string | null; role: string; joined_at: string }> : []);
                        setShowGroupInvitePicker(false);
                        setGroupInviteSelectedIds([]);
                      }
                      setGroupInviteBusy(false);
                    }}>{groupInviteBusy ? '处理中…' : '邀请所选成员'}</button>
                  </div>
                </div>}
                {(myGroupRole === 'owner' || myGroupRole === 'admin') && <div className="chatcn-chat-group-rename">
                  <input aria-label="群聊名称" maxLength={40} value={groupRenameValue} onChange={event => setGroupRenameValue(event.target.value)} />
                  <button type="button" disabled={groupActionBusy || !groupRenameValue.trim() || groupRenameValue.trim() === name} onClick={async () => {
                    setGroupActionBusy(true);
                    const { error } = await supabase.rpc('rename_group_conversation', { p_conversation_id: Number(cid), p_group_name: groupRenameValue.trim() });
                    if (error) setError('修改群名称失败：' + error.message);
                    else { setName(groupRenameValue.trim()); setShowDetails(false); }
                    setGroupActionBusy(false);
                  }}>{groupActionBusy ? '保存中…' : '保存群名'}</button>
                </div>}
                <button type="button" className="chatcn-chat-group-leave" disabled={groupActionBusy || myGroupRole === 'owner'} onClick={async () => {
                  if (myGroupRole === 'owner') return;
                  setGroupActionBusy(true);
                  const { error } = await supabase.rpc('leave_group_conversation', { p_conversation_id: Number(cid) });
                  if (error) setError('退出群聊失败：' + error.message);
                  else nav('/friends');
                  setGroupActionBusy(false);
                }}>{myGroupRole === 'owner' ? '群主需先转让群主身份才能退出' : '退出群聊'}</button>
              </section>}
            </div>
            {!isGroup && <div className="im-profile-settings-card">
              <button type="button" className="im-profile-setting-row" onClick={() => {
                sharedMediaRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
              }}>
                <span className="im-profile-setting-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="4" y="5" width="14" height="14" rx="3" transform="rotate(-8 4 5)" /><rect x="7" y="3" width="14" height="14" rx="3" transform="rotate(8 7 3)" /><circle cx="14" cy="9" r="1.5" /><path d="m8 16 3.5-4 2.5 2 1.5-1.5L19 16" />
                  </svg>
                </span>
                <span className="im-profile-setting-label">媒体、链接、文档</span>
                <span className="im-profile-setting-meta">{sharedMediaCount} 项</span>
                <span className="im-profile-setting-chevron" aria-hidden="true">›</span>
              </button>
              <div className="im-profile-setting-row im-profile-setting-row-static" role="group" aria-label="消失的私信"
                style={{ gridTemplateColumns: '30px minmax(0,1fr) auto' }}>
                <span className="im-profile-setting-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /><path d="M17.5 3.5 20 6" />
                  </svg>
                </span>
                <span className="im-profile-setting-label">消失的私信</span>
                <span className="im-profile-setting-meta">
                  {/* 液态玻璃第二批：消失时长下拉换成上游 GlassSelect（写字台那处
                      图标按钮与格式栏里的 @ 提及下拉不动）。label 传空串、行里
                      已有“消失的私信”标题，空 label 用 Chat.polish.composer.css 藏掉；
                      选项与保存逻辑（saveDisappearingOption，含自定义时间）不动。 */}
                  <GlassSelect
                    className="im-disappearing-select"
                    label=""
                    placeholder="选择消失规则"
                    options={DISAPPEARING_OPTIONS}
                    value={disappearingOptionValue(disappearingMode, disappearingSeconds)}
                    onValueChange={(v) => { if (v) void saveDisappearingOption(v); }}
                  />
                </span>
              </div>
              <button type="button" className="im-profile-setting-row" onClick={() => toast.info('网页端无法可靠阻止系统级截屏，因此暂不提供此开关。')}>
                <span className="im-profile-setting-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /><rect x="7" y="8" width="10" height="8" rx="2" /><circle cx="12" cy="12" r="2" />
                  </svg>
                </span>
                <span className="im-profile-setting-label">阻止截屏</span>
                <span className="im-profile-setting-meta">关闭</span>
                <span className="im-profile-setting-chevron" aria-hidden="true">›</span>
              </button>
            </div>}
            {!isGroup && <div className="im-profile-settings-note">开启后，对方在消息消失前截屏或复制走的内容无法收回。</div>}
            <section className="im-profile-section im-my-avatar-settings">
              <div className="im-profile-section-heading">我的头像</div>
              <div className="im-my-avatar-row">
                <span className="im-my-avatar">
                  {myAvatarUrl ? <img src={myAvatarUrl} alt="我的头像" onError={event => { const el = event.currentTarget; if (myAvatarFullUrl && el.src !== myAvatarFullUrl) el.src = myAvatarFullUrl; else el.style.display = 'none'; }} /> : <span>{'我'}</span>}
                </span>
                <span className="im-my-avatar-copy">
                  <span className="im-my-avatar-title">只会换你自己的头像</span>
                  <span className="im-my-avatar-hint">换完在个人主页、收件箱等处都会更新</span>
                </span>
                <input ref={myAvatarFileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
                  onChange={event => pickMyAvatar(event.target.files?.[0])} />
                <button type="button" className="im-background-upload" disabled={avatarSaving}
                  onClick={() => myAvatarFileRef.current?.click()}>
                  {avatarSaving ? '正在保存…' : '更换头像'}
                </button>
              </div>
            </section>
            <section className="im-profile-section im-wallpaper-settings" ref={wallpaperSectionRef}>
              <div className="im-profile-section-heading">聊天背景</div>
              <div className="im-wallpaper-grid">
                {[
                  { id: 'default', label: '清透白', preview: 'radial-gradient(ellipse at 16% 8%,rgba(187,211,250,.35),transparent 50%),#fff' },
                  { id: 'night', label: '夜海', preview: 'linear-gradient(160deg,#0d2f52,#04101f)' },
                  { id: 'sky', label: '晴空', preview: 'linear-gradient(155deg,#f5faff,#e3efff)' },
                  { id: 'lavender', label: '薰衣草', preview: 'linear-gradient(145deg,#fff,#ece5ff)' },
                  { id: 'mint', label: '薄荷', preview: 'linear-gradient(145deg,#fff,#e4f5ee)' },
                  { id: 'sunset', label: '晚霞', preview: 'linear-gradient(145deg,#fff,#ffe9df)' },
                ].map(preset => <button key={preset.id} type="button"
                  className={'im-wallpaper-choice' + (chatBackground === preset.id ? ' active' : '')}
                  aria-pressed={chatBackground === preset.id}
                  disabled={backgroundSaving}
                  onClick={() => void saveChatBackground(preset.id)}>
                  <span className="im-wallpaper-preview" style={{ background: preset.preview }} />
                  <span>{preset.label}</span>
                </button>)}
              </div>
              <div className="im-wallpaper-actions">
                <input ref={backgroundFileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic" hidden
                  onChange={event => void uploadChatBackground(event.target.files?.[0])} />
                <button type="button" className="im-background-upload" disabled={backgroundSaving}
                  onClick={() => backgroundFileRef.current?.click()}>
                  {backgroundSaving ? '正在保存…' : '选择自己的照片'}
                </button>
                {chatBackground.startsWith('image:') && (
                  <span className="im-wallpaper-current">
                    {wallpaperUrl
                      ? <img className="im-wallpaper-current-img" src={wallpaperUrl} alt="" />
                      : <span className="im-wallpaper-current-img" aria-hidden="true" />}
                    <span className="im-wallpaper-current-label">当前使用自定义照片</span>
                  </span>
                )}
              </div>
              <button type="button" className={'im-force-light-toggle' + (forceLightBubbles ? ' on' : '')}
                aria-pressed={forceLightBubbles}
                onClick={() => {
                  const next = !forceLightBubbles;
                  setForceLightBubbles(next);
                  try { localStorage.setItem('qz-chat-force-light-bubbles', next ? '1' : '0'); } catch { /* 静默 */ }
                }}>
                <span>强制浅色气泡</span>
                <span className="im-force-light-state">{forceLightBubbles ? '开' : '关'}</span>
              </button>
            </section>
            <section className="im-profile-section" ref={sharedMediaRef}>
              <div className="im-profile-section-heading">媒体、链接、文档</div>
              {sharedImageMessages.length > 0 && (
                <div className="im-shared-grid">
                  {sharedImageMessages.slice(-9).reverse().map(photo => (
                    <div className="im-shared-photo" key={photo.id}><MessageContent onMentionClick={openMemberPage} body={photo.body} /></div>
                  ))}
                </div>
              )}
              {sharedVideoMessages.length > 0 && (
                <div className="im-profile-shared-videos">
                  {sharedVideoMessages.slice(-6).reverse().map(video => (
                    <div className="im-profile-shared-video-item" key={video.id}>
                      <MessageContent onMentionClick={openMemberPage} body={video.body} />
                    </div>
                  ))}
                </div>
              )}
              {sharedAudioMessages.length > 0 && (
                <div className="im-profile-shared-audio">
                  {sharedAudioMessages.slice(-8).reverse().map(audio => (
                    <div className="im-profile-shared-audio-item" key={audio.id}>
                      <MessageContent onMentionClick={openMemberPage} body={audio.body} />
                    </div>
                  ))}
                </div>
              )}
              {sharedFileMessages.length > 0 && (
                <div className="im-profile-shared-files">
                  {sharedFileMessages.slice(-8).reverse().map(file => (
                    <div className="im-profile-shared-file" key={file.id}><MessageContent onMentionClick={openMemberPage} body={file.body} /></div>
                  ))}
                </div>
              )}
              {sharedLinkItems.length > 0 && (
                <div className="im-profile-shared-links">
                  {sharedLinkItems.slice(-8).reverse().map(item => (
                    <a key={item.key} href={item.url} target="_blank" rel="noreferrer" title={item.url}>{shortenUrlForDisplay(item.url)}</a>
                  ))}
                </div>
              )}
              {sharedMediaCount === 0 && <div className="im-profile-empty">你们分享的照片、语音、链接和文件会显示在这里。</div>}
            </section>
            <div className="im-profile-footer">聊天背景仅对你自己生效，不会改变对方的聊天界面。消息经本站服务器转发。</div>
          </div>
        </section>
      </div>}
      {cropSrc && <AvatarCropper src={cropSrc} onCancel={closeCrop} onDone={blob => void uploadCroppedAvatar(blob)} />}
      {disappearingMode !== 'off' && (
        <div className="im-disappearing-banner" role="status">
          消失的私信已开启：{disappearingMode === 'after_read' ? '对方看完 30 秒后消息消失' : `消息在发送 ${formatDisappearingDuration(disappearingSeconds ?? 0)} 后消失`}
        </div>
      )}
      {/* 工单 #55 第 10 批 499：已解散群只读查看，历史消息留档、不可再发言。 */}
      {isGroup && groupDissolvedAt !== null && (
        <div className="im-disappearing-banner" role="status">
          该群已解散，仅可查看历史消息，不可再发言。{groupVisibility === 'public' ? '这是一个公开群。' : ''}
        </div>
      )}
      <div ref={listWrapRef} className="im-list-wrap">
        <MessageList
          ref={messageListRef as React.Ref<HTMLDivElement>}
          className="im-feed-list"
          autoScrollToBottom
          autoScrollToBottomOnMount
          scrollBehavior="auto"
          loadingMore={loadingOlder}
          loadingMorePosition="top"
          onYReachStart={() => { void loadOlder(); }}
        >
          {msgs.length === 0 && outbox.length === 0 ? (showMsgsSkeleton ? (
            <div className="im-feed-empty" aria-hidden="true">
              <div className="im-feed-skeleton-line short" />
              <div className="im-feed-skeleton-line" />
              <div className="im-feed-skeleton-line short" />
            </div>
          ) : loadingMsgs ? null : (
            <div className="im-feed-empty">
              <p className="im-feed-empty-title">还没有消息</p>
              <p className="im-feed-empty-hint">在下方输入框打个招呼吧</p>
            </div>
          )) : (
            <>
              {buildMessageListItems()}
              {outbox.length > 0 && (
                <MessageGroup direction="outgoing">
                  <MessageGroup.Messages>
                    {outbox.map((entry, entryIndex) => {
                      const entryParent = entry.replyToId ? msgsById.get(entry.replyToId) ?? null : null;
                      const entryPosition = outbox.length === 1 ? 'single' : entryIndex === 0 ? 'first' : entryIndex === outbox.length - 1 ? 'last' : 'normal';
                      return (
                        <Message
                          key={entry.tempKey}
                          model={{ direction: 'outgoing', position: entryPosition, sender: '我', sentTime: messageTimeLabel(new Date(entry.createdAtMs).toISOString()) }}
                          className="im-msg im-outbox-msg"
                          data-message-id={entry.tempKey}
                        >
                          <Message.CustomContent>
                            <div className="im-message-column mine">
                              <div className={'im-bubble mine' + (entry.phase === 'failed' ? ' im-bubble-failed' : '')} data-im-effect={getChatBubbleEffect(entry.body) ?? undefined}>
                                {entry.replyToId && <div className="im-reply-quote">回复：{messageSummary(entryParent)}</div>}
                                <MessageContent onMentionClick={openMemberPage} body={entry.body} messageId={0} autoPlayMedia={false} onMediaEnded={handleMediaEnded} onMediaAutoplayBlocked={handleMediaAutoplayBlocked} />
                                <span className="im-inline-meta mine">{messageTimeLabel(new Date(entry.createdAtMs).toISOString())}</span>
                              </div>
                              <div className="im-message-footer mine im-outbox-status">
                                {entry.phase === 'failed' ? (
                                  <button type="button" className="im-retry-btn" onClick={() => void dispatch(entry)}>发送失败，点击重试</button>
                                ) : entry.phase === 'sent' ? (
                                  <span className="im-outbox-sent"><SentIcon />已送达</span>
                                ) : (
                                  <span className="im-outbox-sending"><ClockIcon />发送中</span>
                                )}
                              </div>
                            </div>
                          </Message.CustomContent>
                        </Message>
                      );
                    })}
                  </MessageGroup.Messages>
                </MessageGroup>
              )}
            </>
          )}
          {typingLabel && <TypingIndicator className="im-typing-indicator" content={typingDisplayLabel} />}
        </MessageList>
      </div>
      {(pendingNewCount > 0 || showScrollBottom) && (
        <button type="button" className="im-new-msg-btn" aria-label={pendingNewCount > 0 ? `有 ${pendingNewCount} 条新消息，点按回到底部` : '回到底部'}
          onClick={() => scrollToBottom('smooth')}>
          <span aria-hidden="true">↓</span>
          {pendingNewCount > 0 && <span className="im-new-msg-count">{pendingNewCount > 99 ? '99+' : pendingNewCount}</span>}
        </button>
      )}
      {actionFor !== null && (() => {
        const message = msgsById.get(actionFor);
        if (!message) return null;
        const mine = message.sender_id === me;
        const deleted = Boolean(message.deleted_at);
        const editBody = stripChatBubbleEffect(message.body);
        const canEdit = mine && !deleted && !editBody.startsWith('[[im-image:') && !editBody.startsWith('[[im-audio:') && !editBody.startsWith('[[im-video:') && !editBody.startsWith('[[im-file:');
        return <div className="im-context-overlay" role="presentation" onClick={() => { setActionFor(null); setTapbackAnchor(null); }}>
          {tapbackAnchor && <div className={'im-tapback-preview ' + (mine ? 'mine' : 'theirs')}
            style={{ left: tapbackAnchor.left, top: tapbackAnchor.top, width: tapbackAnchor.width }}
            aria-hidden="true">
            {!deleted && message.forwarded_from_name && <div className="im-forwarded-label"><span aria-hidden="true">↗</span> 转发自 {message.forwarded_from_name}</div>}
            {message.reply_to_id && <div className="im-reply-quote">回复：{messageSummary(msgsById.get(message.reply_to_id))}</div>}
            <MessageContent onMentionClick={openMemberPage} body={deleted ? (mine ? '你撤回了一条消息' : '对方撤回了一条消息') : message.body} />
            <div className="im-tapback-preview-time">{new Date(message.created_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</div>
          </div>}
          {!deleted && tapbackAnchor && <div className="im-tapback-dock"
            style={{ left: tapbackAnchor.dockLeft, top: tapbackAnchor.dockTop }}
            role="group" aria-label="快速回应" onClick={event => event.stopPropagation()}>
            {IMESSAGE_TAPBACKS.map(({ reaction, label }) => {
              const selected = reactions.some(item =>
                item.message_id === message.id && item.profile_id === me && item.reaction === reaction,
              );
              return (
                <button
                  key={reaction}
                  type="button"
                  aria-label={selected ? `取消${label}回应` : `${label}回应`}
                  aria-pressed={selected}
                  onClick={() => { setActionFor(null); setTapbackAnchor(null); void toggleReaction(message.id, reaction); }}
                >
                  {reaction}
                </button>
              );
            })}
          </div>}
          <section ref={contextSheetRef} className="im-context-sheet" role="dialog" aria-modal="true" aria-label="消息操作"
            style={tapbackAnchor ? { left: tapbackAnchor.menuLeft, top: tapbackAnchor.menuTop } : undefined}
            onClick={event => event.stopPropagation()}>
            <div className="im-context-grabber" />
            <div className="im-context-label">{mine ? '你发送的消息' : name + ' 发送的消息'}</div>
            <div className="im-context-actions">
              {!deleted && <button type="button" onClick={() => { setActionFor(null); setTapbackAnchor(null); void copyMessage(message); }}>
                <span className="im-context-action-icon">⧉</span><span>复制</span>
              </button>}
              {!deleted && <button type="button" onClick={() => { setActionFor(null); setTapbackAnchor(null); beginReply(message); }}>
                <span className="im-context-action-icon">↩</span><span>回复</span>
              </button>}
              {!deleted && <button type="button" onClick={() => { void openForwardPicker(message); }}>
                <span className="im-context-action-icon">↗</span><span>转发</span>
              </button>}
              {canEdit && <button type="button" onClick={() => { setActionFor(null); setTapbackAnchor(null); setEditingId(message.id); setEditingText(stripChatBubbleEffect(message.body)); }}>
                <span className="im-context-action-icon">✎</span><span>编辑</span>
              </button>}
              {(mine || (isGroup && isGroupAdmin(myGroupRole))) && !deleted && <button type="button" className="danger" onClick={() => { setActionFor(null); setTapbackAnchor(null); void withdrawMessage(message.id); }}>
                <span className="im-context-action-icon">⌫</span><span>撤回</span>
              </button>}
              <button type="button" onClick={() => { setActionFor(null); setTapbackAnchor(null); }}>
                <span className="im-context-action-icon">×</span><span>取消</span>
              </button>
            </div>
          </section>
        </div>;
      })()}
      {readersSheet && (
        <div className="im-forward-overlay" role="presentation" onClick={() => setReadersSheet(null)}>
          <section className="im-forward-sheet" role="dialog" aria-modal="true" aria-label="谁已读" onClick={event => event.stopPropagation()}>
            <header className="im-forward-header">
              <div>
                <div className="im-forward-title">谁已读</div>
                <div className="im-forward-subtitle">{readersSheet.loading ? '正在读取…' : readersSheet.entries.length > 0 ? `共 ${readersSheet.entries.length} 人已读` : '还没有人已读'}</div>
              </div>
              <button type="button" className="im-forward-close" onClick={() => setReadersSheet(null)} aria-label="关闭">×</button>
            </header>
            <div className="im-forward-target-list" role="list" aria-label="已读名单">
              {readersSheet.loading ? (
                <div className="im-forward-empty" role="status">正在读取…</div>
              ) : readersSheet.entries.length === 0 ? (
                <div className="im-forward-empty">还没有人已读这条消息。</div>
              ) : readersSheet.entries.map(entry => (
                <div key={entry.profile_id} className="im-forward-target">
                  <span className="im-forward-target-copy">
                    <span className="im-forward-target-name">{entry.display_name ?? entry.username}</span>
                    <span className="im-forward-target-meta">@{entry.username} · {new Date(entry.read_at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
      {error && <div className="im-error">{error}</div>}
      {forwardingMessageId !== null && <div className="im-forward-overlay" role="presentation" onClick={closeForwardPicker}>
        <section className="im-forward-sheet" role="dialog" aria-modal="true" aria-label="转发消息" onClick={event => event.stopPropagation()}>
          <header className="im-forward-header">
            <div>
              <div className="im-forward-title">转发消息</div>
              <div className="im-forward-subtitle">{forwardSourceMessage ? messageSummary(forwardSourceMessage) : '正在读取消息…'}</div>
            </div>
            <button type="button" className="im-forward-close" onClick={closeForwardPicker} disabled={forwardBusy} aria-label="关闭转发窗口">×</button>
          </header>
          <div className="im-forward-search-wrap">
            <input
              className="im-forward-search"
              value={forwardSearch}
              onChange={event => setForwardSearch(event.target.value)}
              placeholder="搜索私聊或群聊"
              aria-label="搜索转发目标"
              autoComplete="off"
            />
          </div>
          <div className="im-forward-target-list" role="listbox" aria-label="选择转发会话" aria-multiselectable="true">
            {forwardTargetsLoading ? (
              <div className="im-forward-empty" role="status">正在加载会话…</div>
            ) : filteredForwardTargets.length === 0 ? (
              <div className="im-forward-empty">{forwardTargets.length ? '没有匹配的会话。' : '没有其他可转发的会话。'}</div>
            ) : filteredForwardTargets.map(target => {
              const selected = selectedForwardIds.includes(target.conversationId);
              return <button
                key={target.conversationId}
                type="button"
                role="option"
                aria-selected={selected}
                className={'im-forward-target' + (selected ? ' selected' : '')}
                onClick={() => toggleForwardTarget(target.conversationId)}
                disabled={forwardBusy}
              >
                <span className={'im-forward-avatar' + (target.isGroup ? ' group' : '')}>{target.isGroup ? '群' : (target.label.trim().charAt(0) || '友')}</span>
                <span className="im-forward-target-copy">
                  <span className="im-forward-target-name">{target.label}</span>
                  <span className="im-forward-target-meta">{target.isGroup ? '群聊' + (target.memberCount ? ' · ' + target.memberCount + ' 人' : '') : '私聊'}</span>
                </span>
                <span className="im-forward-check" aria-hidden="true">{selected ? '✓' : ''}</span>
              </button>;
            })}
          </div>
          {forwardProgress && <div className="im-forward-progress" role="status" aria-live="polite">{forwardProgress}</div>}
          <footer className="im-forward-footer">
            <span>{selectedForwardIds.length}/5 个会话</span>
            <button type="button" className="im-forward-submit" onClick={() => void sendForwardedMessage()}
              disabled={forwardBusy || forwardTargetsLoading || selectedForwardIds.length === 0}>
              {forwardBusy ? '正在转发…' : '转发'}
            </button>
          </footer>
        </section>
      </div>}

      <AnimatePresence initial={false}>
        {showStickers && <motion.div
          ref={attachmentTrayRef}
          id="chat-attachment-tray"
          key="chat-attachment-tray"
          className="im-sticker-tray"
          role="group"
          aria-label="附件菜单"
          initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 7, scale: 0.99 }}
          transition={reduceMotion ? { duration: 0.01 } : SPRING_SNAPPY}
        >
          <div className="im-tray-tabs" role="tablist" aria-label="选择附件类型">
            <button type="button" role="tab" aria-selected={!showStickerEmojis} className={!showStickerEmojis ? 'on' : ''} onClick={() => setShowStickerEmojis(false)}>附件</button>
            <button type="button" role="tab" aria-selected={showStickerEmojis} className={showStickerEmojis ? 'on' : ''} onClick={() => setShowStickerEmojis(true)}>贴纸</button>
          </div>
          {!showStickerEmojis ? (
            <>
            {pendingAttachmentEffect && <div className="im-attachment-effect-banner">
              <span>下一条媒体：{CHAT_EFFECT_LABELS[pendingAttachmentEffect]}</span>
              <button type="button" onClick={() => setPendingAttachmentEffect(null)}>取消</button>
            </div>}
            <div className="im-attach-list">
              <button type="button" className="im-attach-choice" onClick={() => { setShowStickers(false); imageRef.current?.click(); }}>
                <span className="im-attach-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 17 5-4 3 2 3-4 5 5"/></svg>
                </span><span>照片</span>
              </button>
              <button type="button" className="im-attach-choice" onClick={() => { setShowStickers(false); cameraRef.current?.click(); }}>
                <span className="im-attach-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/></svg>
                </span><span>相机</span>
              </button>
              <button type="button" className="im-attach-choice" onClick={() => { setShowStickers(false); videoRef.current?.click(); }}>
                <span className="im-attach-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg>
                </span><span>视频</span>
              </button>
              <button type="button" className="im-attach-choice" onClick={() => { setShowStickers(false); fileRef.current?.click(); }}>
                <span className="im-attach-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v6h6"/></svg>
                </span><span>文件</span>
              </button>
              <button type="button" className="im-attach-choice" onClick={() => { setShowStickers(false); gifRef.current?.click(); }}>
                <span className="im-attach-icon im-gif-icon" aria-hidden="true">GIF</span><span>GIF</span>
              </button>
              <button type="button" className="im-attach-choice" onClick={openWallpaperSettings}>
                <span className="im-attach-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 17 5-4 3 2 3-4 5 5"/></svg>
                </span><span>聊天背景</span>
              </button>
            </div>
            </>
          ) : (
            <div className="im-sticker-grid">
              {['🥹','😂','❤️','😍','🐱','🐻','✨','🎉','👍','😭','🫶','🌸','💖','😎'].map(sticker => (
                <button key={sticker} type="button" className="im-sticker-choice" aria-label={'发送贴纸 ' + sticker}
                  onClick={() => { setShowStickers(false); setShowStickerEmojis(false); void sendSticker(sticker); }}>{sticker}</button>
              ))}
            </div>
          )}
        </motion.div>}
      </AnimatePresence>
      {voiceDraft && (
        <ChatVoiceDraftPreview
          blob={voiceDraft.blob}
          durationMs={voiceDraft.durationMs}
          sending={uploading}
          onSend={() => void sendVoiceDraft()}
          onDiscard={discardVoiceDraft}
        />
      )}
      {replyTarget && <div className="im-reply-banner">
        <span>回复</span>
        <span className="im-reply-banner-main">{messageSummary(replyTarget)}</span>
        <button type="button" onClick={() => setReplyTarget(null)} aria-label="取消回复">取消</button>
      </div>}
      {uploading && upPct !== null && <div style={{ padding: '8px 14px 0' }}><SmoothProgress value={upPct} label={`正在发送媒体 ${upPct}%`} /></div>}
      {showFormatPanel && !recording && (
        <div className="im-format-bar" role="toolbar" aria-label="文字格式">
          <button type="button" className="im-format-chip im-format-chip--bold" aria-label="加粗"
            onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }} onClick={() => applyWrap('**', '**')}>加粗</button>
          <button type="button" className="im-format-chip im-format-chip--italic" aria-label="斜体"
            onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }} onClick={() => applyWrap('__', '__')}>斜体</button>
          <button type="button" className="im-format-chip im-format-chip--spoiler" aria-label="剧透"
            onPointerDown={e => { e.preventDefault(); e.stopPropagation(); snapshotComposerSel(); }} onClick={event => { event.stopPropagation(); applyWrap(INVISIBLE_SPOILER_OPEN, INVISIBLE_SPOILER_CLOSE); }}>剧透</button>
          <GlassPopover open={formatMoreOpen} onOpenChange={(open) => setFormatMoreOpen(open)}>
            <GlassPopoverTrigger aria-label="更多文字格式"
              onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}>
              更多 <span aria-hidden="true">⌄</span>
            </GlassPopoverTrigger>
            <GlassPopoverContent side="top" align="end" over="edge">
              <GlassPopoverClose className="im-format-pop-item" aria-label="等宽"
                onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}
                onClick={() => { setFormatMoreOpen(false); applyWrap('`', '`'); }}>等宽</GlassPopoverClose>
              <GlassPopoverClose className="im-format-pop-item" aria-label="删除线"
                onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}
                onClick={() => { setFormatMoreOpen(false); applyWrap('~~', '~~'); }}>删除线</GlassPopoverClose>
              <GlassPopoverClose className="im-format-pop-item" aria-label="下划线"
                onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}
                onClick={() => { setFormatMoreOpen(false); applyWrap('++', '++'); }}>下划线</GlassPopoverClose>
              <GlassPopoverClose className="im-format-pop-item" aria-label="引用"
                onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}
                onClick={() => { setFormatMoreOpen(false); applyQuote(); }}>引用</GlassPopoverClose>
              <GlassPopoverClose className="im-format-pop-item" aria-label="创建链接"
                onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }} onClick={() => {
                  setFormatMoreOpen(false);
                  const sel = readComposerSelection() ?? composerSelRef.current;
                  setLinkText(sel ? text.slice(sel.start, sel.end) : '');
                  setLinkDialogOpen(true);
                }}>链接</GlassPopoverClose>
              {mentionOptions.length > 0 && (
                <div onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}>
                  <OptionSheet
                    value=""
                    title="提到谁"
                    buttonContent="创建@"
                    buttonAriaLabel="创建提及"
                    buttonClassName="im-format-menu-item im-format-pop-item"
                    options={mentionOptions}
                    onChange={value => { setFormatMoreOpen(false); applyMention(value); }}
                  />
                </div>
              )}
              <GlassPopoverClose className="im-format-pop-item" aria-label="插入今天的日期"
                onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}
                onClick={() => { setFormatMoreOpen(false); applyDate(); }}>日期</GlassPopoverClose>
              <GlassPopoverClose className="im-format-pop-item" aria-label="清除格式，只留纯文本"
                disabled={!plainClearable}
                onPointerDown={e => { e.preventDefault(); snapshotComposerSel(); }}
                onClick={() => { setFormatMoreOpen(false); applyPlain(); }}>纯文本</GlassPopoverClose>
            </GlassPopoverContent>
          </GlassPopover>
        </div>
      )}
      {/* F4：受限提示横幅（文案与原因与「我的」同款），输入区已置灰。 */}
      {chatRestriction && (
        <div className="im-chat-restriction" role="alert">
          <span className="im-chat-restriction-icon" aria-hidden="true">!</span>
          <div>
            <strong>{CHAT_RESTRICTION_COPY[chatRestriction.action_type].title}</strong>
            <p>{CHAT_RESTRICTION_COPY[chatRestriction.action_type].detail}</p>
            {chatRestriction.reason && <p>处理原因：{chatRestriction.reason}</p>}
            <small>{formatChatRestrictionExpiry(chatRestriction.expires_at)}</small>
            <div style={{ marginTop: 8 }}>
              <AppealButton targetType="discipline" targetId={me} />
            </div>
          </div>
        </div>
      )}
      <form ref={composerRef} className="im-composer" onSubmit={e => { e.preventDefault(); send(); }}>
        {/* 工单 #55 第 10 批 496：群聊 @ 选择器，贴在输入条上方。 */}
        {isGroup && mentionPicker && mentionCandidates.length > 0 && (
          <div className="im-mention-picker" role="listbox" aria-label="选择要 @ 的成员">
            {mentionCandidates.map((candidate, index) => (
              <button key={candidate.key} type="button" role="option" aria-selected={index === mentionPickerIndex}
                className={'im-mention-item' + (index === mentionPickerIndex ? ' im-mention-item--active' : '')}
                onMouseDown={event => { event.preventDefault(); applyMentionCandidate(candidate); }}>
                <span className="im-mention-name">{candidate.label}</span>
                <span className="im-mention-sub">@{candidate.username}</span>
              </button>
            ))}
          </div>
        )}
        <input ref={imageRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden onChange={e => sendImage(e.target.files?.[0])} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={e => sendImage(e.target.files?.[0])} />
        <input ref={fileRef} type="file" hidden onChange={e => sendFile(e.target.files?.[0])} />
        <input ref={gifRef} type="file" accept="image/gif,.gif" hidden onChange={e => sendGif(e.target.files?.[0])} />
        <input ref={videoRef} type="file" accept="video/mp4,video/webm,video/quicktime,video/3gpp,.mp4,.webm,.mov,.3gp,.m4v" hidden onChange={e => sendVideo(e.target.files?.[0])} />
        {recording && (
          <div className={'im-voice-recording-status' + (recordCancelProgress >= 1 ? ' cancel-armed' : '')} role="status">
            <span className="im-voice-record-dot" aria-hidden="true" />
            <strong>录音中 {formatVoiceDuration(recordSeconds)}</strong>
            <span className="im-voice-record-hint">{recordCancelProgress >= 1 ? '松开取消录音' : '向左滑动取消'}</span>
            <span className="im-voice-cancel-track" aria-hidden="true">
              <span style={{ width: (recordCancelProgress * 100) + '%' }} />
            </span>
          </div>
        )}
        <div className={'im-input-wrap' + (composerLocked ? ' im-input-wrap--blocked' : '')}>
          {composerInner}
        </div>
        {composerTrailing}
        <VoiceGlow state={resolveVoiceGlow({ recording, focused: inputFocused })} />
      </form>
      <DisappearingCustomDialog
        open={showCustomDuration}
        initialSeconds={disappearingMode === 'timed' ? disappearingSeconds : null}
        onClose={() => setShowCustomDuration(false)}
        onConfirm={seconds => { setShowCustomDuration(false); void saveDisappearing('timed', seconds); }}
      />
      <LinkDialog
        open={linkDialogOpen}
        linkText={linkText}
        onClose={() => setLinkDialogOpen(false)}
        onConfirm={applyLink}
      />
      {activeScreenEffect && <div className="im-screen-effect-layer" aria-hidden="true">
        <ScreenEffectCanvas kind={activeScreenEffect.kind} anchorMessageId={activeScreenEffect.messageId}
          replay={activeScreenEffect.replay} onDone={() => setActiveScreenEffect(null)} />
      </div>}
      <MessageEffectsPicker
        open={effectsPickerOpen}
        previewText={effectsPickerMode === 'attachment' ? '下一条媒体消息' : text}
        selected={effectsPickerSelection}
        mediaOnly={effectsPickerMode === 'attachment'}
        actionLabel={effectsPickerMode === 'attachment' ? '应用到下一条媒体' : '发送'}
        onSelect={setEffectsPickerSelection}
        onSend={() => {
          if (!effectsPickerSelection) return;
          setEffectsPickerOpen(false);
          if (effectsPickerMode === 'attachment') {
            setPendingAttachmentEffect(effectsPickerSelection);
            setShowStickers(false);
            toast.success('下一条媒体消息将使用所选特效');
          } else {
            send(effectsPickerSelection);
          }
        }}
        onClose={() => setEffectsPickerOpen(false)}
      />
      </div>
    </div>
  );
}
