import { describe, expect, it } from 'vitest';
import {
  avatarToneIndex,
  clientTweetMetaLine,
  commentCountLabel,
  formatTweetCount,
  likeCountLabel,
  likePopMotion,
  tweetHandle,
  tweetMetaParts,
} from './fx4TweetHelpers';

describe('TweetCard 推文头（259）', () => {
  it('tweetHandle 优先用户名并规范化 @ 与空白', () => {
    expect(tweetHandle('wangmiao', '王妙')).toBe('@wangmiao');
    expect(tweetHandle('@wangmiao', '王妙')).toBe('@wangmiao');
    expect(tweetHandle('@@wang miao', '王妙')).toBe('@wangmiao');
    expect(tweetHandle('  xiao_chen  ', '小陈')).toBe('@xiao_chen');
  });

  it('tweetHandle 用户名缺失回落显示名，两者皆空返回空串', () => {
    expect(tweetHandle('', '小 陈')).toBe('@小陈');
    expect(tweetHandle(null, '王妙')).toBe('@王妙');
    expect(tweetHandle('   ', '  ')).toBe('');
    expect(tweetHandle(undefined, undefined)).toBe('');
  });

  it('tweetMetaParts 剔除空片段，皆空返回空数组', () => {
    expect(tweetMetaParts('@wangmiao', '3 小时前')).toEqual(['@wangmiao', '3 小时前']);
    expect(tweetMetaParts('', '刚刚')).toEqual(['刚刚']);
    expect(tweetMetaParts('@wangmiao', '')).toEqual(['@wangmiao']);
    expect(tweetMetaParts('', '')).toEqual([]);
  });
});

describe('TweetCard 互动计数（259）', () => {
  it('formatTweetCount 万以下原样、万/亿缩写、异常回落 0', () => {
    expect(formatTweetCount(0)).toBe('0');
    expect(formatTweetCount(7)).toBe('7');
    expect(formatTweetCount(9999)).toBe('9999');
    expect(formatTweetCount(10000)).toBe('1万');
    expect(formatTweetCount(12345)).toBe('1.2万');
    expect(formatTweetCount(99999)).toBe('10万');
    expect(formatTweetCount(123456789)).toBe('1.2亿');
    expect(formatTweetCount(100000000)).toBe('1亿');
    expect(formatTweetCount(-3)).toBe('0');
    expect(formatTweetCount(Number.NaN)).toBe('0');
    expect(formatTweetCount(12.9)).toBe('12');
  });

  it('likeCountLabel 0 赞不显示数字，有赞显示缩写计数', () => {
    expect(likeCountLabel(0)).toBe('');
    expect(likeCountLabel(-1)).toBe('');
    expect(likeCountLabel(Number.NaN)).toBe('');
    expect(likeCountLabel(1)).toBe('1');
    expect(likeCountLabel(25000)).toBe('2.5万');
  });

  it('commentCountLabel 始终显示数字，0 显示 0', () => {
    expect(commentCountLabel(0)).toBe('0');
    expect(commentCountLabel(5)).toBe('5');
    expect(commentCountLabel(12000)).toBe('1.2万');
  });

  it('likePopMotion 减动效峰值与时长减小且不为零', () => {
    const full = likePopMotion(false);
    const reduced = likePopMotion(true);
    expect(full.peakScale).toBeGreaterThan(1);
    expect(reduced.peakScale).toBeGreaterThan(1);
    expect(reduced.peakScale).toBeLessThan(full.peakScale);
    expect(reduced.durationMs).toBeLessThan(full.durationMs);
    expect(reduced.durationMs).toBeGreaterThan(0);
  });
});

describe('ClientTweetCard 寄语推文卡（344）', () => {
  it('avatarToneIndex 同名恒定同色且落在色调区间内', () => {
    expect(avatarToneIndex('王妙')).toBe(avatarToneIndex('王妙'));
    expect(avatarToneIndex('')).toBe(0);
    for (const name of ['王妙', '小陈', '同学', '😀', 'a', '长名字同学甲乙丙']) {
      const idx = avatarToneIndex(name);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(5);
    }
    expect(avatarToneIndex('王妙', 3)).toBeLessThan(3);
    expect(avatarToneIndex('王妙', 0)).toBeLessThan(5);
  });

  it('clientTweetMetaLine 署名与日期用 · 连接，空段剔除', () => {
    expect(clientTweetMetaLine('小明 → 小红', '12-06 17:29')).toBe('小明 → 小红 · 12-06 17:29');
    expect(clientTweetMetaLine('小明 → 全班', '')).toBe('小明 → 全班');
    expect(clientTweetMetaLine('', '12-06 17:29')).toBe('12-06 17:29');
    expect(clientTweetMetaLine('', '')).toBe('');
  });
});
