import { describe, expect, it } from 'vitest';
import {
  blobCenter,
  capDpr,
  iridescenceHue,
  iridescencePace,
  iridescenceShouldAnimate,
  IRIDESCENCE_HUES,
} from './Iridescence';
import {
  bumpInfluence,
  capDprWaves,
  waveOffset,
  wavesPace,
  wavesShouldAnimate,
  WAVES_BUMP_LIFE_MS,
} from './Waves';
import {
  capRipples,
  isRippleAlive,
  rippleInfluence,
  ripplePace,
  rippleRadius,
  rippleShouldAnimate,
  rippleStrength,
  RIPPLE_LIFE_MS,
  RIPPLE_MAX_ACTIVE,
} from './RippleGrid';
import {
  warpPace,
  warpShouldAnimate,
  warpStarAlpha,
  warpStarStep,
  warpTrailLength,
  WARP_STAR_COUNT,
  WARP_STAR_COUNT_REDUCED,
} from './WarpBackground';
import {
  columnOffset,
  parallaxProgress,
  parallaxSpeeds,
  splitColumns,
  PARALLAX_SPEEDS,
} from './ParallaxScroll';
import {
  capDprVortex,
  vortexActiveFor,
  vortexPace,
  vortexParticleCount,
  vortexShouldAnimate,
  vortexStep,
  VORTEX_FPS,
  VORTEX_FPS_FOCUSED,
  VORTEX_MAX_PARTICLES,
  VORTEX_MAX_PARTICLES_COARSE,
} from './Vortex';

describe('Iridescence 虹彩薄膜门控与色相', () => {
  it('capDpr 钳制与非法值回退', () => {
    expect(capDpr(3, 1.5)).toBe(1.5);
    expect(capDpr(1.2, 1.5)).toBe(1.2);
    expect(capDpr(Number.NaN, 1.5)).toBe(1);
    expect(capDpr(0, 1.5)).toBe(1);
  });
  it('色相始终落在 0..360 且贴近基色带', () => {
    IRIDESCENCE_HUES.forEach(base => {
      for (let t = 0; t < 120; t += 7) {
        const hue = iridescenceHue(base, t, 1);
        expect(hue).toBeGreaterThanOrEqual(0);
        expect(hue).toBeLessThan(360);
      }
    });
  });
  it('柔光中心不越出画布', () => {
    for (let i = 0; i < IRIDESCENCE_HUES.length; i += 1) {
      for (let t = 0; t < 60; t += 3) {
        const c = blobCenter(i, t, 390, 300, 1);
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x).toBeLessThanOrEqual(390);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeLessThanOrEqual(300);
      }
    }
  });
  it('离屏/切后台/滚动中暂停；reduced 慢速弱动态、触屏降帧', () => {
    expect(iridescenceShouldAnimate({ visible: true, hidden: false, scrolling: false })).toBe(true);
    expect(iridescenceShouldAnimate({ visible: false, hidden: false, scrolling: false })).toBe(false);
    expect(iridescenceShouldAnimate({ visible: true, hidden: true, scrolling: false })).toBe(false);
    expect(iridescenceShouldAnimate({ visible: true, hidden: false, scrolling: true })).toBe(false);
    expect(iridescencePace(true, false).speedScale).toBeLessThan(1);
    expect(iridescencePace(true, false).speedScale).toBeGreaterThan(0);
    expect(iridescencePace(false, true).fps).toBeLessThan(iridescencePace(false, false).fps);
  });
});

describe('Waves 波浪线场', () => {
  it('waveOffset 有界且随时间变化（真动态）', () => {
    const a = waveOffset(100, 0, 2, 1, 1);
    const b = waveOffset(100, 2, 2, 1, 1);
    expect(Math.abs(a)).toBeLessThanOrEqual(12);
    expect(a).not.toBeCloseTo(b, 3);
  });
  it('隆起影响：中心最强、超寿命归零', () => {
    expect(bumpInfluence(0, 0)).toBe(1);
    expect(bumpInfluence(200, 0)).toBeLessThan(0.1);
    expect(bumpInfluence(0, WAVES_BUMP_LIFE_MS)).toBe(0);
    expect(bumpInfluence(0, -5)).toBe(0);
  });
  it('门控与档位：reduced 小幅慢速但不静止', () => {
    expect(wavesShouldAnimate({ visible: true, hidden: false, scrolling: false })).toBe(true);
    expect(wavesShouldAnimate({ visible: true, hidden: false, scrolling: true })).toBe(false);
    expect(capDprWaves(4)).toBe(1.5);
    const reduced = wavesPace(true, false);
    expect(reduced.ampScale).toBeGreaterThan(0);
    expect(reduced.ampScale).toBeLessThan(1);
    expect(reduced.speedScale).toBeGreaterThan(0);
  });
});

describe('RippleGrid 涟漪衰减与并发门控', () => {
  it('半径扩散、强度衰减、存活判定', () => {
    expect(rippleRadius(0)).toBe(0);
    expect(rippleRadius(500)).toBeGreaterThan(rippleRadius(100));
    expect(rippleStrength(0)).toBe(1);
    expect(rippleStrength(RIPPLE_LIFE_MS / 2)).toBeCloseTo(0.5, 5);
    expect(rippleStrength(RIPPLE_LIFE_MS)).toBe(0);
    expect(isRippleAlive(100)).toBe(true);
    expect(isRippleAlive(RIPPLE_LIFE_MS)).toBe(false);
  });
  it('环带影响：环上最强、远离环带弱', () => {
    const age = 400;
    const ring = rippleRadius(age);
    expect(rippleInfluence(ring, age)).toBeGreaterThan(rippleInfluence(ring + 120, age));
    expect(rippleInfluence(ring, RIPPLE_LIFE_MS)).toBe(0);
  });
  it('并发上限丢最旧；无存活涟漪停 rAF（与光束错峰）', () => {
    const many = Array.from({ length: 10 }, (_, i) => i);
    expect(capRipples(many, RIPPLE_MAX_ACTIVE)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(capRipples(many, 0)).toEqual([]);
    expect(rippleShouldAnimate({ visible: true, hidden: false, activeCount: 1 })).toBe(true);
    expect(rippleShouldAnimate({ visible: true, hidden: false, activeCount: 0 })).toBe(false);
    expect(rippleShouldAnimate({ visible: false, hidden: false, activeCount: 2 })).toBe(false);
  });
  it('reduced 弱涟漪：更慢更弱但非零', () => {
    const pace = ripplePace(true);
    expect(pace.speedScale).toBeGreaterThan(0);
    expect(pace.speedScale).toBeLessThan(1);
    expect(pace.ampScale).toBeGreaterThan(0);
  });
});

describe('WarpBackground 星点步进', () => {
  const star = { angle: 1, dist: 100, speed: 80, hue: 348 };
  it('步进外扩、超界重生回中心附近', () => {
    const next = warpStarStep(star, 0.1, 400, 1);
    expect(next.dist).toBeGreaterThan(star.dist);
    const respawned = warpStarStep({ ...star, dist: 399 }, 1, 400, 1);
    expect(respawned.dist).toBeLessThan(20);
  });
  it('透明度与拖尾随距离递增且有界', () => {
    expect(warpStarAlpha(0, 400)).toBeLessThan(warpStarAlpha(400, 400));
    expect(warpStarAlpha(400, 400)).toBeLessThanOrEqual(0.75);
    expect(warpTrailLength(400, 400)).toBeGreaterThan(warpTrailLength(0, 400));
    expect(warpTrailLength(400, 400)).toBeLessThanOrEqual(26);
    expect(warpStarAlpha(10, 0)).toBe(0);
  });
  it('门控与档位：reduced 少星慢速', () => {
    expect(warpShouldAnimate({ visible: true, hidden: false, scrolling: false })).toBe(true);
    expect(warpShouldAnimate({ visible: false, hidden: false, scrolling: false })).toBe(false);
    expect(warpPace(true, false).starCount).toBe(WARP_STAR_COUNT_REDUCED);
    expect(warpPace(false, false).starCount).toBe(WARP_STAR_COUNT);
    expect(warpPace(true, false).speedScale).toBeGreaterThan(0);
  });
});

describe('ParallaxScroll 视差映射', () => {
  it('进度：区块顶在视口底=0、底在视口顶=1、钳制', () => {
    expect(parallaxProgress(844, 460, 844)).toBe(0);
    expect(parallaxProgress(-460, 460, 844)).toBe(1);
    expect(parallaxProgress(192, 460, 844)).toBeCloseTo(0.5, 5);
    expect(parallaxProgress(5000, 460, 844)).toBe(0);
    expect(parallaxProgress(0, 0, 0)).toBe(0);
  });
  it('列偏移中位为 0、两端对称', () => {
    expect(columnOffset(0.5, -34)).toBe(0);
    expect(columnOffset(1, -34)).toBe(-17);
    expect(columnOffset(0, -34)).toBe(17);
    expect(columnOffset(2, 22)).toBe(11);
  });
  it('分列轮转保序、非法列数回单列', () => {
    expect(splitColumns([1, 2, 3, 4, 5, 6], 3)).toEqual([[1, 4], [2, 5], [3, 6]]);
    expect(splitColumns([1, 2], 0)).toEqual([[1, 2]]);
  });
  it('reduced 速度差减半保留动态', () => {
    const speeds = parallaxSpeeds(true);
    speeds.forEach((speed, i) => {
      expect(speed).toBe(PARALLAX_SPEEDS[i] / 2);
      expect(speed).not.toBe(0);
    });
  });
});

describe('Vortex 漩涡星云预算与二选一', () => {
  it('DPR 上限 1（真机卡顿后下调）', () => {
    expect(capDprVortex(3)).toBe(1);
    expect(capDprVortex(1)).toBe(1);
    expect(capDprVortex(Number.NaN)).toBe(1);
  });
  it('粒子数钳制上限、reduced 减半', () => {
    expect(vortexParticleCount(1920, 1080, false, false)).toBe(VORTEX_MAX_PARTICLES);
    expect(vortexParticleCount(1920, 1080, true, false)).toBe(VORTEX_MAX_PARTICLES_COARSE);
    expect(vortexParticleCount(390, 844, true, true)).toBeLessThan(vortexParticleCount(390, 844, true, false));
    expect(vortexParticleCount(390, 844, true, false)).toBeGreaterThanOrEqual(40);
  });
  it('粒子步进：角度推进、半径有界', () => {
    const particle = { angle: 0, radius: 120, speed: 1, size: 1.5, hue: 214 };
    const next = vortexStep(particle, 0.1, 1, 1);
    expect(next.angle).toBeGreaterThan(particle.angle);
    expect(next.radius).toBeGreaterThanOrEqual(14);
    expect(next.radius).toBeLessThanOrEqual(620);
    expect(vortexStep(particle, 0, 1, 1)).toEqual(particle);
  });
  it('背景二选一与聚焦降帧', () => {
    expect(vortexActiveFor(false)).toBe(true);
    expect(vortexActiveFor(true)).toBe(false);
    expect(vortexPace(false, true).fps).toBe(VORTEX_FPS_FOCUSED);
    expect(vortexPace(false, false).fps).toBe(VORTEX_FPS);
    expect(vortexPace(true, false).speedScale).toBeGreaterThan(0);
    expect(vortexShouldAnimate({ hidden: false, scrolling: false })).toBe(true);
    expect(vortexShouldAnimate({ hidden: true, scrolling: false })).toBe(false);
  });
});
