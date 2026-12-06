import { describe, expect, it } from 'vitest';
import {
  blurFadeDelay,
  buttonStateIsBusy,
  buttonStateResetDelay,
  capsuleCreateStep,
  forgotStep,
  loaderSizePx,
  nextButtonState,
  registrationStep,
  stepperState,
} from './fx3Helpers';

describe('blurFadeDelay（首屏批次 stagger）', () => {
  it('首条无延迟，首屏内依次递增', () => {
    expect(blurFadeDelay(0)).toBe(0);
    expect(blurFadeDelay(1)).toBeCloseTo(0.05);
    expect(blurFadeDelay(3)).toBeCloseTo(0.15);
  });

  it('首屏内封顶 0.35s', () => {
    expect(blurFadeDelay(7)).toBeCloseTo(0.35);
  });

  it('超出首屏批次不再排队，延迟为 0', () => {
    expect(blurFadeDelay(8)).toBe(0);
    expect(blurFadeDelay(60)).toBe(0);
  });

  it('负序号与非法值按 0 处理', () => {
    expect(blurFadeDelay(-2)).toBe(0);
    expect(blurFadeDelay(Number.NaN)).toBe(0);
  });

  it('自定义步长与批次生效', () => {
    expect(blurFadeDelay(2, { step: 0.1, firstScreenCount: 4, maxDelay: 0.5 })).toBeCloseTo(0.2);
    expect(blurFadeDelay(4, { step: 0.1, firstScreenCount: 4, maxDelay: 0.5 })).toBe(0);
    expect(blurFadeDelay(3, { step: 0.2, firstScreenCount: 9, maxDelay: 0.4 })).toBeCloseTo(0.4);
  });
});

describe('loaderSizePx（FxLoader 尺寸档位）', () => {
  it('三档固定像素', () => {
    expect(loaderSizePx('sm')).toBe(14);
    expect(loaderSizePx('md')).toBe(22);
    expect(loaderSizePx('lg')).toBe(34);
    expect(loaderSizePx()).toBe(22);
  });

  it('数字入参夹在 8–64 并取整', () => {
    expect(loaderSizePx(20)).toBe(20);
    expect(loaderSizePx(3)).toBe(8);
    expect(loaderSizePx(200)).toBe(64);
    expect(loaderSizePx(18.6)).toBe(19);
    expect(loaderSizePx(Number.NaN)).toBe(22);
  });
});

describe('stepperState（步骤状态与连接线）', () => {
  it('第一步当前、其余待走，进度 0', () => {
    const s = stepperState(4, 0);
    expect(s.states).toEqual(['current', 'upcoming', 'upcoming', 'upcoming']);
    expect(s.segments).toEqual([false, false, false]);
    expect(s.progress).toBe(0);
    expect(s.current).toBe(0);
  });

  it('中间步：前面完成勾选、连接线填满到当前步', () => {
    const s = stepperState(4, 2);
    expect(s.states).toEqual(['done', 'done', 'current', 'upcoming']);
    expect(s.segments).toEqual([true, true, false]);
    expect(s.progress).toBeCloseTo(2 / 3);
  });

  it('当前步越界自动夹紧', () => {
    expect(stepperState(3, 99).current).toBe(2);
    expect(stepperState(3, 99).progress).toBe(1);
    expect(stepperState(3, -5).current).toBe(0);
  });

  it('单步进度为 1、零步为空', () => {
    expect(stepperState(1, 0)).toEqual({ current: 0, states: ['current'], segments: [], progress: 1 });
    expect(stepperState(0, 0)).toEqual({ current: 0, states: [], segments: [], progress: 0 });
  });
});

describe('流程当前步推导', () => {
  it('胶囊创建按已填字段推进', () => {
    expect(capsuleCreateStep({ title: '', content: '', openAt: '' })).toBe(0);
    expect(capsuleCreateStep({ title: '  ', content: 'x', openAt: '2027-01-01' })).toBe(0);
    expect(capsuleCreateStep({ title: '给未来', content: '', openAt: '' })).toBe(1);
    expect(capsuleCreateStep({ title: '给未来', content: '信', openAt: '' })).toBe(2);
    expect(capsuleCreateStep({ title: '给未来', content: '信', openAt: '2027-01-01' })).toBe(3);
  });

  it('注册与找回按验证码是否已发推进', () => {
    expect(registrationStep(false)).toBe(0);
    expect(registrationStep(true)).toBe(1);
    expect(forgotStep(false)).toBe(0);
    expect(forgotStep(true)).toBe(1);
  });
});

describe('nextButtonState（状态按钮状态机）', () => {
  it('idle 提交进 loading，loading 重复提交保持 loading', () => {
    expect(nextButtonState('idle', 'submit')).toBe('loading');
    expect(nextButtonState('loading', 'submit')).toBe('loading');
    expect(nextButtonState('success', 'submit')).toBe('loading');
    expect(nextButtonState('error', 'submit')).toBe('loading');
  });

  it('loading 成功进 success、失败进 error', () => {
    expect(nextButtonState('loading', 'resolve')).toBe('success');
    expect(nextButtonState('loading', 'reject')).toBe('error');
  });

  it('校验失败可从 idle 直接进 error；没提交却 resolve 无效', () => {
    expect(nextButtonState('idle', 'reject')).toBe('error');
    expect(nextButtonState('idle', 'resolve')).toBe('idle');
    expect(nextButtonState('success', 'resolve')).toBe('success');
  });

  it('success/error 经 timeout/reset 回 idle，loading 不被打断', () => {
    expect(nextButtonState('success', 'timeout')).toBe('idle');
    expect(nextButtonState('error', 'reset')).toBe('idle');
    expect(nextButtonState('loading', 'timeout')).toBe('loading');
    expect(nextButtonState('idle', 'reset')).toBe('idle');
  });
});

describe('buttonStateResetDelay / buttonStateIsBusy', () => {
  it('成功停留 1600ms、失败停留 2400ms 后复位', () => {
    expect(buttonStateResetDelay('success')).toBe(1600);
    expect(buttonStateResetDelay('error')).toBe(2400);
    expect(buttonStateResetDelay('idle')).toBeNull();
    expect(buttonStateResetDelay('loading')).toBeNull();
  });

  it('只有 loading 算忙碌', () => {
    expect(buttonStateIsBusy('loading')).toBe(true);
    expect(buttonStateIsBusy('idle')).toBe(false);
    expect(buttonStateIsBusy('success')).toBe(false);
    expect(buttonStateIsBusy('error')).toBe(false);
  });
});
