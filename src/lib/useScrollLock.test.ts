import { describe, expect, it } from 'vitest';
import { lockScroll, unlockScroll, type ScrollLockDocument } from './useScrollLock';

// Node 环境没有真实 document，用结构相同的替身测引用计数与恢复逻辑；
// 真实浏览器里的锁住效果另由 Playwright 实测覆盖。

function stubDoc(): ScrollLockDocument & {
  documentElement: { style: { overflow: string; overscrollBehavior: string } };
  body: { style: { overflow: string; overscrollBehavior: string } };
} {
  return {
    documentElement: { style: { overflow: '', overscrollBehavior: '' } },
    body: { style: { overflow: '', overscrollBehavior: '' } },
  };
}

describe('lockScroll / unlockScroll', () => {
  it('只锁 body 锁不住时，html + body 一起锁住', () => {
    const doc = stubDoc();
    // 模拟本站现状：html 带 overflow-x:hidden（行内值为空、样式表值不体现在 style 上，
    // 这里只断言锁函数确实把两处都写成 hidden）。
    lockScroll(doc);
    expect(doc.documentElement.style.overflow).toBe('hidden');
    expect(doc.body.style.overflow).toBe('hidden');
    expect(doc.documentElement.style.overscrollBehavior).toBe('none');
    expect(doc.body.style.overscrollBehavior).toBe('none');
    unlockScroll(doc);
    expect(doc.documentElement.style.overflow).toBe('');
    expect(doc.body.style.overflow).toBe('');
  });

  it('两个弹窗叠加时，先关的不解后开的锁', () => {
    const doc = stubDoc();
    lockScroll(doc);
    lockScroll(doc);
    unlockScroll(doc);
    expect(doc.documentElement.style.overflow).toBe('hidden');
    expect(doc.body.style.overflow).toBe('hidden');
    unlockScroll(doc);
    expect(doc.documentElement.style.overflow).toBe('');
    expect(doc.body.style.overflow).toBe('');
  });

  it('恢复时还回加锁前的值，不是一律清空', () => {
    const doc = stubDoc();
    doc.documentElement.style.overflow = 'clip';
    doc.body.style.overflow = 'auto';
    lockScroll(doc);
    expect(doc.documentElement.style.overflow).toBe('hidden');
    unlockScroll(doc);
    expect(doc.documentElement.style.overflow).toBe('clip');
    expect(doc.body.style.overflow).toBe('auto');
  });

  it('多解一次不报错、不把别人的值清掉', () => {
    const doc = stubDoc();
    lockScroll(doc);
    unlockScroll(doc);
    unlockScroll(doc);
    expect(doc.documentElement.style.overflow).toBe('');
    expect(doc.body.style.overflow).toBe('');
  });
});
