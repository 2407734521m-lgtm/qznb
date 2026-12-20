/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
}));

vi.mock('../auth', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
// AppealButton 挂载时会调 loadMyPendingAppeals（auth.getUser + appeals 表直读），
// 一并 mock 掉，否则 useEffect 里抛未处理异常。
vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: mocks.rpc,
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
      }),
    }),
  },
}));

import CreditSection from './CreditSection';

const creditPayload = {
  profile_id: 'u1', username: 'qianzhi', display_name: '千栀', avatar_path: null,
  score: 90, level: 2, level_name: '成员', manual_level: null,
  last_violation_at: '2026-12-10T08:00:00Z', consecutive_clean_days: 10, report_weight: 3,
  allows: { post_image: true, post_link: true },
  history: [],
  recent_events: [
    { id: 5, event_type: 'report_upheld', points: -10, ref_type: 'report', ref_id: '123', reason: '举报成立', created_at: '2026-12-10T08:00:00Z' },
    { id: 6, event_type: 'daily_recovery', points: 2, ref_type: null, ref_id: null, reason: '连续无违规回分', created_at: '2026-12-17T03:05:00Z' },
  ],
};

function setup(payload: unknown = creditPayload) {
  mocks.rpc.mockImplementation(async (fn: string) => {
    if (fn === 'get_my_credit') return { data: payload, error: null };
    if (fn === 'member_credit_allows') return { data: true, error: null };
    return { data: null, error: new Error('unknown rpc') };
  });
  return render(
    <MemoryRouter>
      <CreditSection />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  mocks.rpc.mockReset();
});

describe('CreditSection（工单 #55 第 12 批 516 + 518）', () => {
  it('渲染分数、等级、连续无违规天数与变动记录', async () => {
    const { findByText, getByText } = setup();
    expect(await findByText('我的信用分')).toBeTruthy();
    expect(getByText('90')).toBeTruthy();
    expect(getByText('Lv2 · 成员')).toBeTruthy();
    expect(getByText(/连续无违规 10 天/)).toBeTruthy();
    expect(getByText(/举报成立/)).toBeTruthy();
    expect(getByText(/每日回分/)).toBeTruthy();
    expect(getByText('-10')).toBeTruthy();
    expect(getByText('+2')).toBeTruthy();
    await waitFor(() => {
      expect(mocks.rpc).toHaveBeenCalledWith('get_my_credit');
      expect(mocks.rpc).toHaveBeenCalledWith('member_credit_allows', { p_profile_id: 'u1', p_scope: 'post_image' });
      expect(mocks.rpc).toHaveBeenCalledWith('member_credit_allows', { p_profile_id: 'u1', p_scope: 'post_link' });
    });
  });

  it('分数低于 60 时显示限制提示与申诉入口', async () => {
    const { findByText } = setup({ ...creditPayload, score: 40, level: 0, level_name: '新手', allows: { post_image: false, post_link: false } });
    expect(await findByText('互动已被限制')).toBeTruthy();
    expect(await findByText('申诉')).toBeTruthy();
    expect(await findByText(/查看我的申诉/)).toBeTruthy();
  });

  it('分数正常时不显示申诉入口，并说明发图发链接权限', async () => {
    const { findByText, queryByText } = setup();
    await findByText('我的信用分');
    await waitFor(() => expect(queryByText('互动已被限制')).toBeNull());
    expect(queryByText('申诉')).toBeNull();
    expect(queryByText(/当前等级可以发图、发链接/)).toBeTruthy();
  });

  it('接口失败时显示错误文案', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error('boom') });
    const { findByText } = render(
      <MemoryRouter>
        <CreditSection />
      </MemoryRouter>,
    );
    expect(await findByText(/信用分暂时无法读取/)).toBeTruthy();
  });
});
