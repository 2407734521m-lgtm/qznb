import { describe, expect, it } from 'vitest';
import {
  COPY_RESET_MS,
  ambienceLabel,
  buildSiteLink,
  copyMotion,
  familyCollapseTotalMs,
  familyExitDelayMs,
  familyMotion,
  familyStaggerDelayMs,
  latticeDelayMs,
  latticeGrid,
  latticeMotion,
  nextCopyState,
  starTwinkleDelayMs,
  sunMoonMotion,
  toggleAmbience,
} from './fx4HomeHelpers';

describe('familyStaggerDelayMs（子动作错落弹入）', () => {
  it('下标越大延迟越大，步进 48ms', () => {
    expect(familyStaggerDelayMs(0, false)).toBe(0);
    expect(familyStaggerDelayMs(1, false)).toBe(48);
    expect(familyStaggerDelayMs(2, false)).toBe(96);
  });

  it('减动效步进压到 20ms，非法下标夹紧为 0', () => {
    expect(familyStaggerDelayMs(2, true)).toBe(40);
    expect(familyStaggerDelayMs(-3, false)).toBe(0);
    expect(familyStaggerDelayMs(Number.NaN, false)).toBe(0);
  });
});

describe('familyExitDelayMs / familyCollapseTotalMs（收起退场）', () => {
  it('从最后一颗开始收：末颗延迟 0、首颗最晚', () => {
    expect(familyExitDelayMs(2, 3, false)).toBe(0);
    expect(familyExitDelayMs(1, 3, false)).toBe(26);
    expect(familyExitDelayMs(0, 3, false)).toBe(52);
  });

  it('收起总时长 = 退场时长 + 首颗延迟', () => {
    expect(familyCollapseTotalMs(3, false)).toBe(180 + 52);
    expect(familyCollapseTotalMs(0, false)).toBe(180);
    expect(familyCollapseTotalMs(3, true)).toBe(120 + 24);
  });
});

describe('familyMotion（家族按钮动效参数）', () => {
  it('正常档带回弹过冲', () => {
    const motion = familyMotion(false);
    expect(motion.overshootScale).toBeGreaterThan(1);
    expect(motion.fromScale).toBeLessThan(1);
    expect(motion.risePx).toBeGreaterThan(0);
  });

  it('减动效只减弱幅度与时长，动画不停', () => {
    const normal = familyMotion(false);
    const reduced = familyMotion(true);
    expect(reduced.enterMs).toBeLessThan(normal.enterMs);
    expect(reduced.enterMs).toBeGreaterThan(0);
    expect(reduced.overshootScale).toBeLessThan(normal.overshootScale);
    expect(reduced.overshootScale).toBeGreaterThan(1);
    expect(reduced.risePx).toBeGreaterThan(0);
  });
});

describe('buildSiteLink（本站链接拼装）', () => {
  it('origin + 路径 + HashRouter 入口', () => {
    expect(buildSiteLink('https://qianzhi.pw', '/')).toBe('https://qianzhi.pw/#/');
    expect(buildSiteLink('https://qianzhi.pw/', '/index.html')).toBe('https://qianzhi.pw/index.html/#/');
  });

  it('路径缺斜杠与尾斜杠都规范化', () => {
    expect(buildSiteLink('https://example.com', 'app')).toBe('https://example.com/app/#/');
    expect(buildSiteLink('https://example.com', '/app/')).toBe('https://example.com/app/#/');
  });

  it('origin 为空时退回相对入口，不硬编码域名', () => {
    expect(buildSiteLink('', '/')).toBe('#/');
    expect(buildSiteLink('  ', '/x')).toBe('#/');
  });
});

describe('nextCopyState（复制状态机）', () => {
  it('成功进 copied、失败进 failed、reset 回 idle', () => {
    expect(nextCopyState('idle', 'success')).toBe('copied');
    expect(nextCopyState('idle', 'fail')).toBe('failed');
    expect(nextCopyState('copied', 'reset')).toBe('idle');
    expect(nextCopyState('failed', 'reset')).toBe('idle');
  });

  it('失败后可重试成功，反馈停留 2 秒', () => {
    expect(nextCopyState('failed', 'success')).toBe('copied');
    expect(COPY_RESET_MS).toBe(2000);
  });

  it('减动效回弹更小但不为零', () => {
    expect(copyMotion(true).popScale).toBeLessThan(copyMotion(false).popScale);
    expect(copyMotion(true).popScale).toBeGreaterThan(1);
    expect(copyMotion(true).popMs).toBeGreaterThan(0);
  });
});

describe('latticeGrid / latticeDelayMs（点阵波纹）', () => {
  it('行列夹紧到 3–9，非法值回退 5×7', () => {
    expect(latticeGrid(5, 7)).toEqual({ rows: 5, cols: 7 });
    expect(latticeGrid(1, 20)).toEqual({ rows: 3, cols: 9 });
    expect(latticeGrid(Number.NaN, Number.NaN)).toEqual({ rows: 5, cols: 7 });
  });

  it('中心点延迟 0，越靠边越晚', () => {
    expect(latticeDelayMs(2, 3, 5, 7, false)).toBe(0);
    expect(latticeDelayMs(2, 4, 5, 7, false)).toBe(95);
    expect(latticeDelayMs(0, 0, 5, 7, false)).toBeGreaterThan(latticeDelayMs(2, 4, 5, 7, false));
  });

  it('波纹关于中心对称', () => {
    expect(latticeDelayMs(0, 0, 5, 7, false)).toBe(latticeDelayMs(4, 6, 5, 7, false));
    expect(latticeDelayMs(1, 2, 5, 7, false)).toBe(latticeDelayMs(3, 4, 5, 7, false));
  });

  it('减动效步进减半、呼吸幅度收小但不停', () => {
    expect(latticeDelayMs(2, 4, 5, 7, true)).toBe(45);
    const normal = latticeMotion(false);
    const reduced = latticeMotion(true);
    expect(reduced.maxScale - reduced.minScale).toBeLessThan(normal.maxScale - normal.minScale);
    expect(reduced.maxScale).toBeGreaterThan(reduced.minScale);
    expect(reduced.durationMs).toBeGreaterThan(normal.durationMs);
  });
});

describe('SunMoonToggle 氛围切换（284）', () => {
  it('夜晚与白昼互切', () => {
    expect(toggleAmbience('night')).toBe('day');
    expect(toggleAmbience('day')).toBe('night');
    expect(toggleAmbience(toggleAmbience('night'))).toBe('night');
  });

  it('读屏文案与氛围对应', () => {
    expect(ambienceLabel('night')).toBe('夜晚氛围');
    expect(ambienceLabel('day')).toBe('白昼氛围');
  });

  it('减动效只缩短时长、放慢闪烁，形变照常', () => {
    const normal = sunMoonMotion(false);
    const reduced = sunMoonMotion(true);
    expect(reduced.durationMs).toBeLessThan(normal.durationMs);
    expect(reduced.durationMs).toBeGreaterThan(0);
    expect(reduced.knobShiftPx).toBe(normal.knobShiftPx);
    expect(reduced.twinkleMs).toBeGreaterThan(normal.twinkleMs);
  });

  it('星星闪烁错峰且落在周期内', () => {
    expect(starTwinkleDelayMs(0)).toBe(0);
    expect(starTwinkleDelayMs(1)).toBe(317);
    expect(starTwinkleDelayMs(5)).toBeLessThan(1400);
    expect(starTwinkleDelayMs(-2)).toBe(0);
  });
});
