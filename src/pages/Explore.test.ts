/**
 * @vitest-environment jsdom
 */
// 发现页卡片顺序防回归：2026-12-31 用户定，时光胶囊是第一张卡。
import { describe, expect, it } from 'vitest';
import { discoverCards } from './Explore';

describe('discoverCards order', () => {
  it('capsule is first, anonymous-questions second, no duplicates', () => {
    expect(discoverCards.length).toBe(20);
    expect(discoverCards[0]?.id).toBe('capsule');
    expect(discoverCards[0]?.to).toBe('/capsule');
    expect(discoverCards[1]?.id).toBe('anonymous-questions');
    const ids = discoverCards.map(card => card.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
