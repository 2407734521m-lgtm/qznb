import type { CSSProperties } from 'react';
import type { IslandPerfTier } from '../lib/island/perf-tier';

/**
 * Music-card motion constants (batch 3, C版参数表 — GPT 深度思考数值,
 * user-approved 2026-12-06). The expanded card's contents arrive in a
 * staggered cascade that runs alongside the shape spring: cover, title,
 * progress, controls, lyric. Exit runs the same groups back out faster,
 * overlapping the incoming layer by 65% (the island's content presence
 * already overlaps layers; these numbers only pace the elements inside).
 */
export type MusicCardStaggerGroup = 'cover' | 'title' | 'progress' | 'controls' | 'lyric';

export interface StaggerStep {
  /** Enter delay after the card starts expanding, ms. */
  enterDelayMs: number;
  enterDurationMs: number;
  /** Exit delay after the card starts collapsing, ms. */
  exitDelayMs: number;
  exitDurationMs: number;
}

export const MUSIC_CARD_STAGGER: Record<MusicCardStaggerGroup, StaggerStep> = {
  cover: { enterDelayMs: 35, enterDurationMs: 260, exitDelayMs: 150, exitDurationMs: 20 },
  title: { enterDelayMs: 75, enterDurationMs: 230, exitDelayMs: 120, exitDurationMs: 15 },
  progress: { enterDelayMs: 115, enterDurationMs: 220, exitDelayMs: 100, exitDurationMs: 15 },
  controls: { enterDelayMs: 145, enterDurationMs: 200, exitDelayMs: 110, exitDurationMs: 15 },
  lyric: { enterDelayMs: 220, enterDurationMs: 240, exitDelayMs: 90, exitDurationMs: 15 },
};

/** Extra delay between buttons inside the controls group, ms. */
export const MUSIC_CARD_CONTROL_STAGGER_MS = 22;

/** How much of the exit overlaps the incoming layer, per the C版 table. */
export const MUSIC_CARD_EXIT_OVERLAP = 0.65;

/**
 * Enter style for one stagger group at a perf tier. P1 runs the full
 * cascade; P2 collapses it into two waves (cover+title, then
 * progress+controls+lyric); P3 and reduced motion skip the cascade
 * entirely (elements simply appear with the layer).
 */
export function musicCardStaggerStyle(
  group: MusicCardStaggerGroup,
  tier: IslandPerfTier,
  subIndex = 0,
): CSSProperties | undefined {
  if (tier === 'p3') return undefined;
  const step = MUSIC_CARD_STAGGER[group];
  if (tier === 'p2') {
    const wave = group === 'cover' || group === 'title' ? 0 : 1;
    return {
      animationDelay: `${wave * 90}ms`,
      animationDuration: '200ms',
    };
  }
  const sub = group === 'controls' ? subIndex * MUSIC_CARD_CONTROL_STAGGER_MS : 0;
  return {
    animationDelay: `${step.enterDelayMs + sub}ms`,
    animationDuration: `${step.enterDurationMs}ms`,
  };
}

/** Exit style for one stagger group (the leaving layer runs these). */
export function musicCardStaggerExitStyle(
  group: MusicCardStaggerGroup,
  tier: IslandPerfTier,
): CSSProperties | undefined {
  if (tier === 'p3') return undefined;
  const step = MUSIC_CARD_STAGGER[group];
  return {
    animationDelay: `${step.exitDelayMs}ms`,
    animationDuration: `${step.exitDurationMs + 90}ms`,
  };
}

/** Play/pause icon morph (C版微时刻): old icon out 70ms, new in 120ms. */
export const PLAY_ICON_EXIT_MS = 70;
export const PLAY_ICON_ENTER_MS = 120;
export const PLAY_ICON_DOWN_SCALE = 0.92;

/** Track-change cover micro-slide (C版微时刻): 5px, old out / new in. */
export const TRACK_SLIDE_PX = 5;
export const TRACK_SLIDE_EXIT_MS = 100;
export const TRACK_SLIDE_ENTER_MS = 190;
export const TRACK_SLIDE_PILL_EXIT_MS = 80;
export const TRACK_SLIDE_PILL_ENTER_MS = 140;

/**
 * Equalizer smoothing (C版): asymmetric attack/release time constants.
 * A band rising toward its target uses the fast attack τ, falling uses
 * the slow release τ, so peaks land quickly and decay musically instead
 * of jittering. α = 1 − e^(−Δt/τ) keeps the response frame-rate
 * independent: the same wall-clock step always moves the same fraction.
 */
export const EQ_ATTACK_TAU_MS = 45;
export const EQ_RELEASE_TAU_MS = 180;

export function eqSmoothingAlpha(deltaMs: number, rising: boolean): number {
  const tau = rising ? EQ_ATTACK_TAU_MS : EQ_RELEASE_TAU_MS;
  const dt = Math.max(0, deltaMs);
  return 1 - Math.exp(-dt / tau);
}

export interface EqBands {
  bass: number;
  lowMid: number;
  vocal: number;
  treble: number;
}

const EQ_BAND_NAMES = ['bass', 'lowMid', 'vocal', 'treble'] as const;

/** One smoothing step toward `target` over `deltaMs` of wall time. */
export function smoothEqBands(previous: EqBands, target: EqBands, deltaMs: number): EqBands {
  const next = { ...previous };
  for (const name of EQ_BAND_NAMES) {
    const current = previous[name];
    const goal = target[name];
    next[name] = current + (goal - current) * eqSmoothingAlpha(deltaMs, goal > current);
  }
  return next;
}
