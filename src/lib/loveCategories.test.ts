import { describe, expect, it } from 'vitest';
import { LOVE_CATEGORY_FALLBACK, loveCategoryColor } from './loveCategories';

describe('loveCategoryColor', () => {
  it('maps confession categories to the shared palette', () => {
    expect(loveCategoryColor('认真表白')).toEqual({ bg: '#FBEAEC', fg: '#B34B5A' });
    expect(loveCategoryColor('暗恋心事')).toEqual({ bg: '#FCEDEF', fg: '#B75B68' });
    expect(loveCategoryColor('感谢与祝福')).toEqual({ bg: '#FBF2DF', fg: '#9B773D' });
    expect(loveCategoryColor('毕业寄语')).toEqual({ bg: '#FBF2DF', fg: '#9B773D' });
  });

  it('uses the ordinary confession color for unknown or empty categories', () => {
    expect(loveCategoryColor('')).toEqual(LOVE_CATEGORY_FALLBACK);
    expect(loveCategoryColor(null)).toEqual(LOVE_CATEGORY_FALLBACK);
    expect(loveCategoryColor('其他')).toEqual(LOVE_CATEGORY_FALLBACK);
  });
});
