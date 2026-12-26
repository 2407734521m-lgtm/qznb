// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { scrollActiveElementIntoView } from '../visualViewport';

// P2-14：键盘弹起时把聚焦输入框滚入可见区。
// 只测纯函数 scrollActiveElementIntoView；visualViewport 监听的挂载由
// useVisualViewportResizeScroll 在 Login 里调用，tsc/build 覆盖接线。
describe('scrollActiveElementIntoView', () => {
  it('聚焦的输入框调用 scrollIntoView({ block: "nearest" })', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    expect(document.activeElement).toBe(input);
    const spy = vi.fn();
    input.scrollIntoView = spy as unknown as typeof input.scrollIntoView;
    scrollActiveElementIntoView(document);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
    input.remove();
  });

  it('无聚焦元素（activeElement 为 body）时什么都不做、不抛错', () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    expect(document.activeElement).toBe(document.body);
    expect(() => scrollActiveElementIntoView(document)).not.toThrow();
  });

  it('聚焦元素没有 scrollIntoView 时不抛错', () => {
    const div = document.createElement('div');
    div.tabIndex = -1;
    document.body.appendChild(div);
    div.focus();
    expect(document.activeElement).toBe(div);
    (div as unknown as Record<string, unknown>).scrollIntoView = undefined;
    expect(() => scrollActiveElementIntoView(document)).not.toThrow();
    div.remove();
  });
});
