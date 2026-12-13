import { useEffect, type CSSProperties, type HTMLAttributes, ReactNode } from 'react';
import './glass.css';

export type GlassMaterial = 'clear' | 'tinted';

/**
 * GlassCard（原库 GlassCard.vue 的 React 版）。
 *
 * 原库值（见 liquidglass-batch2-spec.md §4）：material='clear' / tint 0.62
 * （暗色 0.64）/ blur 3px / 默认圆角 28px / SHADOW 双层阴影。
 * **原库 GlassCard 里没有倾斜**：唯一动效是 GlassLayer 的 swell（hover/press
 * 膨胀），本组件不加 tilt/rotate/perspective；如站内要加倾斜，另立设计。
 *
 * CSS 近似降档：真 WebGL bezel 折射（refraction 2.15 / bendDepth 0.34 /
 * dispersion 0.32 / rimShine 0.74 / mirror 1.15）不做；保留 28px 圆角、
 * 32% 白 rim 线、saturate 1.5、blur 3px、双层阴影；色散只在 hover 时以
 * rim conic-gradient 微光近似。`live` / `except` 在 CSS 下无快照可拍，
 * 只保留签名、视觉无操作。卡片 `pull: false`（不跟手拖拽）。
 * 注意：卡片 blur 是原库的 3px，不是第一批小件的 16px、也不是强面的 24px。
 *
 * 样式说明：本批 5 个组件的 class 在 glass.css 里不存在（glass.css 只到
 * 第一批 + Carousel 段），且任务要求不动 glass.css，所以本文件把
 * `.glass-card*` 的 CSS 就地写在文件内、挂载时一次性注入
 * `<style id="glass-card-inline-style">`（原库 SlideToConfirm 也有
 * onMounted(installGlassStyles) 的同款做法）。样式与逻辑同文件，
 * 玻璃 token（--glass-card-tint / --glass-card-blur）仍走 CSS 变量。
 */

/** 原库 GlassOptics 里能在纯 CSS 下兑现的子集；其余光学字段（折射/弯折/
 *  色散/rim 镜像等）属真 WebGL 透镜，本批不移植、传了也不生效。 */
export interface GlassCardOptics {
  borderColor?: string;
  borderAlpha?: number;
  borderWidth?: number;
  saturation?: number;
}

export interface GlassCardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  material?: GlassMaterial;
  /** clear 材质覆盖度 0–1，默认 0.62（暗色默认 0.64，由 CSS 处理）。 */
  tint?: number;
  /** 默认 3（px）。 */
  blur?: number;
  /** 逐帧重拍背景：CSS 下无意义，保留签名。 */
  live?: boolean;
  /** hover/press 膨胀（HOVER_SCALE 1.04 / PRESS_SCALE 1.08 的 CSS 近似）。 */
  swell?: boolean;
  /** 折射快照排除选择器：CSS 下无快照，保留签名。 */
  except?: string;
  /** 覆盖 CARD_OPTICS：CSS 下只兑现 borderColor/borderAlpha/borderWidth/saturation。 */
  optics?: GlassCardOptics;
  /**
   * 圆角：原库无此 prop，圆角靠 class 传；React 侧新增，默认 28px。
   * 不要一刀切 26px（第一批值）到本批。class 里已有 rounded-* 时
   * （原库 corners() 口径），class 优先、这里不写内联圆角。
   */
  radius?: number | string;
  children?: ReactNode;
}

const GLASS_CARD_STYLE_ID = 'glass-card-inline-style';
const GLASS_CARD_CSS = `
.glass-card { position: relative; isolation: isolate; border: 1px solid rgb(255 255 255 / .32); background: rgb(255 255 255 / var(--glass-card-tint, 62%)); -webkit-backdrop-filter: blur(var(--glass-card-blur, 3px)) saturate(var(--glass-card-sat, 1.5)); backdrop-filter: blur(var(--glass-card-blur, 3px)) saturate(var(--glass-card-sat, 1.5)); color: #171717; }
.glass-card--tinted { background: transparent; border-color: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; }
.glass-card__shadow { position: absolute; inset: 0; border-radius: inherit; z-index: -2; pointer-events: none; box-shadow: var(--glass-card-shadow, 0 16.5px 36px rgba(0, 0, 0, 0.08), 0 26.4px 55.9px rgba(0, 0, 0, 0.08)); }
.glass-card::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity .3s ease; padding: 1px; background: conic-gradient(from 210deg, transparent 0deg, rgb(255 255 255 / .55) 40deg, transparent 90deg, transparent 180deg, rgb(255 255 255 / .35) 220deg, transparent 270deg); -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); mask-composite: exclude; }
.glass-card:hover::after { opacity: .6; }
.glass-card--swell { transition: transform .25s ease; }
.glass-card--swell:hover { transform: scale(1.04); }
.glass-card--swell:active { transform: scale(1.08); }
@media (prefers-color-scheme: dark) {
  .glass-card { border-color: rgb(255 255 255 / .45); background: rgb(32 35 43 / var(--glass-card-tint-dark, 64%)); color: #fff; }
}
@media (prefers-reduced-motion: reduce) {
  .glass-card--swell { transition: none; }
  .glass-card--swell:hover, .glass-card--swell:active { transform: none; }
  .glass-card::after { display: none; }
}
`;

function ensureGlassCardStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(GLASS_CARD_STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = GLASS_CARD_STYLE_ID;
  el.textContent = GLASS_CARD_CSS;
  document.head.appendChild(el);
}

export default function GlassCard({
  material = 'clear',
  tint,
  blur = 3,
  live = false,
  swell = false,
  except,
  optics,
  radius = 28,
  className,
  style,
  children,
  ...rest
}: GlassCardProps) {
  useEffect(() => {
    ensureGlassCardStyle();
  }, []);

  // 原库 look()：浅色 tint ?? 0.62，暗色 tint ?? 0.64（两个缺省值不同，
  // 以前只写了浅色那一个，暗色缺 --glass-card-tint-dark 会掉回 CSS 的 64%
  // 兜底——显式传 tint 时暗色也该跟传的值走，这里一并写出）。
  const clampedTint = Math.min(1, Math.max(0, tint ?? 0.62));
  const clampedTintDark = Math.min(1, Math.max(0, tint ?? 0.64));
  const clampedBlur = Math.max(0, blur);
  // 原库 corners()：class 里已有 rounded-*（含 !rounded-*）就不补 28px。
  const hasRoundedClass = /(^|\s)!?rounded-/.test(className ?? '');
  const radiusValue = typeof radius === 'number' ? `${radius}px` : radius;
  const classes = [
    'glass-card',
    material === 'tinted' ? 'glass-card--tinted' : '',
    swell ? 'glass-card--swell' : '',
    className ?? '',
  ].filter(Boolean).join(' ');
  const borderColor = optics?.borderColor
    ? optics.borderAlpha === undefined
      ? optics.borderColor
      : `color-mix(in srgb, ${optics.borderColor} ${Math.round(Math.min(1, Math.max(0, optics.borderAlpha)) * 100)}%, transparent)`
    : undefined;
  return (
    <div
      className={classes}
      data-glass-material={material}
      data-glass-live={live ? 'true' : undefined}
      data-glass-except={except}
      style={{
        '--glass-card-tint': `${Math.round(clampedTint * 100)}%`,
        '--glass-card-tint-dark': `${Math.round(clampedTintDark * 100)}%`,
        '--glass-card-blur': `${clampedBlur}px`,
        '--glass-card-sat': optics?.saturation === undefined ? undefined : String(optics.saturation),
        borderColor,
        borderWidth: optics?.borderWidth === undefined ? undefined : `${optics.borderWidth}px`,
        // class 自带 rounded-* 时不写内联圆角（原库 corners() 口径）。
        borderRadius: hasRoundedClass ? undefined : radiusValue,
        ...style,
      } as CSSProperties}
      {...rest}
    >
      <span className="glass-card__shadow" aria-hidden="true" />
      {children}
    </div>
  );
}
