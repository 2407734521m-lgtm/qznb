/**
 * fx4 批次2（面板/入视组）纯函数助手：369 TransitionPanel 过渡面板方向与动效参数 /
 * 371 InView 入视触发参数。全部无副作用，供单测与组件共用；
 * 减动效只减弱幅度与速度，不停动画（全动态口径）。
 */

/* ---------------- TransitionPanel（369） ---------------- */

/** 面板切换方向：1 向后翻（顺序表里更靠后的面板）、-1 向前翻、0 无方向（同键/未知键）。 */
export type PanelDirection = 1 | -1 | 0;

/**
 * 由顺序表算切换方向：next 在 order 里排在 prev 后面为 1，前面为 -1；
 * 同键、任一键不在表里、顺序表为空都回 0（纯淡入上浮，不带横向位移）。
 */
export function panelDirection(prevKey: string, nextKey: string, order: readonly string[]): PanelDirection {
  if (prevKey === nextKey) return 0;
  const prevIndex = order.indexOf(prevKey);
  const nextIndex = order.indexOf(nextKey);
  if (prevIndex < 0 || nextIndex < 0) return 0;
  return nextIndex > prevIndex ? 1 : -1;
}

export interface PanelMotion {
  /** 新面板入场时长（毫秒） */
  enterMs: number;
  /** 旧面板退场时长（毫秒） */
  exitMs: number;
  /** 外框高度插值时长（毫秒） */
  heightMs: number;
  /** 新面板入场起始横移（px，带方向符号） */
  enterX: number;
  /** 新面板入场起始下沉（px） */
  enterY: number;
  /** 旧面板退场横移（px，带方向符号，与入场反向） */
  exitX: number;
  /** 旧面板退场上漂（px，负值向上） */
  exitY: number;
}

/**
 * 面板动效参数：向后翻时新面板从右下浮入、旧面板向左上淡出，向前翻镜像；
 * 方向 0 时只做纵向浮动。减动效只把位移与时长收小，切换照常。
 */
export function panelMotion(reduceMotion: boolean, direction: PanelDirection): PanelMotion {
  // 方向 0 时乘积为 -0，归一化为 0，避免下游出现负零位移
  const signed = (value: number) => (Object.is(value, -0) ? 0 : value);
  if (reduceMotion) {
    return {
      enterMs: 200,
      exitMs: 140,
      heightMs: 220,
      enterX: signed(direction * 5),
      enterY: 3,
      exitX: signed(direction * -4),
      exitY: -2,
    };
  }
  return {
    enterMs: 340,
    exitMs: 220,
    heightMs: 380,
    enterX: signed(direction * 18),
    enterY: 10,
    exitX: signed(direction * -14),
    exitY: -6,
  };
}

/**
 * 面板高度解析：实测高度合法（有限且 >0）时取整采用；
 * 实测为 0 / 非法（切换瞬间内容未挂载）时退回上次已知高度，避免外框塌陷跳动；
 * 两者都非法回 0。
 */
export function resolvePanelHeight(measured: number, fallback: number): number {
  if (Number.isFinite(measured) && measured > 0) return Math.round(measured);
  if (Number.isFinite(fallback) && fallback > 0) return Math.round(fallback);
  return 0;
}

/* ---------------- InView（371） ---------------- */

/** 入视阈值夹紧：0–1，非法值回退 0.12（与 BlurFade 同口径）。 */
export function clampInViewThreshold(value: number): number {
  if (!Number.isFinite(value)) return 0.12;
  return Math.min(1, Math.max(0, value));
}

export interface InViewMotion {
  /** 入场上浮距离（px） */
  risePx: number;
  /** 入场过渡时长（毫秒） */
  durationMs: number;
  /** stagger 子项错峰步进（毫秒） */
  stepMs: number;
}

/** 入视动效参数：减动效只收小上浮幅度、缩短时长与步进，入场照常。 */
export function inViewMotion(reduceMotion: boolean): InViewMotion {
  return reduceMotion
    ? { risePx: 4, durationMs: 300, stepMs: 24 }
    : { risePx: 14, durationMs: 500, stepMs: 60 };
}

/**
 * 入场完全落定的时刻（毫秒）：延迟 + 最后一项错峰 + 过渡时长。
 * 组件据此在落定后卸掉 will-change；子项数为 1（非 stagger）时只有延迟与时长。
 */
export function inViewSettleMs(childCount: number, reduceMotion: boolean, delayMs: number): number {
  const motion = inViewMotion(reduceMotion);
  const count = Number.isFinite(childCount) ? Math.max(1, Math.floor(childCount)) : 1;
  const delay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
  return delay + (count - 1) * motion.stepMs + motion.durationMs;
}
