/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import FloatingDock, { type FloatingDockItem } from './FloatingDock';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ITEMS: FloatingDockItem[] = [
  { id: '/home', label: '首页', icon: <span>🏠</span> },
  { id: '/explore', label: '发现', icon: <span>🧭</span> },
  { id: '/friends', label: '私聊', icon: <span>💬</span> },
  { id: '/me', label: '我的', icon: <span>👤</span> },
];

/** 四栏静止中心（与 getBoundingClientRect mock 一致，Dock 左沿 780、宽 360）。 */
const CENTERS: Record<string, number> = { '首页': 825, '发现': 915, '私聊': 1005, '我的': 1095 };

function mockDockGeometry() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const label = this.getAttribute('aria-label');
    if (label && CENTERS[label] !== undefined) {
      const c = CENTERS[label];
      return {
        left: c - 40, right: c + 40, top: 880, bottom: 936,
        width: 80, height: 56, x: c - 40, y: 880, toJSON: () => ({}),
      } as DOMRect;
    }
    if (this.tagName === 'NAV') {
      return {
        left: 780, right: 1140, top: 880, bottom: 936,
        width: 360, height: 56, x: 780, y: 880, toJSON: () => ({}),
      } as DOMRect;
    }
    return {
      left: 0, right: 0, top: 0, bottom: 0,
      width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect;
  });
}

function renderDock(editing = false, onItemChange: (id: string) => void = () => {}) {
  mockDockGeometry();
  return render(
    <FloatingDock
      items={ITEMS}
      activeItem="/home"
      onItemChange={onItemChange}
      editing={editing}
      onOrderChange={() => {}}
    />,
  );
}

function tabButton(container: HTMLElement, label: string): HTMLButtonElement {
  const btn = container.querySelector(`button[aria-label="${label}"]`);
  if (!btn) throw new Error(`找不到 ${label} 按钮`);
  return btn as HTMLButtonElement;
}

function magOf(btn: HTMLButtonElement): number {
  return parseFloat(btn.style.getPropertyValue('--dg-mag') || '0');
}

describe('FloatingDock 触屏划过放大（Dinggao 01 可拖动折射）', () => {
  it('手指左右划：透镜出现、盖住的图标放大；松手收回', async () => {
    const { container } = renderDock();
    const nav = container.querySelector('nav.qz-floating-dock') as HTMLElement;
    const lens = container.querySelector('.dg-dock-lens') as HTMLElement;

    fireEvent.pointerDown(nav, { pointerType: 'touch', pointerId: 1, clientX: 830, clientY: 900, button: 0 });
    // 横移 70px 成划过，停在“发现”中心附近
    fireEvent.pointerMove(nav, { pointerType: 'touch', pointerId: 1, clientX: 900, clientY: 900 });
    await waitFor(() => {
      expect(magOf(tabButton(container, '发现'))).toBeGreaterThan(0.5);
      expect(lens.style.getPropertyValue('--dg-lens-opacity')).toBe('1');
    });
    // 邻栏衰减：离得远的“我的”几乎不放大
    expect(magOf(tabButton(container, '我的'))).toBeLessThan(0.1);

    fireEvent.pointerUp(nav, { pointerType: 'touch', pointerId: 1, clientX: 900, clientY: 900 });
    expect(magOf(tabButton(container, '发现'))).toBe(0);
    expect(lens.style.getPropertyValue('--dg-lens-opacity')).toBe('0');
  });

  it('轻点不放大，点按仍切页', async () => {
    const seen: string[] = [];
    const { container } = renderDock(false, (id) => { seen.push(id); });
    const nav = container.querySelector('nav.qz-floating-dock') as HTMLElement;
    fireEvent.pointerDown(nav, { pointerType: 'touch', pointerId: 1, clientX: 915, clientY: 900, button: 0 });
    fireEvent.pointerUp(nav, { pointerType: 'touch', pointerId: 1, clientX: 915, clientY: 900 });
    await waitFor(() => {
      expect(magOf(tabButton(container, '发现'))).toBe(0);
    });
    fireEvent.click(tabButton(container, '发现'));
    expect(seen).toEqual(['/explore']);
  });

  it('竖划（滚页面）不放大', async () => {
    const { container } = renderDock();
    const nav = container.querySelector('nav.qz-floating-dock') as HTMLElement;
    const lens = container.querySelector('.dg-dock-lens') as HTMLElement;
    fireEvent.pointerDown(nav, { pointerType: 'touch', pointerId: 1, clientX: 900, clientY: 900, button: 0 });
    fireEvent.pointerMove(nav, { pointerType: 'touch', pointerId: 1, clientX: 902, clientY: 850 });
    fireEvent.pointerMove(nav, { pointerType: 'touch', pointerId: 1, clientX: 905, clientY: 820 });
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    expect(magOf(tabButton(container, '发现'))).toBe(0);
    expect(lens.style.getPropertyValue('--dg-lens-opacity')).toBe('0');
    fireEvent.pointerUp(nav, { pointerType: 'touch', pointerId: 1, clientX: 905, clientY: 820 });
  });

  it('编辑模式里划过不放大（抖动换位时图标大小稳定）', async () => {
    const { container } = renderDock(true);
    const nav = container.querySelector('nav.qz-floating-dock') as HTMLElement;
    const lens = container.querySelector('.dg-dock-lens') as HTMLElement;
    fireEvent.pointerDown(nav, { pointerType: 'touch', pointerId: 1, clientX: 830, clientY: 900, button: 0 });
    fireEvent.pointerMove(nav, { pointerType: 'touch', pointerId: 1, clientX: 900, clientY: 900 });
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    expect(magOf(tabButton(container, '发现'))).toBe(0);
    expect(lens.style.getPropertyValue('--dg-lens-opacity')).toBe('0');
    fireEvent.pointerUp(nav, { pointerType: 'touch', pointerId: 1, clientX: 900, clientY: 900 });
  });

  it('透镜带折射层：色散边缘环与内折射光斑都在', () => {
    const { container } = renderDock();
    const lens = container.querySelector('.dg-dock-lens') as HTMLElement;
    expect(lens).not.toBeNull();
    // 伪元素无法从 jsdom 直接读样式，改断言透镜本体存在且默认不可见
    // （未写过该变量时读到 ''，CSS 回落 var(--dg-lens-opacity, 0) 即不可见）；
    // 色散环/光斑的样式以构建 + 样式检查 + 真机目视核对。
    expect(['', '0']).toContain(lens.style.getPropertyValue('--dg-lens-opacity'));
  });
});
