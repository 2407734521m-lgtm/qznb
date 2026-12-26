/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const signInWithPassword = vi.fn();
const functionsInvoke = vi.fn();
const rpc = vi.fn();

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPassword: (...args: unknown[]) => signInWithPassword(...args),
      setSession: () => Promise.resolve({ data: { session: null }, error: null }),
    },
    functions: { invoke: (...args: unknown[]) => functionsInvoke(...args) },
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => { throw new Error('from() should not be called on the login page'); },
  },
  supabaseBaseUrl: 'https://test.example',
  supabaseAnonKey: 'test-anon',
  configured: true,
}));
vi.mock('../lib/trustedLogin', () => ({ trustedLoginAvailable: true }));
vi.mock('../lib/deviceFingerprint', () => ({ reportLoginDevice: vi.fn() }));
vi.mock('../lib/dialog', () => ({ alertDialog: vi.fn() }));
vi.mock('../lib/qqAvatar', () => ({
  getQqAvatarPreviewUrl: () => '',
  getQqNumberFromEmail: () => '',
}));
vi.mock('../components/FeedbackModal', () => ({ default: () => null }));
vi.mock('../components/VisitCounter', () => ({ default: () => null }));

import Login from './Login';

afterEach(() => {
  cleanup();
  signInWithPassword.mockReset();
  functionsInvoke.mockReset();
  rpc.mockReset();
});

function fillEmailLogin(container: HTMLElement) {
  // 上游 GlassInput（@ui-sdk Input）只监听原生 input 事件，fireEvent.change
  // 发的是 change 事件、到不了 onValueChange，这里直接发 input 事件。
  const ident = container.querySelector('input[aria-label="账号"]') as HTMLInputElement;
  const pw = container.querySelector('input[aria-label="密码"]') as HTMLInputElement;
  fireEvent.input(ident, { target: { value: '123456@qq.com' } });
  fireEvent.input(pw, { target: { value: 'correct-password' } });
}

function submit(container: HTMLElement) {
  const button = container.querySelector('.starfind-btn-primary') as HTMLButtonElement;
  fireEvent.click(button);
}

describe('Login doLogin（邮箱分支）', () => {
  it('勾选记住我时，邮箱登录成功后补调 trust_device', async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: null });
    functionsInvoke.mockResolvedValue({ data: { ok: true, device_trusted: true }, error: null });
    rpc.mockResolvedValue({ data: null, error: null });
    const { container, getByLabelText } = render(<Login />);
    fillEmailLogin(container);
    fireEvent.click(getByLabelText('信任此私人设备 30 天'));
    submit(container);
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalledWith({
      email: '123456@qq.com',
      password: 'correct-password',
    }));
    await waitFor(() => expect(functionsInvoke).toHaveBeenCalledWith('username-login', {
      body: { action: 'trust_device' },
    }));
    expect(container.querySelector('.err')).toBeNull();
  });

  it('不勾选记住我时，不调 trust_device', async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: null });
    rpc.mockResolvedValue({ data: null, error: null });
    const { container } = render(<Login />);
    fillEmailLogin(container);
    submit(container);
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector('.starfind-btn-primary')?.textContent).toBe('登录'));
    expect(functionsInvoke).not.toHaveBeenCalled();
  });

  it('trust_device 失败不阻断登录（不报错）', async () => {
    signInWithPassword.mockResolvedValue({ data: {}, error: null });
    functionsInvoke.mockRejectedValue(new Error('Failed to fetch'));
    rpc.mockResolvedValue({ data: null, error: null });
    const { container, getByLabelText } = render(<Login />);
    fillEmailLogin(container);
    fireEvent.click(getByLabelText('信任此私人设备 30 天'));
    submit(container);
    await waitFor(() => expect(signInWithPassword).toHaveBeenCalled());
    await waitFor(() => expect(functionsInvoke).toHaveBeenCalledWith('username-login', {
      body: { action: 'trust_device' },
    }));
    await waitFor(() => expect(container.querySelector('.starfind-btn-primary')?.textContent).toBe('登录'));
    expect(container.querySelector('.err')).toBeNull();
  });

  it('邮箱登录网络闪断时，错误文案走中文映射、不透出 Failed to fetch', async () => {
    signInWithPassword.mockRejectedValue(new Error('Failed to fetch'));
    rpc.mockResolvedValue({ data: null, error: null });
    const { container } = render(<Login />);
    fillEmailLogin(container);
    submit(container);
    await waitFor(() => expect(container.querySelector('.err')?.textContent)
      .toBe('网络连接失败，请检查网络后重试'));
    expect(container.textContent).not.toContain('Failed to fetch');
  });

  it('邮箱用户也能看到“取消本浏览器的设备信任”', () => {
    const { container, getByText } = render(<Login />);
    fillEmailLogin(container);
    expect(getByText('取消本浏览器的设备信任')).toBeTruthy();
  });
});
