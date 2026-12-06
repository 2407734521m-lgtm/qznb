import { describe, expect, it } from 'vitest';
import {
  DOME_MAX_RENDER,
  DOME_PITCH_LIMIT_DEG,
  DOME_PITCH_LIMIT_REDUCED_DEG,
  domeAutoSpeedDegPerSec,
  domeClampPitch,
  domeDragDelta,
  domeFacing,
  domeInertiaStep,
  domeIsClick,
  domeNudgeVelocity,
  domePositions,
  domeRadiusPx,
  domeRenderCount,
  domeRingCounts,
  domeSphereTransform,
  domeTileShade,
  domeTileTransform,
  fluidBlobPx,
  fluidHighlightState,
  fluidIdleDrift,
  fluidPointerPosition,
  fluidTransitionMs,
  macbookFrame,
  macbookProgress,
  macbookTrackHeightVh,
  macbookUiReveal,
  stageEaseInOutCubic,
  stageFrameDtMs,
} from './fx4StageHelpers';

describe('domeRenderCount / domeRingCounts（240 渲染封顶与分环）', () => {
  it('渲染封顶 24 张，负数与异常回落 0', () => {
    expect(domeRenderCount(100)).toBe(DOME_MAX_RENDER);
    expect(domeRenderCount(24)).toBe(24);
    expect(domeRenderCount(5)).toBe(5);
    expect(domeRenderCount(0)).toBe(0);
    expect(domeRenderCount(-3)).toBe(0);
    expect(domeRenderCount(Number.NaN)).toBe(0);
  });

  it('各环张数总和恒等于渲染张数', () => {
    for (const total of [1, 3, 8, 9, 12, 16, 17, 24, 60]) {
      const counts = domeRingCounts(total);
      expect(counts.reduce((sum, v) => sum + v, 0)).toBe(domeRenderCount(total));
    }
  });

  it('环数随张数增长：单环→双环→三环，满员时赤道环最密', () => {
    expect(domeRingCounts(6)).toHaveLength(1);
    expect(domeRingCounts(12)).toHaveLength(2);
    expect(domeRingCounts(14)).toHaveLength(3);
    const full = domeRingCounts(24);
    expect(full).toHaveLength(3);
    expect(full[1]).toBeGreaterThan(full[0]);
    expect(full[1]).toBeGreaterThan(full[2]);
    expect(Math.min(...full)).toBeGreaterThanOrEqual(1);
  });

  it('空列表无环', () => {
    expect(domeRingCounts(0)).toEqual([]);
    expect(domePositions(0)).toEqual([]);
  });
});

describe('domePositions（240 球面几何）', () => {
  it('位置数等于渲染张数且不超过封顶', () => {
    expect(domePositions(24)).toHaveLength(24);
    expect(domePositions(80)).toHaveLength(DOME_MAX_RENDER);
    expect(domePositions(4)).toHaveLength(4);
  });

  it('经度落在 0..360 且同环均分、相邻环错开', () => {
    const positions = domePositions(24);
    for (const pos of positions) {
      expect(pos.thetaDeg).toBeGreaterThanOrEqual(0);
      expect(pos.thetaDeg).toBeLessThan(360);
    }
    const ring1 = positions.filter(p => p.ring === 1);
    const gap = ring1[1].thetaDeg - ring1[0].thetaDeg;
    expect(gap).toBeCloseTo(360 / ring1.length, 1);
    const ring0First = positions.find(p => p.ring === 0);
    const ring1First = positions.find(p => p.ring === 1);
    expect(ring1First?.thetaDeg).not.toBe(ring0First?.thetaDeg);
  });

  it('顶环 phi 最大（纵向位置 y=-R·sin(phi)，顶环在屏幕上方）', () => {
    const positions = domePositions(24);
    const phis = [0, 1, 2].map(ring => positions.find(p => p.ring === ring)?.phiDeg ?? 0);
    expect(phis[0]).toBeGreaterThan(phis[1]);
    expect(phis[1]).toBeGreaterThan(phis[2]);
    expect(phis[0]).toBeGreaterThan(0);
    expect(phis[2]).toBeLessThan(0);
  });

  it('半径随舞台宽度伸缩封顶，减弱动效略收小', () => {
    expect(domeRadiusPx(360)).toBeGreaterThan(domeRadiusPx(240));
    expect(domeRadiusPx(2000)).toBe(200);
    expect(domeRadiusPx(100)).toBe(130);
    expect(domeRadiusPx(360, true)).toBeLessThan(domeRadiusPx(360));
    expect(domeRadiusPx(Number.NaN)).toBeGreaterThan(0);
  });

  it('定位 transform 含经纬度与半径', () => {
    const [pos] = domePositions(24);
    const transform = domeTileTransform(pos, 240);
    expect(transform).toContain(`rotateY(${pos.thetaDeg}deg)`);
    expect(transform).toContain(`rotateX(${pos.phiDeg}deg)`);
    expect(transform).toContain('translateZ(240px)');
    expect(domeSphereTransform(30, -10)).toBe('rotateX(-10deg) rotateY(30deg)');
  });
});

describe('domeFacing / domeTileShade（240 朝向与定影）', () => {
  it('正对观者朝向为 1、背对为负、侧对近 0', () => {
    expect(domeFacing(0, 0, 0, 0)).toBeCloseTo(1, 3);
    expect(domeFacing(180, 0, 0, 0)).toBeCloseTo(-1, 3);
    expect(Math.abs(domeFacing(90, 0, 0, 0))).toBeLessThan(0.05);
  });

  it('穹顶转过经度后，迎面照片随之换位', () => {
    // 照片在经度 90°，穹顶转 -90° 后它来到正面。
    expect(domeFacing(90, 0, -90, 0)).toBeCloseTo(1, 3);
    expect(domeFacing(90, 0, 0, 0)).toBeLessThan(domeFacing(90, 0, -90, 0));
  });

  it('定影：正对最亮可点，背对隐藏不可点，侧对居中', () => {
    const front = domeTileShade(1);
    expect(front.opacity).toBe(1);
    expect(front.clickable).toBe(true);
    const back = domeTileShade(-0.6);
    expect(back.opacity).toBe(0);
    expect(back.clickable).toBe(false);
    const side = domeTileShade(0.3);
    expect(side.brightness).toBeLessThan(front.brightness);
    expect(side.scale).toBeLessThan(front.scale);
    expect(side.opacity).toBeGreaterThan(0);
  });

  it('减弱动效定影落差收小但层次仍在', () => {
    const normal = domeTileShade(0.3);
    const reduced = domeTileShade(0.3, true);
    expect(reduced.brightness).toBeGreaterThan(normal.brightness);
    expect(reduced.brightness).toBeLessThan(domeTileShade(1, true).brightness);
  });
});

describe('domeDragDelta / domeInertiaStep（240 拖动与惯性时序）', () => {
  it('横拖转经度、纵拖转纬度且方向正确', () => {
    const right = domeDragDelta(60, 0, 360);
    expect(right.yawDeg).toBeGreaterThan(0);
    expect(right.pitchDeg).toBe(0);
    const down = domeDragDelta(0, 60, 360);
    expect(down.pitchDeg).toBeLessThan(0);
    expect(Math.abs(down.pitchDeg)).toBeLessThan(Math.abs(domeDragDelta(60, 0, 360).yawDeg));
  });

  it('俯仰夹紧在可读范围，减弱动效范围更小', () => {
    expect(domeClampPitch(90)).toBe(DOME_PITCH_LIMIT_DEG);
    expect(domeClampPitch(-90)).toBe(-DOME_PITCH_LIMIT_DEG);
    expect(domeClampPitch(90, true)).toBe(DOME_PITCH_LIMIT_REDUCED_DEG);
    expect(domeClampPitch(10)).toBe(10);
  });

  it('惯性随时间衰减且本帧转角为正（同向滑行）', () => {
    const step = domeInertiaStep(200, 16);
    expect(step.velocityDegPerSec).toBeLessThan(200);
    expect(step.velocityDegPerSec).toBeGreaterThan(0);
    expect(step.deltaDeg).toBeGreaterThan(0);
    const later = domeInertiaStep(step.velocityDegPerSec, 16);
    expect(later.velocityDegPerSec).toBeLessThan(step.velocityDegPerSec);
  });

  it('减弱动效惯性收得更快，角速度与帧间隔都被夹紧', () => {
    expect(domeInertiaStep(200, 16, true).velocityDegPerSec)
      .toBeLessThan(domeInertiaStep(200, 16).velocityDegPerSec);
    expect(domeInertiaStep(9999, 16).velocityDegPerSec).toBeLessThanOrEqual(340);
    expect(domeInertiaStep(200, 9999).deltaDeg).toBeLessThanOrEqual(340 * 0.05);
    expect(domeInertiaStep(200, 0).deltaDeg).toBe(0);
  });

  it('自动旋转减弱动效放慢不停摆；按钮冲量方向正确', () => {
    expect(domeAutoSpeedDegPerSec(true)).toBeGreaterThan(0);
    expect(domeAutoSpeedDegPerSec(true)).toBeLessThan(domeAutoSpeedDegPerSec());
    expect(domeNudgeVelocity(1)).toBeGreaterThan(0);
    expect(domeNudgeVelocity(-1)).toBeLessThan(0);
    expect(Math.abs(domeNudgeVelocity(1, true))).toBeLessThan(Math.abs(domeNudgeVelocity(1)));
  });

  it('点按与拖动的分界', () => {
    expect(domeIsClick(0)).toBe(true);
    expect(domeIsClick(7)).toBe(true);
    expect(domeIsClick(8)).toBe(false);
    expect(domeIsClick(-30)).toBe(false);
  });

  it('帧间隔夹紧 0..50ms', () => {
    expect(stageFrameDtMs(1000, 1016)).toBe(16);
    expect(stageFrameDtMs(1000, 5000)).toBe(50);
    expect(stageFrameDtMs(1000, 900)).toBe(0);
  });
});

describe('macbookProgress / macbookFrame（357 滚动展开）', () => {
  it('粘性段进度：顶边抵达视口顶为 0、底边抵达视口底为 1', () => {
    const vh = 800;
    const height = 2350;
    expect(macbookProgress(0, height, vh)).toBe(0);
    expect(macbookProgress(-(height - vh), height, vh)).toBe(1);
    expect(macbookProgress(-(height - vh) / 2, height, vh)).toBeCloseTo(0.5, 3);
    expect(macbookProgress(300, height, vh)).toBe(0);
    expect(macbookProgress(-99999, height, vh)).toBe(1);
  });

  it('轨道短于视口时按进入程度回落，视口异常直接展开', () => {
    expect(macbookProgress(400, 600, 800)).toBeCloseTo(0.5, 3);
    expect(macbookProgress(0, 600, 0)).toBe(1);
  });

  it('倾角随进度展开到正对，单调收拢不冲过 0', () => {
    const start = macbookFrame(0);
    const mid = macbookFrame(0.5);
    const end = macbookFrame(1);
    expect(start.lidRotateXDeg).toBeGreaterThan(mid.lidRotateXDeg);
    expect(mid.lidRotateXDeg).toBeGreaterThan(end.lidRotateXDeg);
    expect(end.lidRotateXDeg).toBe(0);
    expect(end.screenScale).toBe(1);
    expect(end.screenYpx).toBe(0);
    expect(end.screenOpacity).toBe(1);
    expect(end.progressScaleX).toBe(1);
    expect(end.hintOpacity).toBe(0);
  });

  it('减弱动效幅度收小但仍展开到正对', () => {
    const normal = macbookFrame(0);
    const reduced = macbookFrame(0, true);
    expect(reduced.lidRotateXDeg).toBeGreaterThan(0);
    expect(reduced.lidRotateXDeg).toBeLessThan(normal.lidRotateXDeg);
    expect(reduced.screenOpacity).toBeGreaterThan(normal.screenOpacity);
    expect(macbookFrame(1, true).lidRotateXDeg).toBe(0);
    expect(macbookTrackHeightVh(true)).toBeLessThan(macbookTrackHeightVh());
  });

  it('缓动两端落定、中点过半程', () => {
    expect(stageEaseInOutCubic(0)).toBe(0);
    expect(stageEaseInOutCubic(1)).toBe(1);
    expect(stageEaseInOutCubic(0.5)).toBeCloseTo(0.5, 3);
    expect(stageEaseInOutCubic(-2)).toBe(0);
    expect(stageEaseInOutCubic(9)).toBe(1);
  });
});

describe('macbookUiReveal（357 屏幕界面逐行显影）', () => {
  it('逐行错峰：同进度下靠前的行更显影', () => {
    const first = macbookUiReveal(0.45, 0);
    const third = macbookUiReveal(0.45, 2);
    expect(first.opacity).toBeGreaterThan(third.opacity);
    expect(first.yPx).toBeLessThan(third.yPx);
  });

  it('进度走满时各行落定（含第 8 个显影项），起始时未显影', () => {
    for (let i = 0; i < 8; i += 1) {
      expect(macbookUiReveal(1, i).opacity).toBe(1);
      expect(macbookUiReveal(1, i).yPx).toBe(0);
      expect(macbookUiReveal(0, i).opacity).toBeLessThan(0.2);
    }
  });

  it('减弱动效位移收小、起始更可见', () => {
    expect(macbookUiReveal(0, 0, true).yPx).toBeLessThan(macbookUiReveal(0, 0).yPx);
    expect(macbookUiReveal(0, 0, true).opacity).toBeGreaterThan(macbookUiReveal(0, 0).opacity);
  });
});

describe('fluidPointerPosition / fluidHighlightState（241 流体高光几何）', () => {
  const rect = { left: 100, top: 600, width: 360, height: 56 };

  it('指针坐标换算为 Dock 内相对位置', () => {
    const center = fluidPointerPosition(280, 628, rect);
    expect(center.xPx).toBe(180);
    expect(center.yPx).toBe(28);
    expect(center.xPct).toBe(50);
    expect(center.inside).toBe(true);
  });

  it('越界坐标夹进 Dock 范围并标记不在内', () => {
    const out = fluidPointerPosition(9999, -50, rect);
    expect(out.xPx).toBe(360);
    expect(out.yPx).toBe(0);
    expect(out.inside).toBe(false);
  });

  it('矩形异常回落正中心', () => {
    const fallback = fluidPointerPosition(10, 10, { left: 0, top: 0, width: 0, height: 0 });
    expect(fallback.xPct).toBe(50);
    expect(fallback.inside).toBe(false);
  });

  it('有指针时高光跟随指针，无指针时回中心淡下', () => {
    const pos = fluidPointerPosition(370, 628, rect);
    const active = fluidHighlightState(pos, true, 360, 56);
    expect(active.xPx).toBe(270);
    expect(active.opacity).toBeGreaterThan(0.8);
    const idle = fluidHighlightState(pos, false, 360, 56);
    expect(idle.xPx).toBe(180);
    expect(idle.yPx).toBe(28);
    expect(idle.opacity).toBeLessThan(active.opacity);
  });

  it('高光不透明度封顶 0.85，减弱动效行程与强度都收小', () => {
    const pos = fluidPointerPosition(460, 656, rect);
    const normal = fluidHighlightState(pos, true, 360, 56);
    const reduced = fluidHighlightState(pos, true, 360, 56, true);
    expect(normal.opacity).toBeLessThanOrEqual(0.85);
    expect(reduced.opacity).toBeLessThan(normal.opacity);
    // 指针在右下角：减弱动效时高光更靠近中心。
    expect(reduced.xPx).toBeLessThan(normal.xPx);
    expect(reduced.yPx).toBeLessThan(normal.yPx);
    expect(reduced.scale).toBeLessThan(normal.scale);
  });

  it('漂移与过渡参数：减弱动效更慢更小但不停', () => {
    expect(fluidIdleDrift(true).amplitudePx).toBeGreaterThan(0);
    expect(fluidIdleDrift(true).amplitudePx).toBeLessThan(fluidIdleDrift().amplitudePx);
    expect(fluidIdleDrift(true).durationMs).toBeGreaterThan(fluidIdleDrift().durationMs);
    expect(fluidTransitionMs(true)).toBeGreaterThan(fluidTransitionMs());
    expect(fluidBlobPx(true)).toBeLessThan(fluidBlobPx());
  });
});
