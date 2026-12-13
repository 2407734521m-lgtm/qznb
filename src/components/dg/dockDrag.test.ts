import { describe, expect, it } from 'vitest';
import {
  clampDockOffset,
  dockWidthFor,
  hasDraggedBeyondThreshold,
  parseDockOffset,
} from './dockDrag';

describe('dockWidthFor', () => {
  it('caps at 360 on desktop and follows 100vw-24 on phones', () => {
    expect(dockWidthFor(1920)).toBe(360);
    expect(dockWidthFor(390)).toBe(360);
  });
});

describe('clampDockOffset', () => {
  it('keeps the default centered offset unchanged', () => {
    expect(clampDockOffset({ dx: 0, dy: 0 }, 1920, 959, 360, 56)).toEqual({ dx: 0, dy: 0 });
  });

  it('clamps horizontal movement to the screen edges on desktop', () => {
    // Dock centered: left = (1920-360)/2 = 780, so dx in [-772, 772].
    expect(clampDockOffset({ dx: 2000, dy: 0 }, 1920, 959, 360, 56)).toEqual({ dx: 772, dy: 0 });
    expect(clampDockOffset({ dx: -2000, dy: 0 }, 1920, 959, 360, 56)).toEqual({ dx: -772, dy: 0 });
  });

  it('barely allows horizontal movement on a 390px phone (dock is nearly full-width)', () => {
    // width = min(360, 390-24) = 360, left = (390-360)/2 = 15, so dx in [-7, 7].
    expect(clampDockOffset({ dx: 100, dy: 0 }, 390, 844, 360, 56)).toEqual({ dx: 7, dy: 0 });
    expect(clampDockOffset({ dx: -100, dy: 0 }, 390, 844, 360, 56)).toEqual({ dx: -7, dy: 0 });
  });

  it('clamps vertical movement: up to the top safe area, down to 8px above the bottom', () => {
    // top = 959-16-56 = 887; dy in [8-887, 959-8-(887+56)] = [-879, 8].
    expect(clampDockOffset({ dx: 0, dy: -2000 }, 1920, 959, 360, 56)).toEqual({ dx: 0, dy: -879 });
    expect(clampDockOffset({ dx: 0, dy: 2000 }, 1920, 959, 360, 56)).toEqual({ dx: 0, dy: 8 });
  });

  it('respects safe-area insets when given', () => {
    // top = 844-16-20-56 = 752; dy in [20+8-752, 844-8-(752+56)] = [-724, 28].
    expect(clampDockOffset({ dx: 0, dy: 2000 }, 390, 844, 360, 56, 20, 20)).toEqual({ dx: 0, dy: 28 });
    expect(clampDockOffset({ dx: 0, dy: -2000 }, 390, 844, 360, 56, 20, 20)).toEqual({ dx: 0, dy: -724 });
  });

  it('returns 0 for non-finite input', () => {
    expect(clampDockOffset({ dx: NaN, dy: Infinity }, 1920, 959, 360, 56)).toEqual({ dx: 0, dy: 0 });
  });
});

describe('hasDraggedBeyondThreshold', () => {
  it('8px is the tap/drag boundary', () => {
    expect(hasDraggedBeyondThreshold(0, 0, 8, 0)).toBe(false);
    expect(hasDraggedBeyondThreshold(0, 0, 9, 0)).toBe(true);
    expect(hasDraggedBeyondThreshold(0, 0, 5, 5)).toBe(false);
    expect(hasDraggedBeyondThreshold(0, 0, 6, 6)).toBe(true);
  });
});

describe('parseDockOffset', () => {
  it('parses a stored offset', () => {
    expect(parseDockOffset('{"dx":12,"dy":-40}')).toEqual({ dx: 12, dy: -40 });
  });

  it('falls back to zero for empty, broken, or partial values', () => {
    expect(parseDockOffset(null)).toEqual({ dx: 0, dy: 0 });
    expect(parseDockOffset('')).toEqual({ dx: 0, dy: 0 });
    expect(parseDockOffset('not json')).toEqual({ dx: 0, dy: 0 });
    expect(parseDockOffset('{"dx":5}')).toEqual({ dx: 5, dy: 0 });
    expect(parseDockOffset('{"dx":"12","dy":null}')).toEqual({ dx: 0, dy: 0 });
  });
});
