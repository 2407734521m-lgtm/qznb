import { useState, type FormEvent, type ReactNode } from 'react';
import type { ActivityHandle, IslandApi } from '../lib/island';
import './QianzhiIslandAlert.css';

export type IslandAlertKind = 'message' | 'friend' | 'interaction' | 'system';

export interface IslandAlertInput {
  id: string;
  kind: IslandAlertKind;
  title: string;
  body?: string;
  priority: number;
  /** False keeps low-priority activity in compact mode instead of forcing an expansion. */
  alert?: boolean;
  onPress?: () => void;
  /** Optional private text reply for a verified in-site conversation. */
  onQuickReply?: (body: string) => Promise<void>;
  onQuickReplyEngage?: () => void;
  onQuickReplySent?: () => void;
  durationMs?: number;
  /** How many notifications this alert stands for; set when alerts are combined. */
  count?: number;
  /** True for an @我 heads-up: shorter hold, its own merge window, tap opens the conversation. */
  mention?: boolean;
  /** Categories a combined alert covers; set when alerts are combined. */
  kinds?: readonly IslandAlertKind[];
  /** Called once when the alert leaves the island, however it ends (timeout, tap or dismissal). */
  onEnd?: () => void;
}

const LABELS: Record<IslandAlertKind, string> = {
  message: '私信',
  friend: '好友',
  interaction: '互动',
  system: '通知',
};

/**
 * Collapse a burst of realtime notifications into one private, actionable heads-up.
 * Select the highest-priority destination, but never copy the original message/comment text
 * into the combined preview.
 */
export function combineIslandAlertBatch(items: readonly IslandAlertInput[]): IslandAlertInput | null {
  if (items.length === 0) return null;
  if (items.length === 1) return items[0];

  // Mentions merge among themselves: the banner keeps the @我 wording and
  // opens the most recent mentioning conversation, however many folded in.
  const mentions = items.filter(item => item.mention);
  if (mentions.length > 0) {
    const latest = mentions[mentions.length - 1];
    const mentionTotal = mentions.reduce((sum, item) => sum + (item.count ?? 1), 0);
    return {
      id: 'mention-' + mentions[0].id + '-' + latest.id + '-' + mentionTotal,
      kind: 'message',
      title: mentionTotal > 1 ? `有人 @ 了你 ×${mentionTotal}` : '有人 @ 了你',
      body: '点击打开会话查看',
      priority: Math.max(...mentions.map(item => item.priority)),
      alert: true,
      mention: true,
      onPress: latest.onPress,
      durationMs: 3000,
      count: mentionTotal,
    };
  }

  const selected = items.reduce((best, item) => item.priority >= best.priority ? item : best);
  const labels: Record<IslandAlertKind, string> = {
    message: '私信',
    friend: '好友申请',
    interaction: '互动',
    system: '系统通知',
  };
  const categories = [...new Set(items.flatMap(item => item.kinds ?? [item.kind]))];
  const body = '包含 ' + categories.map(kind => labels[kind]).join('、') + '，点击查看详情';
  // An item that is itself a combination counts for everything it stands for.
  const total = items.reduce((sum, item) => sum + (item.count ?? 1), 0);

  return {
    id: 'batch-' + items[0].id + '-' + items[items.length - 1].id + '-' + total,
    kind: selected.kind,
    title: '收到 ' + total + ' 条新提醒',
    body,
    priority: selected.priority,
    alert: selected.alert !== false,
    onPress: selected.onPress,
    durationMs: 7500,
    count: total,
    kinds: categories,
  };
}

const ICONS: Record<IslandAlertKind, ReactNode> = {
  message: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5h15v11h-9l-4.5 3v-14Z" /><path d="M8 10h8M8 13h5" /></svg>,
  friend: <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3" /><path d="M3.5 19c.4-3 2.2-4.7 5.5-4.7 1.3 0 2.4.3 3.2.8M17.5 9v7M14 12.5h7" /></svg>,
  interaction: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 20-7.2-7.1a4.2 4.2 0 0 1 5.9-6L12 8.2l1.3-1.3a4.2 4.2 0 0 1 5.9 6L12 20Z" /></svg>,
  system: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5 20 18H4L12 3.5Z" /><path d="M12 9v4M12 16h.01" /></svg>,
};

function CompactAlert({ kind, count, mention }: { kind: IslandAlertKind; count?: number; mention?: boolean }) {
  return (
    <span className={'qz-island-alert-compact' + (mention ? ' is-mention' : '')}>
      <span className="qz-island-alert-icon">{ICONS[kind]}</span>
      <span>{mention ? '@我' : LABELS[kind]}</span>
      {count !== undefined && count > 1 ? (
        <span className="qz-island-alert-count" aria-label={`${count} 条`}>×{count}</span>
      ) : null}
    </span>
  );
}

function QuickReplyForm({ onSend, onEngage, onSent }: { onSend: (body: string) => Promise<void>; onEngage: () => void; onSent: () => void }) {
  const [value, setValue] = useState('');
  const [status, setStatus] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const body = value.trim().slice(0, 2000);
    if (!body || sending || sent) return;
    setSending(true);
    setStatus('');
    try {
      await onSend(body);
      setValue('');
      setSent(true);
      setStatus('已发送');
      onSent();
    } catch {
      setStatus('发送失败，请打开私聊重试');
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      className="qz-island-quick-reply"
      onSubmit={submit}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      aria-label="快速回复私信"
    >
      <input
        value={value}
        maxLength={2000}
        onChange={event => setValue(event.target.value)}
        placeholder="快速回复…"
        aria-label="快速回复内容"
        disabled={sending || sent}
        onFocus={onEngage}
      />
      <button type="submit" disabled={!value.trim() || sending || sent}>
        {sending ? '发送中' : sent ? '已发送' : '发送'}
      </button>
      {status && <small role="status">{status}</small>}
    </form>
  );
}

function ExpandedAlert({ kind, title, body, mention }: Pick<IslandAlertInput, 'kind' | 'title' | 'body' | 'mention'>) {
  return (
    <span className={'qz-island-alert-expanded' + (mention ? ' is-mention' : '')}>
      <span className="qz-island-alert-expanded-icon">{ICONS[kind]}</span>
      <span className="qz-island-alert-copy">
        <strong>{title}</strong>
        {body ? <small>{body}</small> : null}
      </span>
    </span>
  );
}

/**
 * Builds the activity options for one alert. `end` runs when the alert leaves however it ends;
 * `scheduleEnd` restarts its auto-dismiss countdown (typing a quick reply holds it open).
 */
export function createIslandAlertActivity(
  input: IslandAlertInput,
  hooks: { end: () => void; scheduleEnd: (delayMs: number) => void },
) {
  return {
    id: 'qz-alert-' + input.kind + '-' + input.id,
    label: input.title,
    priority: input.priority,
    alert: input.alert !== false,
    compact: {
      leading: <CompactAlert kind={input.kind} count={input.count} mention={input.mention} />,
    },
    minimal: <CompactAlert kind={input.kind} count={input.count} mention={input.mention} />,
    expanded: {
      leading: <span className="qz-island-alert-expanded-label">{input.mention ? '@我' : LABELS[input.kind]}</span>,
      center: <ExpandedAlert kind={input.kind} title={input.title} body={input.body} mention={input.mention} />,
      ...(input.kind === 'message' && input.onQuickReply
        ? { bottom: <QuickReplyForm onSend={input.onQuickReply} onEngage={() => { input.onQuickReplyEngage?.(); hooks.scheduleEnd(45_000); }} onSent={() => { input.onQuickReplySent?.(); hooks.scheduleEnd(2_200); }} /> }
        : {}),
    },
    onPress: () => {
      hooks.end();
      input.onPress?.();
    },
  };
}

/** Adds a short-lived, tappable activity without replacing music or other ongoing activities. */
export function showIslandAlert(api: IslandApi, input: IslandAlertInput): { id: string; update: ActivityHandle['update']; end: () => void } {
  let handle: ActivityHandle | null = null;
  let timer: number | null = null;
  let ended = false;
  // Mentions hold for exactly the C-mix 3000ms; other alerts keep the
  // longer floor so a quick reply stays reachable.
  const duration = input.mention
    ? 3000
    : Math.max(3500, Math.min(12000, input.durationMs ?? 6500));
  const end = () => {
    if (ended) return;
    ended = true;
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    handle?.end();
    input.onEnd?.();
  };
  const scheduleEnd = (delayMs: number) => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(end, delayMs);
  };

  handle = api.start(createIslandAlertActivity(input, { end, scheduleEnd }));

  scheduleEnd(duration);
  // Ending through this handle also clears the timer and reports the end.
  const started = handle;
  return { id: started.id, update: update => started.update(update), end };
}
