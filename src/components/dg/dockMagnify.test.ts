import { describe, expect, it } from "vitest";

import { DG_DOCK_LENS_PX, DG_DOCK_MAG_MAX, dockDamp, dockLensCenterX, dockMagFactor, dockMagScale, isTouchSlide } from "./dockMagnify";

describe("isTouchSlide（手指划过放大判定）", () => {
  it("不动、轻点不动不算划过", () => {
    expect(isTouchSlide(0, 0)).toBe(false);
    expect(isTouchSlide(3, 0)).toBe(false);
    expect(isTouchSlide(-5, 1)).toBe(false);
  });

  it("横移到阈值算划过，正负方向都算", () => {
    expect(isTouchSlide(6, 0)).toBe(true);
    expect(isTouchSlide(-20, 2)).toBe(true);
  });

  it("竖划是滚页面，不算划过", () => {
    expect(isTouchSlide(4, 40)).toBe(false);
    expect(isTouchSlide(10, 30)).toBe(false);
    expect(isTouchSlide(0, 20)).toBe(false);
  });
});

describe("dockMagFactor（Dinggao Dock 液态放大衰减）", () => {
  it("指针正对图标中心时满放大", () => {
    expect(dockMagFactor(0)).toBe(1);
    expect(dockMagFactor(-4)).toBe(1);
  });

  it("超出影响半径后为 0，图标不动", () => {
    expect(dockMagFactor(56)).toBe(0);
    expect(dockMagFactor(200)).toBe(0);
  });

  it("中间单调递减，半程约一半", () => {
    const mid = dockMagFactor(28);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
    expect(dockMagFactor(10)).toBeGreaterThan(dockMagFactor(40));
  });
});

describe("dockMagScale", () => {
  it("系数 0 不放大、1 放到上限 1.22", () => {
    expect(dockMagScale(0)).toBe(1);
    expect(dockMagScale(1)).toBeCloseTo(1 + DG_DOCK_MAG_MAX, 6);
    expect(dockMagScale(2)).toBeCloseTo(1 + DG_DOCK_MAG_MAX, 6);
  });
});

describe("dockLensCenterX", () => {
  it("透镜夹进 Dock 内侧，不探出两端", () => {
    const half = DG_DOCK_LENS_PX / 2;
    expect(dockLensCenterX(0, 360)).toBe(half + 2);
    expect(dockLensCenterX(360, 360)).toBe(360 - half - 2);
    expect(dockLensCenterX(180, 360)).toBe(180);
  });
});

describe("dockDamp", () => {
  it("向目标指数逼近、不超调", () => {
    const next = dockDamp(0, 100, 16.7);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThan(100);
    expect(dockDamp(100, 100, 16.7)).toBe(100);
  });

  it("dt 夹紧：长帧不一步跳飞", () => {
    expect(dockDamp(0, 100, 5000)).toBeLessThan(100);
    expect(dockDamp(0, 100, 5000)).toBe(dockDamp(0, 100, 50));
  });
});
