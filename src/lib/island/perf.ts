/**
 * Frame timing while the island animates: the wall-clock gap between frames and how long the
 * island's own per-frame work took. Devtools read it to check 60 fps.
 */
export interface FrameStats {
  frames: number;
  /** Gaps between consecutive animating frames, in ms. */
  interval: { mean: number; p95: number; max: number };
  /** Time spent computing paths and writing styles per frame, in ms. */
  work: { mean: number; p95: number; max: number };
  /** Frames whose gap exceeded 1.5x the 60 fps budget (25 ms). */
  longFrames: number;
}

export interface FrameRecorder {
  /** Records one frame: when it started (wall ms) and how long the island's work took. */
  record(startedAt: number, work: number): void;
  /** Marks a gap (the island went to rest), so idle time isn't counted as a long frame. */
  breakRun(): void;
  stats(): FrameStats;
  clear(): void;
  /**
   * Frame-interval p95 over the frames that started within the last `windowMs`
   * before `nowMs` (wall ms, the same clock `record` was fed). `samples` is how
   * many intervals the window held; callers ignore windows with too few.
   */
  recentIntervalP95(windowMs: number, nowMs: number): { p95: number; samples: number };
}

const summarize = (values: readonly number[]) => {
  if (values.length === 0) return { mean: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  const round = (n: number) => Math.round(n * 100) / 100;
  return { mean: round(mean), p95: round(p95), max: round(max) };
};

export const createFrameRecorder = (limit = 2000): FrameRecorder => {
  let intervals: number[] = [];
  /** Wall time each interval ended at (the later frame's start), parallel to `intervals`. */
  let intervalEnds: number[] = [];
  let work: number[] = [];
  let last: number | null = null;
  return {
    record(startedAt, cost) {
      if (last !== null) {
        intervals.push(startedAt - last);
        intervalEnds.push(startedAt);
      }
      last = startedAt;
      work.push(cost);
      if (work.length > limit) {
        work = work.slice(-limit);
        intervals = intervals.slice(-limit);
        intervalEnds = intervalEnds.slice(-limit);
      }
    },
    breakRun() {
      last = null;
    },
    stats() {
      return {
        frames: work.length,
        interval: summarize(intervals),
        work: summarize(work),
        longFrames: intervals.filter((gap) => gap > 25).length,
      };
    },
    clear() {
      intervals = [];
      intervalEnds = [];
      work = [];
      last = null;
    },
    recentIntervalP95(windowMs, nowMs) {
      const from = nowMs - windowMs;
      const window: number[] = [];
      for (let i = intervalEnds.length - 1; i >= 0; i--) {
        if ((intervalEnds[i] ?? 0) < from) break;
        window.push(intervals[i] ?? 0);
      }
      if (window.length === 0) return { p95: 0, samples: 0 };
      return { p95: summarize(window).p95, samples: window.length };
    },
  };
};
