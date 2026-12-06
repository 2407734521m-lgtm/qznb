import { describe, expect, it } from 'vitest';
import {
  NAV_BAR_HEIGHT_PX,
  NAV_COMPACT_ENTER_PX,
  NAV_COMPACT_EXIT_PX,
  navMotion,
  navStickyGapPx,
  navVisualHeightPx,
  resolveNavCompact,
} from './fx4NavHelpers';

describe('resolveNavCompact（359 收缩状态机）', () => {
  it('未收缩：达到进入阈值才收缩，阈值下不收缩', () => {
    expect(resolveNavCompact(NAV_COMPACT_ENTER_PX - 1, false)).toBe(false);
    expect(resolveNavCompact(NAV_COMPACT_ENTER_PX, false)).toBe(true);
    expect(resolveNavCompact(600, false)).toBe(true);
  });

  it('已收缩：迟滞带内保持收缩，回落到退出阈值及以下才恢复', () => {
    expect(resolveNavCompact(NAV_COMPACT_ENTER_PX - 1, true)).toBe(true);
    expect(resolveNavCompact(NAV_COMPACT_EXIT_PX + 1, true)).toBe(true);
    expect(resolveNavCompact(NAV_COMPACT_EXIT_PX, true)).toBe(false);
  });

  it('回到顶部 / 负值（橡皮筋回弹）/ 非法值一律恢复', () => {
    expect(resolveNavCompact(0, true)).toBe(false);
    expect(resolveNavCompact(-20, true)).toBe(false);
    expect(resolveNavCompact(Number.NaN, true)).toBe(false);
    expect(resolveNavCompact(Number.POSITIVE_INFINITY, false)).toBe(false);
  });

  it('迟滞带存在：退出阈值严格小于进入阈值', () => {
    expect(NAV_COMPACT_EXIT_PX).toBeLessThan(NAV_COMPACT_ENTER_PX);
  });
});

describe('navMotion / navVisualHeightPx（收缩幅度）', () => {
  it('展开态视觉高度恒为 44px 占位', () => {
    expect(navVisualHeightPx(false, false)).toBe(NAV_BAR_HEIGHT_PX);
    expect(navVisualHeightPx(false, true)).toBe(NAV_BAR_HEIGHT_PX);
  });

  it('收缩态视觉高度减小：常规 36px，减动效 40px（仍收缩、不静止）', () => {
    expect(navVisualHeightPx(true, false)).toBe(36);
    expect(navVisualHeightPx(true, true)).toBe(40);
  });

  it('减动效：时长更短、标题缩放更小、内缩更小', () => {
    const full = navMotion(false);
    const reduced = navMotion(true);
    expect(reduced.durationMs).toBeLessThan(full.durationMs);
    expect(reduced.titleScale).toBeGreaterThan(full.titleScale);
    expect(reduced.titleScale).toBeLessThan(1);
    expect(reduced.pillInsetYPx).toBeLessThan(full.pillInsetYPx);
    expect(reduced.pillInsetXPx).toBeLessThan(full.pillInsetXPx);
  });

  it('常规：标题缩放小于 1（字号视觉缩小），时长短（≤300ms）', () => {
    const full = navMotion(false);
    expect(full.titleScale).toBeLessThan(1);
    expect(full.durationMs).toBeLessThanOrEqual(300);
  });
});

describe('navStickyGapPx（与 155 粘性偏移协调）', () => {
  it('155 桌面 top 54 / 手机 top 50 与 44px 占位间隙为正（不被盖）', () => {
    expect(navStickyGapPx(54)).toBe(10);
    expect(navStickyGapPx(50)).toBe(6);
  });

  it('两态占位不变：收缩只减视觉高度，视觉高度不超 44，间隙只增不减', () => {
    for (const reduce of [false, true]) {
      expect(navVisualHeightPx(true, reduce)).toBeLessThanOrEqual(NAV_BAR_HEIGHT_PX);
      expect(50 - navVisualHeightPx(true, reduce)).toBeGreaterThanOrEqual(navStickyGapPx(50));
    }
  });
});
