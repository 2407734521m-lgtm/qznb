import type { ActivityOptions } from '../lib/island';
import './QianzhiIslandCountdownActivity.css';

export interface CountdownIslandActivityInput {
  title: string;
  /** ISO timestamp of the event start. */
  eventAt: string;
  location?: string | null;
  onPress: () => void;
}

/** The countdown only earns a pill when the event is close: inside a week. */
export const COUNTDOWN_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface CountdownLabel {
  /** Compact pill text, e.g. "距月考 3 天" or "今天 15:00". */
  compact: string;
  /** Expanded-card detail line. */
  detail: string;
}

/**
 * Pure countdown wording. Returns null when the event is past or beyond
 * the one-week window, so the island stays empty instead of counting
 * down to something far away.
 */
export function resolveCountdownLabel(eventAt: string, nowMs: number): CountdownLabel | null {
  const at = Date.parse(eventAt);
  if (!Number.isFinite(at)) return null;
  const diff = at - nowMs;
  if (diff <= 0 || diff > COUNTDOWN_WINDOW_MS) return null;

  const date = new Date(at);
  const time = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  const startOfDay = (value: number) => {
    const d = new Date(value);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const dayDiff = Math.round((startOfDay(at) - startOfDay(nowMs)) / 86_400_000);

  if (dayDiff <= 0) {
    const minutes = Math.max(1, Math.ceil(diff / 60_000));
    return {
      compact: minutes < 60 ? `还有 ${minutes} 分钟` : `今天 ${time}`,
      detail: `今天 ${time} 开始`,
    };
  }
  if (dayDiff === 1) {
    return { compact: `明天 ${time}`, detail: `明天 ${time} 开始` };
  }
  return { compact: `还有 ${dayDiff} 天`, detail: `${dayDiff} 天后 · ${date.getMonth() + 1}月${date.getDate()}日 ${time}` };
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="5.5" width="16" height="15" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </svg>
  );
}

/**
 * Lowest-priority island activity: it fills an otherwise empty pill with
 * the next class event's countdown and yields the moment anything live
 * (music, a call, an upload, an alert) wants the island.
 */
export function createCountdownIslandActivity(
  input: CountdownIslandActivityInput,
  label: CountdownLabel,
): ActivityOptions {
  const title = input.title.trim() || '班级活动';
  return {
    id: 'qz-event-countdown',
    label: `距${title}，${label.detail}`,
    priority: -5,
    onPress: input.onPress,
    compact: {
      leading: (
        <span className="qz-countdown-island-compact">
          <span className="qz-countdown-island-icon"><CalendarIcon /></span>
          <span>{label.compact}</span>
        </span>
      ),
      trailing: <span className="qz-countdown-island-title">{title.slice(0, 6)}</span>,
    },
    minimal: <span className="qz-countdown-island-minimal" aria-label={label.compact}><CalendarIcon /></span>,
    expanded: {
      leading: <span className="qz-countdown-island-label">班级事件</span>,
      center: (
        <span className="qz-countdown-island-copy">
          <strong>{title}</strong>
          <small>{label.detail}{input.location ? ' · ' + input.location : ''}</small>
        </span>
      ),
    },
  };
}
