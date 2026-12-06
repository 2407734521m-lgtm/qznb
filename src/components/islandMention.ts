/**
 * @我 detection and banner timing (batch 4).
 *
 * Group-chat mentions are stored inline in the message body as
 * `@[label](memberId)` (see the composer in Chat.tsx). The island never
 * renders message bodies, but it may check whether an incoming body
 * mentions the signed-in user so the heads-up can say so.
 */

/** C-mix banner timings: in 260ms, hold 3000ms, out 200ms, merge window 800ms. */
export const MENTION_BANNER_TIMING = {
  enterMs: 260,
  holdMs: 3000,
  exitMs: 200,
  mergeWindowMs: 800,
} as const;

/** Mentions outrank an ordinary new-message heads-up (55) but stay below calls. */
export const MENTION_ALERT_PRIORITY = 58;

const MENTION_PATTERN = /@\[[^\]]*\]\(([0-9a-fA-F-]{36})\)/g;

/** True when the body @-mentions `userId`. Malformed or missing bodies never match. */
export function messageMentionsUser(body: unknown, userId: string): boolean {
  if (typeof body !== 'string' || !userId) return false;
  for (const match of body.matchAll(MENTION_PATTERN)) {
    if (match[1] === userId) return true;
  }
  return false;
}

/** Formats the island unread badge: hidden at zero, capped at 99+. */
export function formatIslandUnreadBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  return count > 99 ? '99+' : String(Math.floor(count));
}

/**
 * Whether the pill badge shows: only over the compact/minimal pill, never
 * over the expanded card (the card itself is the surface then), never while
 * an alert owns the island (the alert is the signal), and never while the
 * island is docked away or suppressed by fullscreen.
 */
export function shouldShowIslandUnreadBadge(input: {
  count: number;
  presentation: string;
  alertActive: boolean;
  docked: boolean;
  fullscreenSuppressed: boolean;
}): boolean {
  if (formatIslandUnreadBadge(input.count) === null) return false;
  if (input.presentation === 'expanded' || input.presentation === 'idle') return false;
  if (input.alertActive || input.docked || input.fullscreenSuppressed) return false;
  return true;
}
