import { describe, expect, it } from 'vitest';
import {
  STACK_BASE_TOP_PX,
  STACK_MAX_DEPTH,
  STACK_PEEK_PX,
  bubbleLayout,
  bubbleMainLabel,
  clamp01,
  groupMenuByCategory,
  isStackableHeight,
  menuGroupSequenceIndex,
  menuSequenceIndex,
  stackCoverProgress,
  stackCoverStyle,
  stackTopOffsetPx,
  staggerDelayMs,
  staggerItemMotion,
} from './fx4MenuHelpers';

describe('clamp01', () => {
  it('夹到 [0,1]，非有限值归 0', () => {
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(0.42)).toBeCloseTo(0.42);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('stackTopOffsetPx（249 叠卡顶边）', () => {
  it('第一张贴基准顶边，逐张下移一条 peek', () => {
    expect(stackTopOffsetPx(0)).toBe(STACK_BASE_TOP_PX);
    expect(stackTopOffsetPx(1)).toBe(STACK_BASE_TOP_PX + STACK_PEEK_PX);
    expect(stackTopOffsetPx(3)).toBe(STACK_BASE_TOP_PX + 3 * STACK_PEEK_PX);
  });

  it('深度封顶：超过上限的卡与封顶层同顶边', () => {
    expect(stackTopOffsetPx(STACK_MAX_DEPTH + 4)).toBe(stackTopOffsetPx(STACK_MAX_DEPTH));
    expect(stackTopOffsetPx(99)).toBe(stackTopOffsetPx(STACK_MAX_DEPTH));
  });

  it('负数与非整数序号按 0 处理；reduce 时 peek 更窄', () => {
    expect(stackTopOffsetPx(-3)).toBe(STACK_BASE_TOP_PX);
    expect(stackTopOffsetPx(2.9)).toBe(stackTopOffsetPx(2));
    expect(stackTopOffsetPx(2, true)).toBeLessThan(stackTopOffsetPx(2));
  });
});

describe('stackCoverStyle（249 前卡被盖时的缩小/上移/变淡）', () => {
  it('进度 0 时原样，进度 1 时达到最大幅度', () => {
    expect(stackCoverStyle(0)).toEqual({ scale: 1, y: 0, opacity: 1 });
    const full = stackCoverStyle(1);
    expect(full.scale).toBeCloseTo(0.93);
    expect(full.y).toBe(-10);
    expect(full.opacity).toBeCloseTo(0.6);
  });

  it('进度单调：越被盖缩得越小、移得越多、越淡', () => {
    let prev = stackCoverStyle(0);
    for (let p = 0.1; p <= 1.0001; p += 0.1) {
      const cur = stackCoverStyle(p);
      expect(cur.scale).toBeLessThanOrEqual(prev.scale);
      expect(cur.y).toBeLessThanOrEqual(prev.y);
      expect(cur.opacity).toBeLessThanOrEqual(prev.opacity);
      prev = cur;
    }
  });

  it('越界进度被夹住；reduce 幅度更小但不静止', () => {
    expect(stackCoverStyle(5)).toEqual(stackCoverStyle(1));
    expect(stackCoverStyle(-2)).toEqual(stackCoverStyle(0));
    const reduced = stackCoverStyle(1, true);
    expect(reduced.scale).toBeLessThan(1);
    expect(reduced.scale).toBeGreaterThan(stackCoverStyle(1).scale);
    expect(reduced.y).toBeLessThan(0);
    expect(reduced.opacity).toBeLessThan(1);
  });
});

describe('stackCoverProgress（249 被盖进度）', () => {
  it('卡顶抵达顶边为 0，滚动一整张卡高为 1', () => {
    // 卡顶文档位置 1000、卡高 300、顶边 56：scrollY=944 时卡顶正抵顶边。
    expect(stackCoverProgress(944, 1000, 300, 56)).toBe(0);
    expect(stackCoverProgress(944 + 150, 1000, 300, 56)).toBeCloseTo(0.5);
    expect(stackCoverProgress(944 + 300, 1000, 300, 56)).toBe(1);
  });

  it('未粘住前为 0、盖满后封顶 1', () => {
    expect(stackCoverProgress(0, 1000, 300, 56)).toBe(0);
    expect(stackCoverProgress(5000, 1000, 300, 56)).toBe(1);
  });

  it('异常输入归 0', () => {
    expect(stackCoverProgress(100, 1000, 0, 56)).toBe(0);
    expect(stackCoverProgress(Number.NaN, 1000, 300, 56)).toBe(0);
    expect(stackCoverProgress(100, Number.NaN, 300, 56)).toBe(0);
  });
});

describe('isStackableHeight（249 高卡不参与粘性叠卡）', () => {
  it('装得进可用区的卡可叠，超高卡不叠', () => {
    expect(isStackableHeight(300, 700, 56)).toBe(true);
    expect(isStackableHeight(632, 700, 56)).toBe(true);
    expect(isStackableHeight(633, 700, 56)).toBe(false);
    expect(isStackableHeight(900, 700, 56)).toBe(false);
  });

  it('异常高度不叠', () => {
    expect(isStackableHeight(0, 700, 56)).toBe(false);
    expect(isStackableHeight(Number.NaN, 700, 56)).toBe(false);
    expect(isStackableHeight(300, Number.NaN, 56)).toBe(false);
  });
});

describe('staggerDelayMs / staggerItemMotion（250 错落节奏）', () => {
  it('逐项递增并封顶', () => {
    expect(staggerDelayMs(0)).toBe(0);
    expect(staggerDelayMs(1)).toBe(55);
    expect(staggerDelayMs(4)).toBe(220);
    expect(staggerDelayMs(50)).toBe(520);
  });

  it('reduce 步长与封顶都更小', () => {
    expect(staggerDelayMs(4, true)).toBe(100);
    expect(staggerDelayMs(50, true)).toBe(240);
    expect(staggerDelayMs(-1)).toBe(0);
  });

  it('弹入起始态：reduce 位移更小、时长更短但仍有动画', () => {
    const normal = staggerItemMotion(false);
    const reduced = staggerItemMotion(true);
    expect(normal).toEqual({ y: 14, scale: 0.96, durationMs: 380 });
    expect(reduced.y).toBeGreaterThan(0);
    expect(reduced.y).toBeLessThan(normal.y);
    expect(reduced.scale).toBeGreaterThan(normal.scale);
    expect(reduced.scale).toBeLessThan(1);
    expect(reduced.durationMs).toBeLessThan(normal.durationMs);
  });
});

describe('groupMenuByCategory / 错落序号（250 分组菜单）', () => {
  const items = [
    { id: 'a', category: '社区' },
    { id: 'b', category: '互动' },
    { id: 'c', category: '社区' },
    { id: 'd', category: '音乐' },
    { id: 'e', category: '互动' },
  ];

  it('按首次出现顺序分组，组内保序、不丢项', () => {
    const groups = groupMenuByCategory(items);
    expect(groups.map(g => g.category)).toEqual(['社区', '互动', '音乐']);
    expect(groups[0].items.map(i => i.id)).toEqual(['a', 'c']);
    expect(groups[1].items.map(i => i.id)).toEqual(['b', 'e']);
    expect(groups.flatMap(g => g.items)).toHaveLength(items.length);
  });

  it('空输入返回空分组', () => {
    expect(groupMenuByCategory([])).toEqual([]);
  });

  it('组头与条目构成一条连续序号', () => {
    const sizes = [2, 2, 1];
    expect(menuGroupSequenceIndex(0, sizes)).toBe(0);
    expect(menuSequenceIndex(0, 0, sizes)).toBe(1);
    expect(menuSequenceIndex(0, 1, sizes)).toBe(2);
    expect(menuGroupSequenceIndex(1, sizes)).toBe(3);
    expect(menuSequenceIndex(1, 0, sizes)).toBe(4);
    expect(menuGroupSequenceIndex(2, sizes)).toBe(6);
    expect(menuSequenceIndex(2, 0, sizes)).toBe(7);
  });
});

describe('bubbleLayout / bubbleMainLabel（235 气泡展开）', () => {
  it('中间气泡最高、两端最低（浅弧）', () => {
    const ys = [0, 1, 2, 3, 4, 5].map(i => bubbleLayout(i, 6).y);
    expect(ys[2]).toBeLessThanOrEqual(ys[0]);
    expect(ys[3]).toBeLessThanOrEqual(ys[5]);
    expect(Math.min(...ys)).toBeLessThan(0);
    expect(ys[0]).toBe(ys[5]);
  });

  it('延迟逐个递增，起始缩放小于 1', () => {
    expect(bubbleLayout(0, 6).delayMs).toBe(0);
    expect(bubbleLayout(3, 6).delayMs).toBe(135);
    expect(bubbleLayout(0, 6).fromScale).toBe(0.3);
  });

  it('reduce 弧度更浅、延迟更短、起始缩放更接近 1', () => {
    const normal = bubbleLayout(2, 6);
    const reduced = bubbleLayout(2, 6, true);
    expect(Math.abs(reduced.y)).toBeLessThan(Math.abs(normal.y));
    expect(reduced.delayMs).toBeLessThan(normal.delayMs);
    expect(reduced.fromScale).toBeGreaterThan(normal.fromScale);
    expect(reduced.fromScale).toBeLessThan(1);
  });

  it('单个气泡与越界序号不崩', () => {
    expect(bubbleLayout(0, 1).y).toBe(-14);
    expect(bubbleLayout(9, 3)).toEqual(bubbleLayout(2, 3));
    expect(bubbleLayout(-1, 3)).toEqual(bubbleLayout(0, 3));
  });

  it('主气泡无障碍名随开关切换', () => {
    expect(bubbleMainLabel(false)).toBe('展开快捷气泡');
    expect(bubbleMainLabel(true)).toBe('收起快捷气泡');
  });
});
