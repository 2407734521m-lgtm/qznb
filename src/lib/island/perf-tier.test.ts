import { describe, expect, it } from "vitest";

import { resolveMotion } from "./config";
import { createFrameRecorder } from "./perf";
import {
  createPerfTierController,
  initialPerfTierState,
  ISLAND_PERF_PARAMS,
  nextPerfTier,
  PERF_COOLDOWN_MS,
  scaleMotionOvershoot,
  scaleSpringOvershoot,
} from "./perf-tier";

describe("perf tier hysteresis", () => {
  it("starts at p1 and holds while windows are inside budget", () => {
    const state = initialPerfTierState(0);
    const next = nextPerfTier(state, { downP95: 20, upP95: 18, nowMs: 20_000 });
    expect(next.tier).toBe("p1");
    expect(next.strikes).toBe(0);
  });

  it("downgrades one tier after the cooldown when the 2s window is over budget", () => {
    const state = initialPerfTierState(0);
    const next = nextPerfTier(state, { downP95: 40, upP95: 30, nowMs: PERF_COOLDOWN_MS + 1 });
    expect(next.tier).toBe("p2");
    expect(next.strikes).toBe(1);
  });

  it("holds the tier during the cooldown but counts the strike", () => {
    const state = initialPerfTierState(0);
    const next = nextPerfTier(state, { downP95: 40, upP95: 30, nowMs: 1000 });
    expect(next.tier).toBe("p1");
    expect(next.strikes).toBe(1);
  });

  it("counts at most one strike per second across overlapping windows", () => {
    let state = initialPerfTierState(0);
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 0 });
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 250 });
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 500 });
    expect(state.strikes).toBe(1);
  });

  it("forces p3 after three consecutive over-budget seconds", () => {
    let state = initialPerfTierState(0);
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 0 });
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 1000 });
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 2000 });
    expect(state.tier).toBe("p3");
  });

  it("clears strikes on an in-budget window", () => {
    let state = initialPerfTierState(0);
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 0 });
    state = nextPerfTier(state, { downP95: 50, upP95: 50, nowMs: 1000 });
    state = nextPerfTier(state, { downP95: 25, upP95: 25, nowMs: 2000 });
    expect(state.strikes).toBe(0);
    expect(state.tier).toBe("p1");
  });

  it("upgrades one tier when the 5s window is comfortably under budget after the cooldown", () => {
    const state = { tier: "p3" as const, changedAt: 0, strikes: 0, lastStrikeAt: -Infinity };
    const next = nextPerfTier(state, { downP95: 16, upP95: 18, nowMs: PERF_COOLDOWN_MS + 1 });
    expect(next.tier).toBe("p2");
  });

  it("does not upgrade on a merely adequate 5s window or during the cooldown", () => {
    const state = { tier: "p2" as const, changedAt: 0, strikes: 0, lastStrikeAt: -Infinity };
    expect(nextPerfTier(state, { downP95: 16, upP95: 22, nowMs: PERF_COOLDOWN_MS + 1 }).tier).toBe("p2");
    expect(nextPerfTier(state, { downP95: 16, upP95: 18, nowMs: 1000 }).tier).toBe("p2");
  });

  it("ignores windows with too few frames (null samples)", () => {
    const state = { tier: "p2" as const, changedAt: 0, strikes: 2, lastStrikeAt: 0 };
    const next = nextPerfTier(state, { downP95: null, upP95: null, nowMs: 60_000 });
    expect(next).toBe(state);
  });
});

describe("perf tier controller", () => {
  const feedJank = (recorder: ReturnType<typeof createFrameRecorder>, fromMs: number, frames: number, intervalMs: number) => {
    for (let i = 0; i < frames; i++) recorder.record(fromMs + i * intervalMs, 4);
  };

  it("downgrades under sustained jank and reports the tier", () => {
    const recorder = createFrameRecorder();
    const seen: string[] = [];
    const controller = createPerfTierController({ recorder, onTier: (tier) => seen.push(tier), nowMs: 0 });
    feedJank(recorder, 0, 120, 40);
    controller.sample(4800);
    controller.sample(5800);
    feedJank(recorder, 4800, 60, 40);
    controller.sample(7200);
    expect(controller.tier).toBe("p3");
    expect(seen).toContain("p3");
  });

  it("stays at p1 under smooth frames", () => {
    const recorder = createFrameRecorder();
    const controller = createPerfTierController({ recorder, onTier: () => undefined, nowMs: 0 });
    feedJank(recorder, 0, 300, 16);
    controller.sample(4800);
    controller.sample(10_800);
    expect(controller.tier).toBe("p1");
  });

  it("a pinned preference wins over measurements", () => {
    const recorder = createFrameRecorder();
    const controller = createPerfTierController({ recorder, onTier: () => undefined, preference: "p2", nowMs: 0 });
    feedJank(recorder, 0, 120, 40);
    controller.sample(4800);
    expect(controller.tier).toBe("p2");
    controller.setPreference("auto", 5000);
    expect(controller.tier).toBe("p1");
  });

  it("hidden pages are not judged, and returning starts fresh", () => {
    const recorder = createFrameRecorder();
    const controller = createPerfTierController({ recorder, onTier: () => undefined, nowMs: 0 });
    controller.setHidden(true, 1000);
    feedJank(recorder, 1000, 120, 40);
    controller.sample(5800);
    expect(controller.tier).toBe("p1");
    controller.setHidden(false, 6000);
    feedJank(recorder, 6000, 120, 16);
    controller.sample(8000);
    expect(controller.tier).toBe("p1");
  });
});

describe("overshoot scaling", () => {
  it("damps springs toward critical by the kept fraction", () => {
    expect(scaleSpringOvershoot({ response: 0.5, dampingFraction: 0.8 }, 0.7).dampingFraction).toBeCloseTo(0.86);
    expect(scaleSpringOvershoot({ response: 0.5, dampingFraction: 0.8 }, 0).dampingFraction).toBe(1);
    expect(scaleSpringOvershoot({ response: 0.5, dampingFraction: 0.8 }, 1).dampingFraction).toBe(0.8);
  });

  it("leaves overdamped springs and responses alone", () => {
    const spring = { response: 0.3, dampingFraction: 1.5 };
    expect(scaleSpringOvershoot(spring, 0)).toBe(spring);
    expect(scaleSpringOvershoot({ response: 0.5, dampingFraction: 0.8 }, 0.7).response).toBe(0.5);
  });

  it("scales the whole motion table at p3 to no overshoot", () => {
    const scaled = scaleMotionOvershoot(resolveMotion(undefined), ISLAND_PERF_PARAMS.p3.overshoot);
    for (const table of [scaled.shape, scaled.body, scaled.corner]) {
      for (const spring of Object.values(table)) expect(spring.dampingFraction).toBeGreaterThanOrEqual(1);
    }
    expect(scaled.retarget.collapse.dampingFraction).toBeGreaterThanOrEqual(1);
  });

  it("returns the motion untouched at factor 1", () => {
    const motion = resolveMotion(undefined);
    expect(scaleMotionOvershoot(motion, 1)).toBe(motion);
  });
});

describe("tier budgets", () => {
  it("matches the C版 parameter table", () => {
    expect(ISLAND_PERF_PARAMS.p1.spectrumIntervalMs).toBe(33);
    expect(ISLAND_PERF_PARAMS.p2.blurPx).toBe(10);
    expect(ISLAND_PERF_PARAMS.p2.overshoot).toBe(0.7);
    expect(ISLAND_PERF_PARAMS.p3.blurPx).toBe(0);
    expect(ISLAND_PERF_PARAMS.p3.spectrumFallback).toBe(true);
    expect(ISLAND_PERF_PARAMS.p3.overshoot).toBe(0);
  });
});
