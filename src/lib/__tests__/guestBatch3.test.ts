/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const createSignedUrls = vi.fn(async (paths: string[], _expiresIn: number) => ({
  data: paths.map(path => ({ path, signedUrl: `https://signed.test/${path}` })),
  error: null,
}));

vi.mock('../supabase', () => ({
  supabase: {
    storage: { from: () => ({ createSignedUrls: (paths: string[], expiresIn: number) => createSignedUrls(paths, expiresIn) }) },
  },
  supabaseBaseUrl: 'https://test.example',
  supabaseAnonKey: 'test-anon',
}));

import { isReservedGuestNickname } from '../../components/GuestNicknameDialog';
import { useThumbSignedUrlsWithStatus } from '../media';

describe('P3-6 游客昵称保留名', () => {
  it('保留名精确命中（去空格后）', () => {
    for (const name of ['游客', '千栀', '千', '只只', ' 游客 ']) {
      expect(isReservedGuestNickname(name)).toBe(true);
    }
  });

  it('自动生成的「游客·随机 4 位」不命中，普通昵称不命中', () => {
    expect(isReservedGuestNickname('游客·4821')).toBe(false);
    expect(isReservedGuestNickname('小明')).toBe(false);
    expect(isReservedGuestNickname('')).toBe(false);
  });
});

describe('P2-5 批量签名 57 分钟定时重签', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('57 分钟后复拉一次（缓存未过期时不重新签名），114 分钟后重新签名', async () => {
    const { result } = renderHook(() => useThumbSignedUrlsWithStatus('media', ['a/b.jpg'], '480'));
    await act(async () => {});
    await act(async () => {});
    expect(result.current.urls['a/b.jpg']?.full).toBe('https://signed.test/a/b.jpg');
    // 初次加载：原图 batch + 小图 batch 各签一次。
    expect(createSignedUrls).toHaveBeenCalledTimes(2);
    const firstUrls = result.current.urls;

    // 57 分钟后定时器触发、复拉一次：缓存剩余 80 秒（>60 秒阈值）故命中缓存，
    // 不重新签名，但 hook 重新走了一遍加载（urls 对象换了新引用）。
    await act(async () => { vi.advanceTimersByTime(57 * 60_000); });
    await act(async () => {});
    await act(async () => {});
    expect(result.current.urls).not.toBe(firstUrls);
    expect(result.current.urls['a/b.jpg']?.full).toBe('https://signed.test/a/b.jpg');
    expect(createSignedUrls).toHaveBeenCalledTimes(2);

    // 再过 57 分钟（累计 114 分钟）：缓存已过期，必须重新签名。
    await act(async () => { vi.advanceTimersByTime(57 * 60_000); });
    await act(async () => {});
    await act(async () => {});
    expect(createSignedUrls).toHaveBeenCalledTimes(4);
    expect(result.current.urls['a/b.jpg']?.full).toBe('https://signed.test/a/b.jpg');
  });
});
