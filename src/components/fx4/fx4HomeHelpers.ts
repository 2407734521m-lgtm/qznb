/**
 * fx4 批次1（首页组）纯函数助手：FamilyButton 错落时序 / ScriptCopyBtn 链接拼装与
 * 复制状态机 / LatticeLoader 点阵波纹延迟 / SunMoonToggle 氛围切换。
 * 全部无副作用，供单测与组件共用；减动效只减弱幅度与速度，不停动画。
 */

/* ---------------- FamilyButton（281） ---------------- */

/** 子动作错落弹入延迟（毫秒）：下标越大越晚，步进 48ms；减动效压到 20ms。 */
export function familyStaggerDelayMs(index: number, reduceMotion: boolean): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return i * (reduceMotion ? 20 : 48);
}

/** 收起时子动作退场延迟（毫秒）：从最后一颗开始收，步进 26ms；减动效 12ms。 */
export function familyExitDelayMs(index: number, count: number, reduceMotion: boolean): number {
  const total = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  const fromEnd = Math.max(0, total - 1 - i);
  return fromEnd * (reduceMotion ? 12 : 26);
}

export interface FamilyMotion {
  /** 子动作弹入时长（毫秒） */
  enterMs: number;
  /** 子动作退场时长（毫秒） */
  exitMs: number;
  /** 弹入起始下沉距离（px） */
  risePx: number;
  /** 弹入起始缩放 */
  fromScale: number;
  /** 弹入过冲缩放（回弹峰值） */
  overshootScale: number;
  /** 收起时展开钮回弹缩放峰值 */
  toggleBounceScale: number;
}

/** 家族按钮动效参数：减动效只把幅度与过冲收小、时长缩短，展开/收起照常。 */
export function familyMotion(reduceMotion: boolean): FamilyMotion {
  if (reduceMotion) {
    return { enterMs: 200, exitMs: 120, risePx: 4, fromScale: 0.94, overshootScale: 1.02, toggleBounceScale: 1.03 };
  }
  return { enterMs: 340, exitMs: 180, risePx: 12, fromScale: 0.8, overshootScale: 1.07, toggleBounceScale: 1.08 };
}

/** 收起动画总时长（毫秒）：最后一颗子动作退场结束的时刻，组件据此卸载。 */
export function familyCollapseTotalMs(count: number, reduceMotion: boolean): number {
  const motion = familyMotion(reduceMotion);
  if (count <= 0) return motion.exitMs;
  return motion.exitMs + familyExitDelayMs(0, count, reduceMotion);
}

/* ---------------- ScriptCopyBtn（343） ---------------- */

/**
 * 拼本站链接：origin + pathname + '#/'（站内 HashRouter 入口）。
 * 不硬编码域名；origin 为空时退回相对入口 '#/'，保证复制内容永远可用。
 */
export function buildSiteLink(origin: string, pathname: string): string {
  const cleanOrigin = (origin ?? '').trim().replace(/\/+$/, '');
  let path = (pathname ?? '').trim();
  if (!path.startsWith('/')) path = `/${path}`;
  if (path.length > 1) path = path.replace(/\/+$/, '');
  if (!cleanOrigin) return '#/';
  return `${cleanOrigin}${path === '/' ? '' : path}/#/`;
}

export type CopyState = 'idle' | 'copied' | 'failed';
export type CopyEvent = 'success' | 'fail' | 'reset';

/** 复制状态机：成功→copied、失败→failed、reset 回到 idle；其余组合保持原状态。 */
export function nextCopyState(current: CopyState, event: CopyEvent): CopyState {
  if (event === 'reset') return 'idle';
  if (event === 'success') return 'copied';
  if (event === 'fail') return 'failed';
  return current;
}

/** 复制反馈停留时长（毫秒）：对勾与「已复制」停 2 秒后回弹复位。 */
export const COPY_RESET_MS = 2000;

export interface CopyMotion {
  /** 图标/文案切换回弹时长（毫秒） */
  popMs: number;
  /** 回弹峰值缩放 */
  popScale: number;
}

/** 复制钮动效参数：减动效只收小回弹幅度，不取消反馈动画。 */
export function copyMotion(reduceMotion: boolean): CopyMotion {
  return reduceMotion ? { popMs: 180, popScale: 1.04 } : { popMs: 320, popScale: 1.14 };
}

/* ---------------- LatticeLoader（274） ---------------- */

/** 点阵尺寸夹紧：行列各 3–9，非法值回退默认 5×7。 */
export function latticeGrid(rows: number, cols: number): { rows: number; cols: number } {
  const clamp = (value: number, fallback: number) =>
    Number.isFinite(value) ? Math.min(9, Math.max(3, Math.floor(value))) : fallback;
  return { rows: clamp(rows, 5), cols: clamp(cols, 7) };
}

/**
 * 点阵波纹延迟（毫秒）：以点阵中心为波源，按欧氏距离向外扩散。
 * 中心点延迟 0，越靠边越晚；减动效步进减半，波纹更缓但不停。
 */
export function latticeDelayMs(row: number, col: number, rows: number, cols: number, reduceMotion: boolean): number {
  const grid = latticeGrid(rows, cols);
  const r = Math.min(grid.rows - 1, Math.max(0, Math.floor(row) || 0));
  const c = Math.min(grid.cols - 1, Math.max(0, Math.floor(col) || 0));
  const centerR = (grid.rows - 1) / 2;
  const centerC = (grid.cols - 1) / 2;
  const distance = Math.hypot(r - centerR, c - centerC);
  return Math.round(distance * (reduceMotion ? 45 : 95));
}

export interface LatticeMotion {
  /** 单点呼吸周期（毫秒） */
  durationMs: number;
  /** 呼吸最小缩放 */
  minScale: number;
  /** 呼吸峰值缩放 */
  maxScale: number;
  /** 呼吸最小不透明度 */
  minOpacity: number;
}

/** 点阵动效参数：减动效只收小呼吸幅度并放慢周期，波纹照常流动。 */
export function latticeMotion(reduceMotion: boolean): LatticeMotion {
  return reduceMotion
    ? { durationMs: 2100, minScale: 0.8, maxScale: 1.06, minOpacity: 0.4 }
    : { durationMs: 1450, minScale: 0.5, maxScale: 1.2, minOpacity: 0.22 };
}

/* ---------------- SunMoonToggle（284） ---------------- */

/** 命运笔记页自身氛围：night 深色书体（现状默认）/ day 白昼浅色书体。只影响该页。 */
export type FateAmbience = 'night' | 'day';

/** 氛围切换：夜晚↔白昼互切。 */
export function toggleAmbience(current: FateAmbience): FateAmbience {
  return current === 'night' ? 'day' : 'night';
}

/** 氛围读屏文案。 */
export function ambienceLabel(ambience: FateAmbience): string {
  return ambience === 'night' ? '夜晚氛围' : '白昼氛围';
}

export interface SunMoonMotion {
  /** 滑钮滑动与日月形变时长（毫秒） */
  durationMs: number;
  /** 滑钮横移距离（px） */
  knobShiftPx: number;
  /** 星星闪烁周期（毫秒） */
  twinkleMs: number;
}

/** 日月开关动效参数：减动效只缩短时长、放慢闪烁，形变照常。 */
export function sunMoonMotion(reduceMotion: boolean): SunMoonMotion {
  return reduceMotion
    ? { durationMs: 220, knobShiftPx: 30, twinkleMs: 3200 }
    : { durationMs: 460, knobShiftPx: 30, twinkleMs: 1900 };
}

/** 星星闪烁错峰延迟（毫秒）：按下标错开，避免整排星星同步明暗。 */
export function starTwinkleDelayMs(index: number): number {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return (i * 317) % 1400;
}
