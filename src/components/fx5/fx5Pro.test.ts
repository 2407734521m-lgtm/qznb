import { describe, expect, it } from 'vitest';
import {
  RING_FRAME_MS,
  RING_FRAME_REDUCED_MS,
  RING_NEARLY_THRESHOLD,
  RING_SWEEP_MS,
  RING_SWEEP_REDUCED_MS,
  TILT_GLARE_MAX_OPACITY,
  TILT_PRO_MAX_DEG,
  TILT_PRO_PERSPECTIVE,
  TILT_PRO_REDUCED_MAX_DEG,
  TILT_YIELD_THRESHOLD_PX,
  clampTiltDeg,
  glareOpacity,
  isEventFull,
  normalizeCapacity,
  parseCapacityInput,
  pickEventCapacity,
  ringAriaText,
  ringDashOffset,
  ringDisplayCount,
  ringEasedProgress,
  ringEndpoint,
  ringFraction,
  ringFrameMs,
  ringGeometry,
  ringPercentText,
  ringState,
  ringStatusText,
  ringSweepMs,
  sheenOffsetPct,
  tiltFromPointer,
  tiltMaxDeg,
  tiltSpring,
  tiltYielded,
} from './fx5ProHelpers';

describe('normalizeCapacity / pickEventCapacity（456 名额归一与回退）', () => {
  it('正整数与数字字符串通过，小数向下取整', () => {
    expect(normalizeCapacity(30)).toBe(30);
    expect(normalizeCapacity('12')).toBe(12);
    expect(normalizeCapacity(8.9)).toBe(8);
  });

  it('空、0、负数、非数字一律回 null（走原数字回退）', () => {
    expect(normalizeCapacity(undefined)).toBeNull();
    expect(normalizeCapacity(null)).toBeNull();
    expect(normalizeCapacity(0)).toBeNull();
    expect(normalizeCapacity(-5)).toBeNull();
    expect(normalizeCapacity('')).toBeNull();
    expect(normalizeCapacity('abc')).toBeNull();
    expect(normalizeCapacity(Number.NaN)).toBeNull();
    expect(normalizeCapacity(Number.POSITIVE_INFINITY)).toBeNull();
    expect(normalizeCapacity(true)).toBeNull();
  });

  it('pickEventCapacity 只读 capacity 字段，缺失回 null', () => {
    expect(pickEventCapacity({ capacity: 20 })).toBe(20);
    expect(pickEventCapacity({})).toBeNull();
    expect(pickEventCapacity(null)).toBeNull();
    expect(pickEventCapacity(undefined)).toBeNull();
  });
});

describe('isEventFull / parseCapacityInput（活动名额满员判定与输入解析）', () => {
  it('有名额且报名数达到或超过名额为满员', () => {
    expect(isEventFull(30, 30)).toBe(true);
    expect(isEventFull(31, 30)).toBe(true);
    expect(isEventFull(29, 30)).toBe(false);
    expect(isEventFull(0, 1)).toBe(false);
  });
  it('名额为空/0/无效 = 不限名额，永不满员', () => {
    expect(isEventFull(999, null)).toBe(false);
    expect(isEventFull(999, undefined)).toBe(false);
    expect(isEventFull(999, 0)).toBe(false);
    expect(isEventFull(999, 'abc')).toBe(false);
  });
  it('报名数异常按 0 处理，不误判满员', () => {
    expect(isEventFull(Number.NaN, 30)).toBe(false);
    expect(isEventFull(-5, 30)).toBe(false);
    expect(isEventFull('30', 30)).toBe(false);
  });
  it('名额输入：空回 null（不限），正整数通过，小数取整', () => {
    expect(parseCapacityInput('')).toBeNull();
    expect(parseCapacityInput('   ')).toBeNull();
    expect(parseCapacityInput('30')).toBe(30);
    expect(parseCapacityInput(' 12 ')).toBe(12);
    expect(parseCapacityInput('8.9')).toBe(8);
  });
  it('名额输入：0/负数/非数字回 undefined（无效，不提交）', () => {
    expect(parseCapacityInput('0')).toBeUndefined();
    expect(parseCapacityInput('-3')).toBeUndefined();
    expect(parseCapacityInput('abc')).toBeUndefined();
    expect(parseCapacityInput('1e999')).toBeUndefined();
  });
});

describe('ringFraction / ringState（456 进度分数与状态）', () => {
  it('正常比例、超员夹 1、负数夹 0', () => {
    expect(ringFraction(15, 30)).toBe(0.5);
    expect(ringFraction(45, 30)).toBe(1);
    expect(ringFraction(-2, 30)).toBe(0);
    expect(ringFraction(0, 30)).toBe(0);
  });

  it('capacity 无效或人数非有限回 0', () => {
    expect(ringFraction(10, null)).toBe(0);
    expect(ringFraction(10, 0)).toBe(0);
    expect(ringFraction(Number.NaN, 30)).toBe(0);
  });

  it('状态分界：80% 起 nearly，满额 full', () => {
    expect(RING_NEARLY_THRESHOLD).toBe(0.8);
    expect(ringState(23, 30)).toBe('open');
    expect(ringState(24, 30)).toBe('nearly');
    expect(ringState(30, 30)).toBe('full');
    expect(ringState(31, 30)).toBe('full');
    expect(ringState(5, null)).toBe('open');
  });
});

describe('ringGeometry / ringDashOffset / ringEndpoint（456 环几何）', () => {
  it('半径与周长按 (尺寸-描边)/2 算', () => {
    const g = ringGeometry(64, 6);
    expect(g.radius).toBe(29);
    expect(g.center).toBe(32);
    expect(g.circumference).toBeCloseTo(2 * Math.PI * 29, 6);
  });

  it('尺寸与描边异常夹到可用值', () => {
    const tiny = ringGeometry(4, 99);
    expect(tiny.radius).toBeGreaterThan(0);
    expect(tiny.circumference).toBeGreaterThan(0);
    const nan = ringGeometry(Number.NaN, Number.NaN);
    expect(nan.radius).toBeGreaterThan(0);
  });

  it('dashoffset：0 分数全长、满分数 0、越界夹紧', () => {
    const c = 100;
    expect(ringDashOffset(0, c)).toBe(100);
    expect(ringDashOffset(0.25, c)).toBe(75);
    expect(ringDashOffset(1, c)).toBe(0);
    expect(ringDashOffset(2, c)).toBe(0);
    expect(ringDashOffset(-1, c)).toBe(100);
    expect(ringDashOffset(0.5, Number.NaN)).toBe(0);
  });

  it('端点光点：12 点起顺时针，四分点位置正确', () => {
    const g = ringGeometry(64, 6);
    const top = ringEndpoint(0, g);
    expect(top.x).toBeCloseTo(g.center, 6);
    expect(top.y).toBeCloseTo(g.center - g.radius, 6);
    expect(top.angleDeg).toBe(-90);
    const right = ringEndpoint(0.25, g);
    expect(right.x).toBeCloseTo(g.center + g.radius, 6);
    expect(right.y).toBeCloseTo(g.center, 6);
    const bottom = ringEndpoint(0.5, g);
    expect(bottom.y).toBeCloseTo(g.center + g.radius, 6);
    const full = ringEndpoint(1, g);
    expect(full.x).toBeCloseTo(top.x, 6);
    expect(full.y).toBeCloseTo(top.y, 6);
    expect(ringEndpoint(2, g).angleDeg).toBe(270);
  });
});

describe('ringSweepMs / ringFrameMs / ringEasedProgress / ringDisplayCount（456 时序）', () => {
  it('减弱动效更快但仍扫过；帧间隔均 ≤30fps 上限', () => {
    expect(ringSweepMs(false)).toBe(RING_SWEEP_MS);
    expect(ringSweepMs(true)).toBe(RING_SWEEP_REDUCED_MS);
    expect(RING_SWEEP_REDUCED_MS).toBeLessThan(RING_SWEEP_MS);
    expect(RING_SWEEP_REDUCED_MS).toBeGreaterThan(0);
    expect(ringFrameMs(false)).toBe(RING_FRAME_MS);
    expect(ringFrameMs(true)).toBe(RING_FRAME_REDUCED_MS);
    expect(1000 / RING_FRAME_MS).toBeLessThanOrEqual(30);
    expect(1000 / RING_FRAME_REDUCED_MS).toBeLessThanOrEqual(30);
  });

  it('缓动端点精确、单调递增、越界夹紧', () => {
    expect(ringEasedProgress(0)).toBe(0);
    expect(ringEasedProgress(1)).toBe(1);
    expect(ringEasedProgress(0.5)).toBeCloseTo(0.875, 6);
    expect(ringEasedProgress(-1)).toBe(0);
    expect(ringEasedProgress(2)).toBe(1);
    expect(ringEasedProgress(0.3)).toBeLessThan(ringEasedProgress(0.6));
  });

  it('滚动数字端点落终值、中途取整、反向滚动也对', () => {
    expect(ringDisplayCount(0, 0, 30)).toBe(0);
    expect(ringDisplayCount(1, 0, 30)).toBe(30);
    expect(ringDisplayCount(0.5, 0, 30)).toBe(15);
    expect(ringDisplayCount(0.5, 30, 10)).toBe(20);
    expect(ringDisplayCount(2, 0, 30)).toBe(30);
    expect(ringDisplayCount(Number.NaN, 5, 30)).toBe(5);
  });
});

describe('ringPercentText / ringStatusText / ringAriaText（456 文案）', () => {
  it('百分比取整与夹紧', () => {
    expect(ringPercentText(0)).toBe('0%');
    expect(ringPercentText(0.374)).toBe('37%');
    expect(ringPercentText(1)).toBe('100%');
    expect(ringPercentText(2)).toBe('100%');
  });

  it('状态文案：还差 N 人 / 已满员 / 无名额回空串', () => {
    expect(ringStatusText(12, 30)).toBe('还差 18 人');
    expect(ringStatusText(30, 30)).toBe('已满员');
    expect(ringStatusText(35, 30)).toBe('已满员');
    expect(ringStatusText(12, null)).toBe('');
    expect(ringStatusText(12, 0)).toBe('');
  });

  it('读屏文案含人数、名额与状态', () => {
    expect(ringAriaText(12, 30)).toBe('报名进度：已报名 12 人，共 30 个名额，还差 18 人');
    expect(ringAriaText(30, 30)).toContain('已满员');
    expect(ringAriaText(12, null)).toBe('');
  });
});

describe('tiltMaxDeg / clampTiltDeg / tiltFromPointer（403 倾角封顶）', () => {
  it('常态封顶 10°，减弱动效 4° 仍倾斜', () => {
    expect(TILT_PRO_MAX_DEG).toBe(10);
    expect(TILT_PRO_REDUCED_MAX_DEG).toBe(4);
    expect(tiltMaxDeg(false)).toBe(10);
    expect(tiltMaxDeg(true)).toBe(4);
    expect(TILT_PRO_PERSPECTIVE).toBe(1000);
  });

  it('倾角夹紧到 ±封顶', () => {
    expect(clampTiltDeg(20, 10)).toBe(10);
    expect(clampTiltDeg(-20, 10)).toBe(-10);
    expect(clampTiltDeg(3, 10)).toBe(3);
    expect(clampTiltDeg(Number.NaN, 10)).toBe(-10);
    expect(clampTiltDeg(5, 0)).toBe(5);
  });

  it('中心不倾、四角达封顶、方向口径正确', () => {
    expect(tiltFromPointer(0.5, 0.5, 10)).toEqual({ rotateX: 0, rotateY: 0 });
    expect(tiltFromPointer(1, 0.5, 10).rotateY).toBe(10);
    expect(tiltFromPointer(0, 0.5, 10).rotateY).toBe(-10);
    expect(tiltFromPointer(0.5, 0, 10).rotateX).toBe(10);
    expect(tiltFromPointer(0.5, 1, 10).rotateX).toBe(-10);
    expect(tiltFromPointer(0.75, 0.25, 10)).toEqual({ rotateX: 5, rotateY: 5 });
  });

  it('坐标越界先夹 0..1，倾角永不超封顶', () => {
    const t = tiltFromPointer(3, -2, 10);
    expect(t.rotateY).toBe(10);
    expect(t.rotateX).toBe(10);
    const reduced = tiltFromPointer(1, 1, tiltMaxDeg(true));
    expect(Math.abs(reduced.rotateX)).toBeLessThanOrEqual(4);
    expect(Math.abs(reduced.rotateY)).toBeLessThanOrEqual(4);
  });
});

describe('tiltYielded（403 横滑让位）', () => {
  it('阈值内不让位、严格大于阈值才让位', () => {
    expect(TILT_YIELD_THRESHOLD_PX).toBe(14);
    expect(tiltYielded(0)).toBe(false);
    expect(tiltYielded(14)).toBe(false);
    expect(tiltYielded(-14)).toBe(false);
    expect(tiltYielded(15)).toBe(true);
    expect(tiltYielded(-40)).toBe(true);
  });

  it('阈值可调，异常输入不让位', () => {
    expect(tiltYielded(10, 8)).toBe(true);
    expect(tiltYielded(10, 20)).toBe(false);
    expect(tiltYielded(Number.NaN)).toBe(false);
    expect(tiltYielded(30, Number.NaN)).toBe(true);
  });
});

describe('tiltSpring / sheenOffsetPct / glareOpacity（403 回正与镜面）', () => {
  it('减弱动效弹簧更软更慢', () => {
    const normal = tiltSpring(false);
    const reduced = tiltSpring(true);
    expect(normal.stiffness).toBeGreaterThan(reduced.stiffness);
    expect(reduced.mass).toBeGreaterThan(normal.mass);
    expect(reduced.damping).toBeGreaterThan(0);
  });

  it('光带随 rotateY 由 -55% 扫到 +55%，越界夹紧', () => {
    expect(sheenOffsetPct(0, 10)).toBe(0);
    expect(sheenOffsetPct(10, 10)).toBe(55);
    expect(sheenOffsetPct(-10, 10)).toBe(-55);
    expect(sheenOffsetPct(5, 10)).toBe(27.5);
    expect(sheenOffsetPct(99, 10)).toBe(55);
  });

  it('镜面不透明度随倾角增、封顶 0.24', () => {
    expect(glareOpacity(0, 0, 10)).toBe(0);
    expect(glareOpacity(10, 10, 10)).toBeCloseTo(TILT_GLARE_MAX_OPACITY, 6);
    expect(glareOpacity(5, 0, 10)).toBeGreaterThan(0);
    expect(glareOpacity(5, 0, 10)).toBeLessThan(glareOpacity(10, 0, 10));
    expect(glareOpacity(99, 99, 10)).toBeLessThanOrEqual(TILT_GLARE_MAX_OPACITY);
    expect(glareOpacity(Number.NaN, 0, 10)).toBe(0);
  });
});
