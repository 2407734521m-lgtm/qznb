import { beforeEach, describe, expect, it, vi } from 'vitest';

// recruit.ts 在 node 单测里不能走真的 supabase 客户端（supabase.ts 顶层读 window），
// 这里只 mock 客户端的 functions.invoke，覆盖新验证码接线与报错文案。
const invokeMock = vi.fn();
vi.mock('../supabase', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invokeMock(...args) },
    from: () => { throw new Error('not mocked'); },
    rpc: () => { throw new Error('not mocked'); },
  },
}));

import {
  describeApplyResultError,
  describePositionRequestError,
  requestRecruitVerifyCode,
  submitPositionRequest,
} from '../recruit';

beforeEach(() => {
  invokeMock.mockReset();
});

describe('requestRecruitVerifyCode', () => {
  it('发码调 recruit-verify，带上用途 purpose', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await requestRecruitVerifyCode('123456@qq.com', 'apply');
    expect(invokeMock).toHaveBeenCalledWith('recruit-verify', {
      body: { action: 'request_code', qqEmail: '123456@qq.com', purpose: 'apply' },
    });
  });

  it('新增岗位申请用 position_request 用途', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await requestRecruitVerifyCode('123456@qq.com', 'position_request');
    expect(invokeMock).toHaveBeenCalledWith('recruit-verify', {
      body: { action: 'request_code', qqEmail: '123456@qq.com', purpose: 'position_request' },
    });
  });

  it('服务端没回 ok 就抛错', async () => {
    invokeMock.mockResolvedValue({ data: { ok: false }, error: null });
    await expect(requestRecruitVerifyCode('123456@qq.com', 'apply')).rejects.toThrow('验证码暂时无法发送');
  });
});

describe('submitPositionRequest', () => {
  const input = {
    title: '摄影助理',
    department: '综合',
    salaryMin: 6000,
    salaryMax: 9000,
    description: '拍照片',
    qqEmail: '123456@qq.com',
    code: '123456',
  };

  it('走 recruit-position-request 薄函数，带上 6 位验证码，不再直调 RPC', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, id: 7 }, error: null });
    await expect(submitPositionRequest(input)).resolves.toBe(7);
    expect(invokeMock).toHaveBeenCalledWith('recruit-position-request', {
      body: {
        title: '摄影助理',
        department: '综合',
        salaryMin: 6000,
        salaryMax: 9000,
        description: '拍照片',
        qqEmail: '123456@qq.com',
        code: '123456',
      },
    });
  });

  it('服务端验码失败时把原因原样抛出来', async () => {
    invokeMock.mockResolvedValue({ data: { ok: false, reason: '验证码错误或已过期。' }, error: null });
    await expect(submitPositionRequest(input)).rejects.toThrow('验证码错误或已过期。');
  });
});

describe('验证码报错文案', () => {
  it('应聘提交：验证码错了提示重获验证码', () => {
    expect(describeApplyResultError('验证码错误或已过期。')).toBe('验证码错误或已过期，请重新获取验证码。');
  });

  it('新增岗位：验证码错了提示重获验证码', () => {
    expect(describePositionRequestError('验证码错误或已过期。')).toBe('验证码错误或已过期，请重新获取验证码。');
  });

  it('其他原因不受影响', () => {
    expect(describeApplyResultError('position full')).toBe('这个职位已经招满了，暂时不能再报名。');
    expect(describePositionRequestError('position exists')).toBe('这个岗位已经在招聘了，不用再申请。');
  });
});
