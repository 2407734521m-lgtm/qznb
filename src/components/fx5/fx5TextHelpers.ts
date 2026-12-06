import { splitGraphemes } from '../fx4/fx4TextHelpers';

/**
 * fx5 高级文字组纯函数助手：455 KineticTypography 动感排版 /
 * 465 TextMorphPro 文字变形 Pro。全部无副作用，供单测与组件共用。
 * 拆字复用 fx4 的 splitGraphemes（字素簇口径，emoji/组合字不拆散）；
 * 减动效只减弱幅度与速度，不停动画（全动态口径）。
 */

export function clampFx5(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clamp01Fx5(value: number): number {
  return clampFx5(value, 0, 1);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function safeCount(count: number): number {
  return Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
}

function safeIndex(index: number): number {
  return Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
}

/** 按字素簇拆分并封顶字数（防长句逐字 span 爆炸）；封顶默认 24。 */
export function capGraphemes(text: string, max = 24): string[] {
  const cap = Math.max(0, Math.floor(max) || 0);
  return splitGraphemes(text ?? '').slice(0, cap);
}

/* ---------------- 455 KineticTypography 动感排版 ---------------- */

export const KINETIC_MAX_CHARS = 24;
export const KINETIC_SCALEX_MIN = 0.92;
export const KINETIC_SCALEX_MAX = 1.12;
export const KINETIC_SKEW_MAX_DEG = 6;

/** 滚动进度归一化：scrollY / 一屏高，夹紧 0..1（滚过一屏后不再加大幅度）。 */
export function kineticScrollProgress(scrollY: number, viewportHeight: number): number {
  const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 1;
  const y = Number.isFinite(scrollY) ? Math.max(0, scrollY) : 0;
  return clamp01Fx5(y / vh);
}

/**
 * 波浪幅度（0..1）：静止时有缓慢呼吸波（基础幅度），滚动进度越大波幅越大；
 * 减动效基础与滚动加成同时收小，但波浪不停。
 */
export function kineticAmplitude(scroll01: number, reduceMotion: boolean): number {
  const scroll = clamp01Fx5(scroll01);
  const base = reduceMotion ? 0.3 : 0.55;
  const boost = scroll * (reduceMotion ? 0.25 : 0.45);
  return clamp01Fx5(base + boost);
}

export interface KineticCharState {
  /** 字宽拉伸，封顶 [0.92, 1.12] */
  scaleX: number;
  /** 纵向微缩放，与 scaleX 耦合模拟字重感（拉宽时略增高增重） */
  scaleY: number;
  /** 倾斜角（度），封顶 ±6 */
  skewDeg: number;
  /** 纵向浮动（px，负为上浮） */
  translateYPx: number;
  /** 透明度微呼吸，[0.9, 1] */
  opacity: number;
}

export interface KineticWaveInput {
  index: number;
  count: number;
  timeMs: number;
  /** kineticAmplitude 的结果 0..1 */
  amplitude: number;
  /** 指针横向位置 0..1（相对标语行宽），无指针时传 0.5 */
  pointer01: number;
  pointerActive: boolean;
  reduceMotion: boolean;
}

/**
 * 第 index 个字的动感排版状态：行波沿字序传播（相位随下标与时间推进），
 * scaleX 由波的正弦驱动、skew 由余弦驱动（拉伸与倾斜错相，波峰处最宽、
 * 过零处最斜）；指针附近的字幅度局部增强（高斯衰减）。
 * 全部输出经封顶夹紧，非法输入回落到安全值。
 */
export function kineticCharWave(input: KineticWaveInput): KineticCharState {
  const index = safeIndex(input.index);
  const count = Math.max(1, safeCount(input.count));
  const timeMs = Number.isFinite(input.timeMs) ? Math.max(0, input.timeMs) : 0;
  const baseAmp = clamp01Fx5(input.amplitude);

  let amp = baseAmp;
  if (input.pointerActive) {
    const center = count <= 1 ? 0.5 : index / (count - 1);
    const pointer = clamp01Fx5(input.pointer01);
    const dist = Math.abs(center - pointer);
    const sigma = 0.18;
    const proximity = Math.exp(-(dist * dist) / (2 * sigma * sigma));
    amp = clamp01Fx5(baseAmp * (1 + proximity * 0.55));
  }

  const speed = input.reduceMotion ? 0.0011 : 0.0022;
  const phase = index * 0.62 - timeMs * speed;
  const wave = Math.sin(phase);
  const tilt = Math.cos(phase);

  const scaleX = clampFx5(1 + wave * 0.11 * amp, KINETIC_SCALEX_MIN, KINETIC_SCALEX_MAX);
  const scaleY = clampFx5(
    1 + Math.max(0, wave) * 0.05 * amp - Math.max(0, -wave) * 0.02 * amp,
    0.96,
    1.06,
  );
  const skewDeg = clampFx5(tilt * KINETIC_SKEW_MAX_DEG * amp, -KINETIC_SKEW_MAX_DEG, KINETIC_SKEW_MAX_DEG);
  const translateYPx = -wave * 1.5 * amp;
  const opacity = clampFx5(0.94 + 0.06 * ((wave + 1) / 2), 0.9, 1);

  return {
    scaleX: round3(scaleX),
    scaleY: round3(scaleY),
    skewDeg: round3(skewDeg),
    translateYPx: round3(translateYPx),
    opacity: round3(opacity),
  };
}

/** 把动感状态拼成 transform 字符串（只动 transform，配合 opacity 直写 DOM）。 */
export function kineticTransformString(state: KineticCharState): string {
  return `translateY(${state.translateYPx}px) skewX(${state.skewDeg}deg) scale(${state.scaleX}, ${state.scaleY})`;
}

/* ---------------- 465 TextMorphPro 文字变形 Pro ---------------- */

export const MORPH_MAX_CHARS = 32;
/** 每句停留时长（毫秒） */
export const MORPH_HOLD_MS = 4000;
/** 逐字错峰延迟封顶（毫秒），长句尾部不拖尾 */
export const MORPH_DELAY_CAP_MS = 620;

export type MorphPhase = 'enter' | 'hold' | 'exit';

/** 逐字错峰步进（毫秒）：减动效压短，整句更快完成变形。 */
export function morphStaggerMs(reduceMotion: boolean): number {
  return reduceMotion ? 14 : 26;
}

/** 第 index 个字的变形延迟（毫秒）= 步进 × 下标，封顶。 */
export function morphCharDelayMs(index: number, reduceMotion: boolean): number {
  return Math.min(safeIndex(index) * morphStaggerMs(reduceMotion), MORPH_DELAY_CAP_MS);
}

/** 单字变形时长（毫秒）：入场（展开显形）略长于退场（收缩消散）。 */
export function morphCharDurationMs(phase: 'enter' | 'exit', reduceMotion: boolean): number {
  if (phase === 'enter') return reduceMotion ? 280 : 520;
  return reduceMotion ? 220 : 380;
}

/** 整句变形总时长（毫秒）：最后一字完成变形的时刻。 */
export function morphTotalMs(count: number, phase: 'enter' | 'exit', reduceMotion: boolean): number {
  const total = safeCount(count);
  const lastDelay = total > 0 ? morphCharDelayMs(total - 1, reduceMotion) : 0;
  return lastDelay + morphCharDurationMs(phase, reduceMotion);
}

/** 阶段时长（毫秒）：停留固定 4s；入场/退场按整句变形总时长。 */
export function morphPhaseDurationMs(phase: MorphPhase, count: number, reduceMotion: boolean): number {
  if (phase === 'hold') return MORPH_HOLD_MS;
  return morphTotalMs(count, phase, reduceMotion);
}

/** 轮换下一句下标（环绕）；空列表回 0。 */
export function nextMorphIndex(index: number, length: number): number {
  const len = safeCount(length);
  if (len <= 0) return 0;
  return (safeIndex(index) + 1) % len;
}

function easeInOutCubic(t: number): number {
  const x = clamp01Fx5(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export interface MorphCharState {
  opacity: number;
  scaleX: number;
  scaleY: number;
  blurPx: number;
  translateYPx: number;
}

/**
 * 第 index 个字在整句变形进度 progress01（0..1，相对 morphTotalMs）下的状态。
 * 入场：从收缩+模糊+下沉展开显形，中途 scaleX 冲过 1 形成字形拉伸的 morph 感；
 * 退场：先横向拉伸再收缩模糊消散。减动效时模糊/拉伸/位移收小，变形照常。
 */
export function morphCharState(
  progress01: number,
  index: number,
  count: number,
  phase: 'enter' | 'exit',
  reduceMotion: boolean,
): MorphCharState {
  const total = morphTotalMs(count, phase, reduceMotion);
  const elapsed = clamp01Fx5(progress01) * total;
  const delay = morphCharDelayMs(index, reduceMotion);
  const duration = morphCharDurationMs(phase, reduceMotion);
  const local = clamp01Fx5((elapsed - delay) / duration);
  const eased = easeInOutCubic(local);
  const stretch = Math.sin(local * Math.PI); // 中间态峰值，两端为 0
  const stretchGain = reduceMotion ? 0.4 : 1;

  if (phase === 'enter') {
    return {
      opacity: round3(clamp01Fx5(local * 1.5)),
      scaleX: round3(clampFx5(lerp(0.55, 1, eased) + stretch * 0.16 * stretchGain, 0.4, 1.3)),
      scaleY: round3(clampFx5(lerp(0.7, 1, eased) - stretch * 0.05 * stretchGain, 0.55, 1.15)),
      blurPx: round3(clampFx5((1 - eased) * (reduceMotion ? 2 : 7), 0, 8)),
      translateYPx: round3((1 - eased) * (reduceMotion ? 2 : 6)),
    };
  }
  return {
    opacity: round3(clamp01Fx5(1 - local * 1.4)),
    scaleX: round3(clampFx5(lerp(1, 0.5, eased) + stretch * 0.14 * stretchGain, 0.4, 1.3)),
    scaleY: round3(clampFx5(lerp(1, 0.72, eased), 0.55, 1.15)),
    blurPx: round3(clampFx5(eased * (reduceMotion ? 2 : 6), 0, 8)),
    translateYPx: round3(-eased * (reduceMotion ? 1 : 4)),
  };
}

/** 静止（停留）状态：恒等变换、无模糊，供停留阶段一次性落定。 */
export const MORPH_REST_STATE: MorphCharState = {
  opacity: 1,
  scaleX: 1,
  scaleY: 1,
  blurPx: 0,
  translateYPx: 0,
};

/** 把变形状态拼成 transform 字符串（filter blur 由组件单独直写）。 */
export function morphTransformString(state: MorphCharState): string {
  return `translateY(${state.translateYPx}px) scale(${state.scaleX}, ${state.scaleY})`;
}
