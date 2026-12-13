/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import DgFluidToggle from './DgFluidToggle';
import DgSegmentedCapsule, { dgSegmentIndex } from './DgSegmentedCapsule';
import DualDropletLens from './DualDropletLens';

afterEach(() => { cleanup(); });

const SEG_OPTIONS = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
] as const;

describe('dgSegmentIndex', () => {
  it('选中值返回对应下标，未知值回落第 0 段', () => {
    expect(dgSegmentIndex(SEG_OPTIONS, 'dark')).toBe(2);
    expect(dgSegmentIndex(SEG_OPTIONS, 'light')).toBe(1);
    expect(dgSegmentIndex(SEG_OPTIONS, 'nope' as 'system')).toBe(0);
  });
});

describe('DgFluidToggle 流体开关', () => {
  it('渲染为 switch，aria-checked 与 checked 一致', () => {
    const { container } = render(
      <DgFluidToggle checked={false} onChange={() => {}} ariaLabel="触感反馈" />,
    );
    const input = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.getAttribute('role')).toBe('switch');
    expect(input.getAttribute('aria-checked')).toBe('false');
    expect(input.getAttribute('aria-label')).toBe('触感反馈');
    expect(container.querySelector('.dg-fluid')).not.toBeNull();
    expect(container.querySelector('.dg-fluid-knob-glass')).not.toBeNull();
    // 首次挂载不播拉伸动画
    expect(container.querySelector('.dg-fluid-knob-glass.is-stretching')).toBeNull();
  });

  it('点按触发 onChange，checked 翻转后播一次拉伸', () => {
    // 像真实调用方一样用受控包装：onChange 里读到的 target.checked 是
    // 事件当时的值（React 在事件派发后会把受控 input 恢复成 prop 值，
    // 事后从 mock 里读 target.checked 会读到恢复后的 false）。
    const seen: boolean[] = [];
    function Harness() {
      const [checked, setChecked] = useState(false);
      return (
        <DgFluidToggle
          checked={checked}
          onChange={e => { seen.push(e.target.checked); setChecked(e.target.checked); }}
          ariaLabel="触感反馈"
        />
      );
    }
    const { container } = render(<Harness />);
    fireEvent.click(container.querySelector('input[type="checkbox"]') as HTMLInputElement);
    expect(seen).toEqual([true]);
    expect(container.querySelector('.dg-fluid.is-on')).not.toBeNull();
    expect(container.querySelector('.dg-fluid-knob-glass.is-stretching')).not.toBeNull();
  });

  it('disabled 时开关不可点：input 带 disabled、根节点带 is-disabled', () => {
    // jsdom 的 fireEvent 会绕过 disabled 直接派发事件（真浏览器不会），
    // 故这里不断言 fireEvent 行为，只断言传到 DOM 的 disabled 状态。
    const onChange = vi.fn();
    const { container } = render(
      <DgFluidToggle checked={false} onChange={onChange} disabled ariaLabel="触感反馈" />,
    );
    const input = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(container.querySelector('.dg-fluid.is-disabled')).not.toBeNull();
  });
});

describe('DgSegmentedCapsule 分段胶囊', () => {
  it('渲染 radiogroup，选中项 aria-checked，滑块下标与选中一致', () => {
    const { container, getByRole } = render(
      <DgSegmentedCapsule options={SEG_OPTIONS} value="light" onChange={() => {}} ariaLabel="外观" />,
    );
    expect(getByRole('radiogroup', { name: '外观' })).not.toBeNull();
    const buttons = container.querySelectorAll('.dg-seg > button');
    expect(buttons.length).toBe(3);
    expect(buttons[1].getAttribute('aria-checked')).toBe('true');
    expect(buttons[1].classList.contains('is-active')).toBe(true);
    const pill = container.querySelector('.dg-seg-pill') as HTMLElement;
    expect(pill.style.getPropertyValue('--dg-seg-index')).toBe('1');
    expect(pill.style.getPropertyValue('--dg-seg-count')).toBe('3');
    // 首次挂载不播拉伸动画
    expect(container.querySelector('.dg-seg-pill-glass.is-stretching')).toBeNull();
  });

  it('点未选中项触发 onChange，选中下标变化后播一次拉伸', () => {
    const onChange = vi.fn();
    const { container, getByText, rerender } = render(
      <DgSegmentedCapsule options={SEG_OPTIONS} value="system" onChange={onChange} ariaLabel="外观" />,
    );
    fireEvent.click(getByText('深色'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('dark');
    // 点已选中项不重复触发
    fireEvent.click(getByText('跟随系统'));
    expect(onChange).toHaveBeenCalledTimes(1);
    rerender(
      <DgSegmentedCapsule options={SEG_OPTIONS} value="dark" onChange={onChange} ariaLabel="外观" />,
    );
    const pill = container.querySelector('.dg-seg-pill') as HTMLElement;
    expect(pill.style.getPropertyValue('--dg-seg-index')).toBe('2');
    expect(container.querySelector('.dg-seg-pill-glass.is-stretching')).not.toBeNull();
  });
});

describe('DualDropletLens 双液滴光学透镜', () => {
  it('WebGL2 不可用时回退纯文字卡，不留空白画布', () => {
    // jsdom 没有 WebGL2 上下文，getContext('webgl2') 返回 null。
    const { container, getByText } = render(<DualDropletLens />);
    expect(container.querySelector('.dg-droplet-lens')).not.toBeNull();
    expect(container.querySelector('canvas')).toBeNull();
    expect(getByText('Class Memory')).not.toBeNull();
    expect(getByText('OPTICAL SDF')).not.toBeNull();
    expect(container.querySelector('.dg-droplet-lens-fallback')).not.toBeNull();
  });
});
