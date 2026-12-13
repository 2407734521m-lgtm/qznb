import { describe, expect, it } from 'vitest';
import {
  actionLetterDurationMs,
  clampNumber,
  flickDirection,
  glassTabIndex,
  normalizeSearchQuery,
  rankAndLimitSearch,
  rankSearchItem,
  shouldReplaceErrorOnInvalid,
  shouldReplaceErrorPill,
  shouldShake,
  springLinearEasing,
  TOAST_ARRIVE_SPRING,
} from './helpers';

describe('normalizeSearchQuery', () => {
  it('去重音 + ı→i + 小写：sik 能找到 Şikâyet', () => {
    expect(normalizeSearchQuery('Şikâyet')).toBe('sikayet');
    expect(normalizeSearchQuery('SİK')).toBe('sik');
  });
});

describe('rankSearchItem', () => {
  it('空查询=1，开头=5，单词开头=4，包含=3，keyword=2，否则 0', () => {
    expect(rankSearchItem({ label: '搜索' }, '')).toBe(1);
    expect(rankSearchItem({ label: '搜索成员' }, '搜索')).toBe(5);
    expect(rankSearchItem({ label: '站内 搜索' }, '搜索')).toBe(4);
    expect(rankSearchItem({ label: '站内搜索' }, '搜索')).toBe(3);
    expect(rankSearchItem({ label: '成员', keywords: ['搜索'] }, '搜索')).toBe(2);
    expect(rankSearchItem({ label: '成员' }, '搜索')).toBe(0);
  });
});

describe('rankAndLimitSearch', () => {
  it('按分降序、去重、截断 limit', () => {
    const items = [
      { value: 'a', label: '成员' },
      { value: 'b', label: '搜索成员' },
      { value: 'b', label: '搜索成员' },
      { value: 'c', label: '无关' },
    ];
    expect(rankAndLimitSearch(items, '搜索', 2).map(i => i.value)).toEqual(['b']);
    expect(rankAndLimitSearch(items, '', 2).map(i => i.value)).toEqual(['a', 'b']);
  });
});

describe('clampNumber', () => {
  it('钳制到区间', () => {
    expect(clampNumber(5, 0, 3)).toBe(3);
    expect(clampNumber(-1, 0, 3)).toBe(0);
    expect(clampNumber(2, 0, 3)).toBe(2);
  });
});

describe('springLinearEasing', () => {
  it('toast 入场弹簧生成 24 步 linear()，时长钳制在 0.15–3s', () => {
    const { easing, durationMs } = springLinearEasing(TOAST_ARRIVE_SPRING);
    expect(easing.startsWith('linear(0.0000 0.0000')).toBe(true);
    const last = easing.slice(easing.lastIndexOf(' ') + 1, -1);
    expect(Number(last)).toBeGreaterThanOrEqual(0.99);
    expect(easing.split(',').length).toBe(25);
    expect(durationMs).toBeGreaterThanOrEqual(150);
    expect(durationMs).toBeLessThanOrEqual(3000);
  });
});

describe('错误 pill 防抖', () => {
  it('150ms 内不替换，100ms 档同理；60ms 内不重复抖', () => {
    expect(shouldReplaceErrorPill(1000, 900)).toBe(false);
    expect(shouldReplaceErrorPill(1000, 800)).toBe(true);
    expect(shouldReplaceErrorOnInvalid(1000, 950)).toBe(false);
    expect(shouldReplaceErrorOnInvalid(1000, 800)).toBe(true);
    expect(shouldShake(1000, 950)).toBe(false);
    expect(shouldShake(1000, 900)).toBe(true);
  });
});

describe('flickDirection', () => {
  it('末 80ms 快速甩动顺方向，否则按位置', () => {
    // 80ms 内从 0.2 甩到 0.9：归一化速度 0.00875/ms > 0.11/47
    expect(flickDirection([[0, 0.2], [80, 0.9]], 0.9)).toBe('on');
    expect(flickDirection([[0, 0.9], [80, 0.2]], 0.2)).toBe('off');
    // 慢移：按 dragPos
    expect(flickDirection([[0, 0.2], [500, 0.3]], 0.6)).toBe('on');
    expect(flickDirection([[0, 0.2], [500, 0.3]], 0.4)).toBe('off');
    expect(flickDirection([[0, 0.6]], 0.6)).toBe('on');
  });
});

describe('glassTabIndex', () => {
  it('选中值在选项里返回下标，否则回落 0', () => {
    const opts = [{ value: 'a' }, { value: 'b' }] as const;
    expect(glassTabIndex(opts, 'b')).toBe(1);
    expect(glassTabIndex(opts, 'z' as 'a')).toBe(0);
    expect(glassTabIndex(opts, null)).toBe(0);
  });
});

describe('actionLetterDurationMs', () => {
  it('0.25 + 0.01 × (字符数-1)，emoji 按 Array.from 计', () => {
    expect(actionLetterDurationMs('发布')).toBe(260);
    expect(actionLetterDurationMs('🚀')).toBe(250);
  });
});
