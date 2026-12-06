import { describe, expect, it } from 'vitest';
import {
  DIGIT_WHEEL_DURATION_MS,
  DIGIT_WHEEL_DURATION_REDUCED_MS,
  DIGIT_WHEEL_MAX_DELAY_MS,
  SLIDING_DIGIT_DURATION_MS,
  SLIDING_DIGIT_DURATION_REDUCED_MS,
  TRAIL_DURATION_MS,
  TRAIL_DURATION_REDUCED_MS,
  TRAIL_FAR_LENGTH,
  TRAIL_NEAR_LENGTH,
  animatedNumberLabel,
  countdownDayHour,
  digitColumns,
  digitSlideDirection,
  digitWheelDelayMs,
  digitWheelDurationMs,
  digitWheelOffsetEm,
  formatGroupedCount,
  groupedTokens,
  normalizeCount,
  pickTrailCapsuleId,
  slidingDigitDurationMs,
  slidingDigitOffsetPct,
  splitCountLabel,
  splitDigits,
  trailDurationMs,
  trailHeadPosition,
  trailPhaseDelayMs,
  trailRectGeometry,
  trailSegments,
} from './fx4NumberHelpers';
import { memberCountLabel } from '../fx3/fx3DiscoverHelpers';

describe('normalizeCount / digitColumns（366 计数归一与拆位）', () => {
  it('负数夹 0、非有限回 0、小数四舍五入', () => {
    expect(normalizeCount(-3)).toBe(0);
    expect(normalizeCount(Number.NaN)).toBe(0);
    expect(normalizeCount(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeCount(4.6)).toBe(5);
    expect(normalizeCount(9)).toBe(9);
  });

  it('逐位拆分', () => {
    expect(digitColumns(0)).toEqual([0]);
    expect(digitColumns(9)).toEqual([9]);
    expect(digitColumns(1204)).toEqual([1, 2, 0, 4]);
    expect(digitColumns(-12)).toEqual([0]);
  });
});

describe('formatGroupedCount / groupedTokens（366 分组呈现）', () => {
  it('千分位分组', () => {
    expect(formatGroupedCount(9)).toBe('9');
    expect(formatGroupedCount(1204)).toBe('1,204');
    expect(formatGroupedCount(1234567)).toBe('1,234,567');
  });

  it('令牌区分数字位与分隔符', () => {
    expect(groupedTokens(1204)).toEqual([
      { type: 'digit', digit: 1 },
      { type: 'sep', char: ',' },
      { type: 'digit', digit: 2 },
      { type: 'digit', digit: 0 },
      { type: 'digit', digit: 4 },
    ]);
    expect(groupedTokens(7)).toEqual([{ type: 'digit', digit: 7 }]);
  });

  it('无障碍全文与视觉文本一致', () => {
    expect(animatedNumberLabel(1204, '', ' 位成员')).toBe('1,204 位成员');
    expect(animatedNumberLabel(9)).toBe('9');
  });
});

describe('digitWheel 系列（366 滚轮节奏）', () => {
  it('时长：减弱动效更快但仍滚动', () => {
    expect(digitWheelDurationMs()).toBe(DIGIT_WHEEL_DURATION_MS);
    expect(digitWheelDurationMs(true)).toBe(DIGIT_WHEEL_DURATION_REDUCED_MS);
    expect(DIGIT_WHEEL_DURATION_REDUCED_MS).toBeGreaterThan(0);
    expect(DIGIT_WHEEL_DURATION_REDUCED_MS).toBeLessThan(DIGIT_WHEEL_DURATION_MS);
  });

  it('错峰延迟从左到右递增并封顶', () => {
    expect(digitWheelDelayMs(0)).toBe(0);
    expect(digitWheelDelayMs(1)).toBe(70);
    expect(digitWheelDelayMs(3)).toBe(210);
    expect(digitWheelDelayMs(20)).toBe(DIGIT_WHEEL_MAX_DELAY_MS);
    expect(digitWheelDelayMs(-2)).toBe(0);
    expect(digitWheelDelayMs(Number.NaN)).toBe(0);
  });

  it('减弱动效错峰收小', () => {
    expect(digitWheelDelayMs(2, true)).toBe(50);
    expect(digitWheelDelayMs(2, true)).toBeLessThan(digitWheelDelayMs(2));
  });

  it('滚轮位移按数字上移并夹紧', () => {
    expect(digitWheelOffsetEm(0)).toBe(0);
    expect(digitWheelOffsetEm(7)).toBe(-7);
    expect(digitWheelOffsetEm(12)).toBe(-9);
    expect(digitWheelOffsetEm(Number.NaN)).toBe(0);
  });
});

describe('splitCountLabel（366 发现页成员计数拆分）', () => {
  it('未加载或 0 人回 null（回落纯文本）', () => {
    expect(splitCountLabel(9, 30, false)).toBeNull();
    expect(splitCountLabel(0, 30, true)).toBeNull();
  });

  it('正常人数：数字为真实人数', () => {
    expect(splitCountLabel(9, 30)).toEqual({ value: 9, suffix: ' 位成员' });
    expect(splitCountLabel(29, 30)).toEqual({ value: 29, suffix: ' 位成员' });
  });

  it('达上限：数字只数到上限、后缀带加号', () => {
    expect(splitCountLabel(30, 30)).toEqual({ value: 30, suffix: '+ 位成员' });
    expect(splitCountLabel(45, 30)).toEqual({ value: 30, suffix: '+ 位成员' });
  });

  it('拼回文本与 fx3 memberCountLabel 逐字一致', () => {
    for (const n of [1, 9, 29, 30, 45]) {
      const parts = splitCountLabel(n, 30, true);
      expect(parts).not.toBeNull();
      expect(`${parts!.value}${parts!.suffix}`).toBe(memberCountLabel(n, 30, true));
    }
  });
});

describe('countdownDayHour（367 倒计时口径）', () => {
  it('与胶囊页 countdown 同口径：天与小时向下取整', () => {
    expect(countdownDayHour(3 * 864e5 + 5 * 36e5 + 59 * 6e4)).toEqual({ days: 3, hours: 5 });
    expect(countdownDayHour(23 * 36e5)).toEqual({ days: 0, hours: 23 });
    expect(countdownDayHour(36e5 - 1)).toEqual({ days: 0, hours: 0 });
  });

  it('已到期或非法回 null', () => {
    expect(countdownDayHour(0)).toBeNull();
    expect(countdownDayHour(-1000)).toBeNull();
    expect(countdownDayHour(Number.NaN)).toBeNull();
  });
});

describe('splitDigits / digitSlideDirection（367 拆位与方向）', () => {
  it('拆位与补零', () => {
    expect(splitDigits(5)).toEqual([5]);
    expect(splitDigits(5, 2)).toEqual([0, 5]);
    expect(splitDigits(120, 2)).toEqual([1, 2, 0]);
    expect(splitDigits(7, Number.NaN)).toEqual([7]);
  });

  it('方向随增减：变大滚入、变小落下、不变不动', () => {
    expect(digitSlideDirection(4, 5)).toBe(1);
    expect(digitSlideDirection(5, 4)).toBe(-1);
    expect(digitSlideDirection(5, 5)).toBe(0);
    expect(digitSlideDirection(Number.NaN, 5)).toBe(0);
  });

  it('时长与行程：减弱动效收小但仍滑动', () => {
    expect(slidingDigitDurationMs()).toBe(SLIDING_DIGIT_DURATION_MS);
    expect(slidingDigitDurationMs(true)).toBe(SLIDING_DIGIT_DURATION_REDUCED_MS);
    expect(SLIDING_DIGIT_DURATION_REDUCED_MS).toBeGreaterThan(0);
    expect(slidingDigitOffsetPct()).toBe(100);
    expect(slidingDigitOffsetPct(true)).toBe(45);
    expect(slidingDigitOffsetPct(true)).toBeGreaterThan(0);
  });
});

describe('trailSegments / trailPhaseDelayMs（368 拖尾分段与相位）', () => {
  it('三段由远尾到光点头，落后量递减', () => {
    const segs = trailSegments();
    expect(segs.map(s => s.key)).toEqual(['far', 'near', 'head']);
    expect(segs[0].lag).toBe(TRAIL_FAR_LENGTH);
    expect(segs[1].lag).toBe(TRAIL_NEAR_LENGTH);
    expect(segs[2].lag).toBe(0);
    expect(segs[0].dash).toBe('22 78');
    expect(segs[1].dash).toBe('10 90');
  });

  it('相位：远尾为基准 0，越靠前提前越多', () => {
    const t = TRAIL_DURATION_MS;
    expect(trailPhaseDelayMs(TRAIL_FAR_LENGTH, t)).toBe(0);
    expect(trailPhaseDelayMs(TRAIL_NEAR_LENGTH, t)).toBeCloseTo(-0.12 * t);
    expect(trailPhaseDelayMs(0, t)).toBeCloseTo(-0.22 * t);
    expect(trailPhaseDelayMs(0, t)).toBeLessThan(trailPhaseDelayMs(TRAIL_NEAR_LENGTH, t));
  });

  it('相位输入非法时回落安全值', () => {
    expect(trailPhaseDelayMs(Number.NaN, Number.NaN)).toBeCloseTo(-0.22 * TRAIL_DURATION_MS);
    expect(trailPhaseDelayMs(200, TRAIL_DURATION_MS)).toBeGreaterThan(0);
  });

  it('光点头位置随进度线性推进', () => {
    expect(trailHeadPosition(0)).toBe(0);
    expect(trailHeadPosition(0.5)).toBe(50);
    expect(trailHeadPosition(2)).toBe(100);
    expect(trailHeadPosition(Number.NaN)).toBe(0);
  });

  it('巡游时长：减弱动效放慢但仍巡游', () => {
    expect(trailDurationMs()).toBe(TRAIL_DURATION_MS);
    expect(trailDurationMs(true)).toBe(TRAIL_DURATION_REDUCED_MS);
    expect(TRAIL_DURATION_REDUCED_MS).toBeGreaterThan(TRAIL_DURATION_MS);
  });
});

describe('trailRectGeometry（368 边框矩形）', () => {
  it('内缩半线宽、圆角按宿主', () => {
    expect(trailRectGeometry(340, 120, 16, 2)).toEqual({
      x: 1, y: 1, width: 338, height: 118, rx: 16,
    });
  });

  it('圆角夹进半宽半高', () => {
    expect(trailRectGeometry(100, 40, 999, 2).rx).toBe(19);
    expect(trailRectGeometry(30, 100, 999, 2).rx).toBe(14);
  });

  it('非法输入回落安全几何', () => {
    const g = trailRectGeometry(Number.NaN, Number.NaN, Number.NaN);
    expect(g.width).toBe(0);
    expect(g.height).toBe(0);
    expect(g.rx).toBe(0);
    expect(trailRectGeometry(200, 80, -5).rx).toBe(14);
    expect(trailRectGeometry(200, 80, 0).rx).toBe(0);
  });
});

describe('pickTrailCapsuleId（368 拖尾归属）', () => {
  const today = '2026-12-06';

  it('选开启日期最早的未开启胶囊', () => {
    expect(pickTrailCapsuleId([
      { id: 3, openAt: '2027-01-01' },
      { id: 1, openAt: '2026-12-25' },
      { id: 2, openAt: '2026-12-20' },
    ], today)).toBe(2);
  });

  it('已开启的不参与，同日并列取靠前者', () => {
    expect(pickTrailCapsuleId([
      { id: 1, openAt: '2026-12-01' },
      { id: 2, openAt: '2026-12-06' },
      { id: 3, openAt: '2026-12-25' },
      { id: 4, openAt: '2026-12-25' },
    ], today)).toBe(3);
  });

  it('无未开启胶囊回 null', () => {
    expect(pickTrailCapsuleId([], today)).toBeNull();
    expect(pickTrailCapsuleId([{ id: 1, openAt: '2026-12-01' }], today)).toBeNull();
  });
});
