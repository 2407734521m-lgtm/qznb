import { describe, expect, it } from 'vitest';
import { dedupeById, needsExpand, parsePostParam } from '../guestPaging';

// 游客端第 2 批 A 线：P2-1 去重、P2-4 ?post= 解析、P2-7 折叠判定。
describe('dedupeById（P2-1/P2-2 翻页去重）', () => {
  it('新行与已有 id 重复时只保留已有的一条，顺序不变', () => {
    const current = [{ id: 1 }, { id: 2 }];
    const rows = [{ id: 2 }, { id: 3 }];
    expect(dedupeById(current, rows)).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it('新行内部重复也只保留一条', () => {
    expect(dedupeById([{ id: 'a' }], [{ id: 'b' }, { id: 'b' }])).toEqual([{ id: 'a' }, { id: 'b' }]);
  });

  it('无重复时直接追加', () => {
    expect(dedupeById([], [{ id: 1 }, { id: 2 }])).toEqual([{ id: 1 }, { id: 2 }]);
  });
});

describe('parsePostParam（P2-4 ?post= 解析）', () => {
  it('读到 post 值', () => {
    expect(parsePostParam('post=123')).toBe('123');
    expect(parsePostParam('?post=550e8400-e29b-41d4-a716-446655440000&tab=posts')).toBe('550e8400-e29b-41d4-a716-446655440000');
  });

  it('无 post 参数时返回 null', () => {
    expect(parsePostParam('')).toBeNull();
    expect(parsePostParam('tab=posts')).toBeNull();
  });

  it('空值/只有空白时返回 null', () => {
    expect(parsePostParam('post=')).toBeNull();
    expect(parsePostParam('post=%20%20')).toBeNull();
  });
});

describe('needsExpand（P2-7 6 行折叠判定）', () => {
  it('短文不折叠', () => {
    expect(needsExpand('今天天气很好。')).toBe(false);
    expect(needsExpand('短句\n换行两行')).toBe(false);
  });

  it('超过 6 行的长文折叠', () => {
    expect(needsExpand('这是一段很长的正文。'.repeat(30))).toBe(true);
    expect(needsExpand(['一', '二', '三', '四', '五', '六', '七'].join('\n'))).toBe(true);
  });

  it('正好 6 行不折叠，第 7 行才折叠', () => {
    expect(needsExpand(['一', '二', '三', '四', '五', '六'].join('\n'))).toBe(false);
    expect(needsExpand('一'.repeat(42 * 6))).toBe(false);
    expect(needsExpand('一'.repeat(42 * 6 + 1))).toBe(true);
  });
});
