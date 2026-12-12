import { describe, expect, it } from 'vitest';
import { FONT_SIZES, FONT_SIZE_SCALES, normalizeFontSize } from './fontSize';

describe('fontSize preference', () => {
  it('defaults to standard and rejects unknown values', () => {
    expect(normalizeFontSize(undefined)).toBe(14);
    expect(normalizeFontSize('15')).toBe(14);
    expect(normalizeFontSize('13')).toBe(13);
    expect(normalizeFontSize(18)).toBe(18);
  });

  it('scales are strictly increasing with visible gaps', () => {
    const scales = FONT_SIZES.map(size => FONT_SIZE_SCALES[size]);
    expect(FONT_SIZE_SCALES[14]).toBe(1);
    for (let i = 1; i < scales.length; i += 1) {
      expect(scales[i] - scales[i - 1]).toBeGreaterThanOrEqual(0.09);
    }
  });
});
