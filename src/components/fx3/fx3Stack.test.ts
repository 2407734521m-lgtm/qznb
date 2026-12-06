import { describe, expect, it } from 'vitest';
import {
  STACK_DISMISS_OFFSET_PX,
  STACK_DISMISS_VELOCITY,
  isStackImageUrl,
  pickFeaturedPosts,
  reconcileStackOrder,
  rotateStackOrder,
  stackDepthStyle,
  stackDismissDecision,
  stackExcerpt,
  type StackPostLike,
} from './fx3StackHelpers';

const post = (id: number, extra: Partial<StackPostLike> = {}): StackPostLike => ({
  id,
  created_at: `2026-12-0${id}T00:00:00Z`,
  moderation_status: null,
  is_featured: false,
  ...extra,
});

describe('pickFeaturedPosts（精选挑选）', () => {
  it('按点赞数倒序取前 N', () => {
    const posts = [post(1), post(2), post(3), post(4)];
    const likes = { 1: 2, 2: 9, 3: 5, 4: 1 };
    expect(pickFeaturedPosts(posts, likes, { limit: 3 }).map(p => p.id)).toEqual([2, 3, 1]);
  });

  it('只收点赞数大于 0 的帖子，零赞不进精选', () => {
    const posts = [post(1), post(2), post(3)];
    expect(pickFeaturedPosts(posts, { 1: 3, 2: 0, 3: 1 }).map(p => p.id)).toEqual([1, 3]);
  });

  it('已隐藏帖不进精选区', () => {
    const posts = [post(1, { moderation_status: 'hidden' }), post(2), post(3)];
    expect(pickFeaturedPosts(posts, { 1: 99, 2: 4, 3: 2 }).map(p => p.id)).toEqual([2, 3]);
  });

  it('点赞相同时精选标记优先，其次新帖优先', () => {
    const posts = [
      post(1, { created_at: '2026-12-01T00:00:00Z' }),
      post(2, { created_at: '2026-12-03T00:00:00Z' }),
      post(3, { created_at: '2026-12-02T00:00:00Z', is_featured: true }),
    ];
    expect(pickFeaturedPosts(posts, { 1: 5, 2: 5, 3: 5 }).map(p => p.id)).toEqual([3, 2, 1]);
  });

  it('合格条数不足 minCount 时返回空（不渲染卡堆）', () => {
    expect(pickFeaturedPosts([post(1), post(2)], { 1: 7, 2: 0 })).toEqual([]);
    expect(pickFeaturedPosts([], { 1: 7 })).toEqual([]);
    expect(pickFeaturedPosts([post(1), post(2)], { 1: 7, 2: 3 }, { minCount: 3 })).toEqual([]);
  });

  it('默认最多 5 条，缺失点赞记录按 0 处理', () => {
    const posts = [post(1), post(2), post(3), post(4), post(5), post(6), post(7)];
    const likes = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };
    expect(pickFeaturedPosts(posts, likes).map(p => p.id)).toEqual([6, 5, 4, 3, 2]);
  });
});

describe('stackDepthStyle（堆叠层级样式）', () => {
  it('最前卡无错位，后层逐层下移缩小且层级递减', () => {
    expect(stackDepthStyle(0)).toEqual({ y: 0, scale: 1, rotate: 0, opacity: 1, zIndex: 30 });
    const d1 = stackDepthStyle(1);
    const d2 = stackDepthStyle(2);
    expect(d1.y).toBeGreaterThan(0);
    expect(d2.y).toBeGreaterThan(d1.y);
    expect(d1.scale).toBeLessThan(1);
    expect(d2.scale).toBeLessThan(d1.scale);
    expect(d1.zIndex).toBeGreaterThan(d2.zIndex);
    expect(d1.rotate).not.toBe(d2.rotate);
  });

  it('超出可见层数的卡透明（仅作轮换储备）', () => {
    expect(stackDepthStyle(3).opacity).toBe(0);
    expect(stackDepthStyle(4).opacity).toBe(0);
    expect(stackDepthStyle(2).opacity).toBe(1);
  });

  it('reduced-motion 只减弱幅度，不整卡静止', () => {
    const full = stackDepthStyle(1);
    const reduced = stackDepthStyle(1, true);
    expect(reduced.y).toBeGreaterThan(0);
    expect(reduced.y).toBeLessThan(full.y);
    expect(Math.abs(reduced.rotate)).toBeLessThan(Math.abs(full.rotate));
    expect(reduced.scale).toBeGreaterThan(full.scale);
    expect(reduced.opacity).toBe(1);
  });

  it('负层级与非法值按最前卡处理', () => {
    expect(stackDepthStyle(-2).zIndex).toBe(30);
    expect(stackDepthStyle(Number.NaN).scale).toBe(1);
  });
});

describe('stackDismissDecision（抽换判定）', () => {
  it('位移过阈即抽走，方向随位移符号', () => {
    expect(stackDismissDecision(STACK_DISMISS_OFFSET_PX, 0)).toEqual({ dismiss: true, direction: 1 });
    expect(stackDismissDecision(-STACK_DISMISS_OFFSET_PX - 10, 0)).toEqual({ dismiss: true, direction: -1 });
  });

  it('快速轻甩（速度过阈）也抽走，方向取速度符号', () => {
    expect(stackDismissDecision(0, STACK_DISMISS_VELOCITY)).toEqual({ dismiss: true, direction: 1 });
    expect(stackDismissDecision(12, -STACK_DISMISS_VELOCITY - 50).dismiss).toBe(true);
  });

  it('位移与速度都不过阈则回弹（不抽走）', () => {
    expect(stackDismissDecision(40, 120).dismiss).toBe(false);
    expect(stackDismissDecision(0, 0).dismiss).toBe(false);
  });

  it('非法数值按 0 处理，不误抽', () => {
    expect(stackDismissDecision(Number.NaN, Number.NaN).dismiss).toBe(false);
  });
});

describe('rotateStackOrder / reconcileStackOrder（队列轮换）', () => {
  it('抽走的卡移到队尾，其余次序不变', () => {
    expect(rotateStackOrder([1, 2, 3], 1)).toEqual([2, 3, 1]);
    expect(rotateStackOrder([1, 2, 3], 2)).toEqual([1, 3, 2]);
  });

  it('单卡队列与目标缺失时原样返回', () => {
    expect(rotateStackOrder([1], 1)).toEqual([1]);
    expect(rotateStackOrder([1, 2], 9)).toEqual([1, 2]);
  });

  it('与最新精选对齐：保相对次序、新卡追加、掉选移除', () => {
    expect(reconcileStackOrder([2, 3, 1], [1, 2, 4])).toEqual([2, 1, 4]);
    expect(reconcileStackOrder([], [5, 6])).toEqual([5, 6]);
    expect(reconcileStackOrder([1, 2], [])).toEqual([]);
  });
});

describe('stackExcerpt / isStackImageUrl（卡面摘要与缩略）', () => {
  it('折叠空白并截断超长正文', () => {
    expect(stackExcerpt('  今天\n\n天气  不错  ')).toBe('今天 天气 不错');
    expect(stackExcerpt('一二三四五六', 4)).toBe('一二三四…');
    expect(stackExcerpt('短句', 10)).toBe('短句');
  });

  it('空正文返回图片动态占位', () => {
    expect(stackExcerpt('')).toBe('（图片动态）');
    expect(stackExcerpt('   ')).toBe('（图片动态）');
  });

  it('图片扩展名判定忽略查询串，视频与空值不进缩略', () => {
    expect(isStackImageUrl('https://x.test/a.JPG?token=1')).toBe(true);
    expect(isStackImageUrl('https://x.test/a.webp')).toBe(true);
    expect(isStackImageUrl('https://x.test/a.mp4?token=1')).toBe(false);
    expect(isStackImageUrl(null)).toBe(false);
    expect(isStackImageUrl(undefined)).toBe(false);
    expect(isStackImageUrl('')).toBe(false);
  });
});
