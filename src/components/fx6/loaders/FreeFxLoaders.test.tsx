// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import FreeFxLoader, { freeFxLoaderSizePx, prefersReducedMotion, ECG_PATH, type FreeFxLoaderVariant } from './FreeFxLoaders';

const VARIANTS: FreeFxLoaderVariant[] = ['pulse', 'orbit', 'wave-dots', 'square-flip', 'progress', 'ecg', 'clock'];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('freeFxLoaderSizePx', () => {
  it('档位与 FxLoader 同刻度：sm 16 / md 22 / lg 30', () => {
    expect(freeFxLoaderSizePx('sm')).toBe(16);
    expect(freeFxLoaderSizePx('md')).toBe(22);
    expect(freeFxLoaderSizePx('lg')).toBe(30);
    expect(freeFxLoaderSizePx()).toBe(22);
  });

  it('数字尺寸直接用像素，过小钳到 10', () => {
    expect(freeFxLoaderSizePx(15)).toBe(15);
    expect(freeFxLoaderSizePx(4)).toBe(10);
  });
});

describe('prefersReducedMotion', () => {
  it('无 matchMedia 时返回 false，不抛错', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(prefersReducedMotion()).toBe(false);
  });

  it('matchMedia 命中 reduce 时返回 true', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    expect(prefersReducedMotion()).toBe(true);
  });
});

describe('FreeFxLoader 渲染', () => {
  it.each(VARIANTS)('%s 变体渲染，带 role=status 与默认文案', (variant) => {
    const { container } = render(<FreeFxLoader variant={variant} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root).not.toBeNull();
    expect(root.classList.contains('fx6-loader')).toBe(true);
    expect(root.classList.contains(`fx6-loader--${variant}`)).toBe(true);
    expect(root.getAttribute('role')).toBe('status');
    expect(root.getAttribute('aria-label')).toBe('加载中');
  });

  it('decorative 时只做装饰：aria-hidden、无 role', () => {
    const { container } = render(<FreeFxLoader variant="pulse" decorative />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    expect(root.getAttribute('role')).toBeNull();
  });

  it('自定义 label 透传到 aria-label', () => {
    const { container } = render(<FreeFxLoader variant="orbit" label="正在连接" />);
    expect((container.firstElementChild as HTMLElement).getAttribute('aria-label')).toBe('正在连接');
  });

  it('尺寸变量写到 style 上', () => {
    const { container } = render(<FreeFxLoader variant="clock" size="lg" />);
    expect((container.firstElementChild as HTMLElement).style.getPropertyValue('--fx6-loader-size')).toBe('30px');
  });

  it('pulse 有 1 个中心点 + 3 个扩散环', () => {
    const { container } = render(<FreeFxLoader variant="pulse" />);
    expect(container.querySelectorAll('.fx6-pulse-ring').length).toBe(3);
    expect(container.querySelectorAll('.fx6-pulse-dot').length).toBe(1);
  });

  it('orbit 有 3 颗小球', () => {
    const { container } = render(<FreeFxLoader variant="orbit" />);
    expect(container.querySelectorAll('.fx6-orbit-dot').length).toBe(3);
  });

  it('wave-dots 有 7 个点', () => {
    const { container } = render(<FreeFxLoader variant="wave-dots" />);
    expect(container.querySelectorAll('.fx6-wave-dot').length).toBe(7);
  });

  it('ecg 渲染心电图 SVG 折线', () => {
    const { container } = render(<FreeFxLoader variant="ecg" />);
    const path = container.querySelector('.fx6-ecg-svg path');
    expect(path).not.toBeNull();
    expect(path?.getAttribute('d')).toBe(ECG_PATH);
  });

  it('clock 有表盘 + 分针 + 时针', () => {
    const { container } = render(<FreeFxLoader variant="clock" />);
    expect(container.querySelectorAll('.fx6-clock-face').length).toBe(1);
    expect(container.querySelectorAll('.fx6-clock-hand--minute').length).toBe(1);
    expect(container.querySelectorAll('.fx6-clock-hand--hour').length).toBe(1);
  });

  it('reduced-motion 时根节点带 fx6-loader--reduced 类', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { container } = render(<FreeFxLoader variant="wave-dots" />);
    expect((container.firstElementChild as HTMLElement).classList.contains('fx6-loader--reduced')).toBe(true);
  });

  it('平时不带 fx6-loader--reduced 类', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { container } = render(<FreeFxLoader variant="wave-dots" />);
    expect((container.firstElementChild as HTMLElement).classList.contains('fx6-loader--reduced')).toBe(false);
  });
});
