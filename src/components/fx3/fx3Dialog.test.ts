import { describe, expect, it } from 'vitest';
import { popoverPlacement } from './Popover';

// 视口 390x844（手机竖屏），浮层 264x180，触发点 120x36
const VIEWPORT = { width: 390, height: 844 };
const SIZE = { width: 264, height: 180 };

describe('popoverPlacement（Popover 上下翻转判定）', () => {
  it('下方空间足够时放下方，顶边在触发点下沿 + gap', () => {
    const p = popoverPlacement({ top: 100, left: 135, width: 120, height: 36 }, SIZE, VIEWPORT);
    expect(p.side).toBe('bottom');
    expect(p.top).toBe(100 + 36 + 8);
  });

  it('下方放不下且上方更宽敞时翻到上方', () => {
    const p = popoverPlacement({ top: 760, left: 135, width: 120, height: 36 }, SIZE, VIEWPORT);
    expect(p.side).toBe('top');
    expect(p.top).toBe(760 - 180 - 8);
  });

  it('两边都放不下时选更宽敞的一边（下方更宽敞仍放下方）', () => {
    // 视口高 300：触发点在 60 处，下方空间 300-96-8-10=186，上方 42；浮层高 220 两边都放不下
    const p = popoverPlacement(
      { top: 60, left: 135, width: 120, height: 36 },
      { width: 264, height: 220 },
      { width: 390, height: 300 },
    );
    expect(p.side).toBe('bottom');
  });

  it('两边都放不下且上方更宽敞时翻上方，顶边钳制在边距内', () => {
    const p = popoverPlacement(
      { top: 200, left: 135, width: 120, height: 36 },
      { width: 264, height: 220 },
      { width: 390, height: 300 },
    );
    expect(p.side).toBe('top');
    expect(p.top).toBe(10); // 200-220-8=-28 → 钳到 margin 10
  });

  it('横向居中对准触发点中心', () => {
    const p = popoverPlacement({ top: 100, left: 135, width: 120, height: 36 }, SIZE, VIEWPORT);
    expect(p.left).toBe(135 + 60 - 132);
    expect(p.originX).toBe(132);
  });

  it('触发点贴左边缘时 left 钳到边距，箭头仍指向触发点', () => {
    const p = popoverPlacement({ top: 100, left: 0, width: 60, height: 36 }, SIZE, VIEWPORT);
    expect(p.left).toBe(10);
    expect(p.originX).toBe(30 - 10);
  });

  it('触发点贴右边缘时 left 钳到右边界内', () => {
    const p = popoverPlacement({ top: 100, left: 330, width: 60, height: 36 }, SIZE, VIEWPORT);
    expect(p.left).toBe(390 - 264 - 10);
    expect(p.originX).toBe(360 - (390 - 264 - 10));
  });

  it('箭头位置钳制在浮层内（不贴死边角）', () => {
    const p = popoverPlacement({ top: 100, left: 0, width: 10, height: 36 }, SIZE, VIEWPORT);
    expect(p.originX).toBe(18);
  });

  it('自定义 gap / margin 生效', () => {
    const p = popoverPlacement({ top: 100, left: 135, width: 120, height: 36 }, SIZE, VIEWPORT, 12, 16);
    expect(p.top).toBe(100 + 36 + 12);
    const leftEdge = popoverPlacement({ top: 100, left: 0, width: 60, height: 36 }, SIZE, VIEWPORT, 12, 16);
    expect(leftEdge.left).toBe(16);
  });

  it('非有限输入不产生 NaN', () => {
    const p = popoverPlacement(
      { top: Number.NaN, left: Number.POSITIVE_INFINITY, width: Number.NaN, height: 36 },
      SIZE,
      VIEWPORT,
    );
    expect(Number.isFinite(p.top)).toBe(true);
    expect(Number.isFinite(p.left)).toBe(true);
    expect(Number.isFinite(p.originX)).toBe(true);
  });
});
