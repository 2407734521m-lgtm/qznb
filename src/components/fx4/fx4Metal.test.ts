import { describe, expect, it } from 'vitest';
import {
  BEAM_COUNT,
  BEAM_COUNT_REDUCED,
  BEAM_PARTICLE_COUNT,
  BEAM_PARTICLE_LIFE_MS,
  FX4_BEAMS_MAX_FPS,
  FX4_CANVAS_MAX_DPR,
  FX4_CANVAS_MAX_WIDTH,
  FX4_MOLTEN_MAX_FPS,
  MOLTEN_BAND_HEIGHT_PX,
  MOLTEN_BLOB_COUNT,
  PAINT_MAX_POINTS,
  PAINT_STROKE_LIFE_MS,
  autoSheenPosition,
  beamHeadPoint,
  beamProgress,
  beamSpecs,
  beamVisible,
  burstParticleState,
  burstParticleVelocity,
  cappedCanvasSize,
  cappedDpr,
  interpolatePaintPoints,
  isPaintDrag,
  metallicStops,
  moltenBaseStops,
  moltenBlobs,
  moltenWaveY,
  paintBrushRadius,
  paintPointStrength,
  prunePaintPoints,
  seededUnit,
  shouldRenderFrame,
  type PaintPoint,
} from './fx4MetalHelpers';

describe('封顶口径（宽 720 / DPR 1.5 / 帧率门控）', () => {
  it('DPR 封顶 1.5，非法回 1', () => {
    expect(cappedDpr(3)).toBe(FX4_CANVAS_MAX_DPR);
    expect(cappedDpr(1.25)).toBe(1.25);
    expect(cappedDpr(0)).toBe(1);
    expect(cappedDpr(Number.NaN)).toBe(1);
  });

  it('canvas 宽封顶 720 并按比例压高', () => {
    const wide = cappedCanvasSize(1440, 280, 2);
    expect(wide.width).toBe(Math.round(FX4_CANVAS_MAX_WIDTH * FX4_CANVAS_MAX_DPR));
    expect(wide.height).toBe(Math.round(140 * FX4_CANVAS_MAX_DPR));
    expect(wide.scale).toBeCloseTo(wide.width / 1440);
    const normal = cappedCanvasSize(360, 140, 3);
    expect(normal.width).toBe(540);
    expect(normal.height).toBe(210);
    expect(cappedCanvasSize(0, -5).width).toBeGreaterThanOrEqual(1);
  });

  it('帧率门控：30fps 需间隔 ≥33.3ms，24fps ≥41.7ms', () => {
    expect(shouldRenderFrame(1000, 1030, FX4_BEAMS_MAX_FPS)).toBe(false);
    expect(shouldRenderFrame(1000, 1034, FX4_BEAMS_MAX_FPS)).toBe(true);
    expect(shouldRenderFrame(1000, 1040, FX4_MOLTEN_MAX_FPS)).toBe(false);
    expect(shouldRenderFrame(1000, 1042, FX4_MOLTEN_MAX_FPS)).toBe(true);
    expect(shouldRenderFrame(0, 500, FX4_BEAMS_MAX_FPS)).toBe(true);
    expect(shouldRenderFrame(1000, Number.NaN, FX4_BEAMS_MAX_FPS)).toBe(false);
  });

  it('seededUnit 确定性且在 0..1', () => {
    expect(seededUnit(7)).toBe(seededUnit(7));
    for (let s = 0; s < 40; s += 1) {
      const v = seededUnit(s);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('352 碰撞光束几何与时序', () => {
  it('光束排布确定性，减弱动效更少更慢更淡', () => {
    const specs = beamSpecs(false);
    expect(specs).toHaveLength(BEAM_COUNT);
    expect(beamSpecs(false)).toEqual(specs);
    const reduced = beamSpecs(true);
    expect(reduced).toHaveLength(BEAM_COUNT_REDUCED);
    expect(reduced[0].durationMs).toBeGreaterThan(specs[0].durationMs);
    expect(reduced[0].opacity).toBeLessThan(specs[0].opacity);
    expect(specs.filter(spec => spec.tone === 'berry')).toHaveLength(1);
    for (const spec of specs) {
      expect(spec.startXPct).toBeGreaterThanOrEqual(0);
      expect(spec.startXPct).toBeLessThanOrEqual(100);
      expect(spec.angleDeg).toBeGreaterThan(0);
      expect(spec.opacity).toBeGreaterThan(0);
      expect(spec.opacity).toBeLessThanOrEqual(1);
    }
  });

  it('beamProgress 下落推进、触底为 1、停顿期隐藏本体、循环重置', () => {
    const spec = beamSpecs(false)[0];
    expect(beamProgress(spec, spec.delayMs)).toBe(0);
    expect(beamProgress(spec, spec.delayMs + spec.durationMs)).toBe(1);
    expect(beamProgress(spec, spec.delayMs + spec.durationMs / 2)).toBeCloseTo(0.5);
    expect(beamVisible(spec, spec.delayMs + spec.durationMs / 2)).toBe(true);
    expect(beamVisible(spec, spec.delayMs + spec.durationMs + 450)).toBe(false);
    const cycle = spec.durationMs + 900;
    expect(beamProgress(spec, spec.delayMs + cycle + spec.durationMs / 2)).toBeCloseTo(0.5);
    expect(beamProgress(spec, Number.NaN)).toBe(0);
  });

  it('beamHeadPoint 斜射触底：y 到底、x 向右漂移、hit 标记', () => {
    const spec = beamSpecs(false)[1];
    const top = beamHeadPoint(spec, 0, 400, 200);
    const bottom = beamHeadPoint(spec, 1, 400, 200);
    expect(top.y).toBe(0);
    expect(top.hit).toBe(false);
    expect(bottom.y).toBe(200);
    expect(bottom.hit).toBe(true);
    expect(bottom.x).toBeGreaterThan(top.x);
    expect(bottom.x - top.x).toBeCloseTo(Math.tan((spec.angleDeg * Math.PI) / 180) * 200);
  });

  it('碰撞粒子向上溅开、重力下坠、寿命外消失', () => {
    for (let i = 0; i < BEAM_PARTICLE_COUNT; i += 1) {
      const v = burstParticleVelocity(i, 3, false);
      expect(v.vy).toBeLessThan(0);
    }
    const v = burstParticleVelocity(4, 1, false);
    const early = burstParticleState({ x: 100, y: 200 }, v, 60, false);
    const late = burstParticleState({ x: 100, y: 200 }, v, 600, false);
    expect(early).not.toBeNull();
    expect(late).not.toBeNull();
    // 先向上溅（y 变小），且重力使 y 高于无重力直线外推（下坠拉回）
    expect(early!.y).toBeLessThan(200);
    expect(late!.y).toBeGreaterThan(200 + v.vy * 600);
    expect(late!.x).toBeCloseTo(100 + v.vx * 600);
    expect(late!.opacity).toBeLessThan(early!.opacity);
    expect(burstParticleState({ x: 0, y: 0 }, v, BEAM_PARTICLE_LIFE_MS + 1)).toBeNull();
    expect(burstParticleState({ x: 0, y: 0 }, v, -1)).toBeNull();
  });
});

describe('211 金属漆涂抹', () => {
  it('插值补点：长距离补齐、短距离只回终点、非法回空', () => {
    const from: PaintPoint = { x: 0, y: 0, t: 0 };
    const to: PaintPoint = { x: 100, y: 0, t: 100 };
    const points = interpolatePaintPoints(from, to, 26);
    expect(points.length).toBeGreaterThan(3);
    expect(points[points.length - 1]).toEqual(to);
    expect(interpolatePaintPoints(from, { x: 5, y: 0, t: 10 }, 26)).toHaveLength(1);
    expect(interpolatePaintPoints(from, { x: Number.NaN, y: 0, t: 10 }, 26)).toEqual([]);
  });

  it('光泽强度随年龄衰减、过期为 0', () => {
    expect(paintPointStrength(1000, 1000)).toBe(1);
    expect(paintPointStrength(1000, 1000 + PAINT_STROKE_LIFE_MS)).toBe(0);
    const mid = paintPointStrength(0, PAINT_STROKE_LIFE_MS / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(paintPointStrength(0, 100)).toBeGreaterThan(paintPointStrength(0, 4000));
  });

  it('修剪点列：丢过期并封顶保新', () => {
    const points: PaintPoint[] = Array.from({ length: PAINT_MAX_POINTS + 40 }, (_, i) => ({
      x: i, y: 0, t: 10000 + i,
    }));
    points.unshift({ x: -1, y: 0, t: 0 });
    const pruned = prunePaintPoints(points, 10000 + PAINT_MAX_POINTS + 40);
    expect(pruned).toHaveLength(PAINT_MAX_POINTS);
    expect(pruned[pruned.length - 1].x).toBe(PAINT_MAX_POINTS + 39);
  });

  it('自动光泽往返流动：起止同位、中途到对侧，减弱动效更慢', () => {
    expect(autoSheenPosition(0)).toBeCloseTo(0);
    expect(autoSheenPosition(3500)).toBeCloseTo(1);
    expect(autoSheenPosition(7000)).toBeCloseTo(0);
    expect(autoSheenPosition(3500, true)).toBeLessThan(1);
    expect(autoSheenPosition(5500, true)).toBeCloseTo(1);
  });

  it('金属色标随强度增亮、末端透明', () => {
    const weak = metallicStops(0);
    const strong = metallicStops(1);
    expect(weak).toHaveLength(4);
    expect(strong[0].color).not.toBe(weak[0].color);
    expect(strong[3].color).toContain(', 0)');
    expect(paintBrushRadius(false)).toBeGreaterThan(paintBrushRadius(true));
  });

  it('涂抹拖动阈值：小位移算点按、大位移算涂抹', () => {
    expect(isPaintDrag(4)).toBe(false);
    expect(isPaintDrag(24)).toBe(true);
    expect(isPaintDrag(Number.NaN)).toBe(false);
  });
});

describe('293 熔融金属', () => {
  it('团块数量与坐标范围合法，随时间游走', () => {
    const a = moltenBlobs(0, false);
    const b = moltenBlobs(4000, false);
    expect(a).toHaveLength(MOLTEN_BLOB_COUNT);
    expect(b[0].x).not.toBeCloseTo(a[0].x);
    for (const blob of [...a, ...b]) {
      expect(blob.x).toBeGreaterThanOrEqual(0);
      expect(blob.x).toBeLessThanOrEqual(1);
      expect(blob.y).toBeGreaterThanOrEqual(0);
      expect(blob.y).toBeLessThanOrEqual(1);
      expect(blob.r).toBeGreaterThan(0);
    }
    const reduced = moltenBlobs(4000, true);
    expect(Math.abs(reduced[0].x - moltenBlobs(0, true)[0].x))
      .toBeLessThan(Math.abs(b[0].x - a[0].x) + 0.2);
  });

  it('底色呼吸两档不同，波浪边在带内且随时间动', () => {
    expect(moltenBaseStops(0)[1].color).not.toBe(moltenBaseStops(2200)[1].color);
    for (const t of [0, 1500, 6000]) {
      for (let x = 0; x <= 1; x += 0.1) {
        const y = moltenWaveY(x, t, false);
        expect(y).toBeGreaterThan(0.6);
        expect(y).toBeLessThanOrEqual(1.05);
      }
    }
    expect(moltenWaveY(0.3, 0)).not.toBeCloseTo(moltenWaveY(0.3, 900));
    expect(MOLTEN_BAND_HEIGHT_PX).toBe(140);
  });
});
