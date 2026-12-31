/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const navigate = vi.fn();
const loginApplicant = vi.fn();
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
    loginApplicant: (...args: unknown[]) => loginApplicant(...args),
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
  loginApplicant.mockReset();
  getApplicantProfile.mockReset();
});

function saveSession(expiresAt: string) {
  localStorage.setItem(
    'qz_recruit_session',
    JSON.stringify({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt }),
  );
}

describe('JobsAccountButton 未登录', () => {
  it('显示“登录”按钮，点开登录弹窗（含注册页签）', () => {
    const { container, getByRole } = render(<JobsAccountButton />);
    expect(getByRole('button', { name: '登录' })).toBeTruthy();
    expect(container.querySelector('.rj-jobs-account-btn--avatar')).toBeNull();
    fireEvent.click(getByRole('button', { name: '登录' }));
    expect(getByRole('dialog', { name: '账号登录' })).toBeTruthy();
    expect(getByRole('tab', { name: '登录' })).toBeTruthy();
    expect(getByRole('tab', { name: '注册账号' })).toBeTruthy();
  });

  it('弹窗 portal 到 body，不在按钮容器里（不被带 transform / backdrop-filter 的祖先困住）', () => {
    const { container, getByRole } = render(<JobsAccountButton />);
    fireEvent.click(getByRole('button', { name: '登录' }));
    expect(container.querySelector('.rj-modal-overlay')).toBeNull();
    const overlay = document.querySelector('.rj-modal-overlay') as HTMLElement;
    expect(overlay).toBeTruthy();
    expect(overlay.parentElement).toBe(document.body);
  });

  it('弹窗打开锁住背后滚动，关闭后恢复', () => {
    const { getByRole, queryByRole } = render(<JobsAccountButton />);
    fireEvent.click(getByRole('button', { name: '登录' }));
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(document.querySelector('.rj-modal-overlay') as HTMLElement);
    expect(queryByRole('dialog', { name: '账号登录' })).toBeNull();
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.body.style.overflow).toBe('');
  });

  it('弹窗里登录成功后关闭弹窗、显示头像（QQ 头像兜底）', async () => {
    loginApplicant.mockResolvedValue({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt: FUTURE });
    getApplicantProfile.mockResolvedValue(PROFILE);
    const { container, getByRole, queryByRole } = render(<JobsAccountButton />);
    fireEvent.click(getByRole('button', { name: '登录' }));
    const emailInput = document.querySelector('#rj-auth-login-email') as HTMLInputElement;
    const pinInput = document.querySelector('#rj-auth-login-pin') as HTMLInputElement;
    fireEvent.change(emailInput, { target: { value: EMAIL } });
    fireEvent.change(pinInput, { target: { value: '246810' } });
    fireEvent.click(document.querySelector('.rj-auth .rj-submit') as HTMLButtonElement);
    await waitFor(() => {
      expect(queryByRole('dialog', { name: '账号登录' })).toBeNull();
    });
    const avatar = container.querySelector('.rj-jobs-account-btn--avatar img') as HTMLImageElement;
    expect(avatar).toBeTruthy();
    expect(avatar.src).toContain('q1.qlogo.cn');
    expect(avatar.src).toContain('nk=123456');
  });
});

describe('JobsAccountButton 已登录', () => {
  it('显示上传的头像，点开菜单有邮箱、我的申请、换头像、退出登录', async () => {
    saveSession(FUTURE);
    getApplicantProfile.mockResolvedValue({ ...PROFILE, avatarUrl: 'https://example.com/a.jpg' });
    const { container, getByRole, getByText } = render(<JobsAccountButton />);
    await waitFor(() => {
      const avatar = container.querySelector('.rj-jobs-account-btn--avatar img') as HTMLImageElement;
      expect(avatar?.src).toContain('example.com/a.jpg');
    });
    fireEvent.click(container.querySelector('.rj-jobs-account-btn--avatar') as HTMLButtonElement);
    expect(getByText(EMAIL)).toBeTruthy();
    expect(getByRole('menuitem', { name: '我的申请' })).toBeTruthy();
    expect(getByRole('menuitem', { name: '换头像' })).toBeTruthy();
    expect(getByRole('menuitem', { name: '退出登录' })).toBeTruthy();
    fireEvent.click(getByRole('menuitem', { name: '我的申请' }));
    expect(navigate).toHaveBeenCalledWith('/jobs/status');
  });

  it('退出登录清掉会话，按钮变回“登录”', async () => {
    saveSession(FUTURE);
    getApplicantProfile.mockResolvedValue(PROFILE);
    const { container, getByRole } = render(<JobsAccountButton />);
    await waitFor(() => {
      expect(container.querySelector('.rj-jobs-account-btn--avatar')).toBeTruthy();
    });
    fireEvent.click(container.querySelector('.rj-jobs-account-btn--avatar') as HTMLButtonElement);
    fireEvent.click(getByRole('menuitem', { name: '退出登录' }));
    expect(localStorage.getItem('qz_recruit_session')).toBeNull();
    expect(getByRole('button', { name: '登录' })).toBeTruthy();
  });

  it('会话已过期显示登录按钮，不拉档案', () => {
    saveSession(PAST);
    render(<JobsAccountButton />);
    expect(getApplicantProfile).not.toHaveBeenCalled();
  });
});
