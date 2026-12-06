import { describe, expect, it } from 'vitest';
import {
  MENTION_BANNER_TIMING,
  formatIslandUnreadBadge,
  messageMentionsUser,
  shouldShowIslandUnreadBadge,
} from './islandMention';

const ME = '17f8af1a-6d6d-4f2d-b8d9-080e1996a1bb';
const OTHER = '185189e0-ee52-4fdd-9386-a1e968e8d557';

describe('messageMentionsUser', () => {
  it('matches an inline @[label](uid) mention of the signed-in user', () => {
    expect(messageMentionsUser(`@[千栀](${ME}) 看一下这个`, ME)).toBe(true);
  });

  it('matches when several members are mentioned', () => {
    expect(messageMentionsUser(`@[千](${OTHER}) @[千栀](${ME}) 一起`, ME)).toBe(true);
  });

  it('does not match mentions of other members', () => {
    expect(messageMentionsUser(`@[千](${OTHER}) 在吗`, ME)).toBe(false);
  });

  it('does not match plain text, malformed mentions, or non-string bodies', () => {
    expect(messageMentionsUser('@千栀 在吗', ME)).toBe(false);
    expect(messageMentionsUser(`@[千栀](${ME}`, ME)).toBe(false);
    expect(messageMentionsUser(null, ME)).toBe(false);
    expect(messageMentionsUser(undefined, ME)).toBe(false);
    expect(messageMentionsUser(42, ME)).toBe(false);
    expect(messageMentionsUser(`@[千栀](${ME})`, '')).toBe(false);
  });
});

describe('MENTION_BANNER_TIMING', () => {
  it('keeps the C-mix banner timings', () => {
    expect(MENTION_BANNER_TIMING).toEqual({ enterMs: 260, holdMs: 3000, exitMs: 200, mergeWindowMs: 800 });
  });
});

describe('formatIslandUnreadBadge', () => {
  it('hides at zero and caps at 99+', () => {
    expect(formatIslandUnreadBadge(0)).toBeNull();
    expect(formatIslandUnreadBadge(-3)).toBeNull();
    expect(formatIslandUnreadBadge(Number.NaN)).toBeNull();
    expect(formatIslandUnreadBadge(1)).toBe('1');
    expect(formatIslandUnreadBadge(99)).toBe('99');
    expect(formatIslandUnreadBadge(100)).toBe('99+');
  });
});

describe('shouldShowIslandUnreadBadge', () => {
  const base = { count: 3, presentation: 'compact', alertActive: false, docked: false, fullscreenSuppressed: false };

  it('shows over the compact and minimal pill', () => {
    expect(shouldShowIslandUnreadBadge(base)).toBe(true);
    expect(shouldShowIslandUnreadBadge({ ...base, presentation: 'minimal' })).toBe(true);
  });

  it('hides over the expanded card, at zero, and while an alert owns the island', () => {
    expect(shouldShowIslandUnreadBadge({ ...base, presentation: 'expanded' })).toBe(false);
    expect(shouldShowIslandUnreadBadge({ ...base, count: 0 })).toBe(false);
    expect(shouldShowIslandUnreadBadge({ ...base, alertActive: true })).toBe(false);
  });

  it('hides while docked or suppressed by fullscreen', () => {
    expect(shouldShowIslandUnreadBadge({ ...base, docked: true })).toBe(false);
    expect(shouldShowIslandUnreadBadge({ ...base, fullscreenSuppressed: true })).toBe(false);
  });
});
