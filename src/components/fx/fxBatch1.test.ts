import { describe, expect, it } from 'vitest';
import { animatedListDelay } from './AnimatedList';

describe('animatedListDelay（列表逐条入场 stagger 上限）', () => {
  it('前 12 条依次递增', () => {
    expect(animatedListDelay(0)).toBe(0);
    expect(animatedListDelay(1)).toBeCloseTo(0.045);
    expect(animatedListDelay(11)).toBeCloseTo(11 * 0.045);
  });

  it('第 13 条起封顶，不再继续变慢', () => {
    expect(animatedListDelay(12)).toBeCloseTo(11 * 0.045);
    expect(animatedListDelay(60)).toBeCloseTo(11 * 0.045);
  });

  it('负序号按 0 处理', () => {
    expect(animatedListDelay(-3)).toBe(0);
  });
});
