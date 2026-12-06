import { describe, expect, it } from 'vitest';
import {
  KINETIC_MAX_CHARS,
  KINETIC_SCALEX_MAX,
  KINETIC_SCALEX_MIN,
  KINETIC_SKEW_MAX_DEG,
  MORPH_DELAY_CAP_MS,
  MORPH_HOLD_MS,
  MORPH_REST_STATE,
  capGraphemes,
  kineticAmplitude,
  kineticCharWave,
  kineticScrollProgress,
  kineticTransformString,
  morphCharDelayMs,
  morphCharState,
  morphPhaseDurationMs,
  morphTotalMs,
  morphTransformString,
  nextMorphIndex,
} from './fx5TextHelpers';

describe('capGraphemes 拆字封顶', () => {
  it('中文逐字拆分并封顶 24 字', () => {
    const chars = capGraphemes('记录日常·写下心意·听见歌声·留住青春', KINETIC_MAX_CHARS);
    expect(chars).toHaveLength(19);
    expect(capGraphemes('字'.repeat(40), KINETIC_MAX_CHARS)).toHaveLength(24);
  });

  it('emoji 字素簇不拆散', () => {
    const chars = capGraphemes('a👨‍👩‍👧b', 24);
    expect(chars).toEqual(['a', '👨‍👩‍👧', 'b']);
  });

  it('空文本与非法封顶回落为空数组', () => {
    expect(capGraphemes('', 24)).toEqual([]);
    expect(capGraphemes('abc', 0)).toEqual([]);
  });
});

describe('455 KineticTypography 幅度与封顶', () => {
  it('滚动进度归一化并夹紧 0..1', () => {
    expect(kineticScrollProgress(0, 800)).toBe(0);
    expect(kineticScrollProgress(400, 800)).toBe(0.5);
    expect(kineticScrollProgress(5000, 800)).toBe(1);
    expect(kineticScrollProgress(-10, 800)).toBe(0);
    expect(kineticScrollProgress(100, 0)).toBe(1);
  });

  it('静止有呼吸波基础幅度，滚动时波幅加大', () => {
    expect(kineticAmplitude(0, false)).toBeGreaterThan(0);
    expect(kineticAmplitude(1, false)).toBeGreaterThan(kineticAmplitude(0, false));
    expect(kineticAmplitude(1, false)).toBeLessThanOrEqual(1);
  });

  it('减动效只收小幅度，不停波浪', () => {
    expect(kineticAmplitude(0, true)).toBeGreaterThan(0);
    expect(kineticAmplitude(0, true)).toBeLessThan(kineticAmplitude(0, false));
    expect(kineticAmplitude(1, true)).toBeLessThan(kineticAmplitude(1, false));
  });

  it('任意时刻 scaleX/skew 封顶内（全采样扫描）', () => {
    for (let t = 0; t <= 20000; t += 137) {
      for (let i = 0; i < 24; i += 1) {
        const s = kineticCharWave({
          index: i, count: 24, timeMs: t, amplitude: 1,
          pointer01: 0.5, pointerActive: true, reduceMotion: false,
        });
        expect(s.scaleX).toBeGreaterThanOrEqual(KINETIC_SCALEX_MIN);
        expect(s.scaleX).toBeLessThanOrEqual(KINETIC_SCALEX_MAX);
        expect(Math.abs(s.skewDeg)).toBeLessThanOrEqual(KINETIC_SKEW_MAX_DEG);
        expect(s.opacity).toBeGreaterThanOrEqual(0.9);
        expect(s.opacity).toBeLessThanOrEqual(1);
      }
    }
  });

  it('波浪随时间传播：同字不同时刻状态不同、相邻字错相', () => {
    const base = { index: 3, count: 19, amplitude: 0.8, pointer01: 0.5, pointerActive: false, reduceMotion: false };
    const a = kineticCharWave({ ...base, timeMs: 0 });
    const b = kineticCharWave({ ...base, timeMs: 900 });
    expect(b.scaleX).not.toBe(a.scaleX);
    const neighbor = kineticCharWave({ ...base, index: 4, timeMs: 0 });
    expect(neighbor.skewDeg).not.toBe(a.skewDeg);
  });

  it('指针附近的字幅度局部增强（拉伸更明显）', () => {
    const base = { count: 19, timeMs: 0, amplitude: 0.55, pointer01: 0, pointerActive: true, reduceMotion: false };
    // index 0 处 phase=0 时 wave=0，改用能显出差异的时刻：扫一遍取最大 |scaleX-1|
    const maxDev = (index: number, pointer01: number, active: boolean) => {
      let m = 0;
      for (let t = 0; t <= 6000; t += 50) {
        const s = kineticCharWave({ ...base, index, timeMs: t, pointer01, pointerActive: active });
        m = Math.max(m, Math.abs(s.scaleX - 1));
      }
      return m;
    };
    expect(maxDev(0, 0, true)).toBeGreaterThan(maxDev(0, 0, false));
    expect(maxDev(0, 0, true)).toBeGreaterThan(maxDev(18, 0, true));
  });

  it('非法输入回落安全值且 transform 字符串格式正确', () => {
    const s = kineticCharWave({
      index: Number.NaN, count: 0, timeMs: Number.NaN, amplitude: Number.NaN,
      pointer01: 2, pointerActive: true, reduceMotion: false,
    });
    expect(Number.isFinite(s.scaleX)).toBe(true);
    expect(kineticTransformString(s)).toMatch(/^translateY\(-?[\d.]+px\) skewX\(-?[\d.]+deg\) scale\([\d.]+, [\d.]+\)$/);
  });
});

describe('465 TextMorphPro 时序与变形插值', () => {
  it('每句停留约 4s，入场总时长长于退场', () => {
    expect(MORPH_HOLD_MS).toBe(4000);
    expect(morphPhaseDurationMs('hold', 10, false)).toBe(4000);
    expect(morphTotalMs(10, 'enter', false)).toBeGreaterThan(morphTotalMs(10, 'exit', false));
  });

  it('逐字错峰递增且封顶', () => {
    expect(morphCharDelayMs(0, false)).toBe(0);
    expect(morphCharDelayMs(3, false)).toBeGreaterThan(morphCharDelayMs(2, false));
    expect(morphCharDelayMs(500, false)).toBe(MORPH_DELAY_CAP_MS);
    expect(morphCharDelayMs(3, true)).toBeLessThan(morphCharDelayMs(3, false));
  });

  it('入场端点：进度 0 全隐模糊、进度 1 完全显形', () => {
    const start = morphCharState(0, 0, 10, 'enter', false);
    expect(start.opacity).toBe(0);
    expect(start.blurPx).toBeGreaterThan(0);
    expect(start.scaleX).toBeLessThan(1);
    const end = morphCharState(1, 9, 10, 'enter', false);
    expect(end.opacity).toBe(1);
    expect(end.blurPx).toBe(0);
    expect(end.scaleX).toBe(1);
    expect(end.translateYPx).toBe(0);
  });

  it('退场端点：进度 0 完全显形、进度 1 消散', () => {
    const start = morphCharState(0, 0, 10, 'exit', false);
    expect(start.opacity).toBe(1);
    expect(start.blurPx).toBe(0);
    const end = morphCharState(1, 9, 10, 'exit', false);
    expect(end.opacity).toBe(0);
    expect(end.blurPx).toBeGreaterThan(0);
    expect(end.scaleX).toBeLessThan(1);
  });

  it('中间态有字形拉伸 morph 感：scaleX 冲过线性插值', () => {
    // 入场中段 scaleX 应超过两端线性插值（0.55→1 的中点约 0.78）
    const total = morphTotalMs(1, 'enter', false);
    const midProgress = (morphCharDelayMs(0, false) + total * 0.5) / total;
    const mid = morphCharState(Math.min(1, midProgress), 0, 1, 'enter', false);
    expect(mid.scaleX).toBeGreaterThan(0.9);
    // 退场中段同样有拉伸峰
    const exitTotal = morphTotalMs(1, 'exit', false);
    const exitMid = morphCharState(Math.min(1, (exitTotal * 0.5) / exitTotal), 0, 1, 'exit', false);
    expect(exitMid.scaleX).toBeGreaterThan(0.75);
  });

  it('逐字错峰：同一进度下靠前的字先完成变形', () => {
    const p = 0.45;
    const first = morphCharState(p, 0, 12, 'enter', false);
    const last = morphCharState(p, 11, 12, 'enter', false);
    expect(first.opacity).toBeGreaterThan(last.opacity);
  });

  it('减动效收小模糊与拉伸但变形照常', () => {
    const normal = morphCharState(0, 0, 8, 'enter', false);
    const reduced = morphCharState(0, 0, 8, 'enter', true);
    expect(reduced.blurPx).toBeLessThan(normal.blurPx);
    expect(reduced.blurPx).toBeGreaterThan(0);
    expect(morphTotalMs(8, 'enter', true)).toBeLessThan(morphTotalMs(8, 'enter', false));
  });

  it('轮换下标环绕、空列表回 0', () => {
    expect(nextMorphIndex(0, 4)).toBe(1);
    expect(nextMorphIndex(3, 4)).toBe(0);
    expect(nextMorphIndex(0, 0)).toBe(0);
  });

  it('静止状态为恒等变换，transform 字符串格式正确', () => {
    expect(morphTransformString(MORPH_REST_STATE)).toBe('translateY(0px) scale(1, 1)');
    expect(MORPH_REST_STATE.opacity).toBe(1);
    expect(MORPH_REST_STATE.blurPx).toBe(0);
  });

  it('全采样状态都在安全区间内', () => {
    for (const phase of ['enter', 'exit'] as const) {
      for (let p = 0; p <= 1.001; p += 0.07) {
        for (let i = 0; i < 17; i += 3) {
          const s = morphCharState(p, i, 17, phase, false);
          expect(s.opacity).toBeGreaterThanOrEqual(0);
          expect(s.opacity).toBeLessThanOrEqual(1);
          expect(s.scaleX).toBeGreaterThanOrEqual(0.4);
          expect(s.scaleX).toBeLessThanOrEqual(1.3);
          expect(s.blurPx).toBeGreaterThanOrEqual(0);
          expect(s.blurPx).toBeLessThanOrEqual(8);
        }
      }
    }
  });
});
