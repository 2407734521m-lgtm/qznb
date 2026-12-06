/**
 * Up-swipe-to-collapse drag math for the expanded island (batch 2, C版).
 * Pure helpers shared by the host gesture handler (pointer samples in,
 * progress/velocity out) and the surface (progress in, pose out), so the
 * thresholds are unit-testable without a DOM.
 */

/** Pointer travel (px) before an up-drag starts following the finger. */
export const COLLAPSE_DRAG_ACTIVATION_PX = 6;
/** Upward travel that maps to a full collapse pose (progress 1). */
export const COLLAPSE_DRAG_TRAVEL_PX = 120;
/** Rubber-band scale for downward overshoot past the expanded pose. */
export const COLLAPSE_DRAG_RUBBER_PX = 80;

/** Collapse progress for a vertical delta: 0 at rest, 1 fully collapsed, negative when pulled down. */
export const collapseDragProgress = (deltaY: number): number => 0 - deltaY / COLLAPSE_DRAG_TRAVEL_PX;

/** Downward overshoot (px of extra height) for a downward pull, rubber-banded. */
export const collapseDragRubberBand = (deltaY: number): number =>
  deltaY > 0 ? deltaY / (1 + deltaY / COLLAPSE_DRAG_RUBBER_PX) : 0;

/**
 * Release decision (C版判定式): a deliberate up-swipe past 48 px with upward
 * speed, any drag past 105 px, or a fast flick that has started moving up.
 * Velocity is px/s, negative upward.
 */
export const resolveCollapseRelease = (deltaY: number, velocityY: number): "collapse" | "cancel" => {
  if (deltaY < -105) return "collapse";
  if (deltaY < -48 && velocityY < -150) return "collapse";
  if (velocityY < -650 && deltaY < -20) return "collapse";
  return "cancel";
};

export interface DragSample {
  x: number;
  y: number;
  /** Wall ms (performance.now clock). */
  t: number;
}

const dragVelocity = (samples: readonly DragSample[], axis: "x" | "y", windowMs: number): number => {
  if (samples.length < 2) return 0;
  const newest = samples[samples.length - 1];
  if (!newest) return 0;
  let oldest = newest;
  for (let i = samples.length - 2; i >= 0; i--) {
    const sample = samples[i];
    if (!sample || newest.t - sample.t > windowMs) break;
    oldest = sample;
  }
  const dt = newest.t - oldest.t;
  if (dt <= 0) return 0;
  return ((newest[axis] - oldest[axis]) / dt) * 1000;
};

/** Vertical velocity (px/s, negative upward) from the newest samples in a short window. */
export const dragVelocityY = (samples: readonly DragSample[], windowMs = 120): number => dragVelocity(samples, "y", windowMs);

/** Horizontal velocity (px/s, negative leftward) from the newest samples in a short window. */
export const dragVelocityX = (samples: readonly DragSample[], windowMs = 120): number => dragVelocity(samples, "x", windowMs);

/**
 * The channel the host writes and the surface reads each frame. The host owns
 * the gesture; the surface owns the pose. `wake` is installed by the surface
 * so a pointer move can restart the frame loop while a drag is live.
 */
export interface CollapseDragChannel {
  phase: "idle" | "dragging" | "released";
  /** 0..1 toward the compact pose (negative values are rubber-banded by the surface). */
  progress: number;
  /** Progress units per second at release, for the spring hand-off. */
  progressVelocity: number;
  /** True when the release committed to collapsing. */
  commit: boolean;
  wake: (() => void) | null;
}

export const createCollapseDragChannel = (): CollapseDragChannel => ({
  phase: "idle",
  progress: 0,
  progressVelocity: 0,
  commit: false,
  wake: null,
});
