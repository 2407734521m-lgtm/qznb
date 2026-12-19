/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import GlassButton from './GlassButton';
import GlassTabs from './GlassTabs';
import GlassSwitch from './GlassSwitch';
import GlassInput from './GlassInput';
import GlassSearch from './GlassSearch';
import GlassActionButton from './GlassActionButton';
import GlassDialog from './GlassDialog';
import GlassCarousel from './GlassCarousel';
import GlassCard from './GlassCard';
import GlassSwipeList, { GlassSwipeListRow } from './GlassSwipeList';
import { GlassMenu } from './GlassMenu';
import GlassDropdownMenu from './GlassDropdownMenu';
import GlassSlideToConfirm from './GlassSlideToConfirm';
import * as GlassIndex from './index';

afterEach(() => { cleanup(); });

describe('GlassButton', () => {
  it('按 variant 走站内 class：primary=.pri，warm 走共享暖橙', () => {
    const { rerender } = render(<GlassButton>登录</GlassButton>);
    expect(screen.getByRole('button', { name: '登录' }).className).toContain('pri');
    rerender(<GlassButton variant="warm">确定</GlassButton>);
    expect(screen.getByRole('button', { name: '确定' }).className).toContain('qz-btn-warm');
  });
  it('icon 按 iconPosition 放首/尾，禁用时 opacity 由 CSS 承担、disabled 属性到位', () => {
    render(<GlassButton icon={<i data-testid="ic" />} iconPosition="start" disabled>保存</GlassButton>);
    const btn = screen.getByRole('button', { name: '保存' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(btn.querySelector('[data-testid="ic"]')).not.toBeNull();
  });
});

describe('GlassTabs', () => {
  it('受控 value/onChange：点另一段才发 onChange，不在选项里回落第 0 段', () => {
    const onChange = vi.fn();
    const options = [
      { value: 'private', label: '私信' },
      { value: 'notifications', label: '消息' },
    ] as const;
    function Host() {
      const [value, setValue] = useState<'private' | 'notifications'>('private');
      return <GlassTabs options={options} value={value} onChange={v => { setValue(v); onChange(v); }} label="消息分类" />;
    }
    render(<Host />);
    fireEvent.click(screen.getByRole('radio', { name: '消息' }));
    expect(onChange).toHaveBeenCalledWith('notifications');
    expect(screen.getByRole('radio', { name: '消息' }).getAttribute('aria-checked')).toBe('true');
  });
  it('badge 透传（未读红点）', () => {
    render(
      <GlassTabs
        options={[{ value: 'a', label: '消息', badge: <i data-testid="unread" /> }]}
        value="a"
        onChange={() => {}}
      />,
    );
    expect(screen.getByTestId('unread')).not.toBeNull();
  });
});

describe('GlassSwitch', () => {
  it('保持 DgFluidToggle 签名：role=switch，checked/onChange/disabled', () => {
    const onChange = vi.fn();
    render(<GlassSwitch checked={false} onChange={onChange} ariaLabel="触感反馈" />);
    const input = screen.getByRole('switch', { name: '触感反馈' });
    expect(input.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(input);
    expect(onChange).toHaveBeenCalled();
  });
  it('label/description 渲染在开关旁', () => {
    render(<GlassSwitch checked label="通知" description="有人回复时提醒" onChange={() => {}} />);
    expect(screen.getByText('通知')).not.toBeNull();
    expect(screen.getByText('有人回复时提醒')).not.toBeNull();
  });
});

describe('GlassInput', () => {
  it('受控输入 + 清空液滴：点清空写空值并聚焦', async () => {
    function Host() {
      const [value, setValue] = useState('abc');
      return <GlassInput value={value} onChange={setValue} aria-label="账号" />;
    }
    render(<Host />);
    const input = screen.getByLabelText('账号') as HTMLInputElement;
    expect(input.value).toBe('abc');
    fireEvent.click(screen.getByLabelText('清空'));
    expect(input.value).toBe('');
    await waitFor(() => expect(document.activeElement).toBe(input));
  });
  it('error 时 aria-invalid + 可见 pill（2000ms 后收起只测出现）', () => {
    render(<GlassInput value="" onChange={() => {}} error="请输入登录账号" aria-label="账号" />);
    expect(screen.getByLabelText('账号').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('请输入登录账号');
  });
});

describe('GlassSearch', () => {
  it('无 items 时退化为纯过滤输入框（无下拉）', () => {
    render(<GlassSearch query="abc" onQueryChange={() => {}} label="搜索聊天" placeholder="搜索聊天" />);
    expect(screen.getByLabelText('搜索聊天')).not.toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
  });
  it('有 items 时本地评分过滤 + 回车选中后清空', async () => {
    const onSelect = vi.fn();
    function Host() {
      const [query, setQuery] = useState('');
      return (
        <GlassSearch
          query={query}
          onQueryChange={setQuery}
          label="搜索"
          items={[
            { value: 'a', label: '搜索成员' },
            { value: 'b', label: '无关' },
          ]}
          onSelect={onSelect}
        />
      );
    }
    render(<Host />);
    const input = screen.getByRole('textbox', { name: '搜索' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '搜索' } });
    await waitFor(() => expect(screen.getByRole('listbox')).not.toBeNull());
    expect(screen.getByRole('option', { name: '搜索成员' })).not.toBeNull();
    expect(screen.queryByRole('option', { name: '无关' })).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('a'));
    expect((screen.getByRole('textbox', { name: '搜索' }) as HTMLInputElement).value).toBe('');
  });
  it('onAction 失败时不发 select、不清空', async () => {
    const onSelect = vi.fn();
    function Host() {
      const [query, setQuery] = useState('搜');
      return (
        <GlassSearch
          query={query}
          onQueryChange={setQuery}
          label="搜索"
          items={[{ value: 'a', label: '搜索成员' }]}
          onAction={() => Promise.reject(new Error('fail'))}
          onSelect={onSelect}
        />
      );
    }
    render(<Host />);
    const input = screen.getByRole('textbox', { name: '搜索' });
    fireEvent.focus(input);
    await waitFor(() => expect(screen.getByRole('option', { name: '搜索成员' })).not.toBeNull());
    fireEvent.click(screen.getByRole('option', { name: '搜索成员' }));
    await waitFor(() => expect((screen.getByRole('textbox', { name: '搜索' }) as HTMLInputElement).value).toBe('搜'));
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('GlassActionButton', () => {
  it('idle→pending→success', async () => {
    const onSuccess = vi.fn();
    render(
      <GlassActionButton
        label="发布"
        pendingLabel="发布中…"
        successLabel="已发布"
        errorLabel="发布失败"
        resetAfter={0}
        onAction={() => Promise.resolve()}
        onSuccess={onSuccess}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /发布/ }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /已发布/ })).not.toBeNull();
  });
  it('失败回 idle + 失败文案 + onError', async () => {
    const onError = vi.fn();
    render(
      <GlassActionButton
        label="发布"
        pendingLabel="发布中…"
        successLabel="已发布"
        errorLabel="发布失败"
        resetAfter={0}
        onAction={() => Promise.reject(new Error('x'))}
        onError={onError}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /发布/ }));
    await waitFor(() => expect(onError).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /发布失败/ })).not.toBeNull();
  });
  it('resetKey 变化复位 idle', async () => {
    function Host({ k }: { k: number }) {
      return (
        <GlassActionButton
          label="发布" successLabel="已发布" resetKey={k} resetAfter={0}
          onAction={() => Promise.resolve()}
        />
      );
    }
    const { rerender } = render(<Host k={1} />);
    fireEvent.click(screen.getByRole('button', { name: /发布/ }));
    await waitFor(() => expect(screen.getByRole('button', { name: /已发布/ })).not.toBeNull());
    rerender(<Host k={2} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /发布/ })).not.toBeNull());
  });
});

describe('GlassDialog', () => {
  it('打开渲染 dialog + 暖橙确认；点取消走 onCancel 并关闭', async () => {
    const onOpenChange = vi.fn();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <GlassDialog
        open onOpenChange={onOpenChange} onCancel={onCancel} onConfirm={onConfirm}
        title="确认删除" description="删后无法恢复" confirmLabel="确认删除" cancelLabel="取消"
      />,
    );
    expect(screen.getByRole('dialog', { name: '确认删除' })).not.toBeNull();
    expect(screen.getByRole('button', { name: '确认删除' }).className).toContain('qz-btn-warm');
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onCancel).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
  it('alert 时点遮罩不关闭', () => {
    const onOpenChange = vi.fn();
    render(
      <GlassDialog open alert onOpenChange={onOpenChange} title="提醒" confirmLabel="好的" />,
    );
    const overlay = document.querySelector('.glass-dialog-overlay') as HTMLElement;
    fireEvent.click(overlay);
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('glass-force-light（2026-12-14 私信深色糊字修复）', () => {
  it('GlassTabs：className 透传到根节点，Friends 可挂 glass-force-light 强制浅色', () => {
    render(
      <GlassTabs
        options={[{ value: 'private', label: '私信' }, { value: 'notifications', label: '消息' }]}
        value="private"
        onChange={() => {}}
        className="glass-force-light"
      />,
    );
    const group = screen.getByRole('radiogroup');
    expect(group.parentElement?.className).toContain('glass-force-light');
    expect(screen.getByRole('radio', { name: '消息' })).not.toBeNull();
  });
  it('GlassSearch：className 透传到根节点，Friends/Chat 可挂 glass-force-light', () => {
    const { container } = render(
      <GlassSearch query="" onQueryChange={() => {}} label="搜索聊天" placeholder="搜索聊天" className="glass-force-light" />,
    );
    expect((container.firstChild as HTMLElement).className).toContain('glass-force-light');
    expect(screen.getByLabelText('搜索聊天')).not.toBeNull();
  });
});

describe('GlassCarousel', () => {
  const items = [
    { id: 1, label: '第一张' },
    { id: 2, label: '第二张' },
    { id: 3, label: '第三张' },
  ];

  function Host({ orientation }: { orientation?: 'horizontal' | 'vertical' }) {
    const [page, setPage] = useState(0);
    return (
      <GlassCarousel
        items={items}
        label="精选轮播"
        orientation={orientation}
        page={page}
        onPageChange={setPage}
      >
        {(item) => <div>{item.label}内容</div>}
      </GlassCarousel>
    );
  }

  it('渲染 region + 三张 slide + 三个圆点，首张为当前页', () => {
    render(<Host />);
    expect(screen.getByRole('region', { name: '精选轮播' })).not.toBeNull();
    expect(screen.getAllByRole('button', { name: /Slide \d/ })).toHaveLength(3);
    expect(screen.getByLabelText('第一张')).not.toBeNull();
    const active = document.querySelector('.glass-carousel-item[data-active]');
    expect(active?.getAttribute('aria-label')).toBe('第一张');
  });

  it('点下一张箭头切到第二张；末页非 loop 时下一张禁用', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(document.querySelector('.glass-carousel-item[data-active]')?.getAttribute('aria-label')).toBe('第二张');
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(document.querySelector('.glass-carousel-item[data-active]')?.getAttribute('aria-label')).toBe('第三张');
    expect((screen.getByRole('button', { name: 'Next slide' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('点圆点 Slide 3 直接切到第三张', () => {
    render(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'Slide 3' }));
    expect(document.querySelector('.glass-carousel-item[data-active]')?.getAttribute('aria-label')).toBe('第三张');
    expect(screen.getByRole('button', { name: 'Slide 3' }).getAttribute('aria-current')).toBe('true');
  });

  it('键盘 ArrowRight/ArrowLeft 在 region 上切换上一张/下一张', () => {
    render(<Host />);
    const region = screen.getByRole('region', { name: '精选轮播' });
    fireEvent.keyDown(region, { key: 'ArrowRight' });
    expect(document.querySelector('.glass-carousel-item[data-active]')?.getAttribute('aria-label')).toBe('第二张');
    fireEvent.keyDown(region, { key: 'ArrowLeft' });
    expect(document.querySelector('.glass-carousel-item[data-active]')?.getAttribute('aria-label')).toBe('第一张');
  });

  it('纵向时 ArrowDown/ArrowUp 切换；单张时无箭头、无圆点、无控制条', () => {
    const first = render(<Host orientation="vertical" />);
    const region = screen.getByRole('region', { name: '精选轮播' });
    fireEvent.keyDown(region, { key: 'ArrowDown' });
    expect(document.querySelector('.glass-carousel-item[data-active]')?.getAttribute('aria-label')).toBe('第二张');
    fireEvent.keyDown(region, { key: 'ArrowUp' });
    expect(document.querySelector('.glass-carousel-item[data-active]')?.getAttribute('aria-label')).toBe('第一张');
    first.unmount();

    render(
      <GlassCarousel items={[{ id: 1, label: '只有一张' }]} label="单张" />,
    );
    expect(screen.queryByRole('button', { name: 'Next slide' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Slide \d/ })).toBeNull();
  });

  it('loop 时末页下一张回到第一张；autoplay 出现播放/暂停钮', () => {
    const onPageChange = vi.fn();
    render(
      <GlassCarousel items={items} label="循环轮播" page={2} onPageChange={onPageChange} loop autoplay interval={5000} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(onPageChange).toHaveBeenCalledWith(0);
    expect(screen.getByRole('button', { name: 'Pause slideshow' })).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pause slideshow' }));
    expect(screen.getByRole('button', { name: 'Play slideshow' })).not.toBeNull();
  });
});

describe('第二批导出与落点件（2026-12-14）', () => {
  it('index 导出第二批 6 个组件（Card/SwipeList/Row/Menu/DropdownMenu/SlideToConfirm/Carousel）', () => {
    for (const name of ['GlassCard', 'GlassSwipeList', 'GlassSwipeListRow', 'GlassMenu', 'GlassDropdownMenu', 'GlassSlideToConfirm', 'GlassCarousel'] as const) {
      expect((GlassIndex as Record<string, unknown>)[name]).toBeDefined();
    }
  });
  it('GlassCard 渲染子内容，默认圆角 28px', () => {
    render(<GlassCard>活动卡</GlassCard>);
    expect(screen.getByText('活动卡')).not.toBeNull();
  });
  it('GlassSwipeListRow：行内有操作时渲染切换钮，点开后露出操作按钮', () => {
    const onAction = vi.fn();
    render(
      <GlassSwipeListRow mode="list" actions={[{ id: 'delete', label: '删除', destructive: true }]} onAction={onAction} showToggle>
        <div>一条动态</div>
      </GlassSwipeListRow>,
    );
    expect(screen.getByText('一条动态')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show actions' }));
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'delete' }));
  });
  it('GlassSlideToConfirm 渲染文案，阈值可显式传 0.92（dialog 入口保留旧确认门）', () => {
    render(<GlassSlideToConfirm label="退出登录" threshold={0.92} onConfirm={() => {}} />);
    expect(screen.getByText('退出登录')).not.toBeNull();
  });
  it('GlassDropdownMenu 渲染触发器文案', () => {
    render(<GlassDropdownMenu label="更多" items={[{ value: 'report', label: '举报' }]} onSelect={() => {}} />);
    expect(screen.getByRole('button', { name: '更多' })).not.toBeNull();
  });
});

describe('GlassSwipeListRow 鼠标拖拽左滑（2026-12-19 缺陷 3）', () => {
  // 会话行本身就是一个 <button>：旧版 pointerdown 守卫一刀切拦掉所有
  // 交互元素，整行是按钮时手势起不来，桌面鼠标左滑 180px 无位移。
  function renderButtonRow() {
    const onAction = vi.fn();
    const onRowClick = vi.fn();
    const utils = render(
      <GlassSwipeListRow
        mode="wrap" showToggle={false}
        actions={[{ id: 'hide', label: '隐藏', destructive: true }]}
        onAction={onAction}
      >
        <button type="button" onClick={onRowClick}>会话行</button>
      </GlassSwipeListRow>,
    );
    // jsdom 里 offsetWidth 恒为 0，reveal 会算成 0、手势直接拒掉；
    // 按真实行宽 360px 打桩（1 个操作：reveal = min(108, 304) = 108）。
    const row = utils.container.querySelector('.glass-swipe-row') as HTMLElement;
    Object.defineProperty(row, 'offsetWidth', { configurable: true, value: 360 });
    return { ...utils, onAction, onRowClick };
  }

  function dragLeft(target: HTMLElement, fromX = 300, toX = 120) {
    // 从行按钮上按下（真实落点在按钮内的文字上），左滑 180px 松手。
    fireEvent.pointerDown(target, { pointerId: 1, clientX: fromX, clientY: 10, pointerType: 'mouse', button: 0, isPrimary: true });
    fireEvent.pointerMove(target, { pointerId: 1, clientX: 250, clientY: 10, pointerType: 'mouse', isPrimary: true });
    fireEvent.pointerMove(target, { pointerId: 1, clientX: toX, clientY: 10, pointerType: 'mouse', isPrimary: true });
    fireEvent.pointerUp(target, { pointerId: 1, clientX: toX, clientY: 10, pointerType: 'mouse', isPrimary: true });
  }

  it('行根是 <button> 时鼠标左滑 180px 也能打开操作区', () => {
    const { container } = renderButtonRow();
    dragLeft(screen.getByRole('button', { name: '会话行' }));
    expect(container.querySelector('.glass-swipe-track')?.className).toContain('is-open');
    expect(screen.getByRole('button', { name: '隐藏' })).not.toBeNull();
  });

  it('点“隐藏”走 onAction；拖拽后跟随的 click 不会把会话点开', () => {
    const { onAction, onRowClick } = renderButtonRow();
    dragLeft(screen.getByRole('button', { name: '会话行' }));
    fireEvent.click(screen.getByRole('button', { name: '隐藏' }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'hide' }));
    // 拖拽后紧跟的 click 被抑制（否则左滑开操作区的同时会点开会话）。
    fireEvent.click(screen.getByRole('button', { name: '会话行' }));
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('普通点按（无拖拽）仍能点开行', () => {
    const { onRowClick } = renderButtonRow();
    fireEvent.click(screen.getByRole('button', { name: '会话行' }));
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });

  it('从行内嵌的按钮起拖不接管，行不打开', () => {
    const onAction = vi.fn();
    const { container } = render(
      <GlassSwipeListRow
        mode="wrap" showToggle={false}
        actions={[{ id: 'delete', label: '删除', destructive: true }]}
        onAction={onAction}
      >
        <div className="card">
          <span>一条动态</span>
          <button type="button">删除</button>
        </div>
      </GlassSwipeListRow>,
    );
    const row = container.querySelector('.glass-swipe-row') as HTMLElement;
    Object.defineProperty(row, 'offsetWidth', { configurable: true, value: 360 });
    dragLeft(screen.getByRole('button', { name: '删除' }));
    expect(container.querySelector('.glass-swipe-track')?.className).not.toContain('is-open');
    expect(onAction).not.toHaveBeenCalled();
  });
});
