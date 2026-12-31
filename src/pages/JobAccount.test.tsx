/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const loginApplicant = vi.fn();
const getApplicantProfile = vi.fn();
const resignPosition = vi.fn();
const updateApplicantAvatar = vi.fn();

vi.mock('react-router-dom', () => ({
  NavLink: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>{children}</a>
  ),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    functions: { invoke: () => Promise.resolve({ data: {}, error: null }) },
    from: () => { throw new Error('from() should not be called'); },
    rpc: () => Promise.resolve({ data: [], error: null }),
  },
  supabaseBaseUrl: 'https://test.example',
  supabaseAnonKey: 'test-anon',
  configured: true,
}));

vi.mock('../lib/recruit', async () => {
  const actual = await vi.importActual<typeof import('../lib/recruit')>('../lib/recruit');
  return {
    ...actual,
    loginApplicant: (...args: unknown[]) => loginApplicant(...args),
    getApplicantProfile: (...args: unknown[]) => getApplicantProfile(...args),
    resignPosition: (...args: unknown[]) => resignPosition(...args),
    updateApplicantAvatar: (...args: unknown[]) => updateApplicantAvatar(...args),
  };
});

import JobAccount from './JobAccount';

const EMAIL = '123456@qq.com';
const SESSION_TOKEN = 'b'.repeat(64);
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

const APPROVED_APP = {
  id: 11,
  position_id: 10,
  position_title: '保洁员',
  status: 'approved',
  created_at: '2026-12-01T00:00:00.000Z',
} as const;

const PROFILE = {
  qqEmail: EMAIL,
  name: '小明',
  avatarPath: null,
  avatarUrl: null,
  applications: [APPROVED_APP],
  currentPositions: ['保洁员'],
};

const PROFILE_AFTER_RESIGN = {
  ...PROFILE,
  applications: [{ ...APPROVED_APP, status: 'dismissed' }],
  currentPositions: [],
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  loginApplicant.mockReset();
  getApplicantProfile.mockReset();
  resignPosition.mockReset();
  updateApplicantAvatar.mockReset();
});

function saveSession() {
  localStorage.setItem(
    'qz_recruit_session',
    JSON.stringify({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt: FUTURE }),
  );
}

describe('JobAccount 未登录', () => {
  it('显示个人中心标题与登录/注册页签', () => {
    const { getByRole } = render(<JobAccount />);
    expect(getByRole('heading', { name: '个人中心' })).toBeTruthy();
    expect(getByRole('tab', { name: '登录' })).toBeTruthy();
    expect(getByRole('tab', { name: '注册账号' })).toBeTruthy();
  });

  it('登录成功后显示我的账号、我的职位与辞职按钮', async () => {
    loginApplicant.mockResolvedValue({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt: FUTURE });
    getApplicantProfile.mockResolvedValue(PROFILE);
    const { getAllByText, getByRole, getByText, queryByRole } = render(<JobAccount />);
    fireEvent.change(document.querySelector('#rj-auth-login-email') as HTMLInputElement, { target: { value: EMAIL } });
    fireEvent.change(document.querySelector('#rj-auth-login-pin') as HTMLInputElement, { target: { value: '246810' } });
    fireEvent.click(document.querySelector('.rj-auth .rj-submit') as HTMLButtonElement);
    await waitFor(() => {
      expect(getByText('我的账号')).toBeTruthy();
    });
    // “保洁员”在“我的职位”和“我的申请”两处都出现。
    expect(getAllByText('保洁员')).toHaveLength(2);
    expect(getByRole('button', { name: '辞职' })).toBeTruthy();
    expect(queryByRole('dialog', { name: '确认辞职' })).toBeNull();
  });
});

describe('JobAccount 已登录', () => {
  it('点辞职弹出确认框，取消不调用辞职', async () => {
    saveSession();
    getApplicantProfile.mockResolvedValue(PROFILE);
    const { getByRole, queryByRole } = render(<JobAccount />);
    await waitFor(() => {
      expect(getByRole('button', { name: '辞职' })).toBeTruthy();
    });
    fireEvent.click(getByRole('button', { name: '辞职' }));
    expect(getByRole('dialog', { name: '确认辞职' })).toBeTruthy();
    expect(document.body.textContent).toContain('确定要辞去「保洁员」吗？辞职后职位空出，需要重新应聘才能回来。');
    fireEvent.click(getByRole('button', { name: '取消' }));
    expect(queryByRole('dialog', { name: '确认辞职' })).toBeNull();
    expect(resignPosition).not.toHaveBeenCalled();
  });

  it('确认辞职后成功，职位消失、申请变已离职', async () => {
    saveSession();
    getApplicantProfile
      .mockResolvedValueOnce(PROFILE)
      .mockResolvedValueOnce(PROFILE_AFTER_RESIGN);
    resignPosition.mockResolvedValue({
      positionId: 10,
      positionTitle: '保洁员',
      name: '小明',
      removedFromHolders: false,
    });
    const { getByRole, getByText, queryByRole, queryByText } = render(<JobAccount />);
    await waitFor(() => {
      expect(getByRole('button', { name: '辞职' })).toBeTruthy();
    });
    fireEvent.click(getByRole('button', { name: '辞职' }));
    fireEvent.click(getByRole('button', { name: '确认辞职' }));
    await waitFor(() => {
      expect(resignPosition).toHaveBeenCalledWith({ sessionToken: SESSION_TOKEN, positionId: 10 });
    });
    await waitFor(() => {
      expect(queryByRole('dialog', { name: '确认辞职' })).toBeNull();
    });
    expect(getByText('已辞去「保洁员」，名额已空出，想回来要重新应聘。')).toBeTruthy();
    expect(queryByRole('button', { name: '辞职' })).toBeNull();
    expect(queryByText('还没有担任任何职位，通过审核后这里会显示。')).toBeTruthy();
    expect(getByText('已离职')).toBeTruthy();
  });

  it('辞职失败时弹窗里显示错误，不关闭', async () => {
    saveSession();
    getApplicantProfile.mockResolvedValue(PROFILE);
    resignPosition.mockRejectedValue(new Error('not holding this position'));
    const { getByRole, queryByRole } = render(<JobAccount />);
    await waitFor(() => {
      expect(getByRole('button', { name: '辞职' })).toBeTruthy();
    });
    fireEvent.click(getByRole('button', { name: '辞职' }));
    fireEvent.click(getByRole('button', { name: '确认辞职' }));
    await waitFor(() => {
      expect(document.body.textContent).toContain('你没有担任这个职位。');
    });
    expect(queryByRole('dialog', { name: '确认辞职' })).toBeTruthy();
  });

  it('没有担任职位时显示空提示，退出登录清掉会话', async () => {
    saveSession();
    getApplicantProfile.mockResolvedValue({ ...PROFILE, applications: [], currentPositions: [] });
    const { getByRole, getByText, queryByRole } = render(<JobAccount />);
    await waitFor(() => {
      expect(getByText('我的账号')).toBeTruthy();
    });
    expect(getByText('还没有担任任何职位，通过审核后这里会显示。')).toBeTruthy();
    expect(queryByRole('button', { name: '辞职' })).toBeNull();
    fireEvent.click(getByRole('button', { name: '退出登录' }));
    expect(localStorage.getItem('qz_recruit_session')).toBeNull();
    expect(getByRole('tab', { name: '登录' })).toBeTruthy();
  });
});
