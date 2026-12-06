// fx4 批次3（258 HeroVideoDialog / 263 TextRevealCard / 264 GlareCard）纯函数与共享参数。
// 动画只动 transform / opacity / filter；reduced-motion 只减弱幅度，不停用、不整卡静止。

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/* ---------------- 258 HeroVideoDialog 视频弹窗 ---------------- */

/** 视频入口是否出现：与改造前一致，只有拿到可播放 URL 才显示入口（无视频成员零变化）。 */
export function shouldShowVideoEntry(videoUrl: string | null | undefined): boolean {
  return typeof videoUrl === 'string' && videoUrl.trim().length > 0;
}

export interface HeroVideoLabels {
  /** 封面触发按钮的无障碍名 */
  trigger: string;
  /** 弹窗 aria-label */
  dialog: string;
  /** 封面上的可见小字 */
  coverHint: string;
}

/** 258 文案：名字为空时回落「这位同学」，不出现空名。 */
export function heroVideoLabels(memberName: string): HeroVideoLabels {
  const name = memberName.trim() || '这位同学';
  return {
    trigger: `播放${name}的自我介绍视频`,
    dialog: `${name}的自我介绍视频`,
    coverHint: '自我介绍视频 · 点按播放',
  };
}

export interface HeroCoverMotion {
  /** 悬停时封面轻放大倍数 */
  hoverScale: number;
  /** 按压时封面回缩倍数 */
  pressScale: number;
  /** 播放徽章呼吸脉冲的峰值倍数 */
  badgePulseScale: number;
  /** 封面过渡时长（秒） */
  durationS: number;
}

/** 258 封面手感：reduced-motion 时幅度减弱但仍有按压反馈，不静止。 */
export function heroCoverMotion(reduceMotion: boolean): HeroCoverMotion {
  return reduceMotion
    ? { hoverScale: 1.005, pressScale: 0.99, badgePulseScale: 1.04, durationS: 0.18 }
    : { hoverScale: 1.015, pressScale: 0.975, badgePulseScale: 1.12, durationS: 0.28 };
}

/** 258 封面与弹窗视频统一 16:9 画幅（与成员视频常见横屏一致，竖屏视频由 object-fit 兜底）。 */
export const HERO_VIDEO_ASPECT_RATIO = '16 / 9';

/* ---------------- 263 TextRevealCard 显字卡 ---------------- */

/**
 * 逐字拆分：按 Unicode 码点拆（Array.from），中文逐字、空格与换行原样保留，
 * 配合 white-space: pre-wrap 呈现。组合 emoji（ZWJ 序列）会被拆开，属可接受的呈现层取舍。
 */
export function splitRevealChars(text: string): string[] {
  return Array.from(text);
}

/** 263 显字总时长上限（毫秒）：长文也封顶，避免等太久；reduced-motion 更短但仍逐字。 */
export const REVEAL_TOTAL_MAX_MS = 1400;
export const REVEAL_TOTAL_MAX_REDUCED_MS = 800;
export const REVEAL_TOTAL_MIN_MS = 240;

/** 263 显字总时长：按字数线性增长并钳制在 [MIN, MAX]。 */
export function revealTotalMs(charCount: number, reduceMotion: boolean): number {
  const count = Math.max(0, Math.round(finite(charCount, 0)));
  const perChar = reduceMotion ? 6 : 14;
  const max = reduceMotion ? REVEAL_TOTAL_MAX_REDUCED_MS : REVEAL_TOTAL_MAX_MS;
  return Math.round(clamp(count * perChar, REVEAL_TOTAL_MIN_MS, max));
}

/**
 * 263 单字延迟：显字时从左到右逐字亮起；收回时反向逐字熄灭（最后一字先收）。
 * index / count 异常时钳制，永不产生负延迟或 NaN。
 */
export function revealCharDelayMs(
  index: number,
  charCount: number,
  reduceMotion: boolean,
  revealed: boolean,
): number {
  const count = Math.max(1, Math.round(finite(charCount, 1)));
  const i = clamp(Math.round(finite(index, 0)), 0, count - 1);
  const order = revealed ? i : count - 1 - i;
  if (count === 1) return 0;
  const total = revealTotalMs(count, reduceMotion);
  return Math.round((order / (count - 1)) * total);
}

export interface RevealCharMotion {
  /** 未显字时整段容器的模糊半径（px，单层 filter，不逐字挂 filter 省性能） */
  blurFromPx: number;
  /** 未显字时单字不透明度（留一点影子让人知道有字） */
  opacityFrom: number;
  /** 未显字时单字下沉位移（px） */
  yFromPx: number;
  /** 单字自身过渡时长（毫秒） */
  charDurationMs: number;
}

/** 263 单字动效参数：reduced-motion 时模糊更浅、位移更小、节奏更快，但仍逐字显现。 */
export function revealCharMotion(reduceMotion: boolean): RevealCharMotion {
  return reduceMotion
    ? { blurFromPx: 3, opacityFrom: 0.3, yFromPx: 1, charDurationMs: 160 }
    : { blurFromPx: 6, opacityFrom: 0.16, yFromPx: 3, charDurationMs: 320 };
}

/** 263 容器当前模糊半径：已显字为 0，未显字取参数值。 */
export function revealContainerBlurPx(revealed: boolean, reduceMotion: boolean): number {
  return revealed ? 0 : revealCharMotion(reduceMotion).blurFromPx;
}

/** 263 可见提示小字。 */
export function revealToggleHint(revealed: boolean): string {
  return revealed ? '点按收起' : '点按显字';
}

/** 263 状态说明（拼进 aria-label，读屏用户知道当前状态与下一步动作）。 */
export function revealStateLabel(revealed: boolean): string {
  return revealed ? '已显字，点按收起' : '未显字，点按逐字显现全文';
}

/**
 * 263 按钮无障碍名：始终包含全文，显字只是视觉呈现层，读屏与键盘用户随时可达全文。
 * 正文为空时回落占位名，不产生空标签。
 */
export function revealAriaLabel(text: string, revealed: boolean): string {
  const body = text.trim() || '表白内容';
  return `${body}。${revealStateLabel(revealed)}`;
}

/* ---------------- 264 GlareCard 眩光卡 ---------------- */

export interface GlarePoint {
  /** 横向归一化位置 0..1 */
  x: number;
  /** 纵向归一化位置 0..1 */
  y: number;
}

export interface GlareRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 264 指针位置归一化：钳制到 0..1；矩形无效时回落中心，永不 NaN。 */
export function glareFromPointer(clientX: number, clientY: number, rect: GlareRect): GlarePoint {
  const w = finite(rect.width, 0);
  const h = finite(rect.height, 0);
  if (w <= 0 || h <= 0) return { x: 0.5, y: 0.5 };
  return {
    x: clamp((finite(clientX, rect.left) - finite(rect.left, 0)) / w, 0, 1),
    y: clamp((finite(clientY, rect.top) - finite(rect.top, 0)) / h, 0, 1),
  };
}

/** 264 眩光峰值不透明度：柔和扫过，不盖文字；reduced-motion 更淡但仍可见。 */
export function glarePeakOpacity(reduceMotion: boolean): number {
  return reduceMotion ? 0.16 : 0.3;
}

/** 264 眩光带倾角（度）：斜扫而非正扫；reduced-motion 倾角更小。 */
export function glareBandRotateDeg(reduceMotion: boolean): number {
  return reduceMotion ? -10 : -18;
}

export interface GlareBandState {
  /** 眩光带横向偏移（px，相对卡片中心；正为右移） */
  offsetXPx: number;
  /** 眩光带当前不透明度 */
  opacity: number;
  /** 眩光带倾角（度） */
  rotateDeg: number;
}

/**
 * 264 鼠标跟随态：眩光带中心随指针横向位置平移（行程为卡宽的 1.2 倍，保证能扫出卡面），
 * 不透明度在卡面中部最强、靠边渐弱。只产出 transform/opacity 数值。
 */
export function glareBandFromPointer(point: GlarePoint, cardWidthPx: number, reduceMotion: boolean): GlareBandState {
  const w = Math.max(0, finite(cardWidthPx, 0));
  const x = clamp(finite(point.x, 0.5), 0, 1);
  const peak = glarePeakOpacity(reduceMotion);
  const edgeFade = 1 - Math.abs(x - 0.5) * 0.9;
  return {
    offsetXPx: Math.round((x - 0.5) * w * 1.2),
    opacity: Math.round(peak * clamp(edgeFade, 0.35, 1) * 1000) / 1000,
    rotateDeg: glareBandRotateDeg(reduceMotion),
  };
}

export interface GlareSweepMotion {
  /** 扫过起点偏移（px，相对卡片中心） */
  fromXPx: number;
  /** 扫过终点偏移（px） */
  toXPx: number;
  /** 扫过时长（秒） */
  durationS: number;
  /** 扫过峰值不透明度 */
  peakOpacity: number;
  /** 眩光带倾角（度） */
  rotateDeg: number;
}

/** 264 触屏点按扫过：一次从左扫到右；reduced-motion 行程更短、更慢、更淡，但仍扫过。 */
export function glareSweepMotion(cardWidthPx: number, reduceMotion: boolean): GlareSweepMotion {
  const w = Math.max(0, finite(cardWidthPx, 0));
  const travel = reduceMotion ? 0.62 : 0.95;
  return {
    fromXPx: Math.round(-w * travel),
    toXPx: Math.round(w * travel),
    durationS: reduceMotion ? 0.95 : 0.7,
    peakOpacity: glarePeakOpacity(reduceMotion),
    rotateDeg: glareBandRotateDeg(reduceMotion),
  };
}

/**
 * 264 是否走「点按扫过」模式：粗指针（触屏/笔）点按扫一次；
 * 细指针（鼠标）走跟随模式，不触发扫过。离屏时一律不跑。
 */
export function shouldRunGlareSweep(pointerType: string, inView: boolean): boolean {
  if (!inView) return false;
  return pointerType === 'touch' || pointerType === 'pen';
}
