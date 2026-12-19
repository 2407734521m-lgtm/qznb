/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';

const navigate = vi.fn();

vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));
vi.mock('../auth', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('../lib/installedApp', () => ({ isInApp: () => false }));
vi.mock('../lib/supabase', () => {
  const chain = (data: unknown[]) => {
    const obj: Record<string, unknown> = {};
    for (const m of ['select', 'in', 'is', 'ilike', 'order', 'or']) obj[m] = () => obj;
    obj.limit = () => Promise.resolve({ data, error: null });
    return obj;
  };
  return {
    supabase: {
      rpc: () => Promise.resolve({
        data: [{ id: 'm1', display_name: '小明同学', username: 'xiaoming', signature: null }],
        error: null,
      }),
      from: (table: string) => chain(table === 'posts'
        ? [{ id: 7, content: '同学聚会照片', section: 'feed', created_at: '2026-12-01' }]
        : []),
    },
  };
});

// jsdom 没有 ResizeObserver / scrollIntoView，cmdk 挂载时要用
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never;
Element.prototype.scrollIntoView = () => {};

import GlobalSearch from './GlobalSearch';

afterEach(() => { cleanup(); navigate.mockClear(); });

describe('GlobalSearch（GlassSearch）', () => {
  it('输入后出分组结果，回车打开第一条', async () => {
    const onClose = vi.fn();
    const { container, getByPlaceholderText } = render(<GlobalSearch open onClose={onClose} />);
    const input = getByPlaceholderText('搜索成员、动态、相册或公告');
    fireEvent.change(input, { target: { value: '同学' } });
    await waitFor(() => {
      // 结果行是上游 GlassSearch 渲染的 CommandItem（data-glass-item），
      // 旧 cmdk 的 .kb3-search-item 随第二批换组件已不存在。
      expect(container.querySelectorAll('[data-glass-item]').length).toBeGreaterThanOrEqual(2);
    });
    expect(container.textContent).toContain('小明同学');
    expect(container.textContent).toContain('成员');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();
  });

  it('Esc 关闭', () => {
    const onClose = vi.fn();
    render(<GlobalSearch open onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
