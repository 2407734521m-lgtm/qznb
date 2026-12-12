import { describe, expect, it } from 'vitest';
import { decideWebSync } from './webSync';

describe('decideWebSync 网站同步分级', () => {
  it('同版/无标记不处理', () => {
    expect(decideWebSync('abc', { build: 'abc', level: 'major' })).toBe('none');
    expect(decideWebSync(null, { build: 'x', level: 'major' })).toBe('none');
    expect(decideWebSync('abc', null)).toBe('none');
  });
  it('小修静默同步', () => {
    expect(decideWebSync('abc', { build: 'def', level: 'minor' })).toBe('silent');
  });
  it('明显更新弹窗可稍后', () => {
    expect(decideWebSync('abc', { build: 'def', level: 'major' })).toBe('prompt');
  });
  it('不兼容必须同步', () => {
    expect(decideWebSync('abc', { build: 'def', level: 'breaking' })).toBe('forced');
  });
});
