/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: { rpc: mocks.rpc },
}));

import NotificationChannelSection from './NotificationChannelSection';

const defaultPayload = { email: false, wechat: false, qq: false, in_app: true };

function setup(getPayload: unknown = defaultPayload) {
  mocks.rpc.mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
    if (fn === 'get_my_notification_preferences') return { data: getPayload, error: null };
    if (fn === 'update_my_notification_preferences') {
      return { data: { ...(args?.p_channels as object), in_app: true }, error: null };
    }
    return { data: null, error: new Error('unknown rpc') };
  });
  return render(<NotificationChannelSection onSaved={vi.fn()} />);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NotificationChannelSection', () => {
  it('渲染渠道区：站内信始终开启无开关，三个外部渠道默认全关，并写清微信/QQ 未配置', async () => {
    const { getByText, getByRole, findByRole } = setup();
    await waitFor(() => expect(getByText('通知渠道')).toBeTruthy());
    await findByRole('switch', { name: '邮件通知渠道' });
    expect(getByText('始终开启')).toBeTruthy();
    // 站内信行没有开关：三个 switch 正好是邮件/微信/QQ。
    const switches = document.querySelectorAll('input[role="switch"]');
    expect(switches).toHaveLength(3);
    expect((getByRole('switch', { name: '邮件通知渠道' }) as HTMLInputElement).checked).toBe(false);
    expect((getByRole('switch', { name: '微信通知渠道' }) as HTMLInputElement).checked).toBe(false);
    expect((getByRole('switch', { name: 'QQ通知渠道' }) as HTMLInputElement).checked).toBe(false);
    expect(getByText(/微信 \/ QQ 渠道目前未配置/)).toBeTruthy();
  });

  it('打开邮件开关后调写接口、只传三个外部渠道键，成功显示已保存', async () => {
    const onSaved = vi.fn();
    mocks.rpc.mockImplementation(async (fn: string, args?: Record<string, unknown>) => {
      if (fn === 'get_my_notification_preferences') return { data: defaultPayload, error: null };
      if (fn === 'update_my_notification_preferences') {
        return { data: { ...(args?.p_channels as object), in_app: true }, error: null };
      }
      return { data: null, error: new Error('unknown rpc') };
    });
    const { getByRole, findByText, findByRole } = render(<NotificationChannelSection onSaved={onSaved} />);
    const mailSwitch = (await findByRole('switch', { name: '邮件通知渠道' })) as HTMLInputElement;
    expect(mailSwitch.checked).toBe(false);
    fireEvent.click(mailSwitch);
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('update_my_notification_preferences', {
        p_channels: { email: true, wechat: false, qq: false },
      }),
    );
    expect(await findByText('已保存。')).toBeTruthy();
    expect(onSaved).toHaveBeenCalled();
  });

  it('写接口失败时开关回滚并显示保存失败', async () => {
    mocks.rpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_my_notification_preferences') return { data: defaultPayload, error: null };
      if (fn === 'update_my_notification_preferences') return { data: null, error: new Error('db down') };
      return { data: null, error: new Error('unknown rpc') };
    });
    const { findByText, findByRole } = render(<NotificationChannelSection />);
    const mailSwitch = (await findByRole('switch', { name: '邮件通知渠道' })) as HTMLInputElement;
    expect(mailSwitch.checked).toBe(false);
    fireEvent.click(mailSwitch);
    expect(await findByText('保存失败，请稍后重试。')).toBeTruthy();
    await waitFor(() => expect(mailSwitch.checked).toBe(false));
  });

  it('读接口失败时显示重新读取，点后重试', async () => {
    mocks.rpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_my_notification_preferences') return { data: null, error: new Error('db down') };
      return { data: null, error: new Error('unknown rpc') };
    });
    const { findByText, getByRole } = render(<NotificationChannelSection />);
    const retry = await findByText('重新读取');
    expect(retry).toBeTruthy();
    mocks.rpc.mockImplementation(async (fn: string) => {
      if (fn === 'get_my_notification_preferences') return { data: defaultPayload, error: null };
      return { data: null, error: new Error('unknown rpc') };
    });
    fireEvent.click(getByRole('button', { name: '重新读取' }));
    await waitFor(() =>
      expect(mocks.rpc).toHaveBeenCalledWith('get_my_notification_preferences'),
    );
  });
});
