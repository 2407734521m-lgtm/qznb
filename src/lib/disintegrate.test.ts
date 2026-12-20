/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SCATTER_REMOVE,
  disintegrateElement,
  isWebGL2Available,
  prefersReducedMotion,
  prepareDisintegrateFor,
} from './disintegrate';

/** 粒子库桩的状态：默认 remove() 成功（调 detach、返回已完成的 finished），
 * 快照失败那条测试把 throwOnRemove 打开；预抓失败那条把 throwOnPrepare 打开。 */
const mockState = vi.hoisted(() => ({
  throwOnRemove: false,
  throwOnPrepare: false,
  removeCalls: [] as Array<{ target: unknown; options: { effect?: unknown; detach?: (el: unknown) => void } }>,
  prepareCalls: [] as Array<unknown>,
}));

vi.mock('vanilla-disintegrate/snapdom', () => ({
  default: class MockDisintegrator {
    constructor(_options: unknown) {}
    remove(target: unknown, options: { effect?: unknown; detach?: (el: unknown) => void }) {
      mockState.removeCalls.push({ target, options });
      if (mockState.throwOnRemove) throw new Error('snapshot failed (mock)');
      // 真库在动画开始（快照抓完、commit/detach）时调提交；桩里同步调，等价可观测。
      options.detach?.(target);
      return { finished: Promise.resolve() };
    }
    prepare(targets: unknown) {
      mockState.prepareCalls.push(targets);
      if (mockState.throwOnPrepare) return Promise.reject(new Error('prepare failed (mock)'));
      return Promise.resolve();
    }
  },
  configureParticleContexts: vi.fn(),
  createParticleEffect: vi.fn(() => ({})),
  particlePresets: { scatter: {} },
}));

afterEach(() => {
  vi.restoreAllMocks();
  mockState.throwOnRemove = false;
  mockState.throwOnPrepare = false;
  mockState.removeCalls = [];
  mockState.prepareCalls = [];
  document.body.innerHTML = '';
});

/** 冲掉微任务队列：prepareDisintegrateFor 是 fire-and-forget，断言前等它跑完。 */
async function flushMicrotasks() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** jsdom 的 matchMedia 桩：默认不减弱动效、不粗指针。 */
function stubMatchMedia(reducedMotion: boolean, coarse = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches:
        query === '(prefers-reduced-motion: reduce)'
          ? reducedMotion
          : query === '(pointer: coarse)'
            ? coarse
            : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })),
  });
}

function stubRect(width: number, height: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return {
      left: 0, right: width, top: 0, bottom: height,
      width, height, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect;
  });
}

describe('disintegrateElement 降级与回调', () => {
  it('jsdom 没有 WebGL2：isWebGL2Available() 为 false', () => {
    expect(isWebGL2Available()).toBe(false);
  });

  it('元素为空时直接提交一次，不抛错', async () => {
    const onCommit = vi.fn();
    await disintegrateElement(null, { onCommit });
    await disintegrateElement(undefined, { onCommit });
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it('元素不在文档里时直接提交一次', async () => {
    stubMatchMedia(false);
    const el = document.createElement('div');
    const onCommit = vi.fn();
    await disintegrateElement(el, { onCommit });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('零尺寸元素直接提交一次，不进动画', async () => {
    stubMatchMedia(false);
    stubRect(0, 0);
    const el = document.createElement('div');
    document.body.appendChild(el);
    const onCommit = vi.fn();
    await disintegrateElement(el, { onCommit });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('WebGL2 不可用时走淡出降级：提交恰好一次，promise 正常 resolve', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    const el = document.createElement('div');
    document.body.appendChild(el);
    const onCommit = vi.fn();
    // jsdom 没有 Element.animate：fadeOut 内部接住，绝不卡住。
    await expect(disintegrateElement(el, { onCommit })).resolves.toBeUndefined();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('减弱动效时跳过动画直接提交', async () => {
    stubMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    stubRect(200, 80);
    const el = document.createElement('div');
    document.body.appendChild(el);
    const onCommit = vi.fn();
    await disintegrateElement(el, { onCommit });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('不传 onCommit 时元素原地不动、也不抛错', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    const el = document.createElement('div');
    document.body.appendChild(el);
    await expect(disintegrateElement(el)).resolves.toBeUndefined();
    expect(el.isConnected).toBe(true);
  });
});

/** 快照失败的可观测性：此前 catch 静默吞掉、直接 resolve，测不出来。 */
describe('disintegrateElement 快照失败', () => {
  /** jsdom 的 canvas 桩：假装 WebGL2 可用，走到粒子库那条路。 */
  function stubWebGL2Available() {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          getExtension: () => ({ loseContext: () => {} }),
        }) as any,
    );
    expect(isWebGL2Available()).toBe(true);
  }

  it('快照抛错时仍 resolve、提交恰好一次，并记 console.warn', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    stubWebGL2Available();
    mockState.throwOnRemove = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('div');
    document.body.appendChild(el);
    const onCommit = vi.fn();
    // 桩粒子库的 remove() 抛错（模拟 SnapDOM 抓快照失败）。
    await expect(disintegrateElement(el, { onCommit })).resolves.toBeUndefined();
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
  });
});

/** 上游 scatter 原文：SCATTER_REMOVE 与 vanilla-disintegrate@1.6.1 的
 * src/presets.ts scatter 条目逐字一致（17 个字段）；改了任何一个值，
 * 这条就失败，逼着抄原文、不许自创数值。 */
describe('SCATTER_REMOVE 与上游 scatter 预设一致', () => {
  it('17 个字段逐字等于上游原文', () => {
    expect(SCATTER_REMOVE).toEqual({
      particleSize: 'auto',
      alphaThreshold: 0,
      curve: 'burst',
      duration: 1100,
      stagger: 70,
      horizontalDrift: 42,
      horizontalTravel: [-125, 125],
      verticalTravel: [-105, 36],
      convergence: 0,
      swirl: 8,
      endScale: 0.4,
      rotation: [0, 0],
      release: 'left',
      releaseRandomness: 0.22,
      fadeStart: 0.12,
      waveTurns: 1,
      layoutRelease: 0.6,
    });
  });
});

/** 点删即真删的时序：onCommit 必须在动画开始（detach）时调，
 * 早于 disintegrateElement resolve——调用方在回调里立刻删消息，
 * 绝不能等动画播完才删。 */
describe('disintegrateElement 提交时序（点删即真删）', () => {
  function stubWebGL2Available() {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          getExtension: () => ({ loseContext: () => {} }),
        }) as any,
    );
    expect(isWebGL2Available()).toBe(true);
  }

  it('onCommit 在动画开始时调，早于 disintegrateElement resolve', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    stubWebGL2Available();
    const el = document.createElement('div');
    document.body.appendChild(el);
    const order: string[] = [];
    const onCommit = vi.fn(() => {
      order.push('commit');
    });
    const done = disintegrateElement(el, { onCommit });
    await done;
    order.push('resolved');
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['commit', 'resolved']);
  });

  it('detach 与粒子收尾打 console 标记（复验以 console 为准）', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    stubWebGL2Available();
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const el = document.createElement('div');
    document.body.appendChild(el);
    await disintegrateElement(el, { onCommit: vi.fn() });
    expect(info).toHaveBeenCalledWith(expect.stringMatching(/\[disintegrate\] detach at \+\d+ms/));
    expect(info).toHaveBeenCalledWith(
      expect.stringMatching(/\[disintegrate\] particle effect finished, canvas mounted=(true|false), frames=\d+/),
    );
  });
});

/** 菜单打开时预抓快照（2026-12-20 复查根因）：点确认时 take() 命中
 * 缓存才不用现抓。只防“同一轮重复抓”，不记“已抓好”——库的 prepare()
 * 即使内部快照被静默取消也会正常 resolve，resolve 不等于缓存真有
 * 快照，记了就是假成功、还会拦住重试；预抓失败不抛错
 * （点删时现抓兜底）。 */
describe('prepareDisintegrateFor 菜单打开时预抓快照', () => {
  it('调库的 prepare()，传该气泡元素', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    const el = document.createElement('div');
    document.body.appendChild(el);
    prepareDisintegrateFor(el);
    await flushMicrotasks();
    expect(mockState.prepareCalls).toHaveLength(1);
    expect(mockState.prepareCalls[0]).toEqual([el]);
  });

  it('正在抓时同一尺寸重复调用只抓一次；抓完后再调会重新抓（不记“已抓好”）', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    const el = document.createElement('div');
    document.body.appendChild(el);
    prepareDisintegrateFor(el);
    prepareDisintegrateFor(el);
    await flushMicrotasks();
    expect(mockState.prepareCalls).toHaveLength(1);
    // 第一轮已 resolve，且只记“正在抓”不记“已抓好”：再调一次应重新
    // 抓，而不是被“已抓好”的守卫拦住（2026-12-20 第二轮复验根因：
    // 库静默取消时 resolve 不等于缓存真有快照）。
    prepareDisintegrateFor(el);
    await flushMicrotasks();
    expect(mockState.prepareCalls).toHaveLength(2);
  });

  it('正在抓时尺寸变了也重抓', async () => {
    stubMatchMedia(false);
    let size = { width: 200, height: 80 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () =>
        ({
          left: 0, right: size.width, top: 0, bottom: size.height,
          width: size.width, height: size.height, x: 0, y: 0, toJSON: () => ({}),
        }) as DOMRect,
    );
    const el = document.createElement('div');
    document.body.appendChild(el);
    prepareDisintegrateFor(el);
    size = { width: 220, height: 80 };
    prepareDisintegrateFor(el);
    await flushMicrotasks();
    expect(mockState.prepareCalls).toHaveLength(2);
  });

  it('空元素/不在文档里/零尺寸不抓，不抛错', async () => {
    stubMatchMedia(false);
    stubRect(0, 0);
    prepareDisintegrateFor(null);
    prepareDisintegrateFor(undefined);
    const detached = document.createElement('div');
    prepareDisintegrateFor(detached);
    const zero = document.createElement('div');
    document.body.appendChild(zero);
    prepareDisintegrateFor(zero);
    await flushMicrotasks();
    expect(mockState.prepareCalls).toHaveLength(0);
  });

  it('预抓失败不抛错，失败后可重试', async () => {
    stubMatchMedia(false);
    stubRect(200, 80);
    mockState.throwOnPrepare = true;
    const el = document.createElement('div');
    document.body.appendChild(el);
    expect(() => prepareDisintegrateFor(el)).not.toThrow();
    await flushMicrotasks();
    expect(mockState.prepareCalls).toHaveLength(1);
    mockState.throwOnPrepare = false;
    prepareDisintegrateFor(el);
    await flushMicrotasks();
    expect(mockState.prepareCalls).toHaveLength(2);
  });
});

/** 手机粗指针不再走 particleSize 6 的大粒子分支：粗指针也调同一个
 * 上游 scatter effect（桩里 createParticleEffect 返回的那个对象），
 * 提交恰好一次。 */
describe('disintegrateElement 粗指针也走上游飞散', () => {
  function stubWebGL2Available() {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          getExtension: () => ({ loseContext: () => {} }),
        }) as any,
    );
    expect(isWebGL2Available()).toBe(true);
  }

  it('粗指针照样传 effect、不再按指针改参数，提交恰好一次', async () => {
    stubMatchMedia(false, true);
    stubRect(200, 80);
    stubWebGL2Available();
    const el = document.createElement('div');
    document.body.appendChild(el);
    const onCommit = vi.fn();
    await expect(disintegrateElement(el, { onCommit })).resolves.toBeUndefined();
    expect(mockState.removeCalls).toHaveLength(1);
    // 传了 effect（之前细指针分支根本不传 effect，粗指针分支传的是
    // particleSize 6 的现拼 effect）；现在两边都是同一个上游 scatter effect。
    expect(mockState.removeCalls[0].options.effect).toEqual({});
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
