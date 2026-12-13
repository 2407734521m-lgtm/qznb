import { describe, expect, it } from 'vitest';
import { dgShouldAdvance } from './dgLoop';

describe('dgShouldAdvance', () => {
  it('可见 + 未隐藏 + 未滚动时才推进', () => {
    expect(dgShouldAdvance({ visible: true, hidden: false, scrolling: false })).toBe(true);
  });

  it('离屏 / 隐藏 / 滚动中任一成立即停', () => {
    expect(dgShouldAdvance({ visible: false, hidden: false, scrolling: false })).toBe(false);
    expect(dgShouldAdvance({ visible: true, hidden: true, scrolling: false })).toBe(false);
    expect(dgShouldAdvance({ visible: true, hidden: false, scrolling: true })).toBe(false);
    expect(dgShouldAdvance({ visible: false, hidden: true, scrolling: true })).toBe(false);
  });
});
