// 换壁纸 Material You 全套适配的分析部分（2026-12-12 用户点选）。
//
// 用 Google material-color-utilities（GitHub material-foundation/
// material-color-utilities，Apache-2.0，就是安卓换壁纸后系统自动变色的
// 那套算法）从壁纸像素提取种子色（QuantizerCelebi 量化 + Score 评分），
// 再用 SchemeTonalSpot 生成整套配色 token。轻量部分（缓存/应用）在
// wallpaperTheme.ts；本模块只在换壁纸分析时动态加载。
import {
  Hct,
  QuantizerCelebi,
  SchemeTonalSpot,
  Score,
  argbFromRgb,
  blueFromArgb,
  greenFromArgb,
  hexFromArgb,
  redFromArgb,
} from '@material/material-color-utilities';
import type { Wallpaper } from './wallpaper';
import {
  isDefaultWhiteWallpaper,
  parseGradientColors,
  relativeLuminance,
  toneFromLuminance,
  type WallpaperTokens,
} from './wallpaperTheme';

export type { WallpaperTone, WallpaperTokens } from './wallpaperTheme';

function rgba(argb: number, alpha: number): string {
  return `rgba(${redFromArgb(argb)}, ${greenFromArgb(argb)}, ${blueFromArgb(argb)}, ${alpha})`;
}

/** 用 MCU SchemeTonalSpot 从种子色生成整套 token（纯函数，可单测）。 */
export function deriveTokens(seedArgb: number, luminance: number): WallpaperTokens {
  const tone = toneFromLuminance(luminance);
  const dark = tone === 'dark';
  const scheme = new SchemeTonalSpot(Hct.fromInt(seedArgb), dark, 0);
  // scrim：深壁纸压暗、浅壁纸压亮，上下浓中间淡，标题与 Dock 处最稳。
  const scrimArgb = dark ? scheme.scrim : scheme.surface;
  const scrimGradient = dark
    ? `linear-gradient(180deg, ${rgba(scrimArgb, 0.46)} 0%, ${rgba(scrimArgb, 0.2)} 36%, ${rgba(scrimArgb, 0.24)} 68%, ${rgba(scrimArgb, 0.44)} 100%)`
    : `linear-gradient(180deg, ${rgba(scrimArgb, 0.42)} 0%, ${rgba(scrimArgb, 0.18)} 36%, ${rgba(scrimArgb, 0.22)} 68%, ${rgba(scrimArgb, 0.4)} 100%)`;
  return {
    tone,
    seed: hexFromArgb(seedArgb),
    luminance,
    ink: hexFromArgb(scheme.onSurface),
    muted: hexFromArgb(scheme.onSurfaceVariant),
    faint: hexFromArgb(scheme.outline),
    surface: rgba(scheme.surfaceContainer, dark ? 0.8 : 0.84),
    surfaceStrong: rgba(scheme.surfaceContainerHigh, 0.94),
    surfaceSoft: rgba(scheme.surfaceContainerLow, dark ? 0.66 : 0.7),
    border: rgba(scheme.outlineVariant, dark ? 0.55 : 0.7),
    borderStrong: rgba(scheme.outline, dark ? 0.6 : 0.55),
    accent: hexFromArgb(scheme.primary),
    onAccent: hexFromArgb(scheme.onPrimary),
    accentSoft: rgba(scheme.primaryContainer, dark ? 0.88 : 0.92),
    onAccentSoft: hexFromArgb(scheme.onPrimaryContainer),
    glass: rgba(scheme.surfaceContainer, dark ? 0.72 : 0.78),
    dockGlass: rgba(scheme.surfaceContainerHigh, dark ? 0.78 : 0.84),
    scrimGradient,
  };
}

/** 像素数组（ARGB）→ token：MCU 量化取种子色 + 平均亮度定 tone。 */
export function tokensFromPixels(pixels: number[]): WallpaperTokens | null {
  if (!pixels.length) return null;
  let lumSum = 0;
  for (const p of pixels) lumSum += relativeLuminance(redFromArgb(p), greenFromArgb(p), blueFromArgb(p));
  const luminance = lumSum / pixels.length;
  const quantized = QuantizerCelebi.quantize(pixels, 128);
  const seed = Score.score(quantized)[0] ?? pixels[0];
  return deriveTokens(seed, luminance);
}

/** 渐变壁纸：色标按 alpha 加权展开成像素再走同一套 MCU 提取。 */
export function tokensFromGradient(src: string): WallpaperTokens | null {
  const colors = parseGradientColors(src);
  if (!colors.length) return null;
  const pixels: number[] = [];
  for (const c of colors) {
    const weight = Math.max(1, Math.round(c.a * 24));
    const argb = argbFromRgb(c.r, c.g, c.b);
    for (let i = 0; i < weight; i++) pixels.push(argb);
  }
  // 亮度按 alpha 加权（径向光晕色标 alpha 低，不应主导 tone）。
  let lumSum = 0;
  let weightSum = 0;
  for (const c of colors) {
    lumSum += relativeLuminance(c.r, c.g, c.b) * c.a;
    weightSum += c.a;
  }
  const luminance = weightSum > 0 ? lumSum / weightSum : 0;
  const quantized = QuantizerCelebi.quantize(pixels, 128);
  const seed = Score.score(quantized)[0] ?? pixels[0];
  return deriveTokens(seed, luminance);
}

/** 图片下采样到 64×64（居中 cover 裁）取像素分析。 */
export function tokensFromImageSrc(src: string): Promise<WallpaperTokens | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        const scale = Math.max(size / img.width, size / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
        const data = ctx.getImageData(0, 0, size, size).data;
        const pixels: number[] = [];
        for (let i = 0; i < data.length; i += 16) { // 每 4 个像素取 1 个
          if (data[i + 3] < 128) continue;
          pixels.push(argbFromRgb(data[i], data[i + 1], data[i + 2]));
        }
        resolve(tokensFromPixels(pixels));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** 分析一张壁纸；纯白默认返回 null（不启用适配）。defaultImgUrl 是默认樱花图地址。 */
export async function analyzeWallpaper(w: Wallpaper, defaultImgUrl: string): Promise<WallpaperTokens | null> {
  if (isDefaultWhiteWallpaper(w)) return null;
  if (w.kind === 'grad') return tokensFromGradient(w.src);
  return tokensFromImageSrc(w.src === 'default' ? defaultImgUrl : w.src);
}

