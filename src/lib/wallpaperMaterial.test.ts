import { describe, expect, it } from 'vitest';
import { argbFromRgb } from '@material/material-color-utilities';
import { GRADIENTS } from './wallpaper';
import {
  hashWallpaper,
  isDefaultWhiteWallpaper,
  parseGradientColors,
  relativeLuminance,
  smartDefaults,
  toneFromLuminance,
} from './wallpaperTheme';
import { deriveTokens, tokensFromGradient, tokensFromPixels } from './wallpaperMaterial';

describe('isDefaultWhiteWallpaper', () => {
  it('纯白默认不启用适配', () => {
    expect(isDefaultWhiteWallpaper({ src: '#ffffff', kind: 'grad', blur: 0, dark: 0 })).toBe(true);
    expect(isDefaultWhiteWallpaper({ src: '#FFF', kind: 'grad', blur: 0, dark: 0 })).toBe(true);
  });
  it('其他壁纸启用适配', () => {
    expect(isDefaultWhiteWallpaper({ src: GRADIENTS[0], kind: 'grad', blur: 0, dark: 0 })).toBe(false);
    expect(isDefaultWhiteWallpaper({ src: 'default', kind: 'img', blur: 0, dark: 0 })).toBe(false);
  });
});

describe('hashWallpaper', () => {
  it('同内容同哈希、不同内容不同哈希', () => {
    const a = { src: GRADIENTS[0], kind: 'grad' as const, blur: 0, dark: 0 };
    const b = { src: GRADIENTS[0], kind: 'grad' as const, blur: 9, dark: 9 };
    const c = { src: GRADIENTS[1], kind: 'grad' as const, blur: 0, dark: 0 };
    expect(hashWallpaper(a)).toBe(hashWallpaper(b)); // blur/dark 不影响配色缓存
    expect(hashWallpaper(a)).not.toBe(hashWallpaper(c));
  });
});

describe('parseGradientColors', () => {
  it('解析内置深蓝青渐变的 hex 与 rgba 色标，跳过 transparent', () => {
    const colors = parseGradientColors(GRADIENTS[0]);
    expect(colors.length).toBe(6);
    expect(colors[0]).toEqual({ r: 20, g: 184, b: 166, a: 0.52 });
    expect(colors).toContainEqual({ r: 6, g: 16, b: 31, a: 1 });
  });
  it('无色标返回空', () => {
    expect(parseGradientColors('transparent')).toEqual([]);
  });
});

describe('relativeLuminance / toneFromLuminance', () => {
  it('黑 0 白 1', () => {
    expect(relativeLuminance(0, 0, 0)).toBe(0);
    expect(relativeLuminance(255, 255, 255)).toBeCloseTo(1, 5);
  });
  it('阈值两侧 tone 正确', () => {
    expect(toneFromLuminance(0.1)).toBe('dark');
    expect(toneFromLuminance(0.6)).toBe('light');
  });
});

describe('deriveTokens（MCU SchemeTonalSpot）', () => {
  it('深壁纸生成白字系 token 与深遮罩', () => {
    const t = deriveTokens(argbFromRgb(20, 120, 110), 0.05);
    expect(t.tone).toBe('dark');
    expect(relativeLuminance(...hexRgb(t.ink))).toBeGreaterThan(0.6);
    expect(t.surface).toMatch(/^rgba\(/);
    expect(t.scrimGradient).toContain('linear-gradient');
    expect(t.accent).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it('浅壁纸生成深字系 token', () => {
    const t = deriveTokens(argbFromRgb(240, 180, 200), 0.75);
    expect(t.tone).toBe('light');
    expect(relativeLuminance(...hexRgb(t.ink))).toBeLessThan(0.1);
  });
});

describe('tokensFromGradient / tokensFromPixels', () => {
  it('内置 4 个渐变都是 dark tone', () => {
    for (const g of GRADIENTS) {
      const t = tokensFromGradient(g);
      expect(t?.tone).toBe('dark');
      expect(t?.luminance).toBeLessThan(0.32);
    }
  });
  it('亮像素判 light、暗像素判 dark', () => {
    const bright = Array.from({ length: 400 }, () => argbFromRgb(245, 220, 230));
    const dark = Array.from({ length: 400 }, () => argbFromRgb(10, 20, 40));
    expect(tokensFromPixels(bright)?.tone).toBe('light');
    expect(tokensFromPixels(dark)?.tone).toBe('dark');
    expect(tokensFromPixels([])).toBeNull();
  });
});

describe('smartDefaults', () => {
  it('渐变不模糊不压暗，照片轻模糊、暗度交给 scrim', () => {
    expect(smartDefaults('dark', 'grad')).toEqual({ blur: 0, dark: 0 });
    expect(smartDefaults('dark', 'img')).toEqual({ blur: 6, dark: 10 });
    expect(smartDefaults('light', 'img')).toEqual({ blur: 8, dark: 0 });
  });
});

function hexRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}
