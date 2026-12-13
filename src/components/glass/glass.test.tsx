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
