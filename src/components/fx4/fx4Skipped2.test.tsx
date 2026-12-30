/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import CallChip from './CallChip';
import PeekRating from './PeekRating';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('275 PeekRating 偷看评分', () => {
  it('按 count 画星，点第 4 颗星报 4 分', () => {
    const onChange = vi.fn();
    render(<PeekRating count={5} value={0} onChange={onChange} allowClear={false} labels={['1 分', '2 分', '3 分', '4 分', '5 分']} ariaLabel="打分（1 到 5 分）" />);
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(5);
    fireEvent.click(radios[3]);
    expect(onChange).toHaveBeenCalledWith(4);
  });

  it('value=3 时前 3 颗星点亮', () => {
    const { container } = render(<PeekRating count={5} value={3} readOnly ariaLabel="3 分（共 5 分）" />);
    const lit = container.querySelectorAll('.peek-rating__glyph[data-lit="true"]');
    expect(lit).toHaveLength(3);
  });

  it('allowClear=false 时再点已选的星仍报该分，不会清零', () => {
    const onChange = vi.fn();
    render(<PeekRating count={5} value={3} onChange={onChange} allowClear={false} ariaLabel="打分" />);
    fireEvent.click(screen.getAllByRole('radio')[2]);
    expect(onChange).toHaveBeenCalledWith(3);
    expect(onChange).not.toHaveBeenCalledWith(0);
  });

  it('count=10（问卷 max 上限）画 10 颗星', () => {
    render(<PeekRating count={10} value={0} onChange={() => {}} allowClear={false} size={20} ariaLabel="打分（1 到 10 分）" />);
    expect(screen.getAllByRole('radio')).toHaveLength(10);
  });
});

describe('267 CallChip 通话胶囊', () => {
  it('running 态显示名字、参数与计时', () => {
    render(<CallChip name="主站 App" argument="检查更新" status="running" />);
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText('主站 App')).toBeTruthy();
    expect(screen.getByText('检查更新')).toBeTruthy();
    expect(document.querySelector('.call-chip__timer')).toBeTruthy();
  });

  it('error 态点胶囊触发 onRetry', () => {
    const onRetry = vi.fn();
    render(<CallChip name="主站 App" argument="检查更新" status="error" onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry 主站 App 检查更新' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('error 态在没有 DOMMatrix 的环境也不抛错（锁文件 jsdom 31.0.1 没有它，CI 已复现）', () => {
    const g = globalThis as { DOMMatrix?: unknown };
    const saved = g.DOMMatrix;
    // 故意删掉全局构造器，模拟 CI 的 jsdom
    delete g.DOMMatrix;
    try {
      const onRetry = vi.fn();
      render(<CallChip name="主站 App" argument="检查更新" status="error" onRetry={onRetry} />);
      fireEvent.click(screen.getByRole('button', { name: 'Retry 主站 App 检查更新' }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    } finally {
      if (saved !== undefined) g.DOMMatrix = saved;
    }
  });

  it('done 态打勾', () => {
    const { container } = render(<CallChip name="主站 App" argument="检查更新" status="done" />);
    expect(container.querySelector('.call-chip[data-status="done"]')).toBeTruthy();
  });
});
