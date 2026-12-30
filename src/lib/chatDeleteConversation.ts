/**
 * 删除整个会话（仅自己这边），复用已有接口，不新增任何接口：
 * 1) 把会话里的消息逐条记为“仅自己删除”（已有 RPC
 *    delete_chat_message_for_me，幂等，重复点不报错）；
 * 2) 再调已有 hide_conversation 把会话从自己的列表拿掉。
 *
 * 不动对方：对方的列表与消息记录一字不动；新消息进来时数据库触发器会
 * 取消隐藏、会话带新消息回来，旧消息仍保持“仅自己已删”状态。
 * 任一步失败都抛错、hide 不执行，调用方把行放回原位、用户可重试；
 * 已经删掉的消息是幂等的，再删一次也不报错。
 */

export interface DeleteConversationDeps {
  /** 分页读会话的消息 id（按 id 升序，from 起、取 pageSize 条）。 */
  listMessageIds: (conversationId: number, from: number, pageSize: number) => Promise<number[]>;
  /** 已有 RPC delete_chat_message_for_me 的一次调用。 */
  deleteMessageForMe: (messageId: number) => Promise<void>;
  /** 已有 RPC hide_conversation 的一次调用。 */
  hideConversation: (conversationId: number) => Promise<void>;
}

export async function deleteConversationForMe(
  conversationId: number,
  deps: DeleteConversationDeps,
  opts?: { pageSize?: number; batchSize?: number },
): Promise<{ messageCount: number }> {
  const pageSize = opts?.pageSize ?? 1000;
  const batchSize = opts?.batchSize ?? 20;

  // 1) 分页取全部消息 id。
  const messageIds: number[] = [];
  let from = 0;
  for (;;) {
    const page = await deps.listMessageIds(conversationId, from, pageSize);
    messageIds.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }

  // 2) 逐条仅自己删除（batchSize 并发一批；任一条失败都先停下、不 hide）。
  for (let i = 0; i < messageIds.length; i += batchSize) {
    const chunk = messageIds.slice(i, i + batchSize);
    const results = await Promise.allSettled(chunk.map((id) => deps.deleteMessageForMe(id)));
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (failed > 0) throw new Error(`${failed} 条消息删除失败`);
  }

  // 3) 从自己的列表拿掉。
  await deps.hideConversation(conversationId);
  return { messageCount: messageIds.length };
}
