import type { IslandClock } from "./clock";
import type { IslandMotion } from "./motion";
import type {
  Activity,
  ActivityContent,
  ActivityHandle,
  ActivityOptions,
  ActivityUpdate,
  ExpandReason,
  IslandApi,
  IslandPresentation,
  PresentationKind,
} from "./types";

export interface IslandSnapshot {
  /** Running activities, primary first. */
  activities: readonly Activity[];
  expanded: { id: string; reason: ExpandReason } | null;
  /** Counts changes to what the island shows, so two changes at the same clock time stay distinct. */
  changeId: number;
  /** Clock time (ms) of the last change to what the island shows. Springs start from here. */
  changedAt: number;
  /** The last change snaps into place instead of animating (devtools resets use this). */
  instant: boolean;
  /** Which part is swelling under a press (from touch-down until it expands or springs back). */
  pressed: PressTarget | null;
  /**
   * Clock time (ms) a long-pressed bubble will join the pill (its expansion), known from the moment
   * the press is decided; null otherwise. The renderer cuts the bubble's content a little before.
   */
  joining: number | null;
  /** Per group, the activity brought forward by an alert or `expand()`; else the first started shows. */
  front: Readonly<Record<string, string>>;
  /**
   * Activity a horizontal swipe last brought to the front (`cycle()`), or null when priority
   * order decides. It only reorders what shows; priorities and start order are untouched.
   */
  manualPrimary: string | null;
  /** A group handing over to a hidden activity: none of its activities shows until the expansion. */
  handoff: string | null;
  /**
   * A reminder that came due during a call: instead of expanding over the call, it rides as a
   * thin banner over the island for a few seconds. Tapping it opens the activity.
   */
  callBanner?: { activityId: string; label: string; shownAt: number } | null;
  /**
   * Anti-flicker hold: while set, this activity keeps the primary slot even though priority
   * order would hand it to a newcomer. Cleared by its timer, a swipe, an expansion or a call.
   */
  primaryGuard?: { id: string; until: number } | null;
}

/** The pill (primary activity) or the detached bubble (second activity). */
export type PressTarget = "pill" | "bubble";

/** What the island draws for a snapshot, plus the identity that decides when content crossfades. */
export interface IslandScene {
  presentation: IslandPresentation;
  /** Same key means the content updates in place; a new key crossfades. */
  contentKey: string;
  /** Spoken summary of what is showing. */
  label: string;
  /** Activity under the pill (the attached one when split). */
  primary: Activity | null;
  /** Activity in the detached bubble. */
  detached: Activity | null;
}

const byPriority = (a: Activity, b: Activity) => b.priority - a.priority || a.order - b.order;

/** Content identity of an activity: a crossfade update bumps its revision, so its layer is replaced. */
const keyOf = (activity: Activity) => (activity.revision > 0 ? `${activity.id}#${activity.revision}` : activity.id);

/** The activity of `group` on show: the one brought forward, else the first started. */
const shownOf = (snapshot: Pick<IslandSnapshot, "activities" | "front">, group: string) => {
  const members = snapshot.activities.filter((a) => a.group === group);
  const forward = snapshot.front[group];
  if (forward !== undefined && members.some((a) => a.id === forward)) return forward;
  return members.reduce<Activity | null>((first, a) => (first === null || a.order < first.order ? a : first), null)?.id ?? null;
};

/** Whether an activity shows: ungrouped ones always, grouped ones in turn and never mid-handoff. */
export const isShown = (snapshot: Pick<IslandSnapshot, "activities" | "front" | "handoff">, activity: Activity) =>
  activity.group === null || (snapshot.handoff !== activity.group && shownOf(snapshot, activity.group) === activity.id);

/** Activities that hold the whole capsule on their own: a swipe never demotes them. */
const CALL_PRIMARY_IDS: ReadonlySet<string> = new Set(["qz-call-session", "qz-group-call-session"]);
const LOCKED_PRIMARY_IDS: ReadonlySet<string> = new Set(["qz-route-navigation", ...CALL_PRIMARY_IDS]);

/** How often the heartbeat sweep looks for activities that stopped reporting. */
export const ISLAND_HEARTBEAT_SWEEP_MS = 5000;
/** Silence after which a reporting activity is treated as a ghost and cleaned up. */
export const ISLAND_HEARTBEAT_TIMEOUT_MS = 30_000;
/** How long a timed-out activity shows its failed state before it leaves. */
export const ISLAND_HEARTBEAT_FAIL_HOLD_MS = 4000;
/** A primary that just took the slot keeps it this long against same-batch newcomers. */
export const ISLAND_PRIMARY_GUARD_MS = 3000;
/** How long a reminder banner rides over a call before it settles back. */
export const ISLAND_CALL_BANNER_MS = 4000;

/**
 * Activities the heartbeat sweep never touches: calls run on their own signalling, music has
 * its grace window, voice recording ticks locally without store updates, route navigation is
 * ended by its scheduler, the event countdown re-renders on its own minute tick and ends
 * itself when the event passes, alerts own a guaranteed dismiss timer (sweeping one
 * would kill a quick reply being typed), and the battery island ends itself on its own
 * visit timer or stays as a low-battery reminder — sweeping it after 30 quiet seconds
 * only made the next battery event rebuild it and replay the shape animation.
 */
const HEARTBEAT_EXEMPT_IDS: ReadonlySet<string> = new Set([
  ...CALL_PRIMARY_IDS,
  "music-playback",
  "qz-voice-recording",
  "qz-route-navigation",
  "qz-event-countdown",
  "qz-battery",
]);
const heartbeatExempt = (activity: Activity) =>
  HEARTBEAT_EXEMPT_IDS.has(activity.id) || activity.id.startsWith("qz-alert-");

/**
 * Shown activities in display order: the swipe-chosen one first when it still shows, the rest in
 * priority order. With no swipe choice this is exactly the priority order the island always used.
 */
const orderedVisible = (snapshot: IslandSnapshot): readonly Activity[] => {
  const visible = snapshot.activities.filter((a) => isShown(snapshot, a));
  const manual = snapshot.manualPrimary;
  if (manual !== null) {
    const index = visible.findIndex((a) => a.id === manual);
    if (index > 0) return [visible[index], ...visible.slice(0, index), ...visible.slice(index + 1)];
    return visible;
  }
  // The anti-flicker hold: a primary that only just took the slot keeps it until the hold
  // expires, so a batch of arrivals settles into one switch instead of flashing through each.
  const guard = snapshot.primaryGuard;
  if (guard) {
    const index = visible.findIndex((a) => a.id === guard.id);
    if (index > 0) return [visible[index], ...visible.slice(0, index), ...visible.slice(index + 1)];
  }
  return visible;
};

/** The swipe rotation the indicator dots draw: shown activities in display order. */
export interface IslandCycleState {
  ids: readonly string[];
  currentId: string;
}

/**
 * Rotation state for the indicator dots, or null when a swipe would do
 * nothing (fewer than two shown activities, or a locked primary owns the
 * capsule). Order matches `cycle()`'s walk: priority order, current first.
 */
export const deriveCycleState = (snapshot: IslandSnapshot): IslandCycleState | null => {
  const pool = snapshot.activities.filter((a) => isShown(snapshot, a));
  if (pool.length < 2 || pool.some((a) => LOCKED_PRIMARY_IDS.has(a.id))) return null;
  const current = orderedVisible(snapshot)[0];
  if (!current) return null;
  return { ids: pool.map((a) => a.id), currentId: current.id };
};

export const deriveScene = (snapshot: IslandSnapshot): IslandScene => {
  const [first, visibleSecond] = orderedVisible(snapshot);
  // Route loading and minimized calls need the full capsule. A concurrent music/task activity
  // must not force a call into its icon-only minimal state; it stays available in the task drawer.
  const second = first && LOCKED_PRIMARY_IDS.has(first.id) ? undefined : visibleSecond;
  const expanded = snapshot.expanded ? snapshot.activities.find((a) => a.id === snapshot.expanded?.id) : undefined;
  if (expanded) {
    return {
      presentation: { kind: "expanded", ...expanded.content.expanded },
      contentKey: `expanded:${keyOf(expanded)}`,
      label: expanded.label,
      primary: expanded,
      detached: null,
    };
  }
  if (!first) {
    return { presentation: { kind: "idle" }, contentKey: "idle", label: "", primary: null, detached: null };
  }
  if (!second) {
    return {
      presentation: { kind: "compact", ...first.content.compact },
      contentKey: `compact:${keyOf(first)}`,
      label: first.label,
      primary: first,
      detached: null,
    };
  }
  // iOS 27 shows both activities' compact content in the split; `minimal` is the fallback the
  // renderer switches to when that doesn't fit.
  return {
    presentation: {
      kind: "minimal",
      attached: minimalOf(first.content),
      detached: minimalOf(second.content),
      split: { attached: first.content.compact ?? {}, detached: second.content.compact ?? {} },
    },
    contentKey: `minimal:${keyOf(first)}:${keyOf(second)}`,
    label: `${first.label}, ${second.label}`,
    primary: first,
    detached: second,
  };
};

const minimalOf = (content: ActivityContent) => content.minimal ?? content.compact?.leading ?? null;

const mergeContent = (content: ActivityContent, update: ActivityUpdate): ActivityContent => ({
  compact: update.compact ? { ...content.compact, ...update.compact } : content.compact,
  minimal: "minimal" in update ? update.minimal : content.minimal,
  expanded: update.expanded ? { ...content.expanded, ...update.expanded } : content.expanded,
});

export interface IslandStore {
  getSnapshot(): IslandSnapshot;
  subscribe(listener: () => void): () => void;
  api: IslandApi;
  /** Runs `change` so the resulting state snaps into place with no animation. */
  instantly(change: () => void): void;
  /** Ends every activity and clears pending timers, without animation. */
  reset(): void;
  /**
   * Starts a press: the pill swells from touch-down. Still held at `press.decide`, it expands that
   * activity at `longPress`; an island with nothing to expand swells and springs back.
   */
  press(target: PressTarget): void;
  /** Ends a press. A release before `press.decide` is a tap: it calls `onPress` and the swell springs back. */
  release(options?: { cancel?: boolean }): void;
}

export const createIslandStore = (options: { clock: IslandClock; motion: () => IslandMotion }): IslandStore => {
  const { clock } = options;
  let snapshot: IslandSnapshot = {
    activities: [],
    expanded: null,
    changeId: 0,
    changedAt: clock.now(),
    instant: false,
    pressed: null,
    joining: null,
    front: {},
    manualPrimary: null,
    handoff: null,
    callBanner: null,
    primaryGuard: null,
  };
  /** Timers of the press in progress (decide, expand, spring back). */
  let pressTimers: (() => void)[] = [];
  /** The press in progress: what is held, when it went down, and whether it became a long-press. */
  let holding: { target: PressTarget; at: number; long: boolean; activityId: string | null } | null = null;
  const cancelHold = () => {
    for (const cancel of pressTimers) cancel();
    pressTimers = [];
  };
  /** Content an alerting update applies once the island has expanded with the old content. */
  const pendingContent = new Map<string, () => void>();
  const flushPending = (id: string) => {
    const apply = pendingContent.get(id);
    if (apply) apply();
  };
  let nextOrder = 0;
  /** Preserve a user-selected activity across a call preemption, if it is still running. */
  let primaryBeforeCall: { id: string | null; orderFloor: number } | null = null;
  let instant = false;
  /** Timers of the alert under way: its return, and a group's handoff before it expands. */
  let alertTimers: (() => void)[] = [];
  const listeners = new Set<() => void>();
  /** The activity holding the primary slot (guard included) and when it took it. */
  let primaryId: string | null = null;
  let primarySince = 0;
  /** Cancels the pending guard-expiry commit, when a hold is active. */
  let guardTimer: (() => void) | null = null;
  /** Cancels the pending call-banner expiry, when a banner is up. */
  let bannerTimer: (() => void) | null = null;
  /** Activities the sweep has marked timed-out, and when: they leave after the fail hold. */
  const heartbeatFailedAt = new Map<string, number>();

  const clearGuardTimer = () => {
    guardTimer?.();
    guardTimer = null;
  };

  const clearBannerTimer = () => {
    bannerTimer?.();
    bannerTimer = null;
  };

  /**
   * Anti-flicker hold bookkeeping, run on every commit. When a start/update would hand the
   * primary slot to a newcomer moments after the current primary took it, the current primary
   * keeps the slot until the hold expires; arrivals in the same batch then settle into a single
   * switch. Ends, swipes, expansions and calls are never held back (`guardable` false), and a
   * call taking the slot is always immediate.
   */
  const applyPrimaryGuard = (draft: IslandSnapshot, at: number, guardable: boolean): IslandSnapshot => {
    const rawPrimary = draft.activities.filter((a) => isShown(draft, a))[0] ?? null;
    const rawId = rawPrimary?.id ?? null;
    // Commits that touch neither the stack, the expansion nor the swipe choice (a press
    // swelling, a bubble joining) leave the hold exactly as it was.
    if (
      draft.activities === snapshot.activities
      && draft.expanded === snapshot.expanded
      && draft.manualPrimary === snapshot.manualPrimary
    ) return draft;
    if (!guardable || draft.manualPrimary !== null || draft.expanded !== null) {
      clearGuardTimer();
      primaryId = rawId;
      primarySince = at;
      return draft.primaryGuard ? { ...draft, primaryGuard: null } : draft;
    }
    if (rawId === primaryId) return draft;
    const held = primaryId !== null
      ? draft.activities.find((a) => a.id === primaryId && isShown(draft, a))
      : undefined;
    const newcomerIsCall = rawPrimary !== null && CALL_PRIMARY_IDS.has(rawPrimary.id);
    // Arrivals at the very instant the primary took the slot are the same batch settling,
    // not a flicker: they land in final priority order at once.
    if (held && !newcomerIsCall && at - primarySince > 0 && at - primarySince < ISLAND_PRIMARY_GUARD_MS) {
      const until = primarySince + ISLAND_PRIMARY_GUARD_MS;
      if (!draft.primaryGuard || draft.primaryGuard.id !== held.id || draft.primaryGuard.until !== until) {
        clearGuardTimer();
        guardTimer = clock.at(until, (due) => {
          guardTimer = null;
          if (snapshot.primaryGuard?.id !== held.id) return;
          primaryId = null;
          commit({ ...snapshot, primaryGuard: null }, due, false);
        });
      }
      return { ...draft, primaryGuard: { id: held.id, until } };
    }
    clearGuardTimer();
    primaryId = rawId;
    primarySince = at;
    return draft.primaryGuard ? { ...draft, primaryGuard: null } : draft;
  };

  // `at` lets timers stamp the exact time they were due, so stepped captures stay exact.
  // `guardable` marks commits from start/update: only those can be held by the anti-flicker guard.
  const commit = (next: Omit<IslandSnapshot, "changeId" | "changedAt" | "instant">, at = clock.now(), guardable = false) => {
    const before = deriveScene(snapshot);
    const base: IslandSnapshot = { ...next, changeId: snapshot.changeId, changedAt: snapshot.changedAt, instant: snapshot.instant };
    const draft = applyPrimaryGuard(base, at, guardable);
    const after = deriveScene(draft);
    const shown = before.contentKey !== after.contentKey;
    snapshot = shown || instant ? { ...draft, changeId: snapshot.changeId + 1, changedAt: at, instant } : draft;
    for (const listener of [...listeners]) listener();
  };

  /** Cancels the alert's timers. Callers that commit next end any handoff with `handoff: null`. */
  const clearAlert = () => {
    for (const cancel of alertTimers) cancel();
    alertTimers = [];
  };

  /** Collapses the alert on `id` at `at`, unless something else took over first. */
  const returnAt = (id: string, at: number) => {
    alertTimers.push(
      clock.at(at, (due) => {
        if (snapshot.expanded?.id === id && snapshot.expanded.reason === "alert") {
          commit({ ...snapshot, expanded: null }, due);
        }
      }),
    );
  };

  /**
   * Rides a reminder over an active call as a thin banner instead of expanding: the call keeps
   * the island, the reminder stays visible for a few seconds, and a tap opens it. A newer
   * reminder replaces the banner and restarts its window.
   */
  const showCallBanner = (activity: Activity) => {
    const now = clock.now();
    clearBannerTimer();
    commit({ ...snapshot, callBanner: { activityId: activity.id, label: activity.label, shownAt: now } });
    bannerTimer = clock.at(now + ISLAND_CALL_BANNER_MS, (due) => {
      bannerTimer = null;
      if (snapshot.callBanner?.activityId !== activity.id) return;
      commit({ ...snapshot, callBanner: null }, due);
    });
  };

  /**
   * Expands `id` as an alert and schedules its return. Returns the clock time (ms) the expansion
   * starts: now, or after the handoff when `id` waits hidden behind another activity of its group.
   */
  const alert = (id: string, fromIdle = false): number => {
    const now = clock.now();
    const activity = snapshot.activities.find((a) => a.id === id);
    if (!activity) return now;
    // A call owns the island while it is active. Lower-priority notifications and tasks may
    // remain in the activity stack, but they cannot expand over either one-to-one or group calls.
    // A reminder that comes due mid-call still gets seen: it rides over the call as a banner.
    const activeCall = snapshot.activities.filter((a) => CALL_PRIMARY_IDS.has(a.id)).sort(byPriority)[0];
    if (
      activeCall
      && activeCall.id !== id
      && (!CALL_PRIMARY_IDS.has(activity.id) || activity.priority < activeCall.priority)
    ) {
      if (!CALL_PRIMARY_IDS.has(activity.id)) showCallBanner(activity);
      return now;
    }
    clearAlert();
    const m = options.motion();
    const group = activity.group;
    if (!activity || group === null || isShown(snapshot, activity)) {
      commit({ ...snapshot, expanded: { id, reason: "alert" }, handoff: null });
      // An alert that appears on an idle island returns a little sooner (`alertHoldIdle`).
      const hold = fromIdle ? (m.alertHoldIdle ?? m.alertHold) : m.alertHold;
      returnAt(id, now + hold * 1000);
      return now;
    }
    // Held-out swap-t2: the shown activity leaves to idle (the dismiss motion), the island stays
    // empty, then the alerting one expands from idle; the alert window counts from the departure,
    // and the one that left does not come back.
    commit({ ...snapshot, expanded: null, handoff: group, front: { ...snapshot.front, [group]: id } });
    const expandAt = now + m.group.handoff * 1000;
    alertTimers.push(
      clock.at(expandAt, (due) => {
        if (snapshot.handoff !== group || !snapshot.activities.some((a) => a.id === id)) return;
        commit({ ...snapshot, handoff: null, expanded: { id, reason: "alert" } }, due);
      }),
    );
    returnAt(id, now + m.group.window * 1000);
    return expandAt;
  };

  const handle = (id: string): ActivityHandle => ({
    id,
    update: (update) => api.update(id, update),
    end: () => api.end(id),
  });

  const api: IslandApi = {
    start(start) {
      const existing = snapshot.activities.find((a) => a.id === start.id);
      if (existing) {
        api.update(start.id, start);
        return handle(start.id);
      }
      const activity: Activity = {
        id: start.id,
        label: start.label ?? start.id,
        priority: start.priority ?? 0,
        order: nextOrder++,
        content: { compact: start.compact, minimal: start.minimal, expanded: start.expanded },
        onPress: start.onPress ?? null,
        revision: 0,
        group: start.group ?? null,
        task: start.task,
        startedAt: clock.now(),
        lastUpdatedAt: clock.now(),
      };
      const idle = snapshot.activities.length === 0;
      const activeCalls = snapshot.activities.filter((a) => CALL_PRIMARY_IDS.has(a.id));
      if (CALL_PRIMARY_IDS.has(activity.id) && activeCalls.length === 0) {
        primaryBeforeCall = { id: snapshot.manualPrimary, orderFloor: activity.order };
      }
      const currentTopCall = activeCalls.sort(byPriority)[0];
      const becomesTopCall = CALL_PRIMARY_IDS.has(activity.id)
        && (!currentTopCall || activity.priority > currentTopCall.priority);

      // Calls always reclaim the front, but remember the user's swipe choice so it can return
      // after the last call ends. Other higher-priority arrivals only clear a stale manual choice.
      const manual = snapshot.manualPrimary === null ? undefined : snapshot.activities.find((a) => a.id === snapshot.manualPrimary);
      const manualPrimary = CALL_PRIMARY_IDS.has(activity.id)
        ? null
        : manual !== undefined && activity.priority > manual.priority ? null : snapshot.manualPrimary;
      if (becomesTopCall) clearAlert();
      const expanded = becomesTopCall && snapshot.expanded?.id !== activity.id ? null : snapshot.expanded;
      commit({
        ...snapshot,
        activities: [...snapshot.activities, activity].sort(byPriority),
        manualPrimary,
        expanded,
        handoff: becomesTopCall ? null : snapshot.handoff,
      }, clock.now(), true);
      if (start.alert) alert(start.id, idle);
      return handle(start.id);
    },
    update(id, update) {
      flushPending(id);
      const found = snapshot.activities.find((a) => a.id === id);
      if (!found) return;
      const next: Activity = {
        ...found,
        label: update.label ?? found.label,
        priority: update.priority ?? found.priority,
        task: update.task ? { ...found.task, ...update.task } : found.task,
        onPress: "onPress" in update ? (update.onPress ?? null) : found.onPress,
        content: mergeContent(found.content, update),
        revision: update.transition === "crossfade" ? found.revision + 1 : found.revision,
        lastUpdatedAt: clock.now(),
      };
      // A live update revives an activity the sweep had marked timed-out.
      heartbeatFailedAt.delete(id);
      const replace = (activity: Activity) =>
        commit({ ...snapshot, activities: snapshot.activities.map((a) => (a.id === id ? activity : a)).sort(byPriority) }, clock.now(), true);
      const changesContent = update.compact !== undefined || update.expanded !== undefined || "minimal" in update;
      const delay = options.motion().alertContentDelay;
      // Only an activity on show has content to keep: one waiting hidden in its group expands with
      // the update already applied (held-out swap-t2: B comes in showing "8" and its bar at 0.8).
      if (update.alert && changesContent && delay > 0 && snapshot.expanded?.id !== id && isShown(snapshot, found)) {
        // iOS expands with the content it had, then changes it in place (alert-t1: "42" turns into
        // "43" and the bar moves once the expanded view is in).
        replace({ ...next, content: found.content, revision: found.revision });
        const expandAt = alert(id);
        const cancel = clock.at(expandAt + delay * 1000, (due) => {
          pendingContent.delete(id);
          const current = snapshot.activities.find((a) => a.id === id);
          if (!current) return;
          const content = mergeContent(current.content, update);
          commit({ ...snapshot, activities: snapshot.activities.map((a) => (a.id === id ? { ...current, content, revision: next.revision, lastUpdatedAt: clock.now() } : a)) }, due);
        });
        pendingContent.set(id, () => {
          cancel();
          pendingContent.delete(id);
          const current = snapshot.activities.find((a) => a.id === id);
          if (current) commit({ ...snapshot, activities: snapshot.activities.map((a) => (a.id === id ? { ...current, content: mergeContent(current.content, update), revision: next.revision, lastUpdatedAt: clock.now() } : a)) });
        });
        return;
      }
      replace(next);
      if (update.alert) alert(id);
    },
    end(id) {
      pendingContent.get(id)?.();
      const ending = snapshot.activities.find((a) => a.id === id);
      if (!ending) return;
      // Ending an activity also cancels a long-press that started on its pill or bubble.
      // Otherwise its delayed callback could expand an activity that no longer exists.
      if (holding?.activityId === id) {
        cancelHold();
        holding = null;
        if (snapshot.pressed !== null || snapshot.joining !== null) {
          commit({ ...snapshot, pressed: null, joining: null });
        }
      }
      const remainingActivities = snapshot.activities.filter((a) => a.id !== id);
      const expanded = snapshot.expanded?.id === id ? null : snapshot.expanded;
      // An activity handed to mid-handoff that ends calls the handoff off.
      const handingTo = ending !== undefined && ending.group !== null && snapshot.handoff === ending.group && snapshot.front[ending.group] === id;
      if (!expanded || handingTo) clearAlert();
      const front = Object.fromEntries(Object.entries(snapshot.front).filter(([, forward]) => forward !== id));
      let manualPrimary = snapshot.manualPrimary === id ? null : snapshot.manualPrimary;

      if (CALL_PRIMARY_IDS.has(id) && !remainingActivities.some((a) => CALL_PRIMARY_IDS.has(a.id))) {
        const previous = primaryBeforeCall;
        primaryBeforeCall = null;
        const candidate = previous?.id
          ? remainingActivities.find((a) => a.id === previous.id)
          : undefined;
        // Do not restore over a higher-priority activity that arrived during the call.
        const newerHigherPriority = candidate && previous
          ? remainingActivities.some((a) => a.id !== candidate.id && a.order >= previous.orderFloor && a.priority > candidate.priority)
          : false;
        if (candidate && !newerHigherPriority) manualPrimary = candidate.id;
      }

      heartbeatFailedAt.delete(id);
      // The banner leaves with its activity, and with the last call it was riding over.
      const bannerGone = snapshot.callBanner?.activityId === id
        || (CALL_PRIMARY_IDS.has(id) && !remainingActivities.some((a) => CALL_PRIMARY_IDS.has(a.id)));
      if (bannerGone) clearBannerTimer();
      commit({
        ...snapshot,
        activities: remainingActivities,
        expanded,
        front,
        manualPrimary,
        handoff: handingTo ? null : snapshot.handoff,
        callBanner: bannerGone ? null : snapshot.callBanner,
      });
    },
    expand(id) {
      // Default: the primary activity among those on show.
      const target = id ?? snapshot.activities.find((a) => isShown(snapshot, a))?.id;
      const activity = snapshot.activities.find((a) => a.id === target);
      if (!target || !activity) return;
      const activeCall = snapshot.activities.filter((a) => CALL_PRIMARY_IDS.has(a.id)).sort(byPriority)[0];
      if (activeCall && (!CALL_PRIMARY_IDS.has(activity.id) || activity.priority < activeCall.priority)) return;
      clearAlert();
      // Expanding a hidden activity of a group brings it forward.
      const front = activity.group === null ? snapshot.front : { ...snapshot.front, [activity.group]: activity.id };
      commit({ ...snapshot, expanded: { id: target, reason: "user" }, front, handoff: null });
    },
    collapse() {
      if (!snapshot.expanded) return;
      clearAlert();
      commit({ ...snapshot, expanded: null });
    },
    cycle(direction) {
      // An alert-expanded card and a locked primary (call, route loading) own the whole
      // capsule, so a swipe leaves both alone. A user-expanded card cycles too: the card
      // collapses and the swipe's target takes the pill (the host keeps the card's own
      // sliders out of the gesture, so a progress drag never reaches here).
      if (snapshot.expanded?.reason === "alert") return;
      const pool = snapshot.activities.filter((a) => isShown(snapshot, a));
      if (pool.length < 2 || pool.some((a) => LOCKED_PRIMARY_IDS.has(a.id))) return;
      // Rotation order is the priority order the activities already run in, so repeated swipes
      // walk through every shown activity and wrap around instead of just toggling two.
      // Consecutive swipes retarget immediately (no queue), so a fast A→B→C run lands on C:
      // the engine re-aims its springs mid-flight instead of playing each hop out.
      const current = orderedVisible(snapshot)[0];
      const at = pool.findIndex((a) => a.id === current?.id);
      const next = direction === "next" ? (at + 1) % pool.length : (at - 1 + pool.length) % pool.length;
      const target = pool[next];
      if (!target || target.id === current?.id) return;
      if (snapshot.expanded) clearAlert();
      commit({ ...snapshot, manualPrimary: target.id, expanded: null });
    },
    pressCallBanner() {
      const banner = snapshot.callBanner;
      if (!banner) return;
      clearBannerTimer();
      const activity = snapshot.activities.find((a) => a.id === banner.activityId);
      commit({ ...snapshot, callBanner: null });
      activity?.onPress?.();
    },
    dismissCallBanner() {
      if (!snapshot.callBanner) return;
      clearBannerTimer();
      commit({ ...snapshot, callBanner: null });
    },
    get activities() {
      return snapshot.activities;
    },
    get presentation(): PresentationKind {
      return deriveScene(snapshot).presentation.kind;
    },
  };

  /**
   * Heartbeat sweep: an activity that stops reporting (its owner died mid-upload, the network
   * dropped) would otherwise hold its pill forever. A stale running task first shows a failed
   * state for a few seconds — so the user sees what happened — then leaves; anything else stale
   * simply leaves. The sweep pauses while the page is hidden, and a long gap between sweeps
   * (sleep, a hidden tab) counts as a fresh start rather than mass-staleness.
   */
  let lastSweepAt = clock.now();
  const sweepHeartbeat = (due: number) => {
    clock.at(due + ISLAND_HEARTBEAT_SWEEP_MS, sweepHeartbeat);
    const now = due;
    const gap = now - lastSweepAt;
    lastSweepAt = now;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (gap > ISLAND_HEARTBEAT_SWEEP_MS * 3) return;
    for (const activity of [...snapshot.activities]) {
      if (heartbeatExempt(activity)) continue;
      const failedAt = heartbeatFailedAt.get(activity.id);
      if (failedAt !== undefined) {
        if (now - failedAt >= ISLAND_HEARTBEAT_FAIL_HOLD_MS) api.end(activity.id);
        continue;
      }
      if (now - activity.lastUpdatedAt < ISLAND_HEARTBEAT_TIMEOUT_MS) continue;
      if (activity.task?.status === "running") {
        heartbeatFailedAt.set(activity.id, now);
        // Mark in place without touching lastUpdatedAt: the fail hold, not fresh silence,
        // decides when it leaves. A live update before then revives it (see `update`).
        commit({
          ...snapshot,
          activities: snapshot.activities.map((a) => (a.id === activity.id
            ? { ...a, task: { status: "error" as const, detail: "已超时，请重试", progress: a.task?.progress ?? null } }
            : a)),
        }, now);
      } else {
        api.end(activity.id);
      }
    }
  };
  clock.at(clock.now() + ISLAND_HEARTBEAT_SWEEP_MS, sweepHeartbeat);

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    api,
    instantly(change) {
      instant = true;
      try {
        change();
      } finally {
        instant = false;
      }
    },
    press(target) {
      const scene = deriveScene(snapshot);
      const activity = target === "bubble" ? scene.detached : scene.primary;
      if (target === "bubble" && !activity) return;
      cancelHold();
      const m = options.motion();
      const at = clock.now();
      const expanded = scene.presentation.kind === "expanded";
      holding = { target, at, long: false, activityId: activity?.id ?? null };
      // An expanded island doesn't swell; a press on it is a tap.
      if (expanded) return;
      // Every press swells from touch-down, however short (reference round 2, 30 takes).
      commit({ ...snapshot, pressed: target, joining: null });
      const springBack = (due: number) => {
        if (snapshot.pressed) commit({ ...snapshot, pressed: null }, due);
      };
      if (!activity) {
        // Nothing to expand: a fixed bump that springs back even with the finger down (idlehold-t1).
        pressTimers.push(clock.at(at + m.press.holdReturn * 1000, springBack));
        return;
      }
      // The bubble joins the pill before it opens, on its own time (`longPressBubble`).
      const longPress = target === "bubble" ? (m.longPressBubble ?? m.longPress) : m.longPress;
      pressTimers.push(
        clock.at(at + m.press.decide * 1000, () => {
          // Still down: a long-press. It expands even if released before the expansion shows.
          if (holding?.target !== target || holding.at !== at) return;
          holding.long = true;
          // A held bubble's join is now certain, so its content can go ahead of it (split-expand-b-t1).
          if (target === "bubble") commit({ ...snapshot, joining: at + longPress * 1000 });
        }),
      );
      pressTimers.push(
        clock.at(at + longPress * 1000, (due) => {
          if (!holding || holding.at !== at || !holding.long) return;
          // The activity may have ended while the long-press timer was waiting.
          if (!snapshot.activities.some((current) => current.id === activity.id)) {
            holding = null;
            cancelHold();
            if (snapshot.pressed !== null || snapshot.joining !== null) {
              commit({ ...snapshot, pressed: null, joining: null }, due);
            }
            return;
          }
          holding = null;
          pressTimers = [];
          clearAlert();
          commit({ ...snapshot, pressed: null, joining: null, expanded: { id: activity.id, reason: "user" } }, due);
        }),
      );
    },
    release(release) {
      const press = holding;
      if (!press) return;
      const m = options.motion();
      const now = clock.now();
      // A long-press is already decided: it expands at `longPress` from touch-down, released or not.
      if (press.long && !release?.cancel) return;
      holding = null;
      cancelHold();
      // A cancelled long-press on the bubble doesn't join: its content stays.
      if (snapshot.joining !== null) commit({ ...snapshot, joining: null });
      // A tap: the swell keeps its short run, then springs back with no bounce (idletap-t1). On an
      // activity it waits at least `releaseReturn` after the release, growing (hold200).
      if (snapshot.pressed) {
        const back = press.activityId
          ? Math.max(press.at + m.press.tapReturn * 1000, now + (m.press.releaseReturn ?? 0) * 1000)
          : press.at + (m.press.idleTapReturn ?? m.press.tapReturn) * 1000;
        if (back > now) {
          pressTimers.push(
            clock.at(back, (due) => {
              if (snapshot.pressed && !holding) commit({ ...snapshot, pressed: null }, due);
            }),
          );
        } else {
          commit({ ...snapshot, pressed: null });
        }
      }
      if (release?.cancel || !press.activityId) return;
      const activity = snapshot.activities.find((a) => a.id === press.activityId);
      activity?.onPress?.();
    },
    reset() {
      clearAlert();
      clearGuardTimer();
      clearBannerTimer();
      instant = true;
      try {
        cancelHold();
        holding = null;
        for (const apply of [...pendingContent.values()]) apply();
        pendingContent.clear();
        primaryBeforeCall = null;
        primaryId = null;
        primarySince = 0;
        heartbeatFailedAt.clear();
        nextOrder = 0;
        commit({ activities: [], expanded: null, pressed: null, joining: null, front: {}, manualPrimary: null, handoff: null, callBanner: null, primaryGuard: null });
      } finally {
        instant = false;
      }
    },
  };
};
