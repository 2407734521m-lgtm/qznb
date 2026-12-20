/**
 * 工单 #55 第 10 批（班级群聊 491~500）主站前端：群聊 RPC 的纯函数部分。
 *
 * 模型只借 Rocket.Chat 的群聊做法（公开/私有频道、成员与角色、已读回执、
 * @提及、禁言、撤回、解散软删），代码按本站 Supabase 架构自己写，未抄
 * 上游代码（Rocket.Chat 是 Meteor + Mongo 栈，没法原样跑）。RPC 名与参数
 * 以后端契约 docs/wo55-big10-chat-contract.md 为准，不自拟。
 */

export type PublicRoom = {
  room_id: number;
  group_name: string;
  member_count: number;
  created_at: string;
  last_message_at: string | null;
};

export type RoomReadEntry = {
  profile_id: string;
  username: string;
  display_name: string | null;
  read_at: string;
};

/**
 * 解析输入框光标前的 @ 查询：找光标前最后一个 @，且 @ 与光标之间没有
 * 空白（有空白说明 @ 段已结束）。返回 @ 的起始位置与查询串。
 * 后端解析要求 @用户名后跟空格或标点，@ 选人插入时一定补一个空格。
 */
export function parseAtQuery(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  const query = before.slice(at + 1);
  if (/\s/.test(query)) return null;
  // @ 前一位是字母/数字/下划线时，当它是邮箱或用户名的一部分，不触发。
  const prev = at > 0 ? before[at - 1] : '';
  if (prev && /[\p{L}\p{N}_]/u.test(prev)) return null;
  return { start: at, query };
}

/** 把 [atStart, cursor) 换成 `@用户名 `（末尾补空格，后端解析才认），返回新文本与光标。 */
export function insertAtMention(
  text: string,
  atStart: number,
  cursor: number,
  username: string,
): { text: string; cursor: number } {
  const insertion = '@' + username + ' ';
  return {
    text: text.slice(0, atStart) + insertion + text.slice(cursor),
    cursor: atStart + insertion.length,
  };
}

/**
 * send_room_message 失败文案映射。只认后端契约里写明的错误：
 * 42501 未授权（禁言 / 非群成员 / 未登录）、22023 状态非法（已解散 /
 * 内容非法）。认不出的返回 null，调用方用通用文案。
 */
export function roomSendErrorText(error: { code?: string; message?: string } | null | undefined): string | null {
  if (!error) return null;
  const message = error.message ?? '';
  if (error.code === '42501') {
    if (/muted in this group/i.test(message)) return '你已被禁言，暂时无法在本群发言。';
    if (/not a group member/i.test(message)) return '你已不在这个群里，无法发送消息。';
    if (/restricted by moderation/i.test(message)) return '你的聊天功能已被限制，暂时无法发送消息。';
    if (/not authenticated/i.test(message)) return '请先登录后再发送消息。';
    return '没有权限发送这条消息。';
  }
  if (error.code === '22023') {
    if (/group is dissolved/i.test(message)) return '该群已解散，无法发送消息。';
    if (/invalid message content/i.test(message)) return '消息内容不符合要求（1~2000 字）。';
    if (/media messages use the direct upload flow/i.test(message)) return '媒体消息请走上传流程。';
    if (/reply target not found/i.test(message)) return '回复的消息不在这个群里。';
    return '这条消息现在发不出去。';
  }
  return null;
}
