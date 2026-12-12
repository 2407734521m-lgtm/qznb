import { describe, expect, it } from 'vitest';
import { FONT_SIZE_SCALES, normalizeFontSize } from '../fontSize';

// 只测纯函数（normalizeFontSize / FONT_SIZE_SCALES），无 DOM 依赖，
// 可在 node 环境跑；applyFontSize / readFontSize 要碰 document 与
// localStorage，不在这里测。
describe('fontSize', () => {
  it('normalizes the four valid sizes', () => {
    expect(normalizeFontSize(13)).toBe(13);
    expect(normalizeFontSize(14)).toBe(14);
    expect(normalizeFontSize(16)).toBe(16);
    expect(normalizeFontSize(18)).toBe(18);
  });

  it('falls back to 14 for invalid values', () => {
    expect(normalizeFontSize(12)).toBe(14);
    expect(normalizeFontSize(15)).toBe(14);
    expect(normalizeFontSize(20)).toBe(14);
    expect(normalizeFontSize('abc')).toBe(14);
    expect(normalizeFontSize(undefined)).toBe(14);
    expect(normalizeFontSize(null)).toBe(14);
    expect(normalizeFontSize(NaN)).toBe(14);
  });

  it('falls back to 14 for empty values', () => {
    expect(normalizeFontSize('')).toBe(14);
    expect(normalizeFontSize(null)).toBe(14);
  });

  it('maps each size to a visible scale step', () => {
    expect(FONT_SIZE_SCALES).toEqual({ 13: 0.9, 14: 1, 16: 1.13, 18: 1.26 });
    // 档间差 ≥10%，保证肉眼可见。
    expect(FONT_SIZE_SCALES[14] / FONT_SIZE_SCALES[13]).toBeGreaterThanOrEqual(1.1);
    expect(FONT_SIZE_SCALES[16] / FONT_SIZE_SCALES[14]).toBeGreaterThanOrEqual(1.1);
    expect(FONT_SIZE_SCALES[18] / FONT_SIZE_SCALES[16]).toBeGreaterThanOrEqual(1.1);
  });
});
