import { describe, expect, it } from 'vitest';
import { lastSeenAt } from './lastSeen';

describe('lastSeenAt', () => {
  it('心跳比登录晚时取心跳（只只：登录 11-15，心跳 12-13）', () => {
    expect(lastSeenAt({
      last_sign_in_at: '2026-11-15T12:37:22.388Z',
      presence_updated_at: '2026-12-13T01:54:02.396Z',
    })).toBe('2026-12-13T01:54:02.396Z');
  });

  it('登录比心跳晚时取登录', () => {
    expect(lastSeenAt({
      last_sign_in_at: '2026-12-13T03:08:57.563Z',
      presence_updated_at: '2026-12-12T13:29:53.930Z',
    })).toBe('2026-12-13T03:08:57.563Z');
  });

  it('只有一边有值时取有值的那边', () => {
    expect(lastSeenAt({ last_sign_in_at: '2026-12-01T00:00:00.000Z', presence_updated_at: null }))
      .toBe('2026-12-01T00:00:00.000Z');
    expect(lastSeenAt({ last_sign_in_at: null, presence_updated_at: '2026-12-02T00:00:00.000Z' }))
      .toBe('2026-12-02T00:00:00.000Z');
  });

  it('两边都没有时返回 null', () => {
    expect(lastSeenAt({ last_sign_in_at: null, presence_updated_at: null })).toBeNull();
    expect(lastSeenAt({})).toBeNull();
  });

  it('非法日期字符串被忽略', () => {
    expect(lastSeenAt({ last_sign_in_at: 'not-a-date', presence_updated_at: '2026-12-02T00:00:00.000Z' }))
      .toBe('2026-12-02T00:00:00.000Z');
  });
});
