// 换壁纸 Material You 适配的轻量部分：token 类型、缓存与应用。
// 分析（material-color-utilities 量化/生成配色）在 wallpaperMaterial.ts，
// 只在换壁纸且缓存未命中时动态加载，不进首屏包。本文件无第三方依赖。
import type { Wallpaper } from './wallpaper';

export type WallpaperTone = 'light' | 'dark';

export interface WallpaperTokens {
  tone: WallpaperTone;
  /** 种子色（壁纸代表色），仅作记录/调试 */
  seed: string;
  /** 平均相对亮度 0..1 */
  luminance: number;
  ink: string;
  muted: string;
  faint: string;
  /** 卡片表面：带壁纸色调的半透明 */
  surface: string;
  surfaceStrong: string;
  surfaceSoft: string;
  border: string;
  borderStrong: string;
  accent: string;
  onAccent: string;
  accentSoft: string;
  onAccentSoft: string;
  /** 顶栏/Dock 玻璃底色 */
  glass: string;
  dockGlass: string;
  /** 自动遮罩渐变（完整 background 值），保证标题压图对比度 */
  scrimGradient: string;
}

const CACHE_KEY = 'ca_wallpaper_material_v1';

/** 纯白默认壁纸：不启用适配，保持原样。 */
export function isDefaultWhiteWallpaper(w: Wallpaper): boolean {
  return w.kind === 'grad' && /^#(?:fff|ffffff)$/i.test(w.src.trim());
}

/** 壁纸内容哈希（FNV-1a），作分析缓存键。dataURL 较长但只在换壁纸时算一次。 */
export function hashWallpaper(w: Wallpaper): string {
  const s = `${w.kind}:${w.src}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + ':' + s.length;
}

export interface RgbaColor { r: number; g: number; b: number; a: number }

/** 从渐变串解析色标（hex / rgb / rgba），transparent 跳过。 */
export function parseGradientColors(src: string): RgbaColor[] {
  const colors: RgbaColor[] = [];
  const re = /#([0-9a-f]{3,8})\b|rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    if (m[1]) {
      let hex = m[1];
      if (hex.length === 3 || hex.length === 4) hex = hex.split('').map((c) => c + c).join('');
      if (hex.length !== 6 && hex.length !== 8) continue;
      colors.push({
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
      });
    } else {
      let a = 1;
      if (m[5] !== undefined) a = m[5].endsWith('%') ? parseFloat(m[5]) / 100 : parseFloat(m[5]);
      colors.push({ r: +m[2], g: +m[3], b: +m[4], a: Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1 });
    }
  }
  return colors.filter((c) => c.a > 0.02);
}

/** WCAG 相对亮度 0..1。 */
export function relativeLuminance(r: number, g: number, b: number): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * 由平均亮度定 tone。阈值取 0.32：低于它白字 + 深遮罩更稳，
 * 高于它深字 + 浅遮罩更稳；中间地带靠 scrim 拉开对比。
 */
export function toneFromLuminance(luminance: number): WallpaperTone {
  return luminance < 0.32 ? 'dark' : 'light';
}

/** 按 tone 给 blur/dark 智能默认值（仅选新壁纸且用户没手动调过时套用）。 */
export function smartDefaults(tone: WallpaperTone, kind: Wallpaper['kind']): { blur: number; dark: number } {
  if (kind === 'grad') return { blur: 0, dark: 0 }; // 渐变本身平滑，靠 scrim 保证对比
  // 照片：轻模糊压细节；暗度交给 scrim，手动暗度默认低，免得图发灰。
  return tone === 'dark' ? { blur: 6, dark: 10 } : { blur: 8, dark: 0 };
}

// ---- 缓存与应用 ----

interface CachedMaterial { hash: string; tokens: WallpaperTokens }

export function readCachedTokens(w: Wallpaper): WallpaperTokens | null {
  if (isDefaultWhiteWallpaper(w)) return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const cached = JSON.parse(raw) as CachedMaterial;
    return cached.hash === hashWallpaper(w) ? cached.tokens : null;
  } catch {
    return null;
  }
}

export function storeCachedTokens(w: Wallpaper, tokens: WallpaperTokens) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ hash: hashWallpaper(w), tokens } satisfies CachedMaterial));
  } catch { /* storage unavailable */ }
}

const VAR_MAP: Array<[string, (t: WallpaperTokens) => string]> = [
  ['--wp-ink', (t) => t.ink],
  ['--wp-muted', (t) => t.muted],
  ['--wp-faint', (t) => t.faint],
  ['--wp-surface', (t) => t.surface],
  ['--wp-surface-strong', (t) => t.surfaceStrong],
  ['--wp-surface-soft', (t) => t.surfaceSoft],
  ['--wp-border', (t) => t.border],
  ['--wp-border-strong', (t) => t.borderStrong],
  ['--wp-accent', (t) => t.accent],
  ['--wp-on-accent', (t) => t.onAccent],
  ['--wp-accent-soft', (t) => t.accentSoft],
  ['--wp-on-accent-soft', (t) => t.onAccentSoft],
  ['--wp-glass', (t) => t.glass],
  ['--wp-dock-glass', (t) => t.dockGlass],
  ['--wp-scrim-gradient', (t) => t.scrimGradient],
];

/** 把 token 写到 documentElement；null 清除（回纯白默认原样）。 */
export function applyWallpaperMaterial(tokens: WallpaperTokens | null) {
  const root = document.documentElement;
  if (!tokens) {
    root.removeAttribute('data-wallpaper-active');
    root.removeAttribute('data-wallpaper-tone');
    for (const [name] of VAR_MAP) root.style.removeProperty(name);
    return;
  }
  root.setAttribute('data-wallpaper-active', '1');
  root.setAttribute('data-wallpaper-tone', tokens.tone);
  for (const [name, get] of VAR_MAP) root.style.setProperty(name, get(tokens));
}
