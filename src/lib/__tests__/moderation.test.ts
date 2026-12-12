import { describe, expect, it, vi } from 'vitest';

// moderation.ts 顶部 import 的 supabase.ts 会在模块加载时读 window，
// Node 环境下直接 import 会炸；这里把 supabase 客户端 mock 掉，只测 hasPendingReport 的去重判定。
const maybeSingle = vi.fn();
const chain = {
  select: vi.fn(() => chain),
  eq: vi.fn(() => chain),
  limit: vi.fn(() => chain),
  maybeSingle,
};
vi.mock('../supabase', () => ({
  supabase: { from: vi.fn(() => chain) },
}));

import { hasPendingReport } from '../moderation';

describe('hasPendingReport（F7 举报去重）', () => {
  it('查到 pending 举报时返回 true', async () => {
    maybeSingle.mockResolvedValueOnce({ data: { id: 'r1' }, error: null });
    await expect(hasPendingReport('u1', 'post', '123')).resolves.toBe(true);
    // 去重查询限定 reporter + target_type + target_id + pending。
    expect(chain.eq).toHaveBeenCalledWith('reporter_id', 'u1');
    expect(chain.eq).toHaveBeenCalledWith('target_type', 'post');
    expect(chain.eq).toHaveBeenCalledWith('target_id', '123');
    expect(chain.eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('没有 pending 举报时返回 false', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    await expect(hasPendingReport('u1', 'love_wall', 'abc')).resolves.toBe(false);
  });

  it('查询失败时放行（返回 false，不因一次读失败挡住举报）', async () => {
    maybeSingle.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    await expect(hasPendingReport('u1', 'member', 'm1')).resolves.toBe(false);
  });

  it('reporter 或 target 为空时直接返回 false，不发查询', async () => {
    await expect(hasPendingReport('', 'post', '123')).resolves.toBe(false);
    await expect(hasPendingReport('u1', 'post', '')).resolves.toBe(false);
    expect(maybeSingle).not.toHaveBeenCalled();
  });
});
