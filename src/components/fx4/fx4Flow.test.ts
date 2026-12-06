import { describe, expect, it } from 'vitest';
import {
  EVENT_GRADIENT_VARIANTS,
  PIXEL_CELL_MS,
  PIXEL_COLS,
  PIXEL_ROWS,
  PIXEL_TOTAL_MAX_MS,
  PIXEL_TOTAL_REDUCED_MS,
  diaBaseDelayMs,
  diaCharDelayMs,
  diaCharDurationMs,
  diaSkew,
  diaTotalMs,
  easeOutCubic,
  eventDateBadge,
  eventGradientVariant,
  eventWatermarkChar,
  laserBeams,
  laserIntroMs,
  pickEventCoverUrl,
  pixelCellClipPath,
  pixelCellDelayMs,
  pixelCells,
  pixelJitter,
  pixelTransitionTotalMs,
  scrollExpandClipPath,
  scrollExpandFrame,
  scrollExpandProgress,
  splitDiaChars,
} from './fx4FlowHelpers';

describe('scrollExpandProgress（221 滚动进度）', () => {
  it('卡片在视口下方时为 0、到达展开区为 1、中间单调', () => {
    const vh = 800;
    expect(scrollExpandProgress(vh * 0.94, vh)).toBe(0);
    expect(scrollExpandProgress(vh * 1.4, vh)).toBe(0);
    expect(scrollExpandProgress(vh * 0.38, vh)).toBe(1);
    expect(scrollExpandProgress(0, vh)).toBe(1);
    let prev = -1;
    for (let top = vh; top >= 0; top -= 40) {
      const p = scrollExpandProgress(top, vh);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });

  it('视口高度异常回落全展开，不留半截图', () => {
    expect(scrollExpandProgress(100, 0)).toBe(1);
    expect(scrollExpandProgress(100, Number.NaN)).toBe(1);
    expect(Number.isFinite(scrollExpandProgress(Number.NaN, 800))).toBe(true);
  });
});

describe('scrollExpandFrame（221 展开帧）', () => {
  it('进度 0 时内缩大圆角，进度 1 时全宽归位', () => {
    const from = scrollExpandFrame(0, false);
    const to = scrollExpandFrame(1, false);
    expect(from.insetXPct).toBeGreaterThan(0);
    expect(from.insetYPct).toBeGreaterThan(0);
    expect(from.radiusPx).toBeGreaterThan(to.radiusPx);
    expect(from.scale).toBeGreaterThan(1);
    expect(from.opacity).toBeLessThan(1);
    expect(to.insetXPct).toBe(0);
    expect(to.insetYPct).toBe(0);
    expect(to.scale).toBe(1);
    expect(to.opacity).toBe(1);
    expect(to.radiusPx).toBe(12);
  });

  it('中间进度内缩单调减小，高光从左扫到右', () => {
    let prevInset = Number.POSITIVE_INFINITY;
    let prevSheen = -2;
    for (let p = 0; p <= 1; p += 0.1) {
      const f = scrollExpandFrame(p, false);
      expect(f.insetXPct).toBeLessThanOrEqual(prevInset);
      expect(f.sheen).toBeGreaterThanOrEqual(prevSheen);
      prevInset = f.insetXPct;
      prevSheen = f.sheen;
    }
    expect(scrollExpandFrame(0, false).sheen).toBe(-1);
    expect(scrollExpandFrame(1, false).sheen).toBe(1);
  });

  it('减弱动效幅度减半但仍展开（进度 0 仍有内缩、进度 1 全宽）', () => {
    const full = scrollExpandFrame(0, false);
    const reduced = scrollExpandFrame(0, true);
    expect(reduced.insetXPct).toBeGreaterThan(0);
    expect(reduced.insetXPct).toBeLessThan(full.insetXPct);
    expect(reduced.scale).toBeGreaterThan(1);
    expect(reduced.scale).toBeLessThan(full.scale);
    expect(reduced.opacity).toBeGreaterThan(full.opacity);
    expect(scrollExpandFrame(1, true).insetXPct).toBe(0);
  });

  it('clip-path 字符串含 inset 与 round 圆角', () => {
    const clip = scrollExpandClipPath(scrollExpandFrame(0.5, false));
    expect(clip.startsWith('inset(')).toBe(true);
    expect(clip).toContain('round');
    expect(clip).toContain('px)');
  });

  it('easeOutCubic 端点与单调', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    expect(easeOutCubic(Number.NaN)).toBe(0);
  });
});

describe('pickEventCoverUrl（221 封面选取）', () => {
  it('接受 http(s)/data/blob/站内路径，字段优先级 cover_url 优先', () => {
    expect(pickEventCoverUrl({ cover_url: 'https://x.test/a.jpg' })).toBe('https://x.test/a.jpg');
    expect(pickEventCoverUrl({ image_url: '/img/a.png' })).toBe('/img/a.png');
    expect(pickEventCoverUrl({ photo_url: 'data:image/png;base64,AA' })).toBe('data:image/png;base64,AA');
    expect(pickEventCoverUrl({ cover_url: 'https://x.test/a.jpg', image_url: '/b.png' })).toBe('https://x.test/a.jpg');
  });

  it('无图/空串/危险协议一律回落 null（走渐变占位）', () => {
    expect(pickEventCoverUrl({ id: 1, title: '春游' })).toBeNull();
    expect(pickEventCoverUrl({ cover_url: '   ' })).toBeNull();
    expect(pickEventCoverUrl({ cover_url: 'javascript:alert(1)' })).toBeNull();
    expect(pickEventCoverUrl({ cover_url: 42 })).toBeNull();
    expect(pickEventCoverUrl(null)).toBeNull();
    expect(pickEventCoverUrl(undefined)).toBeNull();
  });
});

describe('eventGradientVariant / eventWatermarkChar / eventDateBadge（221 占位）', () => {
  it('变体确定性：同 seed 同色且在范围内', () => {
    expect(eventGradientVariant(7)).toBe(eventGradientVariant(7));
    expect(eventGradientVariant('春游')).toBe(eventGradientVariant('春游'));
    for (let i = 0; i < 40; i += 1) {
      const v = eventGradientVariant(i);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(EVENT_GRADIENT_VARIANTS);
    }
    expect(eventGradientVariant(null)).toBe(eventGradientVariant(''));
  });

  it('水印取标题首字，空标题回落「活」', () => {
    expect(eventWatermarkChar('春游野餐')).toBe('春');
    expect(eventWatermarkChar('  运动会')).toBe('运');
    expect(eventWatermarkChar('')).toBe('活');
    expect(eventWatermarkChar(null)).toBe('活');
  });

  it('日期标格式化 M月D日，无效回落待定', () => {
    expect(eventDateBadge('2026-04-05T10:00:00')).toBe('4月5日');
    expect(eventDateBadge(null)).toBe('时间待定');
    expect(eventDateBadge('not-a-date')).toBe('时间待定');
  });
});

describe('pixelCellClipPath / pixelCells（214 网格）', () => {
  it('左上格与右下格裁剪正确', () => {
    expect(pixelCellClipPath(0, 0)).toBe('inset(0% 87.5% 83.33% 0%)');
    expect(pixelCellClipPath(PIXEL_COLS - 1, PIXEL_ROWS - 1)).toBe('inset(83.33% 0% 0% 87.5%)');
  });

  it('越界坐标钳制不越界', () => {
    expect(pixelCellClipPath(-3, 99)).toBe(pixelCellClipPath(0, PIXEL_ROWS - 1));
    expect(pixelCellClipPath(Number.NaN, Number.NaN)).toBe(pixelCellClipPath(0, 0));
  });

  it('格子总数为 cols×rows 且 key 唯一', () => {
    const cells = pixelCells();
    expect(cells.length).toBe(PIXEL_COLS * PIXEL_ROWS);
    expect(new Set(cells.map(c => c.key)).size).toBe(cells.length);
  });
});

describe('pixelCellDelayMs / pixelTransitionTotalMs（214 节奏）', () => {
  it('总时长封顶 450ms，减弱动效 240ms 仍逐格', () => {
    expect(pixelTransitionTotalMs(false)).toBe(PIXEL_TOTAL_MAX_MS);
    expect(pixelTransitionTotalMs(false)).toBeLessThanOrEqual(450);
    expect(pixelTransitionTotalMs(true)).toBe(PIXEL_TOTAL_REDUCED_MS);
    expect(pixelTransitionTotalMs(true)).toBeGreaterThan(PIXEL_CELL_MS);
  });

  it('每格延迟 + 单格时长不超过总时长', () => {
    for (const reduce of [false, true]) {
      for (const dir of [1, -1] as const) {
        for (const cell of pixelCells()) {
          const d = pixelCellDelayMs(cell.col, cell.row, reduce, dir);
          expect(d).toBeGreaterThanOrEqual(0);
          expect(d + PIXEL_CELL_MS).toBeLessThanOrEqual(pixelTransitionTotalMs(reduce) + 1);
        }
      }
    }
  });

  it('下一张波前左→右、上一张右→左（同行首尾格对比）', () => {
    const row = 2;
    const leftNext = pixelCellDelayMs(0, row, false, 1);
    const rightNext = pixelCellDelayMs(PIXEL_COLS - 1, row, false, 1);
    expect(rightNext).toBeGreaterThan(leftNext);
    const leftPrev = pixelCellDelayMs(0, row, false, -1);
    const rightPrev = pixelCellDelayMs(PIXEL_COLS - 1, row, false, -1);
    expect(leftPrev).toBeGreaterThan(rightPrev);
  });

  it('抖动确定性且在 0..1', () => {
    expect(pixelJitter(3, 4)).toBe(pixelJitter(3, 4));
    for (let c = 0; c < PIXEL_COLS; c += 1) {
      for (let r = 0; r < PIXEL_ROWS; r += 1) {
        const j = pixelJitter(c, r);
        expect(j).toBeGreaterThanOrEqual(0);
        expect(j).toBeLessThan(1);
      }
    }
  });

  it('异常坐标不产生 NaN 延迟', () => {
    expect(Number.isFinite(pixelCellDelayMs(Number.NaN, Number.NaN, false, 1))).toBe(true);
    expect(pixelCellDelayMs(-5, 99, true, -1)).toBeGreaterThanOrEqual(0);
  });
});

describe('laserBeams / laserIntroMs（208 激光编排）', () => {
  it('四道束：冷蓝为主、恰一道莓红，参数合法', () => {
    const beams = laserBeams(false);
    expect(beams.length).toBe(4);
    expect(beams.filter(b => b.color.includes('180, 67, 85')).length).toBe(1);
    for (const b of beams) {
      expect(b.widthPx).toBeGreaterThan(0);
      expect(b.topPct).toBeGreaterThan(0);
      expect(b.topPct).toBeLessThan(100);
      expect(b.rotateDeg).toBeLessThan(0);
      expect(b.durationS).toBeGreaterThan(0);
      expect(b.opacity).toBeGreaterThan(0);
      expect(b.opacity).toBeLessThanOrEqual(0.55);
    }
  });

  it('各束速度/错峰不齐步（时长两两不同）', () => {
    const durations = laserBeams(false).map(b => b.durationS);
    expect(new Set(durations).size).toBe(durations.length);
  });

  it('减弱动效流速更慢、束更淡，但仍流动', () => {
    const full = laserBeams(false);
    const reduced = laserBeams(true);
    reduced.forEach((b, i) => {
      expect(b.durationS).toBeGreaterThan(full[i].durationS);
      expect(b.opacity).toBeGreaterThan(0);
      expect(b.opacity).toBeLessThan(full[i].opacity);
    });
    expect(laserIntroMs(false)).toBeGreaterThan(0);
    expect(laserIntroMs(true)).toBeLessThan(laserIntroMs(false));
  });
});

describe('DiaTextReveal 节奏（324 斜切显字）', () => {
  it('标题在激光背景之后显字（基础延迟大于 0 且小于背景入场后窗口）', () => {
    expect(diaBaseDelayMs(false)).toBeGreaterThan(0);
    expect(diaBaseDelayMs(false)).toBeLessThan(laserIntroMs(false) + 200);
    expect(diaBaseDelayMs(true)).toBeGreaterThan(0);
    expect(diaBaseDelayMs(true)).toBeLessThan(diaBaseDelayMs(false));
  });

  it('逐字延迟单调递增、首字等于基础延迟', () => {
    expect(diaCharDelayMs(0, false)).toBe(diaBaseDelayMs(false));
    let prev = -1;
    for (let i = 0; i < 6; i += 1) {
      const d = diaCharDelayMs(i, false);
      expect(d).toBeGreaterThan(prev);
      prev = d;
    }
    expect(diaCharDelayMs(-3, false)).toBe(diaBaseDelayMs(false));
    expect(Number.isFinite(diaCharDelayMs(Number.NaN, false))).toBe(true);
  });

  it('总时长 = 末字延迟 + 单字时长', () => {
    expect(diaTotalMs(2, false)).toBe(diaCharDelayMs(1, false) + diaCharDurationMs(false));
    expect(diaTotalMs(1, false)).toBe(diaCharDelayMs(0, false) + diaCharDurationMs(false));
    expect(diaTotalMs(0, false)).toBe(diaTotalMs(1, false));
  });

  it('减弱动效斜切收小但仍斜切、仍逐字', () => {
    const full = diaSkew(false);
    const reduced = diaSkew(true);
    expect(Math.abs(reduced.skewDeg)).toBeGreaterThan(0);
    expect(Math.abs(reduced.skewDeg)).toBeLessThan(Math.abs(full.skewDeg));
    expect(Math.abs(reduced.xEm)).toBeLessThan(Math.abs(full.xEm));
    expect(diaCharDurationMs(true)).toBeLessThan(diaCharDurationMs(false));
    expect(diaCharDurationMs(true)).toBeGreaterThan(0);
    expect(diaCharDelayMs(3, true)).toBeGreaterThan(diaCharDelayMs(0, true));
  });

  it('拆字复用 263 实现：拼回原文', () => {
    expect(splitDiaChars('发现')).toEqual(['发', '现']);
    expect(splitDiaChars('a b').join('')).toBe('a b');
  });
});
