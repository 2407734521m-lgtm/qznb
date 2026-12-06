import { describe, expect, it } from 'vitest';
import {
  MARQUEE3D_COLUMNS,
  MARQUEE3D_COPY_SIZE,
  MARQUEE3D_MAX_RENDERED,
  MARQUEE3D_MAX_UNIQUE,
  buildMarqueeColumns,
  interactiveButtonMotion,
  marqueeColumnDuration,
  marqueeRenderedCount,
  marqueeTilt,
  pickMarqueeMembers,
  type MarqueeMember,
} from './fx3FinaleHelpers';

function members(count: number): MarqueeMember[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `m${i + 1}`,
    name: `成员${i + 1}`,
    avatarUrl: null,
  }));
}

describe('pickMarqueeMembers（157 候选挑选）', () => {
  it('丢弃空 id / 空名字，按 id 去重保留首次出现', () => {
    const picked = pickMarqueeMembers([
      { id: 'a', name: '阿甲' },
      { id: '  ', name: '无名' },
      { id: 'b', name: '   ' },
      { id: 'a', name: '阿甲二号' },
      { id: 'c', name: '阿丙', avatarUrl: 'https://example.test/c.png' },
    ]);
    expect(picked.map(m => m.id)).toEqual(['a', 'c']);
    expect(picked[0].name).toBe('阿甲');
    expect(picked[0].avatarUrl).toBeNull();
    expect(picked[1].avatarUrl).toBe('https://example.test/c.png');
  });

  it('最多取 12 位，max 参数异常时回落上限', () => {
    expect(pickMarqueeMembers(members(30))).toHaveLength(MARQUEE3D_MAX_UNIQUE);
    expect(pickMarqueeMembers(members(30), 5)).toHaveLength(5);
    expect(pickMarqueeMembers(members(30), 999)).toHaveLength(MARQUEE3D_MAX_UNIQUE);
    expect(pickMarqueeMembers(members(30), Number.NaN)).toHaveLength(MARQUEE3D_MAX_UNIQUE);
    expect(pickMarqueeMembers(members(30), 0)).toHaveLength(0);
    expect(pickMarqueeMembers([])).toHaveLength(0);
  });
});

describe('buildMarqueeColumns（157 三列排布）', () => {
  it('12 位成员正好分满 3 列 × 4 张，渲染总数封顶 24', () => {
    const columns = buildMarqueeColumns(members(12));
    expect(columns).toHaveLength(MARQUEE3D_COLUMNS);
    columns.forEach(column => expect(column).toHaveLength(MARQUEE3D_COPY_SIZE));
    expect(marqueeRenderedCount(columns)).toBe(MARQUEE3D_MAX_RENDERED);
    expect(marqueeRenderedCount(columns)).toBeLessThanOrEqual(24);
    // 轮流分列：第 0 列拿第 1、4、7、10 位
    expect(columns[0].map(m => m.id)).toEqual(['m1', 'm4', 'm7', 'm10']);
    expect(columns[1].map(m => m.id)).toEqual(['m2', 'm5', 'm8', 'm11']);
    expect(columns[2].map(m => m.id)).toEqual(['m3', 'm6', 'm9', 'm12']);
  });

  it('成员不足 4 张一列时按本列顺序循环补齐单元', () => {
    const columns = buildMarqueeColumns(members(7));
    expect(columns).toHaveLength(3);
    // 第 0 列 3 位补到 4 张：m1、m4、m7、m1
    expect(columns[0].map(m => m.id)).toEqual(['m1', 'm4', 'm7', 'm1']);
    // 第 2 列 2 位补到 4 张：m3、m6、m3、m6
    expect(columns[2].map(m => m.id)).toEqual(['m3', 'm6', 'm3', 'm6']);
    expect(marqueeRenderedCount(columns)).toBeLessThanOrEqual(24);
  });

  it('少于 6 位不重复成员时整块隐藏（空数组）', () => {
    expect(buildMarqueeColumns(members(5))).toEqual([]);
    expect(buildMarqueeColumns(members(6))).toHaveLength(3);
    expect(buildMarqueeColumns([])).toEqual([]);
    // 去重后不足 6 位同样隐藏
    const dupes = [...members(4), ...members(4)];
    expect(buildMarqueeColumns(dupes)).toEqual([]);
  });

  it('超过 12 位只取前 12 位，渲染总数不超上限', () => {
    const columns = buildMarqueeColumns(members(50));
    expect(marqueeRenderedCount(columns)).toBe(MARQUEE3D_MAX_RENDERED);
  });
});

describe('marqueeColumnDuration / marqueeTilt（157 速度与倾角）', () => {
  it('三列速度错开，reduced-motion 放慢但不停摆', () => {
    expect(marqueeColumnDuration(0, false)).toBe(40);
    expect(marqueeColumnDuration(1, false)).toBe(48);
    expect(marqueeColumnDuration(2, false)).toBe(44);
    expect(marqueeColumnDuration(3, false)).toBe(40);
    const reduced = marqueeColumnDuration(0, true);
    expect(reduced).toBeGreaterThan(marqueeColumnDuration(0, false));
    expect(Number.isFinite(reduced)).toBe(true);
  });

  it('下标异常回落第 0 列速度', () => {
    expect(marqueeColumnDuration(Number.NaN, false)).toBe(40);
    expect(marqueeColumnDuration(-1, false)).toBe(48);
  });

  it('reduced-motion 倾角减小但保留倾斜', () => {
    const full = marqueeTilt(false);
    const reduced = marqueeTilt(true);
    expect(reduced.rotateX).toBeGreaterThan(0);
    expect(reduced.rotateX).toBeLessThan(full.rotateX);
    expect(Math.abs(reduced.rotateZ)).toBeGreaterThan(0);
    expect(Math.abs(reduced.rotateZ)).toBeLessThan(Math.abs(full.rotateZ));
    expect(reduced.scale).toBeGreaterThan(1);
    expect(reduced.scale).toBeLessThan(full.scale);
  });
});

describe('interactiveButtonMotion（173 互动按钮参数）', () => {
  it('完整档：展开 / 位移 / 箭头 / 按压缩放齐全', () => {
    const motion = interactiveButtonMotion(false);
    expect(motion.durationMs).toBeGreaterThan(0);
    expect(motion.labelShiftPx).toBeGreaterThan(0);
    expect(motion.arrowShiftPx).toBeGreaterThan(0);
    expect(motion.activeScale).toBeLessThan(1);
    expect(motion.activeScale).toBeGreaterThan(0.9);
    expect(motion.fillScale).toBeGreaterThan(10);
  });

  it('reduced-motion 只减弱幅度与时长，不取消动画', () => {
    const full = interactiveButtonMotion(false);
    const reduced = interactiveButtonMotion(true);
    expect(reduced.durationMs).toBeGreaterThan(0);
    expect(reduced.durationMs).toBeLessThan(full.durationMs);
    expect(reduced.labelShiftPx).toBeGreaterThan(0);
    expect(reduced.labelShiftPx).toBeLessThan(full.labelShiftPx);
    expect(reduced.arrowShiftPx).toBeGreaterThan(0);
    expect(reduced.arrowShiftPx).toBeLessThan(full.arrowShiftPx);
    expect(reduced.activeScale).toBeLessThan(1);
    expect(reduced.activeScale).toBeGreaterThan(full.activeScale);
    // 展开倍数不变：减弱动效下背景仍要盖满按钮
    expect(reduced.fillScale).toBe(full.fillScale);
  });
});
