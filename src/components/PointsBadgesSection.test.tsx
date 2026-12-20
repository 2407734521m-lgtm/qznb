/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock('../auth', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('../lib/supabase', () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: mocks.maybeSingle,
  };
  return { supabase: { rpc: mocks.rpc, from: () => chain } };
});

import PointsBadgesSection from './PointsBadgesSection';

const ledgerPayload = {
  profile_id: 'u1',
  total_points: 20,
  rows: [
    { id: 1, points: 20, reason: 'post_published', ref_type: 'post', ref_id: 7, actor_id: 'u1', created_at: '2026-12-20T10:00:00Z' },
  ],
};
const badgesPayload = {
  badges: [
    {
      id: '10000000-0000-4000-8000-000000000001', name: 'First Contribution',
      icon: 'images/badges/first-contribution.svg', description: 'Great! This is the begining of great things.',
      level: 1, rule: { kind: 'post_count', op: '=', min: 1 }, unlocked: true, unlocked_at: '2026-12-19T08:00:00Z',
    },
    {
      id: '10000000-0000-4000-8000-000000000002', name: 'First Thousand Points',
      icon: 'images/badges/first-thousand-points.svg', description: 'Congrats! you have reached 1000 points.',
      level: 1, rule: { kind: 'total_points', op: '>=', min: 1000 }, unlocked: false, unlocked_at: null,
    },
  ],
};
const levelRow = { profile_id: 'u1', total_points: 20, level: 1, level_name: 'beginner' };
const boardPayload = {
  leaderboard: [
    { rank: 1, profile_id: 'u1', username: 'qianzhi', display_name: '千栀', avatar_path: null, total_points: 1500, level: 1, level_name: 'beginner' },
    { rank: 2, profile_id: 'u2', username: 'qian', display_name: '千', avatar_path: null, total_points: 120, level: 1, level_name: 'beginner' },
  ],
};

function mockOk() {
  mocks.rpc.mockImplementation((fn: string) => {
    if (fn === 'get_my_ledger') return Promise.resolve({ data: ledgerPayload, error: null });
    if (fn === 'list_badges') return Promise.resolve({ data: badgesPayload, error: null });
    if (fn === 'get_points_leaderboard') return Promise.resolve({ data: boardPayload, error: null });
    return Promise.resolve({ data: null, error: { message: 'unknown rpc' } });
  });
  mocks.maybeSingle.mockResolvedValue({ data: levelRow, error: null });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('PointsBadgesSection（工单 #55 第 11 批：我的积分 / 徽章）', () => {
  it('渲染等级、总分、徽章墙（未解锁置灰文案）与最近账本', async () => {
    mockOk();
    const { getByText, queryByText } = render(<PointsBadgesSection postCount={1} likeCount={0} />);
    await waitFor(() => expect(getByText('我的积分与徽章')).toBeTruthy());
    await waitFor(() => expect(getByText('Lv1 · 初级')).toBeTruthy());
    expect(getByText('累计 20 分')).toBeTruthy();
    expect(getByText('初露锋芒')).toBeTruthy();
    expect(getByText('千分达成')).toBeTruthy();
    // 未解锁徽章显示“未解锁”，已解锁显示解锁日期。
    expect(getByText('未解锁')).toBeTruthy();
    expect(getByText(/已解锁 · 2026\/12\/19/)).toBeTruthy();
    // 进度条指向下一枚徽章（千分达成），还差 980 分。
    expect(getByText('距离「千分达成」还差 980 分')).toBeTruthy();
    // 最近账本：发动态 +20。
    expect(getByText('发布动态')).toBeTruthy();
    expect(getByText('+20')).toBeTruthy();
    expect(queryByText('查看积分榜 ›')).toBeTruthy();
  });

  it('点未解锁徽章展开详情：解锁条件 + 尚未解锁；点已解锁徽章显示解锁时间', async () => {
    mockOk();
    const { getByText, getByRole } = render(<PointsBadgesSection postCount={1} likeCount={0} />);
    await waitFor(() => expect(getByText('千分达成')).toBeTruthy());
    fireEvent.click(getByRole('button', { name: /千分达成，未解锁/ }));
    await waitFor(() => expect(getByText('解锁条件：累计积分达到 1000 分')).toBeTruthy());
    expect(getByText(/尚未解锁/)).toBeTruthy();
    fireEvent.click(getByRole('button', { name: /初露锋芒，已解锁/ }));
    await waitFor(() => expect(getByText(/解锁时间：2026\/12\/19/)).toBeTruthy());
  });

  it('点“查看积分榜”调 get_points_leaderboard，榜单按名次显示、自己标“我”、总分按 short_number 显示', async () => {
    mockOk();
    const { getByText, getByRole } = render(<PointsBadgesSection postCount={1} likeCount={0} />);
    await waitFor(() => expect(getByText('我的积分与徽章')).toBeTruthy());
    fireEvent.click(getByRole('button', { name: '查看积分榜 ›' }));
    await waitFor(() => expect(getByText('千栀（我）')).toBeTruthy());
    expect(getByText('千')).toBeTruthy();
    expect(getByText('1K+')).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith('get_points_leaderboard', { p_limit: 10 });
  });

  it('三路数据全失败时显示兜底文案，不把整页炸掉', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: { message: 'boom' } });
    const { getByText } = render(<PointsBadgesSection postCount={0} likeCount={0} />);
    await waitFor(() => expect(getByText('积分数据暂时无法读取，请检查网络后重试。')).toBeTruthy());
  });
});
