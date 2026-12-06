import { describe, expect, it } from 'vitest';
import { decryptFrame } from './DecryptedText';
import { hyperFrame } from './HyperText';
import { focusIsPaused, nextFocusIndex } from './TrueFocus';
import { clampVelocity } from './ScrollVelocity';
import { avatarOverflow, fallbackColorFor, initialOf } from './AvatarCircles';
import { dashOffsetFor, progressFraction } from './AnimatedCircularProgress';

// 确定性 rand：永远取池中第 0 个字符
const randZero = () => 0;

describe('decryptFrame（解密显字）', () => {
  it('progress=1 时是最终文本（reduced-motion 终态同此）', () => {
    expect(decryptFrame('班级活动', 1)).toBe('班级活动');
    expect(decryptFrame('Class Memory', 2)).toBe('Class Memory');
  });
  it('progress=0 时全部扰动且长度不变', () => {
    const out = decryptFrame('班级', 0, randZero);
    expect(Array.from(out)).toHaveLength(2);
    expect(out).not.toBe('班级');
  });
  it('中途自左向右定格', () => {
    const out = decryptFrame('ABCD', 0.5, randZero);
    expect(out.slice(0, 2)).toBe('AB');
    expect(out.slice(2)).not.toBe('CD');
  });
  it('空格不被扰动', () => {
    expect(decryptFrame('A B', 0, randZero)[1]).toBe(' ');
  });
});

describe('hyperFrame（乱码定格字）', () => {
  it('progress=1 时是最终文本', () => {
    expect(hyperFrame('话题广场', 1)).toBe('话题广场');
  });
  it('先定格的字符先稳定', () => {
    const out = hyperFrame('ABCD', 0.5, randZero);
    expect(out[0]).toBe('A');
    expect(out[3]).not.toBe('D');
  });
});

describe('TrueFocus 轮换与暂停', () => {
  it('nextFocusIndex 循环', () => {
    expect(nextFocusIndex(0, 4)).toBe(1);
    expect(nextFocusIndex(3, 4)).toBe(0);
    expect(nextFocusIndex(0, 0)).toBe(0);
  });
  it('任一暂停条件成立即暂停轮换', () => {
    const base = { reducedMotion: false, inViewport: true, documentHidden: false, scrolling: false };
    expect(focusIsPaused(base)).toBe(false);
    expect(focusIsPaused({ ...base, reducedMotion: true })).toBe(true);
    expect(focusIsPaused({ ...base, inViewport: false })).toBe(true);
    expect(focusIsPaused({ ...base, documentHidden: true })).toBe(true);
    expect(focusIsPaused({ ...base, scrolling: true })).toBe(true);
  });
});

describe('clampVelocity（滚动速度增益钳制）', () => {
  it('区间内原样、超界钳制、非法回 0', () => {
    expect(clampVelocity(120)).toBe(120);
    expect(clampVelocity(5000)).toBe(900);
    expect(clampVelocity(-5000)).toBe(-900);
    expect(clampVelocity(Number.NaN)).toBe(0);
  });
});

describe('AvatarCircles 叠圈上限与兜底', () => {
  it('avatarOverflow 只算超出上限的人数', () => {
    expect(avatarOverflow(128, 5)).toBe(123);
    expect(avatarOverflow(5, 5)).toBe(0);
    expect(avatarOverflow(3, 5)).toBe(0);
    expect(avatarOverflow(Number.NaN, 5)).toBe(0);
  });
  it('initialOf 取首字、空名兜底', () => {
    expect(initialOf('王小明')).toBe('王');
    expect(initialOf('  ')).toBe('成');
    expect(initialOf('')).toBe('成');
  });
  it('fallbackColorFor 同 id 同色且在色板内', () => {
    expect(fallbackColorFor('member-1')).toBe(fallbackColorFor('member-1'));
    expect(['#B44355', '#59748D', '#DE8F3E', '#47845A', '#7A6AA5', '#2F8C8C']).toContain(fallbackColorFor('member-1'));
  });
});

describe('环形进度分数与偏移', () => {
  it('progressFraction 钳制在 0–1', () => {
    expect(progressFraction(3, 7)).toBeCloseTo(3 / 7);
    expect(progressFraction(9, 7)).toBe(1);
    expect(progressFraction(-1, 7)).toBe(0);
    expect(progressFraction(1, 0)).toBe(0);
    expect(progressFraction(Number.NaN, 7)).toBe(0);
  });
  it('dashOffsetFor：0% 全偏移、100% 零偏移', () => {
    expect(dashOffsetFor(0, 100)).toBe(100);
    expect(dashOffsetFor(1, 100)).toBe(0);
    expect(dashOffsetFor(0.25, 100)).toBe(75);
    expect(dashOffsetFor(Number.NaN, 100)).toBe(100);
  });
});
