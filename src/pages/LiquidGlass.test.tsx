// 液态玻璃演示页冒烟测试：22 组演示标题与关键交互文案都能渲染出来，
// 组件在无 WebGL 的 jsdom 里走 fallback、不抛错.
/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LiquidGlass from './LiquidGlass';

// jsdom lacks these browser APIs; stub them (real browsers have all three).
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe() {
        this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    }),
  });
});

const TITLES = [
  '按钮 GlassButton', '动作按钮 GlassActionButton', '分段切换 GlassTabs',
  '徽章 GlassBadge', '滑动确认 GlassSlideToConfirm', '玻璃卡片 GlassCard',
  '按钮组 GlassButtonGroup', '滑杆 RangeSlider', '开关 Switch', '复选框 Checkbox',
  '下拉选择 GlassSelect', '下拉菜单 GlassDropdownMenu', '气泡浮层 GlassPopover',
  '菜单 GlassMenu', '搜索 GlassSearch', '输入框 GlassInput', '弹窗 GlassDialog',
  '手风琴 GlassAccordion', '通知 GlassToaster', '日期转盘 GlassDateReel',
  '轮播 GlassCarousel', '扫页转场 sweepPage',
];

describe('LiquidGlass demo page', () => {
  // 22 个玻璃组件在 jsdom 里挂载很慢（WebGL fallback + canvas 桩），放宽超时。
  it('renders all 22 sections', { timeout: 30000 }, () => {
    render(
      <MemoryRouter>
        <LiquidGlass />
      </MemoryRouter>,
    );
    for (const title of TITLES) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
    }
    expect(document.querySelectorAll('.lg-demo')).toHaveLength(22);
  });
});
