/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const loginApplicant = vi.fn();
const setApplicantPin = vi.fn();
const verifyRecruitRegisterCode = vi.fn();
const requestRecruitVerifyCode = vi.fn();
const requestApplicantPinResetCode = vi.fn();
const resetApplicantPin = vi.fn();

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
    setApplicantPin: (...args: unknown[]) => setApplicantPin(...args),
    verifyRecruitRegisterCode: (...args: unknown[]) => verifyRecruitRegisterCode(...args),
    requestRecruitVerifyCode: (...args: unknown[]) => requestRecruitVerifyCode(...args),
    requestApplicantPinResetCode: (...args: unknown[]) => requestApplicantPinResetCode(...args),
    resetApplicantPin: (...args: unknown[]) => resetApplicantPin(...args),
  };
});

import ApplicantAuthForm from './ApplicantAuthForm';

const EMAIL = '123456@qq.com';
const TOKEN = 'a'.repeat(64);
const SESSION_TOKEN = 'b'.repeat(64);
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

afterEach(() => {
  cleanup();
  localStorage.clear();
  loginApplicant.mockReset();
  setApplicantPin.mockReset();
  verifyRecruitRegisterCode.mockReset();
  requestRecruitVerifyCode.mockReset();
  requestApplicantPinResetCode.mockReset();
  resetApplicantPin.mockReset();
});

function fillInput(container: HTMLElement, selector: string, value: string) {
  const input = container.querySelector(selector) as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
}

function fillCodeBox(container: HTMLElement, value: string) {
  const box = container.querySelector('.code-input input') as HTMLInputElement;
  fireEvent.change(box, { target: { value } });
}

describe('ApplicantAuthForm 登录页签', () => {
  it('邮箱格式不对不调登录接口', async () => {
    const onLoggedIn = vi.fn();
    const { container, getByText } = render(<ApplicantAuthForm onLoggedIn={onLoggedIn} />);
    fillInput(container, '#rj-auth-login-email', 'not-an-email');
    fillInput(container, '#rj-auth-login-pin', '246810');
    // 直接发 submit 事件：点提交按钮时浏览器原生校验会先拦下格式不对的
    // type=email 输入、不走到 onSubmit，这里测的是表单自己的格式校验分支。
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);
    await waitFor(() => {
      expect(getByText('QQ 邮箱格式不对，请检查一下。')).toBeTruthy();
    });
    expect(loginApplicant).not.toHaveBeenCalled();
    expect(onLoggedIn).not.toHaveBeenCalled();
  });

  it('登录成功调 onLoggedIn 并存会话', async () => {
    const onLoggedIn = vi.fn();
    loginApplicant.mockResolvedValue({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt: FUTURE });
    const { container } = render(<ApplicantAuthForm onLoggedIn={onLoggedIn} />);
    fillInput(container, '#rj-auth-login-email', EMAIL);
    fillInput(container, '#rj-auth-login-pin', '246810');
    fireEvent.click(container.querySelector('.rj-submit') as HTMLButtonElement);
    await waitFor(() => {
      expect(onLoggedIn).toHaveBeenCalledWith({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt: FUTURE });
    });
    const saved = JSON.parse(localStorage.getItem('qz_recruit_session') ?? 'null') as { qqEmail: string } | null;
    expect(saved?.qqEmail).toBe(EMAIL);
  });

  it('忘记代码：发码重设成功显示成功提示', async () => {
    const onLoggedIn = vi.fn();
    requestApplicantPinResetCode.mockResolvedValue(undefined);
    resetApplicantPin.mockResolvedValue(undefined);
    const { container, getByRole, getByText } = render(<ApplicantAuthForm onLoggedIn={onLoggedIn} />);
    fireEvent.click(getByRole('button', { name: '忘记代码' }));
    fillInput(container, '#rj-auth-reset-email', EMAIL);
    fireEvent.click(getByRole('button', { name: '获取验证码' }));
    await waitFor(() => {
      expect(container.querySelector('.code-input input')).toBeTruthy();
    });
    fillCodeBox(container, '123456');
    fillInput(container, '#rj-auth-reset-pin', '246810');
    fireEvent.click(getByRole('button', { name: '重设代码' }));
    await waitFor(() => {
      expect(getByText('代码已重设好，可以用新代码登录了。')).toBeTruthy();
    });
    expect(resetApplicantPin).toHaveBeenCalledWith({ qqEmail: EMAIL, code: '123456', pin: '246810' });
  });
});

describe('ApplicantAuthForm 注册页签', () => {
  it('注册全流程：发码→验码→设码→登录，免码 token 存本设备', async () => {
    const onLoggedIn = vi.fn();
    requestRecruitVerifyCode.mockResolvedValue(undefined);
    verifyRecruitRegisterCode.mockResolvedValue({ verifyToken: TOKEN, verifyExpiresAt: FUTURE });
    setApplicantPin.mockResolvedValue(undefined);
    loginApplicant.mockResolvedValue({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt: FUTURE });
    const { container, getByRole } = render(<ApplicantAuthForm onLoggedIn={onLoggedIn} />);
    fireEvent.click(getByRole('tab', { name: '注册账号' }));
    fillInput(container, '#rj-auth-reg-email', EMAIL);
    fireEvent.click(getByRole('button', { name: '获取验证码' }));
    await waitFor(() => {
      expect(container.querySelector('.code-input input')).toBeTruthy();
    });
    expect(requestRecruitVerifyCode).toHaveBeenCalledWith(EMAIL, 'register');
    fillCodeBox(container, '123456');
    fillInput(container, '#rj-auth-reg-pin', '246810');
    fireEvent.click(getByRole('button', { name: '注册并登录' }));
    await waitFor(() => {
      expect(onLoggedIn).toHaveBeenCalledWith({ qqEmail: EMAIL, sessionToken: SESSION_TOKEN, expiresAt: FUTURE });
    });
    expect(verifyRecruitRegisterCode).toHaveBeenCalledWith(EMAIL, '123456');
    expect(setApplicantPin).toHaveBeenCalledWith({ qqEmail: EMAIL, pin: '246810', verifyToken: TOKEN });
    const saved = JSON.parse(localStorage.getItem('qz_recruit_verified') ?? 'null') as { verifyToken: string } | null;
    expect(saved?.verifyToken).toBe(TOKEN);
  });

  it('弱码不提交：123456 直接拦下', async () => {
    const onLoggedIn = vi.fn();
    requestRecruitVerifyCode.mockResolvedValue(undefined);
    const { container, getByRole, getByText } = render(<ApplicantAuthForm onLoggedIn={onLoggedIn} />);
    fireEvent.click(getByRole('tab', { name: '注册账号' }));
    fillInput(container, '#rj-auth-reg-email', EMAIL);
    fireEvent.click(getByRole('button', { name: '获取验证码' }));
    await waitFor(() => {
      expect(container.querySelector('.code-input input')).toBeTruthy();
    });
    fillCodeBox(container, '123456');
    fillInput(container, '#rj-auth-reg-pin', '123456');
    fireEvent.click(getByRole('button', { name: '注册并登录' }));
    await waitFor(() => {
      expect(getByText('这个代码太常见了，换一个不好猜的。')).toBeTruthy();
    });
    expect(verifyRecruitRegisterCode).not.toHaveBeenCalled();
    expect(setApplicantPin).not.toHaveBeenCalled();
    expect(onLoggedIn).not.toHaveBeenCalled();
  });

  it('已有账号的邮箱点注册：提示并切回登录页签', async () => {
    const onLoggedIn = vi.fn();
    requestRecruitVerifyCode.mockResolvedValue(undefined);
    verifyRecruitRegisterCode.mockResolvedValue({ verifyToken: TOKEN, verifyExpiresAt: FUTURE });
    setApplicantPin.mockRejectedValue(new Error('pin already set'));
    const { container, getByRole, getByText } = render(<ApplicantAuthForm onLoggedIn={onLoggedIn} />);
    fireEvent.click(getByRole('tab', { name: '注册账号' }));
    fillInput(container, '#rj-auth-reg-email', EMAIL);
    fireEvent.click(getByRole('button', { name: '获取验证码' }));
    await waitFor(() => {
      expect(container.querySelector('.code-input input')).toBeTruthy();
    });
    fillCodeBox(container, '123456');
    fillInput(container, '#rj-auth-reg-pin', '246810');
    fireEvent.click(getByRole('button', { name: '注册并登录' }));
    await waitFor(() => {
      expect(getByText('该邮箱已注册，请直接登录。')).toBeTruthy();
    });
    expect(getByRole('tab', { name: '登录' }).getAttribute('aria-selected')).toBe('true');
    expect(loginApplicant).not.toHaveBeenCalled();
    expect(onLoggedIn).not.toHaveBeenCalled();
  });
});
