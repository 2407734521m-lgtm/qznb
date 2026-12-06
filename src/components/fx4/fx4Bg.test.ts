import { describe, expect, it } from 'vitest';
import {
  BG_LINE_COUNT,
  BG_VIEW_HEIGHT,
  BG_VIEW_WIDTH,
  CRT_CHROMA_MAX,
  CRT_CHROMA_MAX_REDUCED,
  CRT_MAX_DPR,
  CRT_MAX_HEIGHT,
  CRT_MAX_WIDTH,
  SLICED_BAND_HEIGHT_PX,
  SLICED_MAX_DPR,
  SLICED_MAX_HEIGHT,
  SLICED_MAX_WIDTH,
  SLICE_COUNT,
  bgLineDashArray,
  bgLineDashGap,
  bgLineDashLength,
  bgLineDashOffsetEnd,
  bgLineDelayMs,
  bgLineDurationMs,
  bgLineOpacity,
  bgLinePath,
  bgLineStroke,
  bgLineWidth,
  crtCanvasSize,
  crtChromaOffset,
  crtFlicker,
  crtFrameIntervalMs,
  crtGridCounts,
  crtRollBandY,
  crtRollPeriodS,
  crtScanlineAlpha,
  crtTimeScale,
  crtVignette,
  crtWarpParams,
  crtWarpPoint,
  sliceBands,
  sliceMaxOffsetPx,
  sliceOffsetNorm,
  sliceOffsets,
  slicedCanvasSize,
  slicedFrameIntervalMs,
  slicedTimeScale,
  slicedWaveY,
} from './fx4BgHelpers';

describe('crtCanvasSize / crtFrameIntervalMs（292 性能封顶）', () => {
  it('DPR 封顶 1.5 且宽封顶 720', () => {
    expect(crtCanvasSize(800, 1200, 3).width).toBe(CRT_MAX_WIDTH);
    expect(crtCanvasSize(390, 844, 3).width).toBe(Math.round(390 * CRT_MAX_DPR));
    expect(crtCanvasSize(390, 844, 1)).toEqual({ width: 390, height: 844 });
  });

  it('高度按宽高比跟随并封顶 1600，非法尺寸回 1×1', () => {
    expect(crtCanvasSize(390, 4000, 1).height).toBe(CRT_MAX_HEIGHT);
    expect(crtCanvasSize(0, 844, 2)).toEqual({ width: 1, height: 1 });
    expect(crtCanvasSize(Number.NaN, 844, 2)).toEqual({ width: 1, height: 1 });
    expect(crtCanvasSize(390, 844, Number.NaN).width).toBe(390);
  });

  it('帧间隔保证 ≤24fps，减弱动效更慢且场漂移放慢但不停', () => {
    expect(crtFrameIntervalMs(false)).toBeGreaterThanOrEqual(1000 / 24);
    expect(crtFrameIntervalMs(true)).toBeGreaterThan(crtFrameIntervalMs(false));
    expect(crtTimeScale(false)).toBe(1);
    expect(crtTimeScale(true)).toBeLessThan(1);
    expect(crtTimeScale(true)).toBeGreaterThan(0);
  });
});

describe('crtWarpPoint（292 桶形扭曲几何）', () => {
  it('中心点近似不动', () => {
    const center = crtWarpPoint(0.5, 0.5, 0);
    expect(Math.abs(center.x - 0.5)).toBeLessThan(0.01);
    expect(Math.abs(center.y - 0.5)).toBeLessThan(0.01);
  });

  it('四角被向外推（桶形）：扭曲后离中心更远', () => {
    const dist = (p: { x: number; y: number }) => Math.hypot(p.x - 0.5, p.y - 0.5);
    for (const [nx, ny] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      expect(dist(crtWarpPoint(nx, ny, 0))).toBeGreaterThan(dist({ x: nx, y: ny }));
    }
  });

  it('t=0 时水平镜像对称', () => {
    const right = crtWarpPoint(0.8, 0.5, 0);
    const left = crtWarpPoint(0.2, 0.5, 0);
    expect(right.x - 0.5).toBeCloseTo(0.5 - left.x, 10);
    expect(right.y).toBeCloseTo(left.y, 10);
  });

  it('减弱动效扭曲幅度更小但仍有扭曲', () => {
    const maxDisplacement = (reduced: boolean) => {
      let max = 0;
      for (let ny = 0; ny <= 1; ny += 0.1) {
        for (let nx = 0; nx <= 1; nx += 0.1) {
          const p = crtWarpPoint(nx, ny, 2.3, reduced);
          max = Math.max(max, Math.hypot(p.x - nx, p.y - ny));
        }
      }
      return max;
    };
    expect(maxDisplacement(false)).toBeGreaterThan(0.02);
    expect(maxDisplacement(true)).toBeGreaterThan(0.005);
    expect(maxDisplacement(true)).toBeLessThan(maxDisplacement(false));
    expect(crtWarpParams(true).barrel).toBeLessThan(crtWarpParams(false).barrel);
  });

  it('网格随时间晃动：同一位置不同时刻取值不同，非法输入安全', () => {
    expect(crtWarpPoint(0.3, 0.7, 0).x).not.toBeCloseTo(crtWarpPoint(0.3, 0.7, 5).x, 4);
    expect(crtWarpPoint(Number.NaN, 2, Number.NaN)).toEqual(crtWarpPoint(0, 1, 0));
  });
});

describe('crtChromaOffset / crtGridCounts（292 色散与网格密度）', () => {
  it('色散中心为 0、边缘达峰值且左右反号', () => {
    expect(crtChromaOffset(0.5, 0.5)).toBe(0);
    expect(crtChromaOffset(1, 1)).toBeCloseTo(CRT_CHROMA_MAX, 10);
    expect(crtChromaOffset(0, 1)).toBeCloseTo(-CRT_CHROMA_MAX, 10);
    expect(Math.abs(crtChromaOffset(0.75, 0.5))).toBeLessThan(CRT_CHROMA_MAX);
    expect(Math.abs(crtChromaOffset(0.75, 0.5))).toBeGreaterThan(0);
  });

  it('减弱动效色散峰值减半（轻微色散封顶）', () => {
    expect(crtChromaOffset(1, 1, true)).toBeCloseTo(CRT_CHROMA_MAX_REDUCED, 10);
    expect(CRT_CHROMA_MAX_REDUCED).toBeLessThan(CRT_CHROMA_MAX);
    // 720px 宽时峰值约 2.3px：是轻微色散而非故障风
    expect(CRT_CHROMA_MAX * CRT_MAX_WIDTH).toBeLessThan(3);
  });

  it('网格列行有界：宽封顶下描边段数不失控', () => {
    const counts = crtGridCounts(CRT_MAX_WIDTH, CRT_MAX_HEIGHT);
    expect(counts.cols).toBeLessThanOrEqual(24);
    expect(counts.rows).toBeLessThanOrEqual(40);
    expect(counts.cols).toBeGreaterThanOrEqual(6);
    expect(crtGridCounts(390, 844).cols).toBe(9);
    expect(crtGridCounts(0, 0)).toEqual({ cols: 6, rows: 6 });
  });
});

describe('crtRollBandY / crtScanlineAlpha / crtFlicker / crtVignette（292 时序）', () => {
  it('滚动亮带在一个周期内自上而下并无缝循环', () => {
    expect(crtRollBandY(0)).toBeCloseTo(-0.12, 10);
    expect(crtRollBandY(crtRollPeriodS(false) / 2)).toBeCloseTo(0.5, 10);
    expect(crtRollBandY(3)).toBeCloseTo(crtRollBandY(3 + crtRollPeriodS(false)), 10);
    expect(crtRollBandY(1, true)).toBeLessThan(crtRollBandY(1, false));
    expect(crtRollPeriodS(true)).toBeGreaterThan(crtRollPeriodS(false));
  });

  it('扫描线强度在 0..1 内且以 3px 为周期', () => {
    for (let y = 0; y < 60; y += 1) {
      const alpha = crtScanlineAlpha(y);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThanOrEqual(1);
      expect(crtScanlineAlpha(y + 3)).toBeCloseTo(alpha, 10);
    }
    expect(crtScanlineAlpha(0)).toBe(1);
  });

  it('微闪烁永不熄灭，减弱动效下探更浅', () => {
    let minNormal = 1;
    let minReduced = 1;
    for (let t = 0; t < 20; t += 0.37) {
      minNormal = Math.min(minNormal, crtFlicker(t, false));
      minReduced = Math.min(minReduced, crtFlicker(t, true));
      expect(crtFlicker(t, false)).toBeLessThanOrEqual(1);
    }
    expect(minNormal).toBeGreaterThan(0.96);
    expect(minReduced).toBeGreaterThan(minNormal);
  });

  it('暗角中心 0、四角 1、向外单调增', () => {
    expect(crtVignette(0.5, 0.5)).toBe(0);
    expect(crtVignette(0, 0)).toBe(1);
    expect(crtVignette(0.75, 0.5)).toBeGreaterThan(crtVignette(0.6, 0.5));
    expect(crtVignette(0.6, 0.5)).toBeGreaterThan(0);
  });
});

describe('slicedCanvasSize / slicedFrameIntervalMs（298 性能封顶）', () => {
  it('标题带约 120px，画布宽/DPR/高三封顶', () => {
    expect(SLICED_BAND_HEIGHT_PX).toBe(120);
    expect(slicedCanvasSize(800, 120, 3).width).toBe(SLICED_MAX_WIDTH);
    expect(slicedCanvasSize(390, 120, 3).width).toBe(Math.round(390 * SLICED_MAX_DPR));
    expect(slicedCanvasSize(390, 120, 3).height).toBeLessThanOrEqual(SLICED_MAX_HEIGHT);
    expect(slicedCanvasSize(0, 120, 2)).toEqual({ width: 1, height: 1 });
  });

  it('帧间隔保证 ≤30fps，减弱动效更慢且流动放慢但不停', () => {
    expect(slicedFrameIntervalMs(false)).toBeGreaterThanOrEqual(1000 / 30);
    expect(slicedFrameIntervalMs(true)).toBeGreaterThan(slicedFrameIntervalMs(false));
    expect(slicedTimeScale(true)).toBeGreaterThan(0);
    expect(slicedTimeScale(true)).toBeLessThan(slicedTimeScale(false));
  });
});

describe('sliceBands / sliceOffsets（298 切片几何与错位）', () => {
  it('切片严丝合缝覆盖全高：相接、无缝、无重叠', () => {
    const bands = sliceBands(180);
    expect(bands).toHaveLength(SLICE_COUNT);
    expect(bands[0].y0).toBe(0);
    expect(bands[bands.length - 1].y1).toBe(180);
    for (let i = 1; i < bands.length; i += 1) {
      expect(bands[i].y0).toBe(bands[i - 1].y1);
      expect(bands[i].y1).toBeGreaterThan(bands[i].y0);
    }
  });

  it('切片数钳制 1..24，高度非法回空', () => {
    expect(sliceBands(120, 1)).toEqual([{ index: 0, y0: 0, y1: 120 }]);
    expect(sliceBands(120, 99)).toHaveLength(24);
    expect(sliceBands(0)).toEqual([]);
    expect(sliceBands(Number.NaN)).toEqual([]);
  });

  it('错位有界、相邻片不同、随时间流动', () => {
    const offsets = sliceOffsets(1.7);
    expect(offsets).toHaveLength(SLICE_COUNT);
    for (const offset of offsets) {
      expect(offset).toBeGreaterThanOrEqual(-1);
      expect(offset).toBeLessThanOrEqual(1);
    }
    const distinct = new Set(offsets.map(v => Math.round(v * 1000)));
    expect(distinct.size).toBeGreaterThanOrEqual(6);
    expect(sliceOffsetNorm(2, 0)).not.toBeCloseTo(sliceOffsetNorm(2, 3), 3);
  });

  it('减弱动效错位幅度收小但仍错位，最大横移同步收小', () => {
    const peak = (reduced: boolean) => Math.max(
      ...Array.from({ length: 40 }, (_, k) => Math.abs(sliceOffsetNorm(3, k * 0.31, reduced))),
    );
    expect(peak(false)).toBeGreaterThan(0.5);
    expect(peak(true)).toBeGreaterThan(0.1);
    expect(peak(true)).toBeLessThan(peak(false));
    expect(sliceMaxOffsetPx(SLICED_MAX_WIDTH, false)).toBeLessThanOrEqual(22);
    expect(sliceMaxOffsetPx(SLICED_MAX_WIDTH, true)).toBeLessThan(sliceMaxOffsetPx(SLICED_MAX_WIDTH, false));
    expect(sliceMaxOffsetPx(0)).toBe(0);
  });
});

describe('slicedWaveY（298 波浪脊线）', () => {
  it('脊线恒在带内，后层基线更低', () => {
    for (let layer = 0; layer <= 2; layer += 1) {
      for (let x = 0; x <= 1; x += 0.05) {
        const y = slicedWaveY(x, 2.2, false, layer);
        expect(y).toBeGreaterThanOrEqual(0.05);
        expect(y).toBeLessThanOrEqual(0.95);
      }
    }
    expect(slicedWaveY(0.5, 0, false, 2)).toBeGreaterThan(slicedWaveY(0.5, 0, false, 0));
  });

  it('波浪随时间起伏，减弱动效振幅更小但仍起伏', () => {
    const swing = (reduced: boolean) => {
      const values = Array.from({ length: 30 }, (_, k) => slicedWaveY(0.4, k * 0.4, reduced, 0));
      return Math.max(...values) - Math.min(...values);
    };
    expect(swing(false)).toBeGreaterThan(0.08);
    expect(swing(true)).toBeGreaterThan(0.02);
    expect(swing(true)).toBeLessThan(swing(false));
    expect(slicedWaveY(Number.NaN, Number.NaN)).toBe(slicedWaveY(0, 0));
  });
});

describe('bgLinePath（350 线条几何）', () => {
  it('路径自画外左端横贯到画外右端，四段贝塞尔', () => {
    for (let i = 0; i < BG_LINE_COUNT; i += 1) {
      const d = bgLinePath(i);
      expect(d.startsWith('M -60 ')).toBe(true);
      expect(d.endsWith(`${BG_VIEW_WIDTH + 60} ${d.split(' ').pop()}`)).toBe(true);
      expect(d.match(/ C /g)).toHaveLength(4);
    }
  });

  it('路径确定性生成且逐条不同，index 越界钳制', () => {
    expect(bgLinePath(2)).toBe(bgLinePath(2));
    const paths = new Set(Array.from({ length: BG_LINE_COUNT }, (_, i) => bgLinePath(i)));
    expect(paths.size).toBe(BG_LINE_COUNT);
    expect(bgLinePath(-3)).toBe(bgLinePath(0));
    expect(bgLinePath(99)).toBe(bgLinePath(BG_LINE_COUNT - 1));
  });

  it('自定义 viewBox 时端点随宽高缩放，非法尺寸回落默认', () => {
    expect(bgLinePath(0, 500, 300).startsWith('M -60 ')).toBe(true);
    expect(bgLinePath(0, 500, 300)).toContain('560');
    expect(bgLinePath(0, 0, 0)).toBe(bgLinePath(0, BG_VIEW_WIDTH, BG_VIEW_HEIGHT));
  });
});

describe('bgLineDash / bgLineDurationMs（350 流动时序）', () => {
  it('dashoffset 终点恰走完一个段+间隔周期（循环无跳帧）', () => {
    for (let i = 0; i < BG_LINE_COUNT; i += 1) {
      expect(bgLineDashOffsetEnd(i)).toBe(-(bgLineDashLength(i) + bgLineDashGap(i)));
      expect(bgLineDashArray(i)).toBe(`${bgLineDashLength(i)} ${bgLineDashGap(i)}`);
      expect(bgLineDashGap(i)).toBeGreaterThan(bgLineDashLength(i));
    }
  });

  it('时长逐条递增错开，减弱动效放慢 1.8 倍仍流动', () => {
    for (let i = 1; i < BG_LINE_COUNT; i += 1) {
      expect(bgLineDurationMs(i)).toBeGreaterThan(bgLineDurationMs(i - 1));
    }
    expect(bgLineDurationMs(3, true)).toBe(Math.round(bgLineDurationMs(3, false) * 1.8));
    expect(bgLineDurationMs(0, true)).toBeGreaterThan(bgLineDurationMs(0, false));
  });

  it('负延迟落在 (-duration, 0] 且逐条相位不同', () => {
    const delays = Array.from({ length: BG_LINE_COUNT }, (_, i) => bgLineDelayMs(i));
    delays.forEach((delay, i) => {
      expect(delay).toBeLessThanOrEqual(0);
      expect(delay).toBeGreaterThan(-bgLineDurationMs(i));
    });
    expect(new Set(delays).size).toBe(BG_LINE_COUNT);
    expect(bgLineDelayMs(0)).toBe(0);
  });
});

describe('bgLineStroke / bgLineOpacity / bgLineWidth（350 配色克制）', () => {
  it('仅一条莓红线，其余冷蓝灰', () => {
    const strokes = Array.from({ length: BG_LINE_COUNT }, (_, i) => bgLineStroke(i));
    expect(strokes.filter(s => s === '#B44355')).toHaveLength(1);
    expect(bgLineStroke(3)).toBe('#B44355');
  });

  it('不透明度压在 0.3..0.55 不抢正文，莓红线略粗', () => {
    for (let i = 0; i < BG_LINE_COUNT; i += 1) {
      expect(bgLineOpacity(i)).toBeGreaterThanOrEqual(0.3);
      expect(bgLineOpacity(i)).toBeLessThanOrEqual(0.55);
      expect(bgLineWidth(i)).toBeGreaterThan(0);
    }
    expect(bgLineWidth(3)).toBeGreaterThan(bgLineWidth(0));
  });
});
