import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IslandAlertInput } from './QianzhiIslandAlert';
import { createIslandAlertScheduler } from './islandAlertScheduler';

const alert = (id: string, priority: number): IslandAlertInput => ({
  id, kind: 'interaction', title: 'title-' + id, priority, alert: true,
});

function setup(canShow: () => boolean = () => true) {
  const shown: IslandAlertInput[] = [];
  const ended: string[] = [];
  const scheduler = createIslandAlertScheduler({
    show: input => {
      shown.push(input);
      let done = false;
      return { end: () => { if (done) return; done = true; ended.push(input.id); input.onEnd?.(); } };
    },
    canShow,
  });
  return { shown, ended, scheduler };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('createIslandAlertScheduler', () => {
  it('merges a burst into one alert', () => {
    const { shown, scheduler } = setup();
    scheduler.enqueue(alert('a', 28));
    scheduler.enqueue(alert('b', 28));
    vi.advanceTimersByTime(420);
    expect(shown).toHaveLength(1);
    expect(shown[0].title).toBe('收到 2 条新提醒');
  });

  it('keeps a lower-priority alert until the current one ends, then shows it', () => {
    const { shown, scheduler } = setup();
    scheduler.enqueue(alert('msg', 55));
    vi.advanceTimersByTime(420);
    scheduler.enqueue(alert('like', 28));
    vi.advanceTimersByTime(420);
    expect(shown.map(item => item.id)).toEqual(['msg']);
    shown[0].onEnd?.();
    vi.advanceTimersByTime(450);
    expect(shown.map(item => item.id)).toEqual(['msg', 'like']);
  });

  it('folds an equal or higher priority alert into the one on screen with a running count', () => {
    const { shown, ended, scheduler } = setup();
    scheduler.enqueue(alert('a', 28));
    vi.advanceTimersByTime(420);
    scheduler.enqueue(alert('b', 28));
    vi.advanceTimersByTime(420);
    scheduler.enqueue({ ...alert('c', 46), kind: 'friend' });
    vi.advanceTimersByTime(420);
    expect(ended).toHaveLength(2);
    expect(shown[2]).toMatchObject({ title: '收到 3 条新提醒', priority: 46, kind: 'friend' });
  });

  it('dismiss closes the alert and drops what was waiting', () => {
    const { shown, ended, scheduler } = setup();
    scheduler.enqueue(alert('msg', 55));
    vi.advanceTimersByTime(420);
    scheduler.enqueue(alert('like', 28));
    vi.advanceTimersByTime(420);
    scheduler.dismiss();
    vi.advanceTimersByTime(3000);
    expect(ended.length).toBe(1);
    expect(shown).toHaveLength(1);
  });

  it('shows nothing while quiet hours or a hidden page forbid it, and stops after dispose', () => {
    let allowed = false;
    const { shown, ended, scheduler } = setup(() => allowed);
    scheduler.enqueue(alert('a', 28));
    vi.advanceTimersByTime(1000);
    expect(shown).toHaveLength(0);
    allowed = true;
    scheduler.enqueue(alert('b', 28));
    vi.advanceTimersByTime(420);
    expect(shown).toHaveLength(1);
    scheduler.dispose();
    expect(ended).toEqual(['b']);
    scheduler.enqueue(alert('c', 28));
    vi.advanceTimersByTime(1000);
    expect(shown).toHaveLength(1);
  });

  it('merges mentions inside the 800ms window into one banner', () => {
    const { shown, scheduler } = setup();
    const mention = (id: string): IslandAlertInput => ({
      id, kind: 'message', title: '有人 @ 了你', priority: 58, alert: true, mention: true,
    });
    scheduler.enqueueMention(mention('m1'));
    vi.advanceTimersByTime(400);
    scheduler.enqueueMention(mention('m2'));
    vi.advanceTimersByTime(399);
    expect(shown).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ mention: true, title: '有人 @ 了你 ×2', count: 2, durationMs: 3000 });
  });

  it('lets a mention banner replace a lower heads-up and replays it after', () => {
    const { shown, scheduler } = setup();
    scheduler.enqueue(alert('like', 28));
    vi.advanceTimersByTime(420);
    expect(shown.map(item => item.id)).toEqual(['like']);
    scheduler.enqueueMention({ id: 'm1', kind: 'message', title: '有人 @ 了你', priority: 58, alert: true, mention: true });
    vi.advanceTimersByTime(800);
    expect(shown[1]).toMatchObject({ mention: true, title: '有人 @ 了你' });
    shown[1].onEnd?.();
    vi.advanceTimersByTime(450);
    expect(shown[2].id).toBe('like');
  });

  it('drops pending mentions on dismiss', () => {
    const { shown, scheduler } = setup();
    scheduler.enqueueMention({ id: 'm1', kind: 'message', title: '有人 @ 了你', priority: 58, alert: true, mention: true });
    scheduler.dismiss();
    vi.advanceTimersByTime(2000);
    expect(shown).toHaveLength(0);
  });
});
