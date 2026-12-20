/**
 * @vitest-environment jsdom
 * lib 本身是纯函数，但它 import 的 supabase 客户端在模块顶层读 window，
 * node 环境下 import 即抛 window is not defined，沿用组件测试的 jsdom 写法。
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_CHANNELS,
  normalizeNotificationChannels,
  toChannelUpdate,
} from './notificationChannels';

describe('normalizeNotificationChannels', () => {
  it('缺行 / 空值时返回默认偏好：外部渠道全关，in_app 恒开', () => {
    expect(normalizeNotificationChannels(null)).toEqual(DEFAULT_NOTIFICATION_CHANNELS);
    expect(normalizeNotificationChannels(undefined)).toEqual(DEFAULT_NOTIFICATION_CHANNELS);
    expect(normalizeNotificationChannels({})).toEqual({
      email: false,
      wechat: false,
      qq: false,
      in_app: true,
    });
  });

  it('只认布尔 true，非布尔值按关处理', () => {
    expect(normalizeNotificationChannels({ email: 'yes', wechat: 1, qq: true })).toEqual({
      email: false,
      wechat: false,
      qq: true,
      in_app: true,
    });
  });

  it('in_app 即便返回 false 也强制为 true（保底渠道不可关）', () => {
    expect(normalizeNotificationChannels({ email: true, in_app: false })).toEqual({
      email: true,
      wechat: false,
      qq: false,
      in_app: true,
    });
  });

  it('多余的键不带进前端形状', () => {
    expect(normalizeNotificationChannels({ email: true, sms: true })).toEqual({
      email: true,
      wechat: false,
      qq: false,
      in_app: true,
    });
  });
});

describe('toChannelUpdate', () => {
  it('写请求只含三个外部渠道键，不含 in_app', () => {
    expect(
      toChannelUpdate({ email: true, wechat: false, qq: true, in_app: true }),
    ).toEqual({ email: true, wechat: false, qq: true });
  });
});
