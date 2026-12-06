import { describe, expect, it } from 'vitest';
import {
  TEXT_EFFECT_DELAY_CAP_MS,
  gradualSpacingMotion,
  heroSubtitleBaseMs,
  pullupDelayMs,
  pullupMotion,
  pullupRotationDeg,
  pullupStaggerMs,
  pullupTotalMs,
  splitGraphemes,
  textEffectDelayMs,
  textEffectMotion,
  textEffectStepMs,
} from './fx4TextHelpers';

describe('splitGraphemes（326 拆字）', () => {
  it('中文逐字拆分', () => {
    expect(splitGraphemes('班级相册')).toEqual(['班', '级', '相', '册']);
    expect(splitGraphemes('')).toEqual([]);
  });

  it('emoji 与组合字不拆散', () => {
    expect(splitGraphemes('a😀b')).toEqual(['a', '😀', 'b']);
    expect(splitGraphemes('é')).toEqual(['é']);
    const family = splitGraphemes('👨‍👩‍👧');
    expect(family).toHaveLength(1);
  });
});

describe('LetterPullup 时序（326）', () => {
  it('逐字延迟递增，基础延迟叠加，非法下标夹紧', () => {
    expect(pullupDelayMs(0, false)).toBe(0);
    expect(pullupDelayMs(2, false)).toBe(110);
    expect(pullupDelayMs(1, false, 200)).toBe(255);
    expect(pullupDelayMs(-3, false)).toBe(0);
    expect(pullupDelayMs(Number.NaN, false)).toBe(0);
  });

  it('减动效步进压短但不为零', () => {
    expect(pullupStaggerMs(false)).toBe(55);
    expect(pullupStaggerMs(true)).toBe(22);
    expect(pullupStaggerMs(true)).toBeGreaterThan(0);
    expect(pullupDelayMs(3, true)).toBeLessThan(pullupDelayMs(3, false));
  });

  it('起始旋转确定性生成且落在范围内', () => {
    for (let i = 0; i < 40; i += 1) {
      const deg = pullupRotationDeg(i, false);
      expect(deg).toBeGreaterThanOrEqual(-4);
      expect(deg).toBeLessThanOrEqual(4);
      expect(pullupRotationDeg(i, false)).toBe(deg);
      const reducedDeg = pullupRotationDeg(i, true);
      expect(Math.abs(reducedDeg)).toBeLessThanOrEqual(1.5);
    }
    expect(pullupRotationDeg(-5, false)).toBe(pullupRotationDeg(0, false));
  });

  it('减动效只收小升起距离与时长，动画不停', () => {
    const normal = pullupMotion(false);
    const reduced = pullupMotion(true);
    expect(reduced.fromYPercent).toBeLessThan(normal.fromYPercent);
    expect(reduced.fromYPercent).toBeGreaterThan(0);
    expect(reduced.durationMs).toBeLessThan(normal.durationMs);
    expect(reduced.durationMs).toBeGreaterThan(0);
  });

  it('整行总时长 = 最后一字延迟 + 单字时长', () => {
    expect(pullupTotalMs(4, false)).toBe(3 * 55 + 520);
    expect(pullupTotalMs(1, false)).toBe(520);
    expect(pullupTotalMs(0, false)).toBe(520);
    expect(pullupTotalMs(4, true)).toBe(3 * 22 + 260);
  });

  it('hero 编排：副文案在标题落定前接棒且不为负', () => {
    expect(heroSubtitleBaseMs(4, false)).toBe(pullupTotalMs(4, false) - 140);
    expect(heroSubtitleBaseMs(4, true)).toBe(pullupTotalMs(4, true) - 60);
    expect(heroSubtitleBaseMs(4, false)).toBeGreaterThan(0);
    expect(heroSubtitleBaseMs(4, false)).toBeLessThan(pullupTotalMs(4, false));
  });
});

describe('TextEffect 时序（370）', () => {
  it('逐词延迟递增并叠加基础延迟', () => {
    expect(textEffectDelayMs(0, false)).toBe(0);
    expect(textEffectDelayMs(2, false)).toBe(136);
    expect(textEffectDelayMs(1, false, 545)).toBe(613);
    expect(textEffectDelayMs(-1, false)).toBe(0);
  });

  it('步进部分封顶，长句不拖尾', () => {
    expect(textEffectDelayMs(100, false)).toBe(TEXT_EFFECT_DELAY_CAP_MS);
    expect(textEffectDelayMs(100, false, 500)).toBe(500 + TEXT_EFFECT_DELAY_CAP_MS);
  });

  it('减动效步进与模糊/位移/时长收小但不为零', () => {
    expect(textEffectStepMs(true)).toBeLessThan(textEffectStepMs(false));
    expect(textEffectStepMs(true)).toBeGreaterThan(0);
    const normal = textEffectMotion(false);
    const reduced = textEffectMotion(true);
    expect(reduced.blurPx).toBeLessThan(normal.blurPx);
    expect(reduced.blurPx).toBeGreaterThan(0);
    expect(reduced.risePx).toBeLessThan(normal.risePx);
    expect(reduced.risePx).toBeGreaterThan(0);
    expect(reduced.durationMs).toBeLessThan(normal.durationMs);
    expect(reduced.durationMs).toBeGreaterThan(0);
  });

  it('相册编排：副文案首词晚于标题首字、早于标题完全落定后太久', () => {
    const base = heroSubtitleBaseMs(4, false);
    expect(textEffectDelayMs(0, false, base)).toBeGreaterThan(pullupDelayMs(0, false));
    expect(textEffectDelayMs(0, false, base)).toBeLessThan(pullupTotalMs(4, false));
  });
});

describe('GradualSpacing 参数（328）', () => {
  it('字距从宽收拢到正常', () => {
    const normal = gradualSpacingMotion(false);
    expect(normal.fromEm).toBeGreaterThan(normal.toEm);
    expect(normal.toEm).toBe(0.035);
  });

  it('减动效只收小字距差与时长，收拢照常', () => {
    const normal = gradualSpacingMotion(false);
    const reduced = gradualSpacingMotion(true);
    expect(reduced.fromEm - reduced.toEm).toBeLessThan(normal.fromEm - normal.toEm);
    expect(reduced.fromEm).toBeGreaterThan(reduced.toEm);
    expect(reduced.durationMs).toBeLessThan(normal.durationMs);
    expect(reduced.durationMs).toBeGreaterThan(0);
    expect(reduced.toEm).toBe(normal.toEm);
  });
});
