import { describe, expect, it } from 'vitest';
import {
  EQ_ATTACK_TAU_MS,
  EQ_RELEASE_TAU_MS,
  MUSIC_CARD_STAGGER,
  eqSmoothingAlpha,
  musicCardStaggerExitStyle,
  musicCardStaggerStyle,
  smoothEqBands,
} from './musicCardMotion';

describe('music card stagger (C版时序表)', () => {
  it('keeps the C版 enter delays and durations', () => {
    expect(MUSIC_CARD_STAGGER.cover).toMatchObject({ enterDelayMs: 35, enterDurationMs: 260 });
    expect(MUSIC_CARD_STAGGER.title).toMatchObject({ enterDelayMs: 75, enterDurationMs: 230 });
    expect(MUSIC_CARD_STAGGER.progress).toMatchObject({ enterDelayMs: 115, enterDurationMs: 220 });
    expect(MUSIC_CARD_STAGGER.controls).toMatchObject({ enterDelayMs: 145, enterDurationMs: 200 });
    expect(MUSIC_CARD_STAGGER.lyric).toMatchObject({ enterDelayMs: 220, enterDurationMs: 240 });
  });

  it('finishes the last element around 460ms', () => {
    const last = Math.max(...Object.values(MUSIC_CARD_STAGGER).map(s => s.enterDelayMs + s.enterDurationMs));
    expect(last).toBe(460);
  });

  it('P1 staggers controls by 22ms inside the group', () => {
    expect(musicCardStaggerStyle('controls', 'p1', 0)?.animationDelay).toBe('145ms');
    expect(musicCardStaggerStyle('controls', 'p1', 2)?.animationDelay).toBe('189ms');
    expect(musicCardStaggerStyle('cover', 'p1')?.animationDelay).toBe('35ms');
  });

  it('P2 collapses the cascade into two waves', () => {
    expect(musicCardStaggerStyle('cover', 'p2')?.animationDelay).toBe('0ms');
    expect(musicCardStaggerStyle('title', 'p2')?.animationDelay).toBe('0ms');
    expect(musicCardStaggerStyle('progress', 'p2')?.animationDelay).toBe('90ms');
    expect(musicCardStaggerStyle('lyric', 'p2')?.animationDelay).toBe('90ms');
  });

  it('P3 runs no stagger', () => {
    expect(musicCardStaggerStyle('cover', 'p3')).toBeUndefined();
    expect(musicCardStaggerExitStyle('lyric', 'p3')).toBeUndefined();
  });

  it('exit runs lyric first and cover last', () => {
    expect(MUSIC_CARD_STAGGER.lyric.exitDelayMs).toBeLessThan(MUSIC_CARD_STAGGER.cover.exitDelayMs);
    expect(musicCardStaggerExitStyle('lyric', 'p1')?.animationDelay).toBe('90ms');
  });
});

describe('equalizer smoothing (attack 45 / release 180)', () => {
  it('uses the C版 time constants', () => {
    expect(EQ_ATTACK_TAU_MS).toBe(45);
    expect(EQ_RELEASE_TAU_MS).toBe(180);
  });

  it('alpha follows 1 − e^(−Δt/τ) and is frame-rate independent', () => {
    // One 90ms step equals two 45ms steps toward the same target.
    const one = smoothEqBands({ bass: 0, lowMid: 0, vocal: 0, treble: 0 }, { bass: 1, lowMid: 1, vocal: 1, treble: 1 }, 90);
    const half = smoothEqBands({ bass: 0, lowMid: 0, vocal: 0, treble: 0 }, { bass: 1, lowMid: 1, vocal: 1, treble: 1 }, 45);
    const two = smoothEqBands(half, { bass: 1, lowMid: 1, vocal: 1, treble: 1 }, 45);
    expect(one.bass).toBeCloseTo(two.bass, 10);
    expect(one.bass).toBeCloseTo(1 - Math.exp(-2), 10);
  });

  it('rises faster than it falls', () => {
    const rise = eqSmoothingAlpha(50, true);
    const fall = eqSmoothingAlpha(50, false);
    expect(rise).toBeGreaterThan(fall);
    const up = smoothEqBands({ bass: 0.2, lowMid: 0.2, vocal: 0.2, treble: 0.2 }, { bass: 1, lowMid: 1, vocal: 1, treble: 1 }, 50);
    const down = smoothEqBands({ bass: 0.8, lowMid: 0.8, vocal: 0.8, treble: 0.8 }, { bass: 0, lowMid: 0, vocal: 0, treble: 0 }, 50);
    expect(up.bass - 0.2).toBeGreaterThan(0.8 - down.bass);
  });

  it('never overshoots the target and tolerates a zero step', () => {
    const bands = { bass: 0.5, lowMid: 0.5, vocal: 0.5, treble: 0.5 };
    expect(smoothEqBands(bands, bands, 0)).toEqual(bands);
    const settled = smoothEqBands(bands, { bass: 1, lowMid: 1, vocal: 1, treble: 1 }, 10_000);
    expect(settled.bass).toBeLessThanOrEqual(1);
    expect(settled.bass).toBeGreaterThan(0.999);
  });
});
