/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import {
  BellRingIcon,
  CheckDrawIcon,
  DownloadArrowIcon,
  GearSpinIcon,
  LockShackleIcon,
  TrashLidIcon,
} from './FreeFxIcons';

afterEach(() => cleanup());

describe('BellRingIcon 铃铛摇晃', () => {
  it('ring 时带 is-ringing 类并渲染铃铛 svg', () => {
    const { container } = render(<BellRingIcon ring size={16} />);
    expect(container.querySelector('.fx6-bell.is-ringing')).not.toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('不 ring 时静态、无 is-ringing', () => {
    const { container } = render(<BellRingIcon size={16} />);
    expect(container.querySelector('.fx6-bell')).not.toBeNull();
    expect(container.querySelector('.is-ringing')).toBeNull();
  });

  it('装饰性默认 aria-hidden，给了 label 才 role=img + aria-label', () => {
    const { container, rerender } = render(<BellRingIcon ring />);
    expect(container.querySelector('.fx6-bell')?.getAttribute('aria-hidden')).toBe('true');
    rerender(<BellRingIcon ring label="有新通知" />);
    expect(container.querySelector('.fx6-bell')?.getAttribute('role')).toBe('img');
    expect(container.querySelector('.fx6-bell')?.getAttribute('aria-label')).toBe('有新通知');
  });

  it('点一下重播：svg 换挂载', () => {
    const { container } = render(<BellRingIcon ring />);
    const before = container.querySelector('svg');
    fireEvent.click(container.querySelector('.fx6-bell')!);
    expect(container.querySelector('svg')).not.toBe(before);
  });
});

describe('GearSpinIcon 齿轮转动', () => {
  it('spin 时带 is-spinning 类', () => {
    const { container } = render(<GearSpinIcon spin size={16} />);
    expect(container.querySelector('.fx6-gear.is-spinning')).not.toBeNull();
  });

  it('不 spin 时无 is-spinning，点一下重播', () => {
    const { container } = render(<GearSpinIcon size={16} />);
    expect(container.querySelector('.is-spinning')).toBeNull();
    const before = container.querySelector('svg');
    fireEvent.click(container.querySelector('.fx6-gear')!);
    expect(container.querySelector('svg')).not.toBe(before);
  });
});

describe('DownloadArrowIcon 下载箭头', () => {
  it('downloading 时带 is-downloading 类', () => {
    const { container } = render(<DownloadArrowIcon downloading size={16} />);
    expect(container.querySelector('.fx6-download.is-downloading')).not.toBeNull();
  });

  it('未下载时静态', () => {
    const { container } = render(<DownloadArrowIcon size={16} />);
    expect(container.querySelector('.is-downloading')).toBeNull();
  });
});

describe('CheckDrawIcon 对勾描画', () => {
  it('渲染描画路径（pathLength=1，供 stroke-dashoffset 描画）', () => {
    const { container } = render(<CheckDrawIcon size={16} />);
    const path = container.querySelector('.fx6-check-path');
    expect(path).not.toBeNull();
    expect(path?.getAttribute('pathLength')).toBe('1');
    expect(path?.getAttribute('d')).toBe('M4 12.5 9.5 18 20 6.5');
  });

  it('点一下重播：svg 换挂载', () => {
    const { container } = render(<CheckDrawIcon size={16} />);
    const before = container.querySelector('svg');
    fireEvent.click(container.querySelector('.fx6-check')!);
    expect(container.querySelector('svg')).not.toBe(before);
  });
});

describe('TrashLidIcon 垃圾桶盖', () => {
  it('渲染盖子组与桶身路径', () => {
    const { container } = render(<TrashLidIcon size={16} />);
    expect(container.querySelector('.fx6-trash-lid')).not.toBeNull();
    expect(container.querySelectorAll('svg path').length).toBeGreaterThanOrEqual(4);
  });

  it('点一下重播：svg 换挂载', () => {
    const { container } = render(<TrashLidIcon size={16} />);
    const before = container.querySelector('svg');
    fireEvent.click(container.querySelector('.fx6-trash')!);
    expect(container.querySelector('svg')).not.toBe(before);
  });
});

describe('LockShackleIcon 锁扣开合', () => {
  it('open 时带 is-open，不开时不带 is-open/is-closing（首挂不闪合上动画）', () => {
    const { container, rerender } = render(<LockShackleIcon size={16} />);
    expect(container.querySelector('.fx6-lock.is-open')).toBeNull();
    expect(container.querySelector('.is-closing')).toBeNull();
    rerender(<LockShackleIcon size={16} open />);
    expect(container.querySelector('.fx6-lock.is-open')).not.toBeNull();
  });

  it('开过再合上时带 is-closing', () => {
    const { container, rerender } = render(<LockShackleIcon size={16} open />);
    rerender(<LockShackleIcon size={16} open={false} />);
    expect(container.querySelector('.fx6-lock.is-closing')).not.toBeNull();
  });

  it('渲染锁扣路径', () => {
    const { container } = render(<LockShackleIcon size={16} open label="隐私设置已解锁" />);
    expect(container.querySelector('.fx6-lock-shackle')).not.toBeNull();
    expect(container.querySelector('.fx6-lock')?.getAttribute('aria-label')).toBe('隐私设置已解锁');
  });
});
