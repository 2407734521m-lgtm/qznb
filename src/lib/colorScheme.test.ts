import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: {} }));
import { normalizeColorScheme, resolveColorScheme } from './colorScheme';
import { normalizeUserPreferences } from './userPreferences';

describe('colorScheme preference', () => {
  it('defaults to system and rejects unknown values', () => {
    expect(normalizeColorScheme(undefined)).toBe('system');
    expect(normalizeColorScheme('sepia')).toBe('system');
    expect(normalizeColorScheme('dark')).toBe('dark');
    expect(normalizeUserPreferences(null).colorScheme).toBe('system');
    expect(normalizeUserPreferences({ colorScheme: 'light' }).colorScheme).toBe('light');
  });

  it('resolves system from the device and honors explicit choices', () => {
    expect(resolveColorScheme('system', true)).toBe('dark');
    expect(resolveColorScheme('system', false)).toBe('light');
    expect(resolveColorScheme('light', true)).toBe('light');
    expect(resolveColorScheme('dark', false)).toBe('dark');
  });
});
