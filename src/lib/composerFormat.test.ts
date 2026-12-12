import { describe, expect, it } from 'vitest';
import { applyFormat } from './composerFormat';

describe('applyFormat', () => {
  it('wraps selection in bold markup and keeps it selected', () => {
    const r = applyFormat('你好世界', 0, 2, 'bold');
    expect(r.value).toBe('**你好**世界');
    expect(r.value.slice(r.selectionStart, r.selectionEnd)).toBe('你好');
  });

  it('toggles markup off when already wrapped', () => {
    const r = applyFormat('**你好**世界', 2, 4, 'bold');
    expect(r.value).toBe('你好世界');
    expect(r.value.slice(r.selectionStart, r.selectionEnd)).toBe('你好');
  });

  it('inserts placeholder when nothing selected', () => {
    const r = applyFormat('', 0, 0, 'italic');
    expect(r.value).toBe('__文字__');
  });

  it('adds and removes quote prefix at line start', () => {
    const added = applyFormat('第一行\n第二行', 5, 5, 'quote');
    expect(added.value).toBe('第一行\n> 第二行');
    const removed = applyFormat(added.value, added.selectionStart, added.selectionEnd, 'quote');
    expect(removed.value).toBe('第一行\n第二行');
  });

  it('builds link markup and selects the url part', () => {
    const r = applyFormat('看这里', 1, 3, 'link', 'https://example.com');
    expect(r.value).toBe('看[这里](https://example.com)');
    expect(r.value.slice(r.selectionStart, r.selectionEnd)).toBe('https://example.com');
  });
});
