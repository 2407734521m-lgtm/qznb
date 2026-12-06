import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { combineIslandAlertBatch, createIslandAlertActivity, type IslandAlertInput } from './QianzhiIslandAlert';

const makeAlert = (overrides: Partial<IslandAlertInput> = {}): IslandAlertInput => ({
  id: 'notice-1',
  kind: 'interaction',
  title: '有人评论了你的动态',
  body: '这段内容不应出现在合并预览中',
  priority: 28,
  alert: false,
  onPress: vi.fn(),
  ...overrides,
});

describe('combineIslandAlertBatch', () => {
  it('returns null for an empty queue and preserves a single alert unchanged', () => {
    expect(combineIslandAlertBatch([])).toBeNull();
    const single = makeAlert();
    expect(combineIslandAlertBatch([single])).toBe(single);
  });

  it('combines a burst and keeps the highest-priority destination', () => {
    const low = makeAlert({ id: 'like-1', kind: 'interaction', priority: 28 });
    const friendAction = vi.fn();
    const high = makeAlert({
      id: 'friend-2',
      kind: 'friend',
      priority: 46,
      title: '收到新的好友申请',
      alert: true,
      onPress: friendAction,
    });

    const batch = combineIslandAlertBatch([low, high]);

    expect(batch).toMatchObject({
      kind: 'friend',
      title: '收到 2 条新提醒',
      priority: 46,
      alert: true,
      durationMs: 7500,
    });
    expect(batch?.id).toContain('batch-like-1-friend-2-2');
    expect(batch?.body).toContain('互动');
    expect(batch?.body).toContain('好友申请');
    expect(batch?.body).not.toContain('这段内容');
    batch?.onPress?.();
    expect(friendAction).toHaveBeenCalledOnce();
  });

  it('keeps ordinary interaction batches compact instead of forcing expansion', () => {
    const batch = combineIslandAlertBatch([
      makeAlert({ id: 'like-a' }),
      makeAlert({ id: 'comment-b', title: '收到新评论' }),
    ]);
    expect(batch?.kind).toBe('interaction');
    expect(batch?.alert).toBe(false);
    expect(batch?.priority).toBe(28);
  });

  it('keeps the merged count on the combined alert', () => {
    const batch = combineIslandAlertBatch([
      makeAlert({ id: 'like-a' }),
      makeAlert({ id: 'comment-b', title: '收到新评论' }),
      makeAlert({ id: 'friend-c', kind: 'friend', priority: 46 }),
    ]);
    expect(batch?.count).toBe(3);
    expect(batch?.title).toBe('收到 3 条新提醒');
  });

  it('counts a nested combination for everything it stands for', () => {
    const inner = combineIslandAlertBatch([makeAlert({ id: 'a' }), makeAlert({ id: 'b' })]);
    const batch = combineIslandAlertBatch([inner!, makeAlert({ id: 'c' })]);
    expect(batch?.count).toBe(3);
  });

  it('merges mentions into one @我 banner opening the latest conversation', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const batch = combineIslandAlertBatch([
      makeAlert({ id: 'm1', kind: 'message', priority: 58, mention: true, title: '千 @ 了你', onPress: first }),
      makeAlert({ id: 'like', kind: 'interaction', priority: 28 }),
      makeAlert({ id: 'm2', kind: 'message', priority: 58, mention: true, title: '只只 @ 了你', onPress: latest }),
    ]);
    expect(batch).toMatchObject({ mention: true, title: '有人 @ 了你 ×2', count: 2, durationMs: 3000, priority: 58 });
    batch?.onPress?.();
    expect(latest).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });

  it('keeps a single mention wording without a count suffix', () => {
    const batch = combineIslandAlertBatch([
      makeAlert({ id: 'm1', kind: 'message', priority: 58, mention: true, title: '千 @ 了你' }),
      makeAlert({ id: 'like', kind: 'interaction', priority: 28 }),
    ]);
    expect(batch?.title).toBe('有人 @ 了你');
    expect(batch?.count).toBe(1);
  });
});


describe('quick reply metadata', () => {
  it('preserves a single-message quick reply action', () => {
    const onQuickReply = vi.fn(async () => {});
    const message = makeAlert({ kind: 'message', onQuickReply });
    expect(combineIslandAlertBatch([message])?.onQuickReply).toBe(onQuickReply);
  });

  it('does not attach a single conversation quick reply to a mixed batch', () => {
    const onQuickReply = vi.fn(async () => {});
    const batch = combineIslandAlertBatch([
      makeAlert({ id: 'message-1', kind: 'message', priority: 55, onQuickReply }),
      makeAlert({ id: 'notice-2', kind: 'system', priority: 36 }),
    ]);
    expect(batch).not.toHaveProperty('onQuickReply');
  });
});

describe('createIslandAlertActivity count badge', () => {
  const noop = () => {};
  const build = (input: IslandAlertInput) =>
    createIslandAlertActivity(input, { end: noop, scheduleEnd: noop });

  it('passes the merged count to the compact and minimal slots', () => {
    const options = build(makeAlert({ count: 3, title: '收到 3 条新提醒' }));
    expect((options.compact?.leading as ReactElement<{ count?: number }>).props.count).toBe(3);
    expect((options.minimal as ReactElement<{ count?: number }>).props.count).toBe(3);
  });

  it('leaves the count off for a single alert', () => {
    const options = build(makeAlert());
    expect((options.compact?.leading as ReactElement<{ count?: number }>).props.count).toBeUndefined();
  });
});
