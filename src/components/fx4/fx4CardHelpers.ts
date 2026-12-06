/**
 * fx4 批次1 卡片组纯函数助手：AnimatedSubscribeButton（280）/ TearTicket（312）/
 * FolderFloat（314）/ FlipCard（270）。
 * 全部无副作用，供单测与组件共用。只算数值与文案，不碰 DOM / 数据请求。
 * 减弱动效口径与 fx3 一致：只减弱幅度与速度，不整卡静止。
 */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/* ---------- 280 AnimatedSubscribeButton 订阅按钮 ---------- */

export type SubscribePhase = 'idle' | 'busy' | 'joined';

/** 按钮形态由页面既有状态推导：处理中优先，其次已报名，否则未报名。 */
export function subscribePhase(joined: boolean, busy: boolean): SubscribePhase {
  if (busy) return 'busy';
  return joined ? 'joined' : 'idle';
}

/** 铃铛摆动最大角度（度）；减弱动效时收小但仍摆。 */
export const SUBSCRIBE_BELL_SWING_DEG = 18;
export const SUBSCRIBE_BELL_SWING_REDUCED_DEG = 6;

/**
 * 铃铛一次摆动的角度：progress 为摆动进度 0..1，
 * 阻尼正弦 sin(p·3π)·(1-p)·amp，起止都回 0，中间衰减摆三次。
 */
export function bellSwingDeg(progress: number, reduced = false): number {
  const amp = reduced ? SUBSCRIBE_BELL_SWING_REDUCED_DEG : SUBSCRIBE_BELL_SWING_DEG;
  const p = clamp01(progress);
  return Math.sin(p * Math.PI * 3) * (1 - p) * amp;
}

/** 按压缩放；减弱动效时幅度减半。 */
export function subscribePressScale(pressed: boolean, reduced = false): number {
  if (!pressed) return 1;
  return reduced ? 0.985 : 0.96;
}

/** 主文案：与页面原有按钮文案一致（报名参加 / 处理中… / 已报名）。 */
export function subscribeLabel(phase: SubscribePhase): string {
  if (phase === 'busy') return '处理中…';
  if (phase === 'joined') return '已报名';
  return '报名参加';
}

/** 无障碍名：已报名态要说清点按是取消报名（原有确认弹窗逻辑不变）。 */
export function subscribeAriaLabel(phase: SubscribePhase, checkedIn = false): string {
  if (phase === 'busy') return '正在处理报名，请稍候';
  if (phase === 'joined') return checkedIn ? '已报名并已签到，点按取消报名' : '已报名，点按取消报名';
  return '报名参加这个活动';
}

/* ---------- 312 TearTicket 撕票 ---------- */

/** 拖动进度达到此比例松手即完成撕开。 */
export const TEAR_COMPLETE_THRESHOLD = 0.45;
/** 快速甩动的完成速度（px/ms）：进度未达阈值但甩得够快也完成。 */
export const TEAR_FLICK_VELOCITY_PX_PER_MS = 0.55;
/** 票根撕开时最大转角（度）；减弱动效时收小。 */
export const TEAR_STUB_ROTATE_DEG = 7;
export const TEAR_STUB_ROTATE_REDUCED_DEG = 2.5;

/** 由横向拖动距离推撕开进度：dx/trackWidth 夹进 0..1，轨道宽度非法回 0。 */
export function tearProgressFromDrag(dxPx: number, trackWidthPx: number): number {
  if (!Number.isFinite(dxPx) || !Number.isFinite(trackWidthPx) || trackWidthPx <= 0) return 0;
  return clamp01(dxPx / trackWidthPx);
}

/** 松手是否完成撕开：进度过阈值，或向右甩动速度够快且已有可见进度。 */
export function shouldCompleteTear(progress: number, velocityPxPerMs = 0): boolean {
  const p = clamp01(progress);
  if (p >= TEAR_COMPLETE_THRESHOLD) return true;
  return p > 0.08 && Number.isFinite(velocityPxPerMs) && velocityPxPerMs >= TEAR_FLICK_VELOCITY_PX_PER_MS;
}

/**
 * 票根随进度的位移：横移按自身宽度百分比走（100% 时完全离场）、
 * 转角线性放大、后半程淡出。只回 transform/opacity 的数值。
 */
export function tearStubMotion(progress: number, reduced = false): {
  translateXPct: number;
  rotateDeg: number;
  opacity: number;
} {
  const p = clamp01(progress);
  const maxRotate = reduced ? TEAR_STUB_ROTATE_REDUCED_DEG : TEAR_STUB_ROTATE_DEG;
  return {
    translateXPct: p * 115,
    rotateDeg: p * maxRotate,
    opacity: p >= 1 ? 0 : p <= 0.55 ? 1 : clamp01(1 - (p - 0.55) / 0.45),
  };
}

/** 票内详情的显现进度：撕开前 15% 不露，之后平滑显现到全显。 */
export function tearDetailOpacity(progress: number): number {
  const p = clamp01(progress);
  return clamp01((p - 0.15) / 0.6);
}

/** 票面状态文案：签到优先于结束（已签到的票活动结束后仍标已签到）。 */
export function ticketStatusLabel(checkedIn: boolean, ended: boolean): string {
  if (checkedIn) return '已签到';
  if (ended) return '已结束';
  return '已报名';
}

/** 票面字段兜底：空值显示占位文案，不留空白。 */
export function ticketFieldLabel(value: string | null | undefined, fallback: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || fallback;
}

/* ---------- 314 FolderFloat 浮动文件夹 ---------- */

/** 浮动幅度（px）；减弱动效时收小但仍浮。 */
export const FOLDER_FLOAT_AMP_PX = 4;
export const FOLDER_FLOAT_AMP_REDUCED_PX = 1.5;
/** 入场 stagger 上限（ms），与相册页原有 0.05s 步进、0.4s 封顶一致。 */
export const FOLDER_ENTRANCE_MAX_DELAY_MS = 400;

function finiteIndex(index: number): number {
  return Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
}

/** 入场延迟：每张 +50ms，封顶 400ms（沿用相册页原有节奏）。 */
export function folderEntranceDelayMs(index: number): number {
  return Math.min(finiteIndex(index) * 50, FOLDER_ENTRANCE_MAX_DELAY_MS);
}

/** 浮动循环相位延迟：按下标错开，避免整屏同起同落。 */
export function folderFloatDelayMs(index: number): number {
  return (finiteIndex(index) % 6) * 140;
}

/** 浮动循环周期：按下标微调去同步；减弱动效时放慢 1.4 倍。 */
export function folderFloatDurationMs(index: number, reduced = false): number {
  const base = 3600 + (finiteIndex(index) % 4) * 350;
  return reduced ? Math.round(base * 1.4) : base;
}

/** 浮动幅度（px）。 */
export function folderFloatAmplitudePx(reduced = false): number {
  return reduced ? FOLDER_FLOAT_AMP_REDUCED_PX : FOLDER_FLOAT_AMP_PX;
}

/** 点按微弹缩放；减弱动效时幅度减半。 */
export function folderPressScale(pressed: boolean, reduced = false): number {
  if (!pressed) return 1;
  return reduced ? 0.99 : 0.97;
}

/* ---------- 270 FlipCard 翻卡 ---------- */

/** 翻面时长（ms）；减弱动效时加快但仍完整翻面（背面要读字，不能只翻一半）。 */
export const FLIP_DURATION_MS = 560;
export const FLIP_DURATION_REDUCED_MS = 320;
/** 背面取简介时的最大字数，超长截断加省略号，避免大字溢出卡面。 */
export const FLIP_BACK_BIO_MAX_CHARS = 60;

/** 内层 rotateY 角度：正面 0、背面 180。 */
export function flipRotateYDeg(flipped: boolean): number {
  return flipped ? 180 : 0;
}

/** 翻面时长（ms）。 */
export function flipDurationMs(reduced = false): number {
  return reduced ? FLIP_DURATION_REDUCED_MS : FLIP_DURATION_MS;
}

/** 某面在当前翻面状态下是否应对辅助技术隐藏。 */
export function flipFaceAriaHidden(flipped: boolean, face: 'front' | 'back'): boolean {
  return face === 'front' ? flipped : !flipped;
}

export type FlipBackSource = 'signature' | 'bio' | 'fallback';

/**
 * 背面大字取材：个性签名优先，其次简介（截断），都没有时用成员名兜底。
 * 只用页面已加载的资料，不新增请求。
 */
export function flipBackText(
  signature: string | null | undefined,
  bio: string | null | undefined,
  name: string,
): { text: string; source: FlipBackSource } {
  const sig = typeof signature === 'string' ? signature.trim() : '';
  if (sig) return { text: sig, source: 'signature' };
  const intro = typeof bio === 'string' ? bio.trim() : '';
  if (intro) {
    const text = intro.length > FLIP_BACK_BIO_MAX_CHARS
      ? `${intro.slice(0, FLIP_BACK_BIO_MAX_CHARS)}…`
      : intro;
    return { text, source: 'bio' };
  }
  const displayName = name.trim() || '这位同学';
  return { text: `${displayName} 的资料卡`, source: 'fallback' };
}

/** 卡面操作提示文案：按当前面与背面取材说清点按会看到什么。 */
export function flipHintLabel(flipped: boolean, source: FlipBackSource): string {
  if (flipped) return '点按翻回资料';
  if (source === 'signature') return '点按翻面 · 看个性签名';
  if (source === 'bio') return '点按翻面 · 看简介';
  return '点按翻面';
}
