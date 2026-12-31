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
  checkRecruitVerifiedToken,
  clearVerifiedRecruitToken,
  describeApplicantAuthError,
  describeApplyResultError,
  describePositionRequestError,
  getApplicantProfile,
  loadVerifiedRecruitToken,
  loginApplicant,
  qqAvatarUrl,
  requestRecruitVerifyCode,
  saveVerifiedRecruitToken,
  setApplicantPin,
  submitApplicationChecked,
  submitPositionRequest,
  validateRecruitPin,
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
    await expect(submitPositionRequest(input)).resolves.toEqual({ id: 7 });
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

  it('免码 token 无效提示重新获取验证码', () => {
    expect(describeApplyResultError('verify_token_invalid')).toBe('验证已过期，请重新获取验证码。');
    expect(describePositionRequestError('verify_token_invalid')).toBe('验证已过期，请重新获取验证码。');
  });

  it('代填限制文案', () => {
    expect(describeApplyResultError('proxy limit')).toBe('24 小时内最多帮别人应聘 3 次，请明天再试。');
    expect(describeApplyResultError('proxy same email')).toBe('推荐人邮箱不能和候选人邮箱相同。');
    expect(describeApplyResultError('bad verify email')).toBe('验证邮箱不对，请重新验证。');
  });
});

describe('免码 token（功能 A）', () => {
  it('check 调 recruit-verify check 动作，服务端说有效才算有效', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, valid: true }, error: null });
    await expect(checkRecruitVerifiedToken('123456@qq.com', 'a'.repeat(64))).resolves.toBe(true);
    expect(invokeMock).toHaveBeenCalledWith('recruit-verify', {
      body: { action: 'check', qqEmail: '123456@qq.com', verify_token: 'a'.repeat(64) },
    });
  });

  it('服务端说无效返回 false，调用失败也返回 false', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, valid: false }, error: null });
    await expect(checkRecruitVerifiedToken('123456@qq.com', 'a'.repeat(64))).resolves.toBe(false);
    invokeMock.mockResolvedValue({ data: null, error: new Error('boom') });
    await expect(checkRecruitVerifiedToken('123456@qq.com', 'a'.repeat(64))).resolves.toBe(false);
  });

  it('localStorage 存取往返：同邮箱未过期能读到，过期或换邮箱读不到', () => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    const future = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    saveVerifiedRecruitToken({ qqEmail: '123456@qq.com', verifyToken: 'tok', expiresAt: future });
    expect(loadVerifiedRecruitToken('123456@qq.com')).toEqual({
      qqEmail: '123456@qq.com',
      verifyToken: 'tok',
      expiresAt: future,
    });
    expect(loadVerifiedRecruitToken('654321@qq.com')).toBeNull();
    const past = new Date(Date.now() - 1000).toISOString();
    saveVerifiedRecruitToken({ qqEmail: '123456@qq.com', verifyToken: 'tok', expiresAt: past });
    expect(loadVerifiedRecruitToken('123456@qq.com')).toBeNull();
    clearVerifiedRecruitToken('123456@qq.com');
    expect(store.get('qz_recruit_verified')).toBeUndefined();
  });
});

describe('submitApplicationChecked（免码 token + 代填）', () => {
  const base = {
    positionId: 1,
    name: '小明',
    qqEmail: '123456@qq.com',
    phone: '',
    intro: '',
    experience: '',
  };

  it('有 verifyToken 时不传 code，只传 verifyToken', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, id: 3 }, error: null });
    const result = await submitApplicationChecked({ ...base, verifyToken: 't'.repeat(64) });
    expect(result.ok).toBe(true);
    const body = invokeMock.mock.calls[0][1].body as Record<string, unknown>;
    expect(body.verifyToken).toBe('t'.repeat(64));
    expect(body.code).toBeUndefined();
  });

  it('代填时带上推荐人字段，不传 code、verifyToken 与 verifyEmail', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, id: 4 }, error: null });
    await submitApplicationChecked({
      ...base,
      isProxy: true,
      recommenderEmail: '777777@qq.com',
      recommenderName: '小红',
    });
    const body = invokeMock.mock.calls[0][1].body as Record<string, unknown>;
    expect(body).toMatchObject({
      isProxy: true,
      recommenderEmail: '777777@qq.com',
      recommenderName: '小红',
    });
    expect(body.code).toBeUndefined();
    expect(body.verifyToken).toBeUndefined();
    expect(body.verifyEmail).toBeUndefined();
  });

  it('代填且候选人没留邮箱时，qqEmail 为空也能提交', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true, id: 6 }, error: null });
    const result = await submitApplicationChecked({
      ...base,
      qqEmail: '',
      isProxy: true,
      recommenderEmail: '777777@qq.com',
      recommenderName: '小红',
    });
    expect(result.ok).toBe(true);
    const body = invokeMock.mock.calls[0][1].body as Record<string, unknown>;
    expect(body.qqEmail).toBe('');
    expect(body.code).toBeUndefined();
  });

  it('服务端回的 snake_case token 转成驼峰', async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, id: 5, verify_token: 'tok', verify_expires_at: '2030-01-01T00:00:00Z' },
      error: null,
    });
    const result = await submitApplicationChecked({ ...base, code: '123456' });
    expect(result.verifyToken).toBe('tok');
    expect(result.verifyExpiresAt).toBe('2030-01-01T00:00:00Z');
  });
});

describe('submitPositionRequest（免码 token）', () => {
  const input = {
    title: '摄影助理',
    department: '综合',
    salaryMin: 6000,
    salaryMax: 9000,
    description: '拍照片',
    qqEmail: '123456@qq.com',
    code: '123456',
  };

  it('有 verifyToken 时不传 code，返回 id 与签发的 token', async () => {
    invokeMock.mockResolvedValue({
      data: { ok: true, id: 9, verify_token: 'tok', verify_expires_at: '2030-01-01T00:00:00Z' },
      error: null,
    });
    await expect(
      submitPositionRequest({ ...input, code: undefined, verifyToken: 'tok' }),
    ).resolves.toEqual({ id: 9, verifyToken: 'tok', verifyExpiresAt: '2030-01-01T00:00:00Z' });
    const body = invokeMock.mock.calls[0][1].body as Record<string, unknown>;
    expect(body.verify_token).toBe('tok');
    expect(body.code).toBeUndefined();
  });
});

describe('validateRecruitPin（专属代码）', () => {
  it('6 到 12 位纯数字通过', () => {
    expect(validateRecruitPin('482916')).toBeNull();
    expect(validateRecruitPin('482916374829')).toBeNull();
  });

  it('非数字、太短、太长都拦', () => {
    expect(validateRecruitPin('12345')).toBe('代码只能是 6 到 12 位纯数字。');
    expect(validateRecruitPin('1234567890123')).toBe('代码只能是 6 到 12 位纯数字。');
    expect(validateRecruitPin('12345a')).toBe('代码只能是 6 到 12 位纯数字。');
  });

  it('全相同、连续递增递减、黑名单弱码都拦', () => {
    expect(validateRecruitPin('111111')).toBe('代码不能是全相同的数字，例如 111111。');
    expect(validateRecruitPin('123456')).toBe('这个代码太常见了，换一个不好猜的。');
    expect(validateRecruitPin('234567')).toBe('代码不能是连续的数字，例如 123456、654321。');
    expect(validateRecruitPin('654321')).toBe('代码不能是连续的数字，例如 123456、654321。');
    expect(validateRecruitPin('888888')).toBe('代码不能是全相同的数字，例如 111111。');
    expect(validateRecruitPin('123123')).toBe('这个代码太常见了，换一个不好猜的。');
  });
});

describe('应聘者账号（功能 C）', () => {
  it('qqAvatarUrl 用 QQ 号拼 qlogo 地址', () => {
    expect(qqAvatarUrl('123456@qq.com')).toBe('https://q1.qlogo.cn/g?b=qq&nk=123456&s=100');
  });

  it('设专属代码调 recruit-applicant-auth set_pin', async () => {
    invokeMock.mockResolvedValue({ data: { ok: true }, error: null });
    await setApplicantPin({ qqEmail: '123456@qq.com', pin: '482916', verifyToken: 'tok' });
    expect(invokeMock).toHaveBeenCalledWith('recruit-applicant-auth', {
      body: { action: 'set_pin', qq_email: '123456@qq.com', pin: '482916', verify_token: 'tok' },
    });
  });

  it('登录成功返回会话', async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        session_token: 's',
        expires_at: '2030-01-01T00:00:00Z',
        qq_email: '123456@qq.com',
      },
      error: null,
    });
    await expect(loginApplicant({ qqEmail: '123456@qq.com', pin: '482916' })).resolves.toEqual({
      qqEmail: '123456@qq.com',
      sessionToken: 's',
      expiresAt: '2030-01-01T00:00:00Z',
    });
  });

  it('登录失败把服务端原因原样抛出来', async () => {
    invokeMock.mockResolvedValue({ data: { ok: false, reason: '邮箱或代码不正确。' }, error: null });
    await expect(loginApplicant({ qqEmail: '123456@qq.com', pin: '000000' })).rejects.toThrow('邮箱或代码不正确。');
  });

  it('查档案映射字段', async () => {
    invokeMock.mockResolvedValue({
      data: {
        ok: true,
        qq_email: '123456@qq.com',
        name: '小明',
        avatar_path: null,
        avatar_url: null,
        applications: [],
        current_positions: [],
      },
      error: null,
    });
    await expect(getApplicantProfile('s')).resolves.toEqual({
      qqEmail: '123456@qq.com',
      name: '小明',
      avatarPath: null,
      avatarUrl: null,
      applications: [],
      currentPositions: [],
    });
  });

  it('报错文案映射', () => {
    expect(describeApplicantAuthError('bad pin: 代码只能是 6 到 12 位纯数字。')).toBe('代码只能是 6 到 12 位纯数字。');
    expect(describeApplicantAuthError('verify_token_invalid')).toBe('验证已过期，请重新获取验证码。');
    expect(describeApplicantAuthError('pin already set')).toBe('你已经设过专属代码了，可以直接用邮箱和代码登录，忘记代码可以重设。');
  });
});
