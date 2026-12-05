/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import AppUpdateDialog, { type AppUpdateInfo } from './AppUpdateDialog';

vi.mock('../lib/appClicks', () => ({ logAppClick: vi.fn() }));

const baseInfo: AppUpdateInfo = {
  app_version_name: '1.7',
  app_version_code: '8',
  app_update_notes: '新版本 1.7：\n· 更新下载改成全屏进度页',
  app_apk_url: 'https://qianzhi.pw/app/qingchun-dangan.apk',
  app_force_update: 'false',
};

afterEach(() => {
  cleanup();
  delete (window as unknown as { QianzhiUpdate?: unknown }).QianzhiUpdate;
  delete (window as unknown as { __qzUpdateEvent?: unknown }).__qzUpdateEvent;
  vi.useRealTimers();
});

describe('AppUpdateDialog 更新下载页', () => {
  it('普通更新：点更新后进全屏下载页，可先返回', () => {
    const { container, getByText } = render(
      <AppUpdateDialog currentName="1.6" info={baseInfo} onIgnore={() => {}} app="main" />,
    );
    expect(container.querySelector('.qz-update-card')).not.toBeNull();
    fireEvent.click(getByText('下载并更新'));
    const page = container.querySelector('.qz-update-download');
    expect(page).not.toBeNull();
    expect(page?.textContent).toContain('正在更新');
    expect(page?.textContent).toContain('1.6 → 1.7');
    expect(page?.textContent).toContain('下载完成后会自动打开安装');
    fireEvent.click(getByText('先返回'));
    expect(container.querySelector('.qz-update-card')).not.toBeNull();
  });

  it('强制更新：无忽略与返回，底部是强制更新红字文案', () => {
    const { container, getByText, queryByText } = render(
      <AppUpdateDialog
        currentName="1.6"
        info={{ ...baseInfo, app_force_update: 'true' }}
        onIgnore={() => {}}
        app="main"
      />,
    );
    expect(queryByText('忽略')).toBeNull();
    fireEvent.click(getByText('下载并更新'));
    const page = container.querySelector('.qz-update-download');
    expect(page?.textContent).toContain('检测到强制更新，请先完成更新');
    expect(queryByText('先返回')).toBeNull();
    expect(container.querySelector('.qz-update-download-bottom.is-force')).not.toBeNull();
  });

  it('有原生桥时把地址、强制标志和目标版本交给壳，取消事件回到版本卡', () => {
    const startUpdate = vi.fn();
    (window as unknown as { QianzhiUpdate: { startUpdate: typeof startUpdate } }).QianzhiUpdate = { startUpdate };
    const { container, getByText } = render(
      <AppUpdateDialog
        currentName="1.6"
        info={{ ...baseInfo, app_force_update: 'true' }}
        onIgnore={() => {}}
        app="main"
      />,
    );
    fireEvent.click(getByText('下载并更新'));
    expect(startUpdate).toHaveBeenCalledWith(
      'https://qianzhi.pw/app/qingchun-dangan.apk', '1', '1.7',
    );
    expect(container.querySelector('.qz-update-download')).not.toBeNull();
    act(() => {
      (window as unknown as { __qzUpdateEvent?: (t: string) => void }).__qzUpdateEvent?.('cancelled');
    });
    expect(container.querySelector('.qz-update-card')).not.toBeNull();
  });

  it('下载页停留过久后出现重新下载入口', () => {
    vi.useFakeTimers();
    const { getByText, queryByText } = render(
      <AppUpdateDialog
        currentName="1.6"
        info={{ ...baseInfo, app_force_update: 'true' }}
        onIgnore={() => {}}
        app="main"
      />,
    );
    fireEvent.click(getByText('下载并更新'));
    expect(queryByText('重新下载')).toBeNull();
    act(() => { vi.advanceTimersByTime(20000); });
    expect(queryByText('重新下载')).not.toBeNull();
  });
});
