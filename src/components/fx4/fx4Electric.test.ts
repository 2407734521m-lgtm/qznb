import { describe, expect, it } from 'vitest';
import {
  ELECTRIC_DURATION_MS,
  ELECTRIC_DURATION_REDUCED_MS,
  LOGO_SLICES,
  LOGO_SWEEP_PERIOD_MS,
  LOGO_SWEEP_PERIOD_REDUCED_MS,
  SPARK_CYCLE_MS,
  SPARK_CYCLE_REDUCED_MS,
  VEIL_MAX_DPR,
  VEIL_MAX_HEIGHT,
  VEIL_MAX_WIDTH,
  bayerThreshold,
  ditherShade,
  electricDurationMs,
  electricPhaseDelayMs,
  electricSegments,
  logoSliceClip,
  logoSliceDelayMs,
  logoSparkDelayMs,
  logoSparks,
  logoSweepPeriodMs,
  pointOnRectPerimeter,
  sparkCycleMs,
  sparkDelayMs,
  sparkFractions,
  veilCanvasSize,
  veilFrameIntervalMs,
  veilSample,
  veilTimeScale,
} from './fx4ElectricHelpers';

describe('electricDurationMs / electricSegments（203 电流分段）', () => {
  it('减弱动效放慢但仍流动', () => {
    expect(electricDurationMs(false)).toBe(ELECTRIC_DURATION_MS);
    expect(electricDurationMs(true)).toBe(ELECTRIC_DURATION_REDUCED_MS);
    expect(ELECTRIC_DURATION_REDUCED_MS).toBeGreaterThan(ELECTRIC_DURATION_MS);
  });

  it('分段：辉光打底 + 三段蓝电荷 + 一段莓红点缀，dash 合计 100', () => {
    const segments = electricSegments();
    expect(segments.map(s => s.key)).toEqual(['glow', 'charge-a', 'charge-b', 'charge-c', 'accent']);
    expect(segments.filter(s => s.tone === 'berry')).toHaveLength(1);
    for (const segment of segments) {
      const [on, off] = segment.dash.split(' ').map(Number);
      expect(on + off).toBeCloseTo(100, 5);
      expect(segment.lag).toBeGreaterThanOrEqual(0);
      expect(segment.lag).toBeLessThan(100);
    }
  });

  it('电荷彼此错开：lag 两两不同', () => {
    const lags = electricSegments().slice(1).map(s => s.lag);
    expect(new Set(lags).size).toBe(lags.length);
  });
});

describe('electricPhaseDelayMs（203 相位延迟）', () => {
  it('lag 0 无延迟，lag 按比例提前', () => {
    expect(electricPhaseDelayMs(0, 7000)).toBe(0);
    expect(electricPhaseDelayMs(50, 7000)).toBe(-3500);
    expect(electricPhaseDelayMs(25, 8000)).toBe(-2000);
  });

  it('非法输入回落安全值', () => {
    expect(electricPhaseDelayMs(Number.NaN, 7000)).toBe(0);
    expect(electricPhaseDelayMs(50, 0)).toBe(-ELECTRIC_DURATION_MS / 2);
    expect(electricPhaseDelayMs(150, 7000)).toBe(-7000);
  });
});

describe('sparkFractions / sparkDelayMs（203 火花）', () => {
  it('火花位置落在周界内且互不重合', () => {
    const fractions = sparkFractions();
    expect(fractions.length).toBeGreaterThanOrEqual(4);
    for (const f of fractions) {
      expect(f).toBeGreaterThan(0);
      expect(f).toBeLessThan(1);
    }
    expect(new Set(fractions).size).toBe(fractions.length);
  });

  it('延迟落在周期内且互不相同，减弱动效周期更长', () => {
    expect(sparkCycleMs(false)).toBe(SPARK_CYCLE_MS);
    expect(sparkCycleMs(true)).toBe(SPARK_CYCLE_REDUCED_MS);
    const delays = sparkFractions().map((_, i) => sparkDelayMs(i, false));
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThan(SPARK_CYCLE_MS);
    }
    expect(new Set(delays).size).toBe(delays.length);
    expect(sparkDelayMs(Number.NaN, false)).toBe(sparkDelayMs(0, false));
  });
});

describe('pointOnRectPerimeter（203 周界坐标）', () => {
  it('四边中点与起点正确（顺时针）', () => {
    // 矩形 (5,5)-(105,55)：宽 100 高 50，周长 300
    expect(pointOnRectPerimeter(110, 60, 5, 0)).toEqual({ x: 5, y: 5 });
    expect(pointOnRectPerimeter(110, 60, 5, 50 / 300)).toEqual({ x: 55, y: 5 });
    expect(pointOnRectPerimeter(110, 60, 5, 125 / 300)).toEqual({ x: 105, y: 30 });
    expect(pointOnRectPerimeter(110, 60, 5, 200 / 300)).toEqual({ x: 55, y: 55 });
    expect(pointOnRectPerimeter(110, 60, 5, 275 / 300)).toEqual({ x: 5, y: 30 });
  });

  it('t 夹进 0..1，退化矩形回左上角', () => {
    expect(pointOnRectPerimeter(110, 60, 5, 2)).toEqual({ x: 5, y: 5 });
    expect(pointOnRectPerimeter(0, 0, 0, 0.5)).toEqual({ x: 0, y: 0 });
    // 宽非法回 0：矩形退化成竖线，周界沿 x=5 上下走，半程在底端
    expect(pointOnRectPerimeter(Number.NaN, 60, 5, 0.5)).toEqual({ x: 5, y: 55 });
  });
});

describe('logoSliceClip / logoSliceDelayMs（302 切片扫过）', () => {
  it('首尾片贴边、中间片按步进裁切', () => {
    expect(logoSliceClip(0)).toBe('inset(0 86.5% 0 0%)');
    expect(logoSliceClip(LOGO_SLICES - 1)).toBe('inset(0 0% 0 86.5%)');
    expect(logoSliceClip(3)).toBe('inset(0 49% 0 36.5%)');
  });

  it('index 越界夹回合法片', () => {
    expect(logoSliceClip(-2)).toBe(logoSliceClip(0));
    expect(logoSliceClip(99)).toBe(logoSliceClip(LOGO_SLICES - 1));
    expect(logoSliceClip(Number.NaN)).toBe(logoSliceClip(0));
  });

  it('接力延迟逐片递增，减弱动效步距更大、周期更长', () => {
    expect(logoSliceDelayMs(0)).toBe(0);
    expect(logoSliceDelayMs(1)).toBeGreaterThan(logoSliceDelayMs(0));
    expect(logoSliceDelayMs(7, true)).toBeGreaterThan(logoSliceDelayMs(7, false));
    // 整趟扫过远短于循环周期：扫完后长时间熄灭
    expect(logoSliceDelayMs(LOGO_SLICES - 1)).toBeLessThan(logoSweepPeriodMs(false) / 4);
    expect(logoSweepPeriodMs(false)).toBe(LOGO_SWEEP_PERIOD_MS);
    expect(logoSweepPeriodMs(true)).toBe(LOGO_SWEEP_PERIOD_REDUCED_MS);
  });
});

describe('logoSparks / logoSparkDelayMs（302 微火花）', () => {
  it('火花贴近字形上下缘', () => {
    const sparks = logoSparks();
    expect(sparks.length).toBeGreaterThanOrEqual(3);
    for (const spark of sparks) {
      expect(spark.leftPct).toBeGreaterThan(0);
      expect(spark.leftPct).toBeLessThan(100);
      expect(Math.abs(spark.topPct - 50)).toBeGreaterThan(40);
    }
  });

  it('火花延迟落在扫过周期内且互不相同', () => {
    const delays = logoSparks().map((_, i) => logoSparkDelayMs(i, false));
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThan(LOGO_SWEEP_PERIOD_MS);
    }
    expect(new Set(delays).size).toBe(delays.length);
  });
});

describe('bayerThreshold / ditherShade（303 有序抖动）', () => {
  it('Bayer 阈值在 0..1 内且 4×4 内互不相同', () => {
    const seen = new Set<number>();
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const t = bayerThreshold(x, y);
        expect(t).toBeGreaterThan(0);
        expect(t).toBeLessThan(1);
        seen.add(t);
      }
    }
    expect(seen.size).toBe(16);
    expect(bayerThreshold(4, 0)).toBe(bayerThreshold(0, 0));
    expect(bayerThreshold(-1, 0)).toBe(bayerThreshold(1, 0));
  });

  it('抖动量化落在色阶上：0 与 1 精确命中', () => {
    expect(ditherShade(0, 0, 0)).toBe(0);
    expect(ditherShade(1, 0, 0)).toBe(1);
    expect(ditherShade(0.5, 0, 0)).toBe(0.5);
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const shade = ditherShade(0.37, x, y);
        expect([0.25, 0.5]).toContain(shade);
      }
    }
  });

  it('中间值在点阵里形成混合色阶（抖动颗粒而非整片同色）', () => {
    const shades = new Set<number>();
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) shades.add(ditherShade(0.37, x, y));
    }
    expect(shades.size).toBe(2);
  });

  it('非法输入安全：非有限回 0，levels 非法回落 5 阶', () => {
    expect(ditherShade(Number.NaN, 0, 0)).toBe(0);
    expect(ditherShade(2, 0, 0)).toBe(1);
    expect(ditherShade(0.5, 0, 0, 1)).toBe(0.5);
  });
});

describe('veilSample（303 连续场）', () => {
  it('强度恒在 0..1，蓝晕峰值高于莓红晕（克制点缀）', () => {
    let bluePeak = 0;
    let berryPeak = 0;
    for (let t = 0; t < 120; t += 7) {
      for (let y = 0; y <= 1; y += 0.1) {
        for (let x = 0; x <= 1; x += 0.1) {
          const sample = veilSample(x, y, t);
          expect(sample.blue).toBeGreaterThanOrEqual(0);
          expect(sample.blue).toBeLessThanOrEqual(1);
          expect(sample.berry).toBeGreaterThanOrEqual(0);
          expect(sample.berry).toBeLessThanOrEqual(1);
          bluePeak = Math.max(bluePeak, sample.blue);
          berryPeak = Math.max(berryPeak, sample.berry);
        }
      }
    }
    expect(bluePeak).toBeGreaterThan(berryPeak);
  });

  it('场随时间漂移：同一位置不同时刻取值不同', () => {
    const a = veilSample(0.26, 0.22, 0);
    const b = veilSample(0.26, 0.22, 40);
    expect(a.blue).not.toBeCloseTo(b.blue, 3);
  });

  it('坐标夹进 0..1，非有限时间回 0 时刻', () => {
    expect(veilSample(-1, 2, Number.NaN)).toEqual(veilSample(0, 1, 0));
  });
});

describe('veilCanvasSize / veilFrameIntervalMs（303 性能封顶）', () => {
  it('DPR 封顶 1.5 且宽封顶 360', () => {
    expect(veilCanvasSize(400, 800, 3).width).toBe(VEIL_MAX_WIDTH);
    expect(veilCanvasSize(200, 400, 3).width).toBe(Math.round(200 * VEIL_MAX_DPR));
    expect(veilCanvasSize(200, 400, 1)).toEqual({ width: 200, height: 400 });
  });

  it('高度按宽高比跟随并封顶，非法尺寸回 1×1', () => {
    expect(veilCanvasSize(360, 3600, 1).height).toBe(VEIL_MAX_HEIGHT);
    expect(veilCanvasSize(0, 800, 2)).toEqual({ width: 1, height: 1 });
    expect(veilCanvasSize(Number.NaN, 800, 2)).toEqual({ width: 1, height: 1 });
  });

  it('帧间隔保证 ≤30fps，减弱动效更慢且漂移放慢', () => {
    expect(veilFrameIntervalMs(false)).toBeGreaterThanOrEqual(1000 / 30);
    expect(veilFrameIntervalMs(true)).toBeGreaterThan(veilFrameIntervalMs(false));
    expect(veilTimeScale(false)).toBe(1);
    expect(veilTimeScale(true)).toBeLessThan(1);
    expect(veilTimeScale(true)).toBeGreaterThan(0);
  });
});
