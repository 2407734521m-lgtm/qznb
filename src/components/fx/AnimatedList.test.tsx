// @vitest-environment jsdom
// 回归：首页帖子墙向下翻出现大片空白（2026-12-20 实测）。
// 首批条目进视口触发容器 whileInView="show"（once）后，哨兵自动加载追加的新条目
// 必须可见，不能一直卡在 opacity: 0。
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AnimatedList, AnimatedListItem } from './AnimatedList';

type ObserverInstance = {
  observe: (el: Element) => void;
  disconnect: () => void;
  trigger: (isIntersecting: boolean) => void;
};

const observers: ObserverInstance[] = [];

class MockIntersectionObserver {
  private els = new Set<Element>();
  constructor(private cb: IntersectionObserverCallback) {
    observers.push({
      observe: (el: Element) => { this.els.add(el); },
      disconnect: () => { this.els.clear(); },
      trigger: (isIntersecting: boolean) => {
        const entries = [...this.els].map((target) => ({
          target,
          isIntersecting,
          intersectionRatio: isIntersecting ? 1 : 0,
        })) as IntersectionObserverEntry[];
        this.cb(entries, this as unknown as IntersectionObserver);
      },
    });
  }
  observe(el: Element) { this.els.add(el); }
  unobserve(el: Element) { this.els.delete(el); }
  disconnect() { this.els.clear(); }
}

vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

function List({ count }: { count: number }) {
  // 首页帖子墙的用法：会哨兵追加条目，用 reveal="onMount"
  return (
    <AnimatedList className="wall" reveal="onMount">
      {Array.from({ length: count }, (_, i) => (
        <AnimatedListItem key={`post-${i}`} index={i}>
          <span>帖子 {i}</span>
        </AnimatedListItem>
      ))}
    </AnimatedList>
  );
}

function NotifList({ filter }: { filter: 'all' | 'unread' }) {
  // Friends 页「消息」通知列表的用法：切换「全部/未读」或搜一下会重新挂载条目，用 reveal="onMount"
  const items = filter === 'all' ? ['通知 A', '通知 B'] : ['通知 C', '通知 D'];
  return (
    <AnimatedList className="notif" reveal="onMount">
      {items.map((label, i) => (
        <AnimatedListItem key={label} index={i}>
          <span>{label}</span>
        </AnimatedListItem>
      ))}
    </AnimatedList>
  );
}

describe('AnimatedList 追加条目可见性', () => {
  it('容器进视口后追加的新条目要显示出来，不能卡在 opacity 0', async () => {
    const { rerender } = render(<List count={2} />);
    // 容器进视口：触发 whileInView="show"
    act(() => { observers.forEach((o) => o.trigger(true)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
    expect(screen.getByText('帖子 0').closest('.fx-animated-item')).not.toBeNull();
    const first = screen.getByText('帖子 0').closest('.fx-animated-item') as HTMLElement;
    expect(first.style.opacity).toBe('1');

    // 模拟哨兵 loadMore：追加 2 条
    rerender(<List count={4} />);
    await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
    const third = screen.getByText('帖子 2').closest('.fx-animated-item') as HTMLElement;
    const fourth = screen.getByText('帖子 3').closest('.fx-animated-item') as HTMLElement;
    expect(third.style.opacity).toBe('1');
    expect(fourth.style.opacity).toBe('1');
  });

  it('Friends 通知列表：切换「全部/未读」或搜一下重新挂载的条目也要显示', async () => {
    const { rerender } = render(<NotifList filter="all" />);
    // 容器进视口：触发 whileInView="show"
    act(() => { observers.forEach((o) => o.trigger(true)); });
    await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
    const first = screen.getByText('通知 A').closest('.fx-animated-item') as HTMLElement;
    expect(first.style.opacity).toBe('1');

    // 模拟点「未读」切换：条目重新挂载（key 换了）
    rerender(<NotifList filter="unread" />);
    await act(async () => { await new Promise((r) => setTimeout(r, 800)); });
    const third = screen.getByText('通知 C').closest('.fx-animated-item') as HTMLElement;
    const fourth = screen.getByText('通知 D').closest('.fx-animated-item') as HTMLElement;
    expect(third.style.opacity).toBe('1');
    expect(fourth.style.opacity).toBe('1');
  });
});
