import { describe, expect, it } from 'vitest';
import { createCountdownIslandActivity, resolveCountdownLabel } from './QianzhiIslandCountdownActivity';

// Local-time construction keeps the wording assertions timezone-independent.
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
const NOW = new Date(2026, 11, 6, 12, 0).getTime();

describe('resolveCountdownLabel', () => {
  it('returns null for past events and events beyond one week', () => {
    expect(resolveCountdownLabel(local(6, 11), NOW)).toBeNull();
    expect(resolveCountdownLabel(local(20, 9), NOW)).toBeNull();
    expect(resolveCountdownLabel('not-a-date', NOW)).toBeNull();
  });

  it('counts whole days for events later in the week', () => {
    expect(resolveCountdownLabel(local(9, 9), NOW)).toEqual({
      compact: '还有 3 天',
      detail: '3 天后 · 12月9日 09:00',
    });
  });

  it('names tomorrow with its start time', () => {
    expect(resolveCountdownLabel(local(7, 8, 30), NOW)?.compact).toBe('明天 08:30');
  });

  it('switches to minutes inside the last hour', () => {
    expect(resolveCountdownLabel(local(6, 12, 25), NOW)?.compact).toBe('还有 25 分钟');
    expect(resolveCountdownLabel(local(6, 15), NOW)?.compact).toBe('今天 15:00');
  });
});

describe('createCountdownIslandActivity', () => {
  it('builds the lowest-priority countdown activity', () => {
    const activity = createCountdownIslandActivity(
      { title: '月考', eventAt: local(9, 9), location: '教室', onPress: () => undefined },
      { compact: '还有 3 天', detail: '3 天后 · 12月9日 09:00' },
    );
    expect(activity.id).toBe('qz-event-countdown');
    expect(activity.priority).toBe(-5);
    expect(activity.label).toContain('月考');
  });
});
