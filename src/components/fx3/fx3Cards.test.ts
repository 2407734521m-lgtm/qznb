import { describe, expect, it } from 'vitest';
import {
  CAROUSEL_AUTOPLAY_MS,
  CAROUSEL_AUTOPLAY_REDUCED_MS,
  carouselAutoplayMs,
  carouselCardScale,
  carouselIndexFromScroll,
  clampCarouselIndex,
  isDragClick,
  nextCarouselIndex,
  pickWallItems,
  seededUnit,
  wallSlot,
  wallTiltDeg,
} from './fx3CardsHelpers';

describe('clampCarouselIndex / nextCarouselIndex（145 轮播下标）', () => {
  it('越界自动夹紧', () => {
    expect(clampCarouselIndex(99, 5)).toBe(4);
    expect(clampCarouselIndex(-3, 5)).toBe(0);
    expect(clampCarouselIndex(2, 5)).toBe(2);
  });

  it('空列表与非法值回 0', () => {
    expect(clampCarouselIndex(3, 0)).toBe(0);
    expect(clampCarouselIndex(Number.NaN, 5)).toBe(0);
  });

  it('下一张递进、末尾回首张', () => {
    expect(nextCarouselIndex(0, 4)).toBe(1);
    expect(nextCarouselIndex(3, 4)).toBe(0);
    expect(nextCarouselIndex(0, 1)).toBe(0);
    expect(nextCarouselIndex(0, 0)).toBe(0);
  });
});

describe('carouselIndexFromScroll（滚动位置推当前卡）', () => {
  it('按卡步长四舍五入', () => {
    expect(carouselIndexFromScroll(0, 300, 5)).toBe(0);
    expect(carouselIndexFromScroll(140, 300, 5)).toBe(0);
    expect(carouselIndexFromScroll(160, 300, 5)).toBe(1);
    expect(carouselIndexFromScroll(610, 300, 5)).toBe(2);
  });

  it('滚动越界夹紧、非法步长回 0', () => {
    expect(carouselIndexFromScroll(99999, 300, 5)).toBe(4);
    expect(carouselIndexFromScroll(-50, 300, 5)).toBe(0);
    expect(carouselIndexFromScroll(100, 0, 5)).toBe(0);
    expect(carouselIndexFromScroll(Number.NaN, 300, 5)).toBe(0);
  });
});

describe('carouselCardScale / carouselAutoplayMs（缩放与自动推进）', () => {
  it('当前卡 1、远卡 idle、中间线性过渡', () => {
    expect(carouselCardScale(0)).toBe(1);
    expect(carouselCardScale(1)).toBeCloseTo(0.92);
    expect(carouselCardScale(2)).toBeCloseTo(0.92);
    expect(carouselCardScale(0.5)).toBeCloseTo(0.96);
  });

  it('减弱动效只减弱幅度不静止', () => {
    expect(carouselCardScale(1, true)).toBeCloseTo(0.96);
    expect(carouselCardScale(0, true)).toBe(1);
    expect(carouselAutoplayMs(false)).toBe(CAROUSEL_AUTOPLAY_MS);
    expect(carouselAutoplayMs(true)).toBe(CAROUSEL_AUTOPLAY_REDUCED_MS);
    expect(CAROUSEL_AUTOPLAY_REDUCED_MS).toBeGreaterThan(CAROUSEL_AUTOPLAY_MS);
  });
});

describe('seededUnit / wallTiltDeg（184 确定性倾角）', () => {
  it('同一 seed 结果稳定且落在 [0,1)', () => {
    expect(seededUnit(42)).toBe(seededUnit(42));
    expect(seededUnit(42)).toBeGreaterThanOrEqual(0);
    expect(seededUnit(42)).toBeLessThan(1);
    expect(seededUnit(1)).not.toBe(seededUnit(2));
  });

  it('倾角在幅度内、减弱动效减半', () => {
    for (let seed = 0; seed < 40; seed += 1) {
      expect(Math.abs(wallTiltDeg(seed))).toBeLessThanOrEqual(6);
      expect(Math.abs(wallTiltDeg(seed, true))).toBeLessThanOrEqual(2.5);
    }
    expect(wallTiltDeg(7)).toBe(wallTiltDeg(7));
  });
});

describe('wallSlot（照片墙散布位置）', () => {
  it('位置在容器内且稳定', () => {
    for (let i = 0; i < 8; i += 1) {
      const slot = wallSlot(i, 8, 3);
      expect(slot.leftPct).toBeGreaterThanOrEqual(0);
      expect(slot.leftPct).toBeLessThanOrEqual(88);
      expect(slot.topPct).toBeGreaterThanOrEqual(0);
      expect(slot.topPct).toBeLessThanOrEqual(86);
      expect(wallSlot(i, 8, 3)).toEqual(slot);
    }
  });

  it('不同卡位置不同（大致铺开）', () => {
    const slots = [0, 1, 2, 3].map(i => wallSlot(i, 4, 1));
    const keys = new Set(slots.map(s => `${s.leftPct},${s.topPct}`));
    expect(keys.size).toBe(4);
  });

  it('单卡与非法入参不崩', () => {
    expect(wallSlot(0, 1).leftPct).toBeGreaterThanOrEqual(0);
    expect(wallSlot(Number.NaN, 0).topPct).toBeGreaterThanOrEqual(0);
  });
});

describe('isDragClick（拖动与点按区分）', () => {
  it('小位移算点按、大位移算拖动', () => {
    expect(isDragClick(0, 0)).toBe(true);
    expect(isDragClick(3, 4)).toBe(true);
    expect(isDragClick(30, 0)).toBe(false);
    expect(isDragClick(0, -20)).toBe(false);
  });

  it('非法值按 0 处理', () => {
    expect(isDragClick(Number.NaN, Number.NaN)).toBe(true);
  });
});

describe('pickWallItems（照片墙选卡）', () => {
  it('有封面优先并封顶', () => {
    const items = [
      { id: 1, coverUrl: null },
      { id: 2, coverUrl: 'a' },
      { id: 3, coverUrl: 'b' },
      { id: 4, coverUrl: null },
    ];
    expect(pickWallItems(items, 3).map(x => x.id)).toEqual([2, 3, 1]);
    expect(pickWallItems(items, 0)).toEqual([]);
    expect(pickWallItems([], 8)).toEqual([]);
  });
});
