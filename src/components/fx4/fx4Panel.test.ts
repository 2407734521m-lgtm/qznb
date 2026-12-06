import { describe, expect, it } from 'vitest';
import {
  clampInViewThreshold,
  inViewMotion,
  inViewSettleMs,
  panelDirection,
  panelMotion,
  resolvePanelHeight,
} from './fx4PanelHelpers';

describe('panelDirection（面板切换方向）', () => {
  const order = ['feed', 'albums'] as const;

  it('向后翻为 1、向前翻为 -1', () => {
    expect(panelDirection('feed', 'albums', order)).toBe(1);
    expect(panelDirection('albums', 'feed', order)).toBe(-1);
  });

  it('同键无方向', () => {
    expect(panelDirection('feed', 'feed', order)).toBe(0);
  });

  it('键不在顺序表或顺序表为空时无方向', () => {
    expect(panelDirection('feed', 'other', order)).toBe(0);
    expect(panelDirection('other', 'albums', order)).toBe(0);
    expect(panelDirection('feed', 'albums', [])).toBe(0);
  });

  it('多面板按下标比较', () => {
    const three = ['a', 'b', 'c'] as const;
    expect(panelDirection('a', 'c', three)).toBe(1);
    expect(panelDirection('c', 'b', three)).toBe(-1);
    expect(panelDirection('b', 'a', three)).toBe(-1);
  });
});

describe('panelMotion（面板动效参数）', () => {
  it('向后翻：新面板从右下浮入、旧面板向左上淡出', () => {
    const motion = panelMotion(false, 1);
    expect(motion.enterX).toBeGreaterThan(0);
    expect(motion.enterY).toBeGreaterThan(0);
    expect(motion.exitX).toBeLessThan(0);
    expect(motion.exitY).toBeLessThan(0);
  });

  it('向前翻镜像：横向符号全部反转', () => {
    const forward = panelMotion(false, 1);
    const backward = panelMotion(false, -1);
    expect(backward.enterX).toBe(-forward.enterX);
    expect(backward.exitX).toBe(-forward.exitX);
    expect(backward.enterY).toBe(forward.enterY);
  });

  it('无方向时只做纵向浮动', () => {
    const motion = panelMotion(false, 0);
    expect(motion.enterX).toBe(0);
    expect(motion.exitX).toBe(0);
    expect(motion.enterY).toBeGreaterThan(0);
  });

  it('退场比入场快、高度插值覆盖两者节奏', () => {
    const motion = panelMotion(false, 1);
    expect(motion.exitMs).toBeLessThan(motion.enterMs);
    expect(motion.heightMs).toBeGreaterThan(motion.exitMs);
  });

  it('减动效只减弱幅度与时长，切换不停', () => {
    const normal = panelMotion(false, 1);
    const reduced = panelMotion(true, 1);
    expect(reduced.enterMs).toBeLessThan(normal.enterMs);
    expect(reduced.enterMs).toBeGreaterThan(0);
    expect(reduced.exitMs).toBeGreaterThan(0);
    expect(reduced.heightMs).toBeGreaterThan(0);
    expect(Math.abs(reduced.enterX)).toBeLessThan(Math.abs(normal.enterX));
    expect(reduced.enterX).toBeGreaterThan(0);
    expect(reduced.enterY).toBeGreaterThan(0);
  });
});

describe('resolvePanelHeight（面板高度解析）', () => {
  it('实测合法时取整采用', () => {
    expect(resolvePanelHeight(320.6, 100)).toBe(321);
    expect(resolvePanelHeight(200, 0)).toBe(200);
  });

  it('实测为 0 或非法时退回上次已知高度，不塌陷', () => {
    expect(resolvePanelHeight(0, 480)).toBe(480);
    expect(resolvePanelHeight(Number.NaN, 480)).toBe(480);
    expect(resolvePanelHeight(-5, 480)).toBe(480);
  });

  it('两者都非法回 0', () => {
    expect(resolvePanelHeight(0, 0)).toBe(0);
    expect(resolvePanelHeight(Number.NaN, Number.NaN)).toBe(0);
  });
});

describe('clampInViewThreshold（入视阈值夹紧）', () => {
  it('合法值原样通过', () => {
    expect(clampInViewThreshold(0.12)).toBe(0.12);
    expect(clampInViewThreshold(0)).toBe(0);
    expect(clampInViewThreshold(1)).toBe(1);
  });

  it('越界夹紧到 0–1', () => {
    expect(clampInViewThreshold(1.5)).toBe(1);
    expect(clampInViewThreshold(-0.2)).toBe(0);
  });

  it('非法值回退 0.12', () => {
    expect(clampInViewThreshold(Number.NaN)).toBe(0.12);
    expect(clampInViewThreshold(Number.POSITIVE_INFINITY)).toBe(0.12);
  });
});

describe('inViewMotion（入视动效参数）', () => {
  it('正常档上浮入场、带错峰步进', () => {
    const motion = inViewMotion(false);
    expect(motion.risePx).toBeGreaterThan(0);
    expect(motion.durationMs).toBeGreaterThan(0);
    expect(motion.stepMs).toBeGreaterThan(0);
  });

  it('减动效只收小幅度与时长，入场不停', () => {
    const normal = inViewMotion(false);
    const reduced = inViewMotion(true);
    expect(reduced.risePx).toBeLessThan(normal.risePx);
    expect(reduced.risePx).toBeGreaterThan(0);
    expect(reduced.durationMs).toBeLessThan(normal.durationMs);
    expect(reduced.durationMs).toBeGreaterThan(0);
    expect(reduced.stepMs).toBeGreaterThan(0);
  });
});

describe('inViewSettleMs（入场落定时刻）', () => {
  it('单项：延迟 + 时长', () => {
    expect(inViewSettleMs(1, false, 0)).toBe(500);
    expect(inViewSettleMs(1, false, 120)).toBe(620);
  });

  it('多项：最后一项错峰后才落定', () => {
    expect(inViewSettleMs(6, false, 0)).toBe(5 * 60 + 500);
    expect(inViewSettleMs(3, true, 0)).toBe(2 * 24 + 300);
  });

  it('非法子项数与延迟夹紧', () => {
    expect(inViewSettleMs(0, false, 0)).toBe(500);
    expect(inViewSettleMs(Number.NaN, false, -50)).toBe(500);
    expect(inViewSettleMs(2.9, false, 0)).toBe(60 + 500);
  });
});
