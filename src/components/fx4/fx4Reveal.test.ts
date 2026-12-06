import { describe, expect, it } from 'vitest';
import {
  HERO_VIDEO_ASPECT_RATIO,
  REVEAL_TOTAL_MAX_MS,
  REVEAL_TOTAL_MAX_REDUCED_MS,
  REVEAL_TOTAL_MIN_MS,
  glareBandFromPointer,
  glareBandRotateDeg,
  glareFromPointer,
  glarePeakOpacity,
  glareSweepMotion,
  heroCoverMotion,
  heroVideoLabels,
  revealAriaLabel,
  revealCharDelayMs,
  revealCharMotion,
  revealContainerBlurPx,
  revealStateLabel,
  revealToggleHint,
  revealTotalMs,
  shouldRunGlareSweep,
  shouldShowVideoEntry,
  splitRevealChars,
} from './fx4RevealHelpers';

describe('shouldShowVideoEntry / heroVideoLabels（258 视频入口）', () => {
  it('只有拿到非空 URL 才显示入口（无视频成员不变）', () => {
    expect(shouldShowVideoEntry('https://example.com/v.mp4')).toBe(true);
    expect(shouldShowVideoEntry(null)).toBe(false);
    expect(shouldShowVideoEntry(undefined)).toBe(false);
    expect(shouldShowVideoEntry('')).toBe(false);
    expect(shouldShowVideoEntry('   ')).toBe(false);
  });

  it('文案带成员名，空名回落「这位同学」', () => {
    const labels = heroVideoLabels('小明');
    expect(labels.trigger).toContain('小明');
    expect(labels.dialog).toContain('小明');
    expect(labels.coverHint).toContain('点按播放');
    expect(heroVideoLabels('  ').trigger).toContain('这位同学');
    expect(heroVideoLabels('').dialog).toContain('这位同学');
  });

  it('画幅固定 16:9', () => {
    expect(HERO_VIDEO_ASPECT_RATIO).toBe('16 / 9');
  });
});

describe('heroCoverMotion（258 封面手感）', () => {
  it('按压回缩、悬停微放大', () => {
    const m = heroCoverMotion(false);
    expect(m.pressScale).toBeLessThan(1);
    expect(m.hoverScale).toBeGreaterThan(1);
    expect(m.badgePulseScale).toBeGreaterThan(1);
    expect(m.durationS).toBeGreaterThan(0);
  });

  it('减弱动效只减弱幅度不静止', () => {
    const full = heroCoverMotion(false);
    const reduced = heroCoverMotion(true);
    expect(reduced.pressScale).toBeLessThan(1);
    expect(reduced.pressScale).toBeGreaterThan(full.pressScale);
    expect(reduced.hoverScale).toBeGreaterThan(1);
    expect(reduced.hoverScale).toBeLessThan(full.hoverScale);
    expect(reduced.badgePulseScale).toBeGreaterThan(1);
    expect(reduced.badgePulseScale).toBeLessThan(full.badgePulseScale);
  });
});

describe('splitRevealChars（263 逐字拆分）', () => {
  it('中文逐字拆分，空格与换行保留', () => {
    expect(splitRevealChars('你好世界')).toEqual(['你', '好', '世', '界']);
    expect(splitRevealChars('a b\nc')).toEqual(['a', ' ', 'b', '\n', 'c']);
    expect(splitRevealChars('')).toEqual([]);
  });

  it('拼回去与原文一致', () => {
    const text = '喜欢你，像风走了八千里。\n不问归期';
    expect(splitRevealChars(text).join('')).toBe(text);
  });
});

describe('revealTotalMs / revealCharDelayMs（263 逐字节奏）', () => {
  it('总时长随字数增长并钳制上下限', () => {
    expect(revealTotalMs(0, false)).toBe(REVEAL_TOTAL_MIN_MS);
    expect(revealTotalMs(10, false)).toBeGreaterThanOrEqual(REVEAL_TOTAL_MIN_MS);
    expect(revealTotalMs(50, false)).toBeGreaterThan(revealTotalMs(10, false));
    expect(revealTotalMs(500, false)).toBe(REVEAL_TOTAL_MAX_MS);
    expect(revealTotalMs(500, true)).toBe(REVEAL_TOTAL_MAX_REDUCED_MS);
    expect(revealTotalMs(Number.NaN, false)).toBe(REVEAL_TOTAL_MIN_MS);
  });

  it('减弱动效总时长更短但仍逐字（不为 0）', () => {
    expect(revealTotalMs(100, true)).toBeLessThan(revealTotalMs(100, false));
    expect(revealTotalMs(100, true)).toBeGreaterThan(0);
  });

  it('显字延迟从左到右单调递增，首字 0、末字等于总时长', () => {
    const count = 20;
    let prev = -1;
    for (let i = 0; i < count; i += 1) {
      const d = revealCharDelayMs(i, count, false, true);
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
    expect(revealCharDelayMs(0, count, false, true)).toBe(0);
    expect(revealCharDelayMs(count - 1, count, false, true)).toBe(revealTotalMs(count, false));
  });

  it('收回时反向：最后一字先收、第一字最后收', () => {
    const count = 20;
    expect(revealCharDelayMs(count - 1, count, false, false)).toBe(0);
    expect(revealCharDelayMs(0, count, false, false)).toBe(revealTotalMs(count, false));
    expect(revealCharDelayMs(5, count, false, false)).toBeGreaterThan(revealCharDelayMs(10, count, false, false));
  });

  it('单字与异常输入不产生负延迟或 NaN', () => {
    expect(revealCharDelayMs(0, 1, false, true)).toBe(0);
    expect(revealCharDelayMs(0, 1, false, false)).toBe(0);
    expect(revealCharDelayMs(-3, 10, false, true)).toBe(0);
    expect(revealCharDelayMs(99, 10, false, true)).toBe(revealTotalMs(10, false));
    expect(Number.isFinite(revealCharDelayMs(Number.NaN, Number.NaN, false, true))).toBe(true);
    expect(revealCharDelayMs(0, 0, false, true)).toBe(0);
  });
});

describe('revealCharMotion / revealContainerBlurPx（263 模糊呈现）', () => {
  it('未显字有模糊与低不透明度，显字后模糊归零', () => {
    expect(revealContainerBlurPx(false, false)).toBeGreaterThan(0);
    expect(revealContainerBlurPx(true, false)).toBe(0);
    expect(revealContainerBlurPx(true, true)).toBe(0);
    const m = revealCharMotion(false);
    expect(m.opacityFrom).toBeGreaterThan(0);
    expect(m.opacityFrom).toBeLessThan(1);
    expect(m.yFromPx).toBeGreaterThan(0);
    expect(m.charDurationMs).toBeGreaterThan(0);
  });

  it('减弱动效模糊更浅、位移更小，但仍有逐字呈现', () => {
    const full = revealCharMotion(false);
    const reduced = revealCharMotion(true);
    expect(reduced.blurFromPx).toBeGreaterThan(0);
    expect(reduced.blurFromPx).toBeLessThan(full.blurFromPx);
    expect(reduced.yFromPx).toBeLessThan(full.yFromPx);
    expect(reduced.charDurationMs).toBeLessThan(full.charDurationMs);
    expect(reduced.opacityFrom).toBeGreaterThan(full.opacityFrom);
  });
});

describe('revealAriaLabel / revealToggleHint（263 全文可达）', () => {
  it('无障碍名始终包含全文', () => {
    const text = '毕业快乐，前程似锦';
    expect(revealAriaLabel(text, false)).toContain(text);
    expect(revealAriaLabel(text, true)).toContain(text);
  });

  it('状态说明随显字状态切换', () => {
    expect(revealAriaLabel('你好', false)).toContain(revealStateLabel(false));
    expect(revealAriaLabel('你好', true)).toContain(revealStateLabel(true));
    expect(revealStateLabel(false)).toContain('显现全文');
    expect(revealStateLabel(true)).toContain('收起');
    expect(revealToggleHint(false)).toBe('点按显字');
    expect(revealToggleHint(true)).toBe('点按收起');
  });

  it('空正文回落占位名，不产生空标签', () => {
    expect(revealAriaLabel('   ', false)).toContain('表白内容');
    expect(revealAriaLabel('', true).length).toBeGreaterThan(0);
  });
});

describe('glareFromPointer（264 指针归一化）', () => {
  const rect = { left: 100, top: 50, width: 200, height: 100 };

  it('中心与四角归一化正确', () => {
    expect(glareFromPointer(200, 100, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(glareFromPointer(100, 50, rect)).toEqual({ x: 0, y: 0 });
    expect(glareFromPointer(300, 150, rect)).toEqual({ x: 1, y: 1 });
  });

  it('越界钳制到 0..1', () => {
    expect(glareFromPointer(-50, 999, rect)).toEqual({ x: 0, y: 1 });
    expect(glareFromPointer(999, -50, rect)).toEqual({ x: 1, y: 0 });
  });

  it('矩形无效回落中心，不产生 NaN', () => {
    expect(glareFromPointer(10, 10, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0.5, y: 0.5 });
    const p = glareFromPointer(Number.NaN, Number.NaN, rect);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
  });
});

describe('glareBandFromPointer（264 鼠标跟随）', () => {
  it('眩光带偏移随指针横向位置平移', () => {
    const left = glareBandFromPointer({ x: 0, y: 0.5 }, 300, false);
    const center = glareBandFromPointer({ x: 0.5, y: 0.5 }, 300, false);
    const right = glareBandFromPointer({ x: 1, y: 0.5 }, 300, false);
    expect(left.offsetXPx).toBeLessThan(0);
    expect(center.offsetXPx).toBe(0);
    expect(right.offsetXPx).toBeGreaterThan(0);
    expect(right.offsetXPx).toBe(-left.offsetXPx);
  });

  it('不透明度中部最强、靠边渐弱且不超峰值', () => {
    const peak = glarePeakOpacity(false);
    const center = glareBandFromPointer({ x: 0.5, y: 0.5 }, 300, false);
    const edge = glareBandFromPointer({ x: 0, y: 0.5 }, 300, false);
    expect(center.opacity).toBeCloseTo(peak, 3);
    expect(edge.opacity).toBeLessThan(center.opacity);
    expect(edge.opacity).toBeGreaterThan(0);
    for (let x = 0; x <= 1; x += 0.1) {
      expect(glareBandFromPointer({ x, y: 0.5 }, 300, false).opacity).toBeLessThanOrEqual(peak);
    }
  });

  it('减弱动效峰值更低、倾角更小，但仍有眩光', () => {
    expect(glarePeakOpacity(true)).toBeGreaterThan(0);
    expect(glarePeakOpacity(true)).toBeLessThan(glarePeakOpacity(false));
    expect(Math.abs(glareBandRotateDeg(true))).toBeLessThan(Math.abs(glareBandRotateDeg(false)));
    expect(glareBandFromPointer({ x: 0.5, y: 0.5 }, 300, true).opacity).toBeGreaterThan(0);
  });
});

describe('glareSweepMotion / shouldRunGlareSweep（264 触屏扫过）', () => {
  it('扫过从左到右、行程对称', () => {
    const s = glareSweepMotion(320, false);
    expect(s.fromXPx).toBeLessThan(0);
    expect(s.toXPx).toBeGreaterThan(0);
    expect(s.toXPx).toBe(-s.fromXPx);
    expect(s.durationS).toBeGreaterThan(0);
    expect(s.peakOpacity).toBe(glarePeakOpacity(false));
  });

  it('减弱动效行程更短、更慢、更淡，但仍扫过', () => {
    const full = glareSweepMotion(320, false);
    const reduced = glareSweepMotion(320, true);
    expect(reduced.toXPx).toBeLessThan(full.toXPx);
    expect(reduced.toXPx).toBeGreaterThan(0);
    expect(reduced.durationS).toBeGreaterThan(full.durationS);
    expect(reduced.peakOpacity).toBeLessThan(full.peakOpacity);
    expect(reduced.peakOpacity).toBeGreaterThan(0);
  });

  it('只有触屏/笔且在屏内才扫过；鼠标走跟随、离屏不跑', () => {
    expect(shouldRunGlareSweep('touch', true)).toBe(true);
    expect(shouldRunGlareSweep('pen', true)).toBe(true);
    expect(shouldRunGlareSweep('mouse', true)).toBe(false);
    expect(shouldRunGlareSweep('touch', false)).toBe(false);
    expect(shouldRunGlareSweep('', true)).toBe(false);
  });

  it('卡宽异常不产生 NaN', () => {
    const s = glareSweepMotion(Number.NaN, false);
    expect(Number.isFinite(s.fromXPx)).toBe(true);
    expect(Number.isFinite(s.toXPx)).toBe(true);
    expect(glareBandFromPointer({ x: Number.NaN, y: 0.5 }, Number.NaN, false).offsetXPx).toBe(0);
  });
});
