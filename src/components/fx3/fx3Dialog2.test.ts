import { describe, expect, it } from 'vitest';
import {
  MODAL_SPRING, MODAL_SPRING_REDUCED, TOAST_VISIBLE_MAX,
  clampVisibleToasts, morphCardWidth, morphTransition,
  springOffset, springOrigin, toastDotClass, toastOffsets,
} from './fx3Dialog2';

// 视口 390x844（手机竖屏），弹窗卡 354x220 居中 → 布局左上角 (18, 312)
const VIEWPORT = { width: 390, height: 844 };
const CARD = { width: 354, height: 220 };

describe('springOrigin（138 从触发点缩放的原点换算）', () => {
  it('触发点在卡片正中时原点为 50% 50%', () => {
    const o = springOrigin({ x: 195, y: 422 }, CARD, VIEWPORT);
    expect(o.xPct).toBe(50);
    expect(o.yPct).toBe(50);
    expect(o.css).toBe('50% 50%');
  });

  it('触发点在左上时原点偏向左上', () => {
    const o = springOrigin({ x: 60, y: 340 }, CARD, VIEWPORT);
    expect(o.xPct).toBeCloseTo(((60 - 18) / 354) * 100, 5);
    expect(o.yPct).toBeCloseTo(((340 - 312) / 220) * 100, 5);
    expect(o.xPct).toBeLessThan(50);
    expect(o.yPct).toBeLessThan(50);
  });

  it('触发点在右下时原点偏向右下', () => {
    const o = springOrigin({ x: 330, y: 500 }, CARD, VIEWPORT);
    expect(o.xPct).toBeGreaterThan(50);
    expect(o.yPct).toBeGreaterThan(50);
  });

  it('触发点远在卡片外时原点钳制在 4%~96%', () => {
    const o = springOrigin({ x: 390, y: 844 }, CARD, VIEWPORT);
    expect(o.xPct).toBe(96);
    expect(o.yPct).toBe(96);
    const o2 = springOrigin({ x: 0, y: 0 }, CARD, VIEWPORT);
    expect(o2.xPct).toBe(4);
    expect(o2.yPct).toBe(4);
  });

  it('无触发点时回落居中弹簧', () => {
    expect(springOrigin(null, CARD, VIEWPORT).css).toBe('50% 50%');
    expect(springOrigin(undefined, CARD, VIEWPORT).css).toBe('50% 50%');
  });

  it('非有限输入不产生 NaN', () => {
    const o = springOrigin({ x: Number.NaN, y: Number.POSITIVE_INFINITY }, CARD, VIEWPORT);
    expect(o.css).toBe('50% 50%');
    const o2 = springOrigin({ x: 100, y: 100 }, { width: Number.NaN, height: 0 }, { width: 0, height: 0 });
    expect(Number.isFinite(o2.xPct)).toBe(true);
    expect(Number.isFinite(o2.yPct)).toBe(true);
  });
});

describe('springOffset（138 入场位移）', () => {
  it('触发点在视口中心时位移为 0', () => {
    expect(springOffset({ x: 195, y: 422 }, VIEWPORT)).toEqual({ x: 0, y: 0 });
  });

  it('触发点偏右下时位移同向且按 8% 缩放', () => {
    const o = springOffset({ x: 295, y: 522 }, VIEWPORT);
    expect(o.x).toBe(8); // (295-195)*0.08
    expect(o.y).toBe(8); // (522-422)*0.08
  });

  it('位移钳制在 ±max 内', () => {
    const o = springOffset({ x: 390, y: 844 }, VIEWPORT, 20);
    expect(o.x).toBe(16); // 195*0.08=15.6→16，未触钳
    expect(o.y).toBe(20); // 422*0.08=33.8→钳到 20
  });

  it('无触发点 / 异常输入位移为 0', () => {
    expect(springOffset(null, VIEWPORT)).toEqual({ x: 0, y: 0 });
    expect(springOffset({ x: Number.NaN, y: 10 }, VIEWPORT)).toEqual({ x: 0, y: 0 });
    expect(springOffset({ x: 10, y: 10 }, { width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('全站弹窗弹簧统一参数（138）', () => {
  it('常规与 reduced 两档都是弹簧且 reduced 更硬、阻尼更高', () => {
    expect(MODAL_SPRING.type).toBe('spring');
    expect(MODAL_SPRING_REDUCED.type).toBe('spring');
    expect(MODAL_SPRING_REDUCED.stiffness).toBeGreaterThan(MODAL_SPRING.stiffness);
    expect(MODAL_SPRING_REDUCED.damping).toBeGreaterThan(MODAL_SPRING.damping);
  });

  it('morphTransition 按 reduced 切换弹簧档位（130）', () => {
    expect(morphTransition(false)).toBe(MODAL_SPRING);
    expect(morphTransition(true)).toBe(MODAL_SPRING_REDUCED);
  });
});

describe('morphCardWidth（130 变形卡宽度）', () => {
  it('手机宽度取 92vw', () => {
    expect(morphCardWidth(390)).toBe(359); // 390*0.92=358.8→359
  });

  it('桌面封顶 420', () => {
    expect(morphCardWidth(1440)).toBe(420);
  });

  it('极窄屏不低于 260，异常输入回落 420', () => {
    expect(morphCardWidth(200)).toBe(260);
    expect(morphCardWidth(Number.NaN)).toBe(420);
    expect(morphCardWidth(0)).toBe(420);
  });
});

describe('ToastStack 配置纯函数（139）', () => {
  it('堆叠上限为 3，clampVisibleToasts 钳到 [1,3] 整数', () => {
    expect(TOAST_VISIBLE_MAX).toBe(3);
    expect(clampVisibleToasts(3)).toBe(3);
    expect(clampVisibleToasts(9)).toBe(3);
    expect(clampVisibleToasts(0)).toBe(1);
    expect(clampVisibleToasts(2.6)).toBe(3);
    expect(clampVisibleToasts(Number.NaN)).toBe(3);
  });

  it('手机底部偏移抬到 Dock 之上并叠加安全区', () => {
    const o = toastOffsets();
    expect(o.offset.bottom).toBe(20);
    expect(o.mobileOffset.bottom).toContain('96px');
    expect(o.mobileOffset.bottom).toContain('env(safe-area-inset-bottom)');
  });

  it('状态色点 class 按类型映射，未知类型回落 info', () => {
    expect(toastDotClass('success')).toBe('fx3-toast-dot fx3-toast-dot-success');
    expect(toastDotClass('error')).toBe('fx3-toast-dot fx3-toast-dot-error');
    expect(toastDotClass('warning')).toBe('fx3-toast-dot fx3-toast-dot-warning');
    expect(toastDotClass('info')).toBe('fx3-toast-dot fx3-toast-dot-info');
    expect(toastDotClass('loading')).toBe('fx3-toast-dot fx3-toast-dot-info');
    expect(toastDotClass('')).toBe('fx3-toast-dot fx3-toast-dot-info');
  });
});
