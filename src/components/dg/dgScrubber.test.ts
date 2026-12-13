import { describe, expect, it } from 'vitest';

import {
  DG_SCRUBBER_DRAG_WIDTH,
  scrubberDragValue,
  scrubberRatioToSeconds,
  scrubberSecondsToRatio,
  scrubberSnapValue,
  scrubberTapValue,
} from './dgScrubber';

describe('scrubberDragValue（刻度尺拖动换算）', () => {
  it('右移增大值、左移减小值（进度条惯例）', () => {
    expect(scrubberDragValue(0.5, 65, 100)).toBeCloseTo(1, 9);
    expect(scrubberDragValue(0.5, -65, 100)).toBeCloseTo(0, 9);
    expect(scrubberDragValue(0.5, 16.25, 100)).toBeCloseTo(0.75, 9);
  });

  it('拖满 65% 宽度走完全程', () => {
    expect(scrubberDragValue(0, 100 * DG_SCRUBBER_DRAG_WIDTH, 100)).toBe(1);
    expect(scrubberDragValue(1, -100 * DG_SCRUBBER_DRAG_WIDTH, 100)).toBe(0);
  });

  it('两端夹紧不越界', () => {
    expect(scrubberDragValue(0.9, 1000, 100)).toBe(1);
    expect(scrubberDragValue(0.1, -1000, 100)).toBe(0);
  });

  it('宽度为 0 不动、不抛错', () => {
    expect(scrubberDragValue(0.4, 50, 0)).toBe(0.4);
    expect(scrubberDragValue(0.4, 50, -10)).toBe(0.4);
  });
});

describe('scrubberTapValue（点按跳位）', () => {
  it('点在针上不动', () => {
    expect(scrubberTapValue(0.5, 200, 200, 1)).toBeCloseTo(0.5, 9);
  });

  it('点在右方跳后、点在左方跳前', () => {
    expect(scrubberTapValue(0.5, 300, 200, 1)).toBeGreaterThan(0.5);
    expect(scrubberTapValue(0.5, 100, 200, 1)).toBeLessThan(0.5);
  });

  it('点按整段跨度约走完全程，两端夹紧', () => {
    const span = 48 * 12.2 * 1;
    expect(scrubberTapValue(0, 200 + span, 200, 1)).toBe(1);
    expect(scrubberTapValue(1, 200 - span, 200, 1)).toBe(0);
    expect(scrubberTapValue(0.5, 200 + span * 2, 200, 1)).toBe(1);
  });

  it('sc 为 0 不动、不抛错', () => {
    expect(scrubberTapValue(0.3, 999, 200, 0)).toBe(0.3);
  });
});

describe('scrubberSnapValue（步进取整）', () => {
  it('默认 1 秒取整', () => {
    expect(scrubberSnapValue(12.4, 1)).toBe(12);
    expect(scrubberSnapValue(12.6, 1)).toBe(13);
  });

  it('step<=0 不取整', () => {
    expect(scrubberSnapValue(12.4, 0)).toBe(12.4);
    expect(scrubberSnapValue(12.4, -1)).toBe(12.4);
  });
});

describe('scrubberSecondsToRatio / scrubberRatioToSeconds', () => {
  it('秒与 0–1 互转', () => {
    expect(scrubberSecondsToRatio(90, 0, 180)).toBe(0.5);
    expect(scrubberRatioToSeconds(0.5, 0, 180)).toBe(90);
    expect(scrubberSecondsToRatio(0, 0, 180)).toBe(0);
    expect(scrubberSecondsToRatio(180, 0, 180)).toBe(1);
  });

  it('越界夹紧、max<=min 回落 0', () => {
    expect(scrubberSecondsToRatio(999, 0, 180)).toBe(1);
    expect(scrubberSecondsToRatio(-5, 0, 180)).toBe(0);
    expect(scrubberSecondsToRatio(10, 0, 0)).toBe(0);
    expect(scrubberRatioToSeconds(2, 0, 180)).toBe(180);
  });
});
