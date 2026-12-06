import { describe, expect, it } from "vitest";

import {
  collapseDragProgress,
  collapseDragRubberBand,
  createCollapseDragChannel,
  dragVelocityX,
  dragVelocityY,
  resolveCollapseRelease,
} from "./collapse-drag";

describe("collapse drag progress", () => {
  it("maps 120px of upward travel to a full collapse", () => {
    expect(collapseDragProgress(0)).toBe(0);
    expect(collapseDragProgress(-60)).toBe(0.5);
    expect(collapseDragProgress(-120)).toBe(1);
    expect(collapseDragProgress(-240)).toBe(2);
  });

  it("goes negative when the finger pulls down past the expanded pose", () => {
    expect(collapseDragProgress(30)).toBe(-0.25);
  });
});

describe("collapse drag rubber band", () => {
  it("gives back d/(1+d/80) of extra height for a downward pull", () => {
    expect(collapseDragRubberBand(0)).toBe(0);
    expect(collapseDragRubberBand(80)).toBe(40);
    expect(collapseDragRubberBand(240)).toBe(60);
  });

  it("never adds height for an upward drag", () => {
    expect(collapseDragRubberBand(-50)).toBe(0);
  });

  it("stiffens as the pull grows", () => {
    const first = collapseDragRubberBand(40);
    const second = collapseDragRubberBand(80) - first;
    const third = collapseDragRubberBand(120) - collapseDragRubberBand(80);
    expect(second).toBeLessThan(first);
    expect(third).toBeLessThan(second);
  });
});

describe("collapse release decision (C版判定式)", () => {
  it("collapses on a deliberate swipe past 48px with upward speed", () => {
    expect(resolveCollapseRelease(-49, -151)).toBe("collapse");
    expect(resolveCollapseRelease(-80, -300)).toBe("collapse");
  });

  it("collapses on any drag past 105px, however slow", () => {
    expect(resolveCollapseRelease(-106, 0)).toBe("collapse");
    expect(resolveCollapseRelease(-200, 40)).toBe("collapse");
  });

  it("collapses on a fast flick that has started moving up", () => {
    expect(resolveCollapseRelease(-21, -651)).toBe("collapse");
    expect(resolveCollapseRelease(-30, -900)).toBe("collapse");
  });

  it("cancels short, slow or downward releases", () => {
    expect(resolveCollapseRelease(-48, -151)).toBe("cancel");
    expect(resolveCollapseRelease(-49, -150)).toBe("cancel");
    expect(resolveCollapseRelease(-20, -651)).toBe("cancel");
    expect(resolveCollapseRelease(-105, 0)).toBe("cancel");
    expect(resolveCollapseRelease(0, 0)).toBe("cancel");
    expect(resolveCollapseRelease(40, -800)).toBe("cancel");
  });
});

describe("drag velocity", () => {
  it("reads px/s from the newest samples in the window", () => {
    const samples = [
      { x: 100, y: 300, t: 0 },
      { x: 100, y: 280, t: 50 },
      { x: 100, y: 240, t: 100 },
    ];
    expect(dragVelocityY(samples)).toBe(-600);
    expect(dragVelocityX(samples)).toBe(0);
  });

  it("ignores samples older than the window", () => {
    const samples = [
      { x: 0, y: 500, t: 0 },
      { x: 0, y: 300, t: 1000 },
      { x: 0, y: 290, t: 1050 },
    ];
    expect(dragVelocityY(samples)).toBe(-200);
  });

  it("is zero without two samples", () => {
    expect(dragVelocityY([])).toBe(0);
    expect(dragVelocityY([{ x: 0, y: 0, t: 0 }])).toBe(0);
    expect(dragVelocityX([{ x: 0, y: 0, t: 5 }, { x: 10, y: 0, t: 5 }])).toBe(0);
  });
});

describe("collapse drag channel", () => {
  it("starts idle with no wake installed", () => {
    const channel = createCollapseDragChannel();
    expect(channel.phase).toBe("idle");
    expect(channel.progress).toBe(0);
    expect(channel.commit).toBe(false);
    expect(channel.wake).toBeNull();
  });
});
