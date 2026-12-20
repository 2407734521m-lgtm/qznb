import { describe, expect, it } from 'vitest';
import {
  badgeDisplayName,
  badgeProgress,
  badgeRuleText,
  formatPointsDelta,
  ledgerReasonText,
  levelNameZh,
  nextBadgeProgress,
  parseBadgeRow,
  parseLeaderboardRow,
  parseLedgerRow,
  shortNumber,
  type PointsBadge,
} from './points';

const badge = (over: Partial<PointsBadge>): PointsBadge => ({
  id: 'b1',
  name: 'First Contribution',
  icon: 'images/badges/first-contribution.svg',
  description: 'Great! This is the begining of great things.',
  level: 1,
  rule: { kind: 'post_count', op: '=', min: 1 },
  unlocked: false,
  unlocked_at: null,
  ...over,
});

describe('shortNumber（上游 helpers.php 的 short_number 规则）', () => {
  it('1000 以下显示原数', () => {
    expect(shortNumber(0)).toBe('0');
    expect(shortNumber(20)).toBe('20');
    expect(shortNumber(999)).toBe('999');
  });
  it('1000+ 显示 1K+（向下取整）', () => {
    expect(shortNumber(1000)).toBe('1K+');
    expect(shortNumber(1500)).toBe('1K+');
    expect(shortNumber(999999)).toBe('999K+');
  });
  it('1000000+ 显示 1M+，1000000000+ 显示 1B+', () => {
    expect(shortNumber(1000000)).toBe('1M+');
    expect(shortNumber(2500000)).toBe('2M+');
    expect(shortNumber(1000000000)).toBe('1B+');
  });
  it('负数与非数字不套 K/M/B 规则', () => {
    expect(shortNumber(-20)).toBe('-20');
    expect(shortNumber(Number.NaN)).toBe('0');
  });
});

describe('levelNameZh（badge_levels 配置键原文 → 中文）', () => {
  it('三档都有中文名，未知键原样返回', () => {
    expect(levelNameZh('beginner')).toBe('初级');
    expect(levelNameZh('intermediate')).toBe('中级');
    expect(levelNameZh('advanced')).toBe('高级');
    expect(levelNameZh('other')).toBe('other');
  });
});

describe('badgeDisplayName（种子徽章中文显示名）', () => {
  it('两枚种子徽章有中文名，未知徽章用原名', () => {
    expect(badgeDisplayName('First Contribution')).toBe('初露锋芒');
    expect(badgeDisplayName('First Thousand Points')).toBe('千分达成');
    expect(badgeDisplayName('Some Future Badge')).toBe('Some Future Badge');
  });
});

describe('badgeRuleText（徽章规则 JSON → 中文解锁条件）', () => {
  it('四种 kind 与两种 op 都拼得出', () => {
    expect(badgeRuleText({ kind: 'total_points', op: '>=', min: 1000 })).toBe('累计积分达到 1000 分');
    expect(badgeRuleText({ kind: 'post_count', op: '=', min: 1 })).toBe('发布动态恰好为 1 条');
    expect(badgeRuleText({ kind: 'like_count', min: 10 })).toBe('被点赞达到 10 次');
    expect(badgeRuleText({ kind: 'checkin_count', op: '>=', min: 3 })).toBe('活动签到达到 3 次');
  });
  it('规则为空或形状不对时给通用文案，不抛错', () => {
    expect(badgeRuleText(null)).toBe('达成指定条件即可解锁');
    expect(badgeRuleText({ kind: 'total_points', min: 0 })).toBe('达成指定条件即可解锁');
  });
});

describe('ledgerReasonText / formatPointsDelta', () => {
  it('四种账本原因都有中文名', () => {
    expect(ledgerReasonText('post_published')).toBe('发布动态');
    expect(ledgerReasonText('event_checkin')).toBe('活动签到');
    expect(ledgerReasonText('post_liked')).toBe('被点赞');
    expect(ledgerReasonText('manual')).toBe('手动调整');
    expect(ledgerReasonText('unknown')).toBe('unknown');
  });
  it('正数带 + 号，负数原样', () => {
    expect(formatPointsDelta(20)).toBe('+20');
    expect(formatPointsDelta(-10)).toBe('-10');
  });
});

describe('badgeProgress / nextBadgeProgress', () => {
  const totals = { totalPoints: 20, postCount: 0, likeCount: 3 };
  it('total_points / post_count / like_count 用本页数据算进度', () => {
    expect(badgeProgress({ kind: 'total_points', op: '>=', min: 1000 }, totals)).toEqual({
      current: 20, target: 1000, fraction: 0.02,
    });
    expect(badgeProgress({ kind: 'post_count', op: '=', min: 1 }, totals)).toEqual({
      current: 0, target: 1, fraction: 0,
    });
    expect(badgeProgress({ kind: 'like_count', op: '>=', min: 10 }, totals)).toEqual({
      current: 3, target: 10, fraction: 0.3,
    });
  });
  it('checkin_count 在本页算不出来，fraction 为 null；进度超目标时封顶 1', () => {
    expect(badgeProgress({ kind: 'checkin_count', op: '>=', min: 3 }, totals)).toEqual({
      current: null, target: 3, fraction: null,
    });
    expect(badgeProgress({ kind: 'total_points', op: '>=', min: 10 }, totals)).toEqual({
      current: 20, target: 10, fraction: 1,
    });
  });
  it('nextBadgeProgress 挑进度占比最高的未解锁徽章', () => {
    const badges = [
      badge({ id: 'b1', rule: { kind: 'post_count', op: '=', min: 1 } }),
      badge({ id: 'b2', name: 'First Thousand Points', rule: { kind: 'total_points', op: '>=', min: 1000 } }),
    ];
    const next = nextBadgeProgress(badges, totals);
    expect(next?.badge.id).toBe('b2');
    expect(next?.remaining).toBe(980);
    expect(next?.fraction).toBe(0.02);
  });
  it('全部已解锁或只剩算不出进度的徽章时返回 null', () => {
    expect(nextBadgeProgress([badge({ unlocked: true })], totals)).toBeNull();
    expect(nextBadgeProgress([badge({ rule: { kind: 'checkin_count', op: '>=', min: 3 } })], totals)).toBeNull();
    expect(nextBadgeProgress([], totals)).toBeNull();
  });
});

describe('parseBadgeRow / parseLedgerRow / parseLeaderboardRow', () => {
  it('正常行解析出来，缺失 op 时默认 >=', () => {
    expect(parseBadgeRow({
      id: '10000000-0000-4000-8000-000000000001', name: 'First Contribution',
      icon: '', description: '', level: 1,
      rule: { kind: 'post_count', min: 1 }, unlocked: true, unlocked_at: '2026-12-20T00:00:00Z',
    })).toEqual({
      id: '10000000-0000-4000-8000-000000000001', name: 'First Contribution',
      icon: '', description: '', level: 1,
      rule: { kind: 'post_count', min: 1, op: '>=' }, unlocked: true, unlocked_at: '2026-12-20T00:00:00Z',
    });
    expect(parseLedgerRow({ id: 1, points: 20, reason: 'post_published', ref_type: 'post', ref_id: 7, actor_id: null, created_at: '2026-12-20T00:00:00Z' })).toEqual({
      id: 1, points: 20, reason: 'post_published', ref_type: 'post', ref_id: 7, actor_id: null, created_at: '2026-12-20T00:00:00Z',
    });
    expect(parseLeaderboardRow({ rank: 1, profile_id: 'u1', username: 'qianzhi', display_name: '千栀', avatar_path: null, total_points: 120, level: 1, level_name: 'beginner' })).toEqual({
      rank: 1, profile_id: 'u1', username: 'qianzhi', display_name: '千栀', avatar_path: null, total_points: 120, level: 1, level_name: 'beginner',
    });
  });
  it('形状不对的行返回 null，不抛错', () => {
    expect(parseBadgeRow(null)).toBeNull();
    expect(parseBadgeRow({ name: 'No Id' })).toBeNull();
    expect(parseLedgerRow({ id: 'x', points: 20, reason: 'post_published' })).toBeNull();
    expect(parseLeaderboardRow({ profile_id: 'u1' })).toBeNull();
  });
});
