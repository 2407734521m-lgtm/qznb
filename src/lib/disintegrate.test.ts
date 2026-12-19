/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  disintegrateElement,
  isWebGL2Available,
  prefersReducedMotion,
} from './disintegrate';

/**
 * 粒子库桩：remove() 一律抛错，模拟 SnapDOM 快照失败。
 * 只有快照失败那条测试会走到这里（其余测试在 WebGL2 不可用时
 * 就走淡出降级，根本不加载粒子库）。
 */
vi.mock('vanilla-disintegrate/snapdom', () => ({
  default: class MockDisintegrator {
    constructor(_options: unknown) {}
    remove(): never {
      throw new Error('snapshot failed (mock)');
    }
  },
  configureParticleContexts: vi.fn(),
  createParticleEffect: vi.fn(() => ({})),
  particlePresets: { dust: {} },
}));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/** jsdom 的 matchMedia 桩：默认不减弱动效。 */
function stubMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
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
