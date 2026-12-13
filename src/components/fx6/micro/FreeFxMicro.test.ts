import { describe, expect, it } from 'vitest';
import tsx from './FreeFxMicro.tsx?raw';
// CSS 的 ?raw 在 vitest 里回空串，改用 node fs 读（vitest 在 node 环境跑；
// 本仓 tsc 没装 node 类型，故对这一行忽略类型检查，与 fx/fxBatch3.test.ts 同款）。
// @ts-ignore
import { readFileSync } from 'node:fs';
import {
  FREEFX_TOP_TOAST_LEAVE_MS,
  FREEFX_TOP_TOAST_MS,
  burgerXClass,
  freeFxTopToastClass,
  playPauseIconClass,
} from './FreeFxMicro';

const css = readFileSync(new URL('./fx6-micro.css', import.meta.url), 'utf8');

describe('freefx-micro play-pause 触发态', () => {
  it('暂停态露播放三角、播放态露暂停双杠（点一下变形）', () => {
    expect(playPauseIconClass(false)).toBe('fx6-playpause-svg is-paused');
    expect(playPauseIconClass(true)).toBe('fx6-playpause-svg is-playing');
    expect(playPauseIconClass(false)).not.toBe(playPauseIconClass(true));
  });

  it('两种态只动 transform/opacity，CSS 里有对应的交叉淡化规则', () => {
    expect(css).toContain('.fx6-playpause-svg.is-paused .fx6-playpause-play');
    expect(css).toContain('.fx6-playpause-svg.is-playing .fx6-playpause-bar');
    expect(css).toContain('transform-box: fill-box');
  });
});

describe('freefx-micro burger-x 触发态', () => {
  it('闭合态三条线、展开态加 is-open（点一下变叉）', () => {
    expect(burgerXClass(false)).toBe('fx6-burgerx');
    expect(burgerXClass(true)).toBe('fx6-burgerx is-open');
  });

  it('展开态上/下线旋转拼叉、中线淡出', () => {
    expect(css).toContain('.fx6-burgerx.is-open .fx6-burgerx-line-1');
    expect(css).toContain('rotate(45deg)');
    expect(css).toContain('.fx6-burgerx.is-open .fx6-burgerx-line-2');
    expect(css).toContain('rotate(-45deg)');
  });
});

describe('freefx-micro toast-in 顶部提示条', () => {
  it('停留 2200ms、收回 280ms', () => {
    expect(FREEFX_TOP_TOAST_MS).toBe(2200);
    expect(FREEFX_TOP_TOAST_LEAVE_MS).toBe(280);
  });

  it('四阶段类名各不相同：顶外 → 落定 → 收回 → 卸载', () => {
    expect(freeFxTopToastClass('hidden')).toBe('fx6-top-toast is-hidden');
    expect(freeFxTopToastClass('entering')).toBe('fx6-top-toast is-entering');
    expect(freeFxTopToastClass('visible')).toBe('fx6-top-toast is-visible');
    expect(freeFxTopToastClass('leaving')).toBe('fx6-top-toast is-leaving');
  });

  it('提示条固定在顶部、滑入用 transform（不占文档流、不挡点按）', () => {
    expect(css).toContain('.fx6-top-toast.is-entering');
    expect(css).toContain('translate(-50%, -160%)');
    expect(css).toContain('position: fixed');
    expect(css).toContain('pointer-events: none');
  });
});

describe('freefx-micro 无障碍与减动效', () => {
  it('图标纯装饰 aria-hidden，提示条走 role=status + aria-live', () => {
    expect(tsx).toContain('aria-hidden="true"');
    expect(tsx).toContain('role="status"');
    expect(tsx).toContain('aria-live="polite"');
  });

  it('减动效只减弱幅度：有 prefers-reduced-motion 分支，提示条不滑移', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.fx6-top-toast.is-entering,\n  .fx6-top-toast.is-leaving');
    expect(css).toContain('transition-duration: .01ms');
  });

  it('不引入 backdrop-blur、不双开动画引擎（纯 CSS 过渡）', () => {
    expect(css).not.toContain('backdrop-filter');
    expect(css).not.toContain('!important');
  });
});
