/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const navigate = vi.fn();
const getApplicantProfile = vi.fn();

vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));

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
    getApplicantProfile: (...args: unknown[]) => getApplicantProfile(...args),
  };
});

import JobsAccountButton from './JobsAccountButton';

const EMAIL = '123456@qq.com';
const SESSION_TOKEN = 'b'.repeat(64);
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
const PAST = new Date(Date.now() - 1000).toISOString();

const PROFILE = {
  qqEmail: EMAIL,
  name: '小明',
  avatarPath: null,
  avatarUrl: null,
  applications: [],
  currentPositions: [],
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  navigate.mockReset();
  getApplicantProfile.mockReset();
});

function saveSession(expiresAt: string) {
  localStorage.setItem(
    'qz_recruit_session',
    JSON.stringify({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt }),
  );
}

describe('JobsAccountButton 未登录', () => {
  it('显示“登录”按钮，点开跳到个人中心页（不再弹登录弹窗）', () => {
    const { getByRole, queryByRole } = render(<JobsAccountButton />);
    expect(getByRole('button', { name: '登录' })).toBeTruthy();
    fireEvent.click(getByRole('button', { name: '登录' }));
    expect(navigate).toHaveBeenCalledWith('/jobs/account');
    expect(queryByRole('dialog')).toBeNull();
  });
});

describe('JobsAccountButton 已登录', () => {
  it('显示上传的头像，点开跳到个人中心页', async () => {
    saveSession(FUTURE);
    getApplicantProfile.mockResolvedValue({ ...PROFILE, avatarUrl: 'https://example.com/a.jpg' });
    const { container } = render(<JobsAccountButton />);
    await waitFor(() => {
      const avatar = container.querySelector('.rj-jobs-account-btn--avatar img') as HTMLImageElement;
      expect(avatar?.src).toContain('example.com/a.jpg');
    });
    fireEvent.click(container.querySelector('.rj-jobs-account-btn--avatar') as HTMLButtonElement);
    expect(navigate).toHaveBeenCalledWith('/jobs/account');
  });

  it('没有上传头像时显示 QQ 头像', async () => {
    saveSession(FUTURE);
    getApplicantProfile.mockResolvedValue(PROFILE);
    const { container } = render(<JobsAccountButton />);
    await waitFor(() => {
      const avatar = container.querySelector('.rj-jobs-account-btn--avatar img') as HTMLImageElement;
      expect(avatar?.src).toContain('q1.qlogo.cn');
      expect(avatar?.src).toContain('nk=123456');
    });
  });

  it('会话已过期显示登录按钮，不拉档案', () => {
    saveSession(PAST);
    render(<JobsAccountButton />);
    expect(getApplicantProfile).not.toHaveBeenCalled();
  });

  it('档案拉取失败清掉会话，按钮变回“登录”', async () => {
    saveSession(FUTURE);
    getApplicantProfile.mockRejectedValue(new Error('gone'));
    const { getByRole } = render(<JobsAccountButton />);
    await waitFor(() => {
      expect(getByRole('button', { name: '登录' })).toBeTruthy();
    });
    expect(localStorage.getItem('qz_recruit_session')).toBeNull();
  });
});
