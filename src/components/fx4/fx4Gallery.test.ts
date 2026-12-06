import { describe, expect, it } from 'vitest';
import {
  ACCORDION_COLLAPSED_FLEX,
  ACCORDION_EXPANDED_FLEX,
  ACCORDION_EXPANDED_FLEX_REDUCED,
  DEPTH_RADIUS,
  accordionFlexGrow,
  accordionImgScale,
  accordionInitialIndex,
  accordionLabelOpacity,
  accordionTapAction,
  accordionTransitionMs,
  branchIsActive,
  branchMainAction,
  branchStaggerDelayMs,
  branchSubRisePx,
  buildCategoryBranches,
  clampAccordionIndex,
  clampDepthIndex,
  depthAutoplayMs,
  depthDragOffset,
  depthSwipeDelta,
  depthTapAction,
  depthTransform,
  depthWindow,
  nextDepthIndex,
} from './fx4GalleryHelpers';

describe('accordionFlexGrow / accordionTapAction（252 手风琴画廊）', () => {
  it('展开条明显宽于收窄条', () => {
    expect(accordionFlexGrow(true)).toBe(ACCORDION_EXPANDED_FLEX);
    expect(accordionFlexGrow(false)).toBe(ACCORDION_COLLAPSED_FLEX);
    expect(accordionFlexGrow(true)).toBeGreaterThan(accordionFlexGrow(false) * 3);
  });

  it('减弱动效只收小展开幅度、不整卡静止', () => {
    expect(accordionFlexGrow(true, true)).toBe(ACCORDION_EXPANDED_FLEX_REDUCED);
    expect(accordionFlexGrow(true, true)).toBeGreaterThan(accordionFlexGrow(false, true));
    expect(accordionTransitionMs(true)).toBeLessThan(accordionTransitionMs(false));
    expect(accordionTransitionMs(true)).toBeGreaterThan(0);
  });

  it('点按语义：未展开先展开、已展开再点进入', () => {
    expect(accordionTapAction(false)).toBe('expand');
    expect(accordionTapAction(true)).toBe('open');
  });

  it('图片缩放与文字显隐跟随展开态', () => {
    expect(accordionImgScale(false)).toBeGreaterThan(accordionImgScale(true));
    expect(accordionImgScale(true)).toBeGreaterThan(1);
    expect(accordionLabelOpacity(true)).toBe(1);
    expect(accordionLabelOpacity(false)).toBe(0);
  });

  it('初始展开第一条、筛选后下标夹紧不越界', () => {
    expect(accordionInitialIndex(5)).toBe(0);
    expect(accordionInitialIndex(0)).toBe(-1);
    expect(clampAccordionIndex(9, 3)).toBe(2);
    expect(clampAccordionIndex(-2, 3)).toBe(0);
    expect(clampAccordionIndex(1, 0)).toBe(-1);
  });
});

describe('buildCategoryBranches（313 分支菜单）', () => {
  it('全部主项在首且无分支，分类主项带「全部/该分类」二级子项', () => {
    const branches = buildCategoryBranches(
      [{ category: '春游', count: 2 }, { category: '运动会', count: 3 }],
      5,
    );
    expect(branches[0]).toEqual({ main: '全部', count: 5, subs: [] });
    expect(branches[1].main).toBe('春游');
    expect(branches[1].subs).toEqual([
      { value: '全部', label: '全部相册', count: 5 },
      { value: '春游', label: '仅看春游', count: 2 },
    ]);
    expect(branches[2].subs[1]).toEqual({ value: '运动会', label: '仅看运动会', count: 3 });
  });

  it('子项值与原 chips 筛选口径一致（全部或分类名本身）', () => {
    const branches = buildCategoryBranches([{ category: '军训', count: 1 }], 1);
    const values = branches.flatMap(b => b.subs.map(s => s.value));
    expect(values).toEqual(['全部', '军训']);
  });

  it('空分类与重复全部被过滤、计数夹紧非负', () => {
    const branches = buildCategoryBranches(
      [{ category: '  ', count: 9 }, { category: '全部', count: 9 }, { category: '聚会', count: -3 }],
      -1,
    );
    expect(branches.map(b => b.main)).toEqual(['全部', '聚会']);
    expect(branches[1].count).toBe(0);
    expect(branches[1].subs[0].count).toBe(0);
  });

  it('点主项动作：全部直接筛选、分类切换展开收起', () => {
    expect(branchMainAction('全部', null)).toBe('filter-all');
    expect(branchMainAction('春游', null)).toBe('open');
    expect(branchMainAction('春游', '春游')).toBe('close');
    expect(branchMainAction('春游', '军训')).toBe('open');
  });

  it('主项高亮跟随当前筛选', () => {
    const [all, spring] = buildCategoryBranches([{ category: '春游', count: 2 }], 2);
    expect(branchIsActive(all, '全部')).toBe(true);
    expect(branchIsActive(spring, '全部')).toBe(false);
    expect(branchIsActive(spring, '春游')).toBe(true);
  });

  it('子项错落延迟递增封顶、减弱动效步进收小', () => {
    expect(branchStaggerDelayMs(0)).toBe(0);
    expect(branchStaggerDelayMs(1)).toBeGreaterThan(branchStaggerDelayMs(0));
    expect(branchStaggerDelayMs(99)).toBeLessThanOrEqual(184);
    expect(branchStaggerDelayMs(2, true)).toBeLessThan(branchStaggerDelayMs(2));
    expect(branchSubRisePx(true)).toBeGreaterThan(0);
    expect(branchSubRisePx(true)).toBeLessThan(branchSubRisePx(false));
  });
});

describe('depthTransform（254 纵深轮播）', () => {
  it('中心最大最亮、两侧后退缩小变暗', () => {
    const center = depthTransform(0);
    expect(center).toEqual({ x: 0, z: 0, rotateY: 0, scale: 1, opacity: 1, brightness: 1 });
    const right = depthTransform(1);
    expect(right.x).toBeGreaterThan(0);
    expect(right.z).toBeLessThan(0);
    expect(right.scale).toBeLessThan(1);
    expect(right.brightness).toBeLessThan(1);
    expect(right.opacity).toBeLessThan(1);
    const far = depthTransform(3);
    expect(far.z).toBeLessThan(right.z);
    expect(far.brightness).toBeLessThan(right.brightness);
  });

  it('两侧转角朝向中心（符号相反）', () => {
    expect(depthTransform(1).rotateY).toBeLessThan(0);
    expect(depthTransform(-1).rotateY).toBeGreaterThan(0);
    expect(depthTransform(-2).x).toBeLessThan(0);
  });

  it('减弱动效纵深收浅但仍有层次', () => {
    const normal = depthTransform(2);
    const reduced = depthTransform(2, true);
    expect(Math.abs(reduced.z)).toBeGreaterThan(0);
    expect(Math.abs(reduced.z)).toBeLessThan(Math.abs(normal.z));
    expect(reduced.scale).toBeGreaterThan(normal.scale);
    expect(reduced.scale).toBeLessThan(1);
  });

  it('窗口外不透明度归零', () => {
    expect(depthTransform(DEPTH_RADIUS + 1).opacity).toBe(0);
  });
});

describe('depthWindow / nextDepthIndex（254 窗口与循环）', () => {
  it('只渲染中心 ±半径、偏移升序', () => {
    const win = depthWindow(5, 20);
    expect(win.map(w => w.offset)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
    expect(win.map(w => w.index)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it('首尾循环取窗、不重复下标', () => {
    const win = depthWindow(0, 4);
    expect(new Set(win.map(w => w.index)).size).toBe(4);
    expect(win.find(w => w.offset === 0)?.index).toBe(0);
    expect(nextDepthIndex(3, 1, 4)).toBe(0);
    expect(nextDepthIndex(0, -1, 4)).toBe(3);
  });

  it('空列表安全', () => {
    expect(depthWindow(0, 0)).toEqual([]);
    expect(nextDepthIndex(0, 1, 0)).toBe(-1);
    expect(clampDepthIndex(3, 0)).toBe(-1);
  });
});

describe('depthSwipeDelta / depthTapAction / depthDragOffset（254 手势）', () => {
  it('过阈值才切格、左滑下一张右滑上一张', () => {
    expect(depthSwipeDelta(-80)).toBe(1);
    expect(depthSwipeDelta(80)).toBe(-1);
    expect(depthSwipeDelta(-10)).toBe(0);
    expect(depthSwipeDelta(Number.NaN)).toBe(0);
  });

  it('点中心开查看器、点侧边先居中', () => {
    expect(depthTapAction(0)).toBe('open');
    expect(depthTapAction(-2)).toBe('center');
    expect(depthTapAction(1)).toBe('center');
  });

  it('拖动偏移连续且夹紧 ±1.2 格', () => {
    expect(depthDragOffset(-118)).toBeCloseTo(1);
    expect(depthDragOffset(118)).toBeCloseTo(-1);
    expect(depthDragOffset(-9999)).toBe(1.2);
    expect(depthDragOffset(9999)).toBe(-1.2);
  });

  it('自动推进减弱动效放慢不停摆', () => {
    expect(depthAutoplayMs(true)).toBeGreaterThan(depthAutoplayMs(false));
    expect(depthAutoplayMs(false)).toBeGreaterThan(0);
  });
});
