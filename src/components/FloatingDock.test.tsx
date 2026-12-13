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

/**
 * glisse 在挂载时要 matchMedia（减动效/深色）与 ResizeObserver（栏位尺寸），
 * 拖动时要 setPointerCapture / hasPointerCapture 与 clientWidth / offsetWidth，
 * jsdom 全都没有，先在用例里补桩；WebGL2 在 jsdom 里拿不到上下文，glisse
 * 会自己退回磨砂（不设 data-refracting），不影响选页逻辑。
 */
beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })),
  });
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  if (typeof Element.prototype.setPointerCapture !== 'function') {
    Element.prototype.setPointerCapture = () => {};
    Element.prototype.releasePointerCapture = () => {};
    Element.prototype.hasPointerCapture = () => false;
  }
});

function mockDockGeometry() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // glisse 栏位：按文字找中心（它不写 aria-label）。
    if (this.classList?.contains('lg-tab')) {
      const label = (this.textContent ?? '').trim();
      const c = CENTERS[label];
      if (c !== undefined) {
        return {
          left: c - 40, right: c + 40, top: 880, bottom: 936,
          width: 80, height: 56, x: c - 40, y: 880, toJSON: () => ({}),
        } as DOMRect;
      }
    }
    const label = this.getAttribute('aria-label');
    if (label && CENTERS[label] !== undefined) {
      const c = CENTERS[label];
      return {
        left: c - 40, right: c + 40, top: 880, bottom: 936,
        width: 80, height: 56, x: c - 40, y: 880, toJSON: () => ({}),
      } as DOMRect;
    }
    // glisse 的栏框：松手落点判定（near）与手势盒子都读它的 rect。
    if (this.tagName === 'NAV' || this.classList?.contains('lg-tab-bar')) {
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

function renderDock(
  editing = false,
  onItemChange: (id: string) => void = () => {},
  reducedMotion = false,
) {
  mockDockGeometry();
  const result = render(
    <FloatingDock
      items={ITEMS}
      activeItem="/home"
      onItemChange={onItemChange}
      editing={editing}
      onOrderChange={() => {}}
      reducedMotion={reducedMotion}
    />,
  );
  // glisse 的落点按 clientWidth / 栏数算槽宽（jsdom 里全是 0，得补真实值；
  // 328 = 4 栏 × 80px + 两侧 4px 内边距，与 FloatingDock 传的变量一致）。
  const bar = result.container.querySelector('.lg-tab-bar') as HTMLElement | null;
  if (bar) {
    Object.defineProperty(bar, 'clientWidth', { configurable: true, value: 328 });
    Object.defineProperty(bar, 'offsetWidth', { configurable: true, value: 328 });
    const lens = result.container.querySelector('.lg-tab-lens') as HTMLElement | null;
    if (lens) Object.defineProperty(lens, 'offsetHeight', { configurable: true, value: 48 });
  }
  return result;
}

function glisseTab(container: HTMLElement, label: string): HTMLButtonElement {
  const tabs = [...container.querySelectorAll('button.lg-tab')];
  const tab = tabs.find((t) => (t.textContent ?? '').trim().includes(label));
  if (!tab) throw new Error(`找不到 glisse 栏位 ${label}`);
  return tab as HTMLButtonElement;
}

function editTabButton(container: HTMLElement, label: string): HTMLButtonElement {
  const btn = container.querySelector(`button[aria-label="${label}"]`);
  if (!btn) throw new Error(`找不到 ${label} 按钮`);
  return btn as HTMLButtonElement;
}

describe('FloatingDock glisse 可拖透镜', () => {
  it('非编辑态渲染 glisse TabBar：四栏齐全、选中栏标出、旧透镜已删', () => {
    const { container } = renderDock();
    const bar = container.querySelector('.lg-tab-bar') as HTMLElement;
    expect(bar).not.toBeNull();
    expect(bar.getAttribute('data-theme')).toBe('light');
    const tabs = [...container.querySelectorAll('button.lg-tab')];
    expect(tabs.map((t) => t.querySelector('.lg-tab-label')?.textContent)).toEqual(['首页', '发现', '私聊', '我的']);
    expect(tabs[0].hasAttribute('data-selected')).toBe(true);
    expect(tabs.slice(1).every((t) => !t.hasAttribute('data-selected'))).toBe(true);
    // PR #1081 那套已删干净：没有 CSS 透镜、没有放大变量。
    expect(container.querySelector('.dg-dock-lens')).toBeNull();
    expect(container.querySelector('.dg-dock-icon')).toBeNull();
  });

  it('轻点切页：按下松手落在“发现”上就切过去', async () => {
    const seen: string[] = [];
    const { container } = renderDock(false, (id) => { seen.push(id); });
    const tab = glisseTab(container, '发现');
    // isPrimary: glisse 的手势入口只认主指针，jsdom 里 PointerEvent 默认不是主指针，必须显式传。
    fireEvent.pointerDown(tab, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 915, clientY: 900, button: 0 });
    fireEvent.pointerUp(tab, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 915, clientY: 900, button: 0 });
    await waitFor(() => { expect(seen).toEqual(['/explore']); });
  });

  it('拖动落点切页：从“首页”按住拖到“发现”松手', async () => {
    const seen: string[] = [];
    const { container } = renderDock(false, (id) => { seen.push(id); });
    const home = glisseTab(container, '首页');
    fireEvent.pointerDown(home, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 825, clientY: 900, button: 0 });
    fireEvent.pointerMove(window, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 915, clientY: 900 });
    fireEvent.pointerUp(window, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: 915, clientY: 900, button: 0 });
    await waitFor(() => { expect(seen).toEqual(['/explore']); });
  });

  it('编辑模式仍走普通按钮、不渲染 glisse TabBar', () => {
    const { container } = renderDock(true);
    expect(container.querySelector('.lg-tab-bar')).toBeNull();
    expect(editTabButton(container, '发现')).not.toBeNull();
    expect(editTabButton(container, '首页').getAttribute('aria-current')).toBe('page');
  });

  it('reduced-motion 仍走普通按钮、不渲染 glisse TabBar', () => {
    const { container } = renderDock(false, () => {}, true);
    expect(container.querySelector('.lg-tab-bar')).toBeNull();
    expect(editTabButton(container, '发现')).not.toBeNull();
  });
});
