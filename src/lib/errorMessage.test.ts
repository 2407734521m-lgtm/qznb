import { describe, expect, it } from 'vitest';
import { PERMISSION_ERROR_MESSAGE, adminErrorMessage, errorMessage, isPermissionError, loginErrorMessage } from './errorMessage';

const rlsError = {
  code: '42501',
  message: 'new row violates row-level security policy for table "site_settings"',
  details: null,
  hint: null,
};

describe('adminErrorMessage', () => {
  it('translates RLS policy violations into the human prompt', () => {
    expect(adminErrorMessage(rlsError)).toBe(PERMISSION_ERROR_MESSAGE);
  });

  it('translates English 42501 permission errors', () => {
    expect(adminErrorMessage({ code: '42501', message: 'permission denied for table site_settings' }))
      .toBe(PERMISSION_ERROR_MESSAGE);
  });

  it('keeps custom Chinese permission messages from RPCs', () => {
    expect(adminErrorMessage({ code: '42501', message: '需要超级管理员权限' })).toBe('需要超级管理员权限');
  });

  it('passes through ordinary errors unchanged', () => {
    expect(adminErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint' }))
      .toBe('duplicate key value violates unique constraint');
    expect(adminErrorMessage(new Error('网络异常'))).toBe('网络异常');
  });

  it('falls back when there is no usable message', () => {
    expect(adminErrorMessage(null, '请稍后重试。')).toBe('请稍后重试。');
    expect(adminErrorMessage({}, '请稍后重试。')).toBe('请稍后重试。');
  });

  it('detects permission errors by message alone', () => {
    expect(isPermissionError(new Error('new row violates row-level security policy for table "x"'))).toBe(true);
    expect(isPermissionError(new Error('fetch failed'))).toBe(false);
  });
});

describe('errorMessage (main-site behavior unchanged)', () => {
  it('still returns the raw message', () => {
    expect(errorMessage(rlsError)).toBe(rlsError.message);
  });
});

describe('loginErrorMessage', () => {
  it('maps fetch/network failures to the Chinese network prompt', () => {
    for (const message of [
      'Failed to fetch',
      'NetworkError when attempting to fetch resource.',
      'Network request failed',
      'Load failed',
      'ERR_NETWORK_CHANGED',
      'ERR_INTERNET_DISCONNECTED',
      'ERR_CONNECTION_REFUSED',
      'ERR_CONNECTION_TIMED_OUT',
    ]) {
      expect(loginErrorMessage(new Error(message))).toBe('网络连接失败，请检查网络后重试');
    }
  });

  it('maps timeouts and aborts to the timeout prompt', () => {
    expect(loginErrorMessage(new Error('request timeout'))).toBe('请求超时，请稍后重试');
    expect(loginErrorMessage(new Error('Request timed out'))).toBe('请求超时，请稍后重试');
    expect(loginErrorMessage(new Error('The user aborted a request.'))).toBe('请求超时，请稍后重试');
  });

  it('passes non-network errors through errorMessage unchanged', () => {
    expect(loginErrorMessage(new Error('Invalid login credentials'))).toBe('Invalid login credentials');
    expect(loginErrorMessage(new Error('Email not confirmed'))).toBe('Email not confirmed');
  });

  it('falls back when there is no usable message', () => {
    expect(loginErrorMessage(null, '登录失败：网络错误')).toBe('登录失败：网络错误');
    expect(loginErrorMessage({}, '登录失败：网络错误')).toBe('登录失败：网络错误');
  });
});
