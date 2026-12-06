import { describe, expect, it } from 'vitest';
import {
  DIAL_SNAP_THRESHOLD_DEG,
  VANISH_PLACEHOLDERS,
  angleDeltaDeg,
  buildDialMetrics,
  clipCircleCss,
  cometMotion,
  cometTailOpacity,
  dialAriaText,
  dialDashOffset,
  dialFraction,
  dialSectorAngleDeg,
  dialSnapIndex,
  maskGradientCss,
  maskRevealDelayMs,
  maskRevealTotalMs,
  maskSweepMotion,
  nextDialIndex,
  nextPlaceholderIndex,
  placeholderFadeMs,
  placeholderHoldMs,
  pointerAngleDeg,
  splitVanishChars,
  themeRevealRadiusPx,
  themeRevealTiming,
  themeRevealTotalMs,
  vanishCharDelayMs,
  vanishMotion,
  vanishTotalMs,
} from './fx4DialHelpers';

describe('358 消散输入：提示语轮换', () => {
  it('提示语表有多条且都指向搜索面', () => {
    expect(VANISH_PLACEHOLDERS.length).toBeGreaterThanOrEqual(3);
    VANISH_PLACEHOLDERS.forEach(text => expect(text.trim().length).toBeGreaterThan(0));
  });

  it('下一条循环推进，单条/空表恒为 0', () => {
    expect(nextPlaceholderIndex(0, 5)).toBe(1);
    expect(nextPlaceholderIndex(4, 5)).toBe(0);
    expect(nextPlaceholderIndex(0, 1)).toBe(0);
    expect(nextPlaceholderIndex(3, 0)).toBe(0);
    expect(nextPlaceholderIndex(-2, 5)).toBe(1);
  });

  it('减动效停留更久、淡出更短，但仍轮换', () => {
    expect(placeholderHoldMs(true)).toBeGreaterThan(placeholderHoldMs(false));
    expect(placeholderFadeMs(true)).toBeLessThan(placeholderFadeMs(false));
    expect(placeholderFadeMs(true)).toBeGreaterThan(0);
  });
});

describe('358 消散输入：逐字消散', () => {
  it('逐字延迟从左到右递增，长文本步进自动压缩', () => {
    expect(vanishCharDelayMs(0, 5, false)).toBe(0);
    expect(vanishCharDelayMs(2, 5, false)).toBeGreaterThan(vanishCharDelayMs(1, 5, false));
    const shortStep = vanishCharDelayMs(1, 5, false);
    const longStep = vanishCharDelayMs(1, 40, false);
    expect(longStep).toBeLessThan(shortStep);
    expect(longStep).toBeGreaterThanOrEqual(8);
  });

  it('总时长 = 末字延迟 + 单字时长，空文本为 0', () => {
    expect(vanishTotalMs('', false)).toBe(0);
    expect(vanishTotalMs('运动会', false)).toBe(vanishCharDelayMs(2, 3, false) + vanishMotion(false).charMs);
    expect(vanishTotalMs('运动会', true)).toBeLessThan(vanishTotalMs('运动会', false));
  });

  it('减动效只收小上飘与模糊，不取消消散', () => {
    const full = vanishMotion(false);
    const reduced = vanishMotion(true);
    expect(reduced.risePx).toBeLessThan(full.risePx);
    expect(reduced.blurPx).toBeLessThan(full.blurPx);
    expect(reduced.charMs).toBeGreaterThan(0);
    expect(reduced.risePx).toBeGreaterThan(0);
  });

  it('按码点拆字，不拆代理对', () => {
    expect(splitVanishChars('a运b')).toEqual(['a', '运', 'b']);
    expect(splitVanishChars('')).toEqual([]);
  });
});

describe('334 主题切换过渡：圆形扩散', () => {
  it('半径取到最远角，保证盖满全页', () => {
    // 原点在左上角：最远角为右下 (300,400) → 500
    expect(themeRevealRadiusPx(0, 0, 300, 400)).toBe(500);
    // 原点在中心：四角等距
    expect(themeRevealRadiusPx(150, 200, 300, 400)).toBe(250);
    // 原点在右上（开关常见位置）：最远为左下
    expect(themeRevealRadiusPx(300, 0, 300, 400)).toBe(500);
  });

  it('非法输入不产生 NaN', () => {
    expect(themeRevealRadiusPx(Number.NaN, 0, 300, 400)).toBeGreaterThan(0);
    expect(themeRevealRadiusPx(0, 0, Number.NaN, Number.NaN)).toBe(0);
  });

  it('clip-path 圆形字符串取整拼装', () => {
    expect(clipCircleCss(120.6, 30.2, 40.8)).toBe('circle(121px at 30px 41px)');
    expect(clipCircleCss(-5, 0, 0)).toBe('circle(0px at 0px 0px)');
  });

  it('扩散恒 ≤600ms，翻转在扩散完成前、总时长可算', () => {
    [false, true].forEach(reduce => {
      const timing = themeRevealTiming(reduce);
      expect(timing.expandMs).toBeLessThanOrEqual(600);
      expect(timing.flipAtMs).toBeLessThan(timing.expandMs);
      expect(timing.fadeMs).toBeGreaterThan(0);
      expect(themeRevealTotalMs(reduce)).toBe(timing.expandMs + timing.fadeMs);
    });
    expect(themeRevealTiming(true).expandMs).toBeLessThan(themeRevealTiming(false).expandMs);
  });
});

describe('361 遮罩显影', () => {
  it('错峰延迟递增且 6 张后封顶', () => {
    expect(maskRevealDelayMs(0, false)).toBe(0);
    expect(maskRevealDelayMs(2, false)).toBeGreaterThan(maskRevealDelayMs(1, false));
    expect(maskRevealDelayMs(20, false)).toBe(maskRevealDelayMs(6, false));
    expect(maskRevealDelayMs(2, true)).toBeLessThan(maskRevealDelayMs(2, false));
  });

  it('总时长 = 延迟 + 扫过时长', () => {
    expect(maskRevealTotalMs(3, false)).toBe(maskRevealDelayMs(3, false) + maskSweepMotion(false).sweepMs);
  });

  it('减动效只收小上浮、加快扫过，显影照常', () => {
    const full = maskSweepMotion(false);
    const reduced = maskSweepMotion(true);
    expect(reduced.risePx).toBeLessThan(full.risePx);
    expect(reduced.sweepMs).toBeLessThan(full.sweepMs);
    expect(reduced.sweepMs).toBeGreaterThan(0);
    expect(reduced.risePx).toBeGreaterThan(0);
  });

  it('遮罩渐变带软边：实心段后渐隐到透明，透明点在 65%', () => {
    const css = maskGradientCss(false);
    expect(css).toContain('linear-gradient(105deg');
    expect(css).toContain('transparent 65%');
    const soft = maskSweepMotion(false).softEdgePct;
    expect(css).toContain(`#000 ${65 - soft}%`);
    // 起始位整卡被遮住的几何依据：260% 尺寸、position 100% 时
    // 容器左缘采样渐变 160/260≈61.5% 处，须已接近透明点
    expect(160 / 260 * 100).toBeGreaterThan(65 - soft);
  });
});

describe('269 彗星拨盘：指标派生', () => {
  it('两指标只用已有汇总派生：七日封顶 7、荣誉不超过总数', () => {
    const metrics = buildDialMetrics(12, 5, 7);
    expect(metrics).toHaveLength(2);
    expect(metrics[0]).toMatchObject({ id: 'seven-days', value: 7, max: 7, centerText: '7/7' });
    expect(metrics[1]).toMatchObject({ id: 'honors', value: 5, max: 7, centerText: '5/7' });
  });

  it('异常数值回退安全：负数/NaN 不产生负读数', () => {
    const metrics = buildDialMetrics(Number.NaN, -3, 0);
    expect(metrics[0].centerText).toBe('0/7');
    expect(metrics[1].value).toBe(0);
    expect(metrics[1].max).toBeGreaterThanOrEqual(1);
  });

  it('进度分数与描边偏移口径', () => {
    expect(dialFraction({ value: 3, max: 7 })).toBeCloseTo(3 / 7);
    expect(dialFraction({ value: 99, max: 7 })).toBe(1);
    expect(dialFraction({ value: 1, max: 0 })).toBe(0);
    expect(dialDashOffset(0.5, 200)).toBe(100);
    expect(dialDashOffset(1, 200)).toBe(0);
    expect(dialDashOffset(Number.NaN, 200)).toBe(200);
  });
});

describe('269 彗星拨盘：拖动吸附与键盘切换', () => {
  it('指针角度：右 0°、下 90°、左 180°、上 270°', () => {
    expect(pointerAngleDeg(1, 0)).toBe(0);
    expect(pointerAngleDeg(0, 1)).toBe(90);
    expect(pointerAngleDeg(-1, 0)).toBe(180);
    expect(pointerAngleDeg(0, -1)).toBe(270);
    expect(pointerAngleDeg(0, 0)).toBe(0);
  });

  it('角度差跨 0° 不跳变', () => {
    expect(angleDeltaDeg(350, 10)).toBe(20);
    expect(angleDeltaDeg(10, 350)).toBe(-20);
    expect(angleDeltaDeg(0, 180)).toBe(180);
  });

  it('转过阈值才切指标，方向决定进退且循环', () => {
    expect(dialSnapIndex(0, DIAL_SNAP_THRESHOLD_DEG - 1, 2)).toBe(0);
    expect(dialSnapIndex(0, DIAL_SNAP_THRESHOLD_DEG, 2)).toBe(1);
    expect(dialSnapIndex(1, DIAL_SNAP_THRESHOLD_DEG + 30, 2)).toBe(0);
    expect(dialSnapIndex(0, -DIAL_SNAP_THRESHOLD_DEG, 2)).toBe(1);
    expect(dialSnapIndex(0, 90, 1)).toBe(0);
    expect(dialSnapIndex(0, Number.NaN, 2)).toBe(0);
  });

  it('方向键 ±1 循环切换', () => {
    expect(nextDialIndex(0, 1, 2)).toBe(1);
    expect(nextDialIndex(1, 1, 2)).toBe(0);
    expect(nextDialIndex(0, -1, 2)).toBe(1);
    expect(nextDialIndex(0, 1, 0)).toBe(0);
  });

  it('扇区中心角从正上方顺时针均分', () => {
    expect(dialSectorAngleDeg(0, 2)).toBe(-90);
    expect(dialSectorAngleDeg(1, 2)).toBe(90);
    expect(dialSectorAngleDeg(1, 4)).toBe(0);
  });
});

describe('269 彗星拨盘：彗星动效与无障碍文案', () => {
  it('减动效只放慢巡游、缩短拖尾，彗星照常绕环', () => {
    const full = cometMotion(false);
    const reduced = cometMotion(true);
    expect(reduced.orbitMs).toBeGreaterThan(full.orbitMs);
    expect(reduced.tailDots).toBeLessThan(full.tailDots);
    expect(reduced.tailDots).toBeGreaterThan(0);
    expect(reduced.snapMs).toBeGreaterThan(0);
  });

  it('拖尾不透明度逐点衰减且不越界', () => {
    expect(cometTailOpacity(0, 7)).toBeGreaterThan(cometTailOpacity(3, 7));
    expect(cometTailOpacity(6, 7)).toBeGreaterThan(0);
    expect(cometTailOpacity(99, 7)).toBe(cometTailOpacity(6, 7));
  });

  it('无障碍文案含指标名、读数与操作提示', () => {
    const metrics = buildDialMetrics(5, 2, 7);
    const text = dialAriaText(metrics[0], 0, 2);
    expect(text).toContain('七日足迹');
    expect(text).toContain('5/7');
    expect(text).toContain('方向键');
    expect(dialAriaText(undefined, 0, 2)).toBe('成长进度拨盘');
  });
});
