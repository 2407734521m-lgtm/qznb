import type { ProfileSummary } from './profile';
import type { Database } from '../lib/database.types';

export type Profile = ProfileSummary;

export type ChatMessage = Pick<
  Database['public']['Tables']['messages']['Row'],
  'id' | 'conversation_id' | 'sender_id' | 'body' | 'created_at' | 'reply_to_id' | 'edited_at' | 'deleted_at' | 'expires_at' | 'forwarded_from_message_id' | 'forwarded_from_sender_id' | 'forwarded_from_name'
>;

// Chat 列表查询只取渲染需要的列：messages 表目前共 12 列，全部在渲染 / 已读 /
// 过期 / 转发逻辑中使用。显式列名避免 select('*') 在将来加列后无声变宽（审计第 2 批）。
// 与上方的 ChatMessage Pick 保持一致，改表结构时两处一起改。
export const MESSAGE_COLUMNS =
  'id,conversation_id,sender_id,body,created_at,reply_to_id,edited_at,deleted_at,expires_at,forwarded_from_message_id,forwarded_from_sender_id,forwarded_from_name';

export interface Message {
  id: number; // bigint
  conversation_id: number;
  sender_id: string;
  body: string;
  created_at: string;
  reply_to_id?: number | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  expires_at?: string | null;
  sender?: Profile;
}

export interface Conversation {
  id: number; // bigint
  created_at: string;
  last_message: Message | null;
  other_user: Profile | null;
  // 暂时没有准确未读数，先预留
  unread_count?: number;
}
