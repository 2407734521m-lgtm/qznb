import { describe, expect, it } from "vitest";

import { resolveMotion } from "./config";
import { reducedDurationFor, shapeTransitions } from "./motion";
import { qianzhiIslandMotion } from "./qianzhi-motion";

describe("qianzhi reduced-motion durations (C版逐转场）", () => {
  const motion = resolveMotion(qianzhiIslandMotion);

  it("gives every transition its own 100–140ms crossfade", () => {
    for (const transition of shapeTransitions) {
      const duration = reducedDurationFor(motion, transition);
      expect(duration).toBeGreaterThanOrEqual(0.1);
      expect(duration).toBeLessThanOrEqual(0.14);
    }
  });

  it("matches the C版 table", () => {
    expect(reducedDurationFor(motion, "appear")).toBe(0.1);
    expect(reducedDurationFor(motion, "expand")).toBe(0.14);
    expect(reducedDurationFor(motion, "collapse")).toBe(0.12);
    expect(reducedDurationFor(motion, "swap")).toBe(0.12);
    expect(reducedDurationFor(motion, "dismiss")).toBe(0.1);
  });

  it("falls back to the shared duration without per-transition entries", () => {
    const plain = resolveMotion(undefined);
    expect(reducedDurationFor(plain, "collapse")).toBe(plain.reduced.duration);
  });
});

describe("qianzhi press profile (C版 press swell)", () => {
  const motion = resolveMotion(qianzhiIslandMotion);

  it("swells fast and expands after a 300ms hold", () => {
    expect(motion.press.swell.response).toBe(0.16);
    expect(motion.press.swell.dampingFraction).toBe(0.9);
    expect(motion.longPress).toBe(0.3);
    expect(motion.press.decide).toBe(0.1);
  });
});
