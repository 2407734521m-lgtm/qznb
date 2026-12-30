import { describe, expect, it, vi } from 'vitest';
import { deleteConversationForMe, type DeleteConversationDeps } from './chatDeleteConversation';

function makeDeps(ids: number[], fail?: { deleteIds?: Set<number>; hide?: boolean; listAt?: number }) {
  const calls: string[] = [];
  const deps: DeleteConversationDeps = {
    listMessageIds: vi.fn(async (_conversationId: number, from: number, pageSize: number) => {
      calls.push(`list:${from}`);
      if (fail?.listAt === from) throw new Error('list failed');
      return ids.slice(from, from + pageSize);
    }),
    deleteMessageForMe: vi.fn(async (messageId: number) => {
      calls.push(`delete:${messageId}`);
      if (fail?.deleteIds?.has(messageId)) throw new Error('delete failed');
    }),
    hideConversation: vi.fn(async () => {
      calls.push('hide');
      if (fail?.hide) throw new Error('hide failed');
    }),
  };
  return { deps, calls };
}

describe('deleteConversationForMe', () => {
  it('空会话：只调 hide，不删消息', async () => {
    const { deps, calls } = makeDeps([]);
    const result = await deleteConversationForMe(42, deps);
    expect(result).toEqual({ messageCount: 0 });
    expect(calls).toEqual(['list:0', 'hide']);
    expect(deps.deleteMessageForMe).not.toHaveBeenCalled();
  });

  it('分页取 id：2500 条分 3 页，先删完所有消息、最后才 hide', async () => {
    const ids = Array.from({ length: 2500 }, (_, i) => i + 1);
    const { deps, calls } = makeDeps(ids);
    const result = await deleteConversationForMe(42, deps, { pageSize: 1000, batchSize: 500 });
    expect(result).toEqual({ messageCount: 2500 });
    expect(calls.slice(0, 3)).toEqual(['list:0', 'list:1000', 'list:2000']);
    expect(calls[calls.length - 1]).toBe('hide');
    // hide 之前所有消息都已删过一次。
    const hideAt = calls.indexOf('hide');
    const deleteCalls = calls.slice(0, hideAt).filter((c) => c.startsWith('delete:'));
    expect(deleteCalls).toHaveLength(2500);
    expect(new Set(deleteCalls).size).toBe(2500);
  });

  it('删消息失败：抛错、不 hide，已删的条目可重试（幂等）', async () => {
    const { deps, calls } = makeDeps([1, 2, 3], { deleteIds: new Set([2]) });
    await expect(deleteConversationForMe(42, deps)).rejects.toThrow('1 条消息删除失败');
    expect(calls).not.toContain('hide');
  });

  it('hide 失败：抛错', async () => {
    const { deps } = makeDeps([1, 2], { hide: true });
    await expect(deleteConversationForMe(42, deps)).rejects.toThrow('hide failed');
    expect(deps.deleteMessageForMe).toHaveBeenCalledTimes(2);
  });

  it('取 id 失败：抛错，不删消息、不 hide', async () => {
    const { deps, calls } = makeDeps([1, 2], { listAt: 0 });
    await expect(deleteConversationForMe(42, deps)).rejects.toThrow('list failed');
    expect(calls).toEqual(['list:0']);
    expect(deps.deleteMessageForMe).not.toHaveBeenCalled();
    expect(deps.hideConversation).not.toHaveBeenCalled();
  });
});
