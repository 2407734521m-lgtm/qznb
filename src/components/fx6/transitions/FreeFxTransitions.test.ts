/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import {
  FreeFxAccordion,
  SpringModal,
  pageStackCoverAnimate,
  pageStackCoverInitial,
  pageStackFadeAnimate,
  pageStackFadeExit,
  pageStackFadeInitial,
  pageStackRecedeExit,
  springModalExit,
  springModalInitial,
  toggleAccordionIds,
} from './FreeFxTransitions';

const h = React.createElement;

// 每测结束都卸载（含 createPortal 到 document.body 的弹窗与退场中的
// AnimatePresence 子树），避免失败用例的残留节点污染下一测。
afterEach(() => { cleanup(); });

describe('page-stack 页面层叠滑动变体', () => {
  it('新页从下方盖上来：带位移与轻微放大', () => {
    expect(pageStackCoverInitial.y).toBe(56);
    expect(pageStackCoverInitial.scale).toBe(0.97);
    expect(pageStackCoverInitial.opacity).toBe(0);
    expect(pageStackCoverAnimate).toEqual({ opacity: 1, y: 0, scale: 1 });
  });

  it('旧页退场：原地缩小淡出，不位移', () => {
    expect(pageStackRecedeExit.scale).toBe(0.94);
    expect(pageStackRecedeExit.opacity).toBe(0);
    expect('y' in pageStackRecedeExit).toBe(false);
  });

  it('全屏页保持纯淡入淡出', () => {
    expect(pageStackFadeInitial).toEqual({ opacity: 0 });
    expect(pageStackFadeAnimate).toEqual({ opacity: 1 });
    expect(pageStackFadeExit).toEqual({ opacity: 0 });
  });
});

describe('modal-pop 弹簧弹窗变体', () => {
  it('正常动效：从下方 + 缩小带回弹入场', () => {
    const initial = springModalInitial(false);
    expect(initial.y).toBe(14);
    expect(initial.scale).toBe(0.94);
    const exit = springModalExit(false);
    expect(exit.y).toBe(8);
    expect(exit.scale).toBe(0.96);
  });

  it('减弱动效：只淡入淡出，不缩放位移', () => {
    expect(springModalInitial(true)).toEqual({ opacity: 0 });
    expect(springModalExit(true)).toEqual({ opacity: 0 });
  });
});

describe('accordion 开关纯函数', () => {
  it('单开：开新行收起旧行，再点同一行收起', () => {
    expect(toggleAccordionIds([], 'a', false)).toEqual(['a']);
    expect(toggleAccordionIds(['a'], 'b', false)).toEqual(['b']);
    expect(toggleAccordionIds(['a'], 'a', false)).toEqual([]);
  });

  it('多开：增删互不影响', () => {
    expect(toggleAccordionIds(['a'], 'b', true)).toEqual(['a', 'b']);
    expect(toggleAccordionIds(['a', 'b'], 'a', true)).toEqual(['b']);
  });
});

describe('FreeFxAccordion 渲染与无障碍', () => {
  const items = [
    { id: 'q1', title: '第一问', body: '第一答' },
    { id: 'q2', title: '第二问', body: '第二答' },
  ];

  it('行按钮带 aria-expanded 与 aria-controls，默认全收起', () => {
    const { getByText, queryByText } = render(
      h(FreeFxAccordion, { items, label: '常见问题' }),
    );
    const btn = getByText('第一问').closest('button');
    expect(btn?.getAttribute('aria-expanded')).toBe('false');
    expect(btn?.getAttribute('aria-controls')).toBe('fx6-acc-panel-q1');
    expect(queryByText('第一答')).toBeNull();
    expect(document.querySelector('.fx6-accordion')?.getAttribute('aria-label')).toBe('常见问题');
    expect(document.querySelector('.fx6-accordion')?.hasAttribute('data-reduced')).toBe(true);
  });

  it('点一行展开、单开互斥、再点收起', async () => {
    const { getByText, queryByText } = render(
      h(FreeFxAccordion, { items, label: '常见问题' }),
    );
    fireEvent.click(getByText('第一问'));
    expect(getByText('第一问').closest('button')?.getAttribute('aria-expanded')).toBe('true');
    expect(queryByText('第一答')).not.toBeNull();
    fireEvent.click(getByText('第二问'));
    // 收起是退场动画（Disclosure height 240ms），等帧跑完再断言卸载。
    await waitFor(() => expect(queryByText('第一答')).toBeNull());
    expect(queryByText('第二答')).not.toBeNull();
    fireEvent.click(getByText('第二问'));
    await waitFor(() => expect(queryByText('第二答')).toBeNull());
  });

  it('defaultOpenId 默认展开指定行', () => {
    const { queryByText } = render(
      h(FreeFxAccordion, { items, label: '常见问题', defaultOpenId: 'q2' }),
    );
    expect(queryByText('第一答')).toBeNull();
    expect(queryByText('第二答')).not.toBeNull();
  });
});

describe('SpringModal 渲染与无障碍', () => {
  it('打开时有 role=dialog 与 aria-label，关闭时卸载', async () => {
    const { rerender, queryByRole } = render(
      h(SpringModal, { open: true, onClose: () => {}, label: '游客登录', children: h('p', null, '内容') }),
    );
    const dialog = queryByRole('dialog');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('aria-label')).toBe('游客登录');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.closest('.fx6-spring-overlay')?.hasAttribute('data-reduced')).toBe(true);
    rerender(h(SpringModal, { open: false, onClose: () => {}, label: '游客登录', children: h('p', null, '内容') }));
    // 退场是弹簧动画，等帧跑完再断言卸载。
    await waitFor(() => expect(queryByRole('dialog')).toBeNull());
  });

  it('Esc 关闭，点蒙层关闭，点面板不关闭', () => {
    let closed = 0;
    const { getByRole } = render(
      h(SpringModal, { open: true, onClose: () => { closed += 1; }, label: '测试弹窗', children: h('p', null, '内容') }),
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toBe(1);
    fireEvent.click(getByRole('dialog'));
    expect(closed).toBe(1);
    fireEvent.click(document.querySelector('.fx6-spring-overlay') as Element);
    expect(closed).toBe(2);
  });
});
