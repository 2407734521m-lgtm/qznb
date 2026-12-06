import { describe, expect, it } from 'vitest';
import { auroraIsStatic } from './Aurora';
import { particleCountFor } from './Particles';
import { clampSpot } from './Spotlight';
import { TILT_MAX_DEG, TILT_TOUCH_MAX_DEG } from './TiltCard';

describe('auroraIsStatic（极光静态降级判定）', () => {
  it('reduced-motion 时静态', () => {
    expect(auroraIsStatic({ reducedMotion: true, hardwareConcurrency: 8 })).toBe(true);
  });
  it('省流量 saveData 时静态', () => {
    expect(auroraIsStatic({ reducedMotion: false, hardwareConcurrency: 8, saveData: true })).toBe(true);
  });
  it('低端机（核心 ≤4）静态', () => {
    expect(auroraIsStatic({ reducedMotion: false, hardwareConcurrency: 4 })).toBe(true);
    expect(auroraIsStatic({ reducedMotion: false, hardwareConcurrency: 2 })).toBe(true);
  });
  it('正常设备动态', () => {
    expect(auroraIsStatic({ reducedMotion: false, hardwareConcurrency: 8 })).toBe(false);
    expect(auroraIsStatic({ reducedMotion: false })).toBe(false);
  });
});

describe('particleCountFor（粒子数上限 28）', () => {
  it('390px 手机宽度约 20 个', () => {
    expect(particleCountFor(390)).toBe(20);
  });
  it('宽屏封顶 28', () => {
    expect(particleCountFor(1920)).toBe(28);
    expect(particleCountFor(760)).toBe(28);
  });
  it('窄宽保底 14', () => {
    expect(particleCountFor(100)).toBe(14);
    expect(particleCountFor(0)).toBe(14);
    expect(particleCountFor(Number.NaN)).toBe(14);
  });
});

describe('clampSpot（光晕坐标钳制）', () => {
  it('区间内原样返回', () => {
    expect(clampSpot(120, 390)).toBe(120);
  });
  it('超界钳到边缘', () => {
    expect(clampSpot(-5, 390)).toBe(0);
    expect(clampSpot(999, 390)).toBe(390);
  });
  it('非法输入回 0', () => {
    expect(clampSpot(Number.NaN, 390)).toBe(0);
    expect(clampSpot(10, 0)).toBe(0);
  });
});

describe('倾斜幅度上限（简报 ≤6deg）', () => {
  it('悬停 4deg、触屏 6deg', () => {
    expect(TILT_MAX_DEG).toBeLessThanOrEqual(6);
    expect(TILT_TOUCH_MAX_DEG).toBeLessThanOrEqual(6);
  });
});
