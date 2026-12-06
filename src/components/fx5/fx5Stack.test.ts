import { describe, expect, it } from 'vitest';
import {
  SPRING_DURATION_CAP_MS,
  SPRING_EASING_MAX_POINTS,
  SPRING_EASING_VALUE_MAX,
  SPRING_MAX_DT_SEC,
  SQUASH_MAX_X,
  SQUASH_MAX_Y,
  SQUASH_MIN_X,
  SQUASH_MIN_Y,
  STICKY_CARD_BASE_PX,
  STICKY_DIM_MAX,
  STICKY_MAX_DEPTH,
  STICKY_OPACITY_MIN,
  STICKY_PEEK_PX,
  STICKY_PEEK_REDUCED_PX,
  STICKY_SCALE_MIN,
  clampSpringParams,
  isStickyEligible,
  simulateSpring,
  springBezierFallback,
  springLinearEasing,
  squashScale,
  squashSettled,
  stepSpring,
  stickyCoverProgress,
  stickyCoverStyle,
  stickyTopOffsetPx,
  toastExitTiming,
  toastSpringDurationMs,
  toastSpringEasing,
  toastSpringParams,
} from './fx5StackHelpers';

/* ---------------- 421 ToastPhysics：弹簧物理 ---------------- */

describe('421 弹簧积分', () => {
  it('单步积分朝目标推进，dt 封顶不跳飞', () => {
    const params = toastSpringParams('enter');
    const next = stepSpring({ x: 0, v: 0 }, 1, params, 1 / 60);
    expect(next.x).toBeGreaterThan(0);
    expect(next.x).toBeLessThan(1);
    // 超大 dt 被夹到封顶值，与直接传封顶值结果一致
    const huge = stepSpring({ x: 0, v: 0 }, 1, params, 10);
    const capped = stepSpring({ x: 0, v: 0 }, 1, params, SPRING_MAX_DT_SEC);
    expect(huge.x).toBeCloseTo(capped.x, 10);
    expect(huge.v).toBeCloseTo(capped.v, 10);
  });

  it('参数封顶：极端刚度/阻尼/质量被夹回安全范围', () => {
    const clamped = clampSpringParams({ stiffness: 100000, damping: -5, mass: 0 });
    expect(clamped.stiffness).toBeLessThanOrEqual(600);
    expect(clamped.damping).toBeGreaterThanOrEqual(4);
    expect(clamped.mass).toBeGreaterThanOrEqual(0.4);
    const nan = clampSpringParams({ stiffness: NaN, damping: NaN, mass: NaN });
    expect(Number.isFinite(nan.stiffness)).toBe(true);
    expect(Number.isFinite(nan.damping)).toBe(true);
    expect(Number.isFinite(nan.mass)).toBe(true);
  });

  it('入场弹簧有真实过冲（冲过落点再弹回），且最终落定到 1', () => {
    const sim = simulateSpring(toastSpringParams('enter'));
    expect(sim.overshoot).toBeGreaterThan(0.05);
    expect(sim.overshoot).toBeLessThan(0.35);
    expect(sim.settleMs).toBeLessThanOrEqual(SPRING_DURATION_CAP_MS);
    const last = sim.samples[sim.samples.length - 1];
    expect(Math.abs((last?.value ?? 0) - 1)).toBeLessThan(0.01);
    // 采样时间严格递增
    for (let i = 1; i < sim.samples.length; i += 1) {
      expect(sim.samples[i]?.tMs ?? 0).toBeGreaterThan(sim.samples[i - 1]?.tMs ?? 0);
    }
  });

  it('让位弹簧比入场更软：过冲更小；reduced 过冲再减弱但不为零', () => {
    const enter = simulateSpring(toastSpringParams('enter'));
    const yieldSim = simulateSpring(toastSpringParams('yield'));
    expect(yieldSim.overshoot).toBeLessThan(enter.overshoot);
    expect(yieldSim.overshoot).toBeGreaterThan(0.01);
    const reduced = simulateSpring(toastSpringParams('enter', true));
    expect(reduced.overshoot).toBeLessThan(enter.overshoot);
    expect(reduced.overshoot).toBeGreaterThan(0);
    expect(reduced.settleMs).toBeLessThanOrEqual(SPRING_DURATION_CAP_MS);
  });

  it('模拟时长封顶：请求超长模拟也只到封顶值', () => {
    const sim = simulateSpring(toastSpringParams('enter'), { durationCapMs: 99999 });
    const last = sim.samples[sim.samples.length - 1];
    expect(last?.tMs ?? 0).toBeLessThanOrEqual(SPRING_DURATION_CAP_MS);
  });
});

describe('421 linear() 缓动烘焙', () => {
  it('输出合法 linear()：首 0 末 1、点数封顶、时间递增、含过冲值', () => {
    const easing = springLinearEasing(toastSpringParams('enter'), toastSpringDurationMs('enter'));
    expect(easing.startsWith('linear(0')).toBe(true);
    expect(easing.endsWith('1)')).toBe(true);
    const inner = easing.slice('linear('.length, -1).split(',').map(s => s.trim());
    expect(inner.length).toBeLessThanOrEqual(SPRING_EASING_MAX_POINTS + 2);
    let lastPct = -1;
    let sawOvershoot = false;
    for (const part of inner) {
      const [valueText, pctText] = part.split(/\s+/);
      const value = Number(valueText);
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeLessThanOrEqual(SPRING_EASING_VALUE_MAX);
      if (value > 1) sawOvershoot = true;
      if (pctText) {
        const pct = Number(pctText.replace('%', ''));
        expect(pct).toBeGreaterThan(lastPct);
        expect(pct).toBeLessThan(100);
        lastPct = pct;
      }
    }
    expect(sawOvershoot).toBe(true);
  });

  it('不支持 linear() 时回落贝塞尔；reduced 贝塞尔过冲更小', () => {
    expect(toastSpringEasing('enter', false, false)).toBe(springBezierFallback('enter', false));
    expect(toastSpringEasing('enter', false, true).startsWith('linear(')).toBe(true);
    expect(springBezierFallback('enter', true)).not.toBe(springBezierFallback('enter', false));
  });

  it('离场坠落比入场快（重力加速），reduced 更短', () => {
    expect(toastExitTiming(false).durationMs).toBeLessThan(toastSpringDurationMs('enter', false));
    expect(toastExitTiming(true).durationMs).toBeLessThan(toastExitTiming(false).durationMs);
    expect(toastExitTiming(false).easing).toContain('cubic-bezier');
  });

  it('让位时长长于入场（被顶起的沉重感）', () => {
    expect(toastSpringDurationMs('yield')).toBeGreaterThan(toastSpringDurationMs('enter'));
  });
});

describe('421 入场挤压形变', () => {
  it('p=0 纵向压扁横向摊开，p=1 回到原形，过冲时纵向拉长', () => {
    const start = squashScale(0);
    expect(start.sy).toBeLessThan(1);
    expect(start.sx).toBeGreaterThan(1);
    const rest = squashScale(1);
    expect(rest.sx).toBeCloseTo(1, 10);
    expect(rest.sy).toBeCloseTo(1, 10);
    const over = squashScale(1.2);
    expect(over.sy).toBeGreaterThan(1);
    expect(over.sx).toBeLessThan(1);
  });

  it('形变双向封顶，异常进度不压坏 toast', () => {
    for (const p of [-10, -0.5, 0, 0.5, 1, 2, 100, NaN]) {
      const { sx, sy } = squashScale(p);
      expect(sx).toBeGreaterThanOrEqual(SQUASH_MIN_X);
      expect(sx).toBeLessThanOrEqual(SQUASH_MAX_X);
      expect(sy).toBeGreaterThanOrEqual(SQUASH_MIN_Y);
      expect(sy).toBeLessThanOrEqual(SQUASH_MAX_Y);
    }
    // reduced 幅度更小
    expect(squashScale(0, true).sy).toBeGreaterThan(squashScale(0, false).sy);
  });

  it('落定判定：位置与速度都进容差才算落定', () => {
    expect(squashSettled({ x: 1.001, v: 0.01 })).toBe(true);
    expect(squashSettled({ x: 1.1, v: 0 })).toBe(false);
    expect(squashSettled({ x: 1, v: 0.5 })).toBe(false);
  });
});

/* ---------------- 452 StickyStackPro：粘性叠卡 ---------------- */

describe('452 粘性顶边', () => {
  it('逐层下移一条 peek，封顶层后同顶边', () => {
    expect(stickyTopOffsetPx(0)).toBe(STICKY_CARD_BASE_PX);
    expect(stickyTopOffsetPx(1)).toBe(STICKY_CARD_BASE_PX + STICKY_PEEK_PX);
    expect(stickyTopOffsetPx(3)).toBe(STICKY_CARD_BASE_PX + 3 * STICKY_PEEK_PX);
    expect(stickyTopOffsetPx(STICKY_MAX_DEPTH + 10)).toBe(stickyTopOffsetPx(STICKY_MAX_DEPTH));
    expect(stickyTopOffsetPx(-2)).toBe(STICKY_CARD_BASE_PX);
  });

  it('reduced peek 更小', () => {
    expect(stickyTopOffsetPx(2, true)).toBe(STICKY_CARD_BASE_PX + 2 * STICKY_PEEK_REDUCED_PX);
    expect(stickyTopOffsetPx(2, true)).toBeLessThan(stickyTopOffsetPx(2, false));
  });
});

describe('452 被盖进度与样式', () => {
  it('进度：粘住前为 0，滚动一卡高后为 1，中间单调递增', () => {
    const docTop = 1000;
    const height = 300;
    const topPx = stickyTopOffsetPx(0);
    const stickAt = docTop - topPx;
    expect(stickyCoverProgress(stickAt - 50, docTop, height, topPx)).toBe(0);
    expect(stickyCoverProgress(stickAt, docTop, height, topPx)).toBe(0);
    expect(stickyCoverProgress(stickAt + height, docTop, height, topPx)).toBe(1);
    expect(stickyCoverProgress(stickAt + height * 2, docTop, height, topPx)).toBe(1);
    const mid1 = stickyCoverProgress(stickAt + 100, docTop, height, topPx);
    const mid2 = stickyCoverProgress(stickAt + 200, docTop, height, topPx);
    expect(mid2).toBeGreaterThan(mid1);
  });

  it('异常输入进度回 0，不产生 NaN', () => {
    expect(stickyCoverProgress(NaN, 1000, 300, 96)).toBe(0);
    expect(stickyCoverProgress(1000, NaN, 300, 96)).toBe(0);
    expect(stickyCoverProgress(1000, 1000, 0, 96)).toBe(0);
    expect(stickyCoverProgress(1000, 1000, -5, 96)).toBe(0);
  });

  it('被盖样式：进度 0 原样，进度 1 到封顶，中间单调', () => {
    const start = stickyCoverStyle(0);
    expect(start.scale).toBe(1);
    expect(start.y).toBe(0);
    expect(start.opacity).toBe(1);
    expect(start.dim).toBe(0);
    const end = stickyCoverStyle(1);
    expect(end.scale).toBeCloseTo(STICKY_SCALE_MIN, 10);
    expect(end.opacity).toBeCloseTo(STICKY_OPACITY_MIN, 10);
    expect(end.dim).toBeCloseTo(STICKY_DIM_MAX, 10);
    expect(end.y).toBeLessThan(0);
    let prev = stickyCoverStyle(0);
    for (const p of [0.25, 0.5, 0.75, 1]) {
      const cur = stickyCoverStyle(p);
      expect(cur.scale).toBeLessThanOrEqual(prev.scale);
      expect(cur.dim).toBeGreaterThanOrEqual(prev.dim);
      expect(cur.opacity).toBeLessThanOrEqual(prev.opacity);
      prev = cur;
    }
  });

  it('reduced 幅度减弱但仍有可见变化', () => {
    const normal = stickyCoverStyle(1, false);
    const reduced = stickyCoverStyle(1, true);
    expect(reduced.scale).toBeGreaterThan(normal.scale);
    expect(reduced.scale).toBeLessThan(1);
    expect(reduced.dim).toBeLessThan(normal.dim);
    expect(reduced.dim).toBeGreaterThan(0);
  });

  it('超限进度被夹住，不越封顶', () => {
    const over = stickyCoverStyle(5);
    expect(over.scale).toBeCloseTo(STICKY_SCALE_MIN, 10);
    expect(over.dim).toBeCloseTo(STICKY_DIM_MAX, 10);
    const under = stickyCoverStyle(-3);
    expect(under.scale).toBe(1);
    expect(under.dim).toBe(0);
  });
});

describe('452 超高卡退出粘性（70% 线）', () => {
  it('卡高恰在视口 70% 可粘，超 1px 退出', () => {
    const vh = 800;
    const topPx = stickyTopOffsetPx(0); // 96，fit 线 = 800-96-12=692，70% 线 = 560，更严的是 70%
    expect(isStickyEligible(560, vh, topPx)).toBe(true);
    expect(isStickyEligible(561, vh, topPx)).toBe(false);
    expect(isStickyEligible(300, vh, topPx)).toBe(true);
  });

  it('矮视口时顶边可用区更严：装不下顶边到视口底也退出', () => {
    const vh = 300;
    const topPx = stickyTopOffsetPx(0); // fit 线 = 300-96-12=192，70% 线 = 210
    expect(isStickyEligible(192, vh, topPx)).toBe(true);
    expect(isStickyEligible(193, vh, topPx)).toBe(false);
    expect(isStickyEligible(205, vh, topPx)).toBe(false);
  });

  it('异常高度不粘', () => {
    expect(isStickyEligible(0, 800, 96)).toBe(false);
    expect(isStickyEligible(-10, 800, 96)).toBe(false);
    expect(isStickyEligible(NaN, 800, 96)).toBe(false);
    expect(isStickyEligible(300, 0, 96)).toBe(false);
  });
});
