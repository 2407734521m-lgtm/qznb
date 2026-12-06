import { describe, expect, it } from 'vitest';
import {
  autoplayDelayMs,
  buildLoopGreetings,
  formatGreetingDate,
  greetingSignature,
  initialOf,
  isAutoplayAllowed,
  loopDurationSeconds,
  nextCarouselIndex,
  normalizeCarouselIndex,
  pickGreetings,
  prevCarouselIndex,
  swipeStep,
  testimonialMotion,
  toGreetingCard,
} from './fx3GreetingsHelpers';

describe('AnimatedTestimonials 轮播下标（153）', () => {
  it('normalizeCarouselIndex 绕回与异常回落', () => {
    expect(normalizeCarouselIndex(0, 5)).toBe(0);
    expect(normalizeCarouselIndex(5, 5)).toBe(0);
    expect(normalizeCarouselIndex(7, 5)).toBe(2);
    expect(normalizeCarouselIndex(-1, 5)).toBe(4);
    expect(normalizeCarouselIndex(3, 0)).toBe(0);
    expect(normalizeCarouselIndex(Number.NaN, 5)).toBe(0);
  });

  it('next/prev 在两端绕回，步长可调', () => {
    expect(nextCarouselIndex(4, 5)).toBe(0);
    expect(nextCarouselIndex(1, 5, 2)).toBe(3);
    expect(prevCarouselIndex(0, 5)).toBe(4);
    expect(prevCarouselIndex(1, 5, 2)).toBe(4);
    expect(nextCarouselIndex(0, 1)).toBe(0);
  });

  it('swipeStep：左滑下一张、右滑上一张，纵向占优或位移不足不切换', () => {
    expect(swipeStep(-80, 10)).toBe(1);
    expect(swipeStep(80, -10)).toBe(-1);
    expect(swipeStep(-30, 5)).toBe(0);
    expect(swipeStep(-60, 90)).toBe(0);
    expect(swipeStep(-42, 0)).toBe(1);
    expect(swipeStep(Number.NaN, 0)).toBe(0);
    expect(swipeStep(-50, 0, 60)).toBe(0);
  });

  it('自动轮播节奏：减动效放慢不停摆；门控四条件齐备才推进', () => {
    expect(autoplayDelayMs(false)).toBe(4600);
    expect(autoplayDelayMs(true)).toBeGreaterThan(autoplayDelayMs(false));
    expect(isAutoplayAllowed({ inView: true, paused: false, docHidden: false, count: 3 })).toBe(true);
    expect(isAutoplayAllowed({ inView: false, paused: false, docHidden: false, count: 3 })).toBe(false);
    expect(isAutoplayAllowed({ inView: true, paused: true, docHidden: false, count: 3 })).toBe(false);
    expect(isAutoplayAllowed({ inView: true, paused: false, docHidden: true, count: 3 })).toBe(false);
    expect(isAutoplayAllowed({ inView: true, paused: false, docHidden: false, count: 1 })).toBe(false);
  });

  it('testimonialMotion：减动效位移/缩放/模糊减小、时长放慢且不为零', () => {
    const full = testimonialMotion(false);
    const reduced = testimonialMotion(true);
    expect(reduced.enterX).toBeLessThan(full.enterX);
    expect(reduced.blurPx).toBeLessThan(full.blurPx);
    expect(reduced.scaleFrom).toBeGreaterThan(full.scaleFrom);
    expect(reduced.duration).toBeGreaterThan(full.duration);
    expect(reduced.duration).toBeGreaterThan(0);
    expect(full.enterX).toBeGreaterThan(0);
  });
});

describe('InfiniteMovingCards 滚动带（152）', () => {
  it('buildLoopGreetings 不足条数时循环补足，够数原样返回，空返回空', () => {
    expect(buildLoopGreetings([1, 2], 4)).toEqual([1, 2, 1, 2]);
    expect(buildLoopGreetings([1], 3)).toEqual([1, 1, 1]);
    expect(buildLoopGreetings([1, 2, 3, 4, 5], 4)).toEqual([1, 2, 3, 4, 5]);
    expect(buildLoopGreetings([], 4)).toEqual([]);
    expect(buildLoopGreetings([1, 2], 0)).toEqual([1, 2, 1, 2]);
  });

  it('loopDurationSeconds 随条数增长并夹在区间内，减动效放慢', () => {
    expect(loopDurationSeconds(4, false)).toBeCloseTo(17.6);
    expect(loopDurationSeconds(10, false)).toBeCloseTo(44);
    expect(loopDurationSeconds(100, false)).toBe(64);
    expect(loopDurationSeconds(1, false)).toBe(16);
    expect(loopDurationSeconds(10, true)).toBeGreaterThan(loopDurationSeconds(10, false));
    expect(loopDurationSeconds(Number.NaN, false)).toBe(16);
  });

  it('pickGreetings 取最新子集，上限异常回落 8', () => {
    const list = Array.from({ length: 12 }, (_, i) => i);
    expect(pickGreetings(list, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(pickGreetings(list, 14)).toHaveLength(12);
    expect(pickGreetings(list, 0)).toHaveLength(8);
    expect(pickGreetings([], 8)).toEqual([]);
  });
});

describe('寄语卡片映射', () => {
  it('greetingSignature 处理全班与缺名回落', () => {
    expect(greetingSignature('小明', '小红')).toBe('小明 → 小红');
    expect(greetingSignature('小明', null)).toBe('小明 → 全班');
    expect(greetingSignature('', '小红')).toBe('同学 → 小红');
    expect(greetingSignature(null, undefined)).toBe('同学 → 全班');
  });

  it('formatGreetingDate 与原列表截取一致，空值回空串', () => {
    expect(formatGreetingDate('2026-12-06T17:29:01+08:00')).toBe('12-06 17:29');
    expect(formatGreetingDate(null)).toBe('');
    expect(formatGreetingDate('')).toBe('');
  });

  it('initialOf 取首字，代理对不拆碎，空名回落同', () => {
    expect(initialOf('王妙')).toBe('王');
    expect(initialOf('😀同学')).toBe('😀');
    expect(initialOf('')).toBe('同');
    expect(initialOf(null)).toBe('同');
  });

  it('toGreetingCard 组装内容、署名、日期与首字', () => {
    const card = toGreetingCard(
      { id: 7, author_id: 'a1', target_id: 'b2', content: '毕业快乐', created_at: '2026-06-01T09:00:00+08:00' },
      { a1: '小明', b2: '小红' },
    );
    expect(card).toEqual({
      id: 7,
      content: '毕业快乐',
      authorName: '小明',
      targetName: '小红',
      signature: '小明 → 小红',
      dateLabel: '06-01 09:00',
      initial: '小',
    });
    const toClass = toGreetingCard({ id: 8, author_id: 'x', target_id: null, content: '给全班', created_at: null }, {});
    expect(toClass.signature).toBe('同学 → 全班');
    expect(toClass.dateLabel).toBe('');
  });
});
