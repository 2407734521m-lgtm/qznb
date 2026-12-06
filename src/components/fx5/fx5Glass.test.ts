import { describe, expect, it } from 'vitest';
import {
  NAV_BLOB_MAX_PX,
  NAV_BLOB_MIN_PX,
  NAV_FOLLOW_MS,
  NAV_FOLLOW_REDUCED_MS,
  NAV_HIGHLIGHT_IDLE_OPACITY,
  NAV_HIGHLIGHT_MAX_OPACITY,
  NAV_HIGHLIGHT_REDUCED_MAX_OPACITY,
  NAV_SCROLL_CYCLE_PX,
  NAV_SCROLL_DRIFT_PCT,
  NAV_SCROLL_DRIFT_REDUCED_PCT,
  NAV_STRETCH_MAX_X,
  NAV_STRETCH_MIN_Y,
  NAV_STRETCH_MS,
  NAV_STRETCH_REDUCED_MAX_X,
  NAV_STRETCH_REDUCED_MIN_Y,
  NAV_STRETCH_REDUCED_MS,
  PANEL_BASE_MIN_ALPHA,
  PANEL_EDGE_BREATH_MS,
  PANEL_EDGE_BREATH_REDUCED_MS,
  PANEL_EDGE_MAX_OPACITY,
  PANEL_ECHO_MAX_INDEX,
  PANEL_ECHO_MAX_MS,
  PANEL_ECHO_REDUCED_MAX_MS,
  PANEL_SHEEN_MAX_DEG,
  PANEL_SWEEP_FROM_PCT,
  PANEL_SWEEP_MAX_OPACITY,
  PANEL_SWEEP_MS,
  PANEL_SWEEP_REDUCED_MAX_OPACITY,
  PANEL_SWEEP_REDUCED_MS,
  PANEL_SWEEP_TO_PCT,
  navBlobWidthPx,
  navFollowMs,
  navHighlightGeometry,
  navHighlightOpacity,
  navIdleDrift,
  navPointerFromClient,
  navScrollDriftXPct,
  navScrollPhase,
  navStretch,
  navStretchMs,
  normalizePanelIndex,
  panelEchoDelayMs,
  panelEdgeBreathMs,
  panelEdgeOpacity,
  panelGlassStops,
  panelSheenAngleDeg,
  panelSweepEased,
  panelSweepMs,
  panelSweepOpacity,
  panelSweepXPct,
  panelTintXPct,
} from './fx5GlassHelpers';

const RECT = { left: 100, top: 0, width: 200, height: 44 };

describe('navPointerFromClient（404 指针几何与贴近衰减）', () => {
  it('药丸内坐标归一、贴近为 1', () => {
    const center = navPointerFromClient(200, 22, RECT);
    expect(center.x01).toBe(0.5);
    expect(center.y01).toBe(0.5);
    expect(center.proximity01).toBe(1);
    const corner = navPointerFromClient(100, 0, RECT);
    expect(corner.x01).toBe(0);
    expect(corner.y01).toBe(0);
    expect(corner.proximity01).toBe(1);
  });

  it('药丸外按边距线性衰减，坐标夹到边缘', () => {
    const near = navPointerFromClient(86, 22, RECT); // 左侧 14px 外（边距 28）
    expect(near.x01).toBe(0);
    expect(near.proximity01).toBeCloseTo(0.5, 6);
    const far = navPointerFromClient(0, 22, RECT);
    expect(far.proximity01).toBe(0);
    const below = navPointerFromClient(200, 44 + 28, RECT);
    expect(below.proximity01).toBe(0);
    expect(below.y01).toBe(1);
  });

  it('矩形或坐标无效回中心且贴近 0', () => {
    expect(navPointerFromClient(10, 10, { left: 0, top: 0, width: 0, height: 44 })).toEqual({
      x01: 0.5, y01: 0.5, proximity01: 0,
    });
    expect(navPointerFromClient(Number.NaN, 10, RECT).proximity01).toBe(0);
    expect(navPointerFromClient(10, Number.POSITIVE_INFINITY, RECT).proximity01).toBe(0);
  });

  it('边距可调，异常边距回默认', () => {
    expect(navPointerFromClient(90, 22, RECT, 10).proximity01).toBe(0);
    expect(navPointerFromClient(95, 22, RECT, 10).proximity01).toBeCloseTo(0.5, 6);
    expect(navPointerFromClient(86, 22, RECT, Number.NaN).proximity01).toBeCloseTo(0.5, 6);
  });
});

describe('navScrollPhase / navScrollDriftXPct（404 滚动流动）', () => {
  it('相位按周期取模，负数与非有限回 0', () => {
    expect(navScrollPhase(0)).toBe(0);
    expect(navScrollPhase(120)).toBe(0.25);
    expect(navScrollPhase(NAV_SCROLL_CYCLE_PX)).toBe(0);
    expect(navScrollPhase(NAV_SCROLL_CYCLE_PX + 240)).toBe(0.5);
    expect(navScrollPhase(-80)).toBe(0);
    expect(navScrollPhase(Number.NaN)).toBe(0);
    expect(navScrollPhase(50, 100)).toBe(0.5);
    expect(navScrollPhase(50, 0)).toBeCloseTo(50 / NAV_SCROLL_CYCLE_PX, 6);
  });

  it('漂移正弦往返：四分点达幅度、半程回中', () => {
    expect(navScrollDriftXPct(0)).toBeCloseTo(0, 6);
    expect(navScrollDriftXPct(120)).toBeCloseTo(NAV_SCROLL_DRIFT_PCT, 6);
    expect(navScrollDriftXPct(240)).toBeCloseTo(0, 6);
    expect(navScrollDriftXPct(360)).toBeCloseTo(-NAV_SCROLL_DRIFT_PCT, 6);
    expect(navScrollDriftXPct(480)).toBeCloseTo(0, 6);
  });

  it('减弱动效漂移幅度收小但仍流动', () => {
    expect(navScrollDriftXPct(120, true)).toBeCloseTo(NAV_SCROLL_DRIFT_REDUCED_PCT, 6);
    expect(NAV_SCROLL_DRIFT_REDUCED_PCT).toBeGreaterThan(0);
    expect(NAV_SCROLL_DRIFT_REDUCED_PCT).toBeLessThan(NAV_SCROLL_DRIFT_PCT);
  });
});

describe('navStretch / navHighlightOpacity（404 收缩拉伸与亮度封顶）', () => {
  it('展开态不拉伸，收缩态横拉纵压', () => {
    expect(navStretch(false)).toEqual({ scaleX: 1, scaleY: 1 });
    expect(navStretch(true)).toEqual({ scaleX: NAV_STRETCH_MAX_X, scaleY: NAV_STRETCH_MIN_Y });
    expect(navStretch(true, true)).toEqual({
      scaleX: NAV_STRETCH_REDUCED_MAX_X, scaleY: NAV_STRETCH_REDUCED_MIN_Y,
    });
    expect(NAV_STRETCH_REDUCED_MAX_X).toBeLessThan(NAV_STRETCH_MAX_X);
    expect(NAV_STRETCH_REDUCED_MAX_X).toBeGreaterThan(1);
  });

  it('不透明度随贴近点亮、收缩微亮，永不超封顶', () => {
    expect(navHighlightOpacity(0, false)).toBeCloseTo(NAV_HIGHLIGHT_IDLE_OPACITY, 6);
    expect(navHighlightOpacity(1, false)).toBeGreaterThan(navHighlightOpacity(0, false));
    expect(navHighlightOpacity(0, true)).toBeGreaterThan(navHighlightOpacity(0, false));
    expect(navHighlightOpacity(1, true)).toBeLessThanOrEqual(NAV_HIGHLIGHT_MAX_OPACITY);
    expect(navHighlightOpacity(5, true)).toBeLessThanOrEqual(NAV_HIGHLIGHT_MAX_OPACITY);
    expect(navHighlightOpacity(1, true, true)).toBeLessThanOrEqual(NAV_HIGHLIGHT_REDUCED_MAX_OPACITY);
    expect(navHighlightOpacity(Number.NaN, false)).toBeCloseTo(NAV_HIGHLIGHT_IDLE_OPACITY, 6);
  });
});

describe('navHighlightGeometry（404 高光完整几何）', () => {
  it('无指针时走滚动漂移中心、纵向回中线', () => {
    const g = navHighlightGeometry({
      pointer: { x01: 0.5, y01: 0.5, proximity01: 0 },
      scrollY: 120,
      compact: false,
    });
    expect(g.xPct).toBeCloseTo(50 + NAV_SCROLL_DRIFT_PCT, 6);
    expect(g.yPct).toBe(50);
    expect(g.scaleX).toBe(1);
    expect(g.opacity).toBeCloseTo(NAV_HIGHLIGHT_IDLE_OPACITY, 6);
  });

  it('指针贴满时高光跟到指针位置，收缩态带拉伸', () => {
    const g = navHighlightGeometry({
      pointer: { x01: 0.8, y01: 0.25, proximity01: 1 },
      scrollY: 0,
      compact: true,
    });
    expect(g.xPct).toBeCloseTo(80, 6);
    expect(g.yPct).toBeCloseTo(25, 6);
    expect(g.scaleX).toBe(NAV_STRETCH_MAX_X);
    expect(g.scaleY).toBe(NAV_STRETCH_MIN_Y);
  });

  it('半贴近时在漂移中心与指针间混合', () => {
    const g = navHighlightGeometry({
      pointer: { x01: 1, y01: 0, proximity01: 0.5 },
      scrollY: 0,
      compact: false,
    });
    expect(g.xPct).toBeCloseTo(75, 6);
    expect(g.yPct).toBeCloseTo(25, 6);
  });

  it('位置与亮度永不越界（贴边指针也夹在药丸内）', () => {
    const g = navHighlightGeometry({
      pointer: { x01: 3, y01: -2, proximity01: 9 },
      scrollY: 99999,
      compact: true,
    });
    expect(g.xPct).toBeLessThanOrEqual(96);
    expect(g.xPct).toBeGreaterThanOrEqual(4);
    expect(g.yPct).toBeLessThanOrEqual(92);
    expect(g.yPct).toBeGreaterThanOrEqual(8);
    expect(g.opacity).toBeLessThanOrEqual(NAV_HIGHLIGHT_MAX_OPACITY);
  });
});

describe('navBlobWidthPx / navFollowMs / navStretchMs / navIdleDrift（404 尺寸与时序）', () => {
  it('光团宽度按比例夹取，减弱动效收小', () => {
    expect(navBlobWidthPx(400)).toBeCloseTo(168, 6);
    expect(navBlobWidthPx(100)).toBe(NAV_BLOB_MIN_PX);
    expect(navBlobWidthPx(2000)).toBe(NAV_BLOB_MAX_PX);
    expect(navBlobWidthPx(400, true)).toBeCloseTo(168 * 0.8, 6);
    expect(navBlobWidthPx(Number.NaN)).toBeGreaterThanOrEqual(NAV_BLOB_MIN_PX);
  });

  it('跟随与拉伸时序：减弱动效跟随更慢、拉伸对齐 359', () => {
    expect(navFollowMs(false)).toBe(NAV_FOLLOW_MS);
    expect(navFollowMs(true)).toBe(NAV_FOLLOW_REDUCED_MS);
    expect(NAV_FOLLOW_REDUCED_MS).toBeGreaterThan(NAV_FOLLOW_MS);
    expect(navStretchMs(false)).toBe(NAV_STRETCH_MS);
    expect(navStretchMs(true)).toBe(NAV_STRETCH_REDUCED_MS);
    expect(navStretchMs(false, 300)).toBe(300);
    expect(navStretchMs(true, 140)).toBe(140);
    expect(navStretchMs(false, 0)).toBe(NAV_STRETCH_MS);
    expect(navStretchMs(false, Number.NaN)).toBe(NAV_STRETCH_MS);
  });

  it('慢漂移减弱动效更慢更小但不静止', () => {
    const normal = navIdleDrift(false);
    const reduced = navIdleDrift(true);
    expect(reduced.durationMs).toBeGreaterThan(normal.durationMs);
    expect(reduced.amplitudePx).toBeGreaterThan(0);
    expect(reduced.amplitudePx).toBeLessThan(normal.amplitudePx);
  });
});

describe('normalizePanelIndex / panelEchoDelayMs / panelSheenAngleDeg / panelTintXPct（392 面板呼应）', () => {
  it('序号归一：负数与非有限回 0、封顶 7', () => {
    expect(normalizePanelIndex(0)).toBe(0);
    expect(normalizePanelIndex(2)).toBe(2);
    expect(normalizePanelIndex(2.9)).toBe(2);
    expect(normalizePanelIndex(-1)).toBe(0);
    expect(normalizePanelIndex(Number.NaN)).toBe(0);
    expect(normalizePanelIndex(99)).toBe(PANEL_ECHO_MAX_INDEX);
  });

  it('呼应延迟随序号递增并封顶，减弱动效步进更小', () => {
    expect(panelEchoDelayMs(0)).toBe(0);
    expect(panelEchoDelayMs(1)).toBe(90);
    expect(panelEchoDelayMs(3)).toBe(270);
    expect(panelEchoDelayMs(7)).toBe(PANEL_ECHO_MAX_MS);
    expect(panelEchoDelayMs(99)).toBe(PANEL_ECHO_MAX_MS);
    expect(panelEchoDelayMs(1, true)).toBe(60);
    expect(panelEchoDelayMs(7, true)).toBe(PANEL_ECHO_REDUCED_MAX_MS);
    expect(panelEchoDelayMs(-2)).toBe(0);
  });

  it('扫光角度随序号微转并封顶', () => {
    expect(panelSheenAngleDeg(0)).toBe(104);
    expect(panelSheenAngleDeg(1)).toBe(109);
    expect(panelSheenAngleDeg(3)).toBe(119);
    expect(panelSheenAngleDeg(7)).toBe(PANEL_SHEEN_MAX_DEG);
    expect(panelSheenAngleDeg(99)).toBe(PANEL_SHEEN_MAX_DEG);
  });

  it('色泽光晕横位置随序号左移并有下限', () => {
    expect(panelTintXPct(0)).toBe(78);
    expect(panelTintXPct(1)).toBe(74);
    expect(panelTintXPct(3)).toBe(66);
    expect(panelTintXPct(7)).toBe(50);
    expect(panelTintXPct(99)).toBe(50);
  });
});

describe('panelSweepMs / panelSweepEased / panelSweepXPct / panelSweepOpacity（392 展开扫光）', () => {
  it('减弱动效扫光更慢但仍完整扫过', () => {
    expect(panelSweepMs(false)).toBe(PANEL_SWEEP_MS);
    expect(panelSweepMs(true)).toBe(PANEL_SWEEP_REDUCED_MS);
    expect(PANEL_SWEEP_REDUCED_MS).toBeGreaterThan(PANEL_SWEEP_MS);
  });

  it('缓动端点精确、中点过半、越界夹紧、单调递增', () => {
    expect(panelSweepEased(0)).toBe(0);
    expect(panelSweepEased(1)).toBe(1);
    expect(panelSweepEased(0.5)).toBeCloseTo(0.5, 6);
    expect(panelSweepEased(-1)).toBe(0);
    expect(panelSweepEased(2)).toBe(1);
    expect(panelSweepEased(0.25)).toBeLessThan(panelSweepEased(0.5));
    expect(panelSweepEased(0.5)).toBeLessThan(panelSweepEased(0.75));
  });

  it('光带行程端点精确穿过面板', () => {
    expect(panelSweepXPct(0)).toBe(PANEL_SWEEP_FROM_PCT);
    expect(panelSweepXPct(1)).toBe(PANEL_SWEEP_TO_PCT);
    expect(panelSweepXPct(0.5)).toBeCloseTo((PANEL_SWEEP_FROM_PCT + PANEL_SWEEP_TO_PCT) / 2, 6);
    expect(panelSweepXPct(2)).toBe(PANEL_SWEEP_TO_PCT);
  });

  it('光带亮度钟形：两端 0、中段达封顶，减弱更淡', () => {
    expect(panelSweepOpacity(0)).toBeCloseTo(0, 6);
    expect(panelSweepOpacity(1)).toBeCloseTo(0, 6);
    expect(panelSweepOpacity(0.5)).toBeCloseTo(PANEL_SWEEP_MAX_OPACITY, 6);
    expect(panelSweepOpacity(0.5, true)).toBeCloseTo(PANEL_SWEEP_REDUCED_MAX_OPACITY, 6);
    expect(panelSweepOpacity(0.25)).toBeGreaterThan(0);
    expect(panelSweepOpacity(0.25)).toBeLessThan(PANEL_SWEEP_MAX_OPACITY);
    expect(panelSweepOpacity(Number.NaN)).toBeCloseTo(0, 6);
  });
});

describe('panelEdgeBreathMs / panelEdgeOpacity / panelGlassStops（392 边缘光与玻璃底）', () => {
  it('边缘呼吸减弱动效更慢', () => {
    expect(panelEdgeBreathMs(false)).toBe(PANEL_EDGE_BREATH_MS);
    expect(panelEdgeBreathMs(true)).toBe(PANEL_EDGE_BREATH_REDUCED_MS);
    expect(PANEL_EDGE_BREATH_REDUCED_MS).toBeGreaterThan(PANEL_EDGE_BREATH_MS);
  });

  it('边缘亮度呼吸且永不超封顶，减弱幅度更小', () => {
    expect(panelEdgeOpacity(0)).toBeCloseTo(0.5, 6);
    expect(panelEdgeOpacity(0.25)).toBeCloseTo(0.68, 6);
    expect(panelEdgeOpacity(0.75)).toBeCloseTo(0.32, 6);
    expect(panelEdgeOpacity(0.25, true)).toBeCloseTo(0.6, 6);
    for (const phase of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1, 2, -1]) {
      expect(panelEdgeOpacity(phase)).toBeLessThanOrEqual(PANEL_EDGE_MAX_OPACITY);
      expect(panelEdgeOpacity(phase)).toBeGreaterThanOrEqual(0);
    }
  });

  it('玻璃底每一档够实，深字浅底对比有底线', () => {
    const stops = panelGlassStops();
    expect(stops.length).toBe(3);
    expect(stops[0].posPct).toBe(0);
    expect(stops[stops.length - 1].posPct).toBe(100);
    for (const stop of stops) {
      expect(stop.alpha).toBeGreaterThanOrEqual(PANEL_BASE_MIN_ALPHA);
      expect(stop.alpha).toBeLessThanOrEqual(1);
    }
    // 中段最透、上实下实（清透玻璃的纵深）
    expect(stops[1].alpha).toBeLessThan(stops[0].alpha);
    expect(stops[1].alpha).toBeLessThan(stops[2].alpha);
  });
});
