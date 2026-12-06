import { describe, expect, it } from 'vitest';
import {
  activeIndexFromTops,
  clamp01,
  stickyActiveIndex,
  stickyLayerState,
  stickyPanelOpacity,
  stickyPosition,
  stickyScrollProgress,
  stickySegmentFill,
  timelineNodeState,
  timelineProgress,
  timelineReveal,
} from './fx3ScrollHelpers';

describe('clamp01', () => {
  it('夹进 0–1，异常值按 0', () => {
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(-2)).toBe(0);
    expect(clamp01(3)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('Timeline 进度（154）', () => {
  it('焦点线未到容器顶部时进度为 0，扫过底部时为 1', () => {
    // 视口 800，焦点线在 440；容器顶 600（焦点线还没碰到）→ 0
    expect(timelineProgress(600, 1000, 800)).toBe(0);
    // 容器顶 -560：焦点线已推进 1000（440-(-560)），正好扫完 → 1
    expect(timelineProgress(-560, 1000, 800)).toBe(1);
    // 容器顶 -60：推进 500 / 1000 → 0.5
    expect(timelineProgress(-60, 1000, 800)).toBe(0.5);
  });

  it('焦点比例可调，高度异常时安全回 0', () => {
    expect(timelineProgress(0, 800, 800, 0.5)).toBe(0.5);
    expect(timelineProgress(0, 0, 800)).toBe(0);
    expect(timelineProgress(0, 800, 0)).toBe(0);
    expect(timelineProgress(Number.NaN, 800, 800)).toBe(0);
  });

  it('当前节点取最后一个越过焦点线的条目', () => {
    expect(activeIndexFromTops([500, 700, 900], 440)).toBe(-1);
    expect(activeIndexFromTops([100, 300, 700], 440)).toBe(1);
    expect(activeIndexFromTops([-200, -50, 100], 440)).toBe(2);
    expect(activeIndexFromTops([], 440)).toBe(-1);
    expect(activeIndexFromTops([100], Number.NaN)).toBe(-1);
  });

  it('节点状态：已读 / 当前 / 未读，无当前节点时全部未读', () => {
    expect(timelineNodeState(0, 2)).toBe('passed');
    expect(timelineNodeState(2, 2)).toBe('current');
    expect(timelineNodeState(3, 2)).toBe('upcoming');
    expect(timelineNodeState(0, -1)).toBe('upcoming');
    expect(timelineNodeState(-1, 0)).toBe('upcoming');
  });

  it('reduced-motion 只减弱入场幅度，不取消动画', () => {
    const full = timelineReveal(false);
    const reduced = timelineReveal(true);
    expect(reduced.y).toBeGreaterThan(0);
    expect(reduced.y).toBeLessThan(full.y);
    expect(reduced.blur).toBeLessThan(full.blur);
    expect(reduced.duration).toBeGreaterThan(0);
    expect(reduced.duration).toBeLessThan(full.duration);
  });
});

describe('StickyScrollReveal 进度（155）', () => {
  it('容器顶部贴住视口后按剩余行程推进', () => {
    // 容器高 2400、视口 800，可粘行程 1600
    expect(stickyScrollProgress(100, 2400, 800)).toBe(0);
    expect(stickyScrollProgress(0, 2400, 800)).toBe(0);
    expect(stickyScrollProgress(-800, 2400, 800)).toBe(0.5);
    expect(stickyScrollProgress(-1600, 2400, 800)).toBe(1);
    expect(stickyScrollProgress(-9999, 2400, 800)).toBe(1);
  });

  it('容器比视口矮时按是否滚过顶部给 0/1，异常值安全', () => {
    expect(stickyScrollProgress(10, 600, 800)).toBe(0);
    expect(stickyScrollProgress(-10, 600, 800)).toBe(1);
    expect(stickyScrollProgress(0, 0, 800)).toBe(0);
    expect(stickyScrollProgress(Number.NaN, 2400, 800)).toBe(0);
  });

  it('连续位置与当前面板：端点正好落在首尾面板', () => {
    expect(stickyPosition(0, 4)).toBe(0);
    expect(stickyPosition(1, 4)).toBe(3);
    expect(stickyPosition(0.5, 4)).toBe(1.5);
    expect(stickyPosition(0.5, 1)).toBe(0);
    expect(stickyActiveIndex(0, 4)).toBe(0);
    expect(stickyActiveIndex(0.5, 4)).toBe(2);
    expect(stickyActiveIndex(1, 4)).toBe(3);
    expect(stickyActiveIndex(0.5, 0)).toBe(-1);
  });

  it('视觉层交叉淡化：当前层全显，相邻层各半，远层隐藏', () => {
    const atStart = stickyLayerState(0, 0, 4);
    expect(atStart.opacity).toBe(1);
    expect(atStart.y).toBe(0);
    expect(atStart.blur).toBe(0);

    // progress 1/6 → 连续位置 0.5：第 0、1 层各半
    const mid = 1 / 6;
    expect(stickyLayerState(mid, 0, 4).opacity).toBe(0.5);
    expect(stickyLayerState(mid, 1, 4).opacity).toBe(0.5);
    expect(stickyLayerState(mid, 2, 4).opacity).toBe(0);
    // 已过的层向上退，未到的层在下方
    expect(stickyLayerState(mid, 0, 4).y).toBeLessThan(0);
    expect(stickyLayerState(mid, 1, 4).y).toBeGreaterThan(0);

    expect(stickyLayerState(1, 3, 4).opacity).toBe(1);
    expect(stickyLayerState(1, 0, 4).opacity).toBe(0);
  });

  it('reduced-motion 时交叉淡化照常、位移与模糊减弱', () => {
    const full = stickyLayerState(1 / 6, 1, 4);
    const reduced = stickyLayerState(1 / 6, 1, 4, { reduce: true });
    expect(reduced.opacity).toBe(full.opacity);
    expect(reduced.y).toBeGreaterThan(0);
    expect(reduced.y).toBeLessThan(full.y);
    expect(reduced.blur).toBeLessThan(full.blur);
    expect(reduced.scale).toBeGreaterThan(full.scale);
  });

  it('面板透明度与分段填充随进度推进', () => {
    expect(stickyPanelOpacity(0, 0, 4)).toBe(1);
    expect(stickyPanelOpacity(0, 3, 4)).toBeCloseTo(0.34);
    expect(stickyPanelOpacity(1, 3, 4)).toBe(1);

    expect(stickySegmentFill(0, 0, 4)).toBe(1);
    expect(stickySegmentFill(0, 1, 4)).toBe(0);
    expect(stickySegmentFill(1 / 6, 1, 4)).toBe(0.5);
    expect(stickySegmentFill(1, 3, 4)).toBe(1);
    expect(stickySegmentFill(0.5, -1, 4)).toBe(0);
  });

  it('越界下标与空计数安全回落', () => {
    expect(stickyLayerState(0.5, -1, 4).opacity).toBe(0);
    expect(stickyLayerState(0.5, 0, 0).opacity).toBe(0);
    expect(stickyLayerState(0.5, 0, 0).scale).toBe(1);
  });
});
