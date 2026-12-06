import { describe, expect, it } from 'vitest';
import {
  MORPH_CARD_RADIUS, MORPH_MAX_MS, centeredTargetRect, clampMorphDurationMs,
  contentOpacityAt, estimateDialogSize, interpolateMorph, isUsableTriggerRect,
  lerpRect, morphContentTransition, morphDurationMs, morphEligible,
  morphStartRadius, morphTransform, morphTransition, parseRadiusPx,
  reducedMorphFrom, resolveMorphExit,
} from './fx5MorphHelpers';

// 视口 390x844（手机竖屏），弹窗卡 354x220 居中 → 目标 rect 左上角 (18, 312)
const VIEWPORT = { width: 390, height: 844 };
const CARD = { width: 354, height: 220 };
const TARGET = centeredTargetRect(CARD, VIEWPORT);
// 触发按钮：左下区域 120x48，中心 (80, 724)
const BUTTON = { left: 20, top: 700, width: 120, height: 48 };

describe('centeredTargetRect / estimateDialogSize（目标几何）', () => {
  it('卡片居中时目标 rect 左上角为视口中心减半宽高', () => {
    expect(TARGET).toEqual({ left: 18, top: 312, width: 354, height: 220 });
  });

  it('卡片大于视口时仍以视口中心对齐（左上角为负），异常尺寸不产生 NaN', () => {
    const big = centeredTargetRect({ width: 500, height: 900 }, VIEWPORT);
    expect(big.left).toBe((390 - 500) / 2);
    expect(big.top).toBe((844 - 900) / 2);
    const r = centeredTargetRect({ width: Number.NaN, height: 0 }, { width: 0, height: 0 });
    expect(Number.isFinite(r.left)).toBe(true);
    expect(r.width).toBeGreaterThan(0);
  });

  it('首帧估算与 dialog 既有口径一致：宽 min(400, vw-40) 下限 200、高 220', () => {
    expect(estimateDialogSize(VIEWPORT)).toEqual({ width: 350, height: 220 });
    expect(estimateDialogSize({ width: 1440, height: 900 }).width).toBe(400);
    expect(estimateDialogSize({ width: 200, height: 400 }).width).toBe(200);
  });
});

describe('morphTransform（FLIP 变形几何）', () => {
  it('位移为触发中心与目标中心之差，缩放为尺寸比', () => {
    const t = morphTransform(BUTTON, TARGET);
    expect(t.x).toBe(80 - 195);
    expect(t.y).toBe(724 - 422);
    expect(t.scaleX).toBeCloseTo(120 / 354, 3);
    expect(t.scaleY).toBeCloseTo(48 / 220, 3);
  });

  it('from 等于 to 时变换为恒等', () => {
    expect(morphTransform(TARGET, TARGET)).toEqual({ x: 0, y: 0, scaleX: 1, scaleY: 1 });
  });

  it('极端尺寸比被钳制（下限 0.08、上限 1.8），非有限输入不产生 NaN', () => {
    const tiny = morphTransform({ left: 0, top: 0, width: 1, height: 1 }, TARGET);
    expect(tiny.scaleX).toBe(0.08);
    expect(tiny.scaleY).toBe(0.08);
    const huge = morphTransform({ left: 0, top: 0, width: 2000, height: 2000 }, TARGET);
    expect(huge.scaleX).toBe(1.8);
    const bad = morphTransform(
      { left: Number.NaN, top: 0, width: Number.POSITIVE_INFINITY, height: 10 }, TARGET,
    );
    expect([bad.x, bad.y, bad.scaleX, bad.scaleY].every(Number.isFinite)).toBe(true);
  });
});

describe('isUsableTriggerRect / morphEligible（触发可用性）', () => {
  it('普通按钮 rect 可用且值得变形', () => {
    expect(isUsableTriggerRect(BUTTON, VIEWPORT)).toBe(true);
    expect(morphEligible(BUTTON, TARGET, VIEWPORT)).toBe(true);
  });

  it('无 rect / 太小 / 视口外 / 非有限一律不可用', () => {
    expect(isUsableTriggerRect(null, VIEWPORT)).toBe(false);
    expect(isUsableTriggerRect(undefined, VIEWPORT)).toBe(false);
    expect(isUsableTriggerRect({ left: 10, top: 10, width: 8, height: 8 }, VIEWPORT)).toBe(false);
    expect(isUsableTriggerRect({ left: 500, top: 10, width: 60, height: 40 }, VIEWPORT)).toBe(false);
    expect(isUsableTriggerRect({ left: 10, top: 900, width: 60, height: 40 }, VIEWPORT)).toBe(false);
    expect(isUsableTriggerRect({ left: Number.NaN, top: 0, width: 60, height: 40 }, VIEWPORT)).toBe(false);
    expect(isUsableTriggerRect(BUTTON, { width: 0, height: 0 })).toBe(false);
  });

  it('近全屏元素不可用（变形无意义）', () => {
    expect(isUsableTriggerRect({ left: 0, top: 0, width: 390, height: 844 }, VIEWPORT)).toBe(false);
  });

  it('触发 rect 与目标几乎相同时不值得变形（走 138）', () => {
    const near = { left: 20, top: 314, width: 350, height: 216 };
    expect(isUsableTriggerRect(near, VIEWPORT)).toBe(true);
    expect(morphEligible(near, TARGET, VIEWPORT)).toBe(false);
  });

  it('位置相同但尺寸差很多时仍值得变形', () => {
    const small = { left: 135, top: 398, width: 120, height: 48 }; // 与目标同中心
    expect(morphEligible(small, TARGET, VIEWPORT)).toBe(true);
  });
});

describe('interpolateMorph / contentOpacityAt（插值与内容淡入时序）', () => {
  it('t=0 为触发帧、t=1 为目标帧（恒等变换、内容全显）', () => {
    const start = interpolateMorph(BUTTON, TARGET, 0, 24, MORPH_CARD_RADIUS);
    expect(start.rect).toEqual(BUTTON);
    expect(start.contentOpacity).toBe(0);
    const end = interpolateMorph(BUTTON, TARGET, 1, 24, MORPH_CARD_RADIUS);
    expect(end.rect).toEqual(TARGET);
    expect(end.transform).toEqual({ x: 0, y: 0, scaleX: 1, scaleY: 1 });
    expect(end.radius).toBe(MORPH_CARD_RADIUS);
    expect(end.contentOpacity).toBe(1);
  });

  it('中点 rect 为两端平均，圆角同步插值', () => {
    const mid = interpolateMorph(BUTTON, TARGET, 0.5, 24, 18);
    expect(mid.rect).toEqual(lerpRect(BUTTON, TARGET, 0.5));
    expect(mid.radius).toBe(21);
  });

  it('内容在前半段保持 0、后半段单调淡入，t 越界被钳制', () => {
    expect(contentOpacityAt(0)).toBe(0);
    expect(contentOpacityAt(0.5)).toBe(0);
    expect(contentOpacityAt(0.75)).toBeCloseTo(0.5, 5);
    expect(contentOpacityAt(1)).toBe(1);
    expect(contentOpacityAt(0.6)).toBeLessThan(contentOpacityAt(0.8));
    expect(contentOpacityAt(-1)).toBe(0);
    expect(contentOpacityAt(2)).toBe(1);
    expect(interpolateMorph(BUTTON, TARGET, 5).rect).toEqual(TARGET);
  });
});

describe('时序封顶（≤420ms）', () => {
  it('clampMorphDurationMs 把任意请求钳进 [80, 420]', () => {
    expect(clampMorphDurationMs(9999)).toBe(MORPH_MAX_MS);
    expect(clampMorphDurationMs(421)).toBe(420);
    expect(clampMorphDurationMs(300)).toBe(300);
    expect(clampMorphDurationMs(10)).toBe(80);
    expect(clampMorphDurationMs(Number.NaN)).toBe(380);
  });

  it('打开/关闭两档时长都不超过 420，reduced 更短但不为零', () => {
    for (const phase of ['open', 'exit'] as const) {
      expect(morphDurationMs(phase, false)).toBeLessThanOrEqual(420);
      expect(morphDurationMs(phase, true)).toBeLessThan(morphDurationMs(phase, false));
      expect(morphDurationMs(phase, true)).toBeGreaterThan(0);
    }
    expect(morphDurationMs('open', false)).toBe(380);
    expect(morphDurationMs('exit', false)).toBe(300);
  });

  it('morphTransition 为时长型弹簧且时长封顶，reduced 过冲更小', () => {
    const open = morphTransition('open', false);
    expect(open.type).toBe('spring');
    expect(open.duration).toBeLessThanOrEqual(0.42);
    expect(morphTransition('open', true).bounce).toBeLessThan(open.bounce);
    expect(morphTransition('exit', true).duration).toBeLessThanOrEqual(0.42);
  });

  it('内容过渡：打开延迟到后段、关闭立即淡出，总时长不超变形封顶', () => {
    const open = morphContentTransition('open', false);
    expect(open.delay).toBeGreaterThan(0);
    expect((open.delay + open.duration) * 1000).toBeLessThanOrEqual(420);
    expect(morphContentTransition('exit', false).delay).toBe(0);
    expect(morphContentTransition('open', true).delay).toBeLessThan(open.delay);
  });
});

describe('reducedMorphFrom（减弱动效只减幅度）', () => {
  it('起始 rect 向目标收拢：位移与缩放差同步变小但不归零', () => {
    const reduced = reducedMorphFrom(BUTTON, TARGET);
    const full = morphTransform(BUTTON, TARGET);
    const soft = morphTransform(reduced, TARGET);
    expect(Math.abs(soft.x)).toBeLessThan(Math.abs(full.x));
    expect(Math.abs(soft.y)).toBeLessThan(Math.abs(full.y));
    expect(soft.scaleX).toBeGreaterThan(full.scaleX);
    expect(soft.scaleX).toBeLessThan(1);
    expect(soft.x).not.toBe(0);
  });

  it('blend 越界被钳制', () => {
    expect(reducedMorphFrom(BUTTON, TARGET, 5)).toEqual(TARGET);
    expect(reducedMorphFrom(BUTTON, TARGET, -1)).toEqual(BUTTON);
  });
});

describe('parseRadiusPx / morphStartRadius（圆角）', () => {
  it('解析 px 与数字，胶囊圆角钳到短边一半', () => {
    expect(parseRadiusPx('12px', BUTTON)).toBe(12);
    expect(parseRadiusPx('999px', BUTTON)).toBe(24); // 48/2
    expect(parseRadiusPx(16, BUTTON)).toBe(16);
  });

  it('% 按短边换算，解析失败回落卡片圆角', () => {
    expect(parseRadiusPx('50%', { left: 0, top: 0, width: 48, height: 48 })).toBe(24);
    expect(parseRadiusPx('auto', BUTTON)).toBe(MORPH_CARD_RADIUS);
    expect(parseRadiusPx(null, BUTTON)).toBe(MORPH_CARD_RADIUS);
    expect(parseRadiusPx(Number.NaN, BUTTON)).toBe(MORPH_CARD_RADIUS);
  });

  it('起始圆角按平均缩放反算并钳到 [10, 56]', () => {
    const t = morphTransform(BUTTON, TARGET); // scaleX≈0.339, scaleY≈0.218, avg≈0.279
    expect(morphStartRadius(12, t)).toBeCloseTo(12 / ((120 / 354 + 48 / 220) / 2), 0);
    expect(morphStartRadius(0, { x: 0, y: 0, scaleX: 1, scaleY: 1 })).toBe(10);
    expect(morphStartRadius(999, { x: 0, y: 0, scaleX: 0.08, scaleY: 0.08 })).toBe(56);
    expect(Number.isFinite(morphStartRadius(Number.NaN, t))).toBe(true);
  });
});

describe('resolveMorphExit（关闭方向：实测触发元素）', () => {
  it('触发元素仍在且 rect 可用 → 反向收回该 rect', () => {
    const d = resolveMorphExit(BUTTON, TARGET, VIEWPORT);
    expect(d.mode).toBe('morph');
    if (d.mode === 'morph') expect(d.from).toEqual(BUTTON);
  });

  it('触发元素已卸载/不可见（liveFrom 为 null）→ 回退 138', () => {
    expect(resolveMorphExit(null, TARGET, VIEWPORT).mode).toBe('fallback');
    expect(resolveMorphExit(undefined, TARGET, VIEWPORT).mode).toBe('fallback');
  });

  it('触发元素已滚出视口或变得不可用 → 回退 138', () => {
    expect(resolveMorphExit({ left: 20, top: 900, width: 120, height: 48 }, TARGET, VIEWPORT).mode).toBe('fallback');
    expect(resolveMorphExit({ left: 20, top: 700, width: 4, height: 4 }, TARGET, VIEWPORT).mode).toBe('fallback');
  });

  it('触发元素关闭时位置已变 → 收回新位置（用实测 rect 而非打开快照）', () => {
    const moved = { left: 250, top: 100, width: 120, height: 48 };
    const d = resolveMorphExit(moved, TARGET, VIEWPORT);
    expect(d.mode).toBe('morph');
    if (d.mode === 'morph') expect(d.from).toEqual(moved);
  });
});
