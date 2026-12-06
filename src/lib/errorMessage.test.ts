import { describe, expect, it } from 'vitest';
import { PERMISSION_ERROR_MESSAGE, adminErrorMessage, errorMessage, isPermissionError } from './errorMessage';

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
