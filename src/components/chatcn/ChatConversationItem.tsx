import type { ReactNode } from 'react';
import './ChatConversationItem.css';

export interface ChatConversationItemProps {
  title: string;
  avatar: ReactNode;
  preview: string;
  time: string;
  unreadCount?: number;
  isUnread?: boolean;
  pinned?: boolean;
  muted?: boolean;
  active?: boolean;
  isDraft?: boolean;
  onClick: () => void;
  onPointerDown?: () => void;
}

/**
 * Adapted from ChatCN's ChatConversationItem / ConversationItem pattern.
 * Keeps the upstream composition (avatar, title/time, preview/unread) while
 * using qznb's existing avatar, data and interaction handlers.
 */
export default function ChatConversationItem({
  title,
  avatar,
  preview,
  time,
  unreadCount = 0,
  isUnread = unreadCount > 0,
  pinned = false,
  muted = false,
  active = false,
  isDraft = false,
  onClick,
  onPointerDown,
}: ChatConversationItemProps) {
  return (
    <button
      type="button"
      className={'chatcn-conversation-item' + (isUnread ? ' is-unread' : '') + (pinned ? ' is-pinned' : '') + (muted ? ' is-muted' : '') + (active ? ' is-active' : '')}
      onPointerDown={onPointerDown}
      onClick={onClick}
      aria-label={title + (pinned ? '，已置顶' : '') + (muted ? '，消息免打扰' : '') + (isDraft ? '，草稿' : '') + (isUnread ? '，有未读消息' : '') + '，' + preview}
    >
      <span className="chatcn-conversation-avatar">{avatar}</span>
      <span className="chatcn-conversation-copy">
        <span className="chatcn-conversation-heading">
          <span className="chatcn-conversation-title">
            <span className="chatcn-conversation-title-text">{title}</span>
            {pinned && (
              <svg className="chatcn-conversation-pin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 3h8l-1 6 3 3v2H6v-2l3-3-1-6Zm4 11v7" />
              </svg>
            )}
            {muted && (
              <svg className="chatcn-conversation-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 9a6 6 0 0 0-11.8-1.5M5 17h14l-1.5-2v-4a5.5 5.5 0 0 0-.7-2.7M10 21h4M3 3l18 18" />
              </svg>
            )}
          </span>
          <time className="chatcn-conversation-time">{time}</time>
        </span>
        <span className="chatcn-conversation-preview-line">
          <span className="chatcn-conversation-preview">{isDraft && <span className="chatcn-conversation-draft">草稿 </span>}{preview}</span>
          {unreadCount > 0 && (
            <span className="chatcn-conversation-unread" aria-label={unreadCount + ' 条未读'}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}
