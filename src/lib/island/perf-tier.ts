import type { IslandMotion } from "./motion";
import type { FrameRecorder } from "./perf";
import type { SpringConfig } from "./spring";

/**
 * Performance tiers for the island (batch 2, C版参数表). P1 is the full
 * treatment, P2 trims blur and overshoot, P3 drops blur and overshoot and
 * runs the equalizer on its cheap preset animation. The tier is chosen from
 * measured frame intervals (the FrameRecorder's windowed p95), never from a
 * user-agent guess, with hysteresis so it cannot flap: a 2 s window over
 * budget downgrades, a 5 s window comfortably under budget upgrades after a
 * 10 s cooldown, and three over-budget windows in a row force P3.
 */
export type IslandPerfTier = "p1" | "p2" | "p3";

/** What the settings page offers: follow the measurements, or pin a tier. */
export type IslandPerfPreference = "auto" | IslandPerfTier;

export interface IslandPerfParams {
  /** Backdrop blur radius for the expanded card's glass, px. 0 = no blur. */
  blurPx: number;
  /** Whether the compact pill keeps its backdrop blur (P1 only). */
  pillBlur: boolean;
  /** Minimum interval between equalizer variable writes, ms. */
  spectrumIntervalMs: number;
  /** Live spectrum writes give way to the preset CSS animation (P3). */
  spectrumFallback: boolean;
  /** Spring overshoot kept, 1 = fitted, 0 = critically damped. */
  overshoot: number;
  /** Music progress smoothing interval, ms. */
  progressIntervalMs: number;
  /** Expanded music-card content cascade: full stagger, two waves, or none. */
  stagger: "full" | "grouped" | "none";
}

export const ISLAND_PERF_PARAMS: Record<IslandPerfTier, IslandPerfParams> = {
  // P1 keeps the current glass (the 20px fx token); the C版 12px was the
  // demo's value, and the batch brief says align with the live glass first.
  p1: { blurPx: 20, pillBlur: true, spectrumIntervalMs: 33, spectrumFallback: false, overshoot: 1, progressIntervalMs: 200, stagger: "full" },
  p2: { blurPx: 10, pillBlur: false, spectrumIntervalMs: 42, spectrumFallback: false, overshoot: 0.7, progressIntervalMs: 250, stagger: "grouped" },
  p3: { blurPx: 0, pillBlur: false, spectrumIntervalMs: 120, spectrumFallback: true, overshoot: 0, progressIntervalMs: 500, stagger: "none" },
};

/** Frame-interval p95 budget (ms): a 2 s window above this downgrades. */
export const PERF_DOWNGRADE_P95_MS = 33;
/** A 5 s window below this may upgrade (after the cooldown). */
export const PERF_UPGRADE_P95_MS = 22;
export const PERF_DOWNGRADE_WINDOW_MS = 2000;
export const PERF_UPGRADE_WINDOW_MS = 5000;
export const PERF_COOLDOWN_MS = 10_000;
/**
 * Windows with fewer intervals than this say nothing (the island was idle).
 * Kept low: the worst jank produces the fewest frames, and a 2 s window at
 * 5 fps must still be able to vote for a downgrade.
 */
export const PERF_MIN_SAMPLES = 8;
/** Consecutive over-budget windows that force P3 outright. */
export const PERF_FORCE_P3_STRIKES = 3;

export interface PerfTierState {
  tier: IslandPerfTier;
  /** Wall ms of the last tier change (the cooldown runs from here). */
  changedAt: number;
  /** Consecutive over-budget downgrade windows seen. */
  strikes: number;
  /** Wall ms the last strike was counted; overlapping windows count once a second. */
  lastStrikeAt: number;
}

export const initialPerfTierState = (nowMs: number): PerfTierState => ({ tier: "p1", changedAt: nowMs, strikes: 0, lastStrikeAt: -Infinity });

const TIER_ORDER: readonly IslandPerfTier[] = ["p1", "p2", "p3"];

/**
 * One hysteresis step. `down` is the 2 s window's p95, `up` the 5 s window's;
 * either may be null when its window held too few frames. Pure, so the
 * controller's behaviour is unit-testable without a clock.
 */
export const nextPerfTier = (
  state: PerfTierState,
  sample: { downP95: number | null; upP95: number | null; nowMs: number },
): PerfTierState => {
  const { downP95, upP95, nowMs } = sample;
  const overBudget = downP95 !== null && downP95 > PERF_DOWNGRADE_P95_MS;
  if (overBudget) {
    // Windows sampled a few hundred ms apart overlap almost completely;
    // count at most one strike per second so three strikes mean ~3 s of jank.
    const counted = nowMs - state.lastStrikeAt >= 1000;
    const strikes = counted ? state.strikes + 1 : state.strikes;
    const lastStrikeAt = counted ? nowMs : state.lastStrikeAt;
    if (strikes >= PERF_FORCE_P3_STRIKES) {
      return state.tier === "p3" ? { ...state, strikes, lastStrikeAt } : { tier: "p3", changedAt: nowMs, strikes, lastStrikeAt };
    }
    const at = TIER_ORDER.indexOf(state.tier);
    if (at < TIER_ORDER.length - 1 && nowMs - state.changedAt >= PERF_COOLDOWN_MS) {
      return { tier: TIER_ORDER[at + 1] ?? state.tier, changedAt: nowMs, strikes, lastStrikeAt };
    }
    return { ...state, strikes, lastStrikeAt };
  }
  if (downP95 !== null) {
    // A measured window inside budget clears the strike run.
    const cleared = state.strikes === 0 ? state : { ...state, strikes: 0 };
    const at = TIER_ORDER.indexOf(cleared.tier);
    if (at > 0 && upP95 !== null && upP95 < PERF_UPGRADE_P95_MS && nowMs - cleared.changedAt >= PERF_COOLDOWN_MS) {
      return { tier: TIER_ORDER[at - 1] ?? cleared.tier, changedAt: nowMs, strikes: 0, lastStrikeAt: cleared.lastStrikeAt };
    }
    return cleared;
  }
  return state;
};

export interface PerfTierController {
  /** The tier in force. */
  readonly tier: IslandPerfTier;
  /** Reads the recorder's windows and steps the hysteresis. Cheap to call often. */
  sample(nowMs: number): void;
  /** Page hidden: stop judging (rAF is paused anyway); visible again resamples fresh. */
  setHidden(hidden: boolean, nowMs: number): void;
  /** Pins a tier (settings) or returns to measurement with "auto". */
  setPreference(preference: IslandPerfPreference, nowMs: number): void;
}

export const createPerfTierController = (options: {
  recorder: FrameRecorder;
  onTier: (tier: IslandPerfTier) => void;
  preference?: IslandPerfPreference;
  nowMs?: number;
}): PerfTierController => {
  let state = initialPerfTierState(options.nowMs ?? 0);
  let preference: IslandPerfPreference = options.preference ?? "auto";
  let hidden = false;
  let lastSampleAt = -Infinity;
  const emit = () => options.onTier(preference === "auto" ? state.tier : preference);
  return {
    get tier() {
      return preference === "auto" ? state.tier : preference;
    },
    sample(nowMs) {
      if (hidden || preference !== "auto") return;
      if (nowMs - lastSampleAt < 250) return;
      lastSampleAt = nowMs;
      const down = options.recorder.recentIntervalP95(PERF_DOWNGRADE_WINDOW_MS, nowMs);
      const up = options.recorder.recentIntervalP95(PERF_UPGRADE_WINDOW_MS, nowMs);
      const next = nextPerfTier(state, {
        downP95: down.samples >= PERF_MIN_SAMPLES ? down.p95 : null,
        upP95: up.samples >= PERF_MIN_SAMPLES ? up.p95 : null,
        nowMs,
      });
      if (next.tier !== state.tier) {
        state = next;
        emit();
      } else {
        state = next;
      }
    },
    setHidden(nextHidden, nowMs) {
      hidden = nextHidden;
      if (!hidden) {
        // Fresh start: the hidden gap must not read as a run of long frames.
        options.recorder.breakRun();
        state = { ...state, strikes: 0, changedAt: Math.min(state.changedAt, nowMs - PERF_COOLDOWN_MS) };
        lastSampleAt = -Infinity;
      }
    },
    setPreference(next, nowMs) {
      preference = next;
      state = { ...state, changedAt: nowMs, strikes: 0 };
      emit();
    },
  };
};

/** Damps a spring toward critical by `factor` of its overshoot headroom. */
export const scaleSpringOvershoot = (spring: SpringConfig, factor: number): SpringConfig => {
  if (factor >= 1 || spring.dampingFraction >= 1) return spring;
  return { ...spring, dampingFraction: 1 - (1 - spring.dampingFraction) * Math.max(0, factor) };
};

/**
 * The motion table with every geometry spring's overshoot scaled by `factor`
 * (P2 keeps 70%, P3 none). Delays and responses are untouched; only damping
 * moves toward critical, so timings and content choreography stay aligned.
 */
export const scaleMotionOvershoot = (motion: IslandMotion, factor: number): IslandMotion => {
  if (factor >= 1) return motion;
  const scaleTable = <T extends Record<string, SpringConfig & { delay?: number }>>(table: T): T => {
    const out = { ...table };
    for (const key of Object.keys(out) as (keyof T)[]) {
      const entry = out[key];
      if (entry && typeof entry.response === "number") out[key] = { ...entry, ...scaleSpringOvershoot(entry, factor) };
    }
    return out;
  };
  return {
    ...motion,
    shape: scaleTable(motion.shape),
    body: scaleTable(motion.body),
    corner: scaleTable(motion.corner),
    retarget: {
      collapse: scaleSpringOvershoot(motion.retarget.collapse, factor),
      alertCollapse: scaleSpringOvershoot(motion.retarget.alertCollapse, factor),
    },
    press: {
      ...motion.press,
      down: scaleSpringOvershoot(motion.press.down, factor),
      up: scaleSpringOvershoot(motion.press.up, factor),
      swell: scaleSpringOvershoot(motion.press.swell, factor),
      release: scaleSpringOvershoot(motion.press.release, factor),
    },
  };
};
