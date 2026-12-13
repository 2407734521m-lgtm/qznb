/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import DgLiquidPill from './DgLiquidPill';
import { computeLensGeometry } from './DgImageMagnifier';

afterEach(() => {
  cleanup();
});

describe('DgLiquidPill 液态玻璃形变操作胶囊', () => {
  it('三态文案按 phase 切换，不编造进度数字', () => {
    const props = {
      idleLabel: '发送给已选择的 3 个账号',
      workingLabel: '发送中…',
      doneLabel: '已发送',
      onClick: vi.fn(),
    };
    const { rerender, container } = render(<DgLiquidPill phase="idle" {...props} />);
    expect(container.textContent).toContain('发送给已选择的 3 个账号');
    expect(container.querySelector('[data-phase="idle"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/\d+%/);

    rerender(<DgLiquidPill phase="working" {...props} />);
    expect(container.textContent).toContain('发送中…');
    expect(container.querySelector('.dg-liquid-pill-wave')).not.toBeNull();
    expect(container.textContent).not.toMatch(/\d+%/);

    rerender(<DgLiquidPill phase="done" {...props} />);
    expect(container.textContent).toContain('已发送');
    expect(container.querySelector('.dg-liquid-pill-check')).not.toBeNull();
    expect(container.querySelector('.dg-liquid-pill-ring')).not.toBeNull();
  });

  it('保留调用方类名、禁用态与点击', () => {
    const onClick = vi.fn();
    const { container } = render(
      <DgLiquidPill
        phase="idle"
        idleLabel="发送"
        workingLabel="发送中…"
        doneLabel="已发送"
        confirming
        disabled
        onClick={onClick}
        className="admin-email-send-button"
      />,
    );
    const button = container.querySelector('button');
    expect(button?.className).toContain('admin-email-send-button');
    expect(button?.className).toContain('is-confirming');
    expect(button?.disabled).toBe(true);
    fireEvent.click(button!);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('空闲态点击透传 onClick', () => {
    const onClick = vi.fn();
    const { container } = render(
      <DgLiquidPill phase="idle" idleLabel="发送" workingLabel="发送中…" doneLabel="已发送" onClick={onClick} />,
    );
    fireEvent.click(container.querySelector('button')!);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('computeLensGeometry 放大镜几何', () => {
  const rect = { left: 100, top: 50, width: 400, height: 300 };

  it('镜片中心跟随指针，背景按 zoom 倍反向偏移', () => {
    const g = computeLensGeometry(300, 200, rect, 140, 2);
    expect(g.visible).toBe(true);
    expect(g.x).toBe(300);
    expect(g.y).toBe(200);
    // 图内点 (200,150)，zoom 2，半径 70：背景偏移 -(200*2-70) / -(150*2-70)
    expect(g.bgX).toBe(-330);
    expect(g.bgY).toBe(-230);
    expect(g.bgW).toBe(800);
    expect(g.bgH).toBe(600);
    expect(g.radius).toBe(70);
  });

  it('镜片中心钳制在图内，不跑出边缘', () => {
    const g = computeLensGeometry(110, 60, rect, 140, 2);
    expect(g.visible).toBe(true);
    expect(g.x).toBe(100 + 70);
    expect(g.y).toBe(50 + 70);
  });

  it('指针在图外时不可见', () => {
    expect(computeLensGeometry(50, 200, rect, 140, 2).visible).toBe(false);
    expect(computeLensGeometry(300, 400, rect, 140, 2).visible).toBe(false);
  });
});
