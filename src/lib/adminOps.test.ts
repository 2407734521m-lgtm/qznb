import { describe, expect, it } from 'vitest';
import {
  ADMIN_OPS_TOOLS,
  ageLabel,
  daysBetween,
  dedupeLines,
  groupNames,
  inspectUrl,
  passwordStrength,
  scanTextRisk,
  textStats,
  toCsv,
  voteStats,
} from './adminOps';

describe('admin ops tool registry', () => {
  it('contains at least 100 unique useful tools', () => {
    expect(ADMIN_OPS_TOOLS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(ADMIN_OPS_TOOLS.map(tool => tool.id)).size).toBe(ADMIN_OPS_TOOLS.length);
    expect(ADMIN_OPS_TOOLS.every(tool => tool.title && tool.description && tool.action)).toBe(true);
  });

  it('covers every operations category', () => {
    const categories = new Set(ADMIN_OPS_TOOLS.map(tool => tool.category));
    expect(categories.size).toBe(10);
  });
});

describe('admin ops helpers', () => {
  it('dedupes and groups names deterministically', () => {
    expect(dedupeLines('小明\n小红\n小明，小刚')).toEqual(['小明', '小红', '小刚']);
    expect(groupNames(['a', 'b', 'c', 'd', 'e'], 2, 'seed').flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('calculates votes and text stats', () => {
    expect(voteStats('A\nB\nA')).toEqual([
      { name: 'A', count: 2, percent: 66.7 },
      { name: 'B', count: 1, percent: 33.3 },
    ]);
    expect(textStats('你好，班级！https://qianzhi.pw').links).toHaveLength(1);
  });

  it('flags risky text, links and weak passwords', () => {
    expect(scanTextRisk('加我微信 abcdef，手机号 13800138000').length).toBeGreaterThanOrEqual(2);
    expect(inspectUrl('http://bit.ly/test').risks.length).toBeGreaterThanOrEqual(2);
    expect(passwordStrength('123456').label).toBe('很弱');
    expect(passwordStrength('River!2026#Class').score).toBe(5);
  });

  it('formats csv, ages and date differences', () => {
    expect(toCsv([['a', 'b,c'], ['x', 'y"z']])).toBe('a,"b,c"\nx,"y""z"');
    expect(ageLabel(new Date(Date.now() - 90 * 60000).toISOString())).toBe('1 小时');
    expect(daysBetween('2026-12-01', '2026-12-12')).toBe(11);
  });
});
